# Audit 1 — canvas-fit (code half)

- **Id:** 2026-12-03-canvas-fit
- **Round:** 1
- **Audit plan:** code+visual — this report is the code half only; the
  visual auditor runs in parallel.
- **Base commit:** `f94acc8` (working tree uncommitted)
- **Auditor:** auditor (code)

## Verdict

`PASS WITH NOTES`

No `P0` and no `P1`. All ratchet counters are at or below preflight, `js/main.js`
shrank by 8 lines (`11811 → 11803`), every scale consumer now receives
`S = fit × zoom`, the hint block was moved without changing a character of its
content, and the golden contracts are untouched. One `P2` behavioural edge
(the image-switch pan under a non-100% project `default_zoom`) and three `P3`
notes are recorded below; none blocks the change.

## Tree-SHA256

```
sha256:4a743647154a09f9357cc80a36fac85813560c6b193aba1bb39bb667138be07c
```

Recomputed with
`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/agents/runs/2026-12-03-canvas-fit/brief.md`.
It matches the orchestrator's pre-audit value exactly, so this report audits the
same tree the orchestrator froze.

## Acceptance re-check

### Brief `## Acceptance`

| # | Bullet | Result | Evidence |
|---|---|---|---|
| 1 | One deliverable, one tree; `git status --short` lists only ownership paths (+ the run folder) | **pass** | HEAD is still `f94acc8`; status is exactly the 13 modified paths of the ownership list plus the 3 new source/test files and `docs/agents/runs/2026-12-03-canvas-fit/`. No path outside the brief. |
| 2 | `js/main.js` ≤ 11811 and only the four Task 2 Step 6 substitutions + `zoomSet` on the existing import line | **pass** | `11803` lines (HEAD `11811`); `git diff --numstat js/main.js` = `4 12`; the diff has exactly four hunks: line 16 import (`zoomSet` added to the same line), `4983-4992` block collapsed to one line, `7671`, `7749` (`State.zoom → State.effective`). No new function, wiring block or import line. |
| 3 | `check_ui_rules` every counter at/below preflight; `check_i18n` = 0 | **pass** | See `## Checks I ran`: `main_js_lines 11803`, `inline_css 285`, `important_css 64`, `patch_tags 265`, `raw_hex_css 48`, `cyrillic_html 0`, `window_globals 513`, `emoji 0`; i18n `0`. Baseline file was not rewritten. |
| 4 | Strict typecheck clean; `node --test` green; pytest green; `npm run test:e2e:fit` exits 0 at six combinations | **pass (e2e not re-run by audit)** | `npm run typecheck:features` exit 0; `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` 25/25; `py -3.13 -m pytest -q -m "not slow and not ml"` 1116 passed, 4 skipped; `npm run test:js` 267/267. `test:e2e:fit` needs the live `:8010` instance + CDP Chrome; I did not start/stop a server and did not run it (see Notes). The script is reviewed statically in Findings. |
| 5 | No golden contract touched | **pass** | No Python file in the diff; `services/file_service.letterbox`, `config.FIXED_SIZE`, export metadata, migrations, `/display` and `original_*` untouched. Only display scaling in `js/canvas.js` + layout/test/docs. |

### Plan §5 (Definition of Done, quoted by the brief)

