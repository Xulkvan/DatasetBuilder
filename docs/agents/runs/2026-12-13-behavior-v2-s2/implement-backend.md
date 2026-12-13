# implement-backend — 2026-12-13-behavior-v2-s2 (server half)

Run: `2026-12-13-behavior-v2-s2`, stage `S2` of `docs/behavior-v2-plan.md`.
Interpreter: `py -3.13` (3.13.1). Plain `python` is 3.15 without the packages.

## Status
done

Round 1 returned `blocked` on one item: `tests/test_behavior_api.py` was frozen **and** it
pinned the retired v1 `GET /behavior/thresholds` key set, which acceptance 4 forbids. The
orchestrator authorised that one assertion in round 2 (and two further paths), so the item
is closed and every command below is green. Round 1's `## Blocked on the other half` and
`## Open questions` are kept as history; `## Round 2` at the end of this file records the
delta.

## Files changed

- `services/behavior_rules.py` — **new**. Rules v2: `DEFAULT_THRESHOLDS` from `config.py`,
  `resolve_thresholds`, `predict(Measurements) -> {behavior, confidence, reason, diag}`,
  `PRODUCIBLE_CLASSES`, `EXCLUDED_CLASSES`, fixed per-branch confidences. Imports
  `config` + `services.behavior_geometry` only — no database, no HTTP.
- `services/behavior_service.py` — orchestration rewritten around `measure()` +
  `rules.predict()`; `_get_thresholds_cached` now reads `behavior_calibration_<id>` (v2) and
  never the v1 keys; calibration v2 (grouped CV, +2 pp guard); new read models
  `get_behavior_thresholds`, `behavior_summary`, `behavior_review`,
  `reset_behavior_calibration`, `behavior_model_exists`; `_try_classifier` now gets the
  ADR-0025 canonical map (S1 gate deferred item). `_predict_behavior_from_keypoints_orig`
  is byte-identical.
- `routers/behavior.py` — `DELETE /calibrate` delegates to the service (deletes three
  keys), `GET /thresholds` returns the v2 payload, new `GET /summary` and `GET /review`;
  `Setting` import dropped.
- `services/route_permissions.py` — two new GET rows
  (`/api/projects/{id}/behavior/summary`, `/api/projects/{id}/behavior/review`) →
  `annotation.write`.
- `config.py` — `BEHAVIOR_CALIB_MIN_GAIN`, `BEHAVIOR_ML_MIN_PER_CLASS` and the six
  calibration grids.
- `scripts/behavior_eval.py` — `--engine auto|rules|legacy|ml` (default `auto`, `ml` exits 2,
  `auto` resolves to rules and says so), `--folds` (grouped CV of the effective thresholds
  and of the defaults, read-only). Legacy output unchanged.
- `tests/test_behavior_rules.py` — **new**, 16 tests on the rules alone.
- `tests/test_behavior_calibration.py` — **new**, 11 tests: split, saved/refused,
  never-worse, walk untouched, manual-only, <10 labels, legacy key, reset, staleness.
- `tests/test_behavior_rules_project31.py` — **new**, pins 18/23, the confusion matrix and
  the five disagreements on the committed fixture.
- `tests/test_behavior_review.py` — **new**, review + summary contract and HTTP shapes,
  RBAC rows.
- `tests/test_behavior.py` — rewritten to the new semantics; every class keeps the meaning
  it had (`TestDrink` → `TestHeadDown`, motion classes re-based on torso speed).
- `tests/test_behavior_bbox.py` — `TestDrink` → `TestHeadDown` with an `eat` rig;
  `TestCheckMotionBboxRatio` untouched.
- `tests/test_keypoint_canonical.py` — calibration fixture gains a hip and two hooves;
  `test_put_invalidates_the_cached_override` expects the new `need_nose_and_spine` reason.

Not touched (empty `git diff`): `tests/test_shell_contract.py`, `js/command_palette.js`,
`js/components/**`, `services/motion_service.py`, `services/behavior_geometry.py`,
`app.py`, `routers/images.py`, `schemas.py`, `services/pipeline_service.py`,
`tests/test_behavior_api.py`, `tests/test_behavior_source.py`,
`tests/test_behavior_geometry.py`, `tests/test_motion_time.py`,
`tests/test_behavior_audit_thresholds.py`, `models.py`, `requirements*.txt`,
`index.html`, `style.css`, `i18n.js`, `js/**`, `docs/design/**`.

## What changed

- **Rules stop reading the frame** → `services/behavior_rules.py` answers from
  `Measurements` only. Order: active → walk → lie → eat → stand; `drink` is unproducible;
  `nose_drop is None` → `None` + `need_nose_and_spine`; no visible points →
  `None` + `no_visible_keypoints`. Every `reason` carries the numbers it compared.
