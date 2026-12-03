# audit-1 — 2026-12-03-postgres-ci

- **Auditor:** code-auditor (round 1)
- **Brief:** `docs/agents/runs/2026-12-03-postgres-ci/brief.md`
- **Base commit:** `c7b9a3b`; tree uncommitted
- **Audit plan:** code
- **Environment:** Windows, `py -3.13` for pytest/scripts, repo venv for ruff/mypy.
  No Postgres, no Docker, no `psql`; nothing started or stopped; `:8000`/`:8010`
  untouched; no model inference.

## Verdict

`PASS WITH NOTES`

The diff is exactly the two files the brief owns, both changes do what the brief
says, the line count is unchanged, and every local check reproduces the
implementer's numbers. The Postgres effect itself — that the copy test now passes
on Postgres — is not verifiable here by construction; the `tests-postgres` job is
the proof. Two non-blocking P2 observations are recorded below.

## Tree-SHA256

```
sha256:1015cd9f9288736b3dc6cbcd34ebd038805761768903f04b15bd54c24fb1d4e5
```

Command: `python scripts/agent_tree_hash.py --exclude docs/agents/runs`
(re-run after all local checks; equal to the value the orchestrator recorded
before the audit, and unchanged by this report because the run folder is
excluded).

## Acceptance re-check

| # | Bullet | Result | Evidence I saw |
|---|---|---|---|
| 1 | `app.py:1659` orders the copy source by `Annotation.id`; one line; `app.py` does not grow (≤ 3475) | **pass** | `app.py:1659` reads `src_anns = db.query(Annotation).filter(Annotation.image_id == source_id).order_by(Annotation.id).all()`. `git diff --numstat` is `1 1 app.py`. `(Get-Content app.py).Count` = **3475**; the same count on `git show c7b9a3b:app.py` = 3475. New line is 106 chars (< `line-length = 120`). |
| 2 | Copy test passes on SQLite; the compiled SQL of the copy query contains `ORDER BY annotations.id` | **pass** | `2 passed` for the two named tests; `TestCopyAnnotations` class: `5 passed`. Compiled statements (SQLAlchemy 2.1.4, no connection): post-fix `... WHERE annotations.image_id = 1 ORDER BY annotations.id` for **both** `postgresql` and `sqlite`; pre-fix the same statement with no `ORDER BY`. |
| 3 | History test passes on SQLite; on a different successor id it skips with the stated reason *after* the purge assertions; never asserts an explicit id | **pass** | Lines 786-789 (delete + `assert not (backups_dir / file_name).exists()`) run before line 791-793 (`reused = _mk_project()`, `if reused != project_id: pytest.skip(...)`). `_mk_project()` (lines 71-82) inserts no id. The skip text is byte-identical to the brief. The remaining assertions (795-799) are untouched and pass on SQLite (ids are reused locally). |
| 4 | `pytest -q -m "not slow and not ml"` green; ruff clean; mypy `fixed: 0, new: 0, unresolved: 89`, exit 0 | **pass** | `1116 passed, 4 skipped in 114.09s`; `ruff check .` → `All checks passed!` (exit 0); mypy filter → `fixed: 0 / new: 0 / unresolved: 89`, exit 0. |
| 5 | No schema, API, security, UI or version change; no golden contract touched | **pass** | `git status --short` lists only `M app.py`, `M tests/test_keypoint_schema_history.py`, `?? docs/agents/runs/2026-12-03-postgres-ci/`. No migration, router, workflow, dependency, `version.py`, i18n or CSS change; `git diff --check` clean. §2 golden contracts: letterbox, normalised annotation space, `original_*`, export `scale/pad_x/pad_y`, additive migrations, commit-then-delete, fail-closed security, no CDN — none within 100 lines of the change (`app.py` 1653-1674 reads and writes only `annotations`). |
| 6 | Postgres is not claimed as locally verified | **pass** | The implementer report says "Not verified, by design: no Postgres run" and points at the `tests-postgres` job. |
| — | *Not verifiable by code audit*: that the GitHub `tests-postgres` job now goes 1120/1120 | **not verifiable** | No Postgres here (brief: no Docker, no `psql`, KOMPAS 5433 off limits). Owned by the CI run. |

### Ordering trace (bullet 2, in full)

