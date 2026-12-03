# audit-2 — 2026-12-01-import-pose-datasets

- **Round:** 2 (code audit, after `fix-1`)
- **Contract:** `docs/agents/runs/2026-12-01-import-pose-datasets/brief.md` (all 408 lines,
  including `## Round 2 delta`)
- **Inputs read:** `audit-1.md` (my round-1 report), `fix-1.md`, `security-1.md`,
  `AGENTS.md`, ADR-0022, the whole `git diff`, and the changed modules read in full
  (`services/zip_import_service.py` 1 380 lines, `services/keypoint_schema_service.py`
  485, `services/keypoint_aliases.py` 152, `services/cvat_service.py`, `services/file_service.py`,
  `services/export_service.py`, `services/train_service.py`, `services/behavior_service.py`,
  `app.py`, the six new/changed test files, `js/main.js`, `js/changelog.js`)
- **Base:** `23fb1e5`, uncommitted working tree on `feat/import-pose-datasets`
- **Interpreter:** `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- No server was started; `:8010` and `:8000` were not touched. No product file was edited.

## Verdict

`FAIL`

One `P1`: the S-3 fix covers COCO but not the CVAT path, and the brief's Round 2
acceptance ("non-finite or absurd `width`/`height` … are skipped instead of a 500, and the
parse phase leaves no half-imported project behind") still fails there — reproduced
end-to-end: `OverflowError` out of `_process_dataset_zip`, `images=1 annotations=0`.
Everything else in my area is closed, including both round-1 P2s and the S-1/S-2 fixes.
One new `P2` (COCO payloads are now retained for the whole import) and five round-1 `P3`s
left open. The ratchet, i18n, ruff, mypy, roster and the full suite are green.

## Tree-SHA256

```
sha256:e8f32873616d6755a42e11b77605ba8e6280e121a9e7cee62adaeeda72cbb387
```

(`& $py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`;
matches the hash the orchestrator named. Re-run after writing this report: identical — the
report lives under the excluded path.)

## Acceptance re-check

Brief acceptance (1–14), re-verified on this tree:

1. **`pytest -q -m "not slow and not ml"` green** — **pass**: `905 passed, 1 skipped in 257.21s`
   (skip: `tests/test_imports.py:76`, symlink). No `/api/metrics` 503s: the worktree has no
   `.env` (`Test-Path .env` → absent), so round-1 P2-3 is gone.
2. **Five new test files with the §5.16 names** — **pass**: still present, plus a sixth
   (`tests/test_import_schema_permission.py`); `123 passed in 29.23s` for the six files.
3. **Regression set green** — **pass**: 104 passed in 64.52s (9 brief files + `test_zip_bomb`,
   `test_health`, `test_shell_release_contract`).
4. **Mendeley import 194/1737/22/schema** — **not verifiable by code audit** (orchestrator owns
   the `:8010` import). Replayed read-only on the real archive (SHA-256 matches the brief):
   selected = cluster/test/train/val, skipped = `_occ-filtered`/`_old`/`_side-only`,
   `1737` annotations, `193` stems, `_archive_carries_keypoints → True` (so pHash keeps all
   194 frames). Numbers unchanged by the fix.
5. **22 keypoints on a 1280×720 frame, content 640×360 centred, light/dark/3 widths** —
   **pass at unit level, rendering not verifiable by code audit** (`visual-auditor`).
6. **Schema `source = custom`, 22 points, highest-degree root** — **pass at service level**
   (round-1 evidence unchanged; the code path is untouched by the fix).
7. **`kpt_shape [22,3]`, real `flip_idx`, `kpt_names`** — **pass** (`test_import_yolo_pose`
   round-trip + `_compute_flip_by_names` tests still green).
8. **Behavior on a Mendeley-shaped pose** — **pass at unit level** (`test_behavior_returns_a_class_for_an_imported_pose`);
   the manual check on an imported annotation is the orchestrator's.
9. **COCO without keypoints → no schema; existing schema kept** — **pass**
   (`test_import_coco_without_keypoints_does_not_create_schema`,
   `test_import_coco_keeps_existing_schema`).
10. **CVAT/COCO/YOLO round-trip does not move coordinates** — **pass**
    (`test_reimporting_our_own_coco_export_does_not_move_coordinates`).
11. **`check_ui_rules` ≤ preflight, `check_i18n` 0** — **pass**, see "Checks I ran".
12. **ruff clean, no new mypy entries** — **pass**: `All checks passed!`;
    `fixed: 0, new: 0, unresolved: 93`.
13. **`check_agent_roster.py` green** — **pass**: `agent roster: clean (8 agents, 7 subagents)`.
14. **ADR-0022 + README row + IMAGE-PIPELINE** — **pass**, and the round-1 content gap is closed
    (§8 names/labels/changelog, §2.1 permission gate, §9 dedupe, §10 caps).

Round 2 delta — "Additional acceptance for this round":

- **Annotator (`annotation.write`, no `project.manage`) gets `schema_created=false`,
  `schema_replaced=false`, schema unchanged; a manager gets the schema** — **pass**.
  `_can_manage_keypoint_schema` (app.py:155) mirrors `require_permission` (local → True,
  else `project.manage` in `ROLE_PERMISSIONS`), all nine import call sites pass it
  (2154, 2204, 2251, 2283, 2295, 2382, 2475, 2515, 2564) and `_finalize_external_import`
  forwards it; `_process_dataset_zip(..., can_manage_schema=False)` defaults safe.
  `tests/test_import_schema_permission.py` reproduces the audit scenario end-to-end
  (annotator `PUT` 403, same mutation via `POST import` 200 with `created/replaced=false`,
  `keypoints_imported=0`, `keypoints_skipped_schema=3`, manager's six points intact) and
  `test_manager_import_still_creates_the_schema` keeps the old behaviour.
- **A `data.yaml`/`keypoint_schema.json` above the cap is ignored with a log line, not read;
  a small zip with a 6 MB yaml must not allocate hundreds of MB** — **pass**. `getsize`
  guard before `open`, bounded `readline(MAX_POSE_YAML_BYTES)` loop with a byte budget,
  `json.loads(handle.read(cap))`; `tests/test_zip_bomb.py` pins `tracemalloc peak < 16 MB`
  and the endpoint answers 200 with `unnamed_keypoints=true`.
- **Non-finite / absurd `width`/`height`/skeleton indices skipped instead of a 500, no
  half-imported project** — **fail for CVAT** (COCO half passes). See P1 below.
- **Two concurrent pose imports into a keypoint-free project → both 2xx, exactly one schema
  row** — **pass at service level** (`test_concurrent_schema_creation_leaves_exactly_one_row`,
  `test_second_insert_hits_the_unique_constraint_without_raising`); the HTTP-level variant is
  **not verifiable by code audit** — no server may be started by me, and it is the
  orchestrator's e2e step.
- **`app.py` grows ~18 lines, recorded exception; nothing else in `app.py` moved** — **pass**:
  base `3440` → `3458` (`+18`), diff is exactly the delegate keyword, the helper, the nine
  call sites, and the net −6 round-1 legacy-YOLO-writer block.

## Findings

### P1

- **P1 — `services/cvat_service.py:122` (`parse_cvat_xml`) — `src_w, src_h = int(iw), int(ih)`
  raises `OverflowError`/`ValueError` on a non-finite `<image width>`; the import answers 500
  *after* its images were committed, so S-3 is closed for COCO only.**
  Why it matters: the Round 2 delta makes "non-finite or absurd `width`/`height` … skipped
  instead of a 500, and the parse phase leaves no half-imported project behind" an acceptance
  criterion, and `fix-1` claims S-3 closed. `float("1e400")` is `inf`, `float("nan")` is `nan`;
  both pass the existing `iw <= 0` guard (weights, not a `math.isfinite` check) and then hit the
  new `int()`. The parse phase runs after `db.commit()` of the image loop
  (`zip_import_service.py:1202` → `1242-1244`), so the user gets a 500 for an archive whose
  images are already in the project — exactly the partial state security-1 S-3 named.
  Note the `int(iw)` line is new in this run (base `23fb1e5` has no `int()` in that function),
  so this is a regression introduced by the `_src_*` work, not inherited debt.
  Correct fix: keep the comment, replace the conversion with the same validation
  `parse_coco_detailed` uses — `math.isfinite(iw) and math.isfinite(ih) and 0 < iw <= MAX_SOURCE_DIM
  and 0 < ih <= MAX_SOURCE_DIM` → `continue` otherwise (a CVAT frame with a junk `width` cannot
  be remapped, so skipping the `<image>` is right). Reuse `MAX_SOURCE_DIM` rather than a second
  constant, and add a `tests/test_import_coco_keypoints.py`-style case plus a CVAT twin in
  `tests/test_cvat_real.py`.
  Evidence:
  ```
  parse_cvat_xml(width="1e400") → RAISED OverflowError cannot convert float infinity to integer
  parse_cvat_xml(width="nan")   → RAISED ValueError cannot convert float NaN to integer
  end-to-end _process_dataset_zip(cvat.zip, width="1e400"):
      RAISED OverflowError cannot convert float infinity to integer
      images in project: 1     annotations: 0
  ```

### P2

- **P2 — `services/zip_import_service.py:390-413` (`_scan_coco_files`) — every candidate COCO
  payload is now held for the whole import, so peak memory is linear in the number of JSON
  files instead of the size of one.**
  Why it matters: the R-2 fix traded 3–4 decodes per file for one decode plus retention
  (`data_by_path` lives from `_process_dataset_zip:1005` to the end of the request and travels
  into `_select_coco_files` and `parse_coco_detailed`). The guards bound one file
  (`MAX_COCO_JSON_BYTES` 256 MB) and the extracted total (`MAX_EXTRACTED_MB` 10 240), but not
  the sum of decoded payloads: a decodable archive with dozens of large JSONs now holds
  hundreds of MB to gigabytes where `23fb1e5` held one file at a time. No response field or
  test pins this; `fix-1`'s "New risk introduced" mentions only the extra Label Studio decode.
  Correct fix: keep only what selection needs (`(path, stems, ann_count)`), drop each payload
  after the annotation phase, or add an aggregate decoded-byte budget (e.g. stop caching above
  N MB and fall back to re-reading one file). At minimum, record the trade-off in ADR §10.
  Evidence (synthetic 4 × 10.1 MB COCO JSONs, `tracemalloc`):
  ```
  one payload peak: 70.3 MB, current 60.2 MB
  _scan_coco_files (4 files): peak 251.1 MB, current (retained) 240.9 MB
  config MAX_EXTRACTED_MB: 10240   MAX_COCO_JSON_BYTES MB: 268.4
  ```

### P3 (round-1 items still open; none block)

- `tests/test_keypoint_schema_service.py:315-325` — `test_unknown_project_is_handled_by_the_default_schema`
  is now parametrised over the three policies but still asserts only `state["points"] >= 0`
  (tautology). (round-1 P3-1)
- `services/zip_import_service.py:180-193` — the block of thirteen blank lines between
  `_remap_box_to_letterbox` and `_clamp01` is still there. (round-1 P3-2)
- `services/keypoint_schema_service.py:56` — `_DEFAULT_PARENT_BY_NAME` is still defined and
  never read. (round-1 P3-3)
- `app.py:2638` / `services/export_service.py:337` — the legacy YOLO writer still calls
  `pose_yaml_extras(db, project_id)` without the old `try/except → _kp_extra = ""`, so a failure
  in flip/skeleton building now 500s both writers instead of degrading. `pose_yaml_extras`
  guards only the schema query. (round-1 P3-4)
- `services/zip_import_service.py:593` — `_read_pose_yaml` still splits on the first `#`, so a
  quoted `kpt_names` entry containing `#` silently falls back to `kp_N`. (round-1 P3-5)
