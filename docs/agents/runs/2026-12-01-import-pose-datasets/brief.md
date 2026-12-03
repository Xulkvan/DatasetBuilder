# import-pose-datasets

- **Id:** 2026-12-01-import-pose-datasets
- **Date:** 2026-12-01
- **Source:** plan `docs/import-pose-datasets-plan.md` §Phase 1 (§0.1 Phase 1, §2, §3 D1–D12, §5.1–§5.17, §8, §9, §11, §12 Phase 1, §14)
- **Class:** planned
- **Split:** parallel — `server` (backend-implementer) and `ui` (frontend-implementer), disjoint paths, contract fixed below
- **Audit plan:** code+visual+security
- **ADR:** required, number `0022` (`docs/adr/0022-dataset-import-keypoints.md` + row in `docs/adr/README.md`)
- **Base commit:** `23fb1e5`
- **Branch / worktree:** `feat/import-pose-datasets` at `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import`

## Goal

A user drops a COCO-keypoints or YOLO-pose dataset zip into a project and gets,
without any external converter:

- boxes and keypoints stored in the 640×640 letterbox space (AGENTS.md §2), so a
  1280×720 frame lands with 640×360 content centred and 140px grey bands;
- a project keypoint schema built from the dataset (names + `parent` derived from
  the COCO `skeleton`), created only when the project has no keypoints yet;
- behavior detection that understands the dataset's keypoint names through
  aliases (`Snout` → `nose`, `Left shoulder` → `withers`, …);
- a pose training dataset with `kpt_shape: [22, 3]` and a real `flip_idx`
  (Left↔Right), plus `kpt_names`/`skeleton` in the exported `data.yaml`.

Phase 1 only. No new endpoints, no modal, no schema format change.

## Non-goals (Phase 2 / Phase 3 — do not touch)

- `POST /api/projects/{id}/import/inspect|commit|cancel`, token store,
  `routers/imports.py`, `schema_policy` parameter, `js/features/import-dataset.js`,
  `showChoice`, `#dialogExtra`, import-result modal, new i18n keys.
- `edges` / `per-point canonical` in `schema_json`, COCO file picker UI,
  orphan-keypoint cleanup action, schema history UI.
- Deleting or renaming existing `Keypoint` rows.
- Changing `letterbox()`, `FIXED_SIZE`, `LETTERBOX_FILL`, `_build_letterbox_meta`,
  the 640 contract, CSP/CSRF/RBAC, or adding a dependency.
- Version bump (`version.py`, `package.json` stay as they are).

## Work items (plan §0.1, Phase 1 — all ten)

1. `services/file_service.py`
   - `letterbox_content_rect(org_w, org_h, size=640) -> tuple[int, int, int, int]`
     returning `(pad_x, pad_y, content_w, content_h)` with exactly the arithmetic
     of `letterbox()` (`content = max(1, round(org * min(size/org_w, size/org_h)))`,
     `pad = (size - content) // 2`). `letterbox()` itself is not edited.
   - `original_norm_to_letterbox(x_norm, y_norm, src_w, src_h, size=640)`.
   - `services/display_image_service.crop_box()` delegates to
     `letterbox_content_rect`; `tests/test_display_image.py` stays green.
2. `_src_w`/`_src_h` on every parsed box: `parse_coco` (from `images[].width/height`)
   and `parse_cvat_xml` (`rec` and `sk_rec`, from the XML `width`/`height`).
   `parse_yolo`/`parse_label_studio` keep no `_src_*`.
3. `_remap_box_to_letterbox(b, src_w, src_h)` in `zip_import_service.py`, applied
   per box in the insertion loop with
   `src_w = int(b.get("_src_w") or im.original_width or im.width or 0)`.
   It remaps `x/y/w/h` **and** every `keypoints[]` entry, clamps to 0..1.
   `src == 640×640` is a no-op. **Never** use `im.original_*` for COCO/CVAT:
   a 640 COCO export re-imported through `original_*` would remap twice.
