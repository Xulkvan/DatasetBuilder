# Security audit — import-pose-datasets (mode: diff, round 2 / re-audit of the fix)

- Run: `2026-12-01-import-pose-datasets` / round 2
- Diff: `23fb1e5` → working tree (`feat/import-pose-datasets`)
- `Tree-SHA256`: `sha256:e8f32873616d6755a42e11b77605ba8e6280e121a9e7cee62adaeeda72cbb387`
  (`scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`)
- Interpreter `…\.venv\Scripts\python.exe` (3.13.1). No server was started; `:8000` and `:8010`
  were not touched. No `.env` exists in the worktree (checked with `Test-Path .env` → `False`).
- Baseline for "before the fix" claims: base tree extracted with `git archive 23fb1e5`
  into `%TEMP%\opencode\base23fb1e5b` and driven by the same script (same synthetic zips).

## Mode
diff

## Verdict
`FAIL`

## Scope covered

| Area | Method | Result |
|---|---|---|
| RBAC bypass / privilege escalation (S-1 gate) | read `app.py:_can_manage_keypoint_schema` against `auth_service.require_permission` and `config.ROLE_PERMISSIONS`; `grep` of every `_process_dataset_zip` / `ensure_project_schema` call site; live team-mode `TestClient`: annotator `PUT keypoint_schema`, annotator `POST import` into a **keypoint-free** project, manager `POST import` | closed, no bypass found |
| byte caps and their error paths (S-2) | re-ran the round-1 yaml bomb end-to-end and `_read_pose_yaml` directly; read the `keypoint_schema.json` cap; exercised the over-cap **COCO** branch (cap lowered to 200 KB for a small fixture) | yaml/schema caps hold; COCO cap is bypassed (F-3) |
| dedupe change (pose archives keep every frame) | read `_archive_carries_keypoints` / `_coco_carries_keypoints` / `_yolo_carries_keypoints` / `_cvat_carries_keypoints`; the new tests; traced the `if ph and not keep_pose_frames` branch | behaves as specified; no new attack surface found |
| single-parse refactor (R-2) | call counting on `_read_coco_json`; memory A/B against the base tree; read `_scan_coco_files` lifetime | F-1 (aggregate memory), F-3, F-4 |
| schema-creation race (R-3) | two concurrent endpoint imports (threads, own `TestClient` each) into one keypoint-free project; read lock + `begin_nested` + `IntegrityError` path | closed: both 200, exactly one row |
| new import response fields | read every field's producer; inspected live responses for server paths / secrets | counts, zip-relative names, backup basename only — no leak |
| error paths on hostile numeric/type input | crafted COCO/CVAT payloads through the endpoint, A/B against base | F-2, F-4, F-5 |
| zip-slip / path traversal on the new readers | read `_scan_coco_files`, `_find_pose_yaml`, `_find_keypoint_schema_json`, `_rel`, `backup_schema`; `pytest tests/test_path_traversal.py` | every path is joined under `tmp_dir`/`BACKUP_DIR`; extractor unchanged |
| stored XSS via imported names | traced the schema-name sinks (`textContent`, `escapeHtml`, editor `input.value`), `normalize_names` 32-char cap, `kpt_names` through `json.dumps` | not exploitable |
| SSRF | diff adds no outbound call (`requests`/`fetch` absent); external importers unchanged | not applicable |
| IDOR / cross-project reach | every new query keyed by the route's `project_id`; `by_stem` built from `ImageModel.project_id == project_id` | no cross-project read/write |

**Round-1 findings**

- `S-1` (P1, annotator rewrote the project schema via import) — **closed**. `_process_dataset_zip`
  now takes `can_manage_schema` (default `False`), the schema call is
  `ensure_project_schema(..., policy="auto" if can_manage_schema else "keep")`
  (`services/zip_import_service.py:1255-1257`), and the helper is computed from the route's
  `user` at all nine import call sites (`app.py:155`, `2154`, `2204`, `2251`, `2283`, `2295`,
  `2382`, `2475`, `2515`, `2564`; `_finalize_external_import` forwards it). It uses exactly the
  rule of `require_permission` (`local` → allow, else `project.manage in ROLE_PERMISSIONS`), and
  `config.ROLE_PERMISSIONS[annotator]` contains no `project.manage`. Live check: annotator login,
  `PUT /api/projects/1/keypoint_schema` → 403, then `POST /import` of a 2-point pose COCO →
  `200 {"schema_created": false, "schema_replaced": false, "schema_points": 17, "keypoints_imported": 0, "keypoints_skipped_schema": 2}`;
  `GET keypoint_schema` → `source="default"`, 17 points; `ProjectKeypointSchema` rows for the
  project = `0`. Manager, same zip, own project → `schema_created=true`, 2 points.
  The only caller that reaches `ensure_project_schema` is `_process_dataset_zip`, and the
  `app.py` delegate defaults the flag to `False` → fail-closed.
