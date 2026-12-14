# Behavior v2 — S3 backend: ML v2 artifact, engine, recompute, model status

- **Run:** `2026-12-13-behavior-v2-s3`
- **Half:** server (`backend-implementer`)
- **Base commit:** `42dd376`
- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s3/brief.md`
- **Date:** 2026-12-14

## Status

done — round 2 closed the one finding: `tests/test_behavior_review.py` joined this half, its summary
key-set assertions now pin this contract's shape, and the whole behaviour set is green (see
`## Round 2`). Everything below is the state after round 2.

## Files changed

- `services/behavior_model.py` — **new**. The ML artifact: `ModelRefused`, `ModelHandle`, `load_model`,
  `predict`, `classifier_report`, `train`, `artifact_directory`, `artifact_path`, `meta_path`,
  `legacy_artifact_path`, `invalidate_model_cache`, plus the private loader/CV/metric helpers.
- `services/behavior_service.py` — engine selection and the model read models: `ENGINE_CHOICES`,
  `DEFAULT_ENGINE`, `BehaviorEngineError`, `_get_engine`, `set_project_engine`,
  `invalidate_engine_cache`, `_engine_decision`, `_answer_from_engine`, `ml_training_set`,
  `_label_fingerprint`, `get_behavior_classifier_meta(db, project_id)`, `_summary_model`;
  `predict_behavior_from_keypoints` rewritten to one engine; `get_behavior_thresholds` /
  `behavior_summary` / `behavior_review` report the engine; the retired ML block
  (`_behavior_features`, `_clf_path`, `_clf_meta_path`, `_try_classifier`,
  `train_behavior_classifier`, `get_behavior_classifier_meta(project_id)`, `behavior_model_exists`,
  `_load_classifier_cached`, `_CLF_CACHE`) removed.
- `routers/behavior.py` — `train_classifier` now calls `behavior_model.train` and maps
  `ModelRefused` → 400; `classifier_meta` passes the session; new `POST …/behavior/engine` and
  `POST …/behavior/recompute`; `predict_behavior` hands its session to the predictor.
- `services/route_permissions.py` — two rows: `POST /api/projects/{id}/behavior/recompute` →
  `pipeline.run`, `POST /api/projects/{id}/behavior/engine` → `project.manage`.