| Bullet | Result | Evidence |
|---|---|---|
| No scroll at 1280×800, 1440×900, 1920×1080, 1024×700, inspector open/closed, both themes, square/16:9/9:16 | **not verifiable by code audit** | Browser layout; `visual-auditor` owns it. `tests/e2e/canvas-fit.mjs` covers 1280/1440/1920 × inspector. Statically the host is `overflow:hidden` and the card is sized to `crop×fit + card chrome` from computed styles (`js/canvas.js:62-72`, `178-179`). |
| Photo and card shadow fully inside the host, nothing clipped by `overflow:hidden` | **pass (static geometry)** | `_computeFit` subtracts host padding and the card's padding+border (`js/canvas.js:62-72`); host halo `padding: var(--space-1)` = 4px (`style.css:4025`) vs shadow extent ≈3px (`--elev-1: 0 1px 2px`, `style.css:84,114`). Visual confirms at render time. |
| Hints below the photo, never in the scroll area; `Скрыть подсказки` still hides them and grows the photo | **pass (static)** | `index.html:649-687`: `</div>` for `#canvasHost` now at 651, `div#hintBlock` at 653, still inside `.main`; `git diff -- index.html` changes exactly two `</div>` lines, so the block is byte-identical. `style.css:4027` `.main > .hint`; hide rule `style.css:1005` unchanged; the `ResizeObserver` refits when the host grows (`js/canvas.js:702-710`). Rendering owned by `visual-auditor`. |
| Badge 100% on load; `+`/`-`/`Ctrl+0`/`Z` per §3; resize while zoomed keeps the same animal centred | **pass (code), runtime not verifiable** | Load path `zoomReset()` when `default_zoom` is unset (`js/main.js:4984`), badge prints `zoom`, not `S` (`js/canvas.js:184-186`); `ZOOM_MIN=1`, `ZOOM_MAX=8` (`js/canvas.js:17`); `_refit` captures/restores the viewport-centre anchor (`js/canvas.js:89-105`); keyboard `+`/`-`/`Ctrl+0`/`Z` unchanged (`keyboard.js:8-12,244-245`). Visual confirms. |
| Pointer accuracy at fit < 1 and fit > 1; a box on a visible edge lands on it; blur regions cover the drawn area at fit ≠ 1 | **not verifiable by code audit** | Interaction accuracy belongs to `visual-auditor`/browser. I verified the maths all receive `S` (see below) and the pure `toNormalized`/`clampPanFor` tests pass; implementer claims 0.00 px browser error. |
| Keyboard: `Ctrl+0` → 100%, focus ring visible, no new tab stop | **pass (code)** | `keyboard.js:8-12` → `zoomReset`; no interactive node was added or moved into the tab order. Ring is rendering (`visual-auditor`). |
| Reduced motion: no animation on refit, resize instant | **pass** | `_refit` writes the transform directly with no transition; the CSS diff adds no `transition`/`animation`, and no component rule animates `width/height` of the card/host. |
| All five commands green | **pass except e2e** | See Checks; e2e not re-run by the audit (reason above). |
| No golden contract touched | **pass** | Same as brief acceptance 5. |

### Plan §3 maths (verified by hand and by the tests)

- `fitForAvailable`: degenerate box (`avail ≤ 0` or `crop ≤ 0`) → `{fit:0,width:0,height:0}`;
  otherwise `clamp(min(availW/w, availH/h), 0.1, 2)`, floats not rounded
  (`js/features/canvas-fit.js:42-48`). Tests cover 1.25, 1.5625, 0.625, 2, 0.1, 0.
- `effectiveScale(fit, zoom) = fit × zoom` (`canvas-fit.js:56-58`).
- `anchorFromPan` / `panForAnchor` are exact inverses:
  `u = (screen − pan)/S + pad` and `pan = screen − (u − pad)·S`
  (`canvas-fit.js:74-101`); the round-trip test passes at 1e-9.
- `clampPanFor(panX,panY,viewportW,viewportH,zoom)` keeps `clampAxis`'s
  `stage = size × zoom`, so `pan ∈ [viewport − viewport·zoom, 0]`
  (`display-crop.js:64-69,92-96`). Test `clampPanFor takes the viewport size…`
  passes, including the old numbers when viewport = crop.
- Every scale consumer receives `S`, not the user zoom and not fit alone:
  `getRel → toNormalized(..., effective)` (`canvas.js:112-117`), `applyTransform`
  (`174-181`), `clampPan` (viewport size + user zoom, `197-205`), `zoomAt`
  (`k = nz/old` valid because fit is constant, `207-215`), `zoomToCenter`
  (viewport centre, `227-230`), `zoomSet` (`anchorFromPan`/`panForAnchor`,
  `239-255`), `zoomToSelection` (`targetS = min(vw/targetW, vh/targetH)`,
  `zoom = targetS/fit`, `panForAnchor`, `257-290`), pinch (`k` ratio,
  `304-319`), context-menu threshold `12/S/640` (`679-687`), `--inv-zoom = 1/S`
  (`181`), `visibleTopPx(..., State.effective)` (`main.js:7671,7749`), blur
  `currentZoom() → AppState.effective` (`blur-draw.js:53-56,128-131`).
  `box-chrome.visibleTopPx` is `padY − panY/S` (`box-chrome.js:37-40`), so `S` is
  the correct input.
- `AppState.zoom` stays the user factor for the badge, `can-pan` (`zoom > 1`)
  and the `clampPan` zoom argument. `AppState.effective` is written only in
  `applyTransform`; the store initialises it to `1` (`js/store.js:54-56`).

### Boot safety

- `applyTransform` calls `_ensureFit()` before reading fit; fit is computed from
  `getComputedStyle`/`clientWidth` only, never from the card's box, so a
  `display:none` card at boot is safe (`canvas.js:62-83,167-181`).