- `S-2` (P1, unbounded `data.yaml` / `keypoint_schema.json` read) — **closed for the reported
  files**. 7 250 000-byte `data.yaml` inside an 18 407-byte zip → `200`, tracemalloc peak during
  the request **3.5 MB**, 0.41 s (round 1: 167 MB / 4.9 s). `_read_pose_yaml` on an 18.9 MB file
  → `{}` in 0.001 s, 0.00 MB allocated, warning logged. `keypoint_schema.json` has the same guard.
  The *class* recurs in new code on the COCO path: F-1 (aggregate memory) and F-3 (the COCO cap
  does not prevent the read).
- `S-3` (P2, non-finite frame dims → 500 + half-import) — **closed for COCO**.
  `images[].width=1e400` → `200`, frame skipped, no exception; `skeleton: [[1e400, 2]]` → `200`,
  schema created, 1 keypoint. The same class survives in the CVAT parser, which the fix itself
  touched: F-2.
- `R-1` (`normalize_names` O(n²)) — **closed**: 200 000 identical names → 0.002 s, 300 points
  (round 1: extrapolated ≈2 h).
- `R-2` (COCO JSON decoded 3–4×) — **closed for COCO**: one `_read_coco_json` call per candidate
  file (call counter + `tests/test_import_coco_keypoints.py::test_import_parses_each_coco_file_once`).
  Paid for with F-1 (payloads are now kept) and F-4 (the scan runs for every format).
- `R-3` (concurrent schema creation) — **closed**: two threads, barrier, own `TestClient` each,
  same keypoint-free project → `A 200`, `B 200`, `ProjectKeypointSchema` rows `1`, 2 points,
  both sets of images/annotations present.
- `P3` (`project_has_keypoints` ignored trashed images) — **closed**: the query now carries
  `ImageModel.is_deleted.is_(False)` and the test passes.

## Findings

`none` — no new authentication, session, CSRF, RBAC, IDOR, XSS, SSRF, traversal, secret-leak or
API-v2 issue was found. F-1 … F-5 below are availability / partial-state defects, reported under
the reliability lens.

## Reliability findings

```
P1 — services/zip_import_service.py:409 — the single-parse COCO scan keeps every payload for the whole request (aggregate memory, new) [F-1]
Exploit: an authenticated `POST /api/projects/{id}/import` of a zip holding several COCO JSONs: `_scan_coco_files` `json.load`s each one (≤256 MB) into `data_by_path` (:412) and that dict is alive until the function returns (:1374), so the peak is the sum of all payloads, not the largest one.
Impact: one request allocates ~4.5–6× the total extracted JSON. The caps are 2 048 MB upload / 10 240 MB extracted, so a large or highly-compressed multi-split archive (a plausible user upload, not only a hostile one) can take the worker to tens of GB and get it OOM-killed for every user; the request is synchronous and has no cancel check during the scan.
Evidence: identical 30.7 MB upload, same 3-split fixture, in-process tracemalloc: base 23fb1e5 `HTTP 200 peak=132.2 MB` vs head `HTTP 200 peak=294.9 MB`; `_scan_coco_files` on 3 × 22 MB JSON → `3 payloads, peak 331 MB, retained after return 308 MB`, while the one-at-a-time `_read_coco_json` loop → `peak 125 MB, retained 0 MB`.
Fix: keep only `(path, stems, annotation_count)` in the scan cache and re-read the selected files in `parse_coco_detailed`, or drop each payload as soon as it is parsed; add a total-JSON-bytes budget next to `MAX_COCO_JSON_BYTES`.
```

