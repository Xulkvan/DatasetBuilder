# implement-frontend — canvas-fit (2026-12-03)

## Status

done

## Files changed

- `js/features/canvas-fit.js` — new pure module: `FIT_MIN`, `FIT_MAX`, `fitForAvailable`, `effectiveScale`, `anchorFromPan`, `panForAnchor`; no DOM, `// @ts-check`, strict.
- `js/features/display-crop.js` — `clampPanFor(panX, panY, viewportW, viewportH, zoom)`; JSDoc now says `size` is the fitted viewport in CSS px and `zoom` is the user factor.
- `js/features/blur-draw.js` — `currentZoom()` returns `AppState.effective` (fit × zoom); the typedef and JSDoc follow.
- `js/canvas.js` — `_computeFit`/`_refit`, fit-aware `applyTransform`, `clampPan`, `zoomAt`, `zoomToCenter`, `zoomSet`, `zoomToSelection`, `getRel`, contextmenu threshold, `ResizeObserver` on `#canvasHost`; `ZOOM_MIN = 1`.
- `js/main.js` — substitutions only: `zoomSet` added to the existing line 16 import; the default-zoom block collapsed to one line; `visibleTopPx(..., State.effective)` at the two chrome call sites. 11811 → 11803 lines.
- `js/types.js`, `js/store.js` — `AppState.fit`, `AppState.effective` (`fit: 0, effective: 1`).
- `index.html` — the whole `div#hintBlock` moved verbatim out of `#canvasHost` to a footer of `.main`; no character of its content edited.
- `style.css` — `#canvasHost` is a fixed, non-scrolling, centred photo area (`overflow: hidden`, no gutter, `--space-1` halo); `#canvasHost > .hint` replaced by `.main > .hint`; stale W2a comment updated.
- `docs/design/DESIGN.md` — §Content now says the canvas never scrolls; new §Canvas fit unit contract after §Photo proportions.
- `js/changelog.js` — one RU and one EN line in the current V16.1.0 entry, same array index.
- `css/shell.css` — focus-mode `#canvasHost`: `align-items: center`, `overflow: hidden`. *Written with shell commands (brief grants this path; see `2026-12-02-video-overlay-c`).*
- `tests/js/canvas-fit.test.mjs` — new pure contract test. *Written with shell commands.*
- `tests/js/display-crop.test.mjs` — `clampPanFor` calls now pass the viewport size; new viewport-size test. *Written with shell commands.*
- `tests/e2e/canvas-fit.mjs` — new CDP e2e (write guard identical to `drag-trash.mjs`). *Written with shell commands.*
- `package.json` — one script: `"test:e2e:fit": "node tests/e2e/canvas-fit.mjs"`. *Written with shell commands.*

Run folder: `docs/agents/runs/2026-12-03-canvas-fit/` (brief, journal, this report). Scratch probe scripts used for the browser matrix were deleted.

## What changed

- Task 1 / §3 interfaces → `js/features/canvas-fit.js`; `fitForAvailable` returns a zero fit for a degenerate box, clamps to `[0.1, 2]`, and returns floats; `clampPanFor` takes the fitted viewport, so `stage_screen = viewport × zoom` keeps its old body.
- Task 2 Step 1 → `AppState.fit` / `AppState.effective` in types and the initial store.
- Task 2 Step 2 → `applyTransform` sizes the viewport to `crop × fit`, writes `translate(pan − pad×S) scale(S)`, `--inv-zoom = 1/S`, and still prints the user factor on the badge.
- Task 2 Step 3 → `_computeFit` reads only computed styles for the host padding and card padding+border (the card is `display:none` at boot), stores `fit`, and returns it. `_refit` captures the viewport-centre anchor, recomputes, re-anchors, clamps and applies.
- Task 2 Step 4 → `clampPan` uses `crop × fit` as the viewport; `zoomReset` is the fitted view; new `zoomSet(z)` (D5 anchor, `_ensureFit` first so a stored `default_zoom` on a freshly switched image anchors against the right fit) handles `default_zoom`; `zoomAt` keeps `k = newZoom/oldZoom` (valid because fit is constant); `zoomToSelection` works from the viewport size; `ZOOM_MIN = 1`.
- Task 2 Step 5 → one rAF-coalesced `ResizeObserver` on `#canvasHost` in `installCanvasListeners`; the card is never observed.
- Task 2 Step 6 → the four `main.js` substitutions (+ the import name) and `blur-draw` now pass the effective scale into the 640-space maths.
- Task 2 Step 7 → the hints block is a footer row of `.main`; the host is the photo area with a 4px shadow halo; focus mode centres the card and no longer scrolls.
- Task 2 Step 8 → DESIGN §Content/§Canvas fit and the RU+EN changelog line.
- Task 3 → `tests/e2e/canvas-fit.mjs` + `npm run test:e2e:fit`; it refuses non-`:8010` URLs unless `E2E_ALLOW_WRITES=1`, and calls `Page.bringToFront` because a hidden tab does not run `requestAnimationFrame` (the refit is rAF-coalesced by design).