- `fit || 1` guards `scale(0)`; `--inv-zoom` is `1/S`, finite because
  `S ≥ 0.1` (`FIT_MIN`) or the 1 fallback (`canvas.js:173-181`).
- `_refit` falls back to the crop centre when no fit is known and bails to
  `applyTransform` if the next fit is 0 (`canvas.js:93-98`).
- The observer watches `#canvasHost` only, is module-flag-guarded, and is
  rAF-coalesced (`canvas.js:698-710`). The host's box is determined by `.main`
  flex sizing, and the card's size follows the viewport, so the observed box
  does not depend on the card → no feedback loop.
- `zoomReset()` = `zoom 1, pan 0,0`; `zoomFit` = `zoomReset`; `default_zoom`
  100/150/200/300/400 maps to factors `1/1.5/2/3/4`; values below 1 clamp to 1
  (`canvas.js:231-255`, `index.html:970-974`).

## Findings

| Severity | Location | What is wrong | Why it matters | What a correct fix looks like | Evidence |
|---|---|---|---|---|---|
| **P2** | `js/main.js:4983-4984` + `js/canvas.js:239-255` | On an image switch, `zoomSet(default_zoom)` keeps the **previous image's** pan as the D5 anchor. If the user had panned the previous image in a project whose `default_zoom` is 150–400%, the new image opens off-centre (clamped by `clampPan`), where the old code explicitly centred it (`panX = crop.width*(1-zoom)/2`). The 100% default (`zoomReset`) path is correct. | A visible behaviour change in a supported project setting, and plan §Review focus #3 says an image switch should reset the pan to centred. It is a consequence of the brief's own instruction to call `zoomSet(dz)` here, not of an improvised deviation. | When the crop key changes, reset `panX/panY` to 0 before the stored default zoom is applied (e.g. compare `_fitCropKey` and run `zoomReset()` semantics first, or set the pan to the crop centre anchor), then apply `dz`. Needs owner sign-off because it edits the brief-prescribed call site. | `selectImage` sets `State.crop` at `main.js:4953`, never resets pan; `zoomSet` anchors from `AppState.panX/panY` (`canvas.js:246-252`); base block in `git show HEAD:js/main.js` lines 4983-4992 centred the pan. No test covers a non-100% default on switch; `tests/e2e/canvas-fit.mjs` only sees the load state and never switches crops. |
| **P3** | `tests/e2e/canvas-fit.mjs:100-104,133,158` | The script asserts `hintVisible` but only seeds `pdb_tour_done`; it never forces `pdb_hide_hints=0`. The Chrome debug profile is persistent, so a run after someone hid hints at `:8010` fails for a reason unrelated to the change. | A machine check that can go red because of a user setting is a flaky gate, and the failure message would look like a layout regression. | Add `localStorage.setItem('pdb_hide_hints','0')` to the `Page.addScriptToEvaluateOnNewDocument` source next to the tour flag. | `openPage` source only sets `pdb_tour_done`; `MEASURE` returns `hintVisible`, and `ok` requires it. The implementer's three green runs imply the setting happened to be off. |
| **P3** | `js/main.js:4976` vs `js/canvas.js:167-181` | `renderBoxes()` runs before `applyTransform()` on an image switch, so the first render's `chrome-inside` decision at `main.js:7671/7749` uses the *previous* image's `effective` (and pan) for the new crop. | Only affects the chrome-row placement of boxes within ~30px of the visible top, and self-corrects on the next `updateBoxInPlace`; the ordering **predates** this change (the old code passed a stale `zoom` too), but `fit` makes the stale scale larger because it varies with crop aspect. | Render the boxes after `applyTransform()`, or recompute `chrome-inside` once after the fit is set. Out of the brief's four-substitution `main.js` allowance, so this is a note for a follow-up, not an implementer fault. | Call order in `selectImage`: `renderBoxes()` at 4976, `zoomSet`/`zoomReset` (which call `applyTransform`) at 4984; `renderBoxes` reads `State.effective` at 7671/7749; `applyTransform` is the only writer of `effective` (`canvas.js:175`). |
| **P3** | `tests/js/display-crop.test.mjs:61-76` | The contract test whose call signature changed to the new `clampPanFor(viewportW, viewportH, …)` form carries no comment naming the owner decision and its date. | The audit rule asks changed contract tests to record why the contract moved; without it a later reader cannot tell an authorised signature change from a weakened test. | Add one line above the changed tests, e.g. `// V16.1.0 canvas fit (owner decision D1–D6, 2026-12-03): clampPanFor takes the viewport, not the crop.` | `git diff tests/js/display-crop.test.mjs` shows the signature rewrite and the new test with no owner/date comment; the expected values were kept identical, so no assertion was weakened. |
| P1 | — | none | — | — | — |
| P0 | — | none | — | — | — |