- **`predict_behavior_from_keypoints` keeps its signature and keys** →
  `thresholds=None` resolves `_get_thresholds_cached` (v2 calibration, else defaults);
  `measure()` → `rules.predict()`; `deprecated` = `bbox is None` on the final branch;
  `source="rules"`, `engine="rules"`; the classifier branch stays wired and answers
  `engine="ml"`.
- **Calibration v2** → manual labels first (≥10), else all usable labels
  (`manual_only: false`); `GroupKFold(min(5, groups))` with per-fold fitting and
  out-of-fold metrics; coordinate descent, two passes, minimal-change tie-break; saves only
  when `cv_macro_f1 >= baseline_macro_f1 + 0.02`; stores
  `behavior_calibration_<id>` (v2 JSON) and drops the cache; the v1 keys are never read.
- **`DELETE /calibrate`** → deletes `behavior_calibration_<id>`,
  `behavior_thresholds_<id>`, `behavior_thresholds_global`, drops the cache.
- **`GET /thresholds`** → `{effective, source, metrics, stale, engine, excluded_classes}`.
- **`GET /summary`**, **`GET /review`** → new, `annotation.write`, `check_project_access`
  on top; both O(labelled) with 500-row keypoint chunks.
- **Review** → rules on the single frame, no motion; disagreements first, then confidence
  desc, then `annotation_id`; `limit` clamped to 1..500; `total`/`disagreements` over the
  whole set; `human == "drink"` is always a disagreement with
  `reason = "drink_not_producible"`.
- **Eval script** → `--engine rules` measures the rules directly (a classifier `.pkl` on
  disk cannot move the number); `--engine legacy` keeps the S1 bytes; `--engine ml` exits 2;
  `--folds` reports the grouped CV without writing.
- **Bug 4 / palette** → no backend change is needed: the project is an argument of
  `POST /calibrate` and the settings GETs; the frontend chooses the id.

## Contract touched

Backward compatibility: `GET /thresholds` is a **breaking** response change (the brief
requires it); `POST /predict_behavior` is additive except for `diag`, `motion` threshold
semantics and the `warning` text; everything else is additive.

### 1. `POST /api/images/{image_id}/predict_behavior` — right `model.inference` (unchanged)

Response (all shipped keys kept, `source`/`engine` added):

```json
{
  "behavior": "stand",
  "confidence": 0.6,
  "reason": "hoof_offset=0.62 >= 0.35, nose_drop=0.24 < 1.00",
  "source": "rules",
  "engine": "rules",
  "diag": {
    "body_len": 0.6441, "nose_drop": 0.2443, "nose_forward": -0.9527,
    "head_drop": null, "head_clearance": 0.3783, "hoof_offset": 0.6226,
    "body_extent": 0.8076, "spine_tilt": null, "speed": null, "displacement": null,
    "visible": ["ear_L", "ear_R", "head_top", "hip", "hock_RL", "hoof_FL", "hoof_FR",
                "hoof_RL", "hoof_RR", "knee_FL", "nose"],
    "missing": ["neck", "withers", "mid_spine", "tail_base"],
    "quality": 1.0, "bbox_provided": true
  },
  "motion": null,
  "received_names": ["ear_L", "ear_R", "head_top", "hip", "hock_RL", "hoof_FL",
                     "hoof_FR", "hoof_RL", "hoof_RR", "knee_FL", "nose"],
  "received_points": 17,
  "visible_names": ["ear_L", "ear_R", "head_top", "hip", "hock_RL", "hoof_FL",
                    "hoof_FR", "hoof_RL", "hoof_RR", "knee_FL", "nose"],
  "deprecated": false
}
```

(the example is the first record of `tests/fixtures/behavior_project31.json` through the
real code; `received_points`/`visible_names` are added by the router)

- `source`: `"rules" | "classifier"`. `engine`: `"rules" | "ml"`.
- `diag` no longer carries `nose_y`, `head_tilt`, `head_top_y`, `spine_y`, `hooves_y`,
  `body_h`, `visible_hooves`, `eat_mid`; it carries the measurements above plus
  `bbox_provided` (always present). `hoof_offset` stays.
- `motion` (when supplied): `{"delta", "from", "to", "walk_threshold", "active_threshold"}`
  — the two thresholds are now torso lengths per second (`walk_speed`, `active_speed`),
  not the retired frame fractions.
- `deprecated: true` + `warning: "bbox not provided, torso length falls back to the
  keypoint spread"` when the final answer is the rules branch and `bbox` was not sent.
- Status codes unchanged (200 / 401 / 403 / 404).

### 2. `POST /api/images/{image_id}/behavior_audit` — unchanged shape

### 3. `POST /api/projects/{project_id}/behavior/calibrate` — right `model.inference`

Success (HTTP 200):

