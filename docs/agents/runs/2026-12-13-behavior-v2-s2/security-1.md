# Security audit — S2 (rules v2, calibration v2, review mode)

- **Run:** `2026-12-13-behavior-v2-s2`, round 1
- **Mode:** diff (`d96ea7a` → working tree, untracked files included)
- **Verdict:** `FAIL` — one P1 in the diff (calibration cannot be stored on the documented
  Team Edition backends) and one P2 (the two new GETs have no cross-project authorization
  test). No P0. The security posture of the new endpoints is otherwise correct: RBAC row,
  project access, 401/403/404 all verified.

## Mode
diff — 16 modified + 7 new files. Server surface: `routers/behavior.py` (2 new GETs, 2
changed payloads), `services/behavior_service.py` (calibration v2, summary, review),
`services/behavior_rules.py` (new), `services/pipeline_service.py` (source vocabulary),
`services/route_permissions.py` (2 rows), `config.py` (grids). UI surface:
`js/features/behavior-panel.js`, `js/features/behavior-review.js`, `js/main.js`,
`index.html`, `i18n.js`, `style.css`.

## Threat model (derived from `SECURITY.md` + `AGENTS.md` §2, not invented)

**In scope, exercised here:** authentication/session/CSRF on the new routes; RBAC bypass
(the two new permission rows); IDOR across projects on the new GETs; stored XSS in the
review payload (`filename`, `human`, `predicted`, `reason` are user- or rule-controlled);
secret/data leakage through logs and API responses; fail-closed security (an unlisted
`/api/` path or a weakened guard is a defect); offline assets.

**In scope, not applicable to this diff:** SSRF (no outbound request added — no
`requests`/`httpx`/`urlopen` in the new server code); path traversal / zip-slip / zip-bomb
(no archive or user path added; the only `os.path.exists` uses an integer project id);
API v2 data leakage (no `routers/api_v2.py` change); secret leakage through exports and
backups (no export/backup change).

**Out of scope (accepted decisions, not re-opened):** the in-memory rate limiter
(ADR-0008) — the DoS findings below are about unbounded per-request work, not about a
missing limiter; `/api/docs`; anything needing a compromised host or administrator rights.

**Reliability lens:** unbounded work, blocking calls in the request path, partial writes,
races, error paths, resource growth.

## Findings

```
P1 (pre-existing, NOT introduced by this diff — owner triage, must not block the S2 commit)
app.py:2954 — cross-project read on GET /api/projects/{id}/validate
Exploit: team mode, annotator "ann" with no access to project 1 → GET /api/projects/1/validate → 200 {"unannotated":[{"id":1,"filename":"secret_project_p1.jpg"}], ...}
Impact: any authenticated user with annotation.write reads filenames of any project (the handler has no check_project_access and no get_current_user; only the RBAC table gates it)
Evidence: in-process team-mode probe (AUTH_MODE=team, DB_PATH in %TEMP%) → /validate 200 with the foreign project's filename, while /behavior/review, /behavior_agreement and /stats answer 403 for the same session
Fix: add check_project_access(db, project_id, user) to validate_project, same as the S2 GETs
```

```
P1 — services/behavior_service.py:771 — the v2 calibration JSON cannot fit Setting.value VARCHAR(255)
Exploit: POST /api/projects/{id}/behavior/calibrate on a Team Edition instance (DB_ENGINE=postgres or mysql) for any project whose calibration improves → set_setting stores a 632+ character JSON into a varchar(255) column
Impact: on PostgreSQL the commit raises StringDataRightTruncation → HTTP 500 after the full cross-validation, nothing saved, so calibration can never persist on the documented Team Edition; on MySQL non-strict the value is truncated, _read_calibration sees broken JSON, and GET /thresholds keeps answering source="default" although the panel was told saved=true
Evidence: `settings` DDL from the shipped models is `value VARCHAR(255) NOT NULL` (models.py:95, no widening migration in app.py::_MIGRATIONS or _POST_CREATE_MIGRATIONS); capturing set_setting in an in-process run gave saved=True, n_pairs=10 and a payload of 634 characters (632 with the two-class metrics of that run, larger with five classes); storing that payload's first 255 characters and re-reading gives _read_calibration→None, source="default", lie_hoof=0.35 instead of the saved 0.45
Fix: do not put the payload in a 255-char column — add a TEXT column or a dedicated behavior_calibrations table in an additive migration, or widen the column with the owner's approval; pin the round-trip with a test
```

