# Final gate — 2026-12-03-canvas-fit

Run by the orchestrator in the foreground on the audited tree, before the commit.
Interpreter: `py -3.13` (3.13.1) for pytest; plain `python` for the guard scripts;
Node v24 for the JS checks.

Tree-SHA256 before the gate, after the delta audit:
`sha256:f48d6762de25e63d70ee382887ddf196570c25803fcbab43b0f22fe16788ee15`
— the value `audit-3.md` recomputed. Re-checked after the gate below.

## Commands

```
> python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             285       300     -15
important_css           64        64       0
patch_tags             265       267      -2
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11803     12306    -503

OK: no UI debt regression.
EXIT=0
```

`main_js_lines` 11803 ≤ preflight 11811; every other counter at preflight.

```
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
EXIT=0
```

```
> npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json

EXIT=0
```

```
> node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs
ℹ tests 25
ℹ pass 25
ℹ fail 0
ℹ duration_ms 235.4622
EXIT=0
```

```
> py -3.13 -m pytest -q -m "not slow and not ml"
1116 passed, 4 skipped in 247.28s (0:04:07)
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:924: symlinks are not available here (WinError 1314)
EXIT=0
```

```
> npm run test:e2e:fit          (run 1 of 2)
PASS  1280x800 inspector closed  scroll=0x0 host=950x569 card=942x548 viewport=900x506 fit=1.4069 badge=100% inside=true occluded=false inspShown=false overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1280x800 inspector open  scroll=0x0 host=650x537 card=642x379 viewport=600x338 fit=0.9381 badge=100% inside=true occluded=false inspShown=true overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1440x900 inspector closed  scroll=0x0 host=1110x669 card=1102x638 viewport=1060x596 fit=1.6569 badge=100% inside=true occluded=false inspShown=false overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1440x900 inspector open  scroll=0x0 host=810x669 card=802x469 viewport=760x428 fit=1.1881 badge=100% inside=true occluded=false inspShown=true overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1920x1080 inspector closed  scroll=0x0 host=1590x849 card=1322x762 viewport=1280x720 fit=2.0000 badge=100% inside=true occluded=false inspShown=false overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1920x1080 inspector open  scroll=0x0 host=1290x849 card=1282x739 viewport=1240x698 fit=1.9381 badge=100% inside=true occluded=false inspShown=true overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1024x700 inspector closed  scroll=0x0 host=914x469 card=787x461 viewport=746x419 fit=1.1650 badge=100% inside=true occluded=false inspShown=false overlay=0 widthMatches=true heightMatches=true hint=true
PASS  1024x700 inspector open  scroll=0x0 host=614x437 card=606x359 viewport=564x317 fit=0.8819 badge=100% inside=true occluded=false inspShown=true overlay=1 widthMatches=true heightMatches=true hint=true

8/8 combinations passed
EXIT=0
```

```
> npm run test:e2e:fit          (run 2 of 2)
8/8 combinations passed, byte-identical lines to run 1
EXIT=0
```

The first e2e attempt after the implementation failed once at 1920 open
(`scroll=20x0`, closed-state fit 2.0 measured after the host shrank) — the fixed
500 ms wait reading the mid-refit state. `fix-2.md` replaced it with a bounded
settled-state wait and the two runs above are identical. Both were made on the
audited tree.

## Audit verdicts

| Auditor | Round | Verdict | P0 | P1 | P2 | P3 |
|---|---|---|---|---|---|---|
| code-auditor | 1 | PASS WITH NOTES | 0 | 0 | 1 | 3 |
| visual-auditor | 1 | FAIL | 0 | 1 | 2 | 0 |
| code-auditor | 2 | PASS WITH NOTES | 0 | 0 | 1 | 3 |
| visual-auditor | 2 | FAIL | 0 | 1 | 0 | 0 |
| code-auditor | 3 (delta) | PASS | 0 | 0 | 0 | 0 |

- Visual P1 round 1 (1024: drawer covered the photo and hints) → **closed** by
  `fix-1.md`; round 2 measured card right 597.3 / hint right 689.6 vs drawer
  left 724, scroll 0×0, square, 16:9 and 9:16, light and dark.
- Visual P1 round 2 (1024: the toolbar still runs under the drawer) is
  **pre-existing shell behaviour, outside the plan's files and Step 7**. The
  owner accepted it on 2026-12-03 as a deferred follow-up (the same CSS inset
  pattern on the toolbar) and directed the commit. It is the one open P1 and it
  is recorded here, not hidden.

Deferred (no blocker):

- **P2 (code, r1/r2):** image switch under a project `default_zoom` ≠ 100 %
  keeps the previous image's pan; the brief's own `zoomSet(dz)` call site
  prescribes it and plan §Review focus 3 asks for a centred view. Needs an owner
  decision (reset pan when the crop key changes) in a follow-up.
- **P2 (visual, r1):** at 1024 the drawer also covers `#inspectorToggleBtn` —
  same pre-existing overlay class as the deferred P1.
- **P2 (code, r2):** the e2e open guard — closed by `fix-2.md` (drawer-open
  assertion added); the delta audit (r3) reports no P2.
- **P3:** e2e hint seeding — closed by `fix-2.md`. Remaining P3s: `main.js:901`
  `ZOOM_MIN/ZOOM_MAX` now unused (brief said leave it), the `chrome-inside`
  first render uses the previous `effective` (pre-existing ordering), the changed
  `clampPanFor` contract test lacks an owner/date comment, and a stale
  "only scroller" comment in `css/shell.css`.

## Pre-commit check

`git status --short` shows only the brief's paths, the three new files and the
run folder. Nothing staged with `git add -A`. Tree hash re-checked after the gate
below.
