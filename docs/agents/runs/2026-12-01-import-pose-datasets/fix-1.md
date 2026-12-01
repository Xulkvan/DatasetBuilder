# fix-1 — 2026-12-01-import-pose-datasets

- **Round:** 1 (fix), input reports `security-1.md` (FAIL, 2 P1) and `audit-1.md` (PASS WITH NOTES, 3 P2)
- **Base:** `23fb1e5`, branch `feat/import-pose-datasets`, worktree `pdb-pose-import`
- **Interpreter:** `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- **Contract:** `docs/agents/runs/2026-12-01-import-pose-datasets/brief.md`, including `## Round 2 delta`
- No server was started; `:8010` and `:8000` were not touched. No `.env` exists in the worktree
  (checked; the audit's P2-3 artifact did not reappear).

## Status

done

## Findings closed

### `P1` — `services/zip_import_service.py:983` + `app.py:148` — S-1: an annotator changed the project keypoint schema through import (RBAC bypass)

- `_process_dataset_zip(..., can_manage_schema: bool = False)`; the schema call is
  `ensure_project_schema(..., policy="auto" if can_manage_schema else "keep")`
  (`services/zip_import_service.py:1255-1257`). With `keep` nothing is written and the
  response reports `schema_created=false`, `schema_replaced=false`, `schema_points` =
  points in effect.
- `app.py:155` adds `_can_manage_keypoint_schema(user)`: local → True, otherwise
  `project.manage in ROLE_PERMISSIONS.get(role, frozenset())` — the same rule as
  `require_permission` (`services/auth_service.py:247`) and the permission that already
  guards `PUT /api/projects/{id}/keypoint_schema` (`services/route_permissions.py:150`).
  No new permission string, `route_permissions.py` untouched.
- Every call site computes it from the route's `user`: `import_annotations` (2154),
  `import_roboflow` (2204), `import_supervisely` (2251), `import_url` (2283, 2295),
  `import_local_folder` (2382), `import_labelbox` (2475), `import_scale` (2515),
  `import_darwin` (2564); `_finalize_external_import` forwards it (2175-2189).
- Verified: `tests/test_import_schema_permission.py::test_annotator_import_cannot_create_or_replace_the_schema`
  (team mode, real endpoint): annotator `PUT` → 403, annotator `POST import` → 200 with
  `schema_created=false`, `schema_replaced=false`, `schema_points=6`, the manager's six
  points unchanged; `::test_manager_import_still_creates_the_schema` → `schema_created=true`,
  2 points. Service-level twins in `tests/test_import_coco_keypoints.py`:
  `test_import_without_schema_permission_keeps_a_manager_schema`,
  `test_import_without_schema_permission_leaves_a_fresh_project_default`.

### `P1` — `services/zip_import_service.py:557` — S-2: unbounded `readlines()` / `json.load` on archive side files

- `MAX_POSE_YAML_BYTES = 2 MB` and `MAX_KEYPOINT_SCHEMA_BYTES = 2 MB` (module constants,
  same pattern as `MAX_COCO_JSON_BYTES`; `config.py` untouched) plus
  `MAX_POSE_YAML_LINES = 20_000`.
- `_read_pose_yaml` (564) now: `os.path.getsize` above the cap → `log.warning` + `{}`;
  otherwise `handle.readline(MAX_POSE_YAML_BYTES)` in a bounded loop with a byte budget —
  `readlines()` and the whole-file list are gone. `_find_keypoint_schema_json` (627) has the
  same size check and `json.loads(handle.read(cap))`.
- Verified: `tests/test_zip_bomb.py::test_oversized_pose_yaml_is_ignored_not_read`
  (tracemalloc peak < 16 MB for a file above the cap, warning logged, result `{}`),
  `::test_oversized_keypoint_schema_json_is_ignored`, and the acceptance case
  `::test_zip_with_oversized_yaml_imports_without_500` — a zip under 2 MB carrying a
  multi-MB `data.yaml` answers **200**, `format=yolo`, `imported_images=1`,
  `unnamed_keypoints=true` (the ignored yaml's names fall back to `kp_N`).

### `P2` — `services/zip_import_service.py:237` — S-3: non-finite `width`/`1e400` skeleton index → 500 after the image commit

- `parse_coco_detailed` validates `width`/`height` with `math.isfinite` and
  `0 < dim <= MAX_SOURCE_DIM` (1 000 000) before any `int()`; bbox and keypoint values are
  finite-checked; `except` tuples gained `OverflowError`. `_clamp01` (194) returns 0.0 for
  non-finite input, `_as_int` (489) catches `OverflowError`, and
  `keypoint_schema_service._skeleton_edges` (148) catches `OverflowError` in the same
  `try` as `TypeError/ValueError`.
- Verified: `tests/test_import_coco_keypoints.py::test_import_skips_non_finite_frame_dimensions`
  (`width=1e400` frame skipped, the good annotation imports, no exception) and
  `::test_import_skips_non_finite_skeleton_indices` (`[[1e400, 2]]` → schema created,
  2 keypoints, both roots).

### `P2` — `services/keypoint_schema_service.py:98` — R-1: `normalize_names` was O(n²)

- Each duplicate now costs O(1) via a `next_suffix` dict (base name → next counter) instead
  of rescanning `used` from 2; the inner `while` only runs on genuine suffix collisions.
- New `MAX_POINTS_PER_CATEGORY = 300` (`:54`, documented in the constant and in ADR §10).
  `normalize_names` stops at the cap; the two slot-indexing call sites
  (`parse_coco_detailed`, `parse_yolo_detailed`) break when `slot >= len(names)`, so a
  capped list can never raise `IndexError`.
- Verified: `tests/test_keypoint_schema_service.py::test_normalize_names_is_linear_on_duplicates`
  (200 000 identical names < 5 s, 300 unique results) and
  `::test_normalize_names_caps_points_per_category`.

### `P2` — `services/zip_import_service.py:390` — R-2: every candidate COCO JSON was decoded 3–4× per import

- `_scan_coco_files(zip_dir) -> (paths, data_by_path)` parses each candidate once;
  `_find_coco_files` is a thin wrapper over it (tests keep their contract),
  `_select_coco_files(paths, data_by_path=None)` reuses the cache, and
  `parse_coco_detailed(json_path, default_label, data=None)` accepts the parsed payload.
  `_process_dataset_zip` scans first, so for `fmt == "coco"` it no longer needs
  `detect_format`'s separate JSON pass (detect_format is only called when the scan found no
  COCO payload).
- Verified: `tests/test_import_coco_keypoints.py::test_import_parses_each_coco_file_once`
  (monkeypatched `_read_coco_json` counter: two files, two calls, one per file).

### `P2` — `services/keypoint_schema_service.py:415` — R-3: concurrent imports collided on `ProjectKeypointSchema.project_id`

- `ensure_project_schema` re-reads the current schema and the row **inside** a per-project
  `threading.Lock` (`_schema_lock`, `:448`), and creates the row through
  `_insert_schema_row` (`:404`) inside `db.begin_nested()`; an `IntegrityError` (another
  writer won the unique constraint) returns `False` and the loop re-reads and re-evaluates
  instead of raising. Second iteration sees the committed row and returns "kept".
- Verified: `tests/test_keypoint_schema_service.py::test_concurrent_schema_creation_leaves_exactly_one_row`
  (two threads, barrier, each with its own session and commit: no errors, exactly one
  `created=True`, one row) and `::test_second_insert_hits_the_unique_constraint_without_raising`
  (the losing INSERT returns `False`, does not raise, one row remains).

### `P3` — `services/keypoint_schema_service.py:283` — `project_has_keypoints` ignored trashed images

- Added `ImageModel.is_deleted.is_(False)` (same filter as `keypoint_counts_by_name`).
- Verified: `tests/test_keypoint_schema_service.py::test_project_has_keypoints_ignores_trashed_images`
  — after soft-deleting the image, `project_has_keypoints` is False and `auto` creates the
  dataset schema.

### `P2` — `services/zip_import_service.py:382` — audit P2-1: variant markers were raw substrings

- `COCO_VARIANT_MARKERS` is now matched against `_`/`-`/`.`-separated tokens of the basename
  (`_COCO_VARIANT_SPLIT`, `_is_variant_coco_file:421`). `occ-filtered` is covered by its
  `filtered` token (documented in the constant).
- Verified: `tests/test_import_coco_keypoints.py::test_variant_markers_match_tokens_not_substrings`
  — `train_holdout.json`, `gold_split.json`, `val_side-only.json`,
  `cluster_selection.json` are **not** variants; `vitpose_train_old`,
  `vitpose_train_occ-filtered`, `train-old`, `split.copy` are; and a selection run keeps
  `train.json` + `train_holdout.json`. Replayed on the real Mendeley archive: selected =
  cluster/test/train/val, skipped = `_occ-filtered`, `_old`, `_side-only`, 1737
  annotations, 193 stems — the brief's acceptance numbers are unchanged.

### `P2` — `docs/adr/0022-dataset-import-keypoints.md` — audit P2-2: two owner decisions were not recorded

- §8 "Имена и ярлыки": `Left hip`/`Right hip` → `hip` (plan §5.10.1/§8.1 over §8.3),
  `L_Eye`/`R_Eye` → `None`, and the `V16.1.0` changelog label with `version.py` /
  `package.json` left at `V16.0.0`.
- §2.1 records the schema permission gate (S-1) — the security report's "ADR says nothing
  about who may trigger a schema write" is closed; §9 records the pose-dataset dedupe
  decision (Round 2 delta); §10 records the read caps and the per-category point cap; §6
  item 1 was rewritten to the token rule (it still described the substring rule).
- Verified: the file contains `hip`, `16.1.0`, `version.py`, `L_Eye` (the audit's membership
  checks now succeed); §2.1 and §9 exist; references list `tests/test_import_schema_permission.py`.

### `P2` — owner decision (brief `## Round 2 delta`) — pHash dedupe dropped pose frames

- `_archive_carries_keypoints` (`services/zip_import_service.py:965`) runs before the image
  loop and returns True for: COCO — any selected file has a category with a non-empty
  `keypoints` list (`_coco_carries_keypoints`); YOLO — `kpt_shape`/`kpt_names`,
  `keypoint_schema.json`, or a `5 + 3N` label line (`_yolo_carries_keypoints`, first 20
  lines of each label file); CVAT — the XML contains `<skeleton>`/`<points>`
  (`_cvat_carries_keypoints`, chunked read). Label Studio, plain images and COCO without
  keypoints keep today's dedupe.
- The image loop skips the duplicate lookup only (`if ph and not keep_pose_frames:`); the
  hash is still computed and stored for the duplicate-groups UI.
- Verified: `tests/test_import_coco_keypoints.py::test_import_keeps_every_pose_frame_despite_phash`
  (three byte-identical frames, one pHash → `imported_images=3`, `skipped_duplicates=0`,
  3 annotations), `::test_import_coco_without_keypoints_still_dedupes` (2 identical → 1
  kept, 1 skipped), `::test_import_photo_archive_keeps_phash_dedupe` (3 identical →
  1 kept, 2 skipped), `tests/test_import_yolo_pose.py::test_yolo_pose_keeps_every_frame_despite_phash`
  (2 identical → 2 imported, 0 skipped). On the real Mendeley archive the detection
  returns True, so acceptance 4 (`194 imported images`) is reachable.

## Findings rejected

### `P2` — `.env:107` — audit P2-3 (`METRICS_AUTH=basic` with empty credentials)

Not a code finding and not in the brief: it is an artifact of `run.py` creating `.env`.
The orchestrator removed it; this worktree has no `.env` (verified), and the full suite ran
without the `/api/metrics` 503s. Nothing to change — `tests/test_health.py` passes in the
run below. No `.env` was created and `.gitignore` was not touched, as instructed.

## Files changed

- `services/zip_import_service.py` — schema-permission flag, byte caps for `data.yaml`/`keypoint_schema.json`, finite-number validation, token variant markers, single-parse COCO scan/select/parse, pose-archive pHash opt-out, `OverflowError` guards.
- `services/keypoint_schema_service.py` — O(1) `normalize_names` + `MAX_POINTS_PER_CATEGORY`, trashed-image filter in `project_has_keypoints`, `OverflowError` in `_skeleton_edges`, per-project lock + nested-insert/`IntegrityError` re-read in `ensure_project_schema`.
- `app.py` — `_can_manage_keypoint_schema` helper, `can_manage_schema` on the delegate and `_finalize_external_import`, and the flag at all nine import call sites.
- `tests/test_import_coco_keypoints.py` — S-1, S-3, R-2, P2-1 and pose-dedupe tests; `_import` helper takes `can_manage_schema` (default True = manager).
- `tests/test_import_yolo_pose.py` — YOLO pose-dedupe test; same `_import` helper change.
- `tests/test_keypoint_schema_service.py` — R-1, R-3 and P3 tests.
- `tests/test_zip_bomb.py` — S-2 cap tests (direct read, `keypoint_schema.json`, endpoint).
- `tests/test_import_cancel_409.py` — the monkeypatched delegate wrapper accepts the new `can_manage_schema` keyword (test purpose and assertions unchanged; it pins the delegate signature, which the contract changed).
- `tests/test_import_schema_permission.py` — new: endpoint-level S-1 reproduction (team mode), plus teardown of its `UserProjectAccess` rows so the shared test DB is not polluted.
- `docs/adr/0022-dataset-import-keypoints.md` — §2.1 permission gate, §8 names/labels/changelog, §9 pose dedupe, §10 read caps, §6 token markers, references.

## Verification

```
& $py -m pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py tests/test_flip_by_names.py tests/test_zip_bomb.py
  → 129 passed in 60.25s (0:01:00)

& $py -m pytest -q -m "not slow and not ml"
  → 905 passed, 1 skipped in 213.27s (0:03:33)
    SKIPPED [1] tests/test_imports.py:76: symlink not supported
    (baseline 885 passed + 20 new tests; no /api/metrics failures — no .env in this worktree)

& $py -m pytest -q tests/test_permissions.py tests/test_route_permissions_16.py tests/test_idor.py tests/test_cvat_real.py tests/test_display_image.py tests/test_smart_import.py tests/test_import_cancel.py tests/test_import_cancel_409.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
  → 69 passed in 18.47s

& $py -m ruff check .
  → All checks passed!            (exit 0)

& $py -m mypy app.py services/ routers/ --ignore-missing-imports
  → Found 93 errors in 14 files (checked 67 source files)   (audit baseline: 93, no new entries)

& $py scripts/check_ui_rules.py
  → emoji 0/0, inline_css 286/300, important_css 64/64, patch_tags 266/267,
    raw_hex_css 48/79, cyrillic_html 0/0, window_globals 513/516,
    main_js_lines 11933/12306 — OK: no UI debt regression.   (exit 0)
    main_js_lines did not grow: 11 933 = preflight.

& $py scripts/check_i18n.py
  → OK: no new untranslated strings (legacy baseline: 0).   (exit 0)

& $py scripts/check_agent_roster.py        (not required this round; ran for the release gate)
  → agent roster: clean (8 agents, 7 subagents).           (exit 0)
```

Extra evidence (read-only, no server):

```
real Mendeley archive replay (extract to a temp dir, JSON only):
  selected: cluster_selection, vitpose_test, vitpose_train, vitpose_val
  skipped : vitpose_train_occ-filtered, vitpose_train_old, vitpose_val_side-only
  per file: pig, 22 names, 22 skeleton edges, 302/323/895/217 anns
  annotations total: 1737; unique stems: 193
  _archive_carries_keypoints("coco", ...) → True  (pHash dedupe disabled for this import)
```

## New risk introduced

- `app.py` grew by 18 lines vs base (`3440 → 3458`; `+24` vs the round-1 tree): the security
  gate needs a permission helper plus one keyword at nine call sites, which the Round 2
  brief mandates. No ratchet measures `app.py`, but it is the one place the "do not grow"
  convention was not held.
- COCO scanning now happens before `detect_format`, so a Label Studio archive decodes each
  JSON one extra time (2 → 3 passes on a format that is not a finding); COCO — the path the
  finding measured — decodes each file exactly once. Deliberate trade-off, recorded here.
- `MAX_POINTS_PER_CATEGORY = 300` silently drops points beyond the 300th of a category
  (no response field reports it); no real dataset comes close (Mendeley: 22).
- `ensure_project_schema` serialises schema creation per project with an in-process lock;
  across processes the unique constraint + `IntegrityError` re-read is the guard (SQLite
  WAL + `busy_timeout=30s` in `database.py` make the loser wait for the winner's commit,
  measured by the concurrency test).
