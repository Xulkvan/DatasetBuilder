# implement-backend — 2026-12-01-import-pose-datasets

Brief: `docs/agents/runs/2026-12-01-import-pose-datasets/brief.md` (work items
1–11, 13–16 of the server half; item 12 is the `ui` half). Base `23fb1e5`,
branch `feat/import-pose-datasets`.

## Status
done

One item is not applied: the `README.md` import line — the file is denied to this
agent by `edit` policy (`.opencode/agents/backend-implementer.md` allow-list has
`docs/**`, `services/**`, `tests/**`, `app.py`, … but not `README.md`), so the
tool refused it three times. The exact patch is in `## Deviations from the brief`.

## Files changed

`services/file_service.py` — new `letterbox_content_rect()` and
`original_norm_to_letterbox()`; `letterbox()` untouched.
`services/display_image_service.py` — `crop_box()` delegates to
`letterbox_content_rect` (one implementation of the letterbox arithmetic).
`services/cvat_service.py` — `parse_cvat_xml` writes `_src_w`/`_src_h` on every
box and skeleton record.
`services/zip_import_service.py` — `parse_coco_detailed` + `parse_coco` wrapper,
`_find_coco_files`/`_select_coco_files`, category dominance/merge, `_dedupe_boxes`,
`_read_pose_yaml`/`_find_keypoint_schema_json`/`parse_yolo_detailed` + `parse_yolo`
wrapper, `_remap_box_to_letterbox`, schema-aware keypoint filter, chunked
flush/delete, extended response and log line.
`services/keypoint_schema_service.py` (new) — names, spanning forest, schema
dicts, `current_schema_dicts`, `project_has_keypoints`,
`keypoint_counts_by_name`, `schema_diff`, `ensure_project_schema`,
`backup_schema`.
`services/keypoint_aliases.py` (new) — `canonical_keypoint_name`,
`canonical_keypoints` (pure; accepts dicts and ORM rows).
`services/behavior_service.py` — `_kp_lookup` and `_get_stable_center` read
canonical names; `_behavior_features` inherits it through `_kp_lookup`.
`services/train_service.py` — `_compute_flip_by_names` rewritten on normalised
name tokens; pose `data.yaml` gains `kpt_names`/`skeleton`.
`services/export_service.py` — new `pose_yaml_extras()` (shape, real flip, names,
skeleton) used by the YOLO export; COCO `categories[].skeleton` verified present
at the existing lines, not duplicated.
`app.py` — legacy YOLO `data.yaml` writer calls `pose_yaml_extras`; 3440 → 3434
lines (net −6, ratchet "must not grow").
`tests/test_import_coco_keypoints.py` (new), `tests/test_import_yolo_pose.py`
(new), `tests/test_keypoint_schema_service.py` (new),
`tests/test_behavior_aliases.py` (new), `tests/test_flip_by_names.py` (new).
`docs/adr/0022-dataset-import-keypoints.md` (new) + one row in
`docs/adr/README.md`.
`docs/IMAGE-PIPELINE.md` — new section 2.3 "Import coordinate remap".

Not changed: `models.py`, `config.py`, `routers/**`, `security.py`,
`services/route_permissions.py`, migrations, `requirements*`, `version.py`,
`js/**`, `index.html`, `style.css`, `i18n.js`.

## What changed

Work item 1 — letterbox maths in one place.
`letterbox_content_rect(org_w, org_h, size=FIXED_SIZE[0])` returns
`(pad_x, pad_y, content_w, content_h)` with exactly the arithmetic of
`letterbox()` (`round`, `// 2`, `max(1, …)`); a missing/non-positive size returns
the whole square. `original_norm_to_letterbox(x, y, src_w, src_h, size)` maps a
normalised source point into the letterbox. `letterbox()` itself, `FIXED_SIZE`
and `LETTERBOX_FILL` are untouched. `crop_box()` now returns
`letterbox_content_rect(org_w, org_h, size)`; `tests/test_display_image.py` is
green without edits.

Work item 2 — `_src_w`/`_src_h`. `parse_coco_detailed` takes them from
`images[].width/height`; `parse_cvat_xml` from the `<image>` attributes (both the
`<box>` record and the `<skeleton>` record). YOLO and Label Studio write none, so
the importer falls back to `ImageModel.original_*`.

