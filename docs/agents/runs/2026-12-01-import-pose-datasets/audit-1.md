# audit-1 — 2026-12-01-import-pose-datasets

- **Round:** 1
- **Contract:** `docs/agents/runs/2026-12-01-import-pose-datasets/brief.md`
- **Base:** `23fb1e5`, uncommitted working tree on `feat/import-pose-datasets`
- **Inputs read:** brief (all 372 lines), `implement-backend.md`, `implement-frontend.md`,
  `fix-0.md`, plan §5.7.2 / §5.14 / §5.16, `AGENTS.md`, ADR-0022, the diff and the
  full text of every changed module.
- **Interpreter:** `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`

## Verdict

`PASS WITH NOTES`

No P0, no P1. Three P2 (two documentation/robustness, one worktree-environmental) and
six P3. The change matches the brief; the golden contracts, the ratchet and the i18n
gate are untouched; the Mendeley selection rule was replayed against the real archive
and produces the brief's own acceptance numbers.

## Tree-SHA256

```
sha256:7d19c15c76beb89d1b1475823125dcd7ff1e7fe01d3e17501da11f582fbd5405
```

(`& $py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md` — re-run at the end of the audit, identical; I wrote nothing outside the temporary directories and this report.)

## Acceptance re-check

1. **`pytest -q -m "not slow and not ml"` is green** — **pass for the change; the bare
   command currently shows 2 failures caused by the untracked worktree `.env`, not by
   the diff.** Evidence: bare run `2 failed, 883 passed, 1 skipped in 86.68s`
   (`tests/test_health.py::test_metrics_endpoint_returns_prometheus_format` and
   `::test_metrics_endpoint_public`, both `503 {"detail":"metrics auth misconfigured"}`,
   warning `db:app.py:762 METRICS_AUTH=basic but METRICS_BASIC_USER/PASSWORD unset`);
   the same file with `METRICS_AUTH=off` → `885 passed, 1 skipped in 90.39s`. `app.py`
   has exactly one diff hunk, at line 2611 (YOLO `data.yaml`), so the metrics code is
   byte-identical to base. Cause is `.env` in the worktree (`METRICS_AUTH=basic`, empty
   credentials, file written 06:01 today, after the implementers ran at 05:30/05:54) —
   see P2-3.
2. **Five new test files with the §5.16 names, passing** — **pass**. All 10 + 4 + 5 + 4 + 4
   required names exist verbatim; `106 passed in 8.92s`; each name I opened asserts
   coordinates, schema rows, counters or `data.yaml` content (no tautologies except the
   one noted as P3-5).
3. **Regression set green** — **pass**: `60 passed in 20.63s` for
   `test_cvat_real, test_display_image, test_smart_import, test_import_cancel,
   test_import_cancel_409, test_zip_bomb, test_ui_rules, test_design_tokens,
   test_i18n_contract`.
4. **Mendeley zip into a fresh project on `:8010`** — **not verifiable by code audit**
   (orchestrator owns the browser/e2e pass; I may not start a server). I did replay
   `_find_coco_files` + `_select_coco_files` + `parse_coco_detailed` on the seven JSON
   files of the real `%TEMP%\pdb-mendeley\pig_pose_estimation.zip`
   (257 682 189 bytes, unmodified), read-only, no server:
   `selected = cluster_selection, vitpose_test, vitpose_train, vitpose_val`;
   `skipped = vitpose_train_occ-filtered, vitpose_train_old, vitpose_val_side-only`;
   `annotations total: 1737`; `unique stems: 193`; every file `('pig', 22 names,
   22 skeleton edges, …)`. That is exactly brief acceptance 4.
5. **1280×720 frame → 22 keypoints, content 640×360 centred; light/dark, 1280/1440/1920**
   — **pass at code/unit level, rendering not verifiable by code audit** (owned by
   `visual-auditor`). `test_import_coco_remaps_1280x720_to_letterbox` asserts
   `original=(1280,720)`, `width/height=(640,640)`, `ann=(0.25, 230/640, 0.1, 36/640)`,
   point `(0.5, 0.5)`; the real archive sample box carries 22 keypoints with
   `_src_w/_src_h = 1280/720`.