## Skills used

none — this is a precisely specified change to existing vanilla modules; the brief and plan §3 carried the method, and the visual/motion decisions were already locked (no new motion, no new component). I worked from `docs/design/DESIGN.md`, `docs/design/motion-spec.md` and `docs/apple-hig-digest.md` instead of a general skill.

## HIG check

- Glass is the functional layer → no new material: the host and card stay solid; nothing glassy added.
- Motion explains a change or does not happen → the refit is a direct transform write with no transition; `prefers-reduced-motion` produces the same complete static state (measured `animations = 0`).
- Contrast checked, not eyeballed → no colour, token or surface changed; only fit/padding of existing surfaces.
- Never colour alone → the badge still carries the numeric percentage plus its `aria-label`; no state shown by colour alone.
- Nothing auto-dismisses on a timer → unchanged.
- Every gesture has an on-screen and keyboard equivalent → no new gesture; the existing zoom buttons/`+`/`-`/`Ctrl+0`/`Z` now operate on the user factor, and `zoomSet` is the same code path as the buttons.
- Precision → pointer mapping, blur and box chrome all receive `S = fit × zoom`; a real drawn box lands within 0.00 screen px of the pointer at fit 0.94 and 1.25.
- Loading finishes before it is noticed → n/a (no new async surface).
- One modal at a time → n/a.

## Verification

