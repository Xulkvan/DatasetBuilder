# Security audit — S2 round 3 (close-out)

- **Run:** `2026-12-13-behavior-v2-s2`, round 3
- **Mode:** diff (`d96ea7a` → working tree), delta read as round 2 → now
- **Tree hashed:** `sha256:3c0145891c620466c306650c9c8bee9e0ce94e5ca68287c7b5ad389d2fed866a`
  (recomputed at the start and again after the probes; matches the orchestrator's value)
- **Verdict:** `PASS WITH NOTES` — the round-2 `P1` is closed and reproduced as closed
  through all three purge paths; the new regression test pins both halves of the fix.
  One new `P2` (cache invalidation is not generation-checked, so an in-flight reader can
  re-insert the retired thresholds for 60 s) and the deferred items are unchanged, one of
  them now reachable on a hand-dropped table as a `P3`. No `P0`, no `P1`.

## Mode

diff. The round-3 delta is small and was audited as such: `services/project_service.py`
(+16: the `BehaviorCalibration` delete and the per-id cache invalidation),
`tests/test_behavior_calibration.py` (one new test), `docs/design/DESIGN.md` (the stale
`__sep` mention removed), `js/features/behavior-panel.js` and `style.css` (the UI-only
`P3`s). The rest of the tree is at its round-2 state; I re-read the changed code in
context (router → project service → behaviour service → cache) instead of trusting
`fix-2.md`, and re-ran the security suites over the whole surface because the purge
helper is shared by the permanent delete, empty-trash and trash-TTL paths.

## Threat model delta

`SECURITY.md` is unchanged. The only in-scope surface this delta touches is the project
lifecycle of the new project-scoped calibration table (`behavior_calibrations`):
cross-project isolation after a hard delete, id reuse, transactional consistency of the
delete, and the 60 s thresholds cache. Re-run on the delta: authentication/401 and
project access on the delete paths (not changed, suites green), CSRF on the changed
`POST`/`DELETE` (middleware untouched, verified 403 without the header), IDOR (no route
change), data/secret leakage (the fix only removes data), XSS in the changed panel code
(no HTML sink), SSRF/traversal/archives (no new outbound call, path or archive code), API
v2 and exports (not touched). Out of scope and not re-opened: the in-memory rate limiter
(ADR-0008), `/api/docs`, host/admin compromise.

## Verdict

`PASS WITH NOTES`.

- Round-2 `P1` (purged project's calibration inherited by the next project that reuses the
  id) is **closed**: the row is deleted inside the purge's single transaction
  (`services/project_service.py:55-61`, commit at `:92`) and the cache entry for every
  purged id is dropped after the commit (`:94-98`). Reproduced end-to-end as *not* working
  on the fixed tree through `DELETE /projects/{id}/permanent`, `POST /projects/trash/empty`
  (two ids in one call) and `cleanup_expired_trash`; in every case the reused id answers
  `source="default"`, `metrics=null`.
- The delete really is transactional: injected failures before the commit leave both the
  project and the calibration row intact; the success path removes both. No half state.
- The single new finding is a narrow cache race (`P2`), reproducible only by widening the
  two-line window between the calibration SELECT and the cache write; it is not a
  regression of the row delete and does not re-open the `P1`.
- Deferred items are unchanged: O(N) re-measure (fresh numbers below, same linear shape),
  synchronous fit (code untouched), pre-table write path (`P3`, now also reachable through
  the purge on a hand-dropped table, with rollback so nothing is half-deleted).

## Scope covered

| Area | Method | Result |
|---|---|---|
| Purge lifecycle: permanent delete | In-process `fastapi.testclient`, throwaway sqlite under `%TEMP%`, real HTTP `DELETE /api/projects/{id}/permanent`; calibration seeded through `_write_calibration` (the writer `POST /calibrate` uses), cache primed through `GET /review` | row deleted, cache entry gone, id reused by the next project, `source="default"`, `metrics=None` |
| Purge lifecycle: empty trash, two ids in one call | Real `POST /api/projects/trash/empty` after soft-deleting both projects; both caches primed; ids read back after reuse | both rows 0, both cache entries gone, both reused ids answer `default` |
| Purge lifecycle: trash TTL, no actor | Soft delete, `trash_ttl_days_override=1`, `deleted_at` backdated, real `cleanup_expired_trash`; then id reuse | row 0, cache 0, reused id `source="default"`, `metrics=None` |
| Purge isolation | Seed two projects, purge one, read the other's `GET /thresholds` and the purged id's cache | survivor still `calibrated` with its own `head_down=1.44`; only purged id invalidated |
| Transaction boundary | Three injected failures (commit, Project step after the calibration DELETE, calibration step) and a control, with a `before_cursor_execute` log of the issued statements, then a fresh-session read | calibration DELETE and project DELETE are in the same transaction; every failure point rolled back to `(project=1, calibration=1)`; control `(0, 0)` |
| Cache invalidation breadth | Direct read of `_THRESHOLDS_CACHE` after a two-id purge; per-id loop read | both purged ids dropped, survivor untouched |
| Concurrent reader | Thread enters `_get_thresholds_cached`, window widened with an event between the SELECT and the cache write, purge+id reuse in that window | **stale entry re-inserted after the commit** — new `P2` |
| Round-2 checklist on the delta | `git diff d96ea7a` file list; `git diff` of `routers/`, `app.py`, `services/route_permissions.py`, `requirements*`, `models.py`; `security.py`; grep of the changed UI for sinks | no new path, no new permission row, no CSRF change, no response change, no dependency, `Setting.value` untouched, no HTML sink |
| RBAC / 401 / 403 / CSRF / IDOR regression | `pytest` security set (105 tests) + probe without `X-Requested-With` | all green; `POST /projects` and `DELETE /projects/{id}/permanent` answer 403 `CSRF check failed` without the header |
| Stored XSS in the delta | `grep innerHTML\|insertAdjacentHTML\|outerHTML\|document.write\|eval(\|style=` over `behavior-panel.js`; read of `renderThresholds` / the locale re-render | none; `replaceChildren` + DOM nodes, the cached payload is rendered through `textContent` |
| Reliability deferrals | Re-measure at 500 and 2 000 labels; read of the calendar path and `run.py`; dropped-table probes | unchanged; see **Reliability findings** |

## Findings

### Closure table — round-2 findings

| Round-2 id | Severity | Status | Evidence |
|---|---|---|---|
| `P1` — `behavior_calibrations` row survives `_purge_projects`, next project inherits thresholds + metrics | P1 | **closed** | `services/project_service.py:55-61` deletes the row before the `Project` delete and the single `db.commit()` at `:92`; `:94-98` drops the cache for every purged id after the commit. Transcript below: all three purge paths, id reused, `/thresholds` `source="default"` `metrics=null`, `/summary` `calibration.source="default"`. Test `tests/test_behavior_calibration.py:456` passes; with the invalidation neutered at runtime the same test fails (`{'head_down': 1.55} != {'head_down': 1.0}`), so it does pin the cache half, not just the row. |
| `P2` — no cross-project authorization test for the two new GETs | P2 | **closed (round 2)** | `tests/test_idor.py:104-140`; `pytest tests/test_idor.py` green in this round's 105-test run. |
| `P3` — reset/save raise `OperationalError` on a database that has not created the table | P3 | **deferred, unchanged** | `services/behavior_service.py` untouched this round; re-probed on a hand-dropped table (see **Reliability findings**). |
| Concurrent-calibration race note | — | **no longer a finding** | No change to `_write_calibration`; the round-2 four-thread result (one row, no exception) stands. |

### Reproduction — the round-2 P1 against the fixed tree

Method: in-process `fastapi.testclient`, throwaway sqlite `DB_PATH` and `DATA_ROOT` under
`%TEMP%`, `AUTH_MODE=local`; the calibration is written through `_write_calibration` (the
same function `POST /calibrate` calls) and the cache is warmed through `GET /review`,
which calls `_get_thresholds_cached`. No server was started or contacted.

```
== 1. permanent delete path (round-2 exploit, exact steps) ==
before purge: project=1 calibration rows=1 cache=True GET thresholds -> 200 source='calibrated'
              effective_head_down=1.55 metrics_n=4242
DELETE /api/projects/1/permanent -> 200 {'status': 'ok', 'deleted_id': 1, 'permanent': True}
after purge: calibration rows=0 cache=False
GET thresholds on purged id 1 -> 404 (no project there any more)
new project id=1 id_reused=True projects=1
GET /thresholds/1 -> 200 source='default' metrics=None effective_head_down=1.0
GET /summary/1 -> 200 calibration={'source': 'default', 'stale': False} labeled=0
RESULT1 fixed

== 2. empty-trash path, two projects purged in one call ==
before: ids=2,3 rows=1,1 cache=True,True
POST /api/projects/trash/empty -> 200 {'status': 'ok', 'deleted': 2}
after: rows=0,0 cache=False,False
new ids=2,3 reused=True,True sources='default','default' metrics=None,None
RESULT2 fixed

== 3. trash-TTL purge with no actor (cleanup_expired_trash) ==
cleanup_expired_trash -> purged=1 rows=0 cache=False
new id=4 reused=True source='default' metrics=None
RESULT3 fixed
```

Isolation control (same probe, one project purged while the other is calibrated):

```
before: a=1 b=2 rows=[1, 1]
after purging 2: a.source='calibrated' a.head_down=1.44 b.http=404 b.cached=False
RESULT isolation fixed
```

### New finding

```
P2 — services/behavior_service.py:202-204 + services/project_service.py:97-98 — a reader that read before the purge commit can re-insert the retired thresholds into the 60 s cache after the invalidation has run
Exploit: thread A enters `_get_thresholds_cached(1)` and reads the payload; the purge commits and calls `invalidate_thresholds_cache(1)`; A then writes `_THRESHOLDS_CACHE[1] = (now, old_set)`; a project created with id 1 is served the deleted project's thresholds by `predict_behavior` (`behavior_service.py:456`) and `review` (`:958`) for up to 60 s — reproduced by pausing A in that two-line window with an event (the window is in the shipped code; only its width is instrumented)
Impact: the same cross-project calibration exposure as the round-2 P1, but only through the cache and only for rules inference, while `/thresholds` and `/summary` answer `default` (they read the row directly) — the endpoints disagree for the TTL; narrow: needs a concurrent request in a sub-millisecond window plus id reuse, so this is P2, not the deterministic P1
Evidence: instrumented in-process sqlite probe — victim `cached=False db_row=1`; `purge committed: db rows=0 cached=False`; new project `id=1 reused=True`; reader returned `{'head_down': 1.55, ...}`; `cache after the race: (1797201456.02, {'head_down': 1.55, ...})`; `_get_thresholds_cached(1) -> {'head_down': 1.55, ...}` while `GET /thresholds/1 source='default'`
Fix: bump a module-level generation counter in `invalidate_thresholds_cache` and have `_get_thresholds_cached` skip its cache write if the generation changed since the read (or invalidate again after the write / refuse to cache an id whose project row is gone); a second cheap layer is to compare the cached entry's project `created_at`
```

No other new finding on this delta. Verified non-findings, so not re-reported: the delete
is project-scoped (survivor probe above); the failure paths leave no half state; RBAC,
CSRF, authentication and the response shapes are unchanged; the UI delta has no HTML sink.

### Checklist — round-2 items on the round-3 delta

| Item | Method | Result |
|---|---|---|
| New path | `git diff d96ea7a -- routers/ app.py`; full `git diff --stat`; `tests/test_route_permissions_16.py` | none; `app.py` carries only the round-1 `/validate` gate, `routers/behavior.py` is at its round-2 state, no route decorator added |
| New permission row | `git diff d96ea7a -- services/route_permissions.py` | only the two additive rows from round 2 (`summary`, `review` → `annotation.write`); nothing removed, nothing added this round |
| CSRF change | `git diff d96ea7a -- security.py` (empty); probe without `X-Requested-With` | unchanged: `POST /api/projects` → 403 `{"detail":"CSRF check failed"}`; `DELETE /api/projects/1/permanent` → 403 |
| Data leakage | read of the changed responses / `git diff` of `routers/behavior.py` (unchanged); probe output | no field added or changed; the fix only removes rows |
| New dependency | `git diff d96ea7a -- requirements.txt requirements.lock` | empty |
| `Setting.value` untouched | `models.py:92-95`; `git diff d96ea7a -- models.py` | `value = Column(String(255), nullable=False)` unchanged; `models.py` carries only the round-1 additive table |
| Golden contracts (`AGENTS.md` §2) | diff of `models.py`, `app.py`, `services/project_service.py`; `Base.metadata.create_all` path | no ALTER, no FK, additive only, fail-closed behaviour untouched |
| XSS / SSRF / traversal / archives / API v2 | grep of the changed UI for sinks; added-line scan for `requests|httpx|urlopen|socket|subprocess|zipfile|tarfile|open(`; file list | no sink, no outbound call, no archive or user path, no API v2 change |

## Reliability findings

```
P2 — services/behavior_service.py:909/943 (measurement at :545) — summary/review still re-measure the whole project on every GET (round-1 P2, deferred, unchanged)
Exploit: repeat GET /api/projects/{id}/behavior/review; `limit=5` clamps the page only, `total` and `disagreements` walk every label
Impact: work grows linearly with labels × keypoints, no ceiling and no cache; with a stored calibration `GET /thresholds` pays the same scan for `stale`
Evidence: in-process sqlite, 5 keypoints per label — n=500: review 0.149 s, summary 0.079 s, thresholds 0.079 s; n=2000: review 0.298 s, summary 0.266 s, thresholds with a calibration 0.240 s (`stale=true`) (round 2: 0.182 / 0.224 / 0.167 s at 2 000) — same linear curve, no improvement and no regression of kind
Fix: unchanged — cache the measured set per (project, label fingerprint) with the 60 s TTL, and compute the pose-free counters as SQL aggregates
```

```
P2 — routers/behavior.py:93-97 + services/behavior_service.py:734/777 — the calibration fit still runs synchronously in the request thread with no ceiling (round-1 P2, deferred, unchanged)
Exploit: POST /api/projects/{id}/behavior/calibrate concurrently; a refused fit writes nothing, so retrying is free
Impact: 2 passes × up to 6 grids × ≤5 folds × N rule evaluations of CPU per request, no timeout, no cancellation; `run.py:108-112` still starts uvicorn without `workers`/`limit_concurrency`, so enough concurrent calls exhaust the threadpool for every user
Evidence: code read (`routers/behavior.py:97` calls the service inline; `run.py` has no `workers` or `limit_concurrency`); round-2 measurement (16.58 s at 10 500 labels) and the four-thread probe stand, and this fix round does not touch `behavior_service.py`
Fix: unchanged — move the fit to the job infrastructure or bound it with a deterministic per-class subsample
```

```
P3 — services/project_service.py:59-61 — the purge now raises `OperationalError` on a database without the `behavior_calibrations` table (new path, same deferred class as reset/save)
Exploit: not reachable through a supported start path — `Base.metadata.create_all` creates the table at start-up; on a throwaway DB, `DROP TABLE behavior_calibrations`, then `DELETE /api/projects/{id}/permanent`
Impact: the request answers 500 (traceback + SQL fragment with the project id in the log, no secret); the transaction rolls back, so the project and its data stay, no half state; repeats until the process restarts
Evidence: dropped-table probe — `GET /thresholds` and `GET /summary` stay 200 `default`; `DELETE /calibrate` raises `OperationalError: no such table: behavior_calibrations [SQL: DELETE FROM behavior_calibrations WHERE behavior_calibrations.project_id = ?]`; `DELETE /permanent` raises the same for the `IN (?)` form; `project 3 still present after the failed purge = True`
Fix: wrap the calibration delete in the same `db.begin_nested()` guard `_read_calibration` uses (a missing table means there is nothing to delete), together with the deferred reset/save item
```

## Checks I ran

- `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
  → `sha256:3c0145891c620466c306650c9c8bee9e0ce94e5ca68287c7b5ad389d2fed866a`
  (start and end of the round; equals the orchestrator's value).
- `git status --short`, `git diff --stat d96ea7a` → 20 modified + 8 new paths, unchanged in
  composition by the probes; only `docs/agents/runs/**` is added by this report (excluded
  from the hash).
- `git diff d96ea7a -- services/project_service.py services/route_permissions.py models.py
  app.py requirements.txt requirements.lock config.py services/pipeline_service.py`,
  `git diff d96ea7a -- security.py` (empty) → read in full.
- `py -3.13 -m pytest -q tests/test_behavior_calibration.py tests/test_purge_projects.py
  tests/test_purge_full.py tests/test_backend_integrity.py tests/test_orphan_keypoints.py
  tests/test_keypoint_schema_history.py` → **61 passed, 1 skipped** in 14.02 s (skip:
  symlinks unavailable on this Windows account).
- `py -3.13 -m pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py
  tests/test_csp.py tests/test_csrf.py tests/test_rbac_complete.py
  tests/test_rbac_bulk_rename.py tests/test_path_traversal.py tests/test_zip_bomb.py
  tests/test_permissions.py tests/test_download_limit.py tests/test_login_xff.py
  tests/test_safe_http_client.py tests/test_route_permissions_16.py` → **105 passed**
  in 37.57 s.
- `py -3.13 -m pytest -q tests/test_behavior_calibration.py tests/test_behavior_review.py
  tests/test_behavior_rules.py tests/test_behavior_rules_project31.py
  tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py
  tests/test_behavior_api.py tests/test_behavior_source.py
  tests/test_behavior_aliases.py` → **185 passed** in 11.70 s.
- `py -3.13 -m pytest -q -p neuter_plugin
  tests/test_behavior_calibration.py::test_purge_projects_removes_the_calibration_and_its_cache_entry`
  with a temp plugin that replaces `project_service.invalidate_thresholds_cache` with a
  no-op → **1 failed** (`{'active_speed': 1.1} != {'active_speed': 1.0}`,
  `{'head_down': 1.55} != {'head_down': 1.0}`): the new test does pin the invalidation,
  not only the row delete.
- Purge probes (`probe1_orphan.py`, `probe5_isolation.py`): the transcript above; three
  purge paths, id reuse, `default`/`None`, isolation.
- Atomicity probe (`probe2_atomicity.py`): statements logged with `before_cursor_execute`;
  `commit_fail` (11 deletes issued, both DELETEs included, rollback → `(1,1)`),
  `project_step_fail` (calibration DELETE issued, project DELETE not, rollback → `(1,1)`),
  `calib_step_fail` (5 deletes, rollback → `(1,1)`), `control_ok` → `(0,0)`.
- Race probe (`probe3_race.py`): the `P2` transcript above.
- Reliability probe (`probe4_reliability.py`): the timings above; dropped-table matrix
  above.
- CSRF probe (`probe6_csrf.py`): 200 with `X-Requested-With`, 403 without on `POST
  /api/projects` and `DELETE /projects/{id}/permanent`.
- `:8010`, GET only: `/api/version` → `V16.1.0`; `/api/projects` → `1:S2 demo behaviour,
  2:S2 demo empty`; `/projects/1/behavior/thresholds` → `source:"default"`,
  `metrics:null`, `stale:false`, the six default thresholds; `/projects/1/behavior/summary`
  → `labeled 24 / manual 0 / without_source 24 / anchors_ok 23 / calibration
  {"source":"default","stale":false}`.
- `py -3.13 -m pip_audit -r requirements.txt` → **not installed** (`No module named pip_audit`).
- `semgrep --version` → **not installed** ("not recognized as an internal or external command").
  Not installed, not run; dependencies are unchanged by this diff anyway.
- `py -3.13 -m ruff check services/project_service.py services/behavior_service.py
  tests/test_behavior_calibration.py` → `All checks passed!`

## Not verified

- PostgreSQL/MySQL: no server here. The delete is plain SQL in the same transaction and the
  cache is process-local, so the mechanism is backend-independent, but the DDL and the
  transaction behaviour were not executed there. Both backends do not reuse ids the way
  SQLite does in the desktop default, which lowers the impact of both the closed `P1` and
  the `P2` race there (an accumulating orphan row / a stale process-local cache instead of
  a cross-project read).
- The `P2` race was reproduced by widening the window with an event, not by natural timing;
  its real-world frequency (a sub-millisecond interleaving plus id reuse) was not measured.
- The old orphan exploit was not re-run against a pre-fix build in this round (round 2 has
  that transcript); the closed state was reproduced on the fixed tree, and the new test was
  proven to fail when the invalidation is neutered.
- No `POST`/`DELETE` was sent to `:8010`; every write probe ran in-process against throwaway
  databases. The visual states of the fixed UI were not re-checked (visual audit's remit).
- `:8000` was never contacted; `:8010` was never started, restarted or stopped.

## Notes for the owner

- The purge leaves the retired `behavior_calibration_<id>` / `behavior_thresholds_*`
  settings rows of the purged project. Nothing reads them today (only
  `reset_behavior_calibration` mentions them), so there is no leak — but if S3 or a
  migration ever reads that key, the round-2 leak returns for purged ids. Two lines in
  `_purge_projects` would close it.
- `:8010` reports `summary.model.exists=true` while S2 does not render model status;
  cosmetic and expected from the demo data root.
- `GET /behavior/review?limit=abc` still answers 422 although the contract says `limit` is
  clamped; unchanged, the panel cannot send it.
- If the owner wants the pre-table guard at all, do it once for reset/save **and** the purge;
  today a hand-dropped table costs a 500 per call but never a half-deleted project.
- Round-2 note stands: `_write_calibration` rolls the caller's session back on its retry;
  safe today because the calibrate path holds nothing else.

## Tree-SHA256

```
sha256:3c0145891c620466c306650c9c8bee9e0ce94e5ca68287c7b5ad389d2fed866a
```

Recomputed with `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs
--exclude docs/behavior-v2-plan.md` before the audit and again after the probes; both runs
print the same value and it equals the orchestrator's, so nothing moved during the round.
