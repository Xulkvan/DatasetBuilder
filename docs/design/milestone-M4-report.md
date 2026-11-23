# Milestone M4 — motion system and drag to trash (W3 + W6)

**Date:** 2026-11-23
**Scope:** `docs/16.0.0-plan.md` §4 (W3, tasks 1–7) and §7 (W6, tasks 1–7).
**Environment of record:** Windows 11, Chrome via the `chrome-devtools` MCP
(1280×1024 unless stated), app on `127.0.0.1:8000` (real data) and
`127.0.0.1:8010` (isolated 501-image instance from the 2026-11-22 baseline).
Python 3.13.1 for the suite; node 24 for the JS contract tests.

---

## What shipped

| Area | Result |
|---|---|
| `js/motion.js` | Token reader (`duration`, `ease`), `animate()` (WAAPI, reduced-motion collapse, `reduced: 'none'`), `captureRects()` + `flip()`, `prefersReducedMotion()`. Reads `--dur-*` / `--ease-*` from the cascade; fallbacks mirror motion-spec §1. |
| List reflow | `renderImageList()` uses `flip()` instead of a private copy of the maths. Leaving/entering rows keep their CSS story and are excluded from the map. `js/main.js` shrank by 10 lines. |
| Popover | Enters in `--dur-normal` (was `--dur-fast`), per motion-spec §2. |
| Command palette | The 260ms exception is now `var(--dur-lift)`. |
| `transition: all` | Removed from `style.css` (tour spotlight, tour tooltip) and from the tour's inline `style.transition` in `main.js`. |
| View change | `js/features/view-transition.js`: `startViewTransition` + crossfade of the root (`--dur-lift`), `.is-view-switching` opacity fallback, legacy instant path under reduced motion. |
| Trash sprite | Split into `#i-trash-body` / `#i-trash-lid`; `#i-trash` remains the composite for every other surface. |
| Drag | `js/features/drag-trash.js` + `js/features/drag-geometry.js` (pure constants/maths) + `js/features/m4.js` (one wiring entry). |
| Drop | Images → `POST /api/images/batch_delete` → toast with Undo (`batch_restore`) → FLIP; projects → the existing confirm dialog; image on a project row → the existing cross-project move; permanent delete never starts from a drag. |
| Keyboard | `Delete` → trash (with focus hand-off to the next row), `Shift+Delete` → legacy permanent confirm, `Ctrl/Cmd+Z` in the sidebar → restore last move. |
| Reduced motion | No ghost tilt/scale, lid lifts 2px instead of rotating, row removal instantaneous, ghost fades in place, view swap instant. |
| A11y | `role="status" aria-live="polite"` hints ("Drop to move to trash", "Drop to move into «…»"), move announcements with RU/EN plurals, focus restoration, `aria-label` on the bin kept. |
| i18n | `common.undo`, `drag.trash.hint`, `drag.move.hint`, `drag.trash.count_one/_few/_many/_other` in RU and EN. No concatenated fragments. |

---

## Decisions worth recording

1. **Pointer events own internal moves.** `row.draggable` is switched off for the
   duration of a pointer gesture and restored on release, so the native HTML5
   ghost cannot steal the pointer stream. The legacy cross-project move is
   replayed from the pointer drop (same endpoint), and the external file drop in
   `main.js` is untouched.
2. **The ghost parks under the bin, not on it.** A 266px-wide ghost centred on a
   28px bin hid the very target it was aiming at (first screenshot). It now eases
   to `bin.bottom + 6`; the lid, ring and badge stay visible, and the drop
   animation still shrinks into the bin centre.
3. **The grab offset is relative.** The ghost keeps the same relative point the
   row was grabbed by (`grab / rowSize × ghostSize`), not the row's absolute
   offset, so a wide row does not throw the ghost far from the pointer.
4. **Touch uses a 220ms hold.** A vertical swipe on a row must still scroll the
   list; the drag starts only after the hold. Mouse and pen start at the 6px
   threshold.
