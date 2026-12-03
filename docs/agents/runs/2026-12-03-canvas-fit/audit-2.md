# Audit 2 — canvas-fit (code half, round 2)

- **Id:** 2026-12-03-canvas-fit
- **Round:** 2 (after `fix-1`)
- **Audit plan:** code+visual — this report is the code half only; the visual
  auditor owns the picture at 1024×700.
- **Base commit:** `f94acc8` (working tree uncommitted)
- **Auditor:** auditor (code)

## Verdict

`PASS WITH NOTES`

No `P0` and no `P1`. The fix is one CSS rule in an owned file, the layer the
visual finding asked for, and it is the cause fix rather than a symptom patch:
the inset is on `.main`, so both consumers the finding named — `#canvasHost`
(the photo budget) and `.main > .hint` (the footer row) — move together, and the
existing `ResizeObserver` refits with no new JS. Measured live at `:8010`:
1024×700, drawer open, the card and hint end at 689.6 px while the drawer starts
at 724 px (34.4 px clear), `#canvasHost` scrolls 0×0, badge 100%; neutralising
the rule puts the hint right edge at 912.8 px and flips the new `occluded`
assertion to `true`, so the guard is not vacuous. `js/main.js` is still 11803
lines, every ratchet counter is at or below preflight, and no file outside
`css/shell.css`, `docs/design/DESIGN.md` and `tests/e2e/canvas-fit.mjs` changed
this round. One `P2` (the e2e never asserts that the drawer it claims to test is
actually open) and three `P3` notes below; none blocks the change.

## Tree-SHA256

```
sha256:d34364b4ed907eb1b5af5b7846ff66cade46dceaac93a798629478e3d63e9ea4
```

Recomputed with
`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/agents/runs/2026-12-03-canvas-fit/brief.md`.
It matches the orchestrator's pre-audit value exactly, so this report audits the
same tree the orchestrator froze. Also re-run with the orchestrator's exact form,
`--exclude docs/agents/runs` only, before and after writing this report: same
value (the brief is already covered by the first exclude, which is why the extra
flag does not change the hash).

## Acceptance re-check

### The visual `P1` (the only blocking finding in round 1)

| Item | Result | Evidence |
|---|---|---|
| 1024×700, inspector open: photo, card and hints fully visible, nothing behind the drawer, no scroll | **pass on the code side** (picture owned by `visual-auditor`) | Live CDP at `:8010`, 1024×702, drawer open: `#canvasHost` 76 → 689.6, `.main > .hint` 76 → 689.6, drawer 724 → 1024, host scroll 0×0, badge `100%`, hint not a descendant of the host, fit 0.6584. Same state with the rule neutralised (constructed stylesheet, `padding-right:24px`): hint right **912.8**, drawer left 724, `occluded=true`; restoring it returns 324 px and `occluded=false`. This is the round-1 failure geometry reproduced and closed. |
| The rule is the cause fix, not a symptom patch | **pass** | The inset is applied to `.main`, the ancestor of both the photo area and the hint footer; the host width (and therefore the fit) and the hint wrap solve themselves through the existing `ResizeObserver` (`js/canvas.js:702-710`). The drawer's width, z-index, scrim and open/close logic are untouched. |
| The new e2e line covers the state | **pass, with a caveat** | `tests/e2e/canvas-fit.mjs` now includes `[1024,700]` (`:150`) and `occluded` in the failure condition (`:166`); `npm run test:e2e:fit` prints `1024x700 inspector open … host=614x437 card=606x359 occluded=false` and exits 0. Caveat in `P2`/`P3` below: the script does not assert that the open iteration really opened the drawer. |

### Brief `## Acceptance`

| # | Bullet | Result | Evidence |
|---|---|---|---|
| 1 | One deliverable, one tree; only ownership paths in `git status --short` | **pass** | 13 modified paths of the ownership list + 3 new source/test files + the run folder. No Path outside the brief; this round only `css/shell.css`, `docs/design/DESIGN.md`, `tests/e2e/canvas-fit.mjs` (and the fix report) moved. |
| 2 | `js/main.js` ≤ 11811 and only the four substitutions + `zoomSet` on line 16 | **pass** | `11803` lines, `git diff --numstat js/main.js` = `4 12`, hunk headers `@@ -13,7` (import), `@@ -4981,15 +4981,7` (default-zoom block), `@@ -7676`, `@@ -7754` — byte-identical to round 1. |
| 3 | Ratchet at/below preflight; i18n 0 | **pass** | `emoji 0`, `inline_css 285`, `important_css 64`, `patch_tags 265`, `raw_hex_css 48`, `cyrillic_html 0`, `window_globals 513`, `main_js_lines 11803`; `check_i18n` `0`. No baseline file written, no `--write-baseline`. |
| 4 | Strict typecheck, unit tests, pytest and e2e green | **pass** | `npm run typecheck:features` exit 0; `node --test …` 25/25; `py -3.13 -m pytest -q -m "not slow and not ml"` 1116 passed, 4 skipped; `npm run test:e2e:fit` 8/8, exit 0 (see Checks). |
| 5 | No golden contract touched | **pass** | No Python file in the diff; `letterbox`, `FIXED_SIZE`, the 0..1 space, `original_*`, export metadata, migrations and `/display` are unchanged. |

