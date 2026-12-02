# Final gate — 2026-12-02-interpolation-c (Task 1)

Run by the orchestrator in the foreground on the audited tree, before commit 1.
Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
(the PATH `python` is 3.15 without the project dependencies and cannot run the app).

Tree-SHA256 before the gate and after it:
`sha256:a8a5f78d13d3a1b2af5bc7ea52aedbaa9c0ee75807035a7ac819780bbb22f82e` —
identical to the value the code-auditor recomputed and recorded in `audit-1.md`.

## Commands

```
> pytest -q tests/test_interpolation.py
.........................                                                [100%]
25 passed in 2.58s
EXIT=0
```

```
> pytest -q -m "not slow and not ml"
1114 passed, 2 skipped in 122.95s (0:02:02)
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:924: symlinks are not available here: [WinError 1314]
EXIT=0
```

```
> pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py
135 passed in 7.43s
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

`main_js_lines` 11811 ≤ preflight 11815 (hard maximum). Every other counter is at
or below its preflight value (`patch_tags` 265 ≤ 266).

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
ℹ tests 252
ℹ pass 252
ℹ fail 0
EXIT=0
```

## Audit verdicts

| Auditor | Verdict | P0 | P1 | P2 | P3 | Report |
|---|---|---|---|---|---|---|
| code-auditor | PASS WITH NOTES | 0 | 0 | 1 | 6 | `audit-1.md` |
| security-auditor | PASS WITH NOTES | 0 | 0 | 2 | 3 | `security-1.md` |
| visual-auditor | PASS WITH NOTES | 0 | 0 | 0 | 1 | `visual-audit-1.md` |

No fix round: no P0/P1. Deferred: 3 × P2 (annotator probe ignores the requested
direction; concurrent applies can duplicate rows — accepted by plan §12; the
visibility mirror duplicates `effective_image_filter`). Full list in the reports.

## Pre-commit check

`git status --short` shows only the brief's files and the run folder. Tree hash
unchanged after the gate. Nothing was staged with `git add -A`.