5. **The bin rect is measured once.** Caching it and making hit-testing plus
   `classList` writes change-driven cut the 4×-throttled drag p95 from 50.2ms to
   19.1ms.
6. **Gesture listeners live on `document`.** A background list refresh can replace
   the source row mid-drag; row-bound listeners leaked the drag state. This was
   found in testing and fixed.

---

## Gates (command → output)

| Gate | Command | Result |
|---|---|---|
| UI contracts | `py -3.13 -m pytest -q tests/test_motion_contract.py tests/test_reduced_motion.py tests/test_components_contract.py tests/test_ui_rules.py tests/test_i18n_contract.py tests/test_design_tokens.py` | `40 passed in 4.57s` |
| Full fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | `475 passed, 3 skipped in 68.15s` |
| JS contracts | `node --test "tests/js/*.test.mjs"` | `40 pass, 0 fail` (`motion` 9, `drag-geometry` 8 + the 23 existing) |
| Strict types | `npm run typecheck:features` | clean |
| Debt ratchet | `python scripts/check_ui_rules.py` | all counters `0` delta; `main_js_lines` 12 423 vs baseline 12 433 (see below) |
| i18n | `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 309)` |

The baseline was lowered deliberately after the refactor (main.js lost 10 lines):
`python scripts/check_ui_rules.py --write-baseline` → `main_js_lines: 12 423`.

### Browser evidence

| Behaviour | Evidence |
|---|---|
| Drag image → bin | `POST /api/images/batch_delete` seen on the wire; live region "Moved to trash: 1 image"; row replaced; ghost removed; `is-dragging` cleared; bin classes reset; console has only the app's `[video/capabilities]` log. |
| Toast + Undo | Toast text `Moved to trash: 1 image` + `Undo`; clicking it issues `POST /api/images/batch_restore`; the row returns. |
| Drop outside | No `batch_delete` call, row count unchanged, ghost removed, no stuck classes. |
| Keyboard Delete | Focused row → `batch_delete`, announcement, focus lands on the next `img-row` (was `BODY` before the `:not(.row-leaving)` fix). |
| Shift+Delete | Legacy confirm "Delete forever?" opens with focus on Delete; Esc closes. |
| Ctrl+Z | Restores the last move (`batch_restore`), live region "Restored". |
| Project → bin | Legacy confirm "Delete project "тест свиней"?" (count read from the rendered counter, not 0). |
| View change | `startViewTransition` called once per bin click (twice for a round-trip); 18 trash rows rendered; console clean. |
| Reduced motion | Ghost `translate3d(...)` only (no scale/rotate); lid `matrix(1,0,0,1,0,-2)` (step, no rotation); delete completed in 168ms. |
| RU | Bin name "Корзина, 16 объектов"; hint "Отпустите, чтобы переместить в корзину"; toast "В корзину: 1 изображение" + "Отменить". |
| EN | Bin name "Trash, 18 items"; hint "Drop to move to trash"; toast "Moved to trash: 1 image" + "Undo". |
| Screenshots | `docs/design/baseline/2026-11-23-m4/`: sidebar light 1280/1440/1920, dark 1280/1920, drag-in-progress 1280, bin zoom. |

### Performance

Same method as the 2026-11-22 baseline: untraced `scrollTop` step once per frame,
240 frames, 1280×1024, isolated 501-row instance, second pass after two warm-ups.
The window in this session ran at a **17.9ms idle cadence**, so the gate is shown
next to the same-session idle measurement rather than a nominal 16.7ms.

| Run | p50 | p95 | max | frames > 33.4ms |
|---|---|---|---|---|
| idle rAF | 17.9 | 18.7 | 19.6 | 0 |
| 500-row scroll | 17.8 | 18.4 | 20.2 | 0 |
| idle rAF, 4× CPU | 17.6 | 18.3 | 18.6 | 0 |
| drag, 4× CPU | 17.6 | 19.1 | 20.8 | 0 |