```
P2 — tests/test_behavior_review.py:297 — the two new GETs have no cross-project authorization test
Exploit: not exploitable today; the finding is that a regression removing check_project_access from routers/behavior.py:125/140 would ship green
Impact: a project-wide leak of filenames and human behaviour labels would have no failing test; the only thing pinning the new surface is an RBAC-table assertion
Evidence: `behavior` does not occur in tests/test_idor.py; the new test file asserts only match_permission("GET", …) == "annotation.write" (lines 297-304), and TestAccessControl in tests/test_behavior_api.py covers predict_behavior only; the behaviour itself is correct — team-mode probe: no session → 401 on review/summary/thresholds, annotator without access → 403, after a UserProjectAccess grant → 200 and 403 again for the other project
Fix: add the plan's test_review_limit_and_permission as a team-mode test (401 without a session, 403 without project access, 200 with it) for both new paths
```

No stored XSS found: both new modules render every server value with `textContent` (or
`setAttribute` for the row `aria-label`), and `grep innerHTML|insertAdjacentHTML|outerHTML`
over `js/features/behavior-panel.js` and `js/features/behavior-review.js` returns nothing.
`human`/`per_class` keys come from the database and are printed as text, never parsed.

## Reliability findings

```
P2 — services/behavior_service.py:507 (called from 819/859/893) — the whole project is re-measured on every GET
Exploit: GET /api/projects/{id}/behavior/review (any annotation.write user, repeated); limit=100 clamps the page, not the work — total/disagreements must count the whole set
Impact: cost grows linearly with the labelled annotations and keypoints and is held in memory as one list of Measurements; GET /thresholds was an O(1) settings read before this diff and is now O(N) whenever a calibration exists (the staleness check), so opening the settings panel on a large project pays the scan twice
Evidence: in-process measurement on a synthetic project (sqlite, 5 keypoints per annotation): 500 labels → review 0.053 s, summary 0.089 s; 2,500 → 0.236/0.257 s; 10,500 → 1.417/1.161 s; GET /thresholds with a calibration at 10,500 labels → 1.18 s and 1.26 s on two consecutive calls. The seeded :8010 project (24 labels) answers in 23-59 ms.
Fix: cache the measured set per (project, label fingerprint) with the same 60 s TTL as _THRESHOLDS_CACHE, and compute the counters that do not need a pose (labeled/manual/without_source/per_class) as SQL aggregates
```

```
P2 — services/behavior_service.py:649/608 (called from routers/behavior.py:93) — the calibration fit runs synchronously in the request with no ceiling
Exploit: POST /api/projects/{id}/behavior/calibrate repeatedly; an annotator holds model.inference, and a refused calibration writes nothing so retrying is free
Impact: 2 passes × 30-60 grid values × 5 folds × N rule evaluations of CPU per call, no timeout and no cancellation; 40 concurrent calls exhaust uvicorn's default threadpool, so the single-process app stops answering everyone, not just the caller — this is AGENTS.md §6 ("no blocking model inference in the request path")
Evidence: measured 16.58 s on the 10,500-label project (saved=false, n_pairs=10500); extrapolates linearly (~2.7 min at 100k labels); run.py calls uvicorn.run without workers/limit_concurrency
Fix: move the fit to the existing job/thread infrastructure and return a job id, or bound it with a deterministic per-class subsample so the handler has a fixed cost
```

```
P3 — services/settings_service.py:12 (called from services/behavior_service.py:771) — suspicion: two concurrent calibrations can both INSERT the same key
Exploit: not reproduced. set_setting SELECTs then INSERTs; Setting.key is the primary key, so two requests that both see no row race and the loser gets IntegrityError
Impact: one spurious 500; no duplicate rows (the primary key protects the table)
Evidence: read only — models.py:94 (`key` primary key), no upsert and no IntegrityError handling in set_setting
Fix: if it shows up, use merge()/an upsert or catch IntegrityError and retry once
```

## Checklist I actually exercised

| Area (`SECURITY.md`) | Method | Result |
|---|---|---|
| Auth/session on the new GETs | team-mode TestClient, no cookie → review/summary/thresholds | 401 on all three |
| RBAC row for the new GETs | `match_permission` + code read of `_READ_ANNOTATION_WRITE` | `annotation.write`, fail-closed table untouched elsewhere |
| IDOR across projects | team-mode: annotator without access → 403; `UserProjectAccess` grant → 200; other project → 403 | correct |
| CSRF | no new POST/PUT/DELETE; the changed POST keeps the middleware and the same right (`model.inference`) | no change |
| Stored XSS | `innerHTML`/`insertAdjacentHTML`/`outerHTML` grep over the two new modules; read of every write to the DOM | none; `textContent`/`setAttribute` only |
| Data leakage in responses | read of all four response builders | only project-scoped labels, filenames, thresholds, metrics |
| Secret leakage in logs | read of the new `log.info`/`log.warning` calls | project id + metric numbers only |
| SSRF / path traversal / archives | grep for `requests`/`urlopen`/`httpx`/`socket`/`open(`/`subprocess` in the new server code | none added; existing `open()` calls use an integer-derived classifier path |
| Fail-closed routes | `git diff` of `services/route_permissions.py` | two additive rows, nothing removed |
| Golden contracts (§2) | `git diff --stat`; `services/behavior_geometry.py`, `app.py`, `schemas.py`, `models.py`, `requirements*` | unchanged |