6. **Schema shows `source = custom`, 22 points, parent chain from the skeleton,
   highest-degree root** — **pass at service level**. `routers/projects.py:621-626`
   returns `source: "custom"` whenever the row exists, and the import creates it. On the
   real Mendeley category: `points 22 edges 21`, `root: ['Neck']`,
   `Snout <- Neck`, `Base left ear <- Neck`; schema dict keys are exactly
   `{label_en, name, label_ru, parent}`.
7. **`prepare_training_dataset_pose` → `kpt_shape: [22, 3]`, real Left/Right `flip_idx`,
   `kpt_names`** — **pass**: `test_prepare_pose_dataset_writes_a_real_flip_idx` reads the
   file back (`[22, 3]`, `MENDELEY_FLIP`, `kpt_names == MENDELEY_NAMES`, 5+3·22 label row);
   `test_pose_yaml_extras_declares_shape_names_and_skeleton` pins `flip_idx: [0, 1, 3, 2]`
   and `skeleton: [[1, 2], [2, 3], [3, 4]]`.
8. **Behavior on a Mendeley-shaped pose returns a behaviour** — **pass at unit level**
   (`test_behavior_returns_a_class_for_an_imported_pose` → `stand`,
   `reason` starts `hoof_offset=`, `received_names` contains `withers` and not
   `Left shoulder`); the manual check on an imported annotation is the orchestrator's.
9. **COCO without keypoints imports boxes only and creates no schema; a project with
   keypoints keeps its schema** — **pass** (`test_import_coco_without_keypoints_does_not_create_schema`:
   `schema_created/replaced false`, `_schema_row(...) is None`;
   `test_import_coco_keeps_existing_schema`: `created/replaced false`, `points 1`,
   `keypoints_imported 1`, `keypoints_skipped_schema 1`).
10. **CVAT/COCO/YOLO round-trip does not move coordinates** — **pass**. 640 source is a
    hard no-op (`if src_w == FIXED_SIZE[0] and src_h == FIXED_SIZE[1]: return box`), and
    both writers emit the 640 geometry they store: `export_coco_impl` writes
    `width/height = img.width/height` (=640) with pixel bboxes
    (`export_service.py:538-546`), `export_cvat_xml` writes `width/height = img.width`
    with `x*img.width` (`cvat_service.py:57-67`), and YOLO rows are already normalised to
    that space (`_kp_yolo_row:165`). `test_reimporting_our_own_coco_export_does_not_move_coordinates`
    re-imports our own COCO export of a 640 asset whose `original_*` is 1280×720 and gets
    identical box and points back.
11. **`check_ui_rules.py` ≤ preflight, `check_i18n.py` 0** — **pass**, see "Checks I ran".
12. **`ruff` clean, no new mypy entries** — **pass**: `All checks passed!`;
    `93 errors, fixed: 0, new: 0, unresolved: 93`.
13. **`check_agent_roster.py` unchanged and green** — **pass**: `agent roster: clean
    (8 agents, 7 subagents)`; no `.opencode/agents/**` file is in the diff.
14. **ADR-0022 + README row + IMAGE-PIPELINE import remap** — **pass with a content gap**:
    `docs/adr/0022-dataset-import-keypoints.md` (+ row 0022 in `docs/adr/README.md`),
    `docs/IMAGE-PIPELINE.md` §2.3 "Import coordinate remap", `README.md:25` import line.
    The ADR records the 0.5 overlap rule, the `auto` invariant, the max-degree spanning
    forest, the orphan policy and the basename-only markers; it does **not** record
    `Left hip → hip` or the `V16.1.0`-label-with-`version.py`-untouched decision — see P2-2.

## Findings

### P1

none.

### P2

- **P2-1 — `services/zip_import_service.py:305-316` (`COCO_VARIANT_MARKERS`,
  `_is_variant_coco_file`) — variant markers are raw substrings of the basename, so a
  legitimate split named `train_holdout.json` or `gold_split.json` is silently dropped as
  a "variant" of another file and its annotations are never imported.**
  Why it matters: the drop is silent — the file only appears in `coco_files_skipped`, and
  its images (if present) import with zero annotations. The images stay in the project, so
  the user sees an imported dataset with unexplained boxless frames. The brief authorises
  "names containing `old`…", so this is compliant with the letter of the contract, but the
  failure mode is real for a common split name.
  Correct fix: match on token boundaries instead of substrings, e.g.
  `re.search(r"(^|[^a-z0-9])(old|filtered|occ-filtered|backup|copy)([^a-z0-9]|$)", stem)`,
  and keep `filtered` covering `occ-filtered`.
  Evidence: `_is_variant_coco_file('train_holdout.json') -> True`,
  `_is_variant_coco_file('gold_split.json') -> True`, while `train.json`,
  `val_side-only.json` and `cluster_selection.json` are `False`.