- `services/zip_import_service.py:584` — the new line budget (`MAX_POSE_YAML_LINES`) stops
  silently: no `log.warning`, unlike the byte cap. Cosmetic (a legitimate yaml is < 100 lines).
- `services/behavior_service.py:110` — `_get_stable_center` still reads `visibility == 0.0` as
  invisible (round-1 P3-6); the behaviour change for existing rows is still unrecorded in
  ADR-0022. Owner-level.
- `services/train_service.py:198-203` — the new `kpt_names`/`skeleton` lines are written with
  `print(..., file=f)`, matching the surrounding pre-existing idiom. Not stdout logging, no
  `print` to the console was added; noted only so a future reader does not "fix" it by halves.

## Checks I ran

```
git status --short   → 15 M (README, app.py, docs/IMAGE-PIPELINE.md, docs/adr/README.md,
                       js/changelog.js, js/main.js, services/{behavior,cvat,display_image,
                       export,file,train,zip_import}_service.py, tests/test_import_cancel_409.py,
                       tests/test_zip_bomb.py) + 10 ?? (ADR-0022, docs/agents/runs/,
                       2 new services, 6 new test files) — all inside the brief's ownership list.
git diff --stat      → 15 files changed, 1144 insertions(+), 140 deletions(-)
git diff --check     → no output, EXIT=0
git diff --numstat   → app.py 39/21 (net +18), zip_import_service 829/62, no scripts/, no
                       config.py, models.py, security.py, routers/, requirements*, version.py,
                       package.json, index.html, style.css, i18n.js, js/features/**, js/components/**
app.py lines         → base 3440 → 3458 (+18, the authorised S-1 exception)
js/main.js           → 512 151 bytes, LF 11 933, CRLF 11 933, line 4806 =
                       "await loadKeypointSchema(currentProjectId, true); await loadImages();"
                       loadKeypointSchema def at 694, (projectId = null, force = false)

& $py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md
  → sha256:e8f32873616d6755a42e11b77605ba8e6280e121a9e7cee62adaeeda72cbb387

& $py scripts/check_ui_rules.py
  → emoji 0/0, inline_css 286/300, important_css 64/64, patch_tags 266/267, raw_hex_css 48/79,
    cyrillic_html 0/0, window_globals 513/516, main_js_lines 11933/12306
    OK: no UI debt regression.  EXIT=0   (all eight counters = preflight)
& $py scripts/check_i18n.py           → OK: no new untranslated strings (legacy baseline: 0). EXIT=0
& $py scripts/check_agent_roster.py   → agent roster: clean (8 agents, 7 subagents). EXIT=0

& $py -m ruff check .                 → All checks passed!  EXIT=0
& $py -m mypy app.py services/ routers/ --ignore-missing-imports | mypy_baseline filter
  → Found 93 errors in 14 files (checked 67 source files); fixed: 0, new: 0, unresolved: 93

& $py -m pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py \
   tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py \
   tests/test_flip_by_names.py tests/test_import_schema_permission.py
  → 123 passed in 29.23s
& $py -m pytest -q tests/test_cvat_real.py tests/test_display_image.py tests/test_smart_import.py \
   tests/test_import_cancel.py tests/test_import_cancel_409.py tests/test_zip_bomb.py \
   tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py \
   tests/test_health.py tests/test_shell_release_contract.py
  → 104 passed in 64.52s
& $py -m pytest -q -m "not slow and not ml"
  → 905 passed, 1 skipped in 257.21s (0:04:17)
    SKIPPED [1] tests/test_imports.py:76: symlink not supported
```