Live checks on `:8010` (GET only — no POST was issued): `/api/version` 200;
`/api/projects/1/behavior/summary` 200 with the brief's numbers; `/thresholds` 200;
`/review?limit=5&only_disagreements=false` 200, `total=24`, `disagreements=5`, five rows,
each `reason` carrying the measured number and the threshold; `limit=abc` 422 (not 500),
`limit=-5` and `limit=100000` 200 clamped; project 999999 → 404; project 2 (no labels) →
empty summary.

## Checks I ran

- `git status --short`, `git diff d96ea7a` (server and UI halves) → enumerated the 23 paths
  above; no file outside `## Ownership` changed (`git diff --stat` has no `app.py`,
  `schemas.py`, `models.py`, `routers/images.py`, `services/behavior_geometry.py`,
  `js/components/**`, `requirements*`).
- `py -3.13 -m pytest -q tests/test_idor.py tests/test_route_permissions_16.py
  tests/test_behavior_review.py tests/test_behavior_rules.py
  tests/test_behavior_rules_project31.py tests/test_behavior_calibration.py
  tests/test_behavior_source.py tests/test_behavior_api.py` → **81 passed in 12.43 s**.
- `py -3.13 -m pytest -q tests/test_permissions.py tests/test_behavior.py
  tests/test_behavior_bbox.py tests/test_keypoint_canonical.py tests/test_ui_rules.py` →
  **57 passed in 11.33 s**. No test was deleted or skipped in the diff (the renamed
  `TestDrink` cases keep their meaning and two cases were added).
- Team-mode probes via `fastapi.testclient` with a throwaway sqlite `DB_PATH` under
  `%TEMP%` (setup admin, create annotator, two projects, assign/unassign) → the 401/403/200
  matrix above.
- In-process cost measurements on synthetic sqlite projects (500 / 2,500 / 10,500 labelled
  annotations with 5 keypoints each) → the numbers quoted in the reliability findings.
- Payload-size measurement by wrapping `services.settings_service.set_setting` in the same
  process → 634-char calibration JSON, `saved=True`; `sqlite3` read of the `settings` DDL →
  `value VARCHAR(255) NOT NULL`.
- `pip-audit -r requirements.txt` → **not installed** (`pip-audit` is not on PATH and
  `py -3.13 -m pip_audit` reports "No module named pip_audit"). Dependencies are unchanged
  by this diff.
- `semgrep --config=auto …` → **not installed** ("not recognized as an internal or external
  command"). Not installed, not run.
- `python scripts/check_ui_rules.py`, `check_i18n.py`, `check_agent_roster.py` → not run
  here; they are the code auditor's gate, not a security check.

## Not verified

- **PostgreSQL / MySQL behaviour could not be executed** (no server configured in this
  environment). The P1 storage finding rests on the declared column type
  (`VARCHAR(255)`), the measured payload size, and the documented semantics of both
  backends; the truncation consequence was reproduced on sqlite by writing a 255-char
  prefix. A Team Edition instance is the only way to see the commit fail.
- The two blocking/DoS findings were measured in-process, not against `:8010` at scale:
  `:8010` only holds the 24-label fixture, and seeding a large project there would have
  changed the instance the visual auditor uses.
- No browser run: the UI-side checks (XSS and keyboard behaviour) are from source reading;
  stored XSS was checked structurally, not by injecting a payload into `filename`.
- `POST /api/projects/1/behavior/calibrate` was **not** sent to `:8010` (it would write a
  settings row on an instance I do not own); the calibration path was exercised in-process
  only.
- The concurrent-calibration race (P3) was not reproduced.

## Notes for the owner

- `openImage` is wired as `selectImage(imageId, { skipDirtyCheck: true })` (js/main.js:8913),
  so a click on a review row while the canvas has unsaved edits discards them without the
  silent auto-save that `selectImage` performs by default. The shipped stats/validate modals
  do the same (js/main.js:5278, 5378), so this is a new entry point to an existing pattern.
- The new GETs do not apply `effective_image_filter`, so an annotator with project access
  sees filenames and labels of images assigned to others. `/stats` and `/validate` also
  skip it, so this is not a new boundary — but it is the place to decide the rule.
- `GET /behavior/review?limit=abc` answers 422, while the contract says `limit` is clamped
  and never 4xx; only a non-integer is rejected. Cosmetic, but the panel can never send it.
- The review payload carries `filename` and `behavior` for the whole project to
  `annotation.write`; that matches the shipped read models, not a widening.