Baseline: p95 20.0ms, max 67.4ms, 116/240 frames over 16.7ms. Max dropped 3.3×.
Raw 4× drag trace (11.1 MB): `docs/design/baseline/2026-11-23-m4/trace-drag-4x.json`.

---

## Audit fixes (2026-11-24)

Independent audit reproduced every P1 in the real browser before the fix
(`tests/e2e/drag-trash.mjs` — 0/6 on the reviewed tree, 6/6 after). No P0.

| # | Cause | Fix | Evidence | Commit |
|---|---|---|---|---|
| P1-1 | `drop()` accepted only `elementFromPoint` on the 28px button; the 24px magnet that opened the lid had no drop handler | release uses the same `isSnapTarget` zone that arms the lid; armed wins over a project row | e2e: `armed=true delete=true` in the ring 20px right of the centre | `d92af89` |
| P1-2 | `drag.trash.error` existed in code, not in `i18n.js`; `translate()` falls back to the raw key | RU/EN key added; contract test now scans `messageKey:` | `pytest tests/test_i18n_contract.py` 14 passed; RED first: `missing in RU: ['drag.trash.error']` | `3ff8c8b` |
| P1-3 | toast (`role=status`) and `announce()` both carried the same sentence | the toast owns the result; the polite region is cleared | e2e: `toast="В корзину: 1 изображение" live=""` | `d92af89` |
| P1-4 | the magnet parking lerp ran regardless of `drag.reduced` | `if (armed && !drag.reduced)`; under reduced motion the ghost follows the pointer | e2e: `travel=0.00px` over 350ms with a still pointer | `d92af89` |
| P1-5 | the tour spotlight transitioned `left/top/width/height` and a 9999px `box-shadow` | the hole snaps; the tooltip keeps opacity/transform | contract test added (RED on the old rule); `main_js_lines` −1 | `2c04eef` |
| P1-6 | the 16px badge sat on the lid's moving end | badge moves under the bin, scoped to `.sidebar-trash` | e2e overlap `true → false`; 4× capture `m4-bin-lid-open-light-1280.png` | `1d92165` |
| P1-7 | the counter only changed text | `animate()` pulse 1 → 1.12 → 1 (`--dur-fast`), none under reduced motion | e2e: `badge animation seen=true` | `d92af89` |
| P1-8 | after the 220ms hold the scroll gesture won and fired `pointercancel`; `touch-action` is fixed at touchstart | non-passive `touchmove` guard + `contextmenu` suppression for the drag's lifetime | e2e with real `Input.dispatchTouchEvent`: hold 320ms, 12 moves, drop fires | `d92af89` |
| P1-10 | acceptance named Playwright; no reproducible test existed | dependency-free CDP e2e (same protocol Playwright drives), guarded to the isolated instance | `npm run test:e2e` → 6/6 | `561814b` |
| P1-11 | 1440/1920/dark crops were 125% zoom and clipped | capture script forces `deviceScaleFactor: 1` and asserts PNG width == element width | `tests/e2e/capture-m4.mjs`; every crop printed `340x1024/1080` | this commit |

P1-9 (p95) is an environment floor, not a code fix — see the re-measure below.

### Final gates (2026-11-24)

| Gate | Command | Result |
|---|---|---|
| Full fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | `477 passed, 3 skipped in 69.69s` |
| UI / motion / i18n contracts | `py -3.13 -m pytest -q tests/test_motion_contract.py tests/test_i18n_contract.py tests/test_reduced_motion.py tests/test_ui_rules.py tests/test_design_tokens.py` | `30 passed` |
| Component contracts | `py -3.13 -m pytest -q tests/test_components_contract.py` | `12 passed` |
| JS contracts | `npm run test:js` | `40 pass, 0 fail` |
| Strict types | `npm run typecheck:features` | clean |
| Lint | `py -3.13 -m ruff check .` | `All checks passed!` |
| Drag e2e | `npm run test:e2e` | `6/6 scenarios passed` |
| Debt ratchet | `python scripts/check_ui_rules.py` | all deltas 0 (`main_js_lines` baseline lowered to 12 422) |
| i18n legacy | `python scripts/check_i18n.py` | `OK ... (legacy baseline: 309)` |

