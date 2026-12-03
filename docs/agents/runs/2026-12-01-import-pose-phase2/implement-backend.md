# implement-backend — import-pose-phase2 (Phase 2: schema-conflict UX)

## Status

done. Backend half of `docs/agents/runs/2026-12-01-import-pose-phase2/brief.md`
plus two owner deltas: a DatasetBuilder full-backup restore must survive the new
`inspect` → `commit` pair, and `needs_confirmation` must be `false` for an
archive that carries no schema (plan §6.1.1). Three new routes (`inspect`,
`commit`, `inspect/cancel`), a one-shot token store with a one-hour TTL and a
startup sweep, `schema_policy` threaded through `_process_dataset_zip` with a
fail-closed `project.manage` gate on `replace`, `orphan_keypoints` in the import
response, `IMPORT_CANCELS` moved into the service, three route-permission rules
and a shared `can_manage_keypoint_schema`, ADR-0023, and 14 new endpoint tests
plus one unit test. No golden contract, schema, migration, dependency or UI file
touched; the tree is dirty and nothing is committed.

## Files changed

- `services/keypoint_schema_service.py` — +24: `count_orphan_keypoints(db, project_id, valid_names)`; nothing else changed.
- `services/zip_import_service.py` — +330 / −4: `schema_policy` on `_process_dataset_zip` (fail-closed policy resolution), `orphan_keypoints` in the response, `IMPORT_CANCELS` moved here, `inspect_dataset_zip` + `_extract_inspection_files` + `_inspection_relative` + `_inspection_schema_edges` + `_current_schema_block` + `_is_full_backup_archive`, the final `needs_confirmation` rule, constants for the inspect pass.
- `services/route_permissions.py` — +30: three `annotation.write` rules for the new import routes, `can_manage_keypoint_schema(user)`.
- `routers/imports.py` — new, 346 lines: inspect / commit / cancel, token store, TTL + startup cleanup, full-backup delegation.
- `app.py` — +28 / −11: `include_router`, one `cleanup_stale_inspections()` in `lifespan`, delegate forwards `schema_policy`, `_can_manage_keypoint_schema` delegates to the shared helper, `IMPORT_CANCELS` imported from the service (the local `= {}` removed).
- `tests/test_import_inspect_phase2.py` — new, 782 lines, 14 tests.
- `tests/test_keypoint_schema_service.py` — +25: one test for `count_orphan_keypoints`.
- `tests/test_shell_contract.py` — +3 / −1: `PHASE6_ID_COUNT` 536 → 537 for the authorised `#dialogExtra` button (plan §6.4.1), comment extended; no other pin touched.
- `docs/adr/0023-import-schema-conflict-ux.md` — new, 230 lines (both owner answers recorded).
- `docs/adr/README.md` — +1 row (0023).
- `docs/agents/runs/2026-12-01-import-pose-phase2/implement-backend.md` — this report.

## What changed

