# Canvas auto-fit below ~1258px — follow-up task

**Status:** recorded 2026-11-26, not started. This is **not** part of V16.0.0
and **not Phase 8**; it is a separate owner-approved change after the release.
**Owner decision:** P4-P1-02 / P7-02 accepted for V16.0.0 with the inner
horizontal scroll (recorded in `../decisions.md`); this task removes the scroll.

Related: `../../adr/0019-fixed-chrome-scrolling-canvas.md`, `AGENTS.md` §2
(golden contracts) and §5 (image pipeline), `../DESIGN.md` §5,
`../evidence/2026-11-26-phase7-audit/AUDIT.md` (P4-P1-02, P7-02).

---

## 1. Problem (measured 2026-11-26)

The model/annotation canvas is a fixed **640×640** stage. The visible card is
**682px** wide (640 stage + 2×20px card padding + 2×1px border). `#canvasHost`
is the only inner scroller (ADR-0019), so whenever the host's usable width is
below 682 the canvas gets a horizontal scrollbar and is partly hidden.

| Viewport | Grid (sidebar / rail / content / inspector) | `#canvasHost` client / scroll | Overflow | Canvas hidden at `scrollLeft = 0` |
|---|---|---|---|---|
| 1100 | 248 / 0 / 592 / 260 | 524 / 682 | **158 px** | ~127 px of 640 |
| 1147 | 248 / 0 / 639 / 260 | 571 / 682 | 111 px | ~69 px |
| 1180 | 248 / 0 / 672 / 260 | 604 / 682 | 78 px | ~36 px |
| 1257 | 248 / 0 / 749 / 260 | 681 / 682 | 1 px | 0 |
| 1279 | 248 / 0 / 771 / 260 | 703 / 703 | 0 | 0 |
| 1280 | 248 / 0 / 732 / 300 | 664 / 682 | 18 px | 0 (card padding only) |
| 1440 | 248 / 0 / 892 / 300 | 824 / 824 | 0 | 0 |

So the scroll appears in **1100–1257** and again in **1280–1297** (the second
window exists because the inspector grows from 260 to 300 at 1280). At 1100 the
user must scroll right to see the right edge and, after scrolling, the left edge
goes out of view.

Screenshots (Phase 7 audit folder):

- `p4-canvas-1100-left.png` — `scrollLeft = 0`, right edge cut;
- `p4-canvas-1100-right.png` — `scrollLeft = max`, left edge cut;
- `p4-canvas-1280-left.png` — 18px scrollbar, canvas itself fits.

Nothing else is broken: page scroll is 0, the toolbar stays one row, all 19
commands are reachable, save/trash/export are unaffected. This is an ergonomics
gap, not a data or contract bug.

## 2. Goal

At 1100–1297px (verify at 1100, 1147, 1180, 1200, 1257, 1280, 1297):

- `#canvasHost.scrollWidth === #canvasHost.clientWidth` (no horizontal inner scroll);
- the whole 640×640 canvas is visible without horizontal scrolling;
- the page still does not scroll and the toolbar stays one row;
- pointer → annotation coordinates remain exact in the 640 storage space;
- export metadata (`scale`, `pad_x`, `pad_y`) and stored `x/y/w/h` are byte-for-byte unchanged.

Above the threshold nothing changes: the stage is 1:1 and the zoom badge reads
100% at zoom 1.

## 3. Invariants — do not change

- The model input stays letterbox **640×640**, fill `(114,114,114)`
  (`services/file_service.letterbox`, `config.FIXED_SIZE`).
- Annotations stay normalised in the **640×640 letterboxed** space; never store
  screen/cropped coordinates.
- `ImageModel.original_width/height` remain metadata; do not use them to rewrite
  annotation maths.
- Export metadata keys and meaning stay (`_build_letterbox_meta`).
- `services/display_image_service.py` stays the single owner of display cropping.
- Do not touch frozen `drag-trash.js`, `view-transition.js`, `drag-geometry.js`,
  `w2a/*`, `w2b/trash-view.js`, or the save indicator.
- No new commands, ids, `data-action`, dependencies, `window.*`, `!important`,
  raw hex, inline styles, emoji or `transition: all`.
- `js/main.js` must not grow; new logic goes to `js/features/` (or is a small
  change inside `js/canvas.js`, which is not the monolith).
- The 1100 boundary (strict `<1100` = rail + overlay), 400ms save pulse and
  D13 remain as they are.

## 4. Where the geometry lives

- `index.html`: `#canvasHost` (the scroller), `#canvasCard` (682px card),
  `#canvasViewport` (display crop rectangle), `#canvasStage` (640 stage,
  transformed by zoom/pan), `#zoomBadge`.
- `style.css`: `#canvasHost` (line ~3773, `overflow: auto`), `.canvas-card`
  (~988, padding/radius), `.canvas-viewport`, `.canvas-stage`.
- `js/canvas.js`:
  - `applyTransform()` (~54): sets `viewport.style.width/height = crop.width/height`
    (640) and `stage.style.transform = translate(...) scale(zoom)`; updates the badge.
  - `getRel(e)` (~30): `viewport.getBoundingClientRect()` then `toNormalized(...)`.
  - wheel zoom (~514): `zoomAt(e.clientX - vp.left, e.clientY - vp.top, factor)`.
  - right-click keypoint hit test (~527-554): `px = (vx - panX) / zoom`.
- `js/features/display-crop.js`:
  - `toNormalized(x, y, crop, panX, panY, zoom)` (~42):
    `stageX = (x - panX) / zoom + crop.padX; x = stageX / 640`.
  - `clampPanFor(...)` (~59): pan/zoom clamping in stage pixels.