### Re-measured performance (2026-11-24)

Same method, isolated 501-row instance, 1280×1024, untraced, `scrollTop` stepped
once per frame, 240 frames, three measured passes; drag at 4× CPU after two
warm-up drags (the first drag pays the ghost's image decode).

| Run | p50 | p95 | max | > 33.4ms |
|---|---|---|---|---|
| idle rAF | 17.9 | 18.8 | 19.3 | 0 |
| scroll #1 | 17.8 | 18.5 | 36.2 | 1 |
| scroll #2 | 17.9 | 18.4 | 18.9 | 0 |
| scroll #3 | 17.8 | 18.3 | 19.1 | 0 |
| idle rAF, 4× CPU | 17.7 | 18.3 | 18.7 | 0 |
| drag, 4× CPU | 17.7 | 18.2 | 35.9 | 1 |

The scroll and drag p95 are **at or below the idle p95**: the path adds no
measurable cost. The absolute `p95 ≤ 16.7ms` gate cannot be met while the
window's own rAF runs at 17.9ms; one intermittent ~36ms frame appeared in one
scroll pass and in the drag (Windows scheduling / GC, also visible as a 25ms
idle max at 4×). Re-run on a 60 Hz cadence before release. Script:
`tests/e2e/perf-m4.mjs`.

### Screenshots (2026-11-24)

`docs/design/baseline/2026-11-24-m4-fixed/` (git-ignored), dpr 1, every crop
asserted to the element width:

| Surface | Files |
|---|---|
| sidebar, light | `m4-sidebar-light-1280/1440/1920.png` |
| sidebar, dark | `m4-sidebar-dark-1280/1920.png` |
| drag armed, RU / EN / dark | `m4-drag-armed-ru-light-1280.png`, `m4-drag-armed-en-light-1280.png`, `m4-drag-armed-dark-1280.png` |
| lid open, 4× | `m4-bin-lid-open-light-1280.png` |
| toast + Undo, RU / EN / dark | `m4-toast-undo-light-1280.png`, `m4-toast-undo-en-light-1280.png`, `m4-toast-undo-dark-1280.png` |
| reduced motion (ghost on pointer) | `m4-drag-reduced-light-1280.png` |
| trash view, light / dark | `m4-trash-light-1280.png`, `m4-trash-dark-1280.png` |

## What is deliberately not done

- **`review-animations` formal pass** was run on 2026-11-24 after the skill was
  installed in this harness. It blocked on the tour spotlight's layout/shadow
  transition and the reduced-motion ghost travel; both are fixed (commits
  `2c04eef`, `d92af89`). P2 findings are tracked, not silently closed.
- **`p95 ≤ 16.7ms`** still cannot be measured on this window: the rAF cadence is
  17.9ms, so the gate is bounded by the display, not the code. The 2026-11-24
  re-measure shows the scroll and drag p95 at or below the idle line (see
  "Audit fixes"); re-run on a 60 Hz cadence before release.
- **Touch hold** is verified with real `Input.dispatchTouchEvent` through the
  DevTools protocol (the drag survives the 220ms hold and the drop fires). A
  physical touch device is still the honest last check; the two differ in
  palm rejection and edge gestures.
- **Changelog EN parity** is a pre-existing structural gap: `js/changelog.js` is
  RU-only for every V16 entry. M4 adds its RU line in the same shape; the release
  step (M6) owns the final RU/EN notes.
- **`::view-transition` visual quality** (how the canvas crossfades) was checked
  only for correctness and console cleanliness, not for feel.
- **`--i-trash` sprite split** covers the bin target only; other trash icons keep
  the composite. A later icon pass (W7) may want the lid on row actions too.
