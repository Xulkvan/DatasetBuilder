# Security audit — import-pose-datasets (mode: diff)

- Run: `2026-12-01-import-pose-datasets` / round 1
- Diff: `23fb1e5` → working tree (`feat/import-pose-datasets`)
- Auditor scope: attackability and failure under load / partial state. Rule compliance
  and style stay with `code-auditor`.
- Environment: repository interpreter `…\.venv\Scripts\python.exe`, in-process
  `fastapi.testclient` with a throw-away `DATA_ROOT`. No server was started; `:8000`
  and `:8010` were not touched.

## Mode
diff

## Verdict
`FAIL`

## Scope covered

Threat model derived from `SECURITY.md` and the diff, not invented:

- **Untrusted input:** everything inside the uploaded archive — file names, COCO
  JSON (`images[]`, `categories[].keypoints/skeleton`, `annotations[].keypoints`),
  YOLO `data.yaml` / `keypoint_schema.json`, label lines. The extractor
  (`_safe_extract_zip`) is trusted and unchanged; the temp dir after extraction is
  the trust boundary.
- **Assets:** the project keypoint schema (project-wide configuration that drives
  training `kpt_shape`/`flip_idx`, export `kpt_names`/`skeleton`, the behavior
  heuristics and the on-image skeleton overlay), annotation/keypoint rows of a
  project, server memory and worker time, and the RBAC boundary between
  `annotation.write` and `project.manage`.
- **Attacker:** an authenticated team-mode user with `annotation.write` on the
  project (annotator), i.e. the lowest role that may call
  `POST /api/projects/{id}/import`.

| Area (in-scope list) | Method | Result |
|---|---|---|
| RBAC bypass / privilege escalation | read `services/route_permissions.py` + `config.ROLE_PERMISSIONS`; live team-mode `TestClient`: annotator `PUT keypoint_schema` vs `POST import` | **finding S-1** |
| zip-slip / path traversal on the new readers (`_find_coco_files`, `_find_pose_yaml`, `_find_keypoint_schema_json`, `_rel`, `backup_schema`) | read the diff; every path is joined under `tmp_dir` or `BACKUP_DIR` with an int project id; `_safe_extract_zip` unchanged; `pytest tests/test_path_traversal.py` | no traversal path found |
| zip-bomb / unbounded work on import | measure `readlines()`, `json.load` and parse costs on synthetic archives; compare against `MAX_*` limits and the extraction ratio guard | **finding S-2**, R-1, R-2 |
| stored XSS via imported keypoint names / schema labels | traced every sink that renders a schema name: `js/main.js:5621` (`textContent`), `js/main.js:5673` (`escapeHtml`), `js/ui.js:289` (`textContent`), schema editor `input.value`; names are capped at 32 chars by `normalize_names` | not exploitable |
| SSRF | diff contains no new outbound call (no `requests`, no URL fetch); `import_url` path untouched | not applicable |
| IDOR / cross-project reach | `ensure_project_schema`, `project_has_keypoints`, `keypoint_counts_by_name`, `backup_schema` all keyed by the route's `project_id`; `by_stem` is built from `ImageModel.project_id == project_id` only | no cross-project read/write |
| data leakage via API v2 / logs / backups | new response fields are counts plus zip-relative file names; `log_status` line carries counts and a backup *basename*; `backup_schema` payload is schema names + timestamp | no secret leak |
| injection into export artefacts (`data.yaml`, COCO `keypoints`) | `pose_yaml_extras` / `prepare_training_dataset_pose` write names through `json.dumps`; `skeleton`/`flip_idx` are ints; whitespace (incl. newlines) stripped by `normalize_names` | no injection |
| CSRF / session | no route or method change; `pytest tests/test_csrf.py` | unchanged |
| error paths on hostile input | crafted numeric fields through the HTTP endpoint | **finding S-3** |
| races / partial writes | two sessions interleaved on a keypoint-free project | **R-3** |
| unbounded algorithm | timing sweep on `normalize_names`, `_select_coco_files`, `parse_coco_detailed` | **R-1**, R-2 |

## Findings