```json
{
  "saved": true,
  "accuracy": 0.8261,
  "baseline_accuracy": 0.7826,
  "n_pairs": 24,
  "thresholds": {"head_down": 1.0, "lie_hoof": 0.35, "lie_extent": 1.1,
                 "walk_speed": 0.25, "active_speed": 1.0, "active_displacement": 0.6},
  "metrics": {
    "cv_macro_f1": 0.8261, "baseline_macro_f1": 0.7826,
    "cv_accuracy": 0.8261, "baseline_accuracy": 0.7826,
    "n_samples": 24, "n_groups": 6, "folds": 5,
    "per_class": {"stand": {"support": 13, "f1": 0.0}},
    "excluded_classes": ["walk"]
  },
  "manual_only": false
}
```

Refusal (HTTP 200, nothing written):

```json
{"saved": false, "reason": "no_improvement", "accuracy": 0.7826,
 "baseline_accuracy": 0.7826, "n_pairs": 23,
 "thresholds": {"head_down": 1.0, "lie_hoof": 0.35, "lie_extent": 1.1,
                "walk_speed": 0.25, "active_speed": 1.0, "active_displacement": 0.6},
 "metrics": {"cv_macro_f1": 0.8199, "baseline_macro_f1": 0.8199,
             "cv_accuracy": 0.7826, "baseline_accuracy": 0.7826,
             "n_samples": 23, "n_groups": 5, "folds": 5, "per_class": {},
             "excluded_classes": ["walk"]},
 "manual_only": false}
```

Not enough data (HTTP **200**, the shipped behaviour):

```json
{"error": "Мало данных (нужно >= 10 размеченных поведений)",
 "key": "behavior.calibrate.notEnough", "min_required": 10}
```

- `thresholds` is always what the rules use **after** this call: the stored set when
  `saved=true`, the defaults when `saved=false`.
- `accuracy`/`baseline_accuracy` are CV accuracies; `n_pairs` = usable labels.
- `metrics.excluded_classes` = classes present in the labels but under support 3 (e.g.
  `["walk"]`); `drink` is excluded by construction and is not a rule-visible class.
- Cooldown/deprecation: both v1 settings keys are now ignored.

### 4. `DELETE /api/projects/{project_id}/behavior/calibrate` — right `model.inference`

`{"status": "reset"}`; deletes `behavior_calibration_<id>`, `behavior_thresholds_<id>`,
`behavior_thresholds_global`; drops the threshold cache entry. HTTP 200 / 401 / 403.

### 5. `GET /api/projects/{project_id}/behavior/thresholds` — right `annotation.write`

```json
{
  "effective": {"head_down": 1.0, "lie_hoof": 0.35, "lie_extent": 1.1,
                "walk_speed": 0.25, "active_speed": 1.0, "active_displacement": 0.6},
  "source": "default",
  "metrics": null,
  "stale": false,
  "engine": "rules",
  "excluded_classes": ["drink"]
}
```

`source` is `"calibrated" | "default"`; `metrics` is the stored v2 metrics object or `null`;
`engine` is `"rules"` in this stage; `excluded_classes` is always `["drink"]`; `stale`
compares the stored fingerprint with the current labels and is `false` without a
calibration. **The v1 keys `drink_thr`, `active_delta`, `active_per_frame`,
`active_bbox_ratio` are gone** (acceptance 4).

### 6. `GET /api/projects/{project_id}/behavior/summary` — right `annotation.write` (new)

```json
{
  "labeled": 24,
  "manual": 0,
  "without_source": 24,
  "per_class": {"eat": 10, "stand": 13, "walk": 1},
  "anchors_ok": 23,
  "min_per_class": 5,
  "weak_classes": {"walk": 1},
  "calibration": {"source": "default", "stale": false},
  "model": {"exists": false}
}
```

`per_class`/`weak_classes` contain only classes that actually appear; `min_per_class` is
`config.BEHAVIOR_ML_MIN_PER_CLASS`; `model` is `{exists}` only (S3 adds the rest).

### 7. `GET /api/projects/{project_id}/behavior/review` — right `annotation.write` (new)

Query: `limit` int, default `100`, clamped to 1..500 (never a 4xx for an out-of-range
value; a non-integer is a malformed request and FastAPI answers 422).
`only_disagreements` bool, default `true`.

```json
{
  "rows": [
    {"annotation_id": 17782, "image_id": 4208, "filename": "f.jpg", "animal_id": 1,
     "human": "stand", "predicted": "eat", "confidence": 0.8,
     "reason": "nose_drop=1.15 >= 1.00",
     "measurements": {"nose_drop": 1.1503, "hoof_offset": 1.3957},
     "disagreement": true}
  ],
  "total": 24,
  "disagreements": 5
}
```

- `total` = labelled annotations considered, before `limit`; `disagreements` counts
  `predicted is not None and predicted != human` **plus** every `human == "drink"`.
- A row with `predicted: null` is returned (`reason = "need_nose_and_spine"`), not counted.
- `confidence` is `0.0` when `predicted` is null; order is disagreement, confidence desc,
  `annotation_id` asc.