- `config.py` — the six S3 constants (`BEHAVIOR_ML_MIN_SAMPLES`, `BEHAVIOR_ML_MIN_GROUPS`,
  `BEHAVIOR_ML_PROMOTE_GAIN`, `BEHAVIOR_ML_MIN_PROBA`, `BEHAVIOR_ML_MODEL_VERSION`,
  `BEHAVIOR_ML_MAX_SAMPLES`). `BEHAVIOR_ML_MIN_PER_CLASS` is untouched (S2's, reused).
- `tests/test_behavior_model.py` — **new**, 23 tests: refusals (weak class, too few, too many,
  artifact untouched), synthetic success + meta contract, manual-only, grouped-CV interception, both
  gate outcomes, engine exclusivity, `ml_unavailable`, low confidence, legacy artifact, schema/version
  gates, missing meta, corrupt pickle, summary/thresholds/review/classifier_meta, engine switch.
- `tests/test_behavior_recompute.py` — **new**, 11 tests: wire arguments for `empty`/`all`, mode
  clamping, busy 409, `_stage_behavior` writing `behavior_source` for `add`/`replace`, the two RBAC
  rows, and 401/403 for both new writes in team mode.
- `tests/test_behavior_source.py` — only `TestClassifierReadsCanonicalNames` rewritten (see
  `## Deviations`): the same meaning ("a mapped dataset reaches the model as canonical evidence") on
  the v2 artifact and the `behavior_geometry` vector.
- `tests/test_behavior_review.py` — round 2, in scope per brief decision 11: `test_summary_endpoint_shape`
  now pins this contract's key sets (`engine` in the body; the seven `model` keys), and
  `test_summary_counts_labels_and_weak_classes`'s `model` equality moved to the same seven-key shape
  (same meaning: no artifact, every field falsy). No other line of the file changed.

Frozen paths: `git status --porcelain` lists only the nine paths above; every path in the brief's
"must show an empty `git diff`" list is untouched.

## What changed

Brief bullet → change.

1. **Constants** → `config.py` gains the six S3 numbers with their rationale; no second
   `MIN_PER_CLASS`.
2. **Artifact, versions, loader** → `services/behavior_model.py` writes
   `models/behavior/behavior_clf_project_<id>_v2.pkl` + `…_v2.meta.json` atomically (temp + `os.replace`,
   `.pkl` first), caches one unpickled handle per `(pkl, meta, legacy)` file identity, and refuses at
   load time on `model_version != 2`, `feature_schema_version != 1`, a different `feature_names`, empty
   `classes`, a missing/unreadable meta or a raising pickle. The legacy
   `models/behavior_clf_project_<id>.pkl` is never unpickled and is reported `legacy_artifact`.
3. **Training** → `behavior_model.train`: sample selection through
   `behavior_service.ml_training_set` (labelled, non-deleted, ≥1 visible keypoint, measured with
   `measure(..., motion=None, canonical_by_name=…)`, group = the S2 fold group), trainable labels =
   `manual` + `NULL` source, `manual_only` at 20, refusal order (ceiling → sample/group floor → weak
   class) before any fit, `Pipeline(SimpleImputer(median), RandomForestClassifier(200,
   balanced, min_samples_leaf=2, random_state=42))`, `GroupKFold(min(5, n_groups))` OOF, rules baseline
   on the live thresholds over `PRODUCIBLE_CLASSES ∩ classes`, `promoted = oof ≥ rules + 0.05`, meta at
   plan §3.6, 200 body with `manual_only` and `path`.
4. **One engine** → `predict_behavior_from_keypoints` asks `_engine_decision` (configured, effective,
   handle) and `_answer_from_engine`; the confidence veto and the "motion wins" early return are gone;
   `source`/`engine` name the answer; `ml` answers `ml_unavailable` instead of falling back.
5. **Read models** → `behavior_summary` gains `engine{configured,effective}` and the model block
   (`exists` plus `stale/outdated/promoted/version/reason/metrics`, one shape in every state);
   `get_behavior_thresholds` reports the effective engine; `behavior_review` predicts with the
   effective engine (rows can now read `classifier proba=0.87`) while `measurements` stays the rules'
   two numbers; `get_behavior_classifier_meta` is the single `exists`/`stale`/`reason`/`outdated`
   authority.
6. **Recompute** → `POST /behavior/recompute` starts `start_pipeline(mode="add"|"replace",
   enabled_stages={autolabel:False, pose:False, track:False, behavior:True})`, clamps an unknown mode to
   `empty`, maps a running pipeline to 409, and returns `{"status":"started","mode":…}`.
   `pipeline_service` is not edited; its behaviour stage already writes `behavior_source`.
7. **Engine switch** → `POST /behavior/engine` stores `behavior_engine_<id>` in `settings` through
   `settings_service`, validates the word (400) and the `ml` precondition (409), and drops the engine
   cache so the next prediction sees the change.
8. **Permissions** → the two new write paths are in `services/route_permissions.py` (the middleware is
   fail-closed, so an unlisted path would be 403 forever).
9. **Tests** → the three files above; 34 tests across the two new files pass, and the existing behaviour
   set keeps its numbers (project-31 rules 18/23, legacy 4/23).
10. **Round 2 (key sets)** → `behavior_summary`'s `model` block always carries the contract's seven keys
    (`exists/stale/outdated/promoted/version/reason/metrics`), with falsy values and `None` when nothing
    is trained; `tests/test_behavior_review.py`'s two `model` shape assertions and
    `test_summary_endpoint_shape`'s body key set now pin that contract. The brief's example is now what
    the code returns in every state.

## Contract touched

Everything below is what the code does today; it is the block to paste into the frontend prompt.

### Config constants (`config.py`)

```python
BEHAVIOR_ML_MIN_SAMPLES   = 20
BEHAVIOR_ML_MIN_GROUPS    = 3
BEHAVIOR_ML_PROMOTE_GAIN  = 0.05
BEHAVIOR_ML_MIN_PROBA     = 0.55
BEHAVIOR_ML_MODEL_VERSION = 2
BEHAVIOR_ML_MAX_SAMPLES   = 10000
# BEHAVIOR_ML_MIN_PER_CLASS = 5 (S2, reused, not redeclared)
```

Units: macro-F1/accuracy are fractions 0..1 rounded to 4 decimals; `per_class` numbers are rounded to
4 decimals; `confidence` is a raw probability 0..1.

### Artifact

- `os.path.join(config.MODEL_DIR, "behavior", f"behavior_clf_project_{project_id}_v2.pkl")`
- same name with `.meta.json`; the directory is created on save.
- Legacy, never loaded, reported stale: `models/behavior_clf_project_<id>.pkl`.
- `meta.json` keys (exactly, verified on disk):
  `model_version, feature_schema_version, project_id, object_class, feature_names, classes,
  weak_classes, n_samples, n_groups, metrics, promoted, sklearn_version, trained_at,
  data_fingerprint`.
  `feature_names == list(behavior_geometry.feature_names())` (15 names, `speed`/`displacement` etc.).
  `weak_classes` is `{}` on a saved artifact by construction (a weak class refuses the fit).
- `metrics = {oof_macro_f1, oof_accuracy, rules_macro_f1, rules_accuracy, per_class, confusion}`;
  `per_class = {cls: {precision, recall, f1, support}}`;
  `confusion = [[true, predicted, count], …]` for every non-zero cell, sorted lexicographically.
- `promoted` is computed from the **reported** (rounded) `oof_macro_f1`/`rules_macro_f1`, so
  `promoted == (metrics.oof_macro_f1 >= metrics.rules_macro_f1 + 0.05)` always holds.

### `POST /api/images/{image_id}/predict_behavior` (path, body, right unchanged: `model.inference`)

Response keys unchanged (`behavior, confidence, reason, motion, diag, received_names,
deprecated?, warning?`), now plus `source` (`rules`|`classifier`) and `engine` (`rules`|`ml`).
`diag` is the frame's measurements on every branch and always carries `diag.bbox_provided`.
`deprecated` (when present) always means `bbox is None`; `warning` is only on a rules answer without a
bbox, as shipped.

| project engine (`summary.engine.configured`) | usable artifact | result |
| --- | --- | --- |
| `auto` | none / unloadable / stale / not promoted | `source="rules"`, `engine="rules"` |
| `auto` | usable + promoted | model when `confidence >= 0.55` (`source="classifier"`, `engine="ml"`, `reason="classifier proba=0.xx"`), else rules |
| `rules` | any | rules, artifact untouched on disk |
| `ml` | none / unloadable / stale | `behavior: null, confidence: 0.0, reason: "ml_unavailable", source: "classifier", engine: "ml"` |
| `ml` | usable, below 0.55 | same `ml_unavailable` answer |

The engine word is read from the project's settings **when a session reaches the predictor**; on a
path with no session (`project_id` only) the engine is `auto`.

### `GET /api/projects/{id}/behavior/summary` → `annotation.write`

```json
{
  "labeled": 24, "manual": 0, "without_source": 24,
  "per_class": {"eat": 10, "stand": 13, "walk": 1},
  "anchors_ok": 23, "min_per_class": 5, "weak_classes": {"walk": 1},
  "calibration": {"source": "default", "stale": false},
  "engine": {"configured": "auto", "effective": "rules"},
  "model": {"exists": false, "stale": false, "outdated": false, "promoted": false,
            "version": null, "reason": null, "metrics": null}
}
```

- All S2 keys are unchanged and keep their meaning.
- `engine.configured` is the stored word (`auto` when nothing is stored or unreadable);
  `engine.effective` is what the next prediction uses: `ml` for configured `ml` with a loadable
  artifact, or `auto` with a loadable **promoted** one; `rules` otherwise.
- `model` **always** carries exactly these seven keys — the same shape with or without an artifact, so
  the panel never branches on a missing key: `exists` false when neither artifact exists; `stale` true
  when an artifact exists but cannot be loaded, with `reason` one of `"feature_schema_mismatch" |
  "model_version_mismatch" | "legacy_artifact" | "meta_missing" | "unreadable"` and
  `promoted=false`/`version=null`/`metrics=null`; `outdated` true when the stored `data_fingerprint`
  differs from the current label fingerprint (a retrain hint — it does **not** stop the engine);
  `promoted`/`version`/`metrics` come from the meta.
- `weak_classes` counts every labelled frame (S2 rule); the training refusal counts the trainable
  subset (manual + no source). Names agree; counts can differ when machine labels exist.

### `GET /api/projects/{id}/behavior/classifier_meta` → `annotation.write`

- No artifact: `{"exists": false}` (unchanged shape).
- Usable: `{"exists": true, "stale": false, "outdated": <bool>, "reason": null, "version": 2,
  "promoted": <bool>, "metrics": {...}}` **plus every meta key**
  (`model_version, feature_schema_version, project_id, object_class, feature_names, classes,
  weak_classes, n_samples, n_groups, sklearn_version, trained_at, data_fingerprint`).
- Present but unusable: `{"exists": true, "stale": true, "outdated": false, "reason": "<enum>",
  "promoted": false, "version": null, "metrics": null}`.
- Never 404, never 500 for a corrupt file.

### `POST /api/projects/{id}/behavior/train_classifier` → `model.manage`

200 (observed on a 2-class project):

```json
{"trained": true, "promoted": true, "n_samples": 20, "classes": ["eat","stand"],
 "manual_only": false, "path": "<absolute .pkl path>",
 "metrics": {"oof_macro_f1": 1.0, "oof_accuracy": 1.0, "rules_macro_f1": 0.3333,
             "rules_accuracy": 0.5,
             "per_class": {"eat": {"precision": 1.0, "recall": 1.0, "f1": 1.0, "support": 10},
                           "stand": {"precision": 1.0, "recall": 1.0, "f1": 1.0, "support": 10}},
             "confusion": [["eat","eat",10], ["stand","stand",10]]}}
```

400 bodies (FastAPI wraps them: the JSON body is `{"detail": {…}}`):

- weak class: `{"key":"error.mlNotEnoughClassSamples","fallback":"Every class needs enough labelled
  frames to be learned","missing":{"walk":1},"min_per_class":5}`
- too few: `{"key":"error.mlNotEnoughSamples","fallback":"Not enough labelled frames to train a
  model","n_samples":6,"n_groups":6,"min_samples":20,"min_groups":3}`
- too many: `{"key":"error.mlTooManySamples","fallback":"Too many labelled frames to fit in a
  request; train on a smaller project","n_samples":12000,"max_samples":10000}`

A refusal fits nothing, writes nothing and leaves an existing artifact byte-identical.
`n_samples`/`n_groups` in the "too few" body are the trainable set actually used
(`manual_only` projects: the manual subset). `path` is an absolute path (shipped behaviour, contract).

### `POST /api/projects/{id}/behavior/recompute` → `pipeline.run` (new)

- Body `{"mode": "empty" | "all"}`; missing/unknown/non-string mode clamps to `"empty"` (never 422 for
  the mode).
- `"empty"` → `start_pipeline(project_id, mode="add", enabled_stages={"autolabel": False,
  "pose": False, "track": False, "behavior": True})`; `"all"` → same with `mode="replace"`.
- 200 `{"status": "started", "mode": "empty"|"all"}` (echoes the request's word).
- 409 `{"detail": {"key": "behavior.recompute.busy", "fallback": "Pipeline is running"}}`.
- Progress: unchanged `GET /api/projects/{id}/pipeline/status` (`status`, `progress`, `message`, `log`,
  `stage_results`); the behaviour stage's own final line is `Behavior завершён: установлено N,
  пропущено M` and the stage log line is `Stage 4/4: behavior → done`.
- The stage writes `Annotation.behavior_source`: rules → `heuristic`, model → `classifier` (never
  `rules`).

### `POST /api/projects/{id}/behavior/engine` → `project.manage` (new)

- Body `{"engine": "auto" | "rules" | "ml"}`; stored in `settings` key `behavior_engine_<id>`.
- 200 `{"project_id": 1, "engine": "auto"}`.
- 400 `{"detail": {"key": "error.badEngine", "fallback": "Unknown engine"}}` (incl. a missing body).
- 409 `{"detail": {"key": "error.mlUnavailable", "fallback": "No trained model"}}` for `ml` with no
  loadable artifact; the stored word does not change.

### `GET /api/projects/{id}/behavior/thresholds` → `annotation.write`

Shape unchanged; `engine` now reports the **effective** engine (`"rules"|"ml"`) instead of the
hardcoded `"rules"`. `source`, `metrics`, `stale`, `excluded_classes` and the six threshold keys are
unchanged.

### `GET /api/projects/{id}/behavior/review` → `annotation.write`

Shape unchanged (`rows[]` with `annotation_id, image_id, filename, animal_id, human, predicted,
confidence, reason, measurements{ nose_drop, hoof_offset }, disagreement`; `total`, `disagreements`,
`limit`). `predicted`/`confidence`/`reason` now come from the effective engine
(`reason = "classifier proba=0.87"` under a model; `"ml_unavailable"` under `ml` without one);
`measurements` stays the rules' two numbers; sorting unchanged.

### `POST /api/images/{id}/behavior_audit` → `model.inference`

Shape unchanged; the per-frame prediction it compares follows the same engine table.

### Backend `key` strings the client translates

`error.mlNotEnoughClassSamples`, `error.mlNotEnoughSamples`, `error.mlTooManySamples`,
`error.mlUnavailable`, `error.badEngine`, `behavior.recompute.busy`.

## Threat surface

- **Auth / RBAC:** two new write endpoints. `POST …/behavior/recompute` is `pipeline.run`,
  `POST …/behavior/engine` is `project.manage` (both fail closed in `route_permissions`); both call
  `check_project_access` (401 without a session, 403 without project access — tested in team mode).
  No existing right is loosened.
- **IDOR:** the engine word and the artifact are addressed by the `{id}` project of the path, verified
  by `check_project_access`; the predictor still derives the project from the **image**, never from the
  client.
- **Path traversal:** artifact paths are `os.path.join(MODEL_DIR, "behavior", f"…_{int(project_id)}_v2
  …")` — the only user-controlled part is cast to `int`; the legacy path likewise. No request field
  reaches a filesystem path.
- **Deserialisation:** `pickle.load` runs only on files under `MODEL_DIR/behavior` that the training
  endpoint wrote; the meta is validated (version, schema, feature names, classes) **before** the
  pickle is evaluated, so a foreign artifact is never unpickled.
- **Secrets / logs / exports:** no PII, no paths and no file content in a log line (the save-failure
  log names the exception type, not the path); the one absolute path in a response is the documented
  `train_classifier.path` for a `model.manage` caller (shipped behaviour, kept by contract).
- **SSRF / XSS:** untouched — no outbound call, no HTML, response bodies are JSON.
- **Unbounded work:** the fit is refused above `BEHAVIOR_ML_MAX_SAMPLES`; the recompute runs in the
  existing pipeline thread, never in the request; a running pipeline is a 409.

## Skills used

None. The brief is a planned contract with the affected modules named, so no
`systematic-debugging`, `graphify` or `context7` lookup was needed; scikit-learn usage is pinned by the
plan (`GroupKFold`, `SimpleImputer`, `Pipeline`, `RandomForestClassifier`) and verified by running it
(1.8.0, locally). One failure during the work was read directly from the traceback (`KeyError:
'behavior'` — the sample dict key is `human`, not `behavior`); no debug skill was required.

## Evidence

```
py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py \
    tests/test_behavior_review.py tests/test_behavior_api.py tests/test_behavior_source.py
73 passed in 29.55s

py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
34 passed in 23.83s

py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py \
    tests/test_behavior.py tests/test_behavior_bbox.py tests/test_behavior_rules.py \
    tests/test_behavior_calibration.py tests/test_behavior_review.py \
    tests/test_behavior_rules_project31.py tests/test_keypoint_canonical.py \
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py \
    tests/test_i18n_contract.py tests/test_behavior_audit_thresholds.py tests/test_idor.py
269 passed in 17.10s

py -3.13 -m ruff check .
All checks passed!

py -3.13 -m ruff check services/behavior_model.py services/behavior_service.py \
    routers/behavior.py config.py
All checks passed!

py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports
(no error in services/behavior_model.py, services/behavior_service.py, routers/behavior.py, config.py;
`mypy-baseline` is not installed in this environment, so the pre-existing baseline could not be applied
— the filter shows no new error in the touched files)

python scripts/check_ui_rules.py
emoji 0 | inline_css 283 (baseline 300) | important_css 64 (64) | patch_tags 262 (267)
raw_hex_css 48 (79) | cyrillic_html 0 | window_globals 513 (516)
main_js_lines 11784 (baseline 12306)  -> OK: no UI debt regression.

python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)

npm run typecheck:features
tsc --noEmit -p tsconfig.features.json   (clean)

py -3.13 scripts/behavior_eval.py --project 31 --engine rules   -> exit 0
agreement 18/23 = 0.783 ; other motion path (predict): 13/23 = 0.565   (unchanged)

py -3.13 scripts/behavior_eval.py --project 31 --engine legacy  -> exit 0
agreement 4/23 = 0.174 ; other motion path (predict): 1/23 = 0.043    (unchanged, the S1 baseline)
```

Project-31 fixture through the new trainer (scratch `DATA_ROOT`, the 24 committed fixture records
loaded into a scratch SQLite database, no server, no repo write):

```
project 1 annotations 24
REFUSED {"fallback": "Every class needs enough labelled frames to be learned",
         "key": "error.mlNotEnoughClassSamples", "min_per_class": 5,
         "missing": {"walk": 1}}
artifact: False meta: False
report: {"exists": false}
```

Synthetic success + gate + engine, observed over HTTP in a scratch instance (2-class project the rules
cannot separate):

```
TRAIN 200 {"trained": true, "promoted": true, "n_samples": 20, "manual_only": false,
           "metrics": {"oof_macro_f1": 1.0, "oof_accuracy": 1.0,
                       "rules_macro_f1": 0.3333, "rules_accuracy": 0.5, ...}}
SUMMARY engine {"configured": "auto", "effective": "ml"},
        model {"exists": true, "stale": false, "outdated": false, "promoted": true,
               "version": 2, "reason": null, "metrics": {...}}
THRESHOLDS engine ml
```

### `:8010` / browser

Not touched. The brief forbids children from starting, restarting or probing the instance, and the
running process still holds the pre-S3 code (calling it would train a legacy `.pkl`). Acceptance 1 is
proven on the project-31 fixture data above (identical to project 1's fixture in the demo database) and
acceptance 2/5/6 on synthetic data through the real HTTP layer; acceptance 8 (browser) is the
orchestrator's after the restart.

## Acceptance

1. **Project 31 refusal** — **pass**. Fixture-driven run above: 400-class `ModelRefused` with
   `missing == {"walk": 1}`, `min_per_class == 5`, no `.pkl`/`.meta.json`. Same pinned by
   `test_train_refuses_without_min_per_class` over HTTP.
2. **Synthetic success** — **pass**. `test_train_succeeds_on_synthetic`: 200, `trained is true`,
   `_v2.pkl` + `_v2.meta.json` exist, `feature_schema_version == 1`, `model_version == 2`,
   `feature_names == behavior_geometry.feature_names()`, `metrics.oof_macro_f1` / `rules_macro_f1` /
   `confusion` / `per_class` present, `promoted` equals the gate's verdict (both gate outcomes are
   pinned separately).
3. **Legacy artifact never predicts** — **pass**. `test_old_artifact_is_stale`:
   `exists=True, stale=True, reason="legacy_artifact"`, and `predict_behavior_from_keypoints` answers
   `source == "rules"` with `engine=auto`.
4. **Schema/version gate** — **pass**. `test_schema_or_version_mismatch_is_stale` (999 →
   `feature_schema_mismatch`, 1 → `model_version_mismatch`), plus `meta_missing` and `unreadable`
   (the last one also over HTTP: 200, not 500).
5. **Grouped CV has no leakage** — **pass**. `test_grouped_cv_has_no_leakage` intercepts
   `behavior_model._grouped_split`, then asserts each group lies wholly inside exactly one test fold
   and every sample is tested once.
6. **Engine selection is exclusive** — **pass**. `test_promoted_model_is_used…` (auto → classifier/ml,
   rules → rules with the artifact still on disk), `test_engine_ml_without_a_model_answers_ml_unavailable`
   (`behavior is None`, `reason == "ml_unavailable"`), `test_low_confidence_falls_back_to_rules`,
   `test_engine_switch_is_stored_and_validated` (400 bad word, 409 `ml` without a model, stored word
   still `auto`).
7. **Recompute runs only the behaviour stage** — **pass**. `test_recompute_starts_only_behavior_stage`
   (exact `enabled_stages`, `add`/`replace`), `test_a_running_pipeline_is_a_conflict` (409),
   `test_recompute_sets_source` (`add` fills the empty frame only, `replace` rewrites both; stored
   source ∈ {`heuristic`,`classifier`}, never `rules`).
8. **Browser check on `:8010`** — **not verified here** (orchestrator-owned; see `Evidence`).
9. **Counters and i18n** — **pass** for the server half: every counter at or below preflight,
   `main_js_lines 11784` unchanged, `check_i18n.py` 0, `check_agent_roster.py` clean,
   `npm run typecheck:features` clean. `index.html` untouched (537 ids / 153 actions unchanged).
10. **Permissions** — **pass**. `test_new_write_paths_are_registered` (`pipeline.run`,
    `project.manage`) and `test_both_writes_require_a_session_and_project_access` (401/403 in team
    mode; the admin switch answers 200).
11. **No golden contract touched** — **pass**. Empty diff for `services/behavior_geometry.py`,
    `services/behavior_rules.py`, `services/motion_service.py`, `services/pipeline_service.py`,
    `services/settings_service.py`, `models.py`, `schemas.py`, `app.py`, `scripts/behavior_eval.py`,
    `tests/test_behavior_api.py`, `tests/test_shell_contract.py`, `tests/fixtures/**`,
    `requirements*.txt`; no migration, no new dependency, letterbox untouched. `tests/test_behavior_review.py`
    is no longer on that list (brief decision 11) and its diff is exactly the two summary key-set hunks.
12. **Tests are rewritten, never weakened** — **pass**. The two `TestClassifierReadsCanonicalNames` tests
    keep their names and meaning on the v2 artifact (the un-mapped frame reaches the model with a
    missing nose and the rules answer); `test_summary_endpoint_shape` keeps its meaning ("the endpoint
    answers this contract's key set") and `test_summary_counts_labels_and_weak_classes` keeps its
    ("no model, nothing pending") on the fixed seven-key block; nothing deleted, skipped or relaxed.

## Deviations from the brief

1. **Round 2 retired the only inherited deviation.** Round 1 returned `summary.model == {"exists":
   false}` when nothing was on disk (to keep S2 bytes and a frozen equality). After brief decision 11 the
   block always carries this contract's seven keys; there is no conditional shape any more.
2. **`feature_names` is part of the load gate.** Beyond the brief's list I also refuse an artifact
   whose stored `feature_names` differ from `behavior_geometry.feature_names()` (reported
   `feature_schema_mismatch`). Same schema number with a different vector would feed the model the
   right number of wrong numbers; fail closed.
3. **`train_classifier` no longer re-queries the project for a 404.** `check_project_access` already
   answers 404 for a missing/deleted project, so the duplicate query (and the `Project` import) is
   gone. Same answers.
4. **`predict_behavior` now passes its session to the predictor** (`db=db`). Without it the predictor
   cannot read the project's engine word or its ADR-0025 canonical map (the S1 P2-2 deferred item) and
   opens a second connection for the thresholds anyway. The image's project is still the only source of
   truth; the frozen "thresholds looked up for the image's project" test passes unchanged.
5. **`invalidate_thresholds_cache` also drops the engine cache.** `services/project_service.
   _purge_projects` (frozen for this stage) already calls it, and a reused project id must not inherit
   a deleted project's engine — the same defect the thresholds cache had in S2. Dropping a cache entry
   never changes a stored value.
6. **The `data_fingerprint` is over every labelled annotation**, not only the rows that entered the fit.
   A `manual_only` project's meta would otherwise be "outdated" from the moment it was written, because
   `outdated` compares against the same all-labelled fingerprint.
7. **The rules baseline is a plain rules pass over the training rows**, not a per-fold re-derivation of
   thresholds (the thresholds are the project's live ones, per the brief). Only the model is
   cross-validated; the calibration (S2) remains the thing that tunes thresholds by CV.

## Decisions taken inside the brief

- **`ml_training_set` lives in `behavior_service`**, `train` calls it lazily: the DB module stays the
  only DB module, and `behavior_model` stays filesystem + scikit-learn. No import cycle (`behavior_model`
  imports `behavior_service` only inside `train`).
- **The engine word is cached for 60 s** (the thresholds' TTL) and invalidated by
  `set_project_engine` and by `invalidate_thresholds_cache`; otherwise the pipeline would issue one
  settings SELECT per frame.
- **`confusion` cells are sorted** by `(true, predicted)` and emitted only when non-zero, so the meta
  diffs stably between runs.
- **No `n_jobs=-1`** on the forest: the plan's estimator spec has no `n_jobs`, and a request-path fit
  should not saturate the host. Fit time on the 30-row fixture is well under a second.
- **`weak_classes` is `{}` in a saved meta** (a weak class refuses before the fit); the key is kept
  because plan §3.6 names it, and the comment says why.
- **Engine `ml` bypasses `promoted`** (it is the debug switch: any loadable artifact answers), while
  `auto` requires promotion. `rules` never loads the artifact.
- **`BehaviorEngineError` / `ModelRefused`** carry the `status_code`/body so routers stay thin
  (`validate → service → response`) and no service imports FastAPI.
- **`GET /classifier_meta` computes `outdated` via `_label_fingerprint`** (one id/label/source query, no
  keypoints, no measurement), so the read model stays cheap and byte-identical to the fingerprint the
  training wrote.
- **Tests clear the three behaviour caches per test** (model, thresholds, engine), so project ids reused
  by SQLite cannot leak a cached artifact or engine word between tests.

## Deferred

1. **Single-class training is not refused** — confirmed by brief decision 12: the plan enumerates only
   the weak-class, sample-count and fold-group refusals, so a fourth one is out of scope here. A project
   with ≥20 labels of one behaviour can therefore train and be promoted, after which the model answers
   that class everywhere. Recorded for S4/ADR-0026; not implemented.
2. **`scripts/behavior_eval.py --engine ml` keeps its "not available in this stage (S3)" text**, which
   is now stale. The brief puts the script out of scope; S4 owns the wording and `--engine ml`.
3. **The model trains on the annotation's own bbox and is asked with the request's bbox.** A caller that
   predicts without a `bbox` feeds the model different frame-geometry features (`cx/cy/w/h/aspect`)
   from the ones it learned; the rules answer is unaffected and `auto` still abstains only when the
   model is unsure. Documented, not silently "fixed" by retraining on a second vector.
4. **`README.md`, `js/changelog.js`, `version.py` still describe the retired `.pkl` / `>60 %` veto.**
   S4 owns the documentation and version, and both are outside this half's files.

## Blocked on the other half

none. The panel the brief specifies (`js/features/behavior-panel.js`, `index.html`, `style.css`,
`i18n.js`, `js/main.js`) consumes only the payloads above; nothing in the server half requires a UI
change to be correct.

## Open questions

none. Round 1's two questions are answered: `tests/test_behavior_review.py` is now this half's (brief
decision 11, done in round 2), and a two-class minimum is explicitly not part of this stage (decision
12, recorded in `## Deferred`).

## Next-step risk

The frontend is written from `## Contract touched`; `summary.model` now has one shape in every state, so
the remaining divergence risk is a panel that re-derives `classifier_meta`'s "no artifact" answer
(`{"exists": false}` alone, unchanged by contract) from `summary`'s seven-key block — they deliberately
differ.

## Round 2 (2026-12-14, second pass)

### What changed

- **`summary.model` is now one shape.** `services/behavior_service.py::_summary_model` always returns
  `{exists, stale, outdated, promoted, version, reason, metrics}` — falsy values and `None` when nothing
  is trained. Round 1's conditional `{"exists": false}` block is gone; the brief's JSON example is what
  the endpoint returns in every state. No other endpoint changed.
- **`tests/test_behavior_review.py` is in scope** (brief decision 11):
  - `test_summary_endpoint_shape`: the body key set now includes `engine`, and
    `set(body["model"]) == {"exists", "stale", "outdated", "promoted", "version", "reason", "metrics"}`;
    its `200` and `calibration == {"source": "default", "stale": False}` assertions are untouched.
  - `test_summary_counts_labels_and_weak_classes` also pinned the old `model` shape
    (`== {"exists": False}`). Decision 11 says "nothing else in the file changes", which cannot hold
    once the block is a fixed seven-key shape; the round-2 instruction to fix other in-scope assertions
    "the same way (same meaning)" governs. It now asserts the seven-key dict with falsy values and a
    dated comment naming decision 11. No test removed, skipped or weakened.
  - Nothing else in the file changed (`git diff` on it is those two hunks).
- **`tests/test_behavior_model.py`** carries the same updated equality in
  `test_summary_counts_labels_and_reports_the_engine` (my own test, same meaning).
- **Checked every other assertion that could pin the old shapes**: `grep` over `tests/` for
  `summary["model"]`, `set(body["model"])`, `{"exists": False}` and `engine == "rules"` leaves only
  - `test_behavior_api.py:215` — `classifier_meta`'s no-artifact body, still `{"exists": False}` **by
    contract** ("unchanged shape; nothing else"); frozen file, no edit needed, test green;
  - `test_behavior_api.py:239`, `test_behavior_calibration.py:205`, `test_behavior.py:187` — "a project
    with no artifact reports `engine == "rules"`", which is the effective-engine contract, still true;
    no edit needed. Frozen and green.

### Evidence

```
py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py \
    tests/test_behavior_review.py tests/test_behavior_api.py tests/test_behavior_source.py
73 passed in 29.55s

py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
34 passed in 23.83s

py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py \
    tests/test_behavior.py tests/test_behavior_bbox.py tests/test_behavior_rules.py \
    tests/test_behavior_calibration.py tests/test_behavior_review.py \
    tests/test_behavior_rules_project31.py tests/test_keypoint_canonical.py \
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py \
    tests/test_i18n_contract.py tests/test_behavior_audit_thresholds.py tests/test_idor.py
269 passed in 17.10s

py -3.13 -m ruff check .
All checks passed!
```

`git status --porcelain` (round 2): `M config.py`, `M routers/behavior.py`,
`M services/behavior_service.py`, `M services/route_permissions.py`, `M tests/test_behavior_source.py`,
`M tests/test_behavior_review.py`, plus the three new modules/tests and this run directory. Every other
path the brief freezes is untouched.

### Still open

none blocking. The deferred items stand as listed above (single-class projects → S4/ADR-0026;
`behavior_eval --engine ml` wording → S4; bbox-geometry caveat; README/changelog/version → S4).
