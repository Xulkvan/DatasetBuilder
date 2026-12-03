# canvas-fit

- **Id:** 2026-12-03-canvas-fit
- **Date:** 2026-12-03
- **Source:** plan `docs/16.1.0-canvas-fit-plan.md` §Task 1, §Task 2, §Task 3 (one deliverable)
- **Class:** normal
- **Split:** ui
- **Audit plan:** code+visual
- **ADR:** not required
- **Base commit:** `f94acc8` (docs: V16.1.0 canvas auto-fit plan)

## Goal

After the change the annotation photo always fits the space left by the toolbar,
the sidebar/rail, the inspector and the hints row: fully visible, no horizontal or
vertical scrollbar in `#canvasHost`, at any window size and any crop aspect. A
base `fit` scale joins the existing zoom/pan transform; `AppState.zoom` becomes a
user factor `1..8` on top of fit, so the badge reads 100% at fit. The hints block
stays byte-identical but moves out of `#canvasHost` into a footer row of `.main`.
The 640×640 stage, normalised coordinates, the display crop and export metadata do
not change. Plan §2 (D1–D6) is the locked design; §3 is the unit contract; §5 is
acceptance.

## Non-goals

- Everything in plan §6 (quoted below): no shrinking or restyling of the hints
  block; no change to the preview modal (`/display`), the video player overlay or
  thumbnails; no rendering from the 1200–2000 px display asset.
- No version bump. `version.py` and the `version` field of `package.json` stay
  `V16.1.0` / `16.1.0`. `package.json` changes by one `scripts` line only.
- No new dependency, no new i18n key, no new `window.*` global, no inline
  `style="…"` in `index.html`, no raw hex, no `!important`, no emoji, no
  `[PATCH:]`/`[STAGE]` anchor.
- No change to `/display`, `services/display_image_service.py`, the letterbox,
  export metadata, migrations or any Python file.
- No redesign of D1–D6 and no widening of the file list.

## Ownership

Every path in this brief is `ui` (owner classification, 2026-12-03). There is no
`server` half.

- `ui` — `js/features/canvas-fit.js` (new) — pure fit maths: `FIT_MIN`, `FIT_MAX`, `fitForAvailable`, `effectiveScale`, `anchorFromPan`, `panForAnchor`
- `ui` — `js/features/display-crop.js` — `clampPanFor` takes the viewport size; JSDoc
- `ui` — `js/features/blur-draw.js` — `currentZoom()` returns the effective scale
- `ui` — `js/canvas.js` — `applyTransform`, `_computeFit`, `_refit`, pan/zoom functions, `installCanvasListeners`, every pointer/geometry caller
- `ui` — `js/main.js` — substitutions only (line 16 import, lines 4983–4990, 7679, 7757); the file must not grow
- `ui` — `js/types.js`, `js/store.js` — `AppState.fit`, `AppState.effective`
- `ui` — `index.html` — move `div#hintBlock` verbatim; nothing else
- `ui` — `style.css` — the `#canvasHost` block and `.main > .hint`
- `ui` — `css/shell.css` — the focus-mode `#canvasHost` rule
- `ui` — `docs/design/DESIGN.md` — §Content and §Photo proportions
- `ui` — `js/changelog.js` — one RU and one EN line in the current V16.1.0 entry
- `ui` — `tests/js/canvas-fit.test.mjs` (new), `tests/js/display-crop.test.mjs`
- `ui` — `tests/e2e/canvas-fit.mjs` (new)
- `ui` — `package.json` — one script line, `test:e2e:fit`

**Permission note (read before you start).** Your edit allow-list covers
`index.html`, `style.css`, `i18n.js`, `js/**`, `docs/design/**` and
`docs/agents/runs/**`. Three groups above are outside that allow-list but inside
this brief: `css/shell.css`, `tests/**` and `package.json`. The `shell`
permission is granted, and this repository has done exactly this before — see
`docs/agents/runs/2026-12-02-video-overlay-c/implement-frontend.md`. Write those
three path groups with shell file commands (not the edit tool), and list them
under `## Files changed` with a one-line note. Do not edit `.opencode/**`, the
plan, or this brief.

## Cross-layer contract

none — no HTTP surface. The contract between the modules is plan §3, quoted
below, plus the interfaces in each task section.

## Verified facts (orchestrator, at `f94acc8`)

- Preflight: `main_js_lines 11811` (hard maximum 11811), `inline_css 285`,
  `important_css 64`, `patch_tags 265`, `raw_hex_css 48`, `window_globals 513`,
  `cyrillic_html 0`, `emoji 0`, i18n `0`. `:8010` healthy.
- `js/main.js:16` is one import line:
  `import { getRel, clampBox, applyTransform, clampPan, zoomAt, zoomToCenter, zoomReset, zoomFit, zoomToSelection, installCanvasListeners, cropFromOriginal } from './canvas.js';`
  — add `zoomSet` to this same line; no new import line.
- `js/main.js:901` declares `const ZOOM_MIN = 0.5, ZOOM_MAX = 8;`, used only at
  line 4985 (the block being replaced). It becomes unused after the change; leave
  it as it is, do not add or delete code to appease it.