- `measurements.nose_drop` / `.hoof_offset` are `null` when unmeasured.
- `disagreement` is a field I added (declared here) so the modal can style a row without
  recomputing the rule.
- `human == "drink"` always: `reason = "drink_not_producible"`, `predicted` = what the
  rules answered.

### 8. `POST /api/projects/{id}/behavior/train_classifier`, `GET .../classifier_meta`

Unchanged (S3 owns them).

### New `config.py` constants (exact values)

```python
BEHAVIOR_CALIB_MIN_GAIN = 0.02
BEHAVIOR_ML_MIN_PER_CLASS = 5      # S3 reuses it; do not redeclare
BEHAVIOR_CALIB_GRID_HEAD_DOWN = (0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6)
BEHAVIOR_CALIB_GRID_LIE_HOOF = (0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50)
BEHAVIOR_CALIB_GRID_LIE_EXTENT = (0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6)
BEHAVIOR_CALIB_GRID_WALK_SPEED = (0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50, 0.55, 0.60)
BEHAVIOR_CALIB_GRID_ACTIVE_SPEED = (0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0)
BEHAVIOR_CALIB_GRID_ACTIVE_DISPLACEMENT = (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2)
```

Existing, unchanged, and now read by the rules: `BEHAVIOR_HEAD_DOWN 1.0`,
`BEHAVIOR_LIE_HOOF 0.35`, `BEHAVIOR_LIE_EXTENT 1.10`, `BEHAVIOR_WALK_SPEED 0.25`,
`BEHAVIOR_ACTIVE_SPEED 1.00`, `BEHAVIOR_ACTIVE_DISPLACEMENT 0.60`.

### i18n keys my error paths reference (frontend must render `t(key)`)

- `behavior.calibrate.notEnough` — the only key the backend itself names. The panel must
  render `t(key)` (RU/EN) and must **not** render the Russian `error` string.
- Every other new key the markup needs is the frontend's list from the brief
  (`behavior.panel.*`, `behavior.calibrate.saved|noGain|result`,
  `behavior.thresholds.pose|motion|units.torso|units.torsoPerSec`,
  `behavior.drink.excluded`, `behavior.review.*`). The backend emits no other message.

## Threat surface

- **Auth / RBAC**: two new GETs, both behind the fail-closed table as `annotation.write`
  (`services/route_permissions.py`) *and* an explicit `check_project_access` (IDOR).
  `POST/DELETE /calibrate` stay `model.inference`; the write stays behind CSRF + audit.
- **IDOR**: `summary`/`review` take only `project_id` from the path and never a client
  project; every row is scoped to that project through `ImageModel.project_id`. A foreign
  project id answers 403 (table + `check_project_access`), proven by
  `tests/test_behavior_review.py::test_read_models_are_behind_annotation_write` and the
  existing team-mode suite in `test_behavior_api.py`.
- **Injection**: `limit` is coerced to `int` and clamped; no string reaches SQL from the
  query; `only_disagreements` is a bool.
- **Secrets / PII in logs or responses**: log lines carry a project id and metric numbers
  only. Rows carry `filename` (an image basename already served by the image list) and
  measurements — no absolute path, no keypoint coordinates, no user identity.
- **Fail-closed parsing**: a calibration payload that is not JSON, is not `version: 2`, or
  has no `thresholds` dict is treated as "no calibration" (defaults), never an exception.
- **No new attack surface** in the eval script: SELECT-only, one transaction, `rollback()`.
- Untouched: CSP/CSRF, `security.py`, `behavior_geometry.py`, `motion_service.py`.

## Skills used

none — the brief named the files, the formulas and the acceptance numbers, so there was no
unknown bug to debug and no library/API question to look up. Evidence was produced by
running every command in `## Verification`, not by reading.

## Verification

