# Gate — import-pose-datasets (Phase 1)

Base `23fb1e5`, worktree `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import`,
branch `feat/import-pose-datasets`. Interpreter:
`…\.venv\Scripts\python.exe` (Python 3.13.1).

All commands below were run by the orchestrator on the final tree, after the
last fix round.

## Ratchet and contracts

```
$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11933     12306    -373
OK: no UI debt regression.
```

`main_js_lines` 11 933 = preflight (hard maximum 11 933). Every counter at or
below preflight.

```
$ python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

$ python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)

$ python -m ruff check .
All checks passed!
```

## Types

```
$ python -m mypy app.py services/ routers/ --ignore-missing-imports | mypy_baseline filter
fixed: 0
new: 0
unresolved: 93
```

93 pre-existing entries, no new ones.

## Tests

```
$ python -m pytest -q -m "not slow and not ml"
917 passed, 1 skipped in 249.52s (0:04:09)
  skip: tests/imports.py:76 — symlink not supported on this platform

$ python -m pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py \
      tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py \
      tests/test_flip_by_names.py tests/test_import_schema_permission.py
128 passed in 35.30s
```

The regression files named in the brief are part of the fast suite:
`test_cvat_real.py`, `test_display_image.py`, `test_smart_import.py`,
`test_import_cancel.py`, `test_import_cancel_409.py`, `test_zip_bomb.py`,
`test_ui_rules.py`, `test_design_tokens.py`, `test_i18n_contract.py`.

`npm run typecheck:features` is not applicable: `js/features/**` and
`js/components/**` did not move and the worktree has no `node_modules`.

## Runtime acceptance (orchestrator, `:8010`, final tree)

Environment: `scripts/demo_instance.ps1 -Restart -Python <venv python>` —
`DATA_ROOT=%TEMP%\pdb-baseline`. `run.py` recreates `.env` from `.env.example` on
start (it sets empty metrics credentials and a repo-relative DB path); the file is
removed before the test runs, and that is the only environment deviation.

Mendeley `pig_pose_estimation.zip` (257 682 189 bytes, SHA-256
`C63EC850…7A36`, matches the publisher) imported into a fresh project
(`object_class=pig`), no converter:

```
{"status":"ok","format":"coco","imported_images":194,"skipped_duplicates":0,
 "failed_images":0,"matched_images":193,"added_annotations":1737,
 "unmatched_count":0,"keypoints_imported":38210,
 "keypoints_skipped_schema":0,"schema_created":true,"schema_replaced":false,
 "schema_points":22,
 "coco_files_selected":["cluster_selection/annotation/cluster_selection.json",
   "vitpose_train_val_test/test/annotation/vitpose_test.json",
   "vitpose_train_val_test/training/annotation/vitpose_train.json",
   "vitpose_train_val_test/validation/annotation/vitpose_val.json"],
 "coco_files_skipped":["…/vitpose_train_occ-filtered.json",
   "…/vitpose_train_old.json","…/vitpose_val_side-only.json"],
 "unnamed_keypoints":false}
```

- `GET /api/projects/3/keypoint_schema` → `source=custom`, 22 points, `Neck`
  root, 21 edges, names from the dataset.
- `GET /api/images/45/annotations` (1280×720 source) → 10 instances × 22
  keypoints. Independent remap check against the source JSON:
  bbox `[338, 418, 68, 79]` → stored `0.2640625 / 0.5453125 / 0.053125 /
  0.06171875` (exact); `Snout` `[376, 491]` → `0.29375 / 0.60234375` (exact).
- Behavior on real annotations: `drink` (nose_y 0.60) and `lie` (hoof offset),
  with 16 canonical names resolved from the 22 dataset names.
- `prepare_training_dataset_pose` → `kpt_shape: [22, 3]`,
  `flip_idx: [0,1,3,2,5,4,…,20,21]` (Left↔Right), `kpt_names`, `skeleton`.
- 1 epoch of YOLO11n-pose on the prepared dataset (CPU, owner-approved weight
  download): 164 train / 29 val images, 22-point head, loss falls, `best.pt`
  written; metrics are ~0 as expected for one epoch.
- Auto-labeling on a copy of the project DB with that checkpoint:
  `saved_annotations=10`, `saved_keypoints=220`, 22 points per instance with the
  dataset names.

## Tree

```
$ python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md
sha256:9fc9d5addfb5b6747b847eac7c738a937535f21e26e36a3a136cff98bba0858a
```

Audit verdicts and the final hash comparison are in `journal.md` and
`audit-3.md` / `security-3.md`.