```
P1 — services/zip_import_service.py:1055 — an annotator changes the project keypoint schema through import (RBAC bypass)
Exploit: log in as role=annotator with access to project 1, `PUT /api/projects/1/keypoint_schema` → 403; then `POST /api/projects/1/import` with a zip containing `ann/poses.json` (COCO, category `pig`, keypoints `["Snout","Neck","Left shoulder"]`) → 200, `schema_created=true`, `schema_points=3`; `GET /api/projects/1/keypoint_schema` → `source="custom"`, names `["Snout","Neck","Left shoulder"]`. Variant: after an admin `PUT` of a 6-point schema, the same annotator import returns `schema_replaced=true` and the six points are gone from the project.
Impact: `annotation.write` performs a `project.manage` operation (`route_permissions.py:301` vs `:150`). The schema decides training `kpt_shape`/`flip_idx`, export `kpt_names`/`skeleton`, the behavior aliases and the on-image skeleton, for every user of the project; a manager-authored schema is overwritten by dataset content with no consent step (Phase 1 has no `schema_policy`), leaving only a server-side backup file nothing in the UI can read.
Evidence: in-process `TestClient`, `AUTH_MODE=team`, project + `UserProjectAccess` for the annotator: `PUT keypoint_schema -> 403 {"detail":{"key":"error.forbidden",…}}`; `POST import -> 200 {"schema_created": true, "schema_points": 3, …}`; second scenario `{"schema_replaced": true, "schema_backup": "keypoint_schema_project_1_20261201T031609Z.json"}` and `GET keypoint_schema` = `["Snout","Neck","Base tail"]`.
Fix: gate schema mutation on `project.manage` inside `_process_dataset_zip` (or a dedicated `project.schema` permission): when the caller lacks it, pass `policy="keep"` (compute the diff for the response, write nothing), and keep `auto` for managers.
```

```
P1 — services/zip_import_service.py:511 — `data.yaml` inside the zip is read with `readlines()` and no size cap (in-memory zip bomb)
Exploit: upload a zip with `labels/frame1.txt`, `frame1.jpg` and a `data.yaml` of 2-byte lines (`a\n` repeated, one varied line per 64 to stay under the extraction ratio guard); 6.3 MB of yaml in a 30 KB zip → HTTP 200 with a peak of 167 MB of Python memory in that request (4.9 s CPU). Isolated `_read_pose_yaml` on 25.2 MB (zip ratio 45, guard rejects >1000) → 620 MB peak, 14.1 s; amplification is a constant 24.7×, and `MAX_IMPORT_BYTES` (2048 MB) / `MAX_EXTRACTED_BYTES` (10 GB) allow a yaml large enough to allocate ~25× its size.
Impact: one authenticated request, from an upload of a few MB, can exhaust server memory and OOM the worker/process for every user; the existing `_safe_extract_zip` ratio and file-count guards do not see it because the blow-up happens after extraction, in `readlines()`. The same class of unbounded read exists in `_find_keypoint_schema_json` (`json.load`, no cap, line 547).
Evidence: yolo zip (`fmt=yolo`) import → `HTTP 200 in 4.9s; peak python memory during request = 167 MB` for `data.yaml = 6.3 MB`, `zip upload size = 0.03 MB`; `_read_pose_yaml` on `file=25.2MB zip_entry=0.558MB ratio=45 → peak=620MB amplification=24.7x cpu=14.1s`.
Fix: read the yaml/schema files with an explicit byte cap (e.g. 1–2 MB, reject above it) and stream line-by-line with a line/byte budget instead of `readlines()`; count those bytes against `MAX_EXTRACTED_BYTES`; add the case to `tests/test_zip_bomb.py`.
```

```
P2 — services/zip_import_service.py:328 — non-finite frame dimensions raise an unhandled exception, leaving a half-imported project
Exploit: `POST /api/projects/{id}/import` a zip whose `poses.json` has `{"images":[{"id":1,"file_name":"frame1.jpg","width":1e400,"height":720}], …}` (valid JSON that Python parses as `inf`) → `OverflowError` at `"_src_w": int(src_w)`; `skeleton: [[1e400, 2]]` gives the same at `keypoint_schema_service.py:128`.
Impact: HTTP 500 instead of a 400/422 for attacker-controlled data; the image phase already committed (`db.commit()` at line 1005) so the archive's images stay in the project while the client sees an error and no annotations — a partial state a retry must repair. The full traceback, including absolute server paths, is written to the application log.
Evidence: `width=1e400 -> HTTP 500` with a generic support-code body (no traceback to the client); DB after the 500: `images=1 annotations=0`; direct call: `parse_coco_detailed -> OverflowError: cannot convert float infinity to integer`.
Fix: validate `width`/`height` with `math.isfinite` and a sane range (1…1e6) before `int()`, and make `_skeleton_edges` catch `OverflowError` in the same `try` as `TypeError/ValueError`; skip the annotation (or the file) instead of raising.
```

