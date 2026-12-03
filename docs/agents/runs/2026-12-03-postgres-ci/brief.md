# postgres-ci

- **Id:** 2026-12-03-postgres-ci
- **Date:** 2026-12-03
- **Source:** chat — the owner pasted the GitHub Actions `tests-postgres` failure
- **Class:** normal
- **Split:** server
- **Audit plan:** code
- **ADR:** not required
- **Base commit:** `c7b9a3b` (chore(mypy): sync the baseline after two resolved errors)

## Goal

The GitHub `tests-postgres` job (`pytest -q --maxfail=5 -m "not slow and not ml"`
with `DB_ENGINE=postgres`, Postgres 16) fails with exactly two tests. Both are
Postgres-only assumptions, not regressions from the last commits (no Python file
changed in them):

```
FAILED tests/test_integration.py::TestCopyAnnotations::test_copy_preserves_behavior_and_animal_id
  AssertionError: assert 'stand' == 'eat'
FAILED tests/test_keypoint_schema_history.py::test_a_hard_deleted_project_leaves_no_history_for_its_id_successor
  AssertionError: (365, 364) / assert 365 == 364
2 failed, 1111 passed, 7 skipped
```

After the change the copy endpoint copies in a deterministic source order (so the
test's `eat`/`stand` order holds on every backend), and the history test no longer
assumes SQLite id reuse. The product behaviour, the schema and the API do not
change.

## Root causes

1. **Copy order.** `app.py:1659`:
   `src_anns = db.query(Annotation).filter(Annotation.image_id == source_id).all()`
   has no `ORDER BY`. The target rows are inserted in whatever order the source
   query returned; `GET /api/images/{id}/annotations` orders by `Annotation.id`
   (`routers/images.py:580`), so on Postgres the copied pair can come back
   `stand` first while the test expects the source order (`eat` first).
   Fix: order the source query by `Annotation.id`. One line, no growth of
   `app.py` (it is the legacy file that must not grow — 3475 lines now).
2. **Project id reuse.** `tests/test_keypoint_schema_history.py:770-780`
   deletes a project, creates the next one and asserts
   `reused == project_id`, relying on SQLite's `max(rowid) + 1`. Postgres
   sequences never reuse a deleted id (364 deleted → 365 next).
   Fix: keep the purge assertions, then make the id-reuse assertion
   dialect-aware: after `reused = _mk_project()`, if `reused != project_id`,
   `pytest.skip("this backend does not reuse project ids; the id-successor case is SQLite-only")`.
   Do not invent a project row with an explicit id: the successor scenario is
   genuinely SQLite-only, and the "stale file for another row" invariant is
   already covered by `test_a_backup_stamped_for_another_project_row_is_hidden`.

## Non-goals

- No change to `routers/images.py`, the GET ordering, the backup/restore
  service, the purge, the schema or any migration.
- No new dependency, no `pytest.mark.postgres` infrastructure, no workflow edit.
- No test weakening: the copy test keeps its two annotations and both
  assertions; the history test keeps every purge/restore assertion and skips
  only the impossible Postgres branch.
- No UI, JS, CSS, i18n, docs or version change.

## Ownership

- `server` — `app.py` — one-line `ORDER BY` on the copy source query (must not grow the file)
- `server` — `tests/test_keypoint_schema_history.py` — dialect-aware skip for the id-successor assertion

No other path. `tests/test_integration.py`, `routers/images.py`,
`services/keypoint_schema_service.py` and the workflows are read-only for this
task.

## Cross-layer contract

none — no HTTP shape changes; the endpoint's response is unchanged.

## Verified facts (orchestrator, at `c7b9a3b`)

- `app.py:1659` is the unordered `src_anns` query; the loop below it inserts
  `Annotation(image_id=target_id, ... behavior=a.behavior, animal_id=a.animal_id)`
  and commits once. `app.py` is 3475 lines.
- `routers/images.py:580` returns annotations `.order_by(Annotation.id)`.
- `tests/conftest.py` sets `DB_ENGINE` with `setdefault`, so CI's
  `DB_ENGINE=postgres` reaches `database`; the suite shares one database per
  job (no per-test truncation), which is why ids accumulate.
- `tests/test_keypoint_schema_history.py`'s module docstring already says the id
  is reusable on SQLite (`max(id) + 1`); `_mk_project` inserts without an id.
- Local Postgres is **not available**: no Docker, no `psql`; the only cluster on
  this machine belongs to KOMPAS (port 5433) and must not be touched. The SQLite
  fast suite is the local proof; the `tests-postgres` job is the Postgres proof.
- Preflight: `main_js_lines 11803` (max 11811), `inline_css 285`,
  `important_css 64`, `patch_tags 265`, `raw_hex_css 48`, `window_globals 513`,
  `cyrillic_html 0`, `emoji 0`, i18n `0`; mypy baseline 89 entries.

## Acceptance

1. `app.py:1659` orders the copy source by `Annotation.id`; the statement stays
   one line and `app.py` does not grow (≤ 3475 lines).
2. `tests/test_integration.py::TestCopyAnnotations::test_copy_preserves_behavior_and_animal_id`
   passes on SQLite, and the compiled SQL of the copy query contains
   `ORDER BY annotations.id` (quote the compiled statement as evidence).
3. `tests/test_keypoint_schema_history.py::test_a_hard_deleted_project_leaves_no_history_for_its_id_successor`
   passes on SQLite; on a backend that returns a different successor id it skips
   with the stated reason after the purge assertions, not before them, and it
   never asserts an explicit id.
4. `py -3.13 -m pytest -q -m "not slow and not ml"` green; `ruff check .` clean;
   `mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter`
   reports `fixed: 0, new: 0, unresolved: 89`, exit 0.
5. No schema, API, security, UI or version change; no golden contract
   (`AGENTS.md` §2) touched.
6. Postgres is not claimed as locally verified. The report says exactly what was
   proven locally and that the `tests-postgres` job is the Postgres proof.

## Verification commands

- `py -3.13 -m pytest -q -m "not slow and not ml" tests/test_integration.py tests/test_keypoint_schema_history.py`
- `py -3.13 -m pytest -q -m "not slow and not ml"`
- `ruff check .`
- `python scripts/check_ui_rules.py`
- `python scripts/check_i18n.py`
- the mypy pipeline above (repo venv has mypy 2.4.1 + mypy-baseline)
- compiled-SQL evidence for the copy query

## Preflight numbers (at `c7b9a3b`)

```
emoji 0 | inline_css 285 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (hard maximum 11811) | i18n 0 | mypy baseline 89
```

## Environment

- `:8000` never; `:8010` is the orchestrator's and is not needed here.
- `python` on PATH is 3.15 without fastapi; use `py -3.13` for pytest. The repo
  venv (`C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`)
  has mypy, mypy-baseline and ruff; either interpreter is fine for those.
- No Postgres, no Docker, no model inference, no downloads.

## Owner decisions already made

1. Fix the two `tests-postgres` failures; CI must go green.
2. The product's copy order should be deterministic and preserve the source
   order; the id-successor test is SQLite-only.
3. No workflow or dependency change in this task.

## Stop conditions

- the copy failure is not explained by the missing `ORDER BY` (e.g. a lost
  `behavior` column) — report it instead of patching the test;
- the history test needs a product/schema change to become DB-independent;
- a new dependency, a workflow edit or a golden-contract change would be needed;
- `app.py` would have to grow;
- the full fast suite does not stay green on SQLite.