- `js/features/display-crop.js:59` is
  `export function clampPanFor(panX, panY, crop, zoom)` and calls
  `clampAxis(panX, crop.width, zoom)`. `tests/js/display-crop.test.mjs:61-69`
  calls it with a crop object and four arguments; those calls must be rewritten to
  `(panX, panY, viewportW, viewportH, zoom)` and their expected values hold when
  the viewport equals the crop (verified by hand: `(0,0,640,360,1) → {0,0}`,
  `(999,-999,640,360,0.5) → {160,90}`, `(999,-999,640,360,2) → {0,-360}`,
  `(-9999,9999,640,360,2) → {-640,0}`).
- Places in `js/canvas.js` that currently pass `AppState.zoom` into geometry:
  `getRel` (lines 33–36, `toNormalized`), `applyTransform` (86–100,
  `stageTranslate` + `scale`), `clampPan` (109–114), `zoomAt` (116–123),
  `zoomToCenter` (125–128), `zoomToSelection` (132–160), `_handlePinch`
  (174–189), and the `contextmenu` 12 px threshold at line 549
  (`const zoom = window.AppState.zoom || 1; … (12 / zoom) / 640`). See the
  implementation notes below.
- `js/main.js:7679` and `:7757` pass `State.zoom` into
  `visibleTopPx(State.crop, State.panY, State.zoom)`.
- `js/features/blur-draw.js:55` `currentZoom()` returns
  `(w.AppState && w.AppState.zoom) || 1`; it is passed to
  `normalizedRectFromPoints` at line 128.
- `index.html:576` `<div id="canvasHost" …>`; `:586` `<div class="canvas-card"
  id="canvasCard" style="display:none;">`; the whole `<div class="hint"
  id="hintBlock"> … </div>` runs `:651–681` and its closing `</div>` is followed by
  `</div>` (host) and `</main>`. The block contains one inline `style` on each
  legend swatch (`style="border-color:var(…)"`) — that is existing debt; move the
  block verbatim and do not add or remove inline styles.
- `style.css:4003` `.main` is `display:flex; flex-direction:column;
  min-height:0; overflow:hidden; scrollbar-gutter:stable; padding: var(--space-4)
  var(--space-6) 0;`. `:4015–4023` is the current `#canvasHost` block
  (`overflow:auto`, `scrollbar-gutter: stable`, `padding-bottom`,
  `text-align:center`) and `#canvasHost > .hint`. `:954–956` `.canvas-card` is
  `padding: 20px; display: inline-block; border: 1px solid var(--hairline);
  box-shadow: var(--shadow-soft); border-radius: var(--radius-card);`. `:1005`
  `html[data-hide-hints="1"] .hint { display: none; }`. `:2457`
  `html[data-focus-mode="1"] .hint { max-width: 100%; }`.
- `css/shell.css:938–945` is
  `html[data-focus-mode="1"] #canvasHost { display:flex; justify-content:center;
  align-items:flex-start; width:100%; overflow:auto; }` followed by
  `html[data-focus-mode="1"] .canvas-card { flex: 0 0 auto; }`.
- `js/changelog.js:19` starts `{ version: 'V16.1.0', current: true, changes: [`
  with `changesEn` in the same object; the release-contract test compares array
  lengths.
- `package.json` `scripts` already has `typecheck:features`, `test:js`,
  `test:e2e`, `test:e2e:shell`, `test:e2e:fixes`; add `"test:e2e:fit": "node
  tests/e2e/canvas-fit.mjs"`. `"type": "commonjs"` — irrelevant for `.mjs`.
- `tests/js/display-crop.test.mjs` loads `display-crop.js` through a `data:`
  import and has a `near()` helper; `tests/e2e/drag-trash.mjs` has the CDP
  `connectPage`/`evaluate` harness and the `E2E_URL` write guard to copy.
- Plan §1 measured the red state at `:8010` (2026-12-03): 43 px X + 175 px Y
  overflow at 1280×800 with a square crop, 33 px Y at 1440×900, no scroller at
  1920×1080 but a 640 px photo in a 1012 px column.

## Implementation notes that follow from plan §3 (not new scope)

1. **Every scale consumer takes `S = fit × zoom`.** §3: "the caller now passes
   `S` where it used to pass `zoom`." That covers `toNormalized`,
   `stageTranslate`, `normalizedRectFromPoints` and `visibleTopPx`. In
   `js/canvas.js` this means `getRel`, `applyTransform`, `clampPan` (viewport
   size), `zoomAt`/`zoomToCenter` (viewport coordinates), `zoomToSelection`,
   `_handlePinch` (the `k` ratio stays `newZoom/oldZoom`, valid because `fit` is
   constant during a zoom), and the `contextmenu` 12-screen-pixel threshold
   (`12 / S`, not `12 / zoom`). `AppState.zoom` remains the user factor for the
   badge text, the `can-pan` cursor test and the pan clamp's `zoom` argument.
