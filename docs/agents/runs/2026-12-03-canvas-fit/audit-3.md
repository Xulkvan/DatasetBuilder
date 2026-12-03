# audit-3 — canvas auto-fit (code half, round 3, test harness only)

- **Id:** 2026-12-03-canvas-fit
- **Round:** 3 — delta audit after `fix-2` (`tests/e2e/canvas-fit.mjs` only)
- **Audit plan:** code+visual — this is the code half; the picture at 1024×700
  belongs to `visual-auditor`.
- **Base commit:** `f94acc8` (working tree uncommitted, nothing staged)
- **Preflight (at `f94acc8`):** `main_js_lines 11811`, `inline_css 285`,
  `important_css 64`, `patch_tags 265`, `raw_hex_css 48`, `window_globals 513`,
  `cyrillic_html 0`, `emoji 0`, i18n `0`

## Verdict

`PASS`

No `P0`, `P1`, `P2` or `P3` raised this round. The delta is one untracked test
file and nowhere else; that file's three claimed fixes are real, bounded and
non-vacuous, and every assertion it had at round 2 is still in `ok` with two
additional conditions on top. I ran the suite three times myself: all three are
byte-identical, `8/8`, exit 0, and the settled geometry is now the open geometry
(`1280x800 inspector open` prints `host=650x537 fit=0.9381`, not the round-2
closed-geometry artefact `host=950x569`). I re-proved the 1024 occlusion guard
live and independently of the harness: with the `.main` inset neutralised the
card/hint right edges move from 685.8/689.6 px to 926.4/912.8 px while the
drawer stays at 724 and `#canvasHost` still reports `scroll=0x0`, so the new
predicate is the only thing that catches that regression — and it does
(`occluded` flips `false → true`). The write guard still refuses a non-`:8010`
target with exit 2. `main_js_lines` is 11803, every ratchet counter is at or
below preflight, i18n is 0, the strict typecheck and 25 unit tests are green.
The owner-accepted, deferred visual `P1` (the drawer covering the toolbar's right
end) was not re-litigated.

## Tree-SHA256

```
sha256:f48d6762de25e63d70ee382887ddf196570c25803fcbab43b0f22fe16788ee15
```

Recomputed with the orchestrator's exact form,
`python scripts/agent_tree_hash.py --exclude docs/agents/runs`, before and after
writing this report in its exact form, and also with
`--exclude docs/agents/runs --exclude docs/agents/runs/2026-12-03-canvas-fit/brief.md`.
All three prints are the line above, identical to the value handed to me, so this
report audits the tree the orchestrator froze. The round-2 value was
`sha256:d34364b4…3e9ea4` (audit-2), the round-1 value `sha256:4a743647…8be07c`
(audit-1).

## Acceptance re-check

### A. The tree delta since `d34364b4…` is `tests/e2e/canvas-fit.mjs` only