- `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` → `tests 25 / pass 25 / fail 0`.
- `npm run typecheck:features` → exit 0, no diagnostics.
- `python scripts/check_ui_rules.py` → `emoji 0 | inline_css 285 | important_css 64 | patch_tags 265 | raw_hex_css 48 | cyrillic_html 0 | window_globals 513 | main_js_lines 11803` — `OK: no UI debt regression.`
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0).`
- `py -3.13 -m pytest -q -m "not slow and not ml"` → `1116 passed, 4 skipped in 247.85s` (skips: prometheus ×2, symlinks ×2).
- `npm run test:js` → `tests 267 / pass 267 / fail 0`.
- `npm run test:e2e:fit` → `6/6 combinations passed`, three consecutive green runs after the harness fix:
  `1280×800 closed/open: scroll 0×0, host 950×569 / 650×537, badge 100%`;
  `1440×900 closed/open: 0×0, host 1110×669 / 810×669`;
  `1920×1080 closed/open: 0×0, host 1590×849 / 1290×849`; `inside=true` and `widthMatches/heightMatches=true` everywhere.
- Browser matrix (scratch CDP script, removed after the run; `:8010`, 17/17 PASS):
  - square crop, inspector open at 1280×800 → photo 487 px (76% of 640), steady-state revoked cost accepted, hints untouched;
  - 9:16 (real 1080×1920 image, `padX=140`) → 274×487, 0×0 overflow;
  - image switch 16:9 → square → viewport 487×487, pan 0,0, badge 100%;
  - hints hidden → fit 0.7616 → 0.9381, photo 487 → 600;
  - focus mode → host 1222×615, photo 565×565, 0×0;
  - dark theme → photo 487×487, 0×0;
  - inspector dragged to 380 → photo 520×293, 0×0;
  - `+` ×3 → 195%, `can-pan`, centre-anchor drift 1.0e-5 of 640 (≈0.006 px, layout rounding);
  - `Ctrl+0` → 100%, `can-pan` off;
  - 1024×700, inspector open → photo 419×419, 0×0, fit 0.6553;
  - reduced motion + resize → refit complete at 250 ms, photo 619×619 in a 1060×619 budget, `getAnimations()` on host/card = 0;
  - draw a box at fit 0.938 and at fit 1.249 → stored rect matches the pointer with max error 0.00 px; both boxes undone;
  - resize while zoomed (156% → 156%) → centre-anchor drift 2.6e-6 of 640.
- One e2e run failed once at `1920×1080 inspector open` (`scroll=20`), because the CDP-created tab was hidden and `requestAnimationFrame` did not run, so the rAF-coalesced refit had not executed when the measure ran. Fixed in the harness with `Page.bringToFront`; the product refits on the next frame when the tab becomes visible, which is the intended behaviour. Two subsequent runs are green.

## Acceptance

- No scroll at 1280/1440/1920/1024, inspector open and closed → **pass** (e2e + matrix, `scrollWidth − clientWidth === 0` and `scrollHeight − clientHeight === 0` in every combination).
- Photo and card shadow inside the host, nothing clipped → **pass**: `inside=true` at all sizes; the 4px halo fully contains `--shadow-soft` = `--elev-1` (`0 1px 2px`).
- Hints below the photo, never in the scroll area; "Скрыть подсказки" still hides and grows the photo → **pass** (`hintOutside=true`, `hintVisible=true`; hide → fit 0.7616 → 0.9381).
- Badge 100% on load for every size; `+`/`-`/`Ctrl+0`/`Z` per §3; resize while zoomed keeps the same animal → **pass** (e2e badge 100% everywhere; `+` ×3 = 195%, `Ctrl+0` = 100%; zoomed resize drift 2.6e-6 of 640; `Z` shares the rewritten `zoomToSelection`).
- Pointer accuracy at fit < 1 and fit > 1; box on a frame edge lands on it; blur regions cover the drawn area → **pass** for the shared mapping: `getRel` maps viewport corners to `pad/640` exactly at fit 0.938 and 1.249, and a real drawn box stored its pointer position with 0.00 px error. Blur drawing consumes the same `normalizedRectFromPoints` with `AppState.effective` (no separate maths to diverge); no blur region was written to the demo data to prove it.
- Keyboard: `Ctrl+0` → 100%, focus ring visible, no new tab stop → **pass**: `Ctrl+0` verified; no focusable element, id or `tabindex` was added, so tab order and its ring are unchanged.
- Reduced motion: no animation on refit; resize instant → **pass** (`getAnimations()` = 0 and the refit completes in one frame).
- All five verification commands + `node --test tests/js/*.test.mjs` green → **pass** (numbers above).
- No golden contract touched → **pass**: no Python file, no `/display`, no letterbox/crop/export change; annotations remain 0..1 of the 640 space (only display scaling changed).

## Deviations from the brief

- `main.js` block: the plan says "replace lines 4983–4990" with `if (dz && …) zoomSet(dz); else zoomReset();`, but that range ends inside the `else`, which would leave `zoomReset();` and `}` orphaned. I replaced the whole `if/else` (4983–4992). Net effect is the intended single line and the file *shrinks* by 8 lines (11803 ≤ 11811).
- `tests/js/canvas-fit.test.mjs` loads `canvas-fit.js` through a `data:` URL (as `display-crop.test.mjs` does) instead of a direct import: `package.json` is `"type": "commonjs"`, so a direct `import` of an app `.js` module raises "Named export not found". Test content is otherwise the plan's.
- `applyTransform` recomputes `fit` when the crop key changes, not only when `fit === 0`, and `zoomSet` runs the same check first; without it an image switch to a different aspect (or a stored `default_zoom` applied at that moment) would anchor against the previous crop's fit. The plan's snippet only covers the boot case; the plan's review case 3 needs the refit.
- The plan snippet guards the observer with `host.__fitBound`; I used a module-level `_fitObserved` flag for the same once-only semantics, avoiding a custom property on a DOM node.
- `#canvasHost` also got `min-width: 0` next to `min-height: 0`. In the grid/flex column an auto minimum would let a wide card keep the column from shrinking; the plan's block omitted it and the host is a flex item, not a block.
- The W2a comment line in `style.css` contains a pre-existing double-encoded dash (`W2a вЂ”`); I left those bytes alone and rewrote only the words after it, so the diff does not re-encode the file.
- The brief/plan call the browser check "`Ctrl+Plus` ×3". `Ctrl+Plus` is browser page zoom and is not intercepted by the app; the app's shortcut is plain `+` (`keyboard.js:244` clamps the zoom on fit). I verified `+` ×3 → 195% and `Ctrl+0` → 100%.

## Blocked on the other half

none

## Open questions

none

## Next-step risk

If `.canvas-card`'s `--shadow-soft` is ever raised above `--elev-1`'s 2px blur, the 4px host halo must grow with it or the shadow will clip against `overflow: hidden`.
