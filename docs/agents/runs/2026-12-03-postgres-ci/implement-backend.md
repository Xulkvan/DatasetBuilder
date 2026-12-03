# implement-backend — 2026-12-03-postgres-ci

Brief: `docs/agents/runs/2026-12-03-postgres-ci/brief.md`. Base commit `c7b9a3b`.
Server half only: `app.py` and `tests/test_keypoint_schema_history.py`.
`tests/test_integration.py`, `routers/images.py`,
`services/keypoint_schema_service.py`, `tests/conftest.py`, the workflows and the
requirements were read, not edited.

## Status

done

## Files changed

`app.py` — `copy_annotations` reads its source rows ordered by `Annotation.id`
(line 1659, one line, 3475 → 3475 lines).
`tests/test_keypoint_schema_history.py` — the id-successor assertion becomes a
dialect-aware `pytest.skip` after the purge assertions (lines 791-793).
`docs/agents/runs/2026-12-03-postgres-ci/implement-backend.md` — this report.

## What changed

1. **Deterministic copy order** → `app.py:1659` is now
   `src_anns = db.query(Annotation).filter(Annotation.image_id == source_id).order_by(Annotation.id).all()`.
   The insert loop below it is untouched, so target rows are created in the
   source's id order; `GET /api/images/{id}/annotations`
   (`routers/images.py:580`, `.order_by(Annotation.id)`) therefore returns the
   copied pair in the same order on every backend. Nothing else in the function
   changed — same delete-then-insert, same single `commit()`, same response
   `{"status": "ok", "count": len(src_anns)}`.
2. **Dialect-aware id-successor case** → after `reused = _mk_project()`, the
   unconditional `assert reused == project_id, (reused, project_id)` is replaced
   by

   ```python
   if reused != project_id:
       pytest.skip("this backend does not reuse project ids; the id-successor case is SQLite-only")
   ```

   The skip sits after both purge assertions (`DELETE .../permanent` returns 200
   and the backup file is gone). No explicit project id is inserted, and the
   successor-only assertions below it (`_history(client, reused) == []`, the
   `400 error.schemaHistoryInvalid` refusal, `_raw(reused) is None`) still run
   and pass on SQLite. On a non-reusing backend that branch skips instead of
   asserting an id the sequence will never hand out. The DB-independent
   invariant it protects — a stale file must not be readable by the row that
   later holds the id — remains covered by
   `test_a_backup_stamped_for_another_project_row_is_hidden` (line 802, passes
   locally), as the brief states.

## Contract touched

`none` in shape: no endpoint, request/response field, error code, status code or
DB column changed.

One observable nuance, backward compatible: the copy endpoint now always inserts
in source `Annotation.id` order, so a copied target's annotation list has a
defined order on every backend (previously unspecified on Postgres). The source
image is still required to belong to the same project (`400` unchanged).

## Threat surface

`none`. The copy endpoint keeps its `annotation.write` permission rule
(`services/route_permissions.py:312`) and its existing project-membership check;
no auth, permission, IDOR, SSRF, path traversal, XSS, API-key scoping or
log/export content is touched. The query stays scoped by `image_id = source_id`;
no new input reaches SQL, and no value is added to a log line.

## Skills used

`none` — the brief supplied both root causes as verified facts; I confirmed them
by reading the code (`src_anns` without `ORDER BY`; SQLite `max(rowid) + 1` in
the test helper) rather than by investigation, so no debugging skill was needed,
and the file/line locations were known so no graph query was needed.

## Verification

Interpreter for pytest/scripts: `py -3.13` (3.13.1); ruff/mypy from the repo
venv (`C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`,
mypy 2.4.1, mypy-baseline 0.7.4).

```
> py -3.13 -m pytest -q -m "not slow and not ml" tests/test_integration.py tests/test_keypoint_schema_history.py
................................s...                                     [100%]
35 passed, 1 skipped in 9.71s
SKIPPED [1] tests\test_keypoint_schema_history.py:925: symlinks are not available here: [WinError 1314]
```

```
> py -3.13 -m pytest -q -m "not slow and not ml" tests/test_keypoint_schema_history.py::test_a_hard_deleted_project_leaves_no_history_for_its_id_successor tests/test_integration.py::TestCopyAnnotations::test_copy_preserves_behavior_and_animal_id -v
tests\test_keypoint_schema_history.py .                                  [ 50%]
tests\test_integration.py .                                              [100%]
2 passed in 5.46s
```