## Reliability findings

```
P2 — services/keypoint_schema_service.py:90 — `normalize_names` is O(n²) in the number of duplicate names
Exploit: a COCO category with a long repeated `keypoints` list, e.g. `"keypoints": ["dup", "dup", …]` × 200 000 (~1.4 MB of JSON, well inside every cap); `parse_coco_detailed` calls `normalize_names`, which rescans `used` from counter 2 for every duplicate.
Impact: one import request pins a worker thread for hours (and allocates a name list of that size); repeated requests starve the FastAPI thread pool. No cancel check runs during parsing, so `/api/import/cancel` cannot stop it.
Evidence: `normalize_names(8000 identical) -> 12.72s`; `normalize_names(16000 identical) -> 51.85s` (4.1× for 2× input, i.e. quadratic); extrapolated 200 000 → ≈2 h.
Fix: keep a `{lower_name: next_counter}` dict so each duplicate costs O(1), and cap the number of points per category (the app stores a `parent` chain, so a few hundred is the realistic ceiling).
```

```
P2 — services/zip_import_service.py:357/395/1029 — every candidate COCO JSON is fully parsed three to four times per import (detect_format, `_find_coco_files`, `_select_coco_files`, `parse_coco_detailed`)
Exploit: import a zip containing one 8 MB COCO JSON; measure the phases that run before a single annotation is written.
Impact: import cost grows with total JSON bytes ×4, and the JSON phase is the slowest part of the request (`parse_coco_detailed` alone is ~1 µs per keypoint). For the allowed per-file cap (256 MB) this is tens of minutes of CPU per file inside a synchronous request; it also multiplies peak memory.
Evidence: one `8.1 MB` COCO JSON: `single json.load=0.2s | _find=1.6s | _select=1.8s | parse=8.0s | total=11.4s (62.7x one parse), peak=146MB`.
Fix: parse each candidate once, keep `(path, stems, annotations, categories)` in memory or a sidecar, and reuse it for selection and insertion; drop `detect_format`'s separate JSON pass for the coco branch.
```

```
P2 — services/keypoint_schema_service.py:393 — concurrent pose imports into a keypoint-free project collide on `ProjectKeypointSchema.project_id` (read-then-insert, no lock, no upsert)
Exploit: two imports of a pose dataset into the same project run in parallel (the endpoint is a sync `def`, so FastAPI runs them in its thread pool); both call `ensure_project_schema`, both see "no row", both `db.add(ProjectKeypointSchema(...))` and `flush()`.
Impact: the second request fails with a database error (500) *after* its images were committed at line 1005; the project ends up with the first import's schema and an image set from both, i.e. a partial import. On PostgreSQL/MySQL the outcome is an integrity error from `project_id` unique rather than SQLite's lock error.
Evidence: two sessions, both `A sees no row: True` / `B sees no row: True`; `A created = True points = 2`; `B raised OperationalError: (sqlite3.OperationalError) database is locked` (SQLite serialises the writer; the unique constraint is what a server DB reports).
Fix: take the project row lock (`SELECT … FOR UPDATE` on `Project`, or `INSERT … ON CONFLICT DO NOTHING` + re-read) around schema creation, or guard `ensure_project_schema` with a per-project advisory lock; either way surface a clean 409 instead of a 500.
```

```
P3 — services/keypoint_schema_service.py:264 — `project_has_keypoints` ignores trashed images
Exploit: soft-delete every image that carries keypoints, then import a pose dataset: `project_has_keypoints` still returns True, so `auto` keeps the old schema and the import reports all points as `keypoints_skipped_schema`.
Impact: a user who cleared the project (trash) cannot have the schema adopted by the next import; the import "succeeds" with 0 keypoints and the dataset's points are silently dropped. Recoverable only by emptying the trash first. Not a security issue, a usability/data-fidelity one.
Evidence: `keypoint_counts_by_name` filters `ImageModel.is_deleted.is_(False)` while `project_has_keypoints` (lines 264-271) does not — read of the two queries; not exercised end-to-end.
Fix: add the same `ImageModel.is_deleted.is_(False)` filter to `project_has_keypoints`.
```