4. `parse_coco_detailed(json_path, default_label) -> (dict[str, list[dict]], dict)`
   and `parse_coco(...)` kept as a wrapper returning only boxes (app.py:135
   re-exports it). Category meta:
   `{"id", "name", "names", "source_indices", "skeleton", "ann_count"}`.
   - names: strip, collapse spaces, cut to 32 chars with a unique suffix,
     de-duplicate with `_2`/`_3`;
   - placeholder names (`none`, `None`, `""`, `n/a`, `na`, case-insensitive) are
     dropped; `source_indices` keeps the original positions; `skeleton` is
     remapped through `source_indices` to 0-based indices into `names`;
   - `annotations[].keypoints` is read as `[x, y, v]` triplets through
     `source_indices`; `v <= 0` is skipped and the point is not written at all;
     `v >= 1` → `visibility: 1.0`;
   - bbox missing → derive from visible keypoints (min/max); still require a
     non-degenerate box;
   - one schema per project: the dominant category is `name == project.object_class`
     (case-insensitive), else max `ann_count`; boxes of all categories keep the
     project label; other categories' keypoints survive only when their name is
     in the project schema, and are counted as skipped otherwise.
5. Multiple COCO JSONs: `_find_coco_files(zip_dir)` and
   `_select_coco_files(paths) -> (selected, skipped)`. Files are candidates only
   when they parse as a dict with `images` and `annotations` (per-file size cap,
   e.g. 256 MB). Selection:
   - drop names containing `old`, `occ-filtered`, `filtered`, `backup`, `copy`
     (case-insensitive, basename or path);
   - group the rest transitively when the stem overlap is **substantial**:
     `|A ∩ B| / min(|A|, |B|) >= 0.5` (a single shared frame is a leak, not a
     split variant);
   - per group keep the file with most annotations, tie → shortest path, then
     lexicographic order;
   - merge `boxes_by_stem`, then de-duplicate exact boxes per stem on
     `(round(x,6), round(y,6), round(w,6), round(h,6))`.
   Deviation from the plan's literal "any non-empty intersection": measured on
   Mendeley, train∩val is exactly 1 frame, so any-overlap grouping collapses all
   four splits into one and imports 100 frames instead of 194. The 0.5 rule is
   what makes the plan's own acceptance numbers (194 / 1737) true; the deviation
   is recorded in the report and in the ADR.
   `detect_format` stays for cvat/ls/yolo; when `fmt == "coco"` the importer uses
   find+select instead of the single `src`.
6. `services/keypoint_schema_service.py` (new, no FastAPI):
   `normalize_names`, `split_placeholders`, `coco_parents_from_skeleton`,
   `schema_dicts`, `schema_from_coco_category`, `schema_from_yolo`,
   `current_schema_dicts`, `project_has_keypoints`, `keypoint_counts_by_name`,
   `schema_diff`, `ensure_project_schema`, `backup_schema`.
   - `coco_parents_from_skeleton`: 0-based if index 0 occurs, else 1-based;
     drop self-loops/out-of-range; BFS/DFS from the highest-degree node (tie →
     lowest index); cycles close on `visited`; extra components get `parent=None`.
     Every point survives, edges become `N - components`.
   - schema dict shape is unchanged: `{name, label_ru, label_en, parent}`;
     `label_ru = label_en = name` for imported names, `parent` is a name or null.
   - `schema_diff` returns exactly the §5.7.2 keys.
   - `ensure_project_schema(db, project_id, incoming, policy="auto")` returns
     `{"created", "replaced", "backup_path", "points", "diff"}`.
     **Owner invariant overrides §5.7.3's auto branches:** `auto` creates or
     replaces only when the project has **no** keypoints; if the project has any
     `Keypoint` row, `auto` keeps the current schema and only logs the diff.
     `keep` never writes. `replace` writes the dataset schema and calls
     `backup_schema` first (Phase 2 is the only caller; implement and test it).
   - `backup_schema` writes
     `BACKUP_DIR/keypoint_schema_project_<id>_<timestamp>.json` with
     `{schema, replaced_at, reason}`; no backup when the current schema is the
     default 17 (nothing custom is lost). Returns the path or None.
   - No migration: `ProjectKeypointSchema` already exists.
7. Keypoint filter in `_process_dataset_zip` (§5.9): replace
   `if nm in KEYPOINT_VALID` with the project schema names, `seen` set per
   annotation (UniqueConstraint(annotation_id, name)), counters
   `keypoints_imported` / `keypoints_skipped_schema`.
