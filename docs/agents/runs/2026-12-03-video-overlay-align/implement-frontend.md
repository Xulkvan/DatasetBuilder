# implement-frontend — 2026-12-03-video-overlay-align

## Status

done

## Files changed

- `index.html` — the `#videoPlayerCanvas` element keeps its id and DOM position;
  its inline `style` became `class="vp-canvas"` (one line, nothing else touched).
- `style.css` — one `.vp-canvas` block (position + `var(--modal-pad)` insets +
  `pointer-events: none`) and its comment, placed after the V13.1.x video-player
  rules.
- `docs/agents/runs/2026-12-03-video-overlay-align/implement-frontend.md` — this
  report.

## What changed

- Acceptance 1 → `#videoPlayerCanvas` carries no `style` attribute. All of its
  geometry now comes from the single `.vp-canvas` block:
  `position:absolute; top:0; bottom:0; left:var(--modal-pad);
  right:var(--modal-pad); width:calc(100% - var(--modal-pad) -
  var(--modal-pad)); height:100%; pointer-events:none`. No raw `24px`, no hex,
  no `!important`, no new token.
- Acceptance 2/3 → the canvas box is now the video's content box. Absolute
  offsets are measured from the wrapper's padding edge, and the wrapper's own
  padding is literally `var(--modal-pad)`, so the same inset lands on the video's
  content edge on the left and (via the calc width) on the right; there is no
  vertical padding, so `top:0/bottom:0` are already exact. The bitmap and the CSS
  box are 1:1 in the steady state, so a bitmap coordinate maps to the same CSS
  coordinate, edge to edge.
- Acceptance 4 → nothing else touched: no modal rule, no wrapper markup, no
  control, no JS. The canvas is absolutely positioned, so it cannot change the
  modal's or the wrapper's layout; `pointer-events:none` still lets clicks reach
  the controls.
- Acceptance 5 → all counters at or below preflight (`inline_css` 286 → 285,
  `main_js_lines` 11811 unchanged); i18n 0; `test_shell_contract.py` green.

## Skills used

none — the brief already carried the measured failure (1.0399× / ±24 px), the
approved variant and the exact geometry, so this was a two-file box-model edit
with no component, motion, a11y or copy decision to make. `impeccable`,
`animate` and `better-accessibility` would each have re-litigated a decision the
owner had already taken (variant A; `ResizeObserver`/DPR out of scope); the
empirical work was done with the browser instead (see Verification).

## HIG check

- **Precision matters here** (`docs/apple-hig-digest.md`, pixel-accurate editing
  surface) → the overlay now shares the video's content box exactly
  (canvas rect == video rect, 0.00 px on all four edges at 1280/1440/1920);
  the overlay was 24 px wide of the video on each side before.
- **Motion explains a change, or it does not happen** → no motion added. The
  block declares geometry only; `sheetDropIn` and the reduced-motion path are
  untouched. Verified under `prefers-reduced-motion: reduce`: the player opens
  with `transform: none` and the canvas is still exactly the video box.
- **Glass is the functional layer** → untouched. The player surface is media, not
  chrome; no new surface, no new material, no colour declaration at all.
- **Contrast is checked, not eyeballed** → not applicable to this diff: the block
  introduces no colour, so there is no contrast pair to measure; the existing
  `#fff` control text and the media surface are unchanged.
- **One modal at a time, explicit close, focus returns** → unchanged and
  re-checked: Escape returns the backdrop to `modal-backdrop`, `src` is removed
  and the player closes as before.

## Verification

- `C:\...\.venv\Scripts\python.exe scripts/check_ui_rules.py` → OK, no
  regression: `emoji 0 | inline_css 285 (baseline 300, −15; preflight 286) |
  important_css 64 | patch_tags 265 | raw_hex_css 48 | cyrillic_html 0 |
  window_globals 513 | main_js_lines 11811`.
- `... python.exe scripts/check_i18n.py` → `OK: no new untranslated strings
  (legacy baseline: 0)`.
- `... python.exe -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py
  tests/test_i18n_contract.py tests/test_shell_contract.py` → `135 passed in
  22.82s`.
- `npm run test:js` → `tests 261 | pass 261 | fail 0 | skipped 0 |
  duration_ms 1067.6`.
- `npm run typecheck:features` → `tsc --noEmit -p tsconfig.features.json`, no
  diagnostics (exit 0).
- `git diff --stat` → `index.html | 2 +-`, `style.css | 20 ++++++++++++++++++++`,
  `2 files changed, 21 insertions(+), 1 deletion(-)`.
- `git diff --quiet -- js/main.js` → exit 0 (byte-identical); `main_js_lines`
  11811.

Browser measurement (`http://127.0.0.1:8010`, static files from disk, no server
restart; the "before" column is the old box reproduced in the same page through
`CSSStyleSheet.insertRule` and then removed, so it is the same layout pass):

| viewport | canvas box old → new | video box | scale old → new | left/right drift old → new |
|---|---|---|---|---|
| 1280 | 1118 → 1070 | 1070 × 675 | 1.0449 → 1.0000 | −24 / +24 → 0 / 0 |
| 1440 | 1262 → 1214 | 1214 × 675 | 1.0395 → 1.0000 | −24 / +24 → 0 / 0 |
| 1920 | 1694 → 1646 | 1646 × 675 | 1.0292 → 1.0000 | −24 / +24 → 0 / 0 |