```
> py -3.13 -m pytest -q tests/test_behavior_rules.py tests/test_behavior_calibration.py \
      tests/test_behavior_rules_project31.py tests/test_behavior_review.py \
      tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py
96 passed in 8.78s                                   EXIT=0

> py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py \
      tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py \
      tests/test_i18n_contract.py tests/test_idor.py
1 failed, 159 passed in 13.92s                       EXIT=1
FAILED tests/test_behavior_api.py::TestMovedEndpointsAnswer::test_thresholds_keep_the_shipped_default_keys
    (the frozen file pins the retired v1 key set — see Open questions 1)

> py -3.13 -m pytest -q -m "not slow and not ml"
2 failed, 1202 passed, 4 skipped in 107.72s           EXIT=1
FAILED tests/test_behavior_api.py::TestMovedEndpointsAnswer::test_thresholds_keep_the_shipped_default_keys
FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
    (the second is the CRLF artefact the S1 gate already recorded and the owner accepted)
SKIPPED x4: prometheus-fastapi-instrumentator x2, symlink x2 (Windows)

> py -3.13 scripts/behavior_eval.py --project 31 --engine rules
project 31 — engine rules (audit motion path)
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, eat 11, lie 1, stand 11
agreement 18/23 = 0.783
motion used for 0/24 samples | bbox passed for 24/24
confusion (human -> predicted):
  eat   : eat 9, stand 1
  stand : <none> 1, eat 2, lie 1, stand 9
  walk  : stand 1
other motion path (predict): agreement 13/23 = 0.565
EXIT=0

> py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
project 31 — engine legacy (audit motion path)
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, drink 14, eat 4, stand 5
agreement 4/23 = 0.174
motion used for 0/24 samples | bbox passed for 24/24
confusion (human -> predicted):
  eat   : drink 10
  stand : <none> 1, drink 4, eat 4, stand 4
  walk  : stand 1
other motion path (predict): agreement 1/23 = 0.043
EXIT=0        (byte-identical to the S1 gate apart from its console encoding)

> py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
grouped CV: 5 folds | 23 samples | 5 groups
excluded from the metric: walk
  effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
  defaults : macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
EXIT=0

> py -3.13 scripts/behavior_eval.py --project 31 --engine ml
engine ml is not available in this stage (S3); use --engine rules      EXIT=2

> py -3.13 -m ruff check .
All checks passed!                                  EXIT=0

> py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports
Found 88 errors in 14 files (checked 72 source files)
    — none in services/behavior_rules.py, services/behavior_service.py,
      routers/behavior.py, config.py or scripts/behavior_eval.py (grep of the output is
      empty). `mypy-baseline` is not installed under py -3.13, so the filter step of
      AGENTS.md §7 could not be run; the 88 are pre-existing in untouched files.

> python scripts/check_ui_rules.py
emoji 0 | inline_css 285 | important_css 64 | patch_tags 264
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (baseline 12306, hard maximum 12306)
OK: no UI debt regression.                          EXIT=0
    (preflight: inline_css 285, important_css 64, patch_tags 265, raw_hex 48,
     window_globals 513, main_js 11803 — one patch anchor left with the rewritten
     tests/test_behavior_bbox.py header; no JS file was touched)

> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).  EXIT=0

> python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)         EXIT=0

npm run typecheck:features — not run: no file under js/** is in this half.

> git status --short
 M config.py  M routers/behavior.py  M scripts/behavior_eval.py
 M services/behavior_service.py  M services/route_permissions.py
 M tests/test_behavior.py  M tests/test_behavior_bbox.py  M tests/test_keypoint_canonical.py
 ?? services/behavior_rules.py  ?? tests/test_behavior_calibration.py
 ?? tests/test_behavior_review.py  ?? tests/test_behavior_rules.py
 ?? tests/test_behavior_rules_project31.py  ?? docs/agents/runs/2026-12-13-behavior-v2-s2/

> git diff --stat -- tests/test_shell_contract.py services/behavior_geometry.py \
      services/motion_service.py app.py schemas.py services/pipeline_service.py \
      tests/test_behavior_api.py index.html style.css i18n.js js/
(empty)
```

Read-only probe against the live project 31 (SELECT only, `rollback()` + `close()`, no
commit — the plan §0.4 rule the eval script follows; calibration and the review endpoint
were **not** invoked as writes):

```
calibration on project 31 -> saved: False
  n_pairs 23 | manual_only False | groups 5 | folds 5
  support {'eat': 10, 'stand': 12, 'walk': 1} | target ['stand', 'eat']
  excluded ['walk']
  baseline f1 0.8199 acc 0.7826 | cv f1 0.8199 acc 0.7826
  best thresholds (in-sample descent) head_down 1.2, rest default
review -> total 24 disagreements 5 rows 5
  17782 stand -> eat | nose_drop=1.15 >= 1.00 | {'nose_drop': 1.1503, 'hoof_offset': 1.3957}
  17783 stand -> eat | nose_drop=1.68 >= 1.00 | {'nose_drop': 1.6793, 'hoof_offset': 1.6699}
  17777 stand -> lie | body_extent=0.07 < 1.10 | {'nose_drop': 0.7471, 'hoof_offset': None}
  17765 walk -> stand | hoof_offset=0.64 >= 0.35, nose_drop=0.04 < 1.00
  17785 eat -> stand | hoof_offset=0.77 >= 0.35, nose_drop=0.79 < 1.00
summary {"anchors_ok": 23, "calibration": {"source": "default", "stale": false},
         "labeled": 24, "manual": 0, "min_per_class": 5, "model": {"exists": true},
         "per_class": {"eat": 10, "stand": 13, "walk": 1}, "weak_classes": {"walk": 1},
         "without_source": 24}
thresholds {"effective": {"active_displacement": 0.6, "active_speed": 1.0,
             "head_down": 1.0, "lie_extent": 1.1, "lie_hoof": 0.35, "walk_speed": 0.25},
            "engine": "rules", "excluded_classes": ["drink"], "metrics": null,
            "source": "default", "stale": false}
```