Write-guard check for `tests/e2e/canvas-fit.mjs`: the guard is
`/^http:\/\/127\.0\.0\.1:8010\//` with `exit 2` unless `E2E_ALLOW_WRITES === '1'`
(lines 19-25), identical to `tests/e2e/drag-trash.mjs:19-25`. The only target it
opens is `APP`; it never navigates, evaluates on, or reloads another tab, so it
cannot mutate `:8000`. (A bare `http://127.0.0.1:8010` without the trailing
slash is refused — conservative, not a hole.)

## Checks I ran

| Command | Exact result |
|---|---|
| `git status --short` | `M css/shell.css`, `M docs/design/DESIGN.md`, `M index.html`, `M js/canvas.js`, `M js/changelog.js`, `M js/features/blur-draw.js`, `M js/features/display-crop.js`, `M js/main.js`, `M js/store.js`, `M js/types.js`, `M package.json`, `M style.css`, `M tests/js/display-crop.test.mjs`, `?? docs/agents/runs/2026-12-03-canvas-fit/`, `?? js/features/canvas-fit.js`, `?? tests/e2e/canvas-fit.mjs`, `?? tests/js/canvas-fit.test.mjs` |
| `git diff --stat` | 13 files, `219 insertions(+), 53 deletions(-)`; `js/main.js` `+4 −12` |
| `git diff --check` | exit 0 (no whitespace errors) |
| `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` | `tests 25`, `pass 25`, `fail 0`, `duration_ms 252.73` |
| `npm run typecheck:features` | `tsc --noEmit -p tsconfig.features.json`, exit 0, no diagnostics |
| `npm run test:js` | `tests 267`, `pass 267`, `fail 0`, `duration_ms 962.66` |
| `python scripts/check_ui_rules.py` | `emoji 0 \| inline_css 285 \| important_css 64 \| patch_tags 265 \| raw_hex_css 48 \| cyrillic_html 0 \| window_globals 513 \| main_js_lines 11803` → `OK: no UI debt regression.` |
| `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 0).` |
| `py -3.13 -m pytest -q -m "not slow and not ml"` | `1116 passed, 4 skipped in 253.69s (0:04:13)` |
| `python scripts/check_agent_roster.py` | `agent roster: clean (8 agents, 7 subagents)` |
| `python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/agents/runs/2026-12-03-canvas-fit/brief.md` | `sha256:4a743647154a09f9357cc80a36fac85813560c6b193aba1bb39bb667138be07c` |
| `node --check tests/e2e/canvas-fit.mjs` / `node --check tests/js/canvas-fit.test.mjs` / module-parse of `js/canvas.js` + `js/main.js` | exit 0 each |
| `git show HEAD:js/main.js` line count vs working tree | 11811 → 11803 lines (`splitlines`, same counter `check_ui_rules` uses) |
| Hint-block move | `git diff -- index.html` = one added and one removed `</div>`; no other line of the block in the diff → bytes unchanged |
| `npm run test:e2e:fit` | **not run by the audit** — needs the live `:8010` instance and the `:9222` Chrome debug profile; I may not start/stop servers. Implementer reports 6/6 over three runs; the script and its write guard were reviewed statically. |
| `ruff check .` | not run — no Python file changed in the diff |

## Notes for the owner

1. `js/main.js:901` now declares `const ZOOM_MIN = 0.5, ZOOM_MAX = 8;` with no
   reader; the brief explicitly told the implementer to leave it, so a later
   cleanup can delete one more `main.js` line.
2. The e2e script was not re-run by this audit (no server lifecycle rights); the
   `6/6` figure remains the implementer's claim. The visual auditor owns the
   full browser matrix (1024×700, dark/light, 16:9/9:16, hints hidden, focus).
3. The 4px host halo leaves only ~1px of headroom over `--shadow-soft` (2px blur,
   1px y-offset); if that token or `--elev-1` grows, `#canvasHost` padding must
   grow with it (implementer flagged the same risk).
4. `_computeFit` reads computed styles only, as required for the `display:none`
   card at boot — no `offsetWidth`/`getBoundingClientRect` of the card.
5. The hint block is moved verbatim; its five pre-existing inline swatch styles
   are unchanged, which is why `inline_css` stays at 285.