```
P2 — services/cvat_service.py:122 — a non-finite CVAT `<image width>` is passed to `int()` and 500s after the images were committed (regression, new line) [F-2]
Exploit: `POST /api/projects/{id}/import` a zip with `frame1.jpg` and `annotations.xml` = `<?xml …?><annotations><image id="0" name="frame1.jpg" width="1e400" height="720"><box label="pig" xtl="10" ytl="10" xbr="200" ybr="200"/></image></annotations>` → 500. `width="nan"` → 500 (ValueError).
Impact: the `_src_w/_src_h` line added by this diff raises where base answered 200; `db.commit()` at :1202 already ran, so the project keeps 1 image and 0 annotations while the client gets a support code — the exact half-imported state the Round 2 delta asks to remove. The full traceback with absolute paths is written to the log.
Evidence: A/B, same 811-byte zip — base 23fb1e5 `HTTP 200 images=1 anns=0`; head `HTTP 500 images=1 anns=0` (`OverflowError: cannot convert float infinity to integer` at `cvat_service.py:122`); `width="nan"` head `HTTP 500 images=1 anns=0` (`ValueError: cannot convert float NaN to integer`); direct `parse_cvat_xml(path)` → `OverflowError`.
Fix: validate with `math.isfinite` and a `0 < dim <= MAX_SOURCE_DIM` range before `int()`, exactly as `parse_coco_detailed` does, and `continue` on failure instead of raising.
```

```
P2 — services/zip_import_service.py:404 — the 256 MB COCO cap does not prevent the read: an over-cap file is decoded twice, uncapped [F-3]
Exploit: import a zip whose only annotation JSON exceeds `MAX_COCO_JSON_BYTES`; the scan skips it with a warning, `detect_format` (:862-866) then `json.load`s it inline, and the `selected = [src]` fallback (:1212) makes `parse_coco_detailed` decode it again (through `_read_coco_json`, :259).
Impact: the documented guarantee ("a single annotation JSON larger than this is not read") is false on this path: a 300 MB file still allocates ~1.5–2 GB twice and doubles the JSON CPU. Not tiny-upload amplified, hence P2, not P1.
Evidence: `MAX_COCO_JSON_BYTES` lowered to 200 KB so a small fixture takes the same branch — 408 266-byte `ann.json`: log `coco scan: ann.json is over the per-file size cap`, then the counter-wrapped `_read_coco_json` is called with the 408 266-byte file, response `HTTP 200 format=coco imported_images=1`.
Fix: refuse the import with 413 when any COCO candidate is over the cap (or cap the total candidate bytes) instead of falling back to it, and skip `detect_format`'s uncapped `json.load` when a cap was already hit.
```

```
P2 — services/zip_import_service.py:214 — a deeply nested `.json` now fails the whole import (RecursionError; new reachability) [F-4]
Exploit: `POST /api/projects/{id}/import` a photo zip `{a.jpg, notes.json = "[" * 100000}` → 500. Base imported the same zip (200).
Impact: `_read_coco_json` catches only `OSError, ValueError`; `json.load` raises `RecursionError` (not a `ValueError`), which escapes `_scan_coco_files` — now the first thing every import does (:1005), before format detection. Any archive carrying a pathological JSON can no longer be imported at all. No DB state is written, so availability only.
Evidence: A/B, 765-byte zip — base `HTTP 200 images=1 format=images_only`; head `HTTP 500 images=0 anns=0` (`RecursionError: maximum recursion depth exceeded while decoding a JSON array`), control zip without the .json → `200`. `json.loads("[" * 100000)` in this interpreter confirms the exception type.
Fix: add `RecursionError` (and `MemoryError`) to the `except` tuple in `_read_coco_json`.
```

```
P2 — services/zip_import_service.py:265 — an unhashable `images[].id` raises after the image commit, leaving images without annotations [F-5]
Exploit: COCO `{"images":[{"id":[1],"file_name":"frame.jpg","width":640,"height":720}], "annotations":[{"id":1,"image_id":1,"category_id":1,"bbox":[10,10,40,40],"keypoints":[20,20,2]}], "categories":[{"id":1,"name":"pig","keypoints":["Snout"]}]}` → 500. `image_id: [1]` and `categories[].id: [1]` do the same.
Impact: attacker-controlled values become dict keys (`images[entry["id"]]`, `categories[...]`) → `TypeError: unhashable type` after `db.commit()` at :1202: the project keeps the imported image and no annotations, and the client sees a 500. Pre-existing in kind (base used `imgs = {i["id"]: i}`), but the Round 2 delta's "the parse phase leaves no half-imported project behind" is not met.
Evidence: head, four synthetic zips — `image_id_list: HTTP 500 images=1 anns=0`; `category_id_list: HTTP 500 images=1 anns=0`; `file_name_int: HTTP 500 images=0 anns=0` (fails before the commit); control `HTTP 200 images=1 anns=1`.
Fix: run `id` / `image_id` / `category_id` through `_as_int`-style coercion and skip non-scalar entries; parse annotations before the image commit (or roll the image batch back when the parse raises).
```

