# Final gate — 2026-12-02-video-overlay-c (Task 2)

Run by the orchestrator in the foreground on the audited tree, before commit 2.
Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
(the PATH `python` is 3.15 without the project dependencies).

Tree-SHA256 before the gate and after it:
`sha256:029cb73536d2126a5e620ce2837d69fec774ced150c1eb357552ca644a506c44` —
identical to the value the code-auditor recomputed in `audit-1.md`.

## Environment note (not a code finding)

The first full-suite run of this stage showed 3 failures:
`test_zip_with_too_many_files_rejected`,
`test_inspect_refuses_a_junk_only_archive`,
`test_inspect_admits_the_file_cap_with_directory_entries`. Root cause: the
untracked local `.env` (edited 2026-12-02 23:56) raised
`MAX_EXTRACTED_FILES=100000` and `MAX_EXTRACTED_MB=102400`, while those tests
assert the documented default `10000`/`10240` from `.env.example`. With the
default the three tests pass; the owner approved restoring the defaults in
`.env`. This diff touches only JavaScript, so it cannot affect them. The gate
below is the run after that fix.

## Commands

```
> pytest -q -m "not slow and not ml"
1114 passed, 2 skipped in 158.44s (0:02:38)
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:924: symlinks are not available here (WinError 1314)
EXIT=0
```

```
> pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py
135 passed in 11.65s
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

`main_js_lines` 11811 == the post-Task-1 preflight (hard maximum 11811); every
other counter is at or below its preflight value.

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
ℹ tests 261
ℹ pass 261
ℹ fail 0
EXIT=0
```

## Audit verdicts

| Auditor | Verdict | P0 | P1 | P2 | P3 | Report |
|---|---|---|---|---|---|---|
| code-auditor | PASS WITH NOTES | 0 | 0 | 1 | 4 | `audit-1.md` |
| visual-auditor | PASS WITH NOTES | 0 | 0 | 1 | 2 | `visual-audit-1.md` |

No fix round: no P0/P1. Deferred: 2 × P2 — `draw()` reassigns
`canvas.width/height` on every rAF tick (guard it behind a size check); Escape
closes the player modal without `closeVideoPlayer()`, so the element keeps
playing and the rAF keeps ticking until `ended` (the X button is clean; the
Escape path is in the shared modal code, outside this brief).

## Visual evidence (brief acceptance 4)

Measured on `:8010` by the visual auditor with the seeded 4 s video
(`animal_id=5` on frames 0 and 3): t=0.1 → x=0.1652; t=0.5 → 0.2274;
t=1.5 → 0.3844; t=2.5 → 0.5415; t=3.5 → 0.6198 (held, no jump to frame 0);
60 draws/s while playing, 0 while paused; the `animal_id = NULL` box is drawn
from the previous keyframe and is not interpolated; one canvas after a double
reopen.

## Pre-commit check

`git status --short` shows only the brief's files and the run folder. Tree hash
unchanged after the gate. Nothing staged with `git add -A`.