8. YOLO-pose: `_read_pose_yaml(path)` mini-parser (`key: value`, strip `#`,
   `ast.literal_eval` for `[`/`{`/quotes, tolerate junk), reads `kpt_shape`,
   `kpt_names`, `skeleton`, `names`/`nc`; also `keypoint_schema.json` in the zip
   root when present. `parse_yolo_detailed(...) -> (boxes, meta)` parses
   `5 + 3N` columns, `v > 0` only, `v = 0` skipped; `kpt_names` missing →
   `kp_1..kp_N` + `unnamed_keypoints: true`. Keep `parse_yolo` returning the
   same dict it returns today.
9. `services/keypoint_aliases.py` (new, pure):
   `canonical_keypoint_name(name) -> str | None` and
   `canonical_keypoints(keypoints, *, aggregate=True) -> dict[str, tuple[float, float]]`
   following the alias table §5.10.1 and the Left/Right shoulder|flank|hip
   averaging §5.10.2. Wire it into `behavior_service._kp_lookup`,
   `_get_stable_center` and (through `_kp_lookup`) `_behavior_features`.
   `kp_N` maps to `None`; behavior staying `no_visible_keypoints` for `kp_N`
   datasets is expected and documented.
10. `_compute_flip_by_names`: keep `_FL/_FR/_RL/_RR/_L/_R`, add `Left `/`Right `
    anywhere on word boundaries, `l_`/`r_`, `L_`/`R_`, trailing ` left`/` right`,
    `Base left ear` ↔ `Base right ear`. Unmatched → identity. The same helper
    feeds `flip_idx` in `services/export_service.py` and in the legacy writer in
    `app.py` (replace the `list(range(n))` computation; app.py must not grow —
    extract a helper into `export_service` and call it, net line change ≤ 0).
11. Export metadata §5.12: `data.yaml` gains `kpt_names: [...]` and
    `skeleton: [[i+1, j+1], ...]` (1-based) in `export_service.py` and the legacy
    writer. COCO `categories[].skeleton` is **already** written at
    `export_service.py:488/507` — verify, do not duplicate it; only fix if the
    verification shows it missing.
12. UI: one line in `js/main.js` `handleImport` (around line 4806):
    `await loadImages();` → `await loadKeypointSchema(currentProjectId, true); await loadImages();`
    on a single physical line. `js/main.js` line count must not change.
13. Response + log §5.14 (no `schema_policy` in Phase 1): `status`, `format`,
    `imported_images`, `skipped_duplicates`, `failed_images`, `matched_images`,
    `added_annotations`, `unmatched`, `unmatched_count`, `keypoints_imported`,
    `keypoints_skipped_schema`, `schema_created`, `schema_replaced`,
    `schema_points`, `schema_backup`, `coco_files_selected`,
    `coco_files_skipped`, `unnamed_keypoints`. `log_status("success", "import", …)`
    gains points/schema/files. No `print`.
14. Batch/flush: `db.flush()` every 500 annotations (reuse `_chunks`); a single
    `db.commit()` at the end, no per-chunk commit.
15. Tests §5.16 (new files, exact names):
    `tests/test_import_coco_keypoints.py`, `tests/test_import_yolo_pose.py`,
    `tests/test_keypoint_schema_service.py`, `tests/test_behavior_aliases.py`,
    `tests/test_flip_by_names.py`, with the test names listed in §5.16.
    They build synthetic zips/JSON in `tmp_path`; the 258 MB Mendeley archive is
    never a test fixture and is never committed.
16. Docs: `docs/adr/0022-dataset-import-keypoints.md` + row in
    `docs/adr/README.md`; `docs/IMAGE-PIPELINE.md` §"Import coordinate remap"
    (src → 640 letterbox + the invariant); `README.md` import line;
    `js/changelog.js` RU/EN entry (see below).

## Ownership

- `server` — `services/file_service.py` — letterbox helpers
- `server` — `services/display_image_service.py` — `crop_box` delegation
- `server` — `services/zip_import_service.py` — parsers, remap, schema filter, response
- `server` — `services/cvat_service.py` — `_src_w/_src_h`
- `server` — `services/keypoint_schema_service.py` — new
- `server` — `services/keypoint_aliases.py` — new
- `server` — `services/behavior_service.py` — canonical lookup
- `server` — `services/train_service.py` — `_compute_flip_by_names`
- `server` — `services/export_service.py` — yaml names/skeleton, flip helper
- `server` — `app.py` — legacy YOLO writer only, net lines ≤ 0
- `server` — `tests/test_import_coco_keypoints.py`, `tests/test_import_yolo_pose.py`,
  `tests/test_keypoint_schema_service.py`, `tests/test_behavior_aliases.py`,
  `tests/test_flip_by_names.py` — new; any existing test that encodes old
  behavior may be adjusted only with a stated reason