## Acceptance

1. `--engine rules` → **pass**, `18/23 = 0.783`, matrix as pinned; `--engine legacy` →
   **pass**, `4/23 = 0.174` byte-identical to the S1 gate (output above).
2. Calibration metrics justify the outcome → **pass (read-only evidence)**. On project 31
   the out-of-fold macro-F1 equals the default's (0.8199 both) although the in-sample
   descent found `head_down=1.2`; gain 0.0 < 0.02, so `saved=false`, `reason=
   "no_improvement"`, nothing written, `GET /thresholds` still `source="default"`.
   The save path is proven on synthetic data (`test_calibration_saves_when_better`:
   `saved=true`, stored JSON, `GET /thresholds` returns the stored set; and
   `test_calibration_refuses_on_noise`: 30 identical poses, alternating labels → 50 %,
   `saved=false`, key absent). The endpoint itself was not POSTed: it would open a write
   transaction on the live DB, which the brief forbids.
3. Legacy `behavior_thresholds_31` has no effect → **pass**,
   `test_legacy_key_is_ignored` + `_get_thresholds_cached` no longer reads either v1 key.
4. `GET /thresholds` returns only live values + `source`/`stale`/`engine`/
   `excluded_classes`, no v1 names → **pass** for the endpoint; the frozen
   `test_behavior_api.py` assertion is the blocker (Open questions 1).
5. Browser check → **not verified**: the UI is the other half and I never touch `:8010`.
6. `check_ui_rules.py` → **pass**, no counter above preflight, `main_js_lines` 11803
   (unchanged, no JS touched).
7. `check_i18n.py` → **pass**, 0.
8. Palette command → **frontend**, no backend change needed (project is a request
   argument).
9. Project 31 review → **pass**, `total=24`, `disagreements=5` with exactly the matrix of
   Verified facts (read-only probe above); `tests/test_behavior_rules_project31.py` pins
   the same five ids.
10. Every reason carries numbers → **pass**, e.g. `nose_drop=1.15 >= 1.00`,
    `hoof_offset=0.64 >= 0.35, nose_drop=0.04 < 1.00`, `body_extent=0.07 < 1.10`,
    or `drink_not_producible`.
11. Review modal → **frontend**.
12. `tests/test_shell_contract.py` → **pass**, empty diff, ids/actions untouched (I did not
    open `index.html`).
13. `check_agent_roster.py` → **pass**, clean.
14. Golden contracts → **pass**: `behavior_geometry.py`, `motion_service.py`, `app.py`,
    `schemas.py`, `index.html`, `models.py`, `requirements*` show an empty diff; no
    migration; no dependency; letterbox/normalised space untouched.

## Deviations from the brief

- **Tie-break in the coordinate descent.** The plan fixes the grids and "two passes" but not
  the order inside a grid. I iterate candidates by distance from the current value and keep
  a change only on a strict macro-F1 improvement, so the fit moves the minimum distance
  from the defaults instead of jumping to the extreme of the acceptable band (grid order
  would have picked 0.6 where 0.8 explains the data). Documented in
  `_coordinate_descent` and pinned by `test_calibration_saves_when_better` (`0.35 <
  head_down <= 0.85`).
- **`_CALIB_MIN_CLASS_SUPPORT = 3`** (plan §3.5) is a module constant of
  `behavior_service`, not a `config.py` key, because the brief closes the config list for
  this stage.
- **Calibration measures without motion.** Plan §3.5 does not pass motion; a label
  describes one frame; review and `behavior_audit` judge the same input, and project 31
  has no usable motion. Consequence: `walk`/`active` support is visible but their
  thresholds stay at the defaults unless those labels exist.
- **`data_fingerprint` covers every labelled annotation** (not just the fitted subset), so
  a `manual_only` calibration does not report `stale` immediately. Both sides of the
  comparison use the same set (`_data_fingerprint(_labelled_samples(...))`), pinned by
  `test_calibration_goes_stale_when_a_label_changes`.
- **`stand` reason leads with `hoof_offset=`** (`tests/test_behavior_aliases.py`, a file I
  must not edit, asserts the prefix) and appends the `nose_drop` comparison.
- **`_try_classifier` now receives the canonical map** — the S1 gate's deferred P2-2
  assigned it to S2; one argument, no behaviour change for unmapped projects.
- **`review` rows carry `disagreement: bool`** beyond the brief's row shape (declared in
  the contract so the modal does not have to recompute it).
- **`summary` is tested inside `tests/test_behavior_review.py`** (class-level comment
  explains: both are the panel's read models; the brief's file list has no summary test
  file).

## Blocked on the other half

