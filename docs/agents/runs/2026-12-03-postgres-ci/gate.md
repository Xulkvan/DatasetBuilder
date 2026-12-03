# Final gate — 2026-12-03-postgres-ci

Run by the orchestrator in the foreground on the audited tree, before the commit.
Interpreter: `py -3.13` (3.13.1) for pytest; plain `python` for the guard scripts;
the repo venv for ruff and the mypy pipeline.

Tree-SHA256 before the gate: `sha256:1015cd9f9288736b3dc6cbcd34ebd038805761768903f04b15bd54c24fb1d4e5`
— the value `audit-1.md` recomputed. Re-checked after the gate below.

## Commands

```
> py -3.13 -m pytest -q -m "not slow and not ml"
1116 passed, 4 skipped in 110.33s (0:01:50)
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:925: symlinks are not available here (WinError 1314)
EXIT=0
```

```
> ruff check .
All checks passed!
EXIT=0
```

```
> python scripts/check_ui_rules.py
OK: no UI debt regression.
EXIT=0
```

`main_js_lines` 11803 (baseline 12306), every counter at preflight.

```
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
EXIT=0
```

```
> mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
Found 89 errors in 14 files (checked 69 source files)
total errors:
  fixed: 0
  new: 0
  unresolved: 89
errors by error code:
  assignment 54
  arg-type 35
EXIT=0
```

## Audit verdict

| Auditor | Round | Verdict | P0 | P1 | P2 |
|---|---|---|---|---|---|
| code-auditor | 1 | PASS WITH NOTES | 0 | 0 | 2 |

- The copy fix is proven locally down to the insert order: one `INSERT ... RETURNING
  id` executemany in source list order, target ids `(3,'eat'), (4,'stand')`, and
  `GET /api/images/{id}/annotations` orders by `Annotation.id`.
- The history test's skip sits after both purge assertions; no explicit id is
  invented; the invariant remains covered on Postgres by
  `test_a_backup_stamped_for_another_project_row_is_hidden`.
- The skip branch itself has not executed locally (SQLite reuses ids, so the
  test takes its normal path). No Postgres is available here: no Docker, no
  `psql`; the KOMPAS cluster on 5433 was not touched. **The `tests-postgres`
  job is the Postgres proof.**

Deferred P2s (no blocker):

- `copy_annotations` still drops `behavior_source` when copying — pre-existing,
  outside this brief; the new ordering does not change it.
- The dialect skip also skips two reuse-independent assertions
  (`_history(reused) == []`, the 400 refusal) on Postgres; coverage today is
  adequate, a later test split could keep them on every backend.

## Pre-commit check

`git status --short` shows only `app.py`, `tests/test_keypoint_schema_history.py`
and the run folder. Nothing staged with `git add -A`. Tree hash re-checked after
the gate: identical.