- **P2-2 — `docs/adr/0022-dataset-import-keypoints.md` (whole file) — two owner decisions
  the brief requires to be "recorded in the ADR" are absent: `Left hip`/`Right hip → hip`
  (plan §5.10.1 over §8.3) and the `V16.1.0` changelog label while `version.py` stays
  `V16.0.0`. `L_Eye`/`R_Eye → None` is also unrecorded.**
  Why it matters: AGENTS.md §8 makes the ADR the memory of exactly these decisions; the
  next agent reading the ADR will re-open the hip/stifle question (the implementation's
  `Left hip → hip` currently survives only in a test and in a fix-report "Open questions"
  section, which is not the durable record). `version.py` untouched is a release-gate fact
  a future agent can easily "fix" wrongly.
  Correct fix: add a short subsection to ADR-0022 ("Имена и ярлыки") stating
  `Left hip`/`Right hip → hip`, `L_Eye`/`R_Eye → None`, and that the changelog label is
  `V16.1.0` while `version.py`/`package.json` remain `V16.0.0` until the owner bumps them.
  Evidence: the ADR text contains no `hip`, no `16.1.0`, no `version.py`, no `eye`
  (`open(...).read().lower()` membership checks all `False`); the behaviour itself is
  implemented and tested (`MENDELEY["Left hip"] == "hip"` in
  `tests/test_behavior_aliases.py:34`, `"L_Eye": None` at line 78).

- **P2-3 — `.env:107` in the worktree (untracked, not part of the diff) —
  `METRICS_AUTH=basic` with empty `METRICS_BASIC_USER`/`METRICS_BASIC_PASSWORD` makes
  every `/api/metrics` call answer `503`, so the acceptance suite is red in this worktree
  for anyone who runs it as-is.**
  Why it matters: acceptance bullet 1 (`pytest -q -m "not slow and not ml"`) and the
  release gate (`AGENTS.md` §7) will report 2 failures that are not the change's fault;
  the orchestrator's own final run will hit the same wall. `.env` is a byte-for-byte copy
  of `.env.example` (both 6 149 bytes), so the released example itself enables basic auth
  without credentials.
  Correct fix (owner/env, not the change): leave `.env.example` as `METRICS_AUTH=off` or
  ship credentials with it, and in this worktree set `METRICS_AUTH=off` (or fill the two
  credentials) before the release run.
  Evidence: `$env:METRICS_AUTH` empty in a fresh shell, yet the app reads `basic` because
  `database.py:10 load_dotenv()` loads `.env`; `pytest tests/test_health.py` →
  `2 failed, 4 passed`, and the same file with `METRICS_AUTH=off` → `6 passed`. `app.py`
  diff has a single hunk at 2611, so this code is identical at base.

### P3

- **P3-1 — `tests/test_keypoint_schema_service.py:291-302`
  (`test_unknown_project_is_handled_by_the_default_schema`) cannot fail**:
  `assert state["points"] >= 0` is true for every return path, and with `incoming=[]`
  the function returns before it can touch the database, so the test proves nothing and
  its name promises more than it checks. Fix: assert `state == {"created": False,
  "replaced": False, "backup_path": None, "points": 17, …}` on the `diff` keys, or delete
  it as covered by `test_ensure_without_an_incoming_schema_is_a_noop`.
- **P3-2 — `services/zip_import_service.py:177-191` — thirteen consecutive blank lines**
  between `_remap_box_to_letterbox` and `_clamp01`; pure diff noise (ruff's default rule
  set does not check `E303`). Fix: two blank lines.
- **P3-3 — `services/keypoint_schema_service.py:48` — `_DEFAULT_PARENT_BY_NAME` is dead
  code** (defined, never read anywhere in the repo). Fix: delete it, or use it instead of
  the `KEYPOINT_SCHEMA` walk in `_is_default_schema`.
