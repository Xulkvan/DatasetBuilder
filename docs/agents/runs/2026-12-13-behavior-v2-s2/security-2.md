# Security audit — S2 round 2 (storage move + `/validate` access check)

- **Run:** `2026-12-13-behavior-v2-s2`, round 2
- **Mode:** diff (`d96ea7a` → working tree)
- **Tree hashed:** `sha256:5a4142649f6cd2fb0a200d024e4f78a81563518eceec1d49b1f15f2f28537938`
  (recomputed at the start and after this report: matches the orchestrator's value)
- **Verdict:** `FAIL` — both owner-approved scope additions are genuinely closed and
  reproduced as closed, but the new project-scoped store has no lifecycle hook: a hard
  project delete leaves the calibration row behind and the next project that reuses the
  id inherits it (one new `P1`, reproduced end-to-end). No `P0`. The `/validate` IDOR
  from round 1 is closed.

## Mode

diff — the round-2 surface is small and I audited it as such: `models.py` (+14, the
`behavior_calibrations` table), `app.py` (+11, one access check), `services/behavior_service.py`
(calibration read/write/reset moved to the table, refusal reports the stored set),
`tests/test_idor.py` (+89/-0), `tests/test_behavior_calibration.py` (new round-trip and
reset tests), plus the UI-only fix touches (`js/features/behavior-review.js` empty state,
`js/features/behavior-panel.js`, `index.html`, `style.css`, `i18n.js`, `docs/design/DESIGN.md`).
Round 1 read the rest of the diff in full; I re-read the changed parts in context
(router → service → model → delete path) rather than trusting `fix-1.md`.

## Threat model delta

The repository threat model (`SECURITY.md`) is unchanged. This round it was exercised on
two new surfaces:

- **a new project-scoped datastore** (`behavior_calibrations`): read/delete isolation,
  project lifecycle, fail-closed behaviour on a broken or missing row, orphan state on
  project deletion and id reuse;
- **a re-gated pre-existing read** (`GET /projects/{id}/validate`): authentication,
  project access, and the shipped caller.

In scope and re-run: authentication/401 on the new GETs, RBAC rows, IDOR across projects,
CSRF on the changed POST/DELETE, stored XSS in the review payload, data/secret leakage in
responses and logs, fail-closed paths. Still not applicable to this diff: SSRF (no
outbound call added — the added lines contain no `requests`/`httpx`/`urlopen`/`socket`),
path traversal/zip (no archive or user path added; `open()` in the diff is absent), API v2
(`routers/api_v2.py` not touched), exports/backups (not touched). Out of scope and not
re-opened: the in-memory rate limiter (ADR-0008), `/api/docs`, host/admin compromise.

## Verdict

`FAIL`.

- Owner scope item 1 (calibration storage) is **closed as a storage defect**: the payload
  no longer touches `settings`, the row is project-scoped on read and delete, a broken
  payload falls back to the defaults, reset removes the row and the three legacy keys.
  It introduced **one new lifecycle gap** that is a real cross-project leak: the row
  survives `_purge_projects` and SQLite gives its `project_id` to the next project.
- Owner scope item 2 (`/validate` access check) is **closed**: my round-1 exploit no longer
  works; 401/403/200/404 all verified, the team-mode test exists and passes, and the
  shipped caller is unaffected.

One `P1` is open, so the verdict is not `PASS`. It is a two-line fix in shipped code
(`services/project_service.py`) plus a cache invalidation.

## Scope covered

| Area | Method | Result |
|---|---|---|
| Storage: payload not in `settings` | `grep set_setting\|get_setting` in `services/behavior_service.py`; `git diff` of `models.py`; `Setting.value` read | no writer left; `Setting` occurs only in the reset DELETE; `value = Column(String(255))` unchanged |
| Storage: project-scoped read/delete | read of `_read_calibration`/`_get_thresholds_cached`/`reset_behavior_calibration`; two-project probe; team-mode cross-project DELETE | calibration of A never reaches B (`A calibrated/1.44`, `B default/1.0`); ann with access to P1 only: `DELETE /projects/2/behavior/calibrate` → 403, both rows intact; `DELETE /projects/1/...` → 200, P1 row gone, P2 row kept |
| Storage: malformed/oversized/missing payload fails closed | six payload shapes written straight into the row, read back through `GET /thresholds`; table dropped from the schema | broken JSON, empty, `version:1`, `thresholds:[…]` → `source="default"`; non-numeric/unknown keys → per-key fallback to the default (`lie_hoof` 9.0 applied only because 9.0 is numeric; `head_down:"abc"` → 1.0); missing table → 200 `default`, session not poisoned, `/api/projects` still 200 |
| Storage: reset | probe: v2 row + 3 legacy keys → `DELETE /calibrate` → row 0, keys 0, `source` back to `default` in the same request | correct |
| Storage: orphan on project delete | `git diff`/`grep` for `behavior_calibrations`; read of `_purge_projects`, `permanent_delete_project`, `cleanup_expired_trash`; end-to-end probe through the HTTP endpoints | **fails**: row survives, id reused, new project inherits thresholds + metrics (finding 1) |
| `/validate`: reproduce the round-1 exploit | in-process `fastapi.testclient`, `AUTH_MODE=team`, throwaway sqlite `DB_PATH` in `%TEMP%` | no session → 401; annotator without access → 403 (`?deep=true` too); after `UserProjectAccess` grant → 200; other project → 403; 999999 → 404; manager → 200/200; the round-1 200-with-foreign-filename response no longer exists for ann |
| `/validate`: shipped callers | read of `js/main.js:5290-5304` (`api()` with the session cookie, project list is already access-filtered); `pytest tests/test_validator_extensions.py` | unaffected; local mode still 200 |
| RBAC rows | `git diff` of `services/route_permissions.py` | two additive rows (`summary`, `review` → `annotation.write`), nothing removed |
| 401/403/404 on the new GETs | team-mode probe + `pytest tests/test_idor.py` | 401/403/403-on-other-project/200-after-grant; 404 for a missing project |
| CSRF on the changed POST/DELETE | TestClient without `X-Requested-With` | `POST /behavior/calibrate` 403 "CSRF check failed", `DELETE /behavior/calibrate` 403 — unchanged middleware |
| Stored XSS in the review payload | `grep innerHTML\|insertAdjacentHTML\|outerHTML\|document.write\|eval(` over `js/features/behavior-review.js` and `behavior-panel.js`; read of every DOM write | no HTML sink; `filename`/`human`/`predicted`/`reason` go through `textContent` / `setAttribute` |
| Data leakage in responses | read of `behavior_review`, `behavior_summary`, `get_behavior_thresholds`, `calibrate` | project-scoped filenames/labels/metrics only; no path, no secret, no cross-project field |
| Secret leakage in logs | read of every added `log.*`; observed the running probe output | project id + cv/baseline F1 + sample count only; the unreadable-payload warning names the project, not the payload |
| SSRF / traversal / archives | `git diff` added lines scanned for `requests|httpx|urlopen|socket|subprocess|os.system|shutil|zipfile|tarfile|open(` | none added; `_clf_path` still joins an integer |
| Fail-closed | `route_permissions` diff, `_global_auth_middleware`, missing-project behaviour | unchanged / correctly closed |
| Golden contracts (`AGENTS.md` §2) | `git diff --stat`; `models.py`, `app.py`, `services/settings_service.py` | no ALTER, no new dependency (`git diff -- requirements*` empty), `Setting.value` untouched, additive table only |

## Findings

### Closure table — round-1 findings

| Round-1 id | Severity | Status | Evidence |
|---|---|---|---|
| `P1` — `GET /api/projects/{id}/validate` IDOR (`app.py:2954`) | P1 | **closed** | `app.py:2955-2965` adds `user: dict = Depends(get_current_user)` and `check_project_access(db, project_id, user)`. Probe: ann without access `→ 403 {"key":"error.forbidden"}`, no session `→ 401`, after grant `→ 200` with only that project's frames, other project `→ 403`, missing project `→ 404`. `tests/test_idor.py:73-102` pins it and passes. |
| `P1` — v2 calibration JSON cannot fit `Setting.value varchar(255)` (`services/behavior_service.py:771`) | P1 | **closed** | New `BehaviorCalibration` (`models.py:97-109`, `payload` TEXT); `_read_calibration` reads it, `_write_calibration` upserts it, `reset_behavior_calibration` deletes it. Probe: 637-char payload round-trips; `settings` has 0 rows for `behavior_calibration_*`; `grep set_setting` in the service → none; `tests/test_behavior_calibration.py:211-247` and `:409-450` pin the round-trip and the reset. |
| `P2` — the two new GETs had no cross-project authorization test | P2 | **closed** | `tests/test_idor.py:104-140` parametrises `/behavior/summary` and `/behavior/review` over 401/403/200/403; `pytest tests/test_idor.py` → passed. |

Round-1 deferrals re-checked, none worsened: O(N) re-measure, synchronous fit and the
concurrent-calibration race are listed under **Reliability findings** with fresh numbers.

### New finding

```
P1 — models.py:107 + services/project_service.py:15 — the calibration row is not deleted when a project is hard-deleted, and the next project that reuses the id inherits it
Exploit: create project 1, let a calibration save, `DELETE /api/projects/1/permanent`, create a project (SQLite hands it id 1), then `GET /api/projects/1/behavior/thresholds` → 200 `source="calibrated"` with the deleted project's thresholds and metrics
Impact: cross-project exposure of the deleted project's calibration payload (`per_class` support counts, CV metrics, `manual_only`) to whoever can read the new project, and the dead project's thresholds silently drive the new project's rules; SQLite is the desktop default and reuses the id, `services/trash_service.py:150` purges expired projects with no actor, and `_THRESHOLDS_CACHE` can keep serving the old set for up to 60 s more; `stale=true` is the only visible hint
Evidence: in-process TestClient, throwaway sqlite DB: victim id 1 `source=calibrated`; permanent delete 200; new project id 1 (`id reused: True`); `{"effective":{"head_down":1.55,...},"source":"calibrated","metrics":{"cv_macro_f1":0.99,"n_samples":4242,"per_class":{"victim_only_class":{"support":4242,"f1":0.99}}},"stale":true}`; `summary.calibration = {"source":"calibrated","stale":true}`; `BehaviorCalibration` rows left = 1
Fix: in `_purge_projects` delete `BehaviorCalibration` rows for the purged ids next to `ProjectKeypointSchema` and call `invalidate_thresholds_cache(pid)` for each; do not add a bare FK (the purge would then fail or need a cascade on an existing table)
```

Verified non-findings on the same surface, so they are not re-reported: read/delete are
project-scoped; a malformed row fails closed to the defaults per key; the reset clears row
and legacy keys; CSRF and RBAC are unchanged; the review UI has no HTML sink.

## Reliability findings

```
P2 — services/behavior_service.py:545 (called from :918/:959) — summary/review still re-measure the whole project on every GET (round-1 P2, deferred, unchanged)
Exploit: GET /api/projects/{id}/behavior/review repeated; `limit` clamps the page, not the work, because `total`/`disagreements` count every label
Impact: cost grows linearly with labels and keypoints, no ceiling and no cache; with a stored calibration `GET /thresholds` also pays the scan for `stale`
Evidence: in-process sqlite, 5 keypoints per label: 500 labels → review 0.052 s, summary 0.089 s; 2 000 → 0.182 s / 0.224 s; `thresholds` 0.001 s without a calibration, 0.167 s with one at 2 000 labels (round 1: 1.18 s at 10 500). Same curve as round 1 — not worse
Fix: unchanged from round 1 — cache the measured set per (project, label fingerprint) with the 60 s TTL, and compute the pose-free counters as SQL aggregates
```

```
P2 — services/behavior_service.py:734/777 — the calibration fit still runs synchronously inside the request with no ceiling (round-1 P2, deferred, unchanged)
Exploit: POST /api/projects/{id}/behavior/calibrate repeatedly; a refused calibration writes nothing, so retrying is free
Impact: 2 passes × up to 6 grids × 5 folds × N rule evaluations of CPU, no timeout, no cancellation; `run.py` still starts uvicorn without `workers`/`limit_concurrency`, so enough concurrent calls exhaust the threadpool for every user
Evidence: code read only (the router calls the service inline, `routers/behavior.py:93-97`); round-1 measurement 16.58 s at 10 500 labels; the four-thread probe below shows four fits running in four request threads
Fix: unchanged — move the fit to the job infrastructure or bound it with a deterministic per-class subsample
```

```
P3 — services/behavior_service.py:852 — the reset (and the save) path has no savepoint guard, unlike the read path: a database that has not created the table yet answers 500
Exploit: not attacker-controlled. On a process started before the new table exists (the state `fix-1.md` itself flags), `DELETE /api/projects/{id}/behavior/calibrate` raises `OperationalError: no such table: behavior_calibrations` → 500 with a full traceback and the SQL fragment in the log; `POST …/calibrate` fails the same way on `merge`
Impact: one 500 per call until the process restarts (which runs `Base.metadata.create_all`); no data loss and no privilege change; the SQL fragment in the log carries only the project id
Evidence: in-process probe, `DROP TABLE behavior_calibrations` then `DELETE …/calibrate` → `sqlalchemy.exc.OperationalError … no such table: behavior_calibrations [SQL: DELETE FROM behavior_calibrations …  [parameters: (1,)]`; the GETs stayed 200 and `/api/projects` stayed 200
Fix: wrap the delete/merge in the same `begin_nested()` guard `_read_calibration` uses, or catch `OperationalError` and answer `{"status":"reset"}` after clearing the legacy keys
```

Concurrent-calibration race (round-1 `P3`): **no longer a finding**. Four threads on four
sessions calibrated the same project at the same time → four "saved" results, exactly one
`behavior_calibrations` row, payload 637 chars, no `IntegrityError` and no 500
(`merge` + one retry). Worth keeping the note that `_write_calibration` calls
`db.rollback()` on that retry, which would discard unrelated pending work in the caller's
session — safe today because the calibrate path has nothing else pending.

## Checks I ran

- `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
  → `sha256:5a4142649f6cd2fb0a200d024e4f78a81563518eceec1d49b1f15f2f28537938`
  (identical at the start and at the end of this round; matches the orchestrator).
- `git status --short`, `git diff --stat d96ea7a` → 19 modified + 7 new files; the only
  server files outside the initial ownership list are the owner-approved `models.py` and
  `app.py`.
- `git diff d96ea7a -- requirements.txt requirements.lock` → empty (no dependency).
- `py -3.13 -m pytest -q tests/test_idor.py tests/test_validator_extensions.py` → **13 passed**
  in 10.74 s.
- `py -3.13 -m pytest -q tests/test_behavior_calibration.py tests/test_behavior_review.py
  tests/test_behavior_api.py tests/test_behavior_source.py tests/test_route_permissions_16.py`
  → **57 passed** in 7.87 s.
- `py -3.13 -m pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py tests/test_csp.py
  tests/test_csrf.py tests/test_rbac_complete.py tests/test_rbac_bulk_rename.py
  tests/test_path_traversal.py tests/test_zip_bomb.py tests/test_permissions.py
  tests/test_download_limit.py tests/test_login_xff.py tests/test_safe_http_client.py
  tests/test_route_permissions_16.py` → **105 passed** in 28.07 s. (`tests/test_rbac_permissions.py`
  does not exist; the repo has `test_rbac_complete.py` and `test_rbac_bulk_rename.py`.)
- Team-mode probe via `fastapi.testclient`, `AUTH_MODE=team`, throwaway sqlite `DB_PATH` +
  `DATA_ROOT` under `%TEMP%` → the 401/403/200/404 matrix in the scope table.
- Storage probes (in-process, throwaway sqlite): six malformed payloads → `source=default`
  / per-key default; reset → row 0, legacy keys 0; cross-project read/delete isolation;
  dropped table → GETs 200 `default`, DELETE → `OperationalError`; four concurrent
  calibrations → 1 row, no exception.
- Orphan probe through the real endpoints: create → calibrate row → `DELETE /permanent` →
  create → `GET /thresholds` on the reused id → `calibrated`, `head_down 1.55`,
  `metrics.n_samples 4242`, `stale=true`; 1 orphan row.
- `GET` only against `:8010`: `/api/version` 200 `V16.1.0`; `summary` 200 `labeled 24 /
  manual 0 / without_source 24 / per_class {eat 10, stand 13, walk 1} / anchors_ok 23`;
  `thresholds` 200 `source:"default"`; `review?limit=5` 200; `limit=-5` and `limit=100000`
  200 (clamped); `limit=abc` → 422; project 999999 → 404 on all three new GETs.
- `py -3.13 -m pip_audit -r requirements.txt` → **not installed** ("No module named pip_audit").
- `semgrep --version` → **not installed** ("not recognized as an internal or external command").
  Not installed, not run; dependencies are unchanged by this diff anyway.

## Not verified

- PostgreSQL/MySQL: no server in this environment. The storage fix removes the
  `varchar(255)` problem on paper (TEXT column) and the read path is savepoint-guarded, but
  the actual DDL on those backends was not executed. On both, ids are not reused, so the
  `P1` above degrades to an accumulating orphan row there.
- The orphan reproduction ran on sqlite (the desktop default and the `:8010` backend), not
  on a Team Edition instance.
- Stored XSS in the review list was checked structurally (no HTML sink, `textContent`
  everywhere) and not by injecting a hostile `filename` into a live instance: writing to
  the demo database of `:8010` is outside my remit and there is no jsdom in this
  environment.
- The O(N) and concurrency numbers are in-process on synthetic sqlite projects, not on
  `:8010` at scale (the demo holds 24 labels; seeding a large project there would change
  the instance the visual auditor uses).
- No `POST`/`DELETE` was sent to `:8010`; every write probe ran in-process against
  throwaway databases.
- `:8000` was never contacted; `:8010` was never started, restarted or stopped.

## Notes for the owner

- `GET /behavior/review?limit=abc` still answers 422 while the contract says `limit` is
  clamped and never 4xx; the panel cannot send it, so it is cosmetic.
- The new GETs still skip `effective_image_filter` (an annotator with project access sees
  the labels/filenames of images assigned to others). `/stats` and `/validate` behave the
  same, so this is a product decision, not a regression.
- Calibration lives only in the database, not in project backup/restore (the backup is
  field-level), so restoring a project returns to default thresholds. If that matters it
  belongs to S3, not here.
- `_write_calibration` (`services/behavior_service.py:148`) rolls the caller's session back
  on its retry; safe today because the calibrate path holds nothing else, but a future
  caller with pending writes would lose them silently.
- `stale: true` is the only signal that a calibration was inherited; surfacing it in the
  panel would make the finding above visible instead of silent even before the fix lands.

## Tree-SHA256

```
sha256:5a4142649f6cd2fb0a200d024e4f78a81563518eceec1d49b1f15f2f28537938
```

Recomputed with `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs
--exclude docs/behavior-v2-plan.md` before the audit and again after this report was
written; both runs print the same value, so nothing moved during the round and this report
is the only new file in the evidence folder.