2. `_computeFit` must run at boot while `#canvasCard` is `display:none`; derive
   the card's padding and border from `getComputedStyle`, never from
   `offsetWidth`/`getBoundingClientRect` of the card. `#canvasHost` is the only
   observed element.
3. `--inv-zoom` is `1 / S`.
4. Do not add a transition guard to `_refit`: it is rAF-coalesced and refits on
   every frame of the inspector's 180 ms grid transition by design.
5. The plan's three `git commit` steps (Task 1 Step 6, Task 2 Step 10, Task 3
   Step 3) are superseded: **do not commit**. Leave the working tree
   uncommitted; the orchestrator makes one commit after the gate.

---

## 1. Why (measured, 2026-12-03, `:8010`)

Expanded sidebar (272) + inspector open (300), square crop, `zoom = 1`:

| Window | `#canvasHost` client | Card | Scrollers |
|---|---|---|---|
| 1280×800 | 639×722 | 682×897 (card + 175 px hints) | **+43 X, +175 Y** |
| 1440×900 | 799×832 | 799×865 | **+33 Y** |
| 1920×1080 | 1279×1012 | 1279×1012 | none — but the photo is 640 px tall in 1012 |

A 16:9 crop already scrolls 43 px horizontally at 1280: the card is
`640 + 2×20 padding + 2×1 border = 682` and the column is 639.

Two causes, both in this task:

1. `js/canvas.js::applyTransform` writes `viewport.style.width/height` from
   `crop.width/height` and scales only by `AppState.zoom` — there is no base
   scale, so the photo is always 1 CSS px per storage px.
2. `#canvasHost` is `overflow: auto` and the `.hint` block lives **inside** it,
   below the card, so it both scrolls and eats 143–175 px of height.


## 2. Locked decisions (owner, 2026-12-03)

| # | Decision | Consequence |
|---|---|---|
| D1 | Auto-fit is always on: recompute on window resize, sidebar mode, inspector open/close/drag, focus mode, hints shown/hidden, image switch | one `ResizeObserver` on `#canvasHost` covers every case; no per-feature wiring |
| D2 | Fit may grow the photo up to **2×** (`FIT_MAX = 2`) and no further; floor `FIT_MIN = 0.1` | 4K screens do not turn a 640 asset into mush; the floor keeps pathological windows from producing NaN |
| D3 | **Model B for zoom:** `fit` is 100%; `AppState.zoom` is a user factor `1.0 … 8.0` on top of fit | the badge shows `zoom`, never the effective scale; `default_zoom` (100/150/200/300/400 in project settings) becomes a factor on fit — its existing labels stay correct |
| D4 | The hints block is **kept exactly as is**, but moves out of `#canvasHost` into a footer row of `.main` | it never scrolls and is always visible; it is subtracted from the photo budget |
| D5 | On a layout change the user's zoom factor and the point at the viewport centre are preserved | opening the inspector mid-annotation does not reset the view |
| D6 | Annotation coordinates, the 640 space, `letterbox`, export metadata and the display crop are untouched | no golden contract moves; only display scaling |

Accepted cost of D4: at 1280×800 with expanded sidebar + inspector a square
photo renders ≈475 px (74%); at 1920×1080 ≈800 px (125%). If that is too small
later, the hints block itself must shrink — out of scope here (§6).


## 3. The model

| Symbol | Value | Unit |
|---|---|---|
| `crop` | `{padX, padY, width, height}` from `cropFromOriginal` | 640 space |
| `fit` | `min(availW/crop.width, availH/crop.height, 2)`, clamped to `[0.1, 2]`; `0` when the area is degenerate | scale |
| `zoom` | `AppState.zoom`, user factor, clamped `[1, 8]` | factor |
| `S` | `fit × zoom` — the effective scale | scale |
| viewport | `crop.width × fit` by `crop.height × fit` | CSS px |
| pan | `AppState.panX/panY`, offset of the stage inside the viewport | CSS px |
| stage | always 640×640 DOM, `transform: translate(pan − pad×S) scale(S)` | 640 space × S |

Invariants (assert them in tests):

- At `zoom = 1` the scaled crop exactly fills the viewport: `crop.width × S == viewport.width`.
- `clampPan` uses `size = viewport`, `zoom = AppState.zoom`:
  `stage_screen = viewport × zoom`, so `pan ∈ [viewport − viewport×zoom, 0]`.
  This is why `clampPanFor` takes the viewport size, not the crop.
- Pointer mapping is unchanged in shape: `toNormalized(x, y, crop, panX, panY, S)`
  — the caller now passes `S` where it used to pass `zoom`.
- `visibleTopPx(crop, panY, S)` likewise: same formula, `S` instead of `zoom`.

File ownership:

| File | Responsibility |
|---|---|
| `js/features/canvas-fit.js` (new) | pure: `FIT_MIN`, `FIT_MAX`, `fitForAvailable`, `effectiveScale`, `anchorFromPan`, `panForAnchor` |
| `js/features/display-crop.js` | `clampPanFor` signature: viewport size instead of crop |
| `js/canvas.js` | DOM: apply `fit`/`S`, refit observer, zoom functions |
| `js/main.js` | four call-site substitutions only (see Task 2) |
| `js/features/blur-draw.js` | one substitution: pass the effective scale |
| `index.html`, `style.css`, `css/shell.css` | hints row, host becomes the photo area |