(These reproduce the audit's 1.0399 / 1.0448 and ±24 px.) The rest of the
player at 1440 is identical in both states: modal `72, 68.7, 1296 × 762.6`,
wrapper `88.8, 129.5, 1262.4 × 675` with `border-radius: 12px;
overflow: hidden`, controls `88.8, 748.5, 1262.4 × 56`. The video starts at
`x=112.8`, i.e. 24 px inside the wrapper — where the canvas used to start.

Real Chrome (chrome-devtools, `:8010`), window 1540×732, `openVideoPlayer(2)`:
`canvas.clientWidth 1304` next to `videoPlayerEl.clientWidth 1304`;
`clientHeight 549` next to `549`; `canvas.width/height 1304×549`; scale 1; left
and right edge difference 0.00; `hasAttribute('style')` false;
`className "vp-canvas"`.

Console during the pass: only the pre-existing gallery thumbnail 404s
(`/api/images/16..29/thumb`), present before the player is opened; nothing
raised by the player or the stylesheet.

## Acceptance

1. Pass — no inline `style` on `#videoPlayerCanvas`
   (`hasAttribute('style') === false`), one class `.vp-canvas` (1 occurrence in
   `style.css`, 1 in `index.html`), computed `left/right = 24px` from
   `var(--modal-pad)`, no raw `24px`, no hex, no `!important` in the block.
2. Pass — `canvas.clientWidth === videoPlayerEl.clientWidth` and the heights are
   equal at 1280 (1070/1070, 675/675), 1440 (1214/1214, 675/675) and 1920
   (1646/1646, 675/675); layout scale `clientWidth / canvas.width` = 1.0000 at
   all three. (`getBoundingClientRect` scale reads 1.0002–1.0004 because the
   video's own layout width is fractional — 90vw — while the bitmap is an
   integer; that is a sub-pixel, not a stretch.)
3. Pass — canvas rect equals video rect exactly at 1280/1440/1920 (left, top,
   width and height differences all 0.00), so bitmap x maps 1:1 to CSS x; the
   probe puts the old box at −24 px left / +24 px right and the new box at
   0 / 0.
4. Pass — modal, wrapper, controls and video rects byte-identical with the old
   and the new canvas box (table above); 12 px radius and `overflow: hidden`
   intact; screenshots at 1440 in light and dark show the same geometry, only
   the modal surface changes (`rgb(28,28,30)` in dark); clicking the play button
   through the canvas (pointer-events none) toggles playback
   (`paused false`, `t 1.19`, bitmap 1214 matching the box); Escape closes
   (`modal-backdrop`, `src` removed, `display: none`).
5. Pass — `check_ui_rules.py` OK with `inline_css 285` (preflight 286, baseline
   300) and `main_js_lines 11811` (hard maximum 11811); `check_i18n.py` 0;
   `tests/test_shell_contract.py` green inside the 135-passed run.

## Deviations from the brief

- **`width: auto; height: auto` → `width: calc(100% - var(--modal-pad) -
  var(--modal-pad)); height: 100%`.** A canvas is a replaced element, so
  `width: auto` resolves to the intrinsic bitmap width instead of stretching
  between `left` and `right`. Measured with the brief's literal rule: the box
  equals the bitmap (1304) but not the video (1304.4), and after a viewport
  resize while paused the box stayed 1304 while the video was 1073 — 231 px of
  canvas hanging past the frame and cut by `overflow: hidden`, which fails
  acceptance 2 whenever the bitmap is stale. The written-out width keeps the box
  on the video in every state (measured equal at 1280/1440/1920, including a
  resize while paused) and is still 1.000 in the steady state. The brief's stated
  outcome — "its border box equals the video's content box" — is what this
  implements; only the mechanism differs, and `draw()` is untouched.
- **No new regression test.** The brief's ownership list is `index.html` +
  `style.css`; a DOM-level test would need `tests/test_shell_contract.py`. The
  removal of the inline style is already guarded by the `inline_css` ratchet. See
  Next-step risk for the one-line assertion I would add.

## Blocked on the other half

none

## Open questions

none

## Next-step risk

- A viewport resize **while the player is open and paused** still does not re-run
  `draw()` (no resize hook by owner decision), so the bitmap keeps its old pixel
  size and CSS scales it (measured 0.6966 shrinking 1540 → 1100). The box itself
  now tracks the video, so the geometry check passes, but the drawn boxes are
  stale until the next draw/seek/toggle. The visual auditor should resize before
  `openVideoPlayer(2)`, or seek once after resizing. Pre-existing in kind — the
  old code also stretched a stale bitmap.
- The block is coupled to the `.modal > *` rule: the canvas inset is
  `var(--modal-pad)` because that is exactly the wrapper's own padding. If that
  rule ever stops applying to the player wrapper, `.vp-canvas` must change with
  it. The CSS comment says so.
- Suggested follow-up (outside this brief's file list): assert in
  `tests/test_shell_contract.py` that `#videoPlayerCanvas` has no `style`
  attribute and carries `vp-canvas`, so the class cannot be dropped silently.