1. `app.py:1669-1672` — the insert loop consumes `src_anns` in list order and
   creates `Annotation(image_id=target_id, ..., behavior=a.behavior,
   animal_id=a.animal_id)`; nothing sorts, dedups or filters the list, and
   `count` is `len(src_anns)`, so no row can be dropped.
2. Insertion order → id order. Instrumented flush of the exact loop on SQLite:
   one `executemany` of
   `INSERT INTO annotations (image_id, x, y, w, h, label, confidence, is_frozen,
   behavior, behavior_source, animal_id) VALUES (...) RETURNING id`
   with the parameter sets in list order (`... 'eat', None, 11` first). The
   assigned target ids were `[(3, 'eat', 11), (4, 'stand', 22)]`. SQLAlchemy
   aligns `RETURNING` rows with the parameter sets, so the ids inherit the source
   `ORDER BY` on Postgres as well; no Postgres-specific path reorders them.
3. `routers/images.py:580` — `get_annotations` returns
   `.order_by(Annotation.id)`, which is what the test reads through
   `_get_annotations_via_api`.
4. Source ids: `_mk_annotation` commits `eat` before `stand` (test lines 129-130),
   so `eat` has the lower source id on both backends; `ORDER BY id` therefore
   yields `eat, stand`, and the target inherits that.

## Findings

