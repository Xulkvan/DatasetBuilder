# Gate — import-pose-phase2

Base `6093f9f`, worktree `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`,
branch `feat/import-pose-datasets-p2`. Interpreter
`C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe` (Python 3.13.1).
All commands below were run by the orchestrator on the final tree, after fix
round 3 and the final audits.

## Ratchet and contracts

```
$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491

OK: no UI debt regression.
```

`main_js_lines` 11 815 = preflight 11 933 − 118 (hard maximum 11 933). Every
counter at or below preflight.

```
$ python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

$ python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)

$ python -m ruff check .
All checks passed!
```

## Types

```
$ python -m mypy app.py services/ routers/ --ignore-missing-imports | python -m mypy_baseline filter
Found 93 errors in 14 files (checked 68 source files)

total errors:
  fixed: 0
  new: 0
  unresolved: 93
```

`new: 0` (all 93 pre-existing). `mypy_baseline` is not on `PATH` in this shell;
the module form above is the same filter.

```
$ node <main repo>/node_modules/typescript/bin/tsc -p tsconfig.features.json
tsc exit=0
```

## Tests

```
$ python -m pytest -q -m "not slow and not ml"
957 passed, 1 skipped in 98.00s
  skip: tests/imports.py:76 - symlink not supported on this platform

$ python -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py \
      tests/test_import_schema_permission.py tests/test_import_coco_keypoints.py \
      tests/test_import_yolo_pose.py tests/test_import_cancel.py tests/test_import_cancel_409.py \
      tests/test_smart_import.py tests/test_zip_bomb.py tests/test_cvat_real.py \
      tests/test_i18n_contract.py tests/test_i18n_completeness.py tests/test_ui_rules.py \
      tests/test_design_tokens.py tests/test_shell_contract.py tests/test_shell_release_contract.py
301 passed in 29.52s
```

Node suite (`node --test "tests/js/*.test.mjs"`): 192 tests, 191 pass, 1 fail —
`tests/js/release-contract.test.mjs:43` `changelog marks V16.1.0 current,
version.py says V16.0.0`. **Pre-existing at base `6093f9f`** (verified:
`git show 6093f9f:version.py` → `APP_VERSION = "V16.0.0"`;
`git show 6093f9f:js/changelog.js` → `{ version: 'V16.1.0', current: true, ...`).
The changelog label without a version bump is a Phase 1 owner decision
(audit-1 P2-2); not a Phase 2 regression.

## Tree

```
$ python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md
sha256:6e4bf3a52a3d272c4307193fe375f4bf1bdbc7025ddbedad8ad6cde9d409ca17
```

Identical to the hash recorded by `audit-4.md` and `security-4.md`
(`sha256:6e4bf3a5…`), so nothing moved after the audits. The UI files are
SHA-256-identical to the list in `journal.md` taken at the visual-2 verdict, so
`visual-audit-2.md` still applies to the shipped bytes.

## Environment

- The worktree `.env` created by `run.py` for the demo instance
  (`METRICS_AUTH=basic`, empty credentials) was removed before the suite, the
  same deviation Phase 1 recorded. Nothing else in the environment was changed.
- `:8010` was restarted on the fixed tree before the visual audit and stopped
  afterwards; it is not serving a stale tree. `:8000` was never touched.
- No `--write-baseline`, no model inference, no training, no downloads.

## Audit verdicts

| Auditor | Report | Verdict |
|---|---|---|
| code | `audit-4.md` | PASS WITH NOTES — 0 P0/P1, 1 P2, 3 P3 |
| security | `security-4.md` | PASS WITH NOTES — 0 P0/P1, 1 P2, 3 P3 |
| visual | `visual-audit-2.md` | PASS WITH NOTES — 0 P0/P1, 5 P3 |

Deferred (documented in the reports, not blocking):

- P2: commit-side `_safe_extract_zip` catches `BadZipFile`/`zlib.error` but not
  `NotImplementedError` (compression method 99) or `RuntimeError` (encryption
  flag) → 500 on a crafted archive (inspect 200).
- P2: inspect's write budget is still O(files): 10 000 zero-byte `.txt` → 12.1 s,
  10 000 deep 506-char `.json` → 36.0 s (bounded by the 10 000-file cap).
- P3: misleading `error.zipDangerousPath` text for a too-long name; commit cost
  on 20–50 k directory members; unescaped member name in one log line;
  `a.jpg/` + `a.jpg` still 500 on commit (pre-existing on the legacy route);
  `MAX_ARCHIVE_MEMBERS` is checked after `zipfile` materialises the entries;
  visual-2 P3s (live-locale repaint, 1.6 px ring, danger-button prominence,
  "backup" wording, autofocus without a ring).
