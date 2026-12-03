# video-overlay-align

- **Id:** 2026-12-03-video-overlay-align
- **Date:** 2026-12-03
- **Source:** chat — the owner approved variant A for the deferred P2 F1 of `2026-12-03-interpolation-overlay-p2/visual-audit-1.md`
- **Class:** normal
- **Split:** ui
- **Audit plan:** code+visual
- **ADR:** not required
- **Base commit:** `6ddd50a` (fix(interpolation): direction-aware scope probe and player overlay guards)

## Goal

The player's box overlay is drawn at the wrong scale: the `<canvas>` is
absolutely positioned over the **padding box** of its wrapper (the wrapper is a
direct `.modal` child and therefore carries `padding-left/right:
var(--modal-pad)` = 24 px), while `draw()` sizes the bitmap from the **video**
box (`el.clientWidth/Height`, i.e. the wrapper minus 48 px). CSS then stretches
the bitmap back up: measured 1.0399× at 1440 (1262.4 CSS px over a 1214 px
bitmap) and 1.0448× at 1280 (1118.4 / 1070). A box drawn at the video's left
edge lands 24 px left of it, the right edge 24 px right, the centre is exact —
boxes visibly drift off the animal near the frame edges. After the change the
canvas box equals the video content box, the bitmap is 1:1, and `draw()` is not
touched.

## Non-goals

- No change to `draw()`, `_annBboxToVideo`, the letterbox maths or any JS.
  `js/main.js` must stay byte-identical.
- No `ResizeObserver` and no `devicePixelRatio` scaling (separate findings, not
  approved).
- No change to the modal layout, the controls, the radius/overflow clipping, the
  player lifecycle or the Escape path.
- No new id, i18n key, token, raw hex, `!important` or inline style.
- No change to any other modal.

## Ownership

- `ui` — `index.html` — replace the `style="…"` on `#videoPlayerCanvas` with a
  class; nothing else on that line or around it changes
- `ui` — `style.css` — one block for the new class

No other path. `js/main.js` is read-only for this task; if the implementer
believes a JS edit is required, it reports it under `## Open questions` instead
of making it.

## Cross-layer contract

none — no HTTP surface.

## Verified facts

- `index.html`: `<canvas id="videoPlayerCanvas" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;"></canvas>`, inside `<div style="position:relative;background:#000;border-radius:12px;overflow:hidden;">` next to `<video id="videoPlayerEl" style="width:100%;display:block;max-height:75vh;">`.
- `style.css:1234`: `.modal > *:not(.modal-body):not(.logs-body) { padding-left: var(--modal-pad); padding-right: var(--modal-pad); }` with `--modal-pad: 24px` on `.modal` (line 1223). The wrapper has no vertical padding, so the error is horizontal only.
- `js/main.js` (`openVideoPlayer`): `const W = el.clientWidth, H = el.clientHeight; … if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }` — the bitmap must keep matching the video box; the CSS box is what moves.
- The visual auditor measured scale 1.0399× / 1.0448×, identical before and after the previous diff (`docs/agents/runs/2026-12-03-interpolation-overlay-p2/visual-audit-1.md`, F1).

## Acceptance

1. `#videoPlayerCanvas` has no inline `style` attribute; its positioning comes
   from one named class in `style.css` that uses `var(--modal-pad)` for the
   horizontal inset (no raw 24px, no raw hex, no `!important`).
2. With the player open, `canvas.clientWidth === videoPlayerEl.clientWidth` and
   `canvas.clientHeight === videoPlayerEl.clientHeight` (±1 px) at 1280, 1440
   and 1920; the canvas bitmap equals the CSS box (scale 1.000, not 1.04).
3. A box's rendered edges align with the video content within 1 px at the left
   edge, the centre and the right edge (measured); the previous ±24 px drift is
   gone at every width.
4. Nothing else moves: modal width/height, rounded corners and overflow
   clipping, controls overlay, video fill; both themes; playback continuity and
   the Escape close behave as before.
5. `scripts/check_ui_rules.py`: no counter above preflight (`inline_css` may
   drop from 286 to 285, `main_js_lines` stays 11811); `check_i18n.py` stays 0;
   `tests/test_shell_contract.py` stays green (the id set is unchanged).

## Verification commands

- `python scripts/check_ui_rules.py`
- `python scripts/check_i18n.py`
- `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py`
- `npm run test:js`
- `npm run typecheck:features`

## Preflight numbers (at `6ddd50a`)

```
emoji 0 | inline_css 286 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11811 (hard maximum 11811) | i18n 0
```

## Environment

- `:8010` only; `:8000` is never touched, restarted or reused.
- The orchestrator restarts `:8010` before the visual audit; the child never does.
- Demo data: project 1, video id **2** (`interp-demo.mp4`), frames 0..3,
  `animal_id=5` on frames 0 (x=0.15) and 3 (x=0.62). Open with
  `window.openVideoPlayer(2)`.
- No ML inference, training, model download or pipeline run.

## Owner decisions already made

1. Variant A: align the canvas box to the video content box; do not re-derive the
   drawing maths.
2. `ResizeObserver` and DPR scaling are **not** in scope.

## Stop conditions

- a golden contract from `AGENTS.md` §2 would have to change;
- the fix would need a JS change (report it, do not make it);
- the work needs a new dependency, a token or an id;
- `main_js_lines` would exceed 11811 or `inline_css` would grow above 286;
- a child proposes scope outside this brief.