- **inspect** → `routers/imports.py::inspect_dataset_import` + `services/zip_import_service.py::inspect_dataset_zip`. Upload is size-capped (content-length + streaming, `config.MAX_IMPORT_BYTES`) and rate-limited with `_limiter_import` / key `"local"` (same bucket as the legacy route). The zip is saved to `IMPORT_DIR/_inspect_<uuid4().hex>.zip`; only `.json/.yaml/.yml/.txt/.xml` entries are copied (per-entry cap `MAX_INSPECTION_ENTRY_BYTES`, total `MAX_EXTRACTED_BYTES`, count `MAX_EXTRACTED_FILES`, the zip-slip and compression-ratio checks of `_safe_extract_zip`); every image entry gets a 0-byte placeholder so `_find_yolo_label_dirs` sees the layout. Format, counts, schema and diff reuse `_scan_coco_files`, `_select_coco_files`, `parse_coco_detailed`, `_merge_coco_categories`, `_select_dominant_category`, `schema_from_coco_category`, `parse_yolo_detailed`, `schema_from_yolo`, `detect_format`, `schema_diff`, `keypoint_counts_by_name`. No DB write, temp dir removed in `finally`.
- **inspect, full backup delta** → `_is_full_backup_archive` reads `manifest.json` (≤ 1 MiB) before any extraction; a `"datasetbuilder_full_backup"` archive returns `format="full_backup"` with empty files/images/annotations/schema, normal `current_schema` and `diff`, `needs_confirmation=false`, `recommended_policy="auto"`, `warnings=[]`; nothing else is extracted and the zip stays for `commit`.
- **inspect, no-schema delta (owner answer 2026-12-01)** → `needs_confirmation` is now `bool(incoming_schema) and project_has_keypoints(...) and (added or removed)`: an `images_only` / CVAT / Label Studio archive never opens the schema dialog, even in a project with keypoints (`diff` still reports the would-be `removed` names, `recommended_policy` stays `auto`, `warnings` carries `import.warn.noSchema`).
- **commit** → validates the JSON body (`token`, `schema_policy` ∈ {auto, keep, replace} else 400), resolves the token (format/scope/TTL/path check) and, for `replace` without `project.manage`, answers 403 without consuming the token. Then `_process_dataset_zip(..., can_manage_schema=..., schema_policy=policy)` with a fresh `threading.Event` registered in `IMPORT_CANCELS`; the token and the zip are dropped in `finally` (one-shot, also on failure/cancel).
- **commit, full backup** → `format == "full_backup"` skips `_process_dataset_zip` and delegates to `services.backup_service.import_full_project`, returning the legacy shape `{"status": "ok", "is_full_backup": true, "project_id", "project_name"}`; `schema_policy` is ignored; failure → 500 `f"Ошибка восстановления: {_safe_error_message(exc)}"` (same shape as `app.import_annotations`); token/zip deleted in `finally`.
- **cancel** → same token validation, deletes token + zip, `{"status": "cancelled"}`.
- **policy inside the importer** → `policy = schema_policy if schema_policy in ("auto","keep","replace") else "auto"`; `if not can_manage_schema: policy = "keep"`; `ensure_project_schema(..., policy=policy)`; Phase 1 `auto` semantics unchanged.
- **orphans** → after the final `db.commit()`, `count_orphan_keypoints(db, project_id, valid_names)` (non-deleted images, name not in the schema in effect) is added to the response as `orphan_keypoints`; every existing field and meaning kept (`schema_points` = points in effect), `schema_backup` stays a basename, the `log_status` line now prints the policy and the orphan count.
- **token store** → `IMPORT_INSPECTIONS: dict[str, {"path","project_id","user_id","created_at","format"}]` guarded by `_INSPECTIONS_LOCK`; TTL 3600 s; `_cleanup_inspections()` at the start of every endpoint; `cleanup_stale_inspections()` called once from `app.lifespan` (deletes `_inspect_*.zip` older than 24 h, clears the store). Paths are server-built; the request token is validated against `^[0-9a-f]{32}$` before use; `realpath` must stay under `realpath(IMPORT_DIR)`.
- **permissions** → `("POST", "/api/projects/{id}/import/inspect"|"/import/commit"|"/import/inspect/cancel", "annotation.write")` in the annotations-write block; `can_manage_keypoint_schema(user)` (local owner → True, else `project.manage` in `ROLE_PERMISSIONS`); `app._can_manage_keypoint_schema` delegates to it, existing call sites unchanged.
- **cancel plumbing** → `IMPORT_CANCELS: dict[int, threading.Event]` now lives in `services/zip_import_service.py`; `app.py` imports the same object so `from app import IMPORT_CANCELS` keeps working and `/api/import/cancel` still iterates it.

## Contract touched

New endpoints (all `annotation.write` + project access; RPC-style `POST`):

1. `POST /api/projects/{project_id}/import/inspect` — multipart field `file`.
   200: `token` (32 hex), `format` ∈ `coco|yolo|cvat|ls|images_only|full_backup`,
   `files: {selected: [str], skipped: [str]}` (archive-relative POSIX paths),
   `images` (int), `annotations` (int),
   `incoming_schema: {source: str|null, names: [str], edges: [[int,int]], points: int}`,
   `current_schema: {source: "custom"|"default", names: [str], points: int}`,
   `diff` (the `schema_diff` keys: `current_names`, `incoming_names`,
   `names_equal`, `order_changed`, `incoming_superset`, `added`, `removed`,
   `matching_names`, `edges_changed`, `existing_keypoints`, `orphan_names`,
   `orphan_keypoint_count`), `needs_confirmation` (bool),
   `recommended_policy` ∈ `auto|keep|replace` (downgraded to `keep` when
   `can_replace` is false), `can_replace` (bool, `false` for `full_backup`),
   `needs_confirmation` = `bool(incoming_schema.points) and
   project_has_keypoints(project) and (added or removed)` (so `false` whenever
   the archive carries no skeleton), `unnamed_keypoints` (bool),
   `warnings: [i18n key]` from
   `import.warn.noSchema|unnamedKeypoints|noMatchingKeypoints|orphans|cocoSkipped`.
   Errors: 400 `error.invalidZip`, 400 `error.zipAbsolutePath|zipWindowsPath|zipNulByte|zipDangerousPath`
   (hostile entry names), 413 `error.zipTooLarge` / `error.zipTooManyFiles`
   (archive or extraction caps), 403 `error.forbidden` (no project access),
   404 `error.projectNotFound`, 429 `error.rateLimitedImport`, 422 malformed
   multipart.