- `server` — `docs/adr/0022-dataset-import-keypoints.md`, `docs/adr/README.md`,
  `docs/IMAGE-PIPELINE.md`, `README.md`
- `ui` — `js/main.js` — one line
- `ui` — `js/changelog.js` — one version entry

No path is shared by both halves.

## Cross-layer contract

- endpoint and method: none added. `POST /api/projects/{id}/import` keeps its
  request shape.
- server behaviour the UI relies on: after a successful import the project schema
  may have changed (created from the dataset), so a cached schema is stale.
- UI obligation: `handleImport` calls `loadKeypointSchema(currentProjectId, true)`
  before `loadImages()`. Existing signature `loadKeypointSchema(projectId = null, force = false)`.
- response shape: the §5.14 fields above (the UI does not read them in Phase 1).
- error codes: unchanged (`400/404/409/413` as today).
- shared constant: none.
- i18n keys: none added. No user-visible string is introduced in Phase 1; the
  unnamed-keypoint warning lives in the response/log only.

## Verified facts

- Mendeley `pig_pose_estimation.zip` — downloaded by the orchestrator from
  https://doi.org/10.17632/sn49zt6jpw.1, 257 682 189 bytes, SHA-256
  `C63EC850B97D5B0F4891D37DAEE0651803C71186B798C71976E0F347B5487A36`
  (matches the Mendeley public API `sha256_hash`). Confidence: verified.
- Archive shape (measured): 214 entries; 7 JSON files; 194 image files with
  **193 unique stems** (one basename duplicated across two directories).
  - `cluster_selection/annotation/cluster_selection.json` — 34 images / 302 anns
  - `vitpose_train_val_test/test/annotation/vitpose_test.json` — 36 / 323
  - `vitpose_train_val_test/training/annotation/vitpose_train.json` — 100 / 895
  - `…/training/annotation/vitpose_train_occ-filtered.json` — 100 / 856
  - `…/training/annotation/vitpose_train_old.json` — 100 / 897
  - `vitpose_train_val_test/validation/annotation/vitpose_val.json` — 24 / 217
  - `…/validation/annotation/vitpose_val_side-only.json` — 18 / 180
  - train∩val = 1 stem, train∩old = 100, train∩occ-filtered = 100,
    val∩side-only = 18. train 895 + val 217 + test 323 + cluster 302 = **1737**.
  - every file: one category `id=5, name="pig"`, 22 keypoints, 22 skeleton edges,
    1-based (edges start at `[1, 2]`), names: Snout, Neck, Base left ear,
    Base right ear, Tip left ear, Tip right ear, Left shoulder, Right shoulder,
    Left elbow, Right elbow, Left hand, Right hand, Left flank, Right flank,
    Left hip, Right hip, Left knee, Right knee, Left foot, Right foot,
    Base tail, Tip tail. Images 1280×720.
  - `vitpose_val_side-only.json` is a variant of val (18/18 stems shared) that
    §5.5's literal rule does not name: it must be dropped by the overlap rule,
    not selected alongside val.
- `services/export_service.py:488/507` already writes COCO `categories[].skeleton`;
  `app.py:2612-2622` and `export_service.py:305-314` write `flip_idx = range(n)`
  (identity) — these are the two flip sites to fix.
- `js/main.js` is 11 933 lines today; `handleImport` is at 4713, `loadImages()` at
  4806; `loadKeypointSchema(projectId = null, force = false)` is at 694.
- `parse_coco`/`parse_yolo` are re-exported by `app.py:135` and used only by
  `_process_dataset_zip`.

## Resolved plan conflicts (orchestrator decisions, do not re-litigate)

- **Skeleton root** = highest-degree point, ties to the lowest index (plan §5.7.1).
  On Mendeley `Neck` is the root. An earlier acceptance example in this brief said
  "Neck parent = Snout" — that was the orchestrator's error, the algorithm wins.
- **`Left hip`/`Right hip` → `hip`** (plan §5.10.1 + §8.1). Plan §8.3's note that
  AP-10K's `L_Hip` means a stifle is a per-dataset exception, not a token rule.
