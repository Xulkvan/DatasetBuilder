# fix-2 — canvas auto-fit, round 2 (test harness only)

## Status

done

Three harness findings closed in `tests/e2e/canvas-fit.mjs`. No product file, JS
module, CSS, HTML, doc or `package.json` was touched; the working tree lists
exactly the same paths as round 2's audit (`git status --short` is unchanged
apart from this report), HEAD is still `f94acc8`, nothing was committed.

## Findings closed

`P3` — `tests/e2e/canvas-fit.mjs:128-211` (and the orchestrator's gate flake) —
**the fixed `sleep(500)` measured mid-refit; measurement is now a settled-state
wait.**

*What I changed.* `sleep(500)` is gone from both places it existed (after the
inspector toggle and at the end of `openPage`). Every measurement now goes
through `measureSettled()`:

- the probe (`MEASURE`, `:130-170`) is an async IIFE that awaits **two real
  `requestAnimationFrame` callbacks** before reading anything, so a refit
  scheduled by the `ResizeObserver` in the previous frame has already run and the
  read happens on a frame boundary;
- `settledState()` (`:172-175`) requires the state to be internally consistent:
  `scrollWidth−clientWidth === 0`, `scrollHeight−clientHeight === 0`, the card
  inside the host, `AppState.fit > 0`, and `|viewport.width − crop.width × fit| < 1`
  plus the same for height (the `widthMatches`/`heightMatches` the assertions
  already use — no new predicate was invented);
- `measureSettled()` (`:183-211`) accepts a read only after **three consecutive
  consistent reads** with `#canvasHost.clientWidth` identical between the last
  two, i.e. the host width has stopped changing for two consecutive samples —
  the inspector open/close transition is covered. Bounded by
  `E2E_SETTLE_TIMEOUT_MS` (default 10 s) with a 100 ms poll interval; on timeout it
  throws with the last measured geometry instead of measuring a moving layout.
- the measurement that is printed/asserted *is* the read that passed the settle
  check (`:230`), so there is no window between "settled" and "measured".

*How I verified it.*

- Three consecutive green runs, byte-identical output (below). The exact
  combination that failed once in the gate — `1920x1080 inspector open` — now
  prints the settled state every time: `host=1290x849 card=1282x739
  viewport=1240x698 fit=1.9381`, not the closed `card=1322x762 fit=2.0000`.
  `1280x800 inspector open` likewise reports `host=650x537 fit=0.9381` (the audit
  saw it print the closed `host=950x569 fit=0.9381` geometry mid-transition).
- Not a longer sleep and not a retry of the run: the wait is a predicate on the
  layout, and a layout that never settles fails.
- Non-masking proof (mutation, then restored): with the width expectation forced
  wrong — `widthMatches: Math.abs(vp.width - (crop.width * fit + 50)) < 1` — the
  run goes red instead of green:
  `FAIL  1280x800  ERROR layout did not settle within 10000ms: 1280x800 closed
  last={"scroll":"0x0","host":"950x569","card":"942x548","viewport":"900x506",
  "fit":1.4068749999999999,"inside":true,"widthMatches":false,"heightMatches":true}`,
  exit 1. File restored (SHA-256 back to `674ac89c…a221`).

`P2` — `tests/e2e/canvas-fit.mjs:231-249` — **the "open" iteration can no longer
pass while the drawer is closed.**

*What I changed.*

- After the toggle click the loop now waits (bounded, 5 s) for
  `#inspectorToggleBtn[aria-expanded]` to actually reach the requested state
  (`:226-228`), so a click swallowed by a modal/tour is reported as a toggle
  failure rather than measured as a toggle success.
- The probe also returns the drawer's real state (`:141-158`): `overlay`
  (`documentElement.dataset.inspectorOverlay`), `inspDisplay`, `inspLeft`,
  `inspWidth`, and `inspShown` judged by `display !== "none"` **and a non-zero
  rect**. A fixed element reports `offsetParent === null` even when it is on
  screen (measured: open drawer `offsetParent === null`, `rect 724,0 300x700`),
  so the rect test is the one that works here.
- `ok` gains `m.inspShown === (state === 'open')` (`:239`) — the audit's own
  suggestion — so a closed drawer fails the open line at every width.
- For the overlay regime (`state === 'open' && width < 1100`, i.e. 1024×700 in
  the current matrix) the run additionally requires
  `data-inspector-overlay === "1"`, `inspShown`, and the drawer's left edge
  inside the viewport (`inspLeft >= 0 && inspLeft < width`), `:234-236`. A
  failure prints a dedicated message naming every field (`:241-245`).
- `inspShown` and `overlay` are printed on every PASS/FAIL line, so the evidence
  is in the output rather than implied.
- How the drawer is opened is unchanged: still `#inspectorToggleBtn.click()`,
  still one toggle per state.

*How I verified it.*

- Live CDP at 1024×700 on `:8010`: closed → `overlay='0'`, `display:none`,
  rect `0x0`; open → `overlay='1'`, `display:flex`, rect `724,0 300x700` in a
  1024 px viewport. At 1440 closed is also `display:none`, so the
  `inspShown === (state === 'open')` predicate is safe at every width.
- All three green runs print `1024x700 inspector open … inspShown=true overlay=1`
  and `1024x700 inspector closed … inspShown=false overlay=0`.
- Non-vacuity proof (mutation, then restored): pointing the drawer check at the
  wrong regime (`width > 1100` instead of `width < 1100`) turns the 1280 open line
  red with the new message —
  `FAIL  drawer did not open as an overlay at 1280x800: overlay=0 inspShown=true
  inspDisplay=flex inspLeft=980 inspWidth=300 viewportWidth=1280` — and exit 1.
  File restored.

`P3` — `tests/e2e/canvas-fit.mjs:117-119` — **`pdb_hide_hints` is seeded next to
the tour flag.**

*What I changed.* The `Page.addScriptToEvaluateOnNewDocument` source is now
`try{localStorage.setItem('pdb_tour_done','1');localStorage.setItem('pdb_hide_hints','0')}catch(e){}`,
so a persistent debug profile that had the hints hidden no longer fails the run
for an unrelated reason (`js/theme-init.js:10`, `js/theme.js:36-38` read that
key).

*How I verified it.*

- Set the persistent profile to `pdb_hide_hints=1` on `:8010` via CDP, then ran
  the suite: `8/8 combinations passed`, every line `hint=true`, exit 0. The seed
  runs before the app's scripts and leaves the key at `0`
  (`localStorage.getItem('pdb_hide_hints')` → `0` after the run).
- Non-vacuity proof (mutation, then restored): with the same profile at `1` and
  the seeding line temporarily removed, the run fails on exactly the finding's
  symptom — `FAIL  1280x800 inspector closed … host=950x732 … hint=false`,
  exit 1. Restoring the seed returns `8/8`. File restored (SHA-256
  `674ac89c…a221`).

## Findings rejected

none. Nothing outside the three findings was touched; the deferred items from
`audit-1`/`audit-2` (image-switch pan under a non-100% `default_zoom`, the stale
`css/shell.css` focus-mode comment, the owner/date comment on the rewritten
`clampPanFor` test) stay deferred because they are outside this round's brief.

## Files changed

`tests/e2e/canvas-fit.mjs` — settled-state measurement (two-frame probe, three
consistent reads, host-width stability, 10 s bound); drawer-open preconditions
and `inspShown` in the assertion; `pdb_hide_hints` seeding. Write guard, URL
handling, size matrix and all existing assertions unchanged.
`docs/agents/runs/2026-12-03-canvas-fit/fix-2.md` — this report.

## Verification

`npm run test:e2e:fit` (run 1 of 3) → exit 0:

```
> pig_dataset_builder@16.1.0 test:e2e:fit
> node tests/e2e/canvas-fit.mjs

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

`npm run test:e2e:fit` (run 2 of 3) → exit 0:

```
> pig_dataset_builder@16.1.0 test:e2e:fit
> node tests/e2e/canvas-fit.mjs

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

`npm run test:e2e:fit` (run 3 of 3) → exit 0:

```
> pig_dataset_builder@16.1.0 test:e2e:fit
> node tests/e2e/canvas-fit.mjs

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

`node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` →
`tests 25`, `pass 25`, `fail 0`, `duration_ms 307.5946`.

`python scripts/check_ui_rules.py` → `emoji 0 · inline_css 285 · important_css
64 · patch_tags 265 · raw_hex_css 48 · cyrillic_html 0 · window_globals 513 ·
main_js_lines 11803` → `OK: no UI debt regression.` (`main_js_lines` unchanged at
11803, below the hard maximum 11811).

`python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy
baseline: 0).`

`node --check tests/e2e/canvas-fit.mjs` → exit 0.

`git status --short` → the same 13 modified ownership paths and the same three
untracked source/test files as in `audit-2.md`; no file was added or removed by
this round besides the report.

Not run: `ruff check .` and `pytest` — no Python file changed in this round.

## New risk introduced

A run is slower (measured 16.2 s for the whole eight-combination suite, up from
~10 s) and a genuinely stuck layout now fails after a 10 s bounded wait instead
of measuring whatever it finds — which is the intent, but it means a hung rAF in
a throttled tab surfaces as `layout did not settle` rather than as a geometry
mismatch. Every mutation used to prove the guards was reverted and the file's
SHA-256 is `674ac89cd215f16703d5d239941054ea5fcc34d2033c6697e2627a649213a221`.