## Checks I ran

- `pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py tests/test_csp.py tests/test_csrf.py tests/test_path_traversal.py tests/test_zip_bomb.py tests/test_permissions.py tests/test_download_limit.py tests/test_login_xff.py tests/test_safe_http_client.py tests/test_route_permissions_16.py` → **94 passed in 28.49s**
- `pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py tests/test_flip_by_names.py tests/test_display_image.py tests/test_cvat_real.py tests/test_smart_import.py tests/test_import_cancel.py tests/test_import_cancel_409.py` → **140 passed in 7.09s**
- `pytest -q -m "not slow and not ml"` → **883 passed, 1 skipped, 2 failed**; both failures are `tests/test_health.py` (`/api/metrics` → 503 because `METRICS_AUTH=basic` with no `METRICS_BASIC_USER/PASSWORD` in this shell). `config.py` and the metrics middleware are not in the diff (`git diff 23fb1e5 -- config.py` is empty; the `app.py` diff touches only the legacy YOLO writer), so this is a pre-existing environment failure, not caused by the change.
- `ruff check .` → **All checks passed!**
- `bandit -l -i -r` on the five touched/new backend modules → **0 high, 1 medium (broad `except Exception` around the metrics counter), 27 low**; nothing security-relevant.
- `pip-audit -r requirements.txt` → **not installed** in the project venv (`No module named pip_audit`); not installed by me, as instructed.
- `semgrep` → **not installed** (`Get-Command semgrep` empty); the CI job's rules were not reproduced locally.
- Live reproductions (in-process `TestClient`, throw-away `DATA_ROOT`, no server): annotator `PUT keypoint_schema` → 403 / `POST import` → 200 with `schema_created=true`; manager schema (6 points) → annotator import → `schema_replaced=true` + backup file; `width=1e400` import → 500 with `images=1 annotations=0`; 30 KB yolo zip with 6.3 MB `data.yaml` → 200, 167 MB peak, 4.9 s; `_read_pose_yaml` 25.2 MB → 620 MB peak, 14.1 s, zip ratio 45; `normalize_names` 8k → 12.72 s, 16k → 51.85 s; 8.1 MB COCO JSON → 11.4 s total (62.7× a single `json.load`); two-session `ensure_project_schema` interleave → `A created = True`, `B raised OperationalError: database is locked`.

## Not verified

- No browser, no live server, no `/api/import/status` polling: all HTTP evidence comes from `TestClient` against a temp SQLite database. `:8000` and `:8010` were left alone.
- R-3's production outcome (unique-constraint error) was not observed on PostgreSQL/MySQL — only SQLite's lock error is measured here; the unique constraint on `project_schema.project_id` is read from `models.py:173`.
- S-2 was measured at 25 MB and extrapolated; I did not allocate the multi-GB payload that proves an actual OOM.
- The 258 MB Mendeley archive and the acceptance import (194 images / 1737 annotations) were not run — the orchestrator's step.
- The UI half (`js/main.js` one-liner, changelog) was read, not exercised; `scripts/check_ui_rules.py`, `check_i18n.py`, `npm run typecheck:features` are `code-auditor`/orchestrator checks and were not run here.
- `_find_keypoint_schema_json`'s unbounded `json.load` is asserted from the code and shares S-2's shape; only the yaml path was measured.

## Notes for the owner

- `_dedupe_boxes` drops exact duplicates per stem unconditionally: two genuinely identical instances in one frame lose one annotation, and the counts in `added_annotations` do not reveal it.
- `backup_schema` writes the file before the surrounding transaction commits, so a later failure can leave an orphan `keypoint_schema_project_<id>_<ts>.json` describing a replacement that never happened; backups are also never pruned.
- The import log line now embeds the backup file name and counts; it is fine, but the surrounding failure path logs a full traceback with absolute paths (see S-3).
- `MAX_COCO_JSON_BYTES` (256 MB) is applied per file only; the number of candidate JSON files is bounded by `MAX_EXTRACTED_FILES` (10 000), so the JSON phase's worst case is the extracted budget, not the per-file cap.
- ADR-0022 documents `policy` but says nothing about who may trigger a schema write; S-1 should get a line there once fixed.