- **`L_Eye`/`R_Eye` → `None`** (plan §8.3): eyes stay in the schema but carry no
  canonical meaning.
- **Variant markers** (`old`, `occ-filtered`, `filtered`, `backup`, `copy`) match
  the **basename**, not the whole path: a directory such as `..._folder` must not
  drop every file beneath it. Tie-break inside a group stays shortest path, then
  lexicographic.

## Acceptance

1. `pytest -q -m "not slow and not ml"` is green.
2. The five new test files exist with the §5.16 test names and pass.
3. Regressions green: `tests/test_cvat_real.py`, `tests/test_display_image.py`,
   `tests/test_smart_import.py`, `tests/test_import_cancel.py`,
   `tests/test_import_cancel_409.py`, `tests/test_zip_bomb.py`,
   `tests/test_ui_rules.py`, `tests/test_design_tokens.py`,
   `tests/test_i18n_contract.py`.
4. Mendeley zip imported into a fresh project (`object_class = pig`) on `:8010`
   without a converter: `format = coco`, **194 imported images** (pHash must not
   drop pose frames — see the Round 2 delta), `added_annotations` 1737 (the one
   frame shared by train and val is de-duplicated exactly),
   `schema_created = true`, `schema_points = 22`, `keypoints_imported` ≈ 38k,
   `coco_files_selected` = train/val/test/cluster, `coco_files_skipped` contains
   `_old`, `_occ-filtered`, `_side-only`.
5. `GET /api/images/{id}/annotations` on a 1280×720 frame returns 22 keypoints
   per instance; box and skeleton sit on the pig, content occupies 640×360 centred
   in the 640×640 asset (light and dark, 1280/1440/1920).
6. `GET /api/projects/{id}/keypoint_schema` shows `source = custom`, 22 points,
   `parent` chain from the COCO skeleton with the **highest-degree** point as the
   root (plan §5.7.1). On Mendeley `Neck` is that root (`parent = null`) and
   `Snout.parent = "Neck"`; edges and point set are complete (`N - components`
   edges, 22 points).
7. `prepare_training_dataset_pose` produces `kpt_shape: [22, 3]`, a `flip_idx`
   that swaps Left/Right (e.g. index of “Left shoulder” ↔ “Right shoulder”) and
   `kpt_names` in `data.yaml`.
8. `predict_behavior_from_keypoints` on a Mendeley-shaped pose returns a
   behaviour, not `no_visible_keypoints` (unit test + a manual check on an
   imported annotation).
9. A COCO zip without keypoints imports boxes only and creates no schema; a
   project that already has keypoints keeps its schema (`schema_created = false`,
   `schema_replaced = false`).
10. CVAT/COCO/YOLO round-trip: exporting a project and re-importing it does not
    move coordinates (640 source → no-op) and keeps 22 points.
11. `python scripts/check_ui_rules.py`: `main_js_lines` ≤ 11 933, no counter above
    preflight. `python scripts/check_i18n.py`: 0.
12. `ruff check .` clean; `mypy app.py services/ routers/ --ignore-missing-imports
    | mypy-baseline filter` shows no new entries.
13. `python scripts/check_agent_roster.py` unchanged and green.
14. ADR 0022 exists with the schema/keep/replace/orphan/backup decision and a
    README row; `docs/IMAGE-PIPELINE.md` documents the import remap.

## Verification commands

Use the project interpreter — the system `python` (3.15) has no FastAPI:

```powershell
$py = "C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe"
& $py -m pytest -q -m "not slow and not ml"
& $py -m pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py tests/test_flip_by_names.py
& $py -m pytest -q tests/test_cvat_real.py tests/test_display_image.py tests/test_smart_import.py tests/test_import_cancel.py tests/test_import_cancel_409.py tests/test_zip_bomb.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
& $py -m ruff check .
& $py -m mypy app.py services/ routers/ --ignore-missing-imports | & $py -m mypy_baseline filter
& $py scripts/check_ui_rules.py
& $py scripts/check_i18n.py
& $py scripts/check_agent_roster.py
```

`npm run typecheck:features` is not required: `js/features/**` and
`js/components/**` do not move in this run (`node_modules` is not present in the
worktree).

## Preflight numbers (orchestrator, base `23fb1e5`, worktree)