(The id-successor test took the SQLite path — ids are reused locally — and
passed; the only skip above is the pre-existing symlink test at line 925.)

```
> py -3.13 -m pytest -q -m "not slow and not ml"
1116 passed, 4 skipped in 115.00s (0:01:55)
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:925: symlinks are not available here
```

Collection is the same 1120 tests the CI job collected (1111 passed + 7 skipped
+ 2 failed); only the environment-dependent skips differ.

Compiled SQL of the exact expression on `app.py:1659` (offline compile, no
connection, no file written):

```
PRE-FIX  (filter only):
SELECT annotations.id, annotations.image_id, annotations.x, annotations.y,
       annotations.w, annotations.h, annotations.label, annotations.confidence,
       annotations.is_frozen, annotations.behavior, annotations.behavior_source,
       annotations.animal_id
FROM annotations
WHERE annotations.image_id = %(image_id_1)s::INTEGER

POST-FIX (postgresql dialect):
SELECT annotations.id, ... , annotations.animal_id
FROM annotations
WHERE annotations.image_id = %(image_id_1)s::INTEGER ORDER BY annotations.id

POST-FIX (sqlite dialect):
SELECT annotations.id, ... , annotations.animal_id
FROM annotations
WHERE annotations.image_id = ? ORDER BY annotations.id
```

(The column list is wrapped for width in the PRE-FIX block and elided to
`... , annotations.animal_id` in the two POST-FIX lines; the full statements
were printed and are identical except for the placeholder, both ending in
`ORDER BY annotations.id`.)

```
> ruff check .
All checks passed!                                   (exit 0)
```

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

OK: no UI debt regression.                          (exit 0)
```

```
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0). (exit 0)
```

```
> mypy app.py services/ routers/ --ignore-missing-imports | mypy_baseline filter
Found 89 errors in 14 files (checked 69 source files)

total errors:
  fixed: 0
  new: 0
  unresolved: 89

errors by error code:
  assignment                54
  arg-type                  35
                                                      (exit 0)
```

Extra, not required by the brief: `py -3.13 scripts/check_agent_roster.py` →
`agent roster: clean (8 agents, 7 subagents)`, exit 0.

Not verified, by design: **no Postgres run**. There is no Docker and no `psql`
here, and the only local cluster on 5433 belongs to KOMPAS and was not touched.
The local proof is SQLite plus the compiled SQL above; the GitHub
`tests-postgres` job is the Postgres proof for the ordering effect and for the
skip branch. No server was started, restarted or stopped (`:8000` and `:8010`
untouched), no model inference, download or pipeline run.

## Acceptance

1. **`app.py:1659` orders by `Annotation.id`, one line, no growth** — pass.
   `git diff` is a one-line replacement; `sum(1 for _ in open('app.py'))` =
   3475 before and after.
2. **Copy test passes on SQLite; compiled SQL contains `ORDER BY
   annotations.id`** — pass. `2 passed` in the targeted run (single test also
   `1 passed`); compiled statements for both dialects quote
   `ORDER BY annotations.id`, the pre-fix expression has no `ORDER BY`. The test
   itself is unchanged (two annotations, four value assertions).
3. **History test passes on SQLite, skips after the purge assertions with the
   stated reason, never asserts an explicit id** — pass. It passed on SQLite;
   the diff shows the skip replacing the assertion at line 791-793, after
   `deleted.status_code == 200` and `assert not (backups_dir / file_name).exists()`;
   the skip text is exact; `_mk_project()` still inserts without an id; every
   other assertion in the test is untouched.
4. **Fast suite green, ruff clean, mypy `fixed: 0, new: 0, unresolved: 89`,
   exit 0** — pass, numbers above.
5. **No schema/API/security/UI/version change; no golden contract touched** —
   pass. Diff touches one query's row order and one test branch; no migration,
   no route, no schema, no i18n, no version, no dependency, no workflow.
6. **Postgres not claimed as locally verified** — pass; see Verification.

## Deviations from the brief

none.

## Blocked on the other half

none.

## Open questions

none.

## Next-step risk

If `tests-postgres` still reports `stand` before `eat`, the remaining suspect is
not this query but something re-reading or re-ordering the copied rows; the
compiled SQL and the SQLite run cannot show that, so the next CI run is the
evidence.
