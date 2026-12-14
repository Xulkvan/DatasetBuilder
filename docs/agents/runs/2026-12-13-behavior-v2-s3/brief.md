# Behavior v2 — S3: ML v2 (artifact, CV, gate), recompute, model status

- **Id:** 2026-12-13-behavior-v2-s3
- **Date:** 2026-12-14
- **Source:** plan `docs/behavior-v2-plan.md` §`S3`
- **Class:** planned
- **Split:** sequential (`backend-implementer` defines the contract → `frontend-implementer` consumes it)
- **Audit plan:** code+visual+security. The plan says `code+visual`; `services/route_permissions.py` gains two
  write rights (`POST /behavior/recompute` → `pipeline.run`, `POST /behavior/engine` → `project.manage`)
  and the diff reaches a security surface, so a security audit is mandatory, not optional.
- **ADR:** required by the stage. **Number 0026 is reserved by the orchestrator.** This stage does **not**
  write `docs/adr/**` (see "Decisions I made" #1); S4 creates `docs/adr/0026-behavior-engine-v2.md` and
  must cover the ML artifact policy this stage implements.
- **Base commit:** `42dd376` (behavior-v2: S2 — rules and calibration v2, review mode)

## Goal

"Train ML classifier" either really trains a model that beats the rules on held-out data, or refuses with
the exact reason. The artifact is versioned and is refused at load time when its feature schema or model
version is foreign; a legacy `.pkl` is never used; one project-level engine choice (`auto`/`rules`/`ml`)
replaces the confidence veto; and "Recompute behaviour" applies the engine in the background and writes
`behavior_source`.

After this commit: on project 31 (24 labels, `walk: 1`) training answers **400** with
`missing={"walk": 1}`; on synthetic data (3 classes × 10, 5 groups) it trains, computes grouped OOF
metrics, and applies the promotion gate; `engine=auto` with no promoted model predicts rules; a legacy
`models/behavior_clf_project_<id>.pkl` changes nothing; the settings panel shows model status, the engine
switch, and the recompute choice with progress.

## Non-goals

- Rules, thresholds and calibration are not touched (S2 owns them).
- No training on unlabelled frames, no drinking-zone geometry.
- No YOLO inference, training or model download. RandomForest on the fixture/demo data is allowed by the
  owner (plan §4).
- No new dependency: `scikit-learn` 1.8.0 and `numpy` 2.2.5 are installed and used.
- Golden contracts of `AGENTS.md` §2 are untouched: 640 letterbox, normalised annotations, additive
  migrations only, fail-closed security, offline assets. No `models.py` change is needed.
- `js/main.js` keeps its hard ratchet: it must not grow; it is expected to fall (legacy ML status and
  train code move out).
- No new `id` and no new `data-action` in `index.html` — the shell contract pins 537 ids / 153 unique
  actions (`tests/test_shell_contract.py`, not in scope, must pass unchanged).

## Stage S3 — verbatim from `docs/behavior-v2-plan.md`

### S3 — ML v2: честная кросс-валидация, гейт, версия артефакта, пересчёт

**Класс:** planned · **Split:** sequential (backend → frontend) ·
**Audit:** code+visual · **ADR:** нужен, номер назначает оркестратор

#### Цель

«Обучить ML-классификатор» либо действительно обучает модель, которая
лучше правил на отложенных данных, либо честно отказывается с точной
причиной. Модель версионирована, проверяется при загрузке и применяется
одним явным действием «Пересчитать поведение».

#### Не-цели

- Не менять правила (S2).
- Не обучать на неразмеченных кадрах.
- Не добавлять зону поилки.

#### Файлы

- Create: `services/behavior_model.py`
- Modify: `services/behavior_service.py` (выбор движка, `_try_classifier`
  → `behavior_model.predict`)
- Modify: `routers/behavior.py` (`train_classifier`,
  `classifier_meta`, `recompute`, `engine`)
- Modify: `config.py` (константы ML)
- Extend: `js/features/behavior-panel.js` (статус модели, движок,
  пересчёт; отдельный модуль не нужен — DOM общий)
- Modify: `js/main.js` (`_autoDetectBehavior`: не пропускать молча
  рамки с уже заданным поведением — диалог «только пустые /
  перезаписать N»)
- Modify: `index.html`, `style.css`, `i18n.js` (wiring и тексты)
- Create: `tests/test_behavior_model.py`
- Create: `tests/test_behavior_recompute.py`
- Modify: `services/route_permissions.py`
  (`POST /behavior/recompute` → `pipeline.run`,
  `POST /behavior/engine` → `project.manage`)

#### Константы

```python
BEHAVIOR_ML_MIN_SAMPLES = 20
BEHAVIOR_ML_MIN_PER_CLASS = 5
BEHAVIOR_ML_MIN_GROUPS = 3
BEHAVIOR_ML_PROMOTE_GAIN = 0.05
BEHAVIOR_ML_MIN_PROBA = 0.55
BEHAVIOR_ML_MODEL_VERSION = 2
```

#### Алгоритм обучения

1. Собрать `Sample(annotation_id, group, behavior, measurements)`; только
   `behavior_source='manual'`; для старых проектов без источника — все
   метки + `manual_only:false`.
2. `weak = {class: count < BEHAVIOR_ML_MIN_PER_CLASS}`. Если `weak` не
   пуст → **400** `{key:"error.mlNotEnoughClassSamples",
   fallback, missing: weak, min_per_class: 5}`; ничего не обучать.
3. Если `len(samples) < 20` или `n_groups < 3` → 400 с точными числами.
4. `X = [feature_vector(m)]`, `y = behavior`; `Pipeline([("impute",
   SimpleImputer(strategy="median")), ("rf", RandomForestClassifier(
   n_estimators=200, class_weight="balanced", min_samples_leaf=2,
   random_state=42))])`.
5. `GroupKFold(n_splits=min(5, n_groups))` → OOF-предсказания → метрики:
   macro-F1, accuracy, per-class P/R, confusion.
6. Правила на тех же фолдах — `rules_macro_f1`, `rules_accuracy`.
7. `promoted = oof_macro_f1 >= rules_macro_f1 + 0.05`.
8. Сохранить `.pkl` + `.meta.json` (атомарно: temp + `os.replace`).
9. Ответ: `{trained, promoted, n_samples, classes, metrics}`.

#### Предсказание

```python
def load_model(project_id) -> ModelHandle | None
# None если файла нет, meta отсутствует, version != 2,
# feature_schema_version != 1, classes пусты
def predict(project_id, measurements) -> dict | None
# {"behavior", "confidence", "source":"classifier"} или None
```

`behavior_service.predict_behavior_from_keypoints`:

```
engine = behavior_engine_<id> ("auto")
if engine in ("auto","ml"):
    handle = load_model(project_id)
    if handle and (engine=="ml" or handle.promoted):
        pred = handle.predict(...)
        if pred: return pred
    if engine == "ml": raise/return reason "ml_unavailable"
return rules_prediction
```

Уверенность модели < `BEHAVIOR_ML_MIN_PROBA` → `None` (падаем в правила).
Это не «вето эвристики»: источник по умолчанию один, а низкая
уверенность — явный сигнал «модель не знает этот кадр».

#### Пересчёт

`POST /api/projects/{id}/behavior/recompute` `{mode:"empty"|"all"}`
→ `start_pipeline(project_id, mode="add"|"replace",
enabled_stages={"autolabel":False,"pose":False,"track":False,"behavior":True})`.
409, если пайплайн уже идёт. Прогресс — существующий
`GET /pipeline/status`; UI опрашивает его, как «Полная разметка».
`behavior_source` выставляет `pipeline_service` (уже умеет): правила →
`heuristic`, модель → `classifier`. `pipeline_service` не меняется.

#### Тесты

1. `test_train_refuses_without_min_per_class`: 3 класса, walk=1 → 400,
   `missing == {"walk": 1}`, файл не создан.
2. `test_train_succeeds_on_synthetic`: 3 класса × 10, 5 групп →
   `trained=true`, meta с `feature_schema_version=1`.
3. `test_grouped_cv_has_no_leakage`: все кадры группы в одном фолде
   (проверить через перехват индексов или OOF по группам).
4. `test_promotion_gate`: модель, которая не лучше правил → `promoted=false`.
5. `test_promoted_model_is_used`: `engine=auto` + promoted → `source="classifier"`;
   `engine=rules` → `source="rules"`.
6. `test_low_confidence_falls_back_to_rules`.
7. `test_old_artifact_is_stale`: `models/behavior_clf_project_1.pkl` →
   `classifier_meta.stale is True`, предсказание = правила.
8. `test_feature_schema_mismatch_is_stale`: meta с версией 999 → stale.
9. `test_recompute_starts_only_behavior_stage`: monkeypatch
   `start_pipeline`, проверить `enabled_stages` и `mode`.
10. `test_recompute_sets_source`: 2 аннотации, пустая и с меткой;
    `mode=empty` меняет только пустую, `source` = `heuristic` или
    `classifier` (в БД; `source` ответа API — `rules`/`classifier`).
11. `test_summary_counts`: `labeled/manual/per_class`.

#### Acceptance

1. На проекте 31 кнопка «Обучить ML» возвращает 400 с
   `missing={"walk":1}` — это правильный, проверяемый отказ.
2. На синтетике модель обучается, метрики в meta, `promoted` по гейту.
3. Старый `.pkl` не влияет на предсказания.
4. «Пересчитать поведение» запускает только стадию поведения и пишет
   `behavior_source`.
5. UI: статус модели, выбор движка (`auto/rules/ml`), кнопка пересчёта,
   прогресс, i18n RU/EN, обе темы, клавиатура.
6. Кнопка «поведение» в инспекторе при заполненных рамках больше не
   отвечает молча «у всех уже задано»: предлагает «только пустые /
   перезаписать N», после выбора применяет и пишет итог
   (проверяется visual-audit).

#### Verification

```
pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
pytest -q tests/test_behavior_api.py
python scripts/check_ui_rules.py
python scripts/check_i18n.py
npm run typecheck:features
```

#### Stop

Если `GroupKFold` или `SimpleImputer` недоступны в установленной версии
sklearn — не менять зависимость, а реализовать ручное разбиение по
группам и заполнение медианой (без новых пакетов). Сообщить в отчёте.

## Ownership

`ui` is `index.html`, `style.css`, `i18n.js`, `js/**`, `docs/design/**`; everything
else is `server`. Each path belongs to exactly one half.

- `server` — `services/behavior_model.py` (new)
- `server` — `services/behavior_service.py`
- `server` — `routers/behavior.py`
- `server` — `services/route_permissions.py`
- `server` — `config.py`
- `server` — `tests/test_behavior_model.py` (new)
- `server` — `tests/test_behavior_recompute.py` (new)
- `server` — `tests/test_behavior_source.py` (two classifier tests rewritten, see #2 below)
- `server` — `tests/test_behavior_review.py` (round 2: one key-set assertion, see #11 below)
- `server` — `services/project_service.py` (round 3 fix: the P1 lifecycle of decision 13)
- `ui` — `js/features/behavior-panel.js`
- `ui` — `js/main.js`
- `ui` — `index.html`
- `ui` — `style.css`
- `ui` — `i18n.js`
- `ui` — `docs/design/DESIGN.md` (the new `.c-behavior__*` classes; `AGENTS.md` §8 requires it in the
  same change even though the plan's file list omits it)

Not in scope for either half, and must show an empty `git diff` (these are the frozen surface of this
stage; a needed change here is a finding, not an edit):

```
services/behavior_geometry.py   services/behavior_rules.py     services/motion_service.py
services/pipeline_service.py    services/settings_service.py   services/keypoint_aliases.py
services/keypoint_schema_service.py                            services/project_access.py
models.py   schemas.py   app.py   version.py   package.json   js/changelog.js
scripts/behavior_eval.py        js/features/behavior-review.js js/command_palette.js
js/components/**                js/api.js                      js/i18n-format.js
tests/test_shell_contract.py    tests/test_behavior_api.py     tests/test_behavior_geometry.py
tests/test_behavior_rules.py    tests/test_behavior_calibration.py
tests/test_behavior_rules_project31.py
tests/test_behavior.py          tests/test_behavior_bbox.py    tests/test_keypoint_canonical.py
tests/test_idor.py              tests/test_behavior_audit_thresholds.py
docs/adr/**                     requirements*.txt              tests/fixtures/**
```

`services/behavior_geometry.py` is read-only here: it already exposes `measure()`, `Measurements`,
`feature_names()` and `feature_vector()`. The model must use exactly that vector — no second feature
builder.

### Why this split is sequential

The frontend consumes five payloads the backend writes (`summary` with `engine`/`model`, `classifier_meta`,
`train_classifier` success and its three 400 bodies, `recompute`, `engine`) plus the pipeline status shape
it polls. The backend half runs first, returns `## Contract touched` verbatim, and that block is pasted
into the frontend prompt. The frontend must not re-derive a shape from the code it finds.

## Cross-layer contract

The backend defines these; the frontend consumes exactly these fields.

### Constants (`config.py`)

```python
BEHAVIOR_ML_MIN_SAMPLES = 20
BEHAVIOR_ML_MIN_GROUPS = 3
BEHAVIOR_ML_PROMOTE_GAIN = 0.05
BEHAVIOR_ML_MIN_PROBA = 0.55
BEHAVIOR_ML_MODEL_VERSION = 2
BEHAVIOR_ML_MAX_SAMPLES = 10000        # plan §4: above this the fit is a refusal, not a block
# BEHAVIOR_ML_MIN_PER_CLASS = 5 already exists (S2). Reuse it. Do not declare a second one.
```

Units: macro-F1/accuracy are fractions 0..1 rounded to 4 decimals (S2 convention).

### Artifact (`services/behavior_model.py`)

- Paths: `os.path.join(config.MODEL_DIR, "behavior", f"behavior_clf_project_{project_id}_v2.pkl")` and the
  same name with `.meta.json`. The `models/behavior/` directory is created on save.
- Legacy path (never loaded, reported as stale): `models/behavior_clf_project_<id>.pkl`.
- `load_model(project_id) -> ModelHandle | None`: `None` when the `.pkl` or the `.meta.json` is missing,
  unreadable, `model_version != 2`, `feature_schema_version != 1`, `classes` empty, or the pickle raises.
  A handle carries `meta: dict`, `predict(measurements) -> {"behavior", "confidence", "source": "classifier"}`.
- Empty `behavior_model.py` module globals, one pickle cache keyed by `(path, pkl_mtime, meta_mtime)` —
  never unpickle per request.
- Meta (`meta.json`), exactly the plan §3.6 keys:
  `model_version, feature_schema_version, project_id, object_class, feature_names, classes, weak_classes,
  n_samples, n_groups, metrics, promoted, sklearn_version, trained_at, data_fingerprint`.
  `metrics = {oof_macro_f1, oof_accuracy, rules_macro_f1, rules_accuracy, per_class, confusion}`;
  `per_class = {cls: {precision, recall, f1, support}}`; `confusion` is the list of
  `[true, predicted, count]` triples for every non-zero cell (sorted).
- `classifier_report(project_id) -> dict` — the payload of `GET /classifier_meta` (below). It is the only
  place that decides `exists`/`stale`/`reason`.
- `train(db, project_id) -> dict` — the `POST /train_classifier` response (below). It raises `ModelRefused`
  (a module-level exception carrying the 400 body) for every refusal; the router turns it into a 400.
- Training samples: labelled annotations of non-deleted images with at least one keypoint, measured with
  `measure(..., motion=None, canonical_by_name=<project map>)` — the same call `_labelled_samples` already
  makes. `group` = the S2 fold group (`animal:<id>` / `video:<id>` / `image:<id>`, prefix included).
  Trainable labels are `behavior_source == "manual"` **plus** `behavior_source is None` (legacy rows);
  rows sourced `heuristic`/`classifier` never train (they are the machine's own answers).
  `manual_only = len(manual) >= BEHAVIOR_ML_MIN_SAMPLES`; when it is true only manual rows are used.
- Refusal order, before any fit: `len(trainable) > BEHAVIOR_ML_MAX_SAMPLES` → 400; `len(samples) <
  BEHAVIOR_ML_MIN_SAMPLES` or `n_groups < BEHAVIOR_ML_MIN_GROUPS` → 400 with the exact numbers; weak class
  (`count < BEHAVIOR_ML_MIN_PER_CLASS`) → 400 with the exact map.
- Fit: `Pipeline([("impute", SimpleImputer(strategy="median")),
  ("rf", RandomForestClassifier(n_estimators=200, class_weight="balanced", min_samples_leaf=2,
  random_state=42))])` on `[feature_vector(m)]` / `behavior`.
- `GroupKFold(n_splits=min(5, n_groups))` over the group array → OOF predictions for every sample →
  metrics. The rules baseline runs on the same samples with the project's **live** thresholds
  (`behavior_service._get_thresholds_cached(project_id, db=db)`), on `rules.PRODUCIBLE_CLASSES ∩ classes`
  for macro-F1; `promoted = oof_macro_f1 >= rules_macro_f1 + BEHAVIOR_ML_PROMOTE_GAIN`.
- Save: both files written to a temp name in the same directory and `os.replace`d; `.pkl` first, then
  `.meta.json` (a meta without a pkl is "exists, stale").
- `predict(project_id, measurements)` returns `None` below `BEHAVIOR_ML_MIN_PROBA`.

### `POST /api/images/{image_id}/predict_behavior` (path unchanged)

Response keys unchanged (`behavior, confidence, reason, motion, diag, received_names, deprecated?,
warning?`) with `source` (`rules`|`classifier`) and `engine` (`rules`|`ml`) naming the engine that answered.

Engine rules (plan §2.2/§3, no veto, no mixing):

| project engine | usable model | result |
| --- | --- | --- |
| `auto` | none, unloadable, or not promoted | rules |
| `auto` | promoted | model when `confidence >= BEHAVIOR_ML_MIN_PROBA`, else rules |
| `rules` | any | rules |
| `ml` | none/unloadable | `behavior: null, confidence: 0.0, reason: "ml_unavailable", source: "classifier", engine: "ml"` |
| `ml` | usable but below the floor | same `ml_unavailable` answer |

The retired confidence veto (`heuristic >= 0.8` beats a classifier `< 0.7`) and the "motion wins over the
model" early return are removed: one engine answers a project. `deprecated` keeps its meaning
(`bbox is None`) on every branch. `diag.bbox_provided` stays.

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

- Everything S2 shipped stays byte-compatible.
- `engine.configured` is the stored word (`auto` when nothing is stored); `engine.effective` is what the
  next prediction would use: `ml` when the configured engine is `ml` with a loadable model, or `auto` with
  a loadable **promoted** model; `rules` otherwise.
- `model`: `exists` false when neither artifact exists; `stale` true when an artifact exists but cannot be
  loaded, with `reason` one of `"feature_schema_mismatch" | "model_version_mismatch" | "legacy_artifact" |
  "meta_missing" | "unreadable"`; `outdated` true when the stored `data_fingerprint` differs from the
  current label fingerprint (labels changed since training — a retrain hint, it does **not** stop the
  engine); `promoted` and `version` come from the meta; `metrics` is `meta.metrics` or `null`.

### `GET /api/projects/{id}/behavior/classifier_meta` → `annotation.write`

- No artifact at all: `{"exists": false}` (unchanged shape; nothing else).
- Usable: `{"exists": true, "stale": false, "outdated": <bool>, "reason": null, "version": 2,
  "promoted": <bool>, "metrics": {...}, ...every meta key...}`.
- Present but unusable: `{"exists": true, "stale": true, "outdated": false, "reason": "<enum above>",
  "promoted": false, "version": null, "metrics": null}`.
- Never 404, never 500 for a corrupt file: an unreadable artifact is a report, not an error.

### `POST /api/projects/{id}/behavior/train_classifier` → `model.manage`

- 200:
  ```json
  {"trained": true, "promoted": true, "n_samples": 30, "classes": ["eat","stand","walk"],
   "manual_only": false, "path": "<absolute .pkl path>",
   "metrics": {"oof_macro_f1": 0.91, "oof_accuracy": 0.9, "rules_macro_f1": 0.42,
               "rules_accuracy": 0.5, "per_class": {...}, "confusion": [[...]]}}
  ```
- 400 (FastAPI `detail` object, i.e. the body is `{"detail": {...}}`):
  - weak class: `{"key": "error.mlNotEnoughClassSamples", "fallback": "...", "missing": {"walk": 1},
    "min_per_class": 5}`
  - too few: `{"key": "error.mlNotEnoughSamples", "fallback": "...", "n_samples": 7, "n_groups": 2,
    "min_samples": 20, "min_groups": 3}`
  - too many: `{"key": "error.mlTooManySamples", "fallback": "...", "n_samples": 12000,
    "max_samples": 10000}`
- A refusal writes no file and leaves any existing artifact untouched.

### `POST /api/projects/{id}/behavior/recompute` → `pipeline.run`

- Body `{"mode": "empty" | "all"}`; missing/unknown mode clamps to `"empty"` (never 422 for the mode).
- `"empty"` → `start_pipeline(project_id, mode="add", enabled_stages={"autolabel": False, "pose": False,
  "track": False, "behavior": True})`; `"all"` → the same with `mode="replace"`.
- 200 `{"status": "started", "mode": "empty"|"all"}` (echoes the request's word).
- Pipeline already running → 409 `{"key": "behavior.recompute.busy", "fallback": "Pipeline is running"}`.
- `services/pipeline_service.py` is not edited; the behaviour stage already writes `behavior_source`
  (`heuristic`/`classifier`) and honours `add` = only empty.

### `POST /api/projects/{id}/behavior/engine` → `project.manage`

- Body `{"engine": "auto" | "rules" | "ml"}`; stored in the `settings` key `behavior_engine_<id>`
  (`Setting.value` is `varchar(255)`; `"auto"`/`"rules"`/`"ml"` fit).
- 200 `{"project_id": 1, "engine": "auto"}`.
- Unknown word → 400 `{"key": "error.badEngine", "fallback": "Unknown engine"}`.
- `"ml"` with no loadable model → 409 `{"key": "error.mlUnavailable", "fallback": "No trained model"}`.
- No session on the prediction path (db `None`) means `auto`; never open a session just for the engine word.

### `GET /api/projects/{id}/behavior/thresholds` → `annotation.write`

Unchanged shape. `engine` now reports the effective engine (`"rules"|"ml"`) instead of the hardcoded
`"rules"`; `source`, `metrics`, `stale`, `excluded_classes`, and the six threshold keys are unchanged.

### `GET /api/projects/{id}/behavior/review` → `annotation.write`

Unchanged shape. `predicted`/`confidence`/`reason` now come from the project's effective engine (plan
§3.7), so with a promoted model the row can say `classifier proba=0.87`. `measurements` stays the rules'
two numbers. `disagreement`, sorting, `total`, `limit` are unchanged.

### `POST /api/images/{id}/behavior_audit` → `model.inference`

Unchanged shape; the per-frame prediction it compares follows the same engine rules.

### Error/i18n keys the new messages use

Backend `key` strings that the client translates: `error.mlNotEnoughClassSamples`,
`error.mlNotEnoughSamples`, `error.mlTooManySamples`, `error.mlUnavailable`, `error.badEngine`,
`behavior.recompute.busy`.

UI keys, RU and EN together (minimum; the markup may need more — never a literal):

```
behavior.model.title          behavior.model.none          behavior.model.active {f1, rules}
behavior.model.inactive {f1, rules}                        behavior.model.stale {reason}
behavior.model.outdated       behavior.model.notEnough {missing, min}
behavior.model.trained {n, f1, rules}                      behavior.engine.label
behavior.engine.auto          behavior.engine.rules       behavior.engine.ml
behavior.engine.saved         behavior.engine.failed      behavior.recompute.empty
behavior.recompute.all        behavior.recompute.confirmTitle
behavior.recompute.confirmText {n}                         behavior.recompute.started
behavior.recompute.busy       behavior.recompute.running {progress}
behavior.recompute.done       behavior.recompute.failed   behavior.thresholds.engine.ml
behavior.inspector.choiceTitle                             behavior.inspector.choiceText {n}
behavior.inspector.onlyEmpty  behavior.inspector.overwrite {n}
error.mlNotEnoughClassSamples error.mlNotEnoughSamples     error.mlTooManySamples
error.mlUnavailable           error.badEngine              behavior.recompute.busy
```

Existing keys reused: `train.classifier.train`, `train.classifier.running`, `classifier.not_trained`,
`classifier.trained`, `classifier.wrong_class`, `behavior.panel.*`, `behavior.calibrate.*`,
`behavior.thresholds.*`, `common.close`, `common.loading` — reuse where the meaning fits; delete only the
keys that become unreachable (never leave a key in one language only).

`behavior.review.columns.predicted` currently reads "Правила / Rules": with a model engine that is a lie.
Change the **value** in both languages to an engine-neutral word ("Определено / Detected"). No module
change is needed for that.

### Frontend contract (the panel the UI half builds)

Inside the shipped `#projectCalibrationGroup` (no new id, no new `data-action`):

1. **Model line**, before the actions: from `summary.model` + `summary.engine`. Four honest states:
   no artifact ("модель не обучена"), loadable + promoted ("активна: OOF F1 x, правила y"), loadable +
   not promoted ("не активна: правила точнее"), unusable ("устарела: <reason>"). `outdated` adds the
   "labels changed since training" hint. `role="status"`.
2. **Training result**: the response's `promoted` decides success vs warning; metrics rendered as
   percentages with the rules baseline next to them. A 400 is an honest refusal: render `t(detail.key)`
   when the client produced a translated `detail`, and name the missing classes from the **summary**
   (`weak_classes` + `min_per_class`) — the `api()` wrapper throws the structured body away, so the panel
   must not try to read `missing` off the error object.
3. **Engine switch**: a `<select>` bound by the module (`data-behavior-part="engine"`, no id, no
   `data-action`), options auto/rules/ml, current = `summary.engine.configured`. On change → `POST
   /behavior/engine`; on 409 (`ml` without a model) restore the previous value and show the message as
   `role="alert"`. Success line names the saved engine.
4. **Recompute**: two real `<button>`s (`data-behavior-action="recompute-empty"` /
   `"recompute-all"`), module-bound. "All" goes through `deps.confirm` with the count of labelled frames
   it will overwrite (`summary.labeled`) before the request. After `POST`, poll
   `GET /api/projects/{id}/pipeline/status`: show `progress`/`message` in the status line while
   `status == "running"`; on a terminal status render the last `log` entry that mentions the behaviour
   stage (or the final `message`) verbatim, stop polling, refresh the summary. One timer, cleared when
   the modal closes and when a locale switch re-mounts the block; a stale timer that fires after
   unmount must be a no-op.
5. **Progress is `role="status"`**; every failure is `role="alert"`. `prefers-reduced-motion` adds no
   motion (the block stays static; a spinner is not required).

`js/main.js`:

- `_autoDetectBehavior`: when at least one box already has a behaviour, ask first with `showChoice`
  (already in the app, no new id): "Только пустые" / "Перезаписать N" / cancel (value `null`). Then run
  on the chosen set and keep the shipped результат line ("applied N, skipped M"). The automatic call
  after the pose stage (`_autoSkeletonPose` → `_autoDetectBehavior()`) must never open a dialog: it
  passes the "only empty" mode and behaves as today.
- The legacy `_refreshClassifierMeta` and the body of `trainBehaviorClassifier` move into the panel:
  `window.trainBehaviorClassifier` becomes a one-line wrapper like
  `window.runCalibration` (`() => behaviorPanel.train(_behaviorProjectId())`), so the shipped
  `data-action="trainBehaviorClassifier"` button keeps working, `#projectClassifierStatus` gets exactly
  one writer (the panel), and `main_js_lines` falls.

## Verified facts (measured by the orchestrator on this tree, 2026-12-14)

- sklearn **1.8.0**, numpy **2.2.5** under `py -3.13` (3.13.1);
  `sklearn.model_selection.GroupKFold` and `sklearn.impute.SimpleImputer` import and run. The stage's
  Stop condition about a missing estimator is **not** triggered; no hand-written split is needed.
  Confidence: verified locally.
- `:8010` is healthy (`scripts/demo_instance.ps1 -Status`), `DATA_ROOT=%TEMP%\pdb-baseline`, and the demo
  project is **id 1** with the project-31 fixture (24 labelled frames, 13 stand / 10 eat / 1 walk,
  `behavior_source` NULL). Plan acceptance "project 31" is that project.
- The repo working tree contains a legacy `models/behavior_clf_project_31.pkl` + `.meta.json`
  (gitignored). It is the natural negative control for "legacy artifact is stale" — but tests must use the
  tmp `DATA_ROOT` (conftest), never the repo `models/`.
- `POST /api/projects/{id}/pipeline/start` maps `RuntimeError` to 409 and `GET
  /api/projects/{id}/pipeline/status` returns `PIPELINE_STATE` (`status`, `progress`, `message`, `log`,
  `stage_results`). The panel polls that; there is no per-stage "updated/skipped" counter in the payload —
  the behaviour stage's own final message carries the number.
- `js/ui.js` exports `showChoice({title, text, note, choices, render})`; a choice with `value: null` is
  the cancel answer, `_closeDialog` resolves it, focus prefers the last non-ghost answer.
- `js/api.js::api()` throws an `Error` with `.status` and a **translated** `.detail` string; the
  structured `detail` object is not preserved.
- `tests/test_shell_contract.py` pins `PHASE6_ID_COUNT = 537` and
  `PHASE6_UNIQUE_ACTION_COUNT = 153` over `index.html`. The file is **not** in this stage's scope and must
  pass unchanged.
- `js/features/behavior-panel.js` currently ignores `summary.model`; `#projectClassifierStatus` is written
  by `js/main.js::_refreshClassifierMeta` today (one writer, legacy).

## Acceptance

The stage's list with the operative precision this run can prove.

1. **Project 31 refusal.** `POST /api/projects/1/behavior/train_classifier` on `:8010` answers **400**
   with `detail.missing == {"walk": 1}` and `detail.min_per_class == 5`; no `.pkl` or `.meta.json` is
   written under `models/behavior/`. A test pins the same on a synthetic 3-class/`walk=1` fixture.
2. **Synthetic success.** 3 classes × 10 samples, ≥3 groups: 200, `trained is true`, a
   `_v2.pkl` + `_v2.meta.json` exist, the meta has `feature_schema_version == 1`,
   `model_version == 2`, `feature_names == behavior_geometry.feature_names()`,
   `metrics.oof_macro_f1`/`rules_macro_f1`/`confusion`/`per_class` present, and `promoted` equals the
   gate's verdict (`oof_macro_f1 >= rules_macro_f1 + 0.05`).
3. **Legacy artifact never predicts.** With only `models/behavior_clf_project_<id>.pkl` on disk,
   `GET /classifier_meta` is `{"exists": true, "stale": true, "reason": "legacy_artifact"}` and
   `predict_behavior_from_keypoints(..., project_id=id)` answers `source == "rules"` even with
   `engine=auto`.
4. **Schema/version gate.** A meta with `feature_schema_version = 999` or `model_version = 1` is not
   loaded: `stale is true` with the matching `reason`, prediction = rules.
5. **Grouped CV has no leakage.** Every sample of a group lands in exactly one test fold; proven by
   intercepting the split (a monkeypatched `GroupKFold.split` or the OOF group map), not by reading code.
6. **Engine selection is exclusive.** `auto` + promoted → `source == "classifier"`, `engine == "ml"`;
   `rules` → `source == "rules"` with the same artifact present; `ml` without a model → `behavior is
   None`, `reason == "ml_unavailable"`; a model below `BEHAVIOR_ML_MIN_PROBA` under `auto` → rules.
   `POST /behavior/engine {"engine": "ml"}` without a model → 409 and the stored word does not change.
7. **Recompute runs only the behaviour stage.** Monkeypatched `start_pipeline` receives
   `enabled_stages == {"autolabel": False, "pose": False, "track": False, "behavior": True}`,
   `mode == "add"` for `empty` and `"replace"` for `all`; a running pipeline → 409. On two annotations
   (one empty, one labelled) `mode=empty` changes only the empty one and stores
   `behavior_source ∈ {"heuristic","classifier"}` (never `rules`); `mode=all` rewrites both.
8. **Browser check on `:8010`** (restarted by the orchestrator on the implemented tree): the panel shows
   the model state, the engine switch saves, the recompute choice starts the stage and its progress and
   итог appear, the inspector "поведение" button asks "только пустые / перезаписать N" on a frame with
   filled boxes and reports the result; both themes at 1280/1440/1920, RU and EN, keyboard only,
   reduced motion, clean console, no clipped text.
9. **Counters and i18n.** `check_ui_rules.py`: every counter at or below preflight, `main_js_lines` does
   **not** grow (it must fall); `index.html` keeps 537 ids / 153 unique actions;
   `check_i18n.py` → 0; `npm run typecheck:features` green; `check_agent_roster.py` green.
10. **Permissions.** `POST /behavior/recompute` is registered as `pipeline.run` and
    `POST /behavior/engine` as `project.manage` in `services/route_permissions.py` (an unregistered
    `/api/` path fails closed with 403); both endpoints require a session and project access
    (401/403 tested).
11. **No golden contract touched.** `services/behavior_geometry.py`, `services/behavior_rules.py`,
    `services/motion_service.py`, `services/pipeline_service.py`, `models.py`, `schemas.py`, `app.py`
    show an empty diff; no new dependency; no migration; letterbox untouched.
12. **Tests are rewritten, never weakened.** `tests/test_behavior_source.py::TestClassifierReadsCanonicalNames`
    keeps its meaning ("a mapped dataset reaches the model as canonical evidence") on the v2 artifact and
    the measurement vector; nothing is deleted or skipped. Every other red test is a signal, not an
    invitation to relax an assert.

## Verification commands

```
py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py \
    tests/test_behavior.py tests/test_behavior_bbox.py tests/test_behavior_rules.py \
    tests/test_behavior_calibration.py tests/test_behavior_review.py \
    tests/test_behavior_rules_project31.py tests/test_keypoint_canonical.py \
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py \
    tests/test_i18n_contract.py
py -3.13 scripts/behavior_eval.py --project 31 --engine rules
python scripts/check_ui_rules.py
python scripts/check_i18n.py
python scripts/check_agent_roster.py
npm run typecheck:features
py -3.13 -m ruff check services/behavior_model.py services/behavior_service.py \
    routers/behavior.py config.py
```

`pytest` must run as `py -3.13 -m pytest`: plain `python` on PATH is 3.15 without the packages. The full
fast suite runs in the orchestrator's gate, not in the children's reports.
`scripts/behavior_eval.py` is **out of scope** in this stage: its `--engine ml` branch keeps answering
"not available in this stage (S3)" — that message becomes inaccurate and is recorded as a deferred item
for S4, not silently faked.

## Preflight numbers

```
emoji 0 | inline_css 283 | important_css 64 | patch_tags 264
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11784 (hard maximum 12306; must not grow)
check_i18n.py 0 | check_agent_roster.py clean (8 agents, 7 subagents)
index.html ids 537 | unique data-actions 153  (tests/test_shell_contract.py pins)
```

## Environment

- `:8010` only. `:8000` is the owner's instance and is never touched, not even probed.
- The orchestrator starts/restarts `:8010`; children never start, restart or stop it.
- The demo data root `%TEMP%\pdb-baseline` holds project 1 with the 24-frame fixture. The orchestrator may
  seed a **scratch project** in that database so "recompute" has empty frames to fill without touching
  project 1's labels; this is demo-data preparation, never a repository write.
- No YOLO inference, training or model download. RandomForest fits (≤ 10 000 rows, seconds) are allowed
  by the owner (plan §4) and are the stage's subject.
- Visual states to capture: panel with no model; training refusal listing `walk`; engine switch
  (auto → saved, ml → refused); recompute choice dialog + progress + итог on the scratch project;
  inspector behaviour button on a frame with all boxes filled (choice) and on a mixed frame; both themes;
  RU and EN; keyboard focus; reduced motion.
- If vision or `:8010` is unavailable, the visual bullet is `not verifiable` and the run stops for a
  decision — it is never reported as passed.

## Owner decisions already made

1. ML must be real: CV, gate, feature-schema version, honest refusal (plan §4).
2. RandomForest training on synthetic fixtures and on `:8010` data is allowed; YOLO
   training/inference/download is not (plan §4).
3. `drink` stays out of the produced classes; no drinking-zone geometry (plan §2.1).
4. Recompute defaults to empty frames only (plan §4).
5. The plan's four-stage split stands: this is S3 only; rules/calibration (S2) and README/ADR/version (S4)
   are not reopened.
6. `BEHAVIOR_ML_MIN_PER_CLASS = 5` is the S2 constant; S3 reuses it, it is not redeclared.

## Decisions I made (orchestrator, recorded for the auditor)

1. **ADR-0026 is reserved, not written here.** The stage header says an ADR is required and its number is
   mine; S3's own file list contains no `docs/adr/**` path while S4's list creates
   `docs/adr/NNNN-behavior-engine-v2.md` and its text says "этот этап его и пишет". The file list is the
   concrete scope statement, so S3 records the number and the ML policy in this brief and S4 writes the
   file. An auditor must not flag the missing ADR as a P1; the number and the required content are fixed
   here.
2. **`tests/test_behavior_source.py` is in scope** although the plan's list omits it: its two
   `TestClassifierReadsCanonicalNames` tests build a **legacy** `.pkl` and expect it to predict — exactly
   the behaviour acceptance 3 retires. They are rewritten to the v2 artifact and the measurement vector,
   keeping their meaning. No skip, no delete.
3. **`stale` and `outdated` are separate.** `stale` = the artifact cannot be loaded (the plan's load
   rules: schema, version, legacy, missing meta, unreadable). `outdated` = the stored
   `data_fingerprint` differs from the current labels. Rationale: the plan's `classifier_meta` examples
   use `stale` for schema mismatches (tests 7/8) and §3.6 says the fingerprint feeds `stale`; splitting
   the two keeps both texts true and keeps prediction governed by the plan's "Предсказание" sketch
   (which loads by schema/version/promotion, not by fingerprint). Fingerprint drift therefore never
   silently disables a promoted model — it asks for a retrain in words.
4. **Engine selection replaces the veto completely.** The retired "heuristic >= 0.8 beats classifier
   < 0.7" branch and the "motion wins" early return are removed, because plan §2.2 says one source per
   project. `engine=ml` never falls back to rules: no model, or a model under the confidence floor,
   answers `ml_unavailable` — a silent rules answer under a debug switch is the mixing the stage exists
   to end.
5. **Engine storage is the `settings` key `behavior_engine_<id>`** (plan §2.2) through
   `services/settings_service` — read-only use of that module, no edit. Values fit `varchar(255)`.
6. **The training refusal reaches the UI through `summary`, not the error body.** `js/api.js` throws away
   the structured `detail`; the panel uses `t(detail.key)` for the sentence and `weak_classes` /
   `min_per_class` for the exact list. No change to `js/api.js`.
7. **The recompute итог is the pipeline's own message/log line.** `pipeline_service` is explicitly frozen
   by the plan ("не меняется"), and `GET /pipeline/status` carries no per-stage updated/skipped counter.
   The panel prints the behaviour stage's own final line verbatim (server-owned string, like the API
   `error` fields) — no new endpoint, no new counter, no fabricated number.
8. **`docs/design/DESIGN.md` is added to the UI half** (`AGENTS.md` §8 requires a design-system change to
   document its classes in the same PR; the plan's list forgot it). Minimal: the new
   `.c-behavior__model*`, `.c-behavior__engine`, `.c-behavior__recompute*` classes and their tokens.
9. **`scripts/behavior_eval.py` is not extended.** Its `--engine ml` refusal message becomes stale after
   this stage; that is recorded as a deferred item for S4 rather than faked or widened into scope.
10. **`tests/test_behavior_api.py` is not edited.** Its current assertions (400 from `train_classifier` on
    an empty project, `engine == "rules"` on a fresh project) stay true under the new contract.
11. **Round 2 — `tests/test_behavior_review.py` is added to the server half.** Its
    `test_summary_endpoint_shape` pins `set(body)` and `set(body["model"])` to the S2 key sets, and this
    brief's contract adds `engine` to the body and `stale`/`outdated`/`promoted`/`version`/`reason`/
    `metrics` to `model`. The assertion is rewritten to the new key set and keeps its meaning ("the
    endpoint answers the shipped key set of this contract"); nothing else in the file changes.
12. **A single-class project is not refused in this stage.** The plan's gate enumerates exactly three
    refusals (weak class, sample count, fold groups); a one-class project with ≥20 samples would train.
    Adding a fourth refusal would be a requirement the plan does not state, so it is recorded as deferred
    (S4/ADR-0026 may add it) rather than invented here. Regression: none of this run's data can reach that
    state (project 31 has three classes, the synthetic fixtures too).
13. **Round 3 (fix round after a security FAIL and a visual FAIL) — scope delta.** The round closes:
    - **security P1 (id reuse)**: `_purge_projects` must delete the `behavior_engine_<id>` setting, the
      project's `models/behavior/behavior_clf_project_<id>_v2.*` files and the legacy artifact, and drop
      the model/engine/thresholds caches — DB first, disk second, best-effort (the rule `AGENTS.md` §2
      already applies to calibration). It also adds a regression test: delete → recreate → the reused id
      answers `{"configured":"auto","effective":"rules"}` and `model.exists is False`.
    - **security P2 (training cost)**: the OOF loop predicts each test fold in one call (measured 171.5 s
      at the 9 999-sample ceiling; the per-row `predict([row])` was ~125 s of it) and training takes a
      per-project lock, so two fits cannot publish a mixed `.pkl`/`.meta.json`. `BEHAVIOR_ML_MAX_SAMPLES`
      is **not** lowered: 10 000 is the plan's number, and the measured post-fix cost is reported instead.
      An additional cheap refusal: count the trainable labels first and refuse above the ceiling before
      the measurement pass.
    - **security P3 (classes mismatch, suspicion)**: `_inspect_files` refuses an artifact whose
      `model.classes_` differ from `meta["classes"]` (`reason: "unreadable"`), so a mixed pair cannot
      answer.
    - **visual P1 (engine switch stale)**: the panel pushes a programmatic engine write into the
      `.custom-select` wrapper. Use the wrapper's own `change` listener with a re-entrancy guard
      (`syncing` flag) — **never a bare dispatch** (the panel listens to `change` and would re-POST the
      refused word). `js/components/custom-select.js` stays frozen unless the panel path is proven
      impossible with evidence.
    - **visual P2 (rhythm)**: `.modal p` out-specifies the block's `margin: 0`; add the block-scoped rule
      (`style.css`), restore the 8/4 px rhythm, keep `.form-hint` alone.
    - **visual P3 (mixed-locale итог)**: decision 7 is **partially superseded**. The panel parses the
      behaviour stage's own numbers (`установлено N, пропущено M`) and renders a localised итог; when it
      cannot parse, it prints the pipeline line verbatim (never a fabricated number). RU-only text in an
      EN UI contradicts `AGENTS.md` §4.6 and both auditors flagged it.
    - **visual P3 (doc gap)**: `DESIGN.md` names `.c-behavior__classifier` and describes the model host
      correctly.
    - **visual P3 (poll latency)**: poll once immediately after `POST`, then on the interval.
    - **Out of this round**: the code-audit P3s (a misleading test comment, a weaker-than-possible
      "never unpickled" assertion, the `engine.effective` wording for a configured-`ml` project whose
      artifact was hand-deleted) and the security P3 about O(all labels) read models are deferred — the
      code audit passed the stage, and none of them is a P0/P1.
14. **The fix has one owner, not one per layer.** The fixer may touch both halves listed above even
    though the findings are graded against different layers.

## Stop conditions

- a golden contract of `AGENTS.md` §2 would have to change;
- the brief contradicts `AGENTS.md`, the code or the design docs — report, do not pick;
- a non-additive migration, a new dependency, or a security weakening;
- `main_js_lines` above 11784, or `index.html` ids/actions above 537/153;
- a new file under `docs/adr/**` or an edit to a frozen path listed in `## Ownership`;
- a test would have to be weakened, deleted or skipped (rewrites with the same meaning are allowed and
  expected for the two paths named above);
- a path outside `## Ownership` needs an edit;
- `:8010` cannot be started, or vision is unavailable, when a visual bullet must be verified;
- a security P0 that can only be closed by widening the file list;
- RandomForest on the fixture/demo data fails or takes longer than seconds — stop and report the numbers
  instead of changing the estimator to make a test pass.