- **P3-4 — `app.py:2614-2616` — the legacy YOLO writer lost the `try/except Exception:
  _kp_extra = ""` guard** when the inline block became `_kp_extra = _pose_yaml_extras(...)`.
  `pose_yaml_extras` only guards the schema query, so a failure in the flip/skeleton
  building now propagates and 500s the legacy export instead of degrading to a yaml
  without the pose block. Fix: keep the caller's `try/except` around the one call.
- **P3-5 — `services/zip_import_service.py:424-437` (`_read_pose_yaml`) splits each line on
  the first `#`**, so a `kpt_names` entry containing `#` (or a name with a `#` suffix)
  truncates the line, `ast.literal_eval` fails, and the importer silently falls back to
  `kp_1..kp_N` (`unnamed_keypoints: true`) for a dataset that *did* declare names.
  Fix: strip a trailing comment only when the `#` is outside quotes/brackets
  (`line.split(" #", 1)` or a tiny quote-aware scan).
- **P3-6 — `services/behavior_service.py:107-118` — `_get_stable_center` no longer treats
  `visibility == 0.0` as visible** (the old code used `k.visibility or 1.0`, which turned
  0.0 into 1.0). This is the correct reading and it now matches `_kp_lookup`, but it is a
  behaviour change for any annotation that stores `visibility = 0.0`: its stable centre
  may move or the fallback to the box may kick in. No test pins the old semantics.
  Owner-level: worth one line in the ADR-0022 or changelog entry if behaviour labels on
  existing projects shift.

## Checks I ran

```
git status --short          → 13 M + 9 ??: the 13 tracked paths are exactly the brief's
                              file list plus the 5 new test files, 2 new services, ADR-0022
                              and docs/agents/runs/ (untracked, not committed)
git diff --stat             → 13 files changed, 820 insertions(+), 123 deletions(-)
git diff --numstat          → README 1/1, app.py 3/9 (net -6), docs/IMAGE-PIPELINE 37/0,
                              docs/adr/README 1/0, js/changelog 8/1, js/main.js 1/1,
                              behavior_service 14/16, cvat_service 8/2,
                              display_image_service 5/8, export_service 33/9,
                              file_service 30/1, train_service 53/16,
                              zip_import_service 626/59
git diff --check            → no output, EXIT=0
app.py lines (git show 23fb1e5:app.py | Measure-Object -Line vs Get-Content) → 3161 → 3155 (no growth)
js/main.js bytes/CRLF       → 512151 bytes, 11933 lines, CRLF 11933, bare LF 0,
                              line 4806 = "      await loadKeypointSchema(currentProjectId, true); await loadImages();"
                              loadKeypointSchema def at 694: (projectId = null, force = false)

& $py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md
  → sha256:7d19c15c76beb89d1b1475823125dcd7ff1e7fe01d3e17501da11f582fbd5405

& $py scripts/check_ui_rules.py
  → emoji 0 / 0, inline_css 286 / 300, important_css 64 / 64, patch_tags 266 / 267,
    raw_hex_css 48 / 79, cyrillic_html 0 / 0, window_globals 513 / 516,
    main_js_lines 11933 / 12306 — OK: no UI debt regression.  EXIT=0
    (all eight counters identical to the preflight table; baseline file untouched)

& $py scripts/check_i18n.py            → OK: no new untranslated strings (legacy baseline: 0).  EXIT=0
& $py scripts/check_agent_roster.py    → agent roster: clean (8 agents, 7 subagents).         EXIT=0

& $py -m pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py \
   tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py tests/test_flip_by_names.py
  → 106 passed in 8.92s

& $py -m pytest -q -m "not slow and not ml"
  → 2 failed, 883 passed, 1 skipped in 86.68s
    FAILED tests/test_health.py::test_metrics_endpoint_returns_prometheus_format (503)
    FAILED tests/test_health.py::test_metrics_endpoint_public (503)   [see P2-3]
$env:METRICS_AUTH="off"; & $py -m pytest -q -m "not slow and not ml"
  → 885 passed, 1 skipped in 90.39s   (skip: tests/test_imports.py:76, symlink)

& $py -m pytest -q tests/test_cvat_real.py tests/test_display_image.py tests/test_smart_import.py \
   tests/test_import_cancel.py tests/test_import_cancel_409.py tests/test_zip_bomb.py \
   tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
  → 60 passed in 20.63s

& $py -m pytest -q tests/test_health.py (METRICS_AUTH=off) → 6 passed in 2.13s
& $py -m pytest -q tests/test_shell_release_contract.py     → 35 passed in 1.02s
   (the frontend's claimed CRLF manifest failure is no longer reproducible:
    on-disk sha256 = 84d2a517…6024f = MANIFEST_SHA256 = base blob, crlf count 0)

& $py -m ruff check .                  → All checks passed!   RUFF_EXIT=0
& $py -m mypy app.py services/ routers/ --ignore-missing-imports | & $py -m mypy_baseline filter
  → Found 93 errors in 14 files (checked 67 source files); fixed: 0; new: 0; unresolved: 93

node --test tests/js/changelog.test.mjs → tests 7, pass 7, fail 0

crop_box old-vs-new, 13 shapes (1280x720, 720x1280, 640x640, 800x600, 4000x1000,
1000x4000, 1x1, 3x7, 1919x1080, None/720, 0/0, -5/10, 333x999) → all identical
  e.g. 1280x720 → (0,140,640,360); 4000x1000 → (0,240,640,160); 3x7 → (183,0,274,640)
_remap_box_to_letterbox on 5 source shapes       → x/y/w/h and keypoints match
  (x·cw+pad)/640 exactly; clamp works; src 0/0 returns the box unchanged

real Mendeley archive replay (read-only, JSON only, no server):
  json files in archive: 7;  candidates: 7
  selected: cluster_selection, vitpose_test, vitpose_train, vitpose_val
  skipped : vitpose_train_occ-filtered, vitpose_train_old, vitpose_val_side-only
  annotations total: 1737; boxes before dedupe: 1737; removed: 0; unique stems: 193
  per file: ('pig', 22 names, 22 skeleton edges, N anns)
  schema: points 22, edges 21, root ['Neck'], Snout <- Neck
```