| Severity | File:line | Finding | Blocking |
|---|---|---|---|
| P2 | `app.py:1670-1672` | `copy_annotations` copies `behavior` but not `behavior_source`, so a copied box's behaviour loses its provenance and lands in the `unknown` bucket of `routers/projects.py:286`. Pre-existing (present at `c7b9a3b`), untouched by this diff, and out of the brief's scope (the brief fixes one query order). Other copy paths do copy it (`routers/images.py:701,723`), so the two copy features disagree. If the owner wants parity, `behavior_source=a.behavior_source` in the same constructor is still one line and does not grow the file — but it is a separate, product-visible change and belongs in its own brief. | no |
| P2 | `tests/test_keypoint_schema_history.py:792-793` | The skip is correct and brief-mandated, but it also drops two assertions that do *not* depend on id reuse and would still be meaningful on Postgres: `_history(client, reused) == []` (a brand-new project must have no history) and the `error.schemaHistoryInvalid` refusal. Splitting the test — assert the empty history and the refusal for the fresh id, skip only the "same id came back" premise — would keep that coverage on every backend. Not a violation: the brief says exactly this skip, the purge assertions still run everywhere, and the underlying invariant (file *name* must not outrank the payload's project stamp) remains covered by `test_a_backup_stamped_for_another_project_row_is_hidden` (line 802, asserts empty history + `400 error.schemaHistoryInvalid` for both a mis-stamped and an unstamped file, and passes locally). Coverage is adequate; this is a nicer-to-have, not a gap that hides the bug class. | no |

No P0 and no P1 findings.

### Residual risk on the Postgres copy test (bullet 4 judgement)

- The failing assertion (`assert 'stand' == 'eat'`) is fully explained by the
  missing `ORDER BY`: the GET ordering was already by id, the target ids follow
  the insert order, and only the source order was undefined. The change closes
  exactly that hole and nothing else in the function can reorder or drop rows
  (`count`, `behavior`, `animal_id` all pass through unchanged).
- Not addressed, deliberately: `behavior_source` (P2 above) — the test does not
  read it, so it cannot cause this failure.
- The CI log shows `2 failed, 1111 passed, 7 skipped` = 1120 collected under
  `--maxfail=5`; a completed run means the whole suite executed, so no *other*
  Postgres-only failure is hidden behind the first five. Locally the same 1120
  are collected (1116 + 4 env-dependent skips).
- Remains unverified without Postgres: (a) that Postgres 16 actually returns the
  target rows in the assigned-id order through the ORM identity map and the GET
  endpoint (the code says yes; only the CI run proves it); (b) that the new skip
  branch itself works — SQLite never takes it locally, so the CI run will be its
  first execution. `pytest` is imported at line 34 and the branch is three plain
  lines, so the risk is low, but it is genuinely unexercised here.

## Checks I ran

```
git status --short
  M app.py
  M tests/test_keypoint_schema_history.py
  ?? docs/agents/runs/2026-12-03-postgres-ci/

git diff --stat
  app.py                                | 2 +-
  tests/test_keypoint_schema_history.py | 3 ++-
  2 files changed, 3 insertions(+), 2 deletions(-)

git diff --numstat
  1  1  app.py
  2  1  tests/test_keypoint_schema_history.py

(Get-Content app.py).Count  -> 3475
(git show c7b9a3b:app.py, line count) -> 3475

git diff --check -> exit 0

py -3.13 -m pytest -q -m "not slow and not ml" tests/test_integration.py::TestCopyAnnotations::test_copy_preserves_behavior_and_animal_id tests/test_keypoint_schema_history.py::test_a_hard_deleted_project_leaves_no_history_for_its_id_successor
  ..                                                                       [100%]
  2 passed in 1.95s

py -3.13 -m pytest -q -m "not slow and not ml" tests/test_integration.py tests/test_keypoint_schema_history.py
  35 passed, 1 skipped in 5.32s
  SKIPPED [1] tests/test_keypoint_schema_history.py:925: symlinks are not available here (WinError 1314)   [pre-existing]

py -3.13 -m pytest -q -m "not slow and not ml"
  1116 passed, 4 skipped in 114.09s (0:01:54)
  SKIPPED [1] tests/test_health.py:47  prometheus-fastapi-instrumentator not installed
  SKIPPED [1] tests/test_health.py:58  prometheus-fastapi-instrumentator not installed
  SKIPPED [1] tests/test_imports.py:76 symlink not supported
  SKIPPED [1] tests/test_keypoint_schema_history.py:925 symlinks are not available here

<venv>/python -m ruff check .
  All checks passed!                                          exit 0

python scripts/check_ui_rules.py
  rule                   now  baseline   delta
  emoji                    0         0       0
  inline_css             285       300     -15
  important_css           64        64       0
  patch_tags             265       267      -2
  raw_hex_css             48        79     -31
  cyrillic_html            0         0       0
  window_globals         513       516      -3
  main_js_lines        11803     12306    -503
  OK: no UI debt regression.                                  exit 0
  (no counter above the brief's preflight; no --write-baseline; baseline file unchanged in git)

python scripts/check_i18n.py
  OK: no new untranslated strings (legacy baseline: 0).        exit 0

<venv>/python -m mypy app.py services/ routers/ --ignore-missing-imports | <venv>/python -m mypy_baseline filter
  Found 89 errors in 14 files (checked 69 source files)
  total errors:
    fixed: 0
    new: 0
    unresolved: 89
  (assignment 54, arg-type 35)                                exit 0

compiled SQL (offline, sqlalchemy 2.1.4, literal_binds, no connection, no file written)
  postgresql PRE-FIX : SELECT annotations.id, ..., annotations.animal_id FROM annotations WHERE annotations.image_id = 1
  postgresql POST-FIX: ... WHERE annotations.image_id = 1 ORDER BY annotations.id
  sqlite     PRE-FIX : SELECT annotations.id, ..., annotations.animal_id FROM annotations WHERE annotations.image_id = 1
  sqlite     POST-FIX: ... WHERE annotations.image_id = 1 ORDER BY annotations.id

insert-order probe (exact loop, SQLite)
  INSERT INTO annotations (image_id, x, y, w, h, label, confidence, is_frozen,
    behavior, behavior_source, animal_id) VALUES (?, ..., ?) RETURNING id   [executemany]
  params[0]: (2, 0.1, 0.1, 0.2, 0.2, 'pig', None, 0, 'eat', None, 11)
  target by id: [(3, 'eat', 11), (4, 'stand', 22)]

python scripts/agent_tree_hash.py --exclude docs/agents/runs
  sha256:1015cd9f9288736b3dc6cbcd34ebd038805761768903f04b15bd54c24fb1d4e5
```

I did not start, restart or stop any server, run no model inference and touched
no Postgres cluster.

## Notes for the owner

1. The 1120-test collection matches CI exactly; the only remaining uncertainty
   is Postgres execution itself, so the `tests-postgres` job is the acceptance
   signal for this change.
2. The new skip branch has never executed locally (SQLite reuses the id). It is
   three plain lines after `import pytest`, but the CI run is its first run.
3. `copy_annotations` still drops `behavior_source`; pre-existing, out of scope
   here, worth a separate one-line brief if you want parity with
   `routers/images.py:701`.
4. The id-successor test could keep its "empty history for a fresh project"
   assertion on Postgres by splitting the test; the invariant itself is already
   covered by `test_a_backup_stamped_for_another_project_row_is_hidden`.
