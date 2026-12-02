# Final gate — 2026-12-03-interpolation-overlay-p2

Run by the orchestrator in the foreground on the audited tree, before the commit.
Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`.

Tree-SHA256 before and after the gate:
`sha256:fac54745fdd8130e3b31ae9f5e59cde20137f5e295bcd783eafc380b895a72a8` —
identical to the value the code-auditor recomputed in `audit-1.md`.

## Commands

```
> pytest -q tests/test_interpolation.py
29 passed in 5.51s
EXIT=0
```

```
> pytest -q -m "not slow and not ml"
1118 passed, 2 skipped in 264.77s (0:04:24)
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:924: symlinks are not available here (WinError 1314)
EXIT=0
```

```
> pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py
135 passed in 18.20s
EXIT=0
```

```
> ruff check .
All checks passed!
EXIT=0
```

```
> python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             265       267      -2
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11811     12306    -495

OK: no UI debt regression.
EXIT=0
```

`main_js_lines` 11811 == preflight (hard maximum); every counter at or below
preflight.

```
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
EXIT=0
```

```
> npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(no diagnostics)
EXIT=0
```

```
> npm run test:js
ℹ tests 261 | pass 261 | fail 0
EXIT=0
```

## Audit verdicts

| Auditor | Verdict | P0 | P1 | P2 | P3 | Report |
|---|---|---|---|---|---|---|
| code-auditor | PASS WITH NOTES | 0 | 0 | 0 | 3 | `audit-1.md` |
| security-auditor | PASS WITH NOTES | 0 | 0 | 0 | 0 | `security-1.md` |
| visual-auditor | PASS WITH NOTES | 0 | 0 | 1 | 1 | `visual-audit-1.md` |

All four approved findings are closed and independently reproduced as closed
(the new tests fail on the base module, the escape path and the canvas guard were
measured on `:8010`).

Deferred: 1 × P2 from the visual audit — the overlay canvas fills the wrapper's
padding box while `draw()` sizes from the video box, so the bitmap paints ~4 %
wider than the video content (measured 1.0399× at 1440, 1.0448× at 1280). It is
pre-existing, identical before and after this diff, and outside this brief. The
P3s (a same-`frame_index` tie could answer a fail-closed `out_of_scope`; two
report/docstring bookkeeping notes) are recorded in the reports.

## Pre-commit check

`git status --short` shows only the brief's files and the run folder. Tree hash
unchanged after the gate. Nothing staged with `git add -A`.