---

## Task 1: pure fit maths

**Files:**
- Create: `js/features/canvas-fit.js`
- Modify: `js/features/display-crop.js` (`clampPanFor` signature and its JSDoc)
- Test: `tests/js/canvas-fit.test.mjs` (new), `tests/js/display-crop.test.mjs` (arg change only)

**Interfaces:**
- Produces (used by Task 2):
  - `export const FIT_MIN = 0.1; export const FIT_MAX = 2;`
  - `fitForAvailable(crop, availW, availH) -> { fit: number, width: number, height: number }`
  - `effectiveScale(fit, zoom) -> number`
  - `anchorFromPan(crop, viewportW, viewportH, scale, panX, panY) -> { x: number, y: number }` (640 space)
  - `panForAnchor(crop, viewportW, viewportH, scale, anchorX, anchorY) -> { x: number, y: number }` (CSS px)
  - `clampPanFor(panX, panY, viewportW, viewportH, zoom) -> { x: number, y: number }`

- [ ] **Step 1: Write the failing test** — `tests/js/canvas-fit.test.mjs`, in the style of the existing `node --test` files:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitForAvailable, effectiveScale, anchorFromPan, panForAnchor } from '../../js/features/canvas-fit.js';

const square = { padX: 0, padY: 0, width: 640, height: 640 };
const wide = { padX: 0, padY: 140, width: 640, height: 360 };
const tall = { padX: 140, padY: 0, width: 360, height: 640 };

test('fit fills the shorter axis', () => {
  assert.deepEqual(fitForAvailable(wide, 800, 800), { fit: 1.25, width: 800, height: 450 });
  assert.equal(fitForAvailable(square, 1000, 1000).fit, 1.5625);
  assert.deepEqual(fitForAvailable(tall, 800, 400), { fit: 0.625, width: 225, height: 400 });
});

test('fit never exceeds 2x', () => {
  assert.deepEqual(fitForAvailable(square, 4000, 4000), { fit: 2, width: 1280, height: 1280 });
});

test('fit floors at 0.1 and returns 0 for a degenerate area', () => {
  assert.equal(fitForAvailable(square, 64, 64).fit, 0.1);
  assert.deepEqual(fitForAvailable(square, 0, 800), { fit: 0, width: 0, height: 0 });
  assert.deepEqual(fitForAvailable(square, 800, 0), { fit: 0, width: 0, height: 0 });
  assert.deepEqual(fitForAvailable(square, -5, -5), { fit: 0, width: 0, height: 0 });
});

test('effective scale multiplies fit by the user zoom', () => {
  assert.equal(effectiveScale(0.75, 2), 1.5);
  assert.equal(effectiveScale(1.25, 1), 1.25);
});