2. `POST /api/projects/{project_id}/import/commit` — JSON
   `{"token": "<hex>", "schema_policy": "auto|keep|replace"}`.
   200: the Phase 1 response (`status`, `format`, `imported_images`,
   `skipped_duplicates`, `failed_images`, `matched_images`,
   `added_annotations`, `unmatched`, `unmatched_count`, `keypoints_imported`,
   `keypoints_skipped_schema`, `schema_created`, `schema_replaced`,
   `schema_points`, `schema_backup`, `coco_files_selected`,
   `coco_files_skipped`, `unnamed_keypoints`) **plus** `orphan_keypoints` (int);
   for a full backup instead: `{status: "ok", is_full_backup: true,
   project_id: int, project_name: str}` — that path ignores `schema_policy`
   entirely and answers 200 even for `replace` (a restore creates a new project
   and never mutates the current project's schema; owner answer 2026-12-01).
   Errors: 400 `error.importInvalidPolicy`, 403 `error.importSchemaForbidden`
   (`replace` without `project.manage` on the dataset path only; the token stays
   usable), 404 `error.importInspectInvalid` (unknown/malformed token, another
   project, another user, missing zip), 410 `error.importInspectExpired`, 409
   `error.importCancelled` (unchanged cooperative cancel), 500 string detail
   `"Ошибка восстановления: …"` only for a failed full-backup restore.
3. `POST /api/projects/{project_id}/import/inspect/cancel` — JSON `{"token"}`.
   200 `{"status": "cancelled"}`; 404 `error.importInspectInvalid`; 410
   `error.importInspectExpired`; 403 `error.forbidden`.

Existing endpoints: `POST /api/projects/{project_id}/import` and every other
importer keep their request shape and behave exactly as before (`auto`); their
response gains the additive `orphan_keypoints` field. No status code changed.
`GET /api/import/status` and `POST /api/import/cancel` unchanged
(`IMPORT_CANCELS` is still the same dict object, now owned by the service).

DB: no column, table or migration change. Tokens are in-process only.

Backward compatible: yes — additive field, new routes, no changed semantics for
existing callers. `needs_confirmation` is a new field and ships with its final
rule (delta 2: `false` when the archive carries no schema).

## Threat surface

- **Auth / permissions / IDOR**: all three routes require a session and
  `check_project_access`; RBAC rules are `annotation.write`. The schema-mutating
  `replace` branch keeps the stricter `project.manage` gate (403
  `error.importSchemaForbidden`). A token is bound to `project_id` and
  `int(user.id or 0)`; another project/user gets 404 (scope is checked before
  age, so a foreign token does not leak its expiry). `_process_dataset_zip`
  cannot be talked out of `keep` without the permission (fail closed).
- **Path traversal / zip slip**: extraction applies the `_safe_extract_zip`
  checks (absolute path, drive letter, NUL, realpath containment, non-regular
  entries) to every member. The inspection path is always built by the server
  from `uuid4().hex`; the request token must match `^[0-9a-f]{32}$` first and is
  never a path component; `realpath` of every unlinked/written path must stay
  under `realpath(IMPORT_DIR)`.
- **DoS**: archive cap (content-length pre-check + streaming), per-entry and
  total extraction caps, extracted-file cap (also caps image placeholders), no
  image bytes unpacked or decoded, the parsers keep their Phase 1 caps
  (`MAX_COCO_JSON_BYTES`, `MAX_POSE_YAML_BYTES`, `MAX_POSE_YAML_LINES`,
  `MAX_KEYPOINT_SCHEMA_BYTES`, `MAX_POINTS_PER_CATEGORY`), the token store is
  swept on every endpoint and at startup, and `count_orphan_keypoints` filters
  by a `IN` list the size of the schema (≤ 300), never by project rows.
- **SSRF / secrets**: no outbound request; no secret, no absolute path and no
  archive content in a log line or a response (backup basename only, i18n keys
  plus short fallback strings, `_safe_error_message` on the restore failure).
- **Retention**: the upload is the caller's own zip, kept on disk only until
  `commit`/`cancel`, the one-hour TTL or the 24-hour post-restart sweep; nothing
  is copied into the database. Rationale recorded in ADR-0023 §2.
- **XSS / exports**: untouched; no new HTML, no export key.

## Skills used

none. The brief named every file, endpoint and error code, and the modules were
read directly; `systematic-debugging` was not needed either — the only failing
assertion (410 vs 404) was diagnosed from the call order and fixed at the
source.

## Verification

```powershell
$py = 'C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe'
& $py -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py tests/test_import_schema_permission.py
# 39 passed in 8.49s
```

```powershell
& $py -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py `
    tests/test_import_schema_permission.py tests/test_import_coco_keypoints.py `
    tests/test_import_yolo_pose.py tests/test_import_cancel.py tests/test_import_cancel_409.py `
    tests/test_smart_import.py tests/test_zip_bomb.py tests/test_cvat_real.py `
    tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py
# 126 passed in 23.16s
```

```powershell
& $py -m pytest -q -m "not slow and not ml"
# 932 passed, 1 skipped in 97.64s
# (the skip is tests/test_imports.py:76, "symlink not supported" on Windows)
& $py -m ruff check .
# All checks passed!
& $py -m mypy app.py services/ routers/ --ignore-missing-imports | mypy_baseline filter
# Found 93 errors in 14 files (checked 68 source files)
# total errors: fixed 0, new 0, unresolved 93  (all pre-existing)
& $py scripts/check_ui_rules.py
# emoji 0 | inline_css 286 (baseline 300) | important_css 64 | patch_tags 266 (267)
# raw_hex_css 48 (79) | cyrillic_html 0 | window_globals 513 (516)
# main_js_lines 11815 (12306)  -> OK: no UI debt regression.
& $py scripts/check_i18n.py
# OK: no new untranslated strings (legacy baseline: 0).
& $py scripts/check_agent_roster.py
# agent roster: clean (8 agents, 7 subagents)
```

```powershell
# delta 2 verification (the gate's command set)
& $py -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py `
    tests/test_shell_contract.py tests/test_shell_release_contract.py
# 186 passed in 5.77s
```

`mypy` on the four changed backend modules alone: only pre-existing errors in
`services/auth_service.py`, `services/project_access.py`,
`services/auto_blur_service.py`; none in `routers/imports.py`,
`services/zip_import_service.py`, `services/keypoint_schema_service.py`,
`services/route_permissions.py`. `tsc -p tsconfig.features.json` is the UI
half's gate and was not run here. No server was started; no model inference was
run.

## Acceptance

1. Fresh project, no keypoints → `needs_confirmation=false`,
   `recommended_policy="auto"`, commit creates the 22-point schema and imports
   all 22 points — **pass** (`test_inspect_fresh_project_needs_no_confirmation`).
2. Project with 17 keypoints + a 22-point archive (17 shared + 5 new) →
   `needs_confirmation=true`, `matching_names=17`, `added=5`, `removed=0`,
   `orphan_keypoint_count=0`, `can_replace=true`, `recommended_policy="replace"`
   — **pass** (`test_inspect_conflict_reports_counts`).
3. `keep` → boxes imported, 0 keypoints imported, `keypoints_skipped_schema=22`,
   schema unchanged, existing keypoints untouched — **pass**
   (`test_commit_keep_skips_nonmatching`).
4. `replace` → 22-point schema, 22 keypoints imported, `schema_backup` basename
   with the file present in `BACKUP_DIR`, `orphan_keypoints=2` (old rows still
   in the DB) — **pass** (`test_commit_replace_creates_orphans_and_backup`).
5. `cancel` → 200, `_inspect_*.zip` gone, no image/annotation/schema change —
   **pass** (`test_cancel_deletes_temp_zip`).
6. Token: unknown/malformed → 404, other project → 404, other user → 404,
   expired → 410 (file removed), replay → 404, bad policy → 400 — **pass**
   (`test_commit_token_ttl_and_scope`); expired entries and their files are
   swept — **pass** (`test_cleanup_removes_expired_inspections`).
7. Phase 1 import behaviour unchanged — **pass**: the 13-file run above (126
   passed) covers `test_import_coco_keypoints`, `test_import_yolo_pose`,
   `test_import_schema_permission`, `test_import_cancel`,
   `test_import_cancel_409`, `test_smart_import`, `test_zip_bomb`,
   `test_cvat_real`, `test_keypoint_schema_service`.
8. Legacy `POST /api/projects/{id}/import` still works with `auto` (creates on a
   fresh project, keeps the schema when keypoints exist) — **pass**
   (`test_legacy_import_still_auto`).
9. Browser pass (light/dark, 1280–1920, RU/EN, keyboard, reduced motion) — not
   this half; the UI half and the orchestrator own it.
- Owner delta 1: a `datasetbuilder_full_backup` archive → inspect
  `format="full_backup"`, `needs_confirmation=false`, `can_replace=false`, a
  token; commit delegates to `import_full_project`, returns
  `is_full_backup=true` + `project_name`, consumes the token (replay 404) —
  **pass** (`test_full_backup_is_delegated_to_the_backup_importer`).
- Owner delta 2: an `images_only` archive into a project that already has
  keypoints → `needs_confirmation=false`, `recommended_policy="auto"`,
  `warnings` contains `import.warn.noSchema`, while `diff.removed` still reports
  every current name — **pass**
  (`test_inspect_schemaless_archive_skips_the_dialog_with_keypoints`).
- Extras proven by the same file: YOLO inspect (schema from `data.yaml`,
  placeholders, counts), photo archive → `images_only` + `import.warn.noSchema`
  without an error, and inspect leaves no image bytes on disk.
- Shell pin: `tests/test_shell_contract.py::test_no_new_ids_or_toolbar_actions_in_phase_6`
  → **pass** with `PHASE6_ID_COUNT = 537` (authorised `#dialogExtra`).

## Deviations from the brief

- `_cleanup_inspections(now=None, exclude=None)` gained `exclude`: with the
  sweep running at the start of every endpoint it deleted the very token the
  request carried, so an expired token answered 404 instead of the briefed 410.
  `commit`/`cancel` pass their token to the sweep, which still removes every
  other expired entry; the presented one is dropped by `_resolve_inspection`.
  Internal signature only; the HTTP contract is exactly the briefed one.
- `needs_confirmation` follows the **final** owner rule (2026-12-01), not the
  first brief text: `bool(incoming_schema) and project_has_keypoints(...) and
  (added or removed)`. The brief's formula omitted the first clause and opened
  the dialog for an archive with no schema; plan §6.1.1 and the owner's answer
  both require `false` there. Recorded in ADR-0023 §4.
- `tests/test_shell_contract.py`: `PHASE6_ID_COUNT` 536 → 537 for the
  authorised third `#dialogModal` button (`#dialogExtra`, plan §6.4.1); the
  comment above the pin says so. No other pin changed.
- An archive with no format is reported as `images_only` with zero counts (the
  contract says "not an error"); the legacy importer still answers 400
  `error.emptyArchive` on commit, unchanged.
- `files.selected` for CVAT / Label Studio is the single detected entry file;
  for YOLO both lists are empty (labels are per-directory, not per-file). The
  contract only fixes the shape (`list[str]`).
- Internal helpers added (`_is_full_backup_archive`, `_current_schema_block`,
  `_inspection_relative`, `_inspection_schema_edges`,
  `_extract_inspection_files`) and constants (`INSPECTION_TEXT_EXTS`,
  `MAX_INSPECTION_ENTRY_BYTES`, `INSPECTION_TTL_SECONDS`,
  `STALE_INSPECTION_SECONDS`) — no config change, no new dependency.

## Blocked on the other half

- `js/features/import-dataset.js` must treat `format === 'full_backup'` from
  `inspect` as "no schema dialog" (`needs_confirmation` is false and
  `can_replace` false, so the existing "commit with `recommended_policy`" branch
  already does the right call) and must render the commit response with
  `is_full_backup === true`: show `project_name` (the legacy `handleImport`
  switched to the restored project), reload the project list/images, and do not
  expect `imported_images`/`keypoints_imported` on that path.
- No extra selector, control or i18n key is needed beyond the keys the brief
  already lists (`import.schema.*`, `import.result.*`, `import.warn.*`,
  `error.importInspectInvalid|Expired|SchemaForbidden|InvalidPolicy`).

## Open questions

none. Both gate questions are answered and implemented: (Q1) the archive without
a schema never opens the dialog; (Q2) a `full_backup` restore keeps ignoring
`schema_policy` and answers 200 even for `replace`, because it creates a new
project and never mutates the current project's schema (recorded in ADR-0023
§8). The `dict`/`_few`/`_many` EN parity and the manifest line ending are the UI
half's / environment's, not this half's.

## Next-step risk

The UI half must handle `is_full_backup`, or a full-backup restore through the
file picker silently becomes a dataset import into the current project.