## Checks I ran

- `scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md` → `sha256:e8f32873616d6755a42e11b77605ba8e6280e121a9e7cee62adaeeda72cbb387` (matches the brief)
- `Test-Path .env` → `False` (the `run.py` artifact is not present; `tests/test_health.py` passes)
- `pytest -q -m "not slow and not ml"` → **905 passed, 1 skipped in 258.00s** (skip: `tests/test_imports.py:76 symlink not supported`); matches the fix report
- `pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py tests/test_csp.py tests/test_csrf.py tests/test_path_traversal.py tests/test_zip_bomb.py tests/test_permissions.py tests/test_download_limit.py tests/test_login_xff.py tests/test_safe_http_client.py tests/test_route_permissions_16.py` → **97 passed in 79.26s**
- `pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py tests/test_flip_by_names.py tests/test_import_schema_permission.py tests/test_import_cancel_409.py` → **126 passed in 41.57s**
- `ruff check .` → **All checks passed!**
- `python -m bandit -q -l -i -r` on `zip_import_service.py`, `keypoint_schema_service.py`, `keypoint_aliases.py`, `cvat_service.py` → **0 high, 2 medium, 7 low**; nothing security-relevant (broad `except Exception` around the metrics counter, `try/except/pass` guards)
- `pip-audit` → **not installed** (`No module named pip_audit`), `semgrep` → **not installed** (`Get-Command semgrep` empty), `bandit` CLI → not on PATH (module present, used via `python -m`). Nothing installed, as instructed.
- Live reproductions (in-process `fastapi.testclient`, throw-away `DATA_ROOT`, no server): annotator `PUT` 403 / `POST import` 200 with `schema_created=false`, 17 points, 0 schema rows; 7.25 MB yaml in an 18 KB zip → 200, peak 3.5 MB; `_read_pose_yaml` 18.9 MB → `{}` in 0.001 s; `width=1e400` COCO → 200; `skeleton [[1e400,2]]` → 200, 1 keypoint; CVAT `width=1e400`/`nan` → 500 with `images=1 anns=0` (base 200); nested `.json` → 500 (base 200); `image_id:[1]` → 500 `images=1 anns=0`; `_scan_coco_files` 68 MB → 331 MB peak / 308 MB retained (one-at-a-time: 125 MB / 0); 30.7 MB upload → 294.9 MB peak head vs 132.2 MB base; over-cap COCO decoded through `_read_coco_json`; two concurrent endpoint imports → 200/200, 1 schema row; `normalize_names(200k dup)` → 0.002 s.

## Not verified

- No live server and no browser: every HTTP observation is an in-process `TestClient` against a
  throw-away SQLite database. `:8000` and `:8010` were not touched, so `/api/import/status`
  polling and the UI half were not exercised.
- The 258 MB Mendeley archive and the acceptance import (194 images / 1737 annotations,
  `skipped_duplicates = 0`) were **not** re-run — the orchestrator's step. The pose-dedupe
  detection is verified only on synthetic archives plus the fix's reported replay.
- An actual OOM was not produced: F-1 is a measured retention/multiplicity regression plus
  arithmetic against `MAX_IMPORT_BYTES`/`MAX_EXTRACTED_BYTES`, not an observed kill.
- R-3's cross-process behaviour (PostgreSQL/MySQL unique-constraint path) was not exercised;
  only SQLite's in-process lock + `IntegrityError` re-read.
- F-3 was reproduced with the cap lowered to 200 KB (same branch, small fixture); I did not
  allocate a >256 MB JSON.

## Notes for the owner

- `_scan_coco_files` also fully decodes every non-COCO `.json` (Label Studio archives now get a
  third pass, as the fix report already admits) — CPU only, and it is what F-4 rides on.
- The `_schema_lock` in `ensure_project_schema` is per-process; across processes the guard is the
  unique constraint + re-read, verified only on SQLite here.
- `backup_schema` still writes the file before the surrounding transaction commits, and backups
  are never pruned (round-1 note, unchanged).
- F-3 also means the fix's own comment ("A single annotation JSON larger than this is not read")
  should be corrected if the cap is kept as is.
- `_dedupe_boxes` still drops genuinely identical instances inside one frame, and
  `MAX_POINTS_PER_CATEGORY = 300` truncates silently with no response field (both round-1 notes,
  unchanged by the fix).