### Plan §5 (Definition of Done, quoted by the brief)

| Bullet | Result | Evidence |
|---|---|---|
| No scroll at 1280×800, 1440×900, 1920×1080, 1024×700, inspector open/closed, both themes, square/16:9/9:16 | **pass (machine + live), themes by visual** | e2e 8/8 `scroll=0x0`; live at 1024/902/702 with the drawer open and closed `scroll=0x0`; the rule is theme-independent spacing and no colour/surface was added. |
| Photo and card shadow fully inside the host; nothing clipped by `overflow:hidden` | **pass** | e2e `inside=true` 8/8; live card/hint right edges 34.4 px left of the drawer; the 4 px host halo and the card-chrome subtraction are unchanged from round 1. |
| Hints below the photo, never in the scroll area; `Скрыть подсказки` still hides them and grows the photo | **pass (code+e2e)** | e2e asserts `hintOutside` and `hintVisible` in all 8 lines; live hint top 572.8 (below the host bottom 560.8) at 1024 open; `html[data-hide-hints="1"] .hint { display:none }` untouched (`style.css:1005`), fix-1 measured the growth. |
| Badge 100%; `+`/`-`/`Ctrl+0`/`Z`; resize while zoomed keeps the same animal centred | **pass (code + round-1 visual)** | Badge 100% in every e2e/live line; no zoom code changed this round (`js/canvas.js`, `js/main.js` diffs identical to round 1); anchor preservation verified visually in round 1. |
| Pointer accuracy at fit < 1 and > 1; blur regions at fit ≠ 1 | **not verifiable by code audit** | Interaction accuracy belongs to `visual-auditor`; this round changes only padding, not the 640-space maths (`toNormalized` still receives `State.effective`). |
| Keyboard: `Ctrl+0`, focus ring, no new tab stop | **pass (code)** | No markup or element was added or moved into the tab order this round; round 1 measured 0 focusables inside `#hintBlock`. |
| Reduced motion: refit instant, no animation | **pass** | The added rule is spacing only — no `transition`/`animation`; `_refit` writes styles directly. Opening the drawer produces one extra host resize and one rAF-coalesced refit, with no travel. |
| All five commands green | **pass** | See Checks I ran. |
| No golden contract touched | **pass** | As brief acceptance 5. |

### The `.main` padding rule — review of the change itself