| Item | Result | Evidence I saw |
|---|---|---|
| Only `tests/e2e/canvas-fit.mjs` changed since round 2 | **pass** | `git status --porcelain`: the same 17 entries as audit-2 (13 modified ownership paths, 3 untracked source/test files, `docs/agents/runs/2026-12-03-canvas-fit/`); nothing staged (`git diff --cached` empty); HEAD still `f94acc8`. Per-file `LastWriteTime` of all 16 hash-relevant files: every one is `≤ 03.12.2026 05:38:59`, i.e. before audit-2 was written (`06:00:07`); the only source file newer than audit-2 is `tests/e2e/canvas-fit.mjs` (`06:28:32`). |
| No product file, JS module, CSS, HTML, doc body or `package.json` changed | **pass** | `git diff --numstat` reproduces audit-2's per-file counts exactly (`css/shell.css 11 2`, `docs/design/DESIGN.md 12 5`, `index.html 2 1`, `js/canvas.js 159 15`, `js/main.js 4 12`, `style.css 13 9`) and its totals (`13 files changed, 230 insertions(+), 55 deletions(-)`), plus the round-1-unchanged counts now recorded per file (`changelog 2/0`, `blur-draw 3/3`, `display-crop 9/4`, `store 2/0`, `types 2/0`, `package.json 1/0`, `display-crop.test 10/4`). `git diff --check` exit 0. |
| The file's own diff is the three fixes only | **pass** | Read all 274 lines. It contains exactly (1) the `measureSettled` machinery replacing `sleep(500)` (`:38-41`, `:128-211`, `:230`), (2) the drawer preconditions and `inspShown`/`drawerOk` (`:141-147`, `:222-249`), (3) the `pdb_hide_hints` seed (`:117-119`). Matrix `:213` (`1280/1440/1920/1024 × closed/open`), write guard `:30-36`, `openPage`, `waitFor`, `connectPage` and every assertion in `ok` are the round-2 shape. |
| File content matches what fix-2 says it restored | **pass** | `Get-FileHash tests/e2e/canvas-fit.mjs` = `674ac89cd215f16703d5d239941054ea5fcc34d2033c6697e2627a649213a221`, byte-identical to the hash `fix-2.md:218` reports after its mutation experiments were reverted — the file under audit is the tree the non-masking proofs were run against. |

Limit of the method, stated plainly: a tree hash can show *that* the tree moved,
not *which* entry moved, and the round-2 manifest (per-file hashes) was never
recorded, so the claim cannot be localised by hash arithmetic alone. What I did
instead is independent corroboration: unchanged path set, unchanged per-file diff
counts, and an mtime ordering in which no product file postdates audit-2. No tool
in this pipeline writes a file without touching its mtime, so the only surviving
escape would be a same-length edit with a forged timestamp; I found no trace of
one and read the product diff itself for anything unrelated. Reported as a note,
not a finding.

### B. The three harness fixes, line by line