| counter | value | baseline |
|---|---|---|
| emoji | 0 | 0 |
| inline_css | 286 | 300 |
| important_css | 64 | 64 |
| patch_tags | 266 | 267 |
| raw_hex_css | 48 | 79 |
| cyrillic_html | 0 | 0 |
| window_globals | 513 | 516 |
| main_js_lines | **11 933** (hard maximum 11 933) | 12 306 |
| check_i18n | 0 | 0 |

## Environment

- Worktree `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import`, branch
  `feat/import-pose-datasets`. The main checkout has another session's untracked
  files; never touch them.
- `:8010` only; `:8000` is the owner's and is never touched. The orchestrator
  starts/restarts `:8010`; children never do.
- Mendeley archive (read-only, outside the repo):
  `%TEMP%\pdb-mendeley\pig_pose_estimation.zip`. The orchestrator runs the
  acceptance import; children do not.
- No ML inference, training or model download by a child. 1–2 epochs of training
  is an owner-approved step the orchestrator runs after the audits.
- Visual states: import result on `:8010`, image with skeleton overlay, light and
  dark, 1280/1440/1920, RU and EN, keyboard-only, `prefers-reduced-motion`.

## Owner decisions already made

- Phase 1 only; Phase 2 and Phase 3 are explicitly out of scope.
- Do not bump `version.py` / `package.json`.
- Work in a separate worktree/branch; do not mix with plan commit `23fb1e5`.
- Do not commit `docs/agents/runs/` or `docs/design/mockups/`.
- Golden contracts win over the plan when they disagree; record the deviation.
- Changelog entry is required; its version label is `V16.1.0` while `version.py`
  stays `V16.0.0` until the owner bumps it (owner kept the two decisions apart).

## Round 2 delta (owner decision + audit findings)

Owner decision 2026-12-01: pHash dedupe must not drop frames of a pose dataset.
Measured on Mendeley: 194 frames → 44 kept at threshold 6 (only 138 unique hashes;
the hash is degenerate on the letterboxed 640 frame, so even threshold 0 keeps
138). Required behaviour: when the archive's annotation files carry keypoints the
importer does not skip images by pHash (`skipped_duplicates = 0` for such an
import). Detection happens before the image loop and must be cheap: COCO — any
selected file has a category with a non-empty `keypoints` list; YOLO —
`kpt_shape`/`keypoint_schema.json` present or a label line with `5 + 3N` columns;
CVAT — the XML contains `<skeleton>` or `<points>`. Photo zips, COCO without
keypoints, Label Studio and plain image archives keep today's dedupe.

The two audit reports (`audit-1.md`, `security-1.md`) are the finding list. P0/P1
are mandatory; the P2 items named in the fixer prompt are in scope because they
live in the same two modules. The `.env` finding (audit-1 P2-3) is an environment
artifact of `run.py` and is already resolved by the orchestrator — not a code fix.

Additional acceptance for this round:

- An annotator (`annotation.write`, no `project.manage`) importing a pose dataset
  gets `schema_created = false`, `schema_replaced = false` and the project schema
  is unchanged; a manager gets the schema as before.
- A `data.yaml` or `keypoint_schema.json` above the byte cap is ignored with a log
  line, not read into memory; a 30 KB zip carrying a 6 MB `data.yaml` must not
  allocate hundreds of MB.
- Non-finite or absurd `width`/`height`/skeleton indices are skipped instead of a
  500, and the parse phase leaves no half-imported project behind.
- Two concurrent pose imports into a keypoint-free project both answer 2xx and
  leave exactly one schema row.
- `app.py` grows by about 18 lines because the S-1 gate has to be decided at the
  route boundary (`can_manage_schema` at the import call sites plus one helper).
  Recorded, authorised exception to "app.py must not grow": the alternative is
  leaving the RBAC bypass open.

## Stop conditions

- A golden contract (§2 AGENTS.md) would have to change.
- The schema format (`{name, label_ru, label_en, parent}`) or a migration would
  have to change.
- A new dependency, a security weakening, or a non-additive migration.
- Anything from Phase 2/3, a new endpoint, or a new i18n key.
- `main_js_lines` would grow.
- A child needs a file the other half owns.
- The Mendeley import yields fewer than 190 images, 0 keypoints, or
  `coco_files_selected` that includes a variant file — stop and report, do not
  "fix" by widening the heuristic silently.