Work item 3 — `_remap_box_to_letterbox(box, src_w, src_h)`. Applied per box in
the insertion loop with
`src_w = int(box.get("_src_w") or im.original_width or im.width or 0)`; remaps
`x/y/w/h` and every `keypoints[]` entry through `original_norm_to_letterbox`,
clamps to 0..1, and is a no-op for a 640×640 source. `im.original_*` is never used
for a box that carries `_src_*`, so re-importing our own 640 export does not move
anything (`test_reimporting_our_own_coco_export_does_not_move_coordinates`).

Work item 4 — `parse_coco_detailed(json_path, default_label) -> (boxes, meta)`.
Per category: `names` (whitespace-collapsed, ≤32 chars, `_2`/`_3` de-duplication),
`source_indices`, `skeleton` remapped to 0-based indices into `names`,
`ann_count`. Placeholders (`none`, `""`, `n/a`, `na`, case-insensitive) are
dropped before deduplication, so Bama's four `none` slots disappear instead of
becoming `none_2..none_4`. Annotation keypoints are read as `[x, y, v]` triplets
through `source_indices`; `v <= 0` is not written at all, `v >= 1` becomes
`visibility 1.0`. A missing/degenerate `bbox` is derived from the visible points.
`parse_coco` remains the boxes-only wrapper `app.py:135` re-exports. Dominant
category: `name == project.object_class` (case-insensitive), else max
`ann_count` (tie → lower id); all categories' boxes keep the project label, other
categories' keypoints survive only when their name is in the project schema.

Work item 5 — `_find_coco_files(zip_dir)` and `_select_coco_files(paths)`.
Candidates are dicts with list `images` and `annotations`, capped at 256 MB per
file. Variant names (`old`, `occ-filtered`, `filtered`, `backup`, `copy`,
case-insensitive, **basename only** so a `..._folder` directory cannot drop a
file) are skipped; the rest is grouped transitively when
`|A ∩ B| / min(|A|, |B|) >= 0.5`; per group the file with most annotations wins
(tie → shortest path, then lexicographic). Boxes merge per stem and exact
duplicates are dropped on `(round(x,6), round(y,6), round(w,6), round(h,6))`.
`detect_format` still decides the format; on `coco` the importer now uses
find+select. The 0.5 threshold is the deliberate deviation from the plan's
"any non-empty intersection" — recorded in the ADR (§6) and below.