| Claim | Result | Evidence I saw |
|---|---|---|
| **P3 settle** — no fixed measurement sleep; bounded; cannot hang | **pass** | `sleep(500)` is gone; `sleep` survives only as the 100 ms poll interval (`:41`, `:197`) and inside `waitFor` (`:98`), never as a measurement delay. Each read (`MEASURE`, `:130-170`) awaits two real `requestAnimationFrame`s (`:132`). `measureSettled` (`:183-211`) is a `while (Date.now() - started < SETTLE_TIMEOUT_MS)` loop with a 10 s default and returns on `stable >= 2` (`:190-195`); it accepts only after three consecutive settled reads with `previous.hostWidth === sample.hostWidth`. A stalled rAF cannot hang the script: every CDP call is capped by `CALL_TIMEOUT_MS` (20 s, `:39`, `:66-77`) and its timer is cleared on resolve and reject (`:73-74`); every page is closed in `finally` `/json/close` (`:85-90`, `:258-268`). Bound proven live: `E2E_SETTLE_TIMEOUT_MS=10 node tests/e2e/canvas-fit.mjs` → `FAIL 1280x800 ERROR layout did not settle within 10ms: 1280x800 closed last={…}`, `0/1`, exit 1. |
| The settle check is the measurement that is asserted (no window between them) | **pass** | `:230` binds the returned sample, `:237-239` asserts on that same object, `:250-256` prints it. `settledState` (`:172-175`) re-uses the assertion predicates (`ox===0`, `oy===0`, `inside`, `fit>0`, `widthMatches`, `heightMatches`) — no separate, weaker notion of "settled". |
| The settle requirement is not cosmetic | **pass** | In the 10 ms run the *single* early read reported `host=798x569` (a mid-transition width between the open `650` and closed `950` hosts) with `inside=true` and `widthMatches=true`. That is exactly the round-2 `P3` artefact: a lone read can be self-consistent and still be the wrong layout. Three consistent reads plus a stable host width is what removes it. |
| **P2 vacuous open** — a missing element or an unopened drawer fails | **pass** | `ok` gains `m.inspShown === (state === 'open')` (`:239`), evaluated at all four widths, and `drawerOk` for the overlay regime (`:234-236`: `width < 1100`, matching the product's `@media (width < 1100px)` at `css/shell.css:868`). `inspShown` is `display !== "none"` **and** a non-zero rect (`:143-144`) — the right test for a `position: fixed` drawer, which reports `offsetParent === null` on screen. A missing `#canvasHost`/`#canvasCard`/`#hintBlock`/`#inspector`/`#canvasViewport`/`#zoomBadge` or a missing `window.AppState` throws inside `MEASURE` (`:133-160`) and is reported as `ERROR`/`FAIL`, never as a pass. The `aria-expanded` wait (`:226-228`) is a real state signal, not an optimistic one: `sync()` writes every toggle's `aria-expanded` from `isVisible()` (`js/features/inspector-shell.js:204-234`), and `openOverlay()` returns **before** `sync()` when a layer owns the screen (`:272-274`), so a swallowed click leaves the attribute at `false` and times out (5 s) instead of passing. Live, independently of the harness: 1024×700 closed → `inspShown=false overlay=0 display=none`; open → `inspShown=true overlay=1 display=flex drawer 724,0 300x700`. |
| **P3 hints seed** — the key and polarities are the product's | **pass** | Seed `:118` `localStorage.setItem('pdb_hide_hints','0')` next to `pdb_tour_done`. The product reads exactly that key and compares to `'1'`: `js/theme-init.js:10`, `js/theme.js:36`; the setter writes `'1'`/`'0'` (`js/theme.js:38`). So the seed forces "hints visible" and cannot no-op on a renamed key. The seed runs via `Page.addScriptToEvaluateOnNewDocument` before the app's own scripts (`:117-120`). All 8 lines of all three of my runs print `hint=true`. |
| Write guard still refuses non-`:8010` unless `E2E_ALLOW_WRITES=1` | **pass** | `:33-36` is the same test as `tests/e2e/drag-trash.mjs:22-25` (identical regex `^http:\/\/127\.0\.0\.1:8010\/`, identical `process.env.E2E_ALLOW_WRITES !== '1'`, identical `process.exit(2)`; only the string is a template literal instead of concatenation). Live: `E2E_URL=http://127.0.0.1:9999/ node tests/e2e/canvas-fit.mjs` → `refusing to run against http://127.0.0.1:9999/; set E2E_ALLOW_WRITES=1 if that instance is disposable`, exit 2, before any socket is opened. The only URL the script opens is `APP` (`:104`); everything else is the CDP endpoint. |
| No run retry | **pass** | One attempt per combination, `break` out of both loops on the first failure (`:257-261`, `:269`), `process.exit(1)` (`:274`). |

### C. The assertions are unchanged or stronger, and the 1024 guard is meaningful

| Item | Result | Evidence I saw |
|---|---|---|
| Every round-2 assertion is still present | **pass** | `ok` (`:237-239`) still requires `ox===0`, `oy===0`, `inside`, `!occluded`, `badge==='100%'`, `widthMatches`, `heightMatches`, `hintOutside`, `hintVisible`, and adds `fit>0`, `inspShown === (state==='open')`, `drawerOk`. Printed columns are a superset of round 2 (`inspShown`, `overlay` added). |
| The harness does not mask a layout regression | **pass** | On a neutralised `.main` inset (`24px` instead of `calc(var(--space-6) + min(300px, 100vw - 52px))`, `css/shell.css:893-895`) the host still reports `scroll=0x0` — the scroll predicate alone would stay green — while card right `926.4` / hint right `912.8` exceed the drawer's left `724`; the harness's `occluded` is `true` there and `false` after restore. Since `settledState` includes the same scroll/inside/viewport predicates, a scroll or fit regression also fails earlier as `layout did not settle` rather than passing late. |
| The 1024 occlusion assertion is still meaningful | **pass** | My own CDP probe (fresh tab, `:8010`, 1024×700, seed identical to the harness): closed `host 76..913.6, card right 926.4, hint right 912.8, drawer display none, scroll 0x0, fit 1.165`; open `padRight 324, host 76..613.6, card right 685.8, hint right 689.6, drawer left 724 width 300, scroll 0x0, fit 0.881875, occluded false` — a 34.4 px clear margin, matching `visual-audit-2`'s 34.4 px, so the predicate has real distance to travel before it would mask anything. The harness's own `1024x700 inspector open` line reports `host=614x437 card=606x359 fit=0.8819 occluded=false inspShown=true overlay=1`. |
| The harness change does not alter the product behaviour under test | **pass** | It only reads geometry and clicks a row / the toggle; it writes no API request, touches no product file, and the state it forces (`pdb_tour_done='1'`, `pdb_hide_hints='0'`) is client-side user state that the brief's D4 requires to be "visible" anyway. The size matrix, the order of sizes, one toggle per state, and `Emulation.setDeviceMetricsOverride(1024/1280/1440/1920, deviceScaleFactor 1, mobile false)` are unchanged. No `transition` exists on the drawer (`css/shell.css:875-886` sets `display:flex` with no motion), so a settled read cannot land mid-slide. |

### D. Brief acceptance (re-checked with today's evidence)

| Bullet | Result | Evidence |
|---|---|---|
| No scroll in `#canvasHost` at 1280×800, 1440×900, 1920×1080, 1024×700, inspector open **and** closed | **pass (machine + live)** | `npm run test:e2e:fit` ×3: `scroll=0x0` on all 8 lines; live probe 1024 closed/open `scroll 0x0`. Themes: spacing-only change, owned by `visual-auditor`. |
| Photo and card shadow fully inside the host; nothing clipped by `overflow: hidden` | **pass** | `inside=true` 8/8; live card/hint right edge 34.4 px left of the drawer at 1024 open. |
| Hints below the photo, never in the scroll area; `Скрыть подсказки` still hides them | **pass** | `index.html:651-653`: `#canvasHost` closes at 651 and `#hintBlock` starts at 653 as a sibling inside `<main>`; `style.css:4027` `.main > .hint`; `html[data-hide-hints="1"] .hint{display:none}` still `style.css:1005`, untouched. `hintOutside=true hintVisible=true` on all 8 lines. |
| Badge 100% on load at every size | **pass** | `badge=100%` on all 8 lines and in the live probe. |
| Pointer accuracy at fit < 1 and > 1, blur regions at fit ≠ 1 | **not verifiable by code audit** | Interaction accuracy belongs to `visual-auditor`; no pointer/geometry product file changed this round (`js/canvas.js 159/15`, `js/main.js 4/12` identical to round 1). |
| Keyboard `Ctrl+0`, focus ring, no new tab stop | **pass (code)** | No markup or focusable element added this round; the ring is visual. |
| Reduced motion: refit instant, no travel | **pass** | The drawer has no transition (`css/shell.css:875-886`); `_refit` writes styles directly; nothing this round adds motion. |
| `check_ui_rules`, `check_i18n`, `typecheck:features`, `pytest`, `node --test` green | **pass** | All five re-run today (see Checks); full `pytest` not re-run — no Python file is in the diff (round 2: 1116 passed, 4 skipped); the three guardrail test files are green now (21 passed). |
| No golden contract touched | **pass** | No Python file and no `services/`, `routers/`, `models.py` change (`git diff --name-only`: 13 files, none Python); the only `letterbox`/export occurrences in the diff are comment text in `docs/design/DESIGN.md` and `js/changelog.js`; `original_*`, `pad_x/scale` and `/display` untouched. |

## Findings

`P0` — none. `P1` — none. `P2` — none. `P3` — none.

The round-1/round-2 deferred items stay deferred and are not re-raised here
because they are outside this round's brief: the image-switch pan under a
non-100% `default_zoom`, the stale `css/shell.css` focus-mode comment, the
missing owner/date comment on the rewritten `clampPanFor` test, and the
owner-accepted visual `P1` (the drawer covering the toolbar's right end).

## Checks I ran

| Command | Exact result |
|---|---|
| `git status --porcelain=v1` | 17 entries: 13 ` M` ownership paths, `?? js/features/canvas-fit.js`, `?? tests/e2e/canvas-fit.mjs`, `?? tests/js/canvas-fit.test.mjs`, `?? docs/agents/runs/2026-12-03-canvas-fit/` |
| `git rev-parse --short HEAD` / `git diff --cached` | `f94acc8`; nothing staged |
| `git diff --numstat` / `--stat` | 13 files, `230 insertions(+), 55 deletions(-)`; per-file counts identical to audit-2 (listed in A) |
| `git diff --check` | exit 0 |
| `Get-FileHash tests/e2e/canvas-fit.mjs -Algorithm SHA256` | `674ac89cd215f16703d5d239941054ea5fcc34d2033c6697e2627a649213a221` (274 lines) — equals `fix-2.md:218` |
| `node --check tests/e2e/canvas-fit.mjs` | exit 0 |
| `npm run test:e2e:fit` (run 1 of 3) | exit 0, `8/8 combinations passed` — exact 8 lines quoted below |
| `npm run test:e2e:fit` (run 2 of 3) | exit 0, `8/8`; compared byte-for-byte with run 3 → `byte-identical(run2 vs run3): True` |
| `npm run test:e2e:fit` (run 3 of 3) | exit 0, `8/8` — see the block below (identical to run 1) |
| `E2E_SETTLE_TIMEOUT_MS=1200 node tests/e2e/canvas-fit.mjs` | exit 0, `8/8` (a shorter bound still passes when the layout really settles in ~300 ms) |
| `E2E_SETTLE_TIMEOUT_MS=10 node tests/e2e/canvas-fit.mjs` | exit 1: `FAIL  1280x800  ERROR layout did not settle within 10ms: 1280x800 closed  last={"scroll":"0x0","host":"798x569","card":"686x404","viewport":"644x362","fit":1.006875,"inside":true,"widthMatches":true,"heightMatches":true}` → `0/1 combinations passed` |
| `E2E_URL=http://127.0.0.1:9999/ node tests/e2e/canvas-fit.mjs` | `refusing to run against http://127.0.0.1:9999/; set E2E_ALLOW_WRITES=1 if that instance is disposable`, exit 2 |
| `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` | `tests 25`, `suites 0`, `pass 25`, `fail 0`, `skipped 0`, `duration_ms 235.6878`, exit 0 |
| `python scripts/check_ui_rules.py` | `emoji 0 · inline_css 285 · important_css 64 · patch_tags 265 · raw_hex_css 48 · cyrillic_html 0 · window_globals 513 · main_js_lines 11803` → `OK: no UI debt regression.` (every counter at or below preflight; `main_js_lines` 8 below the hard maximum 11811; no `--write-baseline`) |
| `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 0).` |
| `npm run typecheck:features` | `tsc --noEmit -p tsconfig.features.json`, exit 0, no diagnostics |
| `py -3.13 -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py` | `21 passed in 18.75s`, exit 0 |
| `py -3.13 -m pytest -q -m "not slow and not ml"` | **not re-run** — no Python file in the diff; round 2 measured `1116 passed, 4 skipped` |
| `ruff check .` | **not run** — no Python file changed, and `ruff` is not on `PATH` in this shell (`CommandNotFoundException`) |
| `python scripts/agent_tree_hash.py --exclude docs/agents/runs` | `sha256:f48d6762de25e63d70ee382887ddf196570c25803fcbab43b0f22fe16788ee15` (before and after this report; also with the extra `brief.md` exclude) |
| Live CDP probe, fresh tab, `:8010`, 1024×700, seed identical to the harness | closed `{"overlay":"0","padRight":"24px","hostLeft":76,"hostWidth":913.6,"cardRight":926.4,"hintRight":912.8,"drawerLeft":0,"drawerWidth":0,"drawerDisplay":"none","scroll":"0x0","fit":1.165,"badge":"100%","inspShown":false}` · open `{"overlay":"1","padRight":"324px","hostWidth":613.6,"cardRight":685.8,"hintRight":689.6,"drawerLeft":724,"drawerWidth":300,"drawerDisplay":"flex","scroll":"0x0","fit":0.881875,"inspShown":true,"occluded":false}` · neutralised inset `{"padRight":"24px","hostWidth":913.6,"cardRight":926.4,"hintRight":912.8,"drawerLeft":724,"scroll":"0x0","occluded":true}` · restored `{"padRight":"324px","cardRight":685.8,"hintRight":689.6,"occluded":false}` |

`npm run test:e2e:fit` run 1 (runs 2 and 3 identical, verified byte-for-byte):

```
PASS  1280x800 inspector closed  scroll=0x0 host=950x569 card=942x548 viewport=900x506 fit=1.4069 badge=100% inside=true occluded=false inspShown=false overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1280x800 inspector open  scroll=0x0 host=650x537 card=642x379 viewport=600x338 fit=0.9381 badge=100% inside=true occluded=false inspShown=true overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1440x900 inspector closed  scroll=0x0 host=1110x669 card=1102x638 viewport=1060x596 fit=1.6569 badge=100% inside=true occluded=false inspShown=false overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1440x900 inspector open  scroll=0x0 host=810x669 card=802x469 viewport=760x428 fit=1.1881 badge=100% inside=true occluded=false inspShown=true overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1920x1080 inspector closed  scroll=0x0 host=1590x849 card=1322x762 viewport=1280x720 fit=2.0000 badge=100% inside=true occluded=false inspShown=false overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1920x1080 inspector open  scroll=0x0 host=1290x849 card=1282x739 viewport=1240x698 fit=1.9381 badge=100% inside=true occluded=false inspShown=true overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1024x700 inspector closed  scroll=0x0 host=914x469 card=787x461 viewport=746x419 fit=1.1650 badge=100% inside=true occluded=false inspShown=false overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1024x700 inspector open  scroll=0x0 host=614x437 card=606x359 viewport=564x317 fit=0.8819 badge=100% inside=true occluded=false inspShown=true overlay=1 widthMatches=true heightMatches=true hint=true

8/8 combinations passed
```

## Notes for the owner

1. The tree-hash method cannot say *which* file moved (no round-2 per-file
   manifest was recorded); I corroborated the one-file delta with `git status`,
   identical per-file diff counts and an mtime ordering that leaves only
   `tests/e2e/canvas-fit.mjs` newer than `audit-2.md`. Worth recording the
   manifest, not just the hash, in future rounds.
2. The harness asserts the no-scroll/shape contract, not how large the photo
   ends up: a fit that collapsed toward `FIT_MIN` would still pass the code half
   (`inside`, no scroll, `viewport = crop × fit`). That is pre-existing and is
   exactly what `visual-auditor`'s picture at 74% (1280) covers; if it should be
   machine-checked, it needs a minimum-photo-size assertion — a new bullet, not a
   fix to this one.
3. The `pdb_hide_hints='0'` seed deliberately overrides stored user state, so a
   regression that changed the *default* (absent key) to hidden would not be
   caught here; the key's default lives in `js/theme-init.js:10` and is covered by
   the visual pass.
4. `ruff` is not on `PATH` in this shell; for a future Python change the guard
   would silently no-op if the command is chained the way I chained it.
5. Two pages remain open in the debug Chrome (one `:8010`, one `:8000`). Both
   predate this audit and neither is mine, so I left them alone; the harness closed
   every tab it opened.