The panel and the modal must consume the shapes above; nothing in `js/**`, `index.html`,
`style.css`, `i18n.js` is touched by me, and while the old UI is in place
`GET /thresholds` sends the new object, so `js/main.js:8925` (`tv.drink_thr`,
`tv.active_per_frame`) renders `undefined` until the frontend half deletes those wrappers.

- `js/features/behavior-panel.js` (new): render `summary` (counts, `perClass`,
  `weakClasses`, `minPerClass`), call `POST /calibrate` and show
  `metrics.cv_accuracy` vs `metrics.baseline_accuracy` + `saved`, render
  `GET /thresholds.effective` with units keyed `behavior.thresholds.units.torso` /
  `.torsoPerSec`, and render `t("behavior.calibrate.notEnough")` for the
  `{"key", "min_required"}` body (never the Russian `error`).
- `js/features/behavior-review.js` (new): `GET /review?limit=100&only_disagreements=true`,
  columns from `behavior.review.columns.*`, `rows[].reason` shown verbatim (it is already
  the human-readable numeric justification), `rows[].disagreement` for styling,
  `drink_not_producible` rendered via `behavior.review.notProducible`.
- `i18n.js`: the brief's new keys, RU and EN together.
- `js/main.js`: delete `runCalibration`, `resetCalibration`, `showBehaviorThresholds`; keep
  the three `window.*` wrappers as thin resolvers (`_projectModalTarget.id` when the
  settings modal is open, else `currentProjectId`) and one wiring line.
- `index.html`, `style.css`, `docs/design/DESIGN.md`: panel markup and the `c-behavior__*`
  classes, no new ids/`data-action` (537/153 stay).

## Open questions

1. **`tests/test_behavior_api.py::test_thresholds_keep_the_shipped_default_keys` is the one
   blocker.** The brief freezes that file (`git diff` empty) and acceptance 4 forbids the
   keys it pins. Authorise this exact edit (lines 217-225) and the suite is green:
   ```python
       def test_thresholds_keep_the_shipped_default_keys(self):
           project_id = _mk_project("behavior_api_thresholds")

           response = client.get(f"/api/projects/{project_id}/behavior/thresholds")

           assert response.status_code == 200
           body = response.json()
           assert set(body) == {"effective", "source", "metrics", "stale",
                                "engine", "excluded_classes"}
   ```
2. **`services/pipeline_service.py:348` copies `source` into `Annotation.behavior_source`.**
   With `source="rules"` a recompute now stores `"rules"`, outside the documented
   `heuristic | manual | classifier` vocabulary that export, statistics and backup read
   (plan §3.7 says the DB keeps the old words while the API says `"rules"`). The file is
   frozen here, so the translation (`"rules"` → `"heuristic"` before the write) cannot be
   added in my half. Decide: authorise that one-line map, or accept the widened vocabulary.
   `GET /api/projects/{id}/stats` will show a `rules` bucket until it is decided.
3. **`only_disagreements` defaults to `true`.** The brief's example passes it explicitly.
   Confirm the panel wants the disagreement list by default (currently: yes).

## Next-step risk

If question 2 is left open, the first "recompute behaviour" run after this commit writes
`behavior_source="rules"` into rows that export, statistics and backup already carry, and
the value is not in `schemas.py`'s accepted vocabulary for client writes.

## Round 2

Three answers from the orchestrator (2026-12-14): the frozen thresholds assertion is
rewritten, the DB-vocabulary map is added to the pipeline, `only_disagreements` stays
`true`. Delta only — no other file was opened.

### Files changed in this round

```
 tests/test_behavior_api.py      | 19 ++++++++++++---
 tests/test_behavior_source.py   | 90 ++++++++++++++++++++++++++++++++++++++++---
 services/pipeline_service.py    | 10 +++++++--
 3 files changed, 114 insertions(+), 5 deletions(-)
```

(`git diff --numstat`: `17 2` / `88 2` / `9 1`.)