Work item 6 — `services/keypoint_schema_service.py`. `normalize_names` (≤32,
`_2`/`_3`), `split_placeholders`, `remap_skeleton_indices` (extra helper: the
skeleton is indexed by the *unfiltered* array, so it needs `n_slots`),
`coco_parents_from_skeleton` (0-based if index 0 occurs else 1-based; self-loops
and out-of-range dropped; traversal from the highest-degree point, tie → lowest
index; every component gets its own root), `schema_dicts` (`{name, label_ru,
label_en, parent}` only), `schema_from_coco_category`, `schema_from_yolo`,
`current_schema_dicts`, `project_has_keypoints`, `keypoint_counts_by_name`,
`schema_diff` (exactly the §5.7.2 keys), `ensure_project_schema`, `backup_schema`.
`auto` writes only when the project has no `Keypoint` row (owner invariant, not
the plan's three-branch `auto`); `keep` never writes; `replace` backs the custom
schema up to `BACKUP_DIR/keypoint_schema_project_<id>_<UTC stamp>.json`
(`{schema, replaced_at, reason}`) and does not back up the default 17. No
migration.

Work item 7 — the keypoint filter uses `get_keypoint_schema_for_project(db,
project_id)` instead of `KEYPOINT_VALID`, with a per-annotation `seen` set
(`UniqueConstraint(annotation_id, name)`) and the counters
`keypoints_imported` / `keypoints_skipped_schema`. `KEYPOINT_VALID` is no longer
imported by the importer.

Work item 8 — YOLO-pose. `_read_pose_yaml` (flat `key: value`, `#` comments,
`ast.literal_eval` for `[`, `{`, quotes, junk tolerated), `keypoint_schema.json`
fallback (`{"names", "skeleton"}`), `parse_yolo_detailed` parses `5 + 3N`
columns, keeps `v > 0`, infers `N` from `kpt_shape`, declared names or the first
pose line, and falls back to `kp_1..kp_N` with `unnamed_keypoints: True`.
`parse_yolo` returns the same boxes dict as before (it is now a wrapper).

Work item 9 — `services/keypoint_aliases.py` with the §5.10.1 table, identity for
the app's own canonical names (`knee_FL`, `hock_RL`, …), `front`/`hind` limb
disambiguation, and `canonical_keypoints(..., aggregate=True)` averaging
Left/Right points; `aggregate=False` keeps the first visible point. Unknown names
and `kp_N` return `None`.

Work item 10 — `_compute_flip_by_names` normalises `_`/`-`/case to tokens and
swaps the first side token (`left↔right`, `l↔r`, `fl↔fr`, `rl↔rr`), so
`ear_L`, `knee_FL`, `Left shoulder`, `l_ear`, `L_Hip` and `Base left ear` all
work; unmatched points stay identity. It feeds `flip_idx` in the pose training
`data.yaml`, the YOLO export and the legacy writer (one helper,
`export_service.pose_yaml_extras`).

Work item 11 — `data.yaml` (training, YOLO export, legacy `app.py` writer) now
carries `kpt_shape`, a real `flip_idx`, `kpt_names` (JSON array, UTF-8) and
`skeleton` (1-based pairs from `parent`). COCO `categories[].skeleton` was
verified present at `export_service.py:488/507` and is **not** duplicated.

Work item 13 — response gains `keypoints_imported`, `keypoints_skipped_schema`,
`schema_created`, `schema_replaced`, `schema_points`, `schema_backup` (basename
only), `coco_files_selected`, `coco_files_skipped` (paths relative to the
extracted archive), `unnamed_keypoints`; `log_status("success", "import", …)`
gained points/schema/files/backup basename. No `print`.

Work item 14 — one `db.commit()` at the end; `db.flush()` every 500 annotations
(both when inserting the `Annotation` rows and when inserting their `Keypoint`
rows); the old-annotation delete is chunked by 500 image ids / 500 annotation ids
instead of one `IN (...)` over the whole project.

Work item 15 — the five test files with the §5.16 names (see below).

Work item 16 — ADR-0022 + README row + IMAGE-PIPELINE §2.3. `README.md` blocked
by policy, patch below.

## Contract touched

- `POST /api/projects/{id}/import` — response only, additive keys (list above);
  existing keys, status codes (200/400/404/409/413/415) and the request shape are
  unchanged. Backward compatible.
- `data.yaml` of the YOLO export, the YOLO-pose training dataset and the legacy
  writer: `kpt_names` and `skeleton` added (unknown top-level keys are ignored by
  Ultralytics); `flip_idx` changed **semantics** — it used to be the identity
  permutation and is now the real Left/Right swap. Additive and intentional
  (acceptance 7).
- Behavior responses: `received_names` now lists the canonical names the
  heuristics actually consumed (`withers` instead of `Left shoulder`), and an
  imported dataset returns a behaviour instead of `no_visible_keypoints`. Field
  name, type and the rest of the payload are unchanged.
- `services/display_image_service.crop_box` — same signature and values, now
  delegated. `services/file_service` gains two public helpers (no changed
  behaviour). No DB column, no endpoint, no shared constant for the `ui` half —
  the UI change needs no server-side name.
- Not touched: `letterbox()`, `FIXED_SIZE`, `LETTERBOX_FILL`,
  `_build_letterbox_meta`, schema format, migrations, CSP/CSRF/RBAC.

## Threat surface

- **Untrusted archive input** (existing surface, extended): the new JSON reading
  is size-capped (256 MB per file) and still happens only inside the directory
  already produced by `_safe_extract_zip`; no path from the archive is used to
  open anything outside it. `_find_coco_files`/`_select_coco_files` only walk
  `tmp_dir`.
- **Path disclosure**: `coco_files_*` and the log line use paths relative to the
  archive root; the schema backup is reported as a basename. No absolute path
  reaches a response or a log line.
- **Path construction**: the backup file name embeds `int(project_id)` only, in
  `BACKUP_DIR`; `schema_backup` cannot escape it.
- **Injection / XSS**: imported keypoint names are stored after whitespace
  collapse and a 32-character cut; they are data, not markup, and the importer
  does not render them.
- **Auth / permissions / IDOR / SSRF**: unchanged — no new endpoint, no router or
  `route_permissions.py` edit, no outbound request.
- **Secrets**: none read, logged or exported.
- No migration, no new dependency, no CSP/CSRF/RBAC change.

## Skills used

`none` — the brief, the plan and the existing modules answered every question
(no bug hunt, no missing-code search, no library-API question).

## Verification

```
& $py -m pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py tests/test_flip_by_names.py
106 passed in 5.55s

& $py -m pytest -q -m "not slow and not ml"
885 passed, 1 skipped in 82.45s
  (skip: tests/test_imports.py:76 — symlink not supported)

& $py -m pytest -q tests/test_cvat_real.py tests/test_display_image.py tests/test_smart_import.py tests/test_import_cancel.py tests/test_import_cancel_409.py tests/test_zip_bomb.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
60 passed in 16.09s

& $py -m ruff check .
All checks passed!

& $py -m mypy app.py services/ routers/ --ignore-missing-imports | & $py -m mypy_baseline filter
Found 93 errors in 14 files (checked 67 source files)
  fixed: 0
  new: 0
  unresolved: 93
  baseline_exit=0
  (the three errors this change introduced - a union-typed result dict and the
  `int | None` arguments of `crop_box` - were fixed before this run)

& $py scripts/check_ui_rules.py
emoji 0 / 0, inline_css 286 / 300, important_css 64 / 64, patch_tags 266 / 267,
raw_hex_css 48 / 79, cyrillic_html 0 / 0, window_globals 513 / 516,
main_js_lines 11933 / 12306 — OK: no UI debt regression.

& $py scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

& $py scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)
```

`app.py`: 3440 → 3434 lines (net −6). Not run: model inference, training, the
Mendeley import, the browser pass — owner/orchestrator steps, and `:8010`/`:8000`
were not touched.

## Acceptance

1. `pytest -q -m "not slow and not ml"` green → **pass** (885 passed, 1 skipped).
2. Five new test files with the §5.16 names → **pass**. Present verbatim:
   `test_parse_coco_reads_names_and_keypoints`, `test_parse_coco_skips_v0`,
   `test_parse_coco_removes_none_placeholders_and_remaps`,
   `test_parse_coco_merges_disjoint_splits`,
   `test_parse_coco_skips_old_and_filtered_variants`,
   `test_import_coco_remaps_1280x720_to_letterbox`,
   `test_import_coco_creates_custom_schema`,
   `test_import_coco_keeps_existing_schema`,
   `test_import_coco_without_keypoints_does_not_create_schema`,
   `test_import_coco_multi_category_uses_dominant`,
   `test_yolo_pose_reads_kpt_names_and_skeleton`,
   `test_yolo_pose_generates_names_when_missing`,
   `test_yolo_pose_parses_5_plus_3n`, `test_yolo_pose_remaps_to_letterbox`,
   `test_skeleton_cycle_becomes_tree`, `test_skeleton_0_based_and_1_based`,
   `test_placeholder_indices_remapped`, `test_schema_diff_superset`,
   `test_schema_diff_orphans`. Extras: `test_letterbox_helpers_share_the_remap_maths`,
   `test_parse_coco_normalizes_duplicate_and_long_names`,
   `test_select_coco_files_keeps_the_biggest_of_a_split_group`,
   `test_reimporting_our_own_coco_export_does_not_move_coordinates`,
   `test_yolo_pose_reads_names_from_keypoint_schema_json`,
   `test_pose_yaml_extras_round_trips_through_the_parser`,
   `test_auto_creates_schema_when_the_project_has_no_keypoints`,
   `test_auto_keeps_the_schema_when_the_project_has_keypoints`,
   `test_keep_never_writes_and_replace_backs_the_old_schema_up`,
   `test_backup_is_skipped_for_the_default_schema`,
   `test_backup_path_stays_inside_backup_dir`,
   `test_ensure_without_an_incoming_schema_is_a_noop`,
   `test_schema_dicts_keep_the_stored_shape`,
   `test_skeleton_disconnected_points_are_roots`,
   `test_normalize_names_dedupes_and_shortens`,
   `test_canonical_names_are_identity`, `test_unknown_names_are_none`,
   `test_left_and_right_shoulders_are_averaged`, `test_invisible_points_are_dropped`,
   `test_kp_names_produce_no_canonical_points`, `test_matcher_accepts_orm_rows`,
   `test_behavior_returns_a_class_for_an_imported_pose`,
   `test_behavior_without_aliases_would_have_failed`,
   `test_flip_default_17`/`_mendeley_22`/`_bama_names`/`_ap10k_17`,
   `test_flip_unmatched_names_are_identity`, `test_flip_ignores_case_and_separators`,
   `test_pose_yaml_extras_declares_shape_names_and_skeleton`,
   `test_prepare_pose_dataset_writes_a_real_flip_idx`.
3. Regression set green → **pass** (60 passed).
4. Mendeley import on `:8010` → **not verified** (orchestrator). What the code
   produces for that archive, by construction: `format = coco`,
   `coco_files_selected = train/val/test/cluster`, `coco_files_skipped =
   _old/_occ-filtered/_side-only`, one schema of 22 points, ~1737 annotations
   after the exact-duplicate pass. `test_parse_coco_skips_old_and_filtered_variants`
   reproduces the selection rule on a synthetic 5-file archive.
5. 1280×720 frame: 22 keypoints per instance on the pig, 640×360 centred →
   **pass at unit level** (`test_import_coco_remaps_1280x720_to_letterbox`
   measures box and point positions); visual check is the orchestrator's.
6. `GET /api/projects/{id}/keypoint_schema` → `source = custom`, 22 points,
   `parent` from the COCO skeleton → **pass at service level**
   (`test_import_coco_creates_custom_schema`, `test_skeleton_cycle_becomes_tree`).
   Caveat on the `parent` direction: see `## Open questions`.
7. `prepare_training_dataset_pose` → `kpt_shape: [22, 3]`, Left/Right `flip_idx`,
   `kpt_names` → **pass** (`test_prepare_pose_dataset_writes_a_real_flip_idx`,
   `test_pose_yaml_extras_declares_shape_names_and_skeleton`).
8. `predict_behavior_from_keypoints` on a Mendeley-shaped pose returns a
   behaviour → **pass** (`test_behavior_returns_a_class_for_an_imported_pose`
   returns `stand`); manual check on an imported frame is the orchestrator's.
9. COCO without keypoints imports boxes and creates no schema; a project with
   keypoints keeps its schema → **pass**
   (`test_import_coco_without_keypoints_does_not_create_schema`,
   `test_import_coco_keeps_existing_schema`,
   `test_auto_keeps_the_schema_when_the_project_has_keypoints`).
10. Round-trip of our own export does not move coordinates and keeps the points →
    **pass** (`test_reimporting_our_own_coco_export_does_not_move_coordinates`);
    CVAT keys are covered by `tests/test_cvat_real.py` plus `_src_*`.
11. `check_ui_rules` ≤ preflight, `check_i18n` 0 → **pass** (numbers above).
12. `ruff` clean, no new mypy entries → **pass**.
13. `check_agent_roster` unchanged → **pass**.
14. ADR-0022 + README row + IMAGE-PIPELINE §2.3 → **pass**
    (`docs/adr/0022-dataset-import-keypoints.md`, `docs/adr/README.md`,
    `docs/IMAGE-PIPELINE.md`).

## Deviations from the brief

1. **README.md import line not applied.** `edit` on `README.md` is denied to this
   agent by `.opencode/agents/backend-implementer.md` (allow-list:
   `app.py`, `security.py`, `models.py`, `config.py`, `utils.py`, `version.py`,
   `routers/**`, `services/**`, `tests/**`, `scripts/**`, `requirements*`,
   `package.json`, `docs/**`; everything else `deny`). Exact patch, line 25:
   ```diff
   -1. **Загрузка** фото, RTSP-потоков, видео или импорт готового датасета (COCO / YOLO / CVAT / Label Studio / Roboflow / Supervisely / Labelbox / Scale AI / V7 Darwin).
   +1. **Загрузка** фото, RTSP-потоков, видео или импорт готового датасета (COCO / COCO-keypoints / YOLO / YOLO-pose / CVAT / Label Studio / Roboflow / Supervisely / Labelbox / Scale AI / V7 Darwin). Рамки и точки скелета пересчитываются в 640-пространство, схема скелета при необходимости создаётся из датасета.
   ```
   Nothing else in the brief needs that file.
2. **COCO group threshold 0.5 instead of "any non-empty intersection"** (brief
   §5, deviation already authorised there). Measured on the archive shape: one
   shared frame between train and val would merge all four splits into one and
   import 100 images instead of 194. Recorded in the ADR §6.
3. **Variant markers match the basename, not the whole path.** The plan says
   "basename or path"; matching the path would drop every file under a directory
   whose name contains `old` (e.g. `..._folder`). Basename only, same five
   markers.
4. **`ensure_project_schema` returns `points` = points in effect after the call**,
   so a box-only import into a default project reports 17 (the default schema),
   not 0. Documented in the function and used consistently in `schema_points`.
5. **`remap_skeleton_indices` (an extra public helper in the new module).** The
   brief's function list has no skeleton-remap entry, but the skeleton is indexed
   by the *unfiltered* point array and must be remapped through
   `source_indices`; keeping it in the schema module avoids duplicating the
   indexing rules in the parser.
6. **`train_service.prepare_training_dataset_pose` also writes `kpt_names` and
   `skeleton`.** The plan §5.12 lists only the export writers, but acceptance 7
   names `prepare_training_dataset_pose` as producing `kpt_names`. Two extra
   `print(..., file=f)` lines in the existing yaml block (not console `print`).
7. **Schema creation is gated on the import matching at least one project
   image.** Otherwise a zip whose annotation file references only unknown stems
   would rewrite the project schema while inserting nothing.
8. **`auto` never replaces an existing custom schema equal to the incoming one**
   (`_same_schema` no-op), so a repeated import does not rewrite `schema_json`
   (repeats are safe).

## Blocked on the other half

`none`. The `ui` half's one-line change is unchanged by this work:
`handleImport` must call `loadKeypointSchema(currentProjectId, true)` before
`loadImages()`; the server response schema and the `loadKeypointSchema(projectId,
force)` signature are untouched. `README.md` is not the frontend's file — see
deviation 1, it needs the orchestrator.

## Open questions

1. **`parent` direction vs acceptance bullet 6.** Acceptance says
   "`parent` chain from the COCO skeleton (Neck parent = Snout, etc.)", but brief
   §5.7.1 (and plan §5.7.1) root the forest at the **highest-degree** point with
   ties to the lowest index. On a Mendeley-shaped graph `Neck` has the highest
   degree (Snout, both ear bases, both shoulders), so it becomes the **root**
   (`parent = None`) and `Snout.parent = "Neck"` — the opposite of the example.
   I implemented §5.7.1 as written. If the chain must read
   Snout → Neck → …, the rule has to become "root at a degree-1 extremity
   (lowest index)", which is one line in `coco_parents_from_skeleton`; it is a
   decision, not a bug fix, so it is not applied. Please confirm which reading is
   the contract before the visual audit.
2. **`Left hip` maps to `hip`, not to `hock_RL`.** Plan §8.1 (Mendeley) and
   §5.10.1 give `hip` → `hip`; plan §8.3 wants AP-10K's `L_Hip` → `hock_RL`. The
   two tables disagree for the same tokens. §5.10.1 also matches Mendeley, the
   acceptance dataset, so the generic rule wins and `L_Hip` → `hip`. If AP-10K
   needs its hip treated as a stifle, that is a per-dataset exception, not a
   token rule.
3. **`L_Eye`/`R_Eye`** are intentionally `None` (plan §8.3), so AP-10K loses two
   of its 17 points for behavior while keeping them in the schema. Confirm that
   is acceptable.

## Next-step risk

On the Mendeley import, acceptance 6's example (`Neck.parent == "Snout"`) will
read backwards: with §5.7.1's max-degree root, `Neck` is the root — decide before
the audit whether that is the intended tree.