- `js/main.js`: `_applyZoom`/`updateZoomBadge` helpers around ~10588/10707/10721;
  read them before editing but keep the monolith from growing.

**Important:** `toNormalized` divides by `zoom` only. It assumes one CSS pixel
of the viewport equals one stage pixel divided by `zoom`. Auto-fit introduces a
second display factor; pointer mapping must account for it (see §5).

## 5. Recommended approach — display-only fit scale

1. Compute the host's usable width: `host.clientWidth` (already excludes the
   vertical scrollbar; the card padding is inside the card). Let
   `s = Math.min(1, (host.clientWidth - 40 - 2) / 640)` — subtract the card's
   horizontal padding and border. At 1100: `(524 - 42) / 640 ≈ 0.753`.
2. Apply the fit as a **display transform** on the canvas viewport/stage, not on
   the hint text or the rest of the chrome. Preferred: size the viewport to
   `640 * s` and scale the stage by `s` in addition to `zoom`, keeping the
   annotation space at 640. A wrapper with `width: 640*s; height: 640*s` avoids
   the host scrollbar.
3. Pointer mapping: either
   - pass an **effective scale** `zoom * s` to `toNormalized` / the keypoint hit
     test and keep `panX/panY` in stage pixels (check `zoomAt`, `clampPanFor`,
     and `stageTranslate` use the same space), or
   - unscale the pointer first: `xStage = (clientX - vp.left) / s` and then run
     the existing `(xStage - panX) / zoom` maths.
   Do **not** change the 640 or the stored coordinates.
4. Zoom: `AppState.zoom` remains the user zoom (1 = fit-to-width when `s < 1`,
   or 1 = 1:1 when `s = 1` — pick one and document it). `zoomAt`/`clampPan`
   must use the same effective scale so the pinch/wheel anchor stays under the
   pointer. `zoomReset` returns to fit mode below the threshold.
5. Badge: decide and document what `#zoomBadge` shows in fit mode (e.g.
   `75%` for the display scale, or `100%` for the annotation space plus a
   separate `Fit` hint). Do not lie about the scale.
6. Recompute on `ResizeObserver` of `#canvasHost` and on inspector/rail
   changes (the inspector toggles the content width); do not listen to
   `window.resize` only. Keep the existing `data-pane-instant` behaviour.
7. At `s = 1` remove the transform/wrapper sizing so the shipped 1:1 layout is
   byte-identical to V16.0.0 above the threshold.

Rejected alternatives:

- **Scale the whole `.canvas-card`** — blurs the hint text and the 100% badge;
  also makes the card's border radius/edges scale.
- **CSS `zoom`** — inconsistent hit testing and not the project's token model.
- **Reduce card padding only** — 640 > 592 at 1100; not enough.
- **Move the inspector to overlay earlier** — changes D13/1100 boundary; owner
  decision required, not this task.
- **Make the host wider by removing content padding** — still 640 > 592 at 1100.

## 6. Acceptance criteria

- [ ] 1100/1147/1180/1200/1257/1280/1297: `#canvasHost.scrollWidth === clientWidth`; no horizontal scrollbar; whole canvas visible.
- [ ] Page scroll 0, toolbar one row, 19 commands, no clipped labels (RU/EN).
- [ ] Draw/select/move/keypoint at 1100: the created box's stored normalised
      coordinates match the 640 point under the pointer (pixel tolerance ≤1px
      at the fitted scale). Add an e2e assertion.
- [ ] Export metadata (`scale`, `pad_x`, `pad_y`) and ML coordinate tests unchanged.
- [ ] Zoom in/out/pan/reset at 1100 and 1280: anchor stays under the pointer;
      fit mode does not double-apply.
- [ ] Light/dark, RU/EN, focus ring, keyboard; reduced motion does not change
      the fit (it is a layout, not a transition).
- [ ] Perf: no new layout thrash; pane/rail/inspector/resize at the session
      floor; `perf-m4` unchanged or better.
- [ ] No new UI debt counters (`check_ui_rules`), `main.js` not grown.

## 7. Test plan

1. **e2e** (extend `tests/e2e/drag-trash.mjs` or add `tests/e2e/canvas-fit.mjs`):
   - set width 1100, select an image, assert
     `host.scrollWidth === host.clientWidth` and the stage's display width;
   - create a box at a known point (`Input.dispatchMouseEvent`), read the saved
     annotation via `GET /api/images/{id}/annotations`, assert the 640
     normalised value (undo the box afterwards);
   - repeat at 1280 (small overflow) and 1440 (no fit).
2. **Regression guard:** assert the same at 1279 (no scroll) and 1099 (rail +
   overlay) so the 1100 boundary is not disturbed.
3. **Manual:** widths 1920/1440/1280/1279/1180/1101/1100/1099/1024; light/dark;
   RU/EN; keyboard; reduced motion.

## 8. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Pointer mapping off by the fit scale | high — wrong boxes/keypoints | dedicated e2e that reads stored annotations at 1100 |
| Display crop + fit interact | medium — wrong photo area | one owner (`display_image_service`/`display-crop.js`); test with 16:9 and square sources |
| Zoom/pan anchor drifts | medium | test wheel/pinch at 1100; keep one effective-scale function |
| Resize loop/layout thrash | medium | `ResizeObserver` + rAF coalescing; measure |
| Badge lies about scale | low | decide fit vs 100% and document |
| Fit hides a real 640 contract regression | medium | export/coordinate tests stay green |

## 9. Rollout

- Separate, owner-approved change after V16.0.0; not Phase 8 by default.
- Keep it a display transform so a revert restores the current inner-scroll
  behaviour without touching storage/export.
- If pointer mapping cannot be proven exact, stop and return to the owner:
  the 640 contract wins over the ergonomics fix.