Extra evidence (all read-only, no server, no product file written):

```
variant markers (my P2-1) — live call of zis._is_variant_coco_file:
  vitpose_train_old.json        True      vitpose_train_occ-filtered.json  True
  vitpose_val_side-only.json    False     gold_split.json                  False
  train_holdout.json            False     cluster_selection.json           False
  train-backup.json             True      split.copy.json                  True
  Annotation_folder/train.json  False     data/old_annotations/train.json  False  (basename rule)

normalize_names (R-1):
  200 000 identical -> 300 names in 0.00s  first=['dup','dup_2','dup_3'] last=['dup_300']
  cap = 300; Mendeley 22 -> 22, Bama 23 -> 23, AP-10K 17 -> 17  (no legitimate dataset truncated)

real Mendeley archive (257 682 189 bytes, SHA-256 C63EC850…7A36 = brief):
  7 JSON entries, 7 candidates
  selected: cluster_selection, vitpose_test, vitpose_train, vitpose_val
  skipped : vitpose_train_occ-filtered, vitpose_train_old, vitpose_val_side-only
  annotations 1737; merged stems 193; _dedupe_boxes removed 0; every file ('pig', 22 names,
  22 skeleton edges); _archive_carries_keypoints(coco) -> True
  (direct 7-path call to _select_coco_files -> 4 selected: semantics unchanged)

CVAT hostile width (P1):
  parse_cvat_xml width="1e400" -> OverflowError; width="nan" -> ValueError
  _process_dataset_zip on a CVAT zip with width="1e400" -> OverflowError,
  images in project: 1, annotations: 0 (500 after commit)

COCO payload retention (P2): see the measurement under Findings.
```

## Notes for the owner

- The P1 is a six-line guard in `services/cvat_service.py:122` (`math.isfinite` + range, same as
  COCO) plus one CVAT regression test; everything else in this round stands.
- `MAX_POINTS_PER_CATEGORY = 300` is a silent truncation (no response field, no log); no known
  dataset is near it (max 23), but a 400-point category would lose points without a counter.
- `_select_coco_files` semantics changed shape in the P2-1 fix: a file whose name is a variant
  token *only* as a prefix/suffix (e.g. `oldtrain.json`) is now kept — intended, worth a line in
  the Phase 2 file-picker copy.
- The schema-permission gate is only as good as the call sites: a future import route that
  forgets `can_manage_schema` silently gets the safe `keep` behaviour (no schema, no error) —
  that is the intended default, but it is invisible in the response except as `schema_created=false`.
- `fix-1`'s claim "S-3 closed" should be narrowed to "COCO closed" until P1 is fixed.