test('anchor and pan are inverse at any fit', () => {
  const a = anchorFromPan(wide, 480, 270, 0.75, 0, 0);
  assert.deepEqual(a, { x: 320, y: 320 });           // crop centre in 640 space
  const p = panForAnchor(wide, 480, 270, 1.5, a.x, a.y);
  assert.deepEqual(p, { x: -240, y: -135 });          // centred at zoom 2
  const back = anchorFromPan(wide, 480, 270, 1.5, p.x, p.y);
  assert.ok(Math.abs(back.x - a.x) < 1e-9 && Math.abs(back.y - a.y) < 1e-9);
});
```

Add to `tests/js/display-crop.test.mjs` (existing file, same helpers):

```js
test('clampPanFor takes the viewport size, not the crop', () => {
  assert.deepEqual(clampPanFor(50, 50, 480, 270, 1), { x: 0, y: 0 });
  assert.deepEqual(clampPanFor(-10000, -10000, 480, 270, 2), { x: -480, y: -270 });
  // and the old numbers hold when the viewport equals the crop:
  assert.deepEqual(clampPanFor(-10000, -10000, 640, 360, 2), { x: -640, y: -360 });
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs`
Expected: FAIL — `Cannot find module .../canvas-fit.js`; the `display-crop` case
returns `NaN` or a wrong clamp because its third argument used to be a crop object.

- [ ] **Step 3: Implement `js/features/canvas-fit.js`**

`// @ts-check`, JSDoc types for every parameter, no DOM access, no imports beyond
`@typedef {import('../types.js').Crop}`. `fitForAvailable` returns
`{ fit: 0, width: 0, height: 0 }` when `availW <= 0 || availH <= 0`; otherwise
`fit = clamp(min(availW/crop.width, availH/crop.height), FIT_MIN, FIT_MAX)` and
`width/height = crop.width*fit / crop.height*fit` (floats, no rounding).

- [ ] **Step 4: Change `clampPanFor` in `js/features/display-crop.js`**

`clampPanFor(panX, panY, viewportW, viewportH, zoom)` → `clampAxis(panX, viewportW, zoom)`, same for Y. `clampAxis` keeps its body (`stage = size * zoom`). Update the JSDoc: `size` is the viewport in CSS px and `zoom` is the **user** zoom, because `stage_screen = viewport × zoom`.

- [ ] **Step 5: Run the tests and the strict typecheck**

Run: `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs`
Expected: PASS, 0 failures.
Run: `npm run typecheck:features`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add js/features/canvas-fit.js js/features/display-crop.js tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs
git commit -m "feat(canvas): pure fit maths for the annotation viewport"
```

## Task 2: wire fit into the canvas, the layout and the call sites

This is one deliverable: fit without the layout change hides the hints, and the
layout change without fit clips the photo. Review them together.

**Files:**
- Modify: `js/canvas.js` (`applyTransform`, zoom functions, `installCanvasListeners`)
- Modify: `js/main.js` (lines 4983–4990, 7679, 7757 — substitutions only)
- Modify: `js/features/blur-draw.js` (line 55)
- Modify: `js/types.js` (AppState), `js/store.js` (initial state)
- Modify: `index.html` (move `div#hintBlock`), `style.css`, `css/shell.css`
- Modify: `docs/design/DESIGN.md` (§Content, §Photo proportions)
- Modify: `js/changelog.js` (one RU + one EN line in V16.1.0)

**Interfaces:**
- Consumes: everything from Task 1.
- Produces: `AppState.fit` (number), `AppState.effective` (number = `fit × zoom`),
  `AppState.zoom` unchanged in name but now a factor on fit; `zoomSet(zoom)` exported
  from `js/canvas.js`; `window.zoomFit` keeps its meaning ("reset to fit").

- [ ] **Step 1: State and types**

`js/types.js` AppState gains `@property {number} fit` and `@property {number} effective`.
`js/store.js` initial state: `fit: 0, effective: 1` (next to the existing `zoom`, `panX`, `panY`).

- [ ] **Step 2: `applyTransform` in `js/canvas.js`**

```js
export function applyTransform() {
  const stage = document.getElementById('canvasStage');
  const crop = _crop();
  if (!window.AppState.fit) _computeFit();            // boot: card may be hidden
  const fit = window.AppState.fit || 1;               // a hidden host must not scale(0)
  const s = fit * window.AppState.zoom;
  window.AppState.effective = s;
  viewport.style.width = crop.width * fit + 'px';
  viewport.style.height = crop.height * fit + 'px';
  const offset = stageTranslate(window.AppState.panX, window.AppState.panY, crop, s);
  stage.style.transform = `translate(${offset.x}px, ${offset.y}px) scale(${s})`;
  stage.style.setProperty('--inv-zoom', (1 / s).toFixed(4));
  // badge keeps showing the user factor (D3)
  const badge = document.getElementById('zoomBadge');
  badge.textContent = Math.round(window.AppState.zoom * 100) + '%';
  badge.setAttribute('aria-label', `${window.t('canvas.zoom.badge')} ${Math.round(window.AppState.zoom * 100)}%`);
  _updateCanvasCursor();
}
```

- [ ] **Step 3: `_computeFit` and `_refit` in `js/canvas.js`**

`_computeFit()` reads `#canvasHost` and `#canvasCard`, subtracts host padding and
the card's padding+border (from `getComputedStyle`, never from `offsetWidth` —
the card may be `display:none`), calls `fitForAvailable`, stores `AppState.fit`
and returns it. No magic 42.

`_refit()`: compute the next fit; if `AppState.fit > 0` take
`anchor = anchorFromPan(crop, oldW, oldH, oldS, panX, panY)` with `oldW/oldH =
crop × AppState.fit` and `oldS = fit × zoom`; otherwise use the crop centre
(`padX + width/2`, `padY + height/2`). Set `AppState.fit`, then
`pan = panForAnchor(crop, newW, newH, newS, anchor.x, anchor.y)`, `clampPan()`,
`applyTransform()`.

- [ ] **Step 4: Pan and zoom functions**

- `clampPan()`: `clampPanFor(panX, panY, crop.width * fit, crop.height * fit, zoom)`.
- `zoomReset()`: `zoom = 1; panX = panY = 0; clampPan(); applyTransform();`
  (at `zoom = 1` the clamp leaves `0,0`, which is the fitted, centred view).
- New `zoomSet(z)` with D5 semantics: clamp `z` to `[1, 8]`, keep the viewport-centre
  anchor (`anchorFromPan` before, `panForAnchor` after), clamp, apply. Use it from
  `main.js` for `default_zoom`.
- `zoomAt(vx, vy, factor)`: the existing formula stays valid — `k = newZoom/oldZoom`
  is also the effective-scale ratio because `fit` is constant; clamp the result to
  `[1, 8]`.
- `zoomToSelection()`: `targetS = min(vw/(bboxW*640*1.3), vh/(bboxH*640*1.3))` with
  `vw,vh` = viewport; `zoom = clamp(targetS/fit, 1, 8)`; pan so the bbox centre lands
  at the viewport centre.
- `ZOOM_MIN = 1`, `ZOOM_MAX = 8`.
- `_updateCanvasCursor()` stays `zoom > 1` (now literally "zoomed past fit").

- [ ] **Step 5: Refit on layout changes**

At the end of `installCanvasListeners()`:

```js
const host = document.getElementById('canvasHost');
if (host && !host.__fitBound) {
  host.__fitBound = true;
  let raf = 0;
  new ResizeObserver(() => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; _refit(); });
  }).observe(host);
}
```

Observe the host only. Never the card (the card's size follows the viewport → loop).

- [ ] **Step 6: Call sites that feed maths**

- `js/main.js:7679` and `:7757`: `visibleTopPx(State.crop, State.panY, State.zoom)`
  → `…, State.effective)`.
- `js/main.js:4983-4990`: replace the three-line default-zoom block with
  `if (dz && Number.isFinite(dz) && dz !== 1.0) zoomSet(dz); else zoomReset();`
  (import `zoomSet` from `./canvas.js` on the existing import line — same line,
  no new line).
- `js/features/blur-draw.js:55`: `currentZoom()` returns `w.AppState.effective || 1`
  and its JSDoc says "effective scale (fit × zoom)".

- [ ] **Step 7: Layout — hints become a footer**

- `index.html`: cut the whole `<div class="hint" id="hintBlock"> … </div>`
  (`index.html:651-681`, including the legend) and paste it immediately after the
  closing `</div>` of `#canvasHost`, still inside `.main`. Do not retype a single
  character of its content.
- `style.css` W2a block: `#canvasHost` becomes a fixed, non-scrolling photo area:

```css
#canvasHost {
  flex: 1 1 auto; min-height: 0; min-width: 0;
  display: flex; align-items: center; justify-content: center;
  overflow: hidden;                 /* was: auto */
  scrollbar-gutter: auto;           /* was: stable - there is no scrollbar now */
  padding: var(--space-1);          /* 4px halo so the card shadow is not clipped */
}
.main > .hint { flex: 0 0 auto; margin: var(--space-3) auto var(--space-2); text-align: left; }
```

  Delete the old `#canvasHost > .hint` rule (its margins move to `.main > .hint`).
  `html[data-hide-hints="1"] .hint { display: none }` stays as it is.
- `css/shell.css` focus mode (~938): `html[data-focus-mode="1"] #canvasHost`
  keeps `display: flex`, `justify-content: center`, and becomes
  `align-items: center; overflow: hidden;`.

- [ ] **Step 8: Docs and changelog**

- `docs/design/DESIGN.md` lines 257–260: replace "the stage inside `#canvasHost`
  scrolls within the content column … `scrollbar-gutter: stable` keeps chrome
  width constant" with: the canvas never scrolls; the photo is fitted to the
  space left by the toolbar, sidebar/rail, inspector and hints row, capped at 2×;
  hints are a fixed footer row.
- Same file, after the "Photo proportions (16.0 W5)" paragraph: add the unit
  contract — `fit ≤ 2`, `zoom 1…8` on top of fit, viewport `crop × fit`, pan in
  viewport px, `S = fit × zoom` feeds the 640-space maths.
- `js/changelog.js` V16.1.0: one RU line and one EN line, same array positions
  (release-contract test compares lengths). RU: «Фото автоматически подгоняется
  под свободное место: сайдбар, инспектор, тулбар и подсказки учтены, скроллов
  у холста больше нет; 100% — фото целиком.» EN: "The photo now fits the free
  space automatically — sidebar, inspector, toolbar and hints are accounted for,
  the canvas no longer scrolls, and 100% means the whole photo."

- [ ] **Step 9: Verify in the browser, then gate**

```powershell
powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Restart
python scripts/check_ui_rules.py
python scripts/check_i18n.py
npm run typecheck:features
py -3.13 -m pytest -q -m "not slow and not ml"
node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs
```

Expected: every ratchet counter at or below the pre-change numbers
(`main_js_lines` 11811, `inline_css` 285, `raw_hex_css` 48, `window_globals` 513),
i18n 0, typecheck clean, pytest unchanged.

In the browser at `:8010` (Chrome DevTools MCP), for each window size 1280×800,
1440×900, 1920×1080, and for inspector open **and** closed, run in the console:

```js
const h = document.getElementById('canvasHost'), c = document.getElementById('canvasCard');
const hr = h.getBoundingClientRect(), cr = c.getBoundingClientRect();
({ overflowX: h.scrollWidth - h.clientWidth, overflowY: h.scrollHeight - h.clientHeight,
   inside: cr.left >= hr.left && cr.top >= hr.top && cr.right <= hr.right && cr.bottom <= hr.bottom,
   badge: document.getElementById('zoomBadge').textContent })
```

Expected: `overflowX === 0`, `overflowY === 0`, `inside === true`, `badge === "100%"`.
Repeat once with a 9:16 crop, once with hints hidden, once in focus mode
(`Ctrl+\`), once after dragging the inspector to 380 px, once at 1024×700 (narrow),
once after `Ctrl+Plus` ×3 (badge 195%+, `can-pan` cursor, anchor unchanged),
and once after switching from a 16:9 image to a square one (viewport matches the
new crop, pan centred, badge back to 100%).

Note: `_refit` is rAF-coalesced and deliberately runs on every frame of the
inspector's 180 ms grid transition; that is the smooth refit, not a bug. Do not
add a transition guard.

- [ ] **Step 10: Commit**

```bash
git add js/canvas.js js/main.js js/types.js js/store.js js/features/blur-draw.js \
        index.html style.css css/shell.css docs/design/DESIGN.md js/changelog.js
git commit -m "feat(canvas): fit the photo to the free space, hints as a footer"
```

## Task 3: machine-check the no-scroll contract

**Files:**
- Create: `tests/e2e/canvas-fit.mjs`
- Modify: `package.json` (`"test:e2e:fit": "node tests/e2e/canvas-fit.mjs"`)

**Interfaces:**
- Consumes: the running app on `:8010`, Chrome with `--remote-debugging-port=9222`
  (`scripts/chrome-debug.ps1`).
- Produces: a pass/fail script, no product change.

Reuse the CDP harness at the top of `tests/e2e/drag-trash.mjs` (copy the
`connectPage`/`evaluate` helpers; no new dependency). The script refuses any URL
other than `http://127.0.0.1:8010/` unless `E2E_ALLOW_WRITES=1`, exactly as that
file does.

- [ ] **Step 1: Write the script**

For each `[1280,800]`, `[1440,900]`, `[1920,1080]` and each inspector state
(`#inspectorToggleBtn` click), assert:

```js
const h = document.getElementById('canvasHost'), c = document.getElementById('canvasCard');
const s = { x: h.scrollWidth - h.clientWidth, y: h.scrollHeight - h.clientHeight };
const ok = s.x === 0 && s.y === 0 && c.getBoundingClientRect().right <= h.getBoundingClientRect().right + 0.5;
const fit = window.AppState.fit;
const vp = document.getElementById('canvasViewport').getBoundingClientRect();
({ ok, ...s, fit, badge: document.getElementById('zoomBadge').textContent,
   widthMatches: Math.abs(vp.width - window.AppState.crop.width * fit) < 1 })
```

Print one line per combination and exit 1 on the first failure. Read the target
from `E2E_URL` (default `http://127.0.0.1:8010/`) and refuse anything else unless
`E2E_ALLOW_WRITES=1`, exactly like `drag-trash.mjs`.

- [ ] **Step 2: Run it**

Run: `powershell -ExecutionPolicy Bypass -File scripts/chrome-debug.ps1` (once),
then `npm run test:e2e:fit`.
Expected: PASS at all six combinations, exit code 0.

The red state is already recorded in §1: 43 px of X overflow at 1280 (both crops),
43 + 175 px at 1280 with a square crop, 33 px of Y at 1440. If you want to see the
script fail, check out the base commit in a separate worktree
(`git worktree add ../pdb-base <base>`) and point `E2E_URL` at an instance built
from it — never `stash` or `reset` this tree.

- [ ] **Step 3: Commit**

```bash
git add tests/e2e/canvas-fit.mjs package.json
git commit -m "test(canvas): assert the photo fits without scrollbars at 1280/1440/1920"
```

## 5. Acceptance — Definition of Done for this change

- [ ] `#canvasHost` has `scrollWidth === clientWidth` and `scrollHeight === clientHeight`
      at 1280×800, 1440×900, 1920×1080 and 1024×700, with the inspector open and
      closed, in both themes, for square, 16:9 and 9:16 crops.
- [ ] The photo and its card shadow are fully inside the host; nothing is clipped by
      `overflow: hidden`.
- [ ] Hints are visible below the photo, never inside the scroll area, and
      `Настройки → Скрыть подсказки` still hides them and grows the photo.
- [ ] Badge reads 100% on load for every window size; `+`/`-`/`Ctrl+0`/`Z` behave as
      in §3; after resizing while zoomed the same animal stays centred.
- [ ] Pointer accuracy: draw, move and resize a box at 1280 (fit < 1) and at 1920
      (fit > 1); a box drawn over a visible frame edge lands exactly on it. Blur
      regions drawn at fit ≠ 1 cover the drawn area.
- [ ] Keyboard: `Ctrl+0` returns to 100%, focus ring visible, no new tab stop.
- [ ] Reduced motion: no animation on refit; the resize is instant.
- [ ] `python scripts/check_ui_rules.py`, `python scripts/check_i18n.py`,
      `npm run typecheck:features`, `py -3.13 -m pytest -q -m "not slow and not ml"`,
      `node --test tests/js/*.test.mjs` all green.
- [ ] No golden contract touched: `services/file_service.letterbox`, `config.FIXED_SIZE`,
      annotations still 0..1 of the 640 space, export metadata unchanged.

## 6. Out of scope

- Shrinking or restyling the hints block (owner chose D4; a compact one-line
  variant was measured at +120 px of photo height at 1280×800 and can be a
  follow-up).
- The preview modal (`/display`), the video player overlay, thumbnails — their
  own fit rules are already in place and are not touched.
- Rendering the photo from the 1200–2000 px display asset instead of the 640
  stage: a real sharpness win, but it changes the coordinate pipeline and needs
  its own ADR.

---

## Acceptance

The plan's §5 (quoted above) is the Definition of Done. In addition:

1. **One deliverable, one tree.** All three plan tasks are implemented in the
   same working tree with no intermediate commit. `git status --short` lists only
   the paths in `## Ownership` (plus this run folder, which the orchestrator
   owns).
2. **`js/main.js` does not grow.** It ends at or below 11811 lines. The only
   edits are the four substitutions in plan Task 2 Step 6 and one name (`zoomSet`)
   added to the existing import line at line 16. No new line, no new function, no
   new wiring block in `main.js`.
3. **Ratchet and i18n.** `python scripts/check_ui_rules.py` shows every counter at
   or below the preflight numbers below (`main_js_lines ≤ 11811`); `python
   scripts/check_i18n.py` is `0`.
4. **Types and tests.** `npm run typecheck:features` is clean (strict, no implicit
   `any`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`);
   `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` is
   green; `py -3.13 -m pytest -q -m "not slow and not ml"` is green;
   `npm run test:e2e:fit` exits 0 at all six window/inspector combinations.
5. **No golden contract touched.** `services/file_service.letterbox`,
   `config.FIXED_SIZE`, the 0..1 annotation space, `original_*` metadata and the
   export metadata are untouched; no Python file and no `/display` path changes.

## Verification commands

- `python scripts/check_ui_rules.py` — every counter at or below preflight
- `python scripts/check_i18n.py` — `0`
- `npm run typecheck:features` — clean
- `py -3.13 -m pytest -q -m "not slow and not ml"` — green (`python` on PATH is
  3.15 without fastapi; use `py -3.13`)
- `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` — green
- `npm run test:e2e:fit` — exit 0 (needs `scripts/chrome-debug.ps1` and `:8010`)
- Browser assertions in plan §5 for 1280×800, 1440×900, 1920×1080, 1024×700,
  inspector open/closed, both themes, 16:9, 9:16, hints hidden, focus mode, and
  one zoomed state (`Ctrl+Plus` ×3)

## Preflight numbers (at `f94acc8`)

```
emoji 0 | inline_css 285 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11811 (hard maximum 11811) | i18n 0
```

`inline_css` may stay at 285 (the hint block is moved, not rewritten; no inline
style is added). `main_js_lines` must not exceed 11811.

## Environment

- `:8000` is the owner's instance — never touch, restart or probe it.
- `:8010` only: `powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1
  -Start|-Restart|-Status`. The orchestrator starts/restarts it; you do not.
  If it is down, verify what you can and say so in the report.
- `python` on PATH is 3.15 without fastapi; every pytest run is
  `py -3.13 -m pytest …` (3.13.1, fastapi 0.143.0, pytest 9.2.0). The two guard
  scripts run with plain `python`.
- Node v24: `node --test …`, `npm run typecheck:features`.
- e2e: `powershell -ExecutionPolicy Bypass -File scripts/chrome-debug.ps1`
  (DevTools on `127.0.0.1:9222`), then `npm run test:e2e:fit`. The script must
  refuse any URL other than `http://127.0.0.1:8010/` unless `E2E_ALLOW_WRITES=1`,
  exactly like `tests/e2e/drag-trash.mjs`.
- No model inference, training, pipeline run or download.
- Visual states the visual auditor will capture: 1280×800, 1440×900, 1920×1080,
  1024×700; inspector open and closed; light and dark; square, 16:9 and 9:16
  crops; hints visible and hidden; focus mode; one zoomed state (`Ctrl+Plus` ×3).

## Owner decisions already made

1. D1–D6 (plan §2) are locked by the owner on 2026-12-03. Do not re-litigate the
   2× cap, model B for zoom, the hints-as-footer move or the anchor preservation.
2. One brief, one implementer round, one commit. The plan's per-task commits
   collapse into the orchestrator's single commit after the gate.
3. The file list above is the whole scope; plan §6 is out.
4. No ADR: no golden contract moves.
5. The hints block is kept exactly as it is (D4) — moved, never retyped,
   restyled or shortened.

## Stop conditions

Report instead of guessing when:

- a golden contract from `AGENTS.md` §2 would have to change, or the `/display`
  pipeline would have to move;
- `js/main.js` would have to grow;
- the fit would need a new dependency, a new i18n key, a new token, a new id or a
  new `window.*` global;
- a path outside `## Ownership` would have to change;
- a plan step contradicts the code, the design docs or `AGENTS.md`;
- the visual result at 1280×800 with the hints row (photo ≈ 74%) looks
  unacceptable to you — describe it, do not compensate by shrinking the hints;
- `:8010` cannot be started.

## Report

Write the full report to
`docs/agents/runs/2026-12-03-canvas-fit/implement-frontend.md` in English, using
the headings in your agent file, and return a summary of at most ten lines.