Also read and verified by hand (not only diffed): `services/file_service.py`
(`letterbox()` untouched, new helpers), `services/display_image_service.py`,
`services/cvat_service.py`, `services/keypoint_schema_service.py` (all 410 lines),
`services/keypoint_aliases.py` (all 152 lines), `services/behavior_service.py`
(`_kp_lookup`, `_get_stable_center`, `_behavior_features` → line 397),
`services/train_service.py`, `services/export_service.py` (`pose_yaml_extras`, COCO
`categories[].skeleton` single site, YOLO row), `app.py` (one hunk; both `_kp_extra`
uses), `services/zip_import_service.py` (whole annotation path), `routers/projects.py:613-636`,
`config.py:225-256`, the five new test files, the ADR, `docs/IMAGE-PIPELINE.md` §2.3,
`README.md`, `js/main.js:694-709` and `:4790-4820`, `js/changelog.js`.

Contract/golden-contract diff checks: `letterbox()`, `FIXED_SIZE`, `LETTERBOX_FILL`,
`_build_letterbox_meta`, `models.py`, `config.py`, `app.py::_MIGRATIONS`, `security.py`,
`routers/**`, `services/route_permissions.py`, `requirements*`, `version.py`,
`package.json`, `index.html`, `style.css`, `i18n.js`, `js/features/**`,
`js/components/**` — all absent from `git status`/`git diff`. No new dependency
(`ast`, `re` and `json` are stdlib). `--write-baseline` not used (no `scripts/**` diff).
No test file was modified or deleted (only new `?? tests/test_*_*.py`).

## Notes for the owner

- `test_health`'s 2 failures are the worktree `.env` (P2-3); set `METRICS_AUTH=off` (or fill
  the credentials) before the release run, and consider fixing `.env.example` which ships
  `basic` with empty credentials.
- `schema_points` reports the points in effect, so a box-only import reports `17`
  (`schema_created: false`) — documented deviation, but a Phase 2 UI must read
  `schema_created`, not `schema_points`.
- `_same_schema` means a repeated identical import never rewrites `schema_json`; a *first*
  import into a keypoint-less project that already has a hand-edited custom schema will
  replace it (`auto`), with the old schema only in `BACKUP_DIR` + `schema_backup`, which
  Phase 1 UI does not show.
- `coco_files_*` and `schema_backup` are reported relative/basename only (no absolute
  paths leak) — good; keep that when Phase 2 adds the modal.