- **Specificity / cascade.** `html[data-inspector-overlay="1"] .c-window .c-workspace > .c-content.main` is (0,4,1). It beats `.main` (0,1,0, `style.css:4004`), the legacy `@media (max-width:1100px) .main` (0,1,0, `:2006`), `@media (max-width:720px) .main` (0,1,0, `:4031`) and `html[data-focus-mode="1"] .main` (0,2,1, `:2459`). It sits inside the existing `@media (width < 1100px)` block (`css/shell.css:868-902`) next to the drawer rule it mirrors, and no later rule sets `padding-right` on `.main`. Only `padding-right` is overridden, so `padding-top/left/bottom` keep `.main`'s own values.
- **Value.** `calc(var(--space-6) + min(300px, 100vw - 52px))` = 24 + 300 = 324 px at 1024 (measured), exactly the drawer's `width: 300px; max-width: calc(100vw - 52px)` two lines above plus the column's own right gutter. `--inspector-w` is the *persisted column* width (240–380) and must not be used here, as the comment says.
- **Band 1100–1280.** The rule is off (measured at 1100 and 1102: `padding-right:24px`, the inspector is a 260 px grid column at x = 840, host right 806, no occlusion). No gap at the boundary because it is the same media query as the overlay itself.
- **700–1100.** Measured at 902 and 702 with the drawer open: host 492 / 304 px, hint wraps to 175 / 275 px tall, card and hint stay left of the drawer, `scroll=0x0`. The photo is smaller because the hints now wrap more — the accepted D4 cost, not a defect.
- **Very narrow.** Chrome would not size the window below ~502 CSS px. At 502 the column is 450 px, the inset is still 324, and the host is 104×42 px with `fit` at the `FIT_MIN` floor 0.1, so the 64×64 viewport is clipped vertically by `overflow:hidden` (scrollHeight−clientHeight = 166). The binding constraint there is the hint height plus the D2 floor, not this rule. Algebraically the inset alone exceeds the column at ≤ ~400 px. Both are below the documented 1024 minimum and below the pre-fix usability of the drawer (`max-width:100vw−52px`); note only.
- **Focus mode.** Entering focus mode closes the overlay (`js/features/inspector-shell.js:480-489`), so `data-inspector-overlay` is `0` and the rule is inert; there is at most an unpainted microtask where both attributes are set.
- **Refit.** No JS: the padding narrows `.main`'s content box, `#canvasHost` is a stretch flex child, the existing `ResizeObserver` fires and `_refit` re-centres on the D5 anchor. Measured: fit 0.7397 → 0.6584 at 1024 when the drawer opens, and back on close.
- **Toolbar.** The shell toolbar is a sibling of `.c-workspace` (`index.html:144`), not a child of `.main`, so this rule cannot reflow it; measured toolbar width 1024 px with no zone overflow and no overlap at 1024 and 902. The narrow toolbar layout (`NARROW_WIDTH = 1180`, `js/features/toolbar-overflow.js:25`) is already engaged below 1100. The pre-existing visual P2 (the drawer also covers the toolbar's right end / `#inspectorToggleBtn`) is unchanged by this round and stays out of scope.

### Scope and diff review

- `git diff --numstat`: `css/shell.css 11 2`, `docs/design/DESIGN.md 12 5`, plus the 11 files byte-identical to round 1 (`js/main.js 4 12`, `index.html 2 1`, `style.css 13 9`, `js/canvas.js 159 15`, …).
- The arithmetic reconciles exactly with audit-1's 219/53: round 1 shell.css was 2/2 and DESIGN 10/3; this round adds the 9-line comment+rule, 2 DESIGN lines and 2 DESIGN replacements → 230/55 now. Nothing else moved.
- `git diff --check` exit 0. The new rule adds no hex, no `!important`, no inline style, no token, no `[PATCH:]` anchor, no i18n key, no global, no dependency; `css/shell.css` is in the brief's ownership list and the rule is confined to the `< 1100px` block.
- Deferred from round 1 and still deferred (not silently fixed): the image-switch pan under a non-100% project `default_zoom` (`js/main.js` diff unchanged, `zoomSet` call site untouched); the e2e hint seeding (`pdb_hide_hints` still absent at `tests/e2e/canvas-fit.mjs:104-106`); the render-before-refit order (`js/canvas.js`/`main.js` diffs unchanged); the missing owner/date comment on the changed `clampPanFor` test (`tests/js/display-crop.test.mjs:61-76` still has none).

## Findings

| Severity | Location | What is wrong | Why it matters | What a correct fix looks like | Evidence |
|---|---|---|---|---|---|
| **P2** | `tests/e2e/canvas-fit.mjs:158-168` | The loop never asserts that the state it is testing is the state it asked for. `ok` does not include `inspShown`, and the printed line omits it, so the "open" iteration passes whether or not the drawer opened (a modal/tour leaves `layerOwnsScreen()` true and `openOverlay()` returns early — `js/features/inspector-shell.js:264-274`). | This is the regression guard for the round-1 P1; a vacuous "open" pass would hide a recurrence of exactly the failure it exists to catch. | Add `&& m.inspShown === (state === 'open')` to `ok` and print `inspShown`; optionally fail when the open click changed nothing. | My own first click on a fresh, unsuppressed tab was silently ignored (the second opened the drawer), and the e2e cannot tell a no-op apart from success. |
| **P3** | `tests/e2e/canvas-fit.mjs:161-165` | A fixed `sleep(500)` is used to let a rAF-coalesced refit land in a throttled automation tab. The 1280×800 "open" line prints the *closed* geometry (`host=950x569`, `fit=0.9381`, identical to the closed line; the open host measures 652 px in a 1282 px window) — the measurement was taken mid-transition/pre-refit, not in the settled state. | The pass/fail predicates stay safe (a stale smaller fit is still `inside`), but the printed fit is not the layout, so a future shrink direction could produce a false failure. | Wait for settle instead of a constant: poll until `#canvasHost` `clientWidth` and `AppState.fit` agree (`Math.abs(viewport.width − crop.width*fit) < 1`) across two reads ~2 rAFs apart. | `npm run test:e2e:fit` output: 1280 open equals 1280 closed; a manual 1280 run reached `host 652→952→652` and `fit 0.9412/1.3150/0.9412` after 700 ms per step. |
| **P3** | `css/shell.css:945-946` | The comment above the focus-mode `#canvasHost` rule still says "the content column is the only scroller", but `.main` is `overflow: hidden` (`style.css:4008`) and `#canvasHost` was changed to `overflow: hidden`; nothing scrolls. | The same stale claim was just removed from `docs/design/DESIGN.md` §Focus mode; leaving it in the CSS contradicts the doc the fix just corrected. | Rewrite the comment to the no-scroll contract (the host is the photo area, the card hugs the fitted image, hints are a footer). | The declaration three lines below it; `docs/design/DESIGN.md:242-244`; `.main` computed `overflow: hidden` at 1024. |
| **P3** | `tests/e2e/canvas-fit.mjs:104-106` | Carried over from audit-1: `pdb_hide_hints` is still not seeded, so a run after someone hid the hints at `:8010` fails on `hintVisible` for an unrelated reason. | A gate that can go red because of a user setting is noise; the failure message looks like a layout regression. | Add `localStorage.setItem('pdb_hide_hints','0')` next to the tour flag. | The `openPage` script only sets `pdb_tour_done`. |
| **P1** | — | none | — | — | — |
| **P0** | — | — | — | — | — |

Write-guard check for `tests/e2e/canvas-fit.mjs`: `/^http:\/\/127\.0\.0\.1:8010\//` with `process.exit(2)` unless `E2E_ALLOW_WRITES === '1'` (lines 21-27), character-for-character the same as `tests/e2e/drag-trash.mjs:19-25`. The script opens only `APP`; my run reached `:8010` only. The repo-wide `hints` and `toolbar` findings from round 1 are untouched.

## Checks I ran

| Command | Exact result |
|---|---|
| `git status --short` | the 13 modified ownership paths + `docs/agents/runs/2026-12-03-canvas-fit/`, `js/features/canvas-fit.js`, `tests/e2e/canvas-fit.mjs`, `tests/js/canvas-fit.test.mjs`; HEAD still `f94acc8` |
| `git diff --stat` / `--numstat` | 13 files, `230 insertions(+), 55 deletions(-)`; `css/shell.css 11 2`, `docs/design/DESIGN.md 12 5`; all other per-file counts identical to round 1 |
| `git diff --check` | exit 0 |
| `python scripts/check_ui_rules.py` | `emoji 0 · inline_css 285 · important_css 64 · patch_tags 265 · raw_hex_css 48 · cyrillic_html 0 · window_globals 513 · main_js_lines 11803` → `OK: no UI debt regression.` |
| `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 0).` |
| `npm run typecheck:features` | `tsc --noEmit -p tsconfig.features.json`, exit 0, no diagnostics |
| `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` | `tests 25`, `pass 25`, `fail 0`, `duration_ms 199.6677` |
| `py -3.13 -m pytest -q -m "not slow and not ml"` | `1116 passed, 4 skipped in 321.68s (0:05:21)` |
| `npm run test:e2e:fit` | `8/8 combinations passed`, exit 0; 1024 open: `scroll=0x0 host=614x437 card=606x359 viewport=564x317 fit=0.8819 badge=100% inside=true occluded=false widthMatches=true heightMatches=true hint=true` |
| `python scripts/agent_tree_hash.py …` | `sha256:d34364b4ed907eb1b5af5b7846ff66cade46dceaac93a798629478e3d63e9ea4` |
| Live CDP at `:8010`, 1024×702 drawer open/closed | open: `padRight 324`, host 76→689.6, hint 76→689.6, drawer 724→1024, `scroll 0x0`, badge 100%, fit 0.6584; closed: padRight 24, host 76→989.6, fit 0.7397 |
| Non-vacuity probe (same tab, constructed stylesheet `padding-right:24px`) | `padRight 24`, hint right **912.8** vs drawer left 724, `occluded=true`; restored → `324`, `false`; `scroll` stayed 0×0 in both |
| Live CDP at 902 / 702 / 1100 / 1102 / 1280 | 902: 324/0×0/no occlusion; 702: 324/0×0/no occlusion; 1100 & 1102: 24 px, inspector a 260 px column, no occlusion; 1280: toggle gives host 652↔952 and fit 0.9412↔1.3150 |
| `ruff check .` | not run — no Python file changed in the diff |
| `npm run test:js` | not re-run — `node --test` covered the two touched suites; no other JS test file changed |

## Notes for the owner

1. The `300px` inset mirrors the drawer rule two lines above; a shared custom property would be a new token (a brief stop condition), and the new `occluded` assertion is the drift guard. The comment names the mirror, so I did not raise it.
2. The P2/P3 fixes are two small e2e edits (assert `inspShown`, wait for settle) and one comment; none changes product behaviour, and the visual auditor's round-2 picture still owns the 1024 state.
3. Fix-1 wrote `css/shell.css` with the editor rather than the shell-command workaround the brief prescribes and disclosed it in `fix-1.md`; the tree is what the audit checks and the journal already owns that permission decision.
4. `js/main.js:901` still declares the unused `ZOOM_MIN/ZOOM_MAX` pair, as the brief instructed; a later cleanup can reclaim that line.
5. The e2e's 1280 line is the one place where the harness, not the product, is visibly unwell — it is the strongest argument for the P2/P3 above.