- `tests/test_behavior_api.py` — `TestMovedEndpointsAnswer::test_thresholds_keep_the_shipped_default_keys`
  rewritten to the v2 payload; **name kept**, meaning kept ("a project with no calibration
  answers the shipped defaults"), no other assertion in the file touched:

  ```diff
  -        assert set(body) == {"drink_thr", "active_delta", "active_per_frame",
  -                             "active_bbox_ratio"}
  +        assert set(body) == {"effective", "source", "metrics", "stale",
  +                             "engine", "excluded_classes"}
  +        assert set(body["effective"]) == {"head_down", "lie_hoof", "lie_extent",
  +                                          "walk_speed", "active_speed",
  +                                          "active_displacement"}
  +        assert body["source"] == "default"
  +        assert body["metrics"] is None
  +        assert body["stale"] is False
  +        assert body["engine"] == "rules"
  +        assert body["excluded_classes"] == ["drink"]
  ```

- `services/pipeline_service.py` — one module-level map plus one `.get()` at the write
  (verbatim diff):

  ```diff
   log = logging.getLogger("db")

  +#: API ``source`` -> database ``behavior_source`` vocabulary (plan §3.7).
  +#: The API names the engine that answered (``rules``/``classifier``, S3 adds
  +#: ``ml``); ``Annotation.behavior_source`` keeps the shipped three words that
  +#: export, statistics and backup already read, and ``schemas.py`` rejects any
  +#: other word from a client. An unknown value is passed through unchanged, so a
  +#: future engine becomes one entry here instead of an unlabelled row.
  +_DB_BEHAVIOR_SOURCE = {"rules": "heuristic", "ml": "classifier"}
  +
   PIPELINE_STATE: dict[str, Any] = {
  @@ -347,7 +355,7 @@ def _stage_behavior(db, project_id, mode):
                   # правильный source
                   _src = r.get("source") or "heuristic"
                   try:
  -                    a.behavior_source = _src
  +                    a.behavior_source = _DB_BEHAVIOR_SOURCE.get(_src, _src)
                   except Exception:
                       pass
  ```

  Unknown values pass through, so a future engine is a mapping entry and never a silent
  label; the DB vocabulary is not widened.

- `tests/test_behavior_source.py` — new `TestDatabaseVocabulary` with four tests (the
  predictor is stubbed: no model, no network, no browser):
  - `test_rules_prediction_is_stored_as_heuristic` — one real `_stage_behavior` run with a
    stubbed `source="rules"` predictor: the row is `("eat", "heuristic")` and
    `query(Annotation).filter(behavior_source == "rules").count() == 0` (the API word never
    reaches the column).
  - `test_api_engine_names_map_to_the_database_vocabulary` (parametrised `classifier` →
    `classifier`, `ml` → `classifier`, `heuristic` → `heuristic`).
  - `test_an_unknown_source_passes_through_unchanged` — `mapping.get("future_engine",
    "future_engine") == "future_engine"`.
  The file's module docstring now names the second boundary.

`services/pipeline_service.py` was in my round-1 "untouched" list; it is listed in the
brief's `## Ownership` for `server` since round 2.

### Commands after the delta

```
> py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py \
      tests/test_behavior_rules.py tests/test_behavior_calibration.py \
      tests/test_behavior_rules_project31.py tests/test_behavior_review.py \
      tests/test_behavior.py tests/test_behavior_bbox.py \
      tests/test_keypoint_canonical.py tests/test_idor.py
126 passed in 8.78s                                  EXIT=0

> py -3.13 -m ruff check .
All checks passed!                                  EXIT=0

> python scripts/check_ui_rules.py
emoji 0 | inline_css 285 | important_css 64 | patch_tags 264
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (baseline 12306, hard maximum 12306)
OK: no UI debt regression.                          EXIT=0

> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).  EXIT=0

> python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)         EXIT=0
```

### Frozen-path check

```
> git diff --stat -- tests/test_shell_contract.py js/ index.html style.css i18n.js \
      docs/design/ services/behavior_geometry.py services/motion_service.py app.py \
      schemas.py routers/images.py tests/test_behavior_geometry.py \
      tests/test_motion_time.py tests/test_behavior_audit_thresholds.py models.py \
      requirements.txt requirements.lock
(empty)

> git diff --stat
 config.py                        |  13 +
 routers/behavior.py              |  68 ++--
 scripts/behavior_eval.py         | 162 +++++++--
 services/behavior_service.py     | 759 +++++++++++++++++++++++++++++++++------
 services/pipeline_service.py     |  10 +-
 services/route_permissions.py    |   2 +
 tests/test_behavior.py           | 217 ++++++-----
 tests/test_behavior_api.py       |  19 +-
 tests/test_behavior_bbox.py      |  46 ++-
 tests/test_behavior_source.py    |  90 ++++-
 tests/test_keypoint_canonical.py |  33 +-
 11 files changed, 1139 insertions(+), 280 deletions(-)
```

Every previously frozen path is empty; the only newly touched paths are the three the
orchestrator authorised (`tests/test_behavior_api.py`, `tests/test_behavior_source.py`,
`services/pipeline_service.py`).

### Contract touched

Unchanged for every endpoint, field, status code, config constant and i18n key. The **DB
column semantics are now implemented as plan §3.7 states them** and no longer implied:
`POST /api/images/{id}/predict_behavior` still answers `source: "rules" | "classifier"` and
`engine: "rules" | "ml"`, while `services/pipeline_service` stores
`_DB_BEHAVIOR_SOURCE.get(source, source)` — `rules` → `heuristic`, `ml` → `classifier`,
anything else unchanged — so `Annotation.behavior_source` stays inside
`heuristic | manual | classifier`.

`only_disagreements` defaults to `true` (confirmed by the orchestrator; no code change),
and `disagreement: bool` on a review row is now part of the contract as written above.

