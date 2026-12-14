# Behavior v2 — S2: rules v2, calibration v2, review mode

- **Id:** 2026-12-13-behavior-v2-s2
- **Date:** 2026-12-13
- **Source:** plan `docs/behavior-v2-plan.md` §`S2`
- **Class:** planned
- **Split:** sequential (`backend-implementer` defines the contract → `frontend-implementer` consumes it)
- **Audit plan:** code+visual+security. The plan says `code+visual`; `services/route_permissions.py` is in the diff (two new GET rights), and a security-surface path makes the security audit mandatory, not optional.
- **ADR:** not required (architecture is §3 of the plan)
- **Base commit:** `d96ea7a` (behavior-v2: S1 — measurement layer, behaviour router, three bugs)

## Goal

Rules stop reading the frame and start reading the pose relative to the torso, calibration
tunes the thresholds the rules actually read and only keeps them on a measured improvement,
and a new "Check labelling" mode lists the frames where the rule confidently disagrees with
the human label. After this commit the project-31 fixture scores 18/23 = 0.783 with default
thresholds, `drink` is never produced by the rules, and the settings panel shows counts,
calibration before/after and the review list in both themes and both languages.

## Non-goals

- ML is not touched (S3): the "Train ML" button stays exactly as shipped, no artifact version,
  no promotion gate, no engine selection, no recompute.
- `drink` is never produced by the rules (owner decision, plan §2.1 / §4).
- No drinking-zone geometry.
- No changes to the golden contracts of `AGENTS.md` §2: 640 letterbox, normalised annotations,
  additive migrations, fail-closed security, offline assets.
- No new dependency. `scikit-learn` 1.8.0, `numpy` 2.2.5 are installed and used.
- Do not touch `js/main.js` legacy structure beyond the three thin wrappers and one wiring
  line described below; no new `window.*` global.

## Stage S2 — verbatim from `docs/behavior-v2-plan.md`

### S2 — Правила v2 + калибровка v2 + «Проверить разметку»

**Класс:** planned · **Split:** sequential (backend → frontend) ·
**Audit:** code+visual · **ADR:** не нужен (архитектура описана §3)

#### Цель

Правила перестают смотреть на рамку и начинают смотреть на позу
относительно торса. Калибровка подбирает **те** пороги, которые правила
читают, оценивает на отложенных животных и сохраняет только при
улучшении. UI показывает до/после и честный отказ. В этом же этапе —
режим «Проверить разметку»: он проверяет именно правила и без них
бессмысленен.

#### Не-цели

- ML не трогаем (S3); кнопка «Обучить ML» остаётся как есть.
- `drink` правилами не выдаём (решение владельца).
- Не добавляем зону поилки.

#### Файлы

- Create: `services/behavior_rules.py`
- Modify: `services/behavior_service.py` (оркестрация + калибровка)
- Modify: `routers/behavior.py` (ответы `thresholds`/`calibrate`,
  `GET /behavior/summary`, `GET /behavior/review`)
- Modify: `services/route_permissions.py` (`GET /behavior/summary` и
  `GET /behavior/review` → `annotation.write`)
- Modify: `config.py` (сетки калибровки, `BEHAVIOR_CALIB_MIN_GAIN`)
- Modify: `scripts/behavior_eval.py` (`--engine rules|ml|auto`,
  `--folds`)
- Create: `js/features/behavior-panel.js` (`// @ts-check` + JSDoc-типы)
- Create: `js/features/behavior-review.js` (`// @ts-check`)
- Modify: `index.html` (разметка блока и модалка проверки)
- Modify: `style.css` (классы `c-behavior__*`, обе темы, без raw hex)
- Modify: `docs/design/DESIGN.md` (блок поведения: новые классы и токены)
- Modify: `i18n.js` (RU/EN)
- Modify: `js/main.js` (удалить `runCalibration`, `resetCalibration`,
  `showBehaviorThresholds`; одна строка wiring модуля)
- Modify: `tests/test_behavior.py`, `tests/test_behavior_bbox.py`
  (новая семантика)
- Modify: `tests/test_keypoint_canonical.py` (фикстура с копытами)
- Create: `tests/test_behavior_rules.py`
- Create: `tests/test_behavior_calibration.py`
- Create: `tests/test_behavior_rules_project31.py`
- Create: `tests/test_behavior_review.py`

#### Технические решения

- Формулы и порядок — §3.4; пороги — §3.5.
- `behavior_service.predict_behavior_from_keypoints` сохраняет сигнатуру
  и ключи ответа; внутри: `thresholds = _get_thresholds_cached(project_id, db)`
  → `measure()` → `rules.predict()`; `deprecated` = `bbox is None`
  (совместимость), `engine="rules"`.
- `_get_thresholds_cached` читает `behavior_calibration_<id>`; при
  отсутствии — `DEFAULT_THRESHOLDS`; кэш TTL 60 с сохраняется.
- Калибровка v2: §3.5. `n_pairs` = число пригодных меток.
- `DELETE /calibrate`: удалить `behavior_calibration_<id>`,
  `behavior_thresholds_<id>`, `behavior_thresholds_global`, сбросить кэш.
- `GET /thresholds`: `{effective: {...}, source:
  "calibrated"|"default", metrics, stale, engine, excluded_classes}`;
  `stale = data_fingerprint != fingerprint(текущая разметка)`.
- Командная палитра (`js/command_palette.js:227`) вызывает
  `window.runCalibration()` без аргументов. Оставить в `main.js` тонкую
  обёртку `window.runCalibration = () => behaviorPanel.calibrate(currentProjectId)`
  (для палитры активный проект — правильный адресат), тогда как кнопка
  в настройках зовёт модуль с `_projectModalTarget.id`. Это и есть
  исправление бага 4.

#### UI (эскиз)

```
Поведение
  Размечено 24 · вручную 0 · без источника 24 · stand 13 · eat 10 · walk 1 (!)
  walk: 1 пример — для ML нужно ≥5
  [Проверить разметку] [Калибровать] [Сбросить] [Показать пороги] [Обучить ML]
  Калибровка: 82.6 % на отложенных (было 78.3 %) · сохранено
```

- Все элементы — реальные `<button>`; icon-only нет.
- Статус — `role="status"`, ошибки — `role="alert"`.
- Никаких inline-стилей: классы `c-behavior__*` в `style.css`.
- `prefers-reduced-motion` не добавляет движения (блок статичный).
- При `saved=false` — жёлтый статус, не «успех».

#### i18n (минимум)

`behavior.panel.counts`, `.manual`, `.perClass`, `.weakClass`,
`.calibrate.btns` (существующие `stats.calibrate*` переиспользовать),
`.calibrate.noGain`, `.calibrate.saved`, `.thresholds.pose`,
`.thresholds.motion`, `.thresholds.units.torso`,
`.thresholds.units.torsoPerSec`, `.drink.excluded`, `.error.*`.
RU и EN — одновременно.

#### Тесты (новые/изменённые)

1. `tests/test_behavior_rules.py`:
   - `test_scale_invariance_of_rule`: `stand_rig` ×0.5 → тот же класс;
   - `test_head_down_eat`: `nose_drop=1.3` → `eat`;
   - `test_head_up_stand`: `nose_drop=0.4` → `stand`;
   - `test_lie_beats_eat`: `hoof_offset=0.1`, `nose_drop=1.5` → `lie`;
   - `test_active_beats_walk_and_eat`: speed 1.2, disp 0.7 → `active`;
   - `test_walk_needs_motion`: без motion → `walk` не выдаётся;
   - `test_no_nose_returns_none_with_reason`;
   - `test_drink_is_never_produced`.
2. `tests/test_behavior_rules_project31.py` (на фикстуре S1):
   - `test_default_rules_reach_78_percent`: согласие ≥ 18/23;
   - `test_confusion_matches_expected`: по 23 кадрам с якорями —
     10 eat, 13 stand, 1 walk в метках; допускается 3 stand → eat
     (зафиксировать матрицу).
3. `tests/test_behavior_calibration.py`:
   - `test_grouped_split_keeps_animals_apart`: ни одна группа не в двух
     фолдах;
   - `test_calibration_saves_when_better`: синтетика, где optimum
     известен → `saved is True`, порог в сохранённом JSON;
   - `test_calibration_refuses_on_noise`: 30 образцов с **одинаковыми**
     измерениями и чередующимися метками `eat/stand` → любая настройка
     даёт 50 %, `saved is False`, ключ не создан;
   - `test_calibration_never_worse_than_defaults`: CV ≥ baseline;
   - `test_walk_threshold_untouched_without_walk_support`;
   - `test_legacy_key_is_ignored`;
   - `test_reset_deletes_v2_and_legacy`.
4. `tests/test_behavior.py` — переписать ожидания: `drink` больше не
   выдаётся, `stand`/`lie`/`eat` — по новым порогам. **Не удалять
   тесты**, а переписать assert с новым контрактом; каждый тест
   сохраняет исходный смысл.
5. `tests/test_behavior_bbox.py` — `TestDrink` переименовать в
   `TestHeadDown`, ожидание `eat`; `TestCheckMotionBboxRatio` оставить.
6. `tests/test_keypoint_canonical.py::test_calibration_reads_the_canonical_overrides`
   — добавить в фикстуру копыта (иначе `lie` не определить) и проверить,
   что канонические имена читаются.
7. `tests/test_behavior_review.py`:
   - `test_review_returns_only_labeled`;
   - `test_review_separates_disagreements`;
   - `test_review_marks_drink_as_not_producible`;
   - `test_review_limit_and_permission`.

#### Проверка разметки

`GET /api/projects/{id}/behavior/review?limit=100&only_disagreements=true`

```
{"rows": [{"annotation_id":.., "image_id":.., "filename":"..",
           "animal_id":.., "human":"stand", "predicted":"eat",
           "confidence":0.8, "reason":"nose_drop=1.26 >= 1.00",
           "measurements": {"nose_drop":1.26, "hoof_offset":0.71}}],
 "total": 24, "disagreements": 4}
```

Сортировка: сначала расхождения, затем уверенность. `predicted` считается
активным движком проекта (на этом этапе — правила), как в
`predict_behavior`. `drink` в метках всегда считается расхождением с
пояснением `reason="drink_not_producible"`.

UI: кнопка «Проверить разметку» открывает модалку со списком; клик по
строке открывает кадр (`navigateImage`), фокус возвращается в модалку,
Esc закрывает.

#### Acceptance

1. `python scripts/behavior_eval.py --project 31 --engine rules` →
   согласие ≥ 0.78.
2. Калибровка на проекте 31: `saved=true|false` обосновано метриками,
   после сохранения согласие не ниже дефолтного.
3. Старые пороги не влияют: при наличии `behavior_thresholds_31` правила
   используют дефолты/калибровку v2.
4. «Показать пороги» показывает только живые значения и единицы.
5. UI проверен в браузере: 1280/1440/1920, light/dark, клавиатура,
   `reduced-motion`, консоль чистая, i18n RU/EN.
6. `python scripts/check_ui_rules.py` — счётчики не выросли,
   `main_js_lines` ≤ preflight.
7. `python scripts/check_i18n.py` → 0.
8. Команда из палитры «Калибровка поведения» по-прежнему запускает
   калибровку активного проекта.
9. На проекте 31 «Проверить разметку» показывает `disagreements = 4`
   (3 `stand→eat`, 1 `walk→stand`) при дефолтных порогах; число
   совпадает с eval-скриптом.
10. Строки проверки разметки содержат причину с числами.
11. Модалка проверки: RU/EN, обе темы, клавиатура, `reduced-motion`,
    возврат фокуса.

#### Verification

```
pytest -q tests/test_behavior_rules.py tests/test_behavior_calibration.py \
         tests/test_behavior_rules_project31.py tests/test_behavior_review.py \
         tests/test_behavior.py tests/test_behavior_bbox.py \
         tests/test_keypoint_canonical.py
python scripts/behavior_eval.py --project 31 --engine rules
python scripts/check_ui_rules.py
python scripts/check_i18n.py
npm run typecheck:features
ruff check services/behavior_rules.py services/behavior_service.py \
           routers/behavior.py
```

#### Stop

Если на фикстуре 31 правило не достигает 70 % — не «подкручивать»
пороги вручную: зафиксировать числа, показать матрицу ошибок владельцу,
ждать решения.

## Ownership

`ui` is `index.html`, `style.css`, `i18n.js`, `js/**`, `docs/design/**`; everything
else is `server`. Each path belongs to exactly one half.

- `server` — `services/behavior_rules.py` (new)
- `server` — `services/behavior_service.py`
- `server` — `routers/behavior.py`
- `server` — `services/route_permissions.py`
- `server` — `config.py`
- `server` — `scripts/behavior_eval.py`
- `server` — `tests/test_behavior_rules.py` (new)
- `server` — `tests/test_behavior_calibration.py` (new)
- `server` — `tests/test_behavior_rules_project31.py` (new)
- `server` — `tests/test_behavior_review.py` (new)
- `server` — `tests/test_behavior.py`
- `server` — `tests/test_behavior_bbox.py`
- `server` — `tests/test_keypoint_canonical.py`
- `server` — `tests/test_behavior_api.py` (round 2: one test's key set is superseded by
  acceptance 4)
- `server` — `tests/test_behavior_source.py` (round 2: the DB-vocabulary map test)
- `server` — `services/pipeline_service.py` (round 2: the DB vocabulary map of plan §3.7)
- `server` — `models.py` (fix round: the additive `behavior_calibrations` table)
- `server` — `app.py` (fix round: one access check on `GET /projects/{id}/validate`)
- `server` — `tests/test_idor.py` (fix round: the validate access test)
- `ui` — `js/features/behavior-panel.js` (new)
- `ui` — `js/features/behavior-review.js` (new)
- `ui` — `index.html`
- `ui` — `style.css`
- `ui` — `docs/design/DESIGN.md`
- `ui` — `i18n.js`
- `ui` — `js/main.js`

Not in scope for either half, and must show an empty `git diff`:
`tests/test_shell_contract.py`, `js/command_palette.js`, `js/components/**`,
`services/motion_service.py`, `services/behavior_geometry.py`,
`routers/images.py`, `schemas.py`, `services/settings_service.py`,
`tests/test_behavior_geometry.py`, `tests/test_motion_time.py`,
`tests/test_behavior_audit_thresholds.py`, `requirements*.txt`.

`services/behavior_geometry.py` is read-only here: it already exposes `measure()`,
`Measurements`, `feature_names()`. If it needs a change, that is a finding, not an edit.

### Why this split is sequential

The frontend consumes four response shapes the backend writes (`summary`, `thresholds`,
`calibrate`, `review`) and the exact i18n keys of the error paths. The backend half runs
first, returns `## Contract touched` verbatim, and that block is pasted into the frontend
prompt. The frontend must not re-derive a shape from the code it finds.

## Cross-layer contract

The backend defines these; the frontend consumes exactly these fields. Any field the UI
needs but does not find here is a question, not a guess.

### `GET /api/projects/{project_id}/behavior/summary` → `annotation.write`

```json
{
  "labeled": 24,
  "manual": 0,
  "without_source": 24,
  "per_class": {"stand": 13, "eat": 10, "walk": 1},
  "anchors_ok": 23,
  "min_per_class": 5,
  "weak_classes": {"walk": 1},
  "calibration": {"source": "default", "stale": false},
  "model": {"exists": false}
}
```

- `labeled` — annotations with `behavior` not null, image not deleted.
- `manual` — of those, `behavior_source == "manual"`.
- `without_source` — of those, `behavior_source is null`.
- `per_class` — labelled counts, every class present as a key with its count.
- `anchors_ok` — labelled annotations where `measure(...).nose_drop is not None`.
- `min_per_class` — `config.BEHAVIOR_ML_MIN_PER_CLASS` (5). The S3 gate reuses this
  constant; S3 must not declare a second one.
- `weak_classes` — `{cls: count}` for every labelled class with `count < min_per_class`.
- `calibration` — `source` is `"calibrated"` when `behavior_calibration_<id>` v2 exists,
  else `"default"`; `stale` as in `GET /thresholds`.
- `model` — only `{"exists": bool}` in this stage (S3 adds version/promotion fields).

### `GET /api/projects/{project_id}/behavior/thresholds` → `annotation.write`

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

`source` is `"calibrated"|"default"`; `metrics` is the stored v2 metrics object or `null`;
`engine` is `"rules"` in this stage; `excluded_classes` is always `["drink"]`.
`stale` compares the stored `data_fingerprint` with the current label fingerprint; with no
calibration it is `false`.

### `POST /api/projects/{project_id}/behavior/calibrate` → `model.inference`

Success (plan §3.5):

```json
{
  "saved": true,
  "accuracy": 0.826,
  "baseline_accuracy": 0.783,
  "n_pairs": 24,
  "thresholds": {"head_down": 1.0, "lie_hoof": 0.35, "lie_extent": 1.1,
                 "walk_speed": 0.25, "active_speed": 1.0, "active_displacement": 0.6},
  "metrics": {"cv_macro_f1": 0.0, "baseline_macro_f1": 0.0,
              "cv_accuracy": 0.0, "baseline_accuracy": 0.0,
              "n_samples": 24, "n_groups": 6, "folds": 5,
              "per_class": {}, "excluded_classes": ["walk"]},
  "manual_only": false
}
```

- No improvement → `{"saved": false, "reason": "no_improvement", ...same fields...}`,
  nothing written.
- Fewer than 10 usable labels, or fewer than 2 groups →
  `{"error": "Мало данных (нужно >= 10 размеченных поведений)",
    "key": "behavior.calibrate.notEnough", "min_required": 10}`.
  The Russian `error` string is the plan's exact text and stays for API clients; the UI
  renders `t(key)`, never `error`.
- `accuracy`/`baseline_accuracy` are the CV accuracies (kept for the old UI); `n_pairs` is
  the number of usable labels.
- Every outcome is HTTP 200 with an `error`/`saved` body, as the shipped endpoint behaved;
  only auth/IDOR failures are 401/403.

### `DELETE /api/projects/{project_id}/behavior/calibrate` → `model.inference`

`{"status": "reset"}`; deletes `behavior_calibration_<id>`, `behavior_thresholds_<id>`,
`behavior_thresholds_global`, drops the cache entry.

### `GET /api/projects/{project_id}/behavior/review?limit=100&only_disagreements=true` → `annotation.write`

```json
{
  "rows": [{"annotation_id": 1, "image_id": 2, "filename": "f.jpg", "animal_id": 1,
            "human": "stand", "predicted": "eat", "confidence": 0.8,
            "reason": "nose_drop=1.26 >= 1.00",
            "measurements": {"nose_drop": 1.26, "hoof_offset": 0.71}}],
  "total": 24,
  "disagreements": 5
}
```

- `total` counts every labelled annotation considered, before `limit`.
- `disagreements` counts all considered rows where `predicted is not None and
  predicted != human`, **plus** every row whose `human == "drink"` (always a disagreement,
  `reason = "drink_not_producible"`). A row with `predicted is None` is returned but is not
  a disagreement. This is the owner-approved reading (see below).
- Order: disagreements first, then by `confidence` desc, then `annotation_id`.
- `only_disagreements` defaults to `true` (the panel always asks for the disagreement list
  and sends the flag explicitly). It filters `rows` only; `total` and `disagreements` keep
  counting the whole set.
- `limit` default 100, maximum 500, clamped not 4xx.
- Each row also carries `disagreement: bool` so the modal styles a row without re-running
  the rule.
- The review engine is the rules engine on the single frame, **without motion** (the same
  input `behavior_audit` uses): a frame has no seconds without a previous frame.
- `measurements` carries `nose_drop` and `hoof_offset`, `null` when unmeasured.

### `POST /api/images/{image_id}/predict_behavior` (unchanged path)

Response keeps every key it has today (`behavior, confidence, reason, motion, diag,
received_names, received_points, visible_names, deprecated, warning`) and adds
`source: "rules"|"classifier"` and `engine: "rules"|"ml"`. `diag.bbox_provided` stays.
The classifier branch stays wired exactly as it is today (S3 owns engine selection); its
response gets `engine="ml"`.

### Shared constants (`config.py`)

```python
BEHAVIOR_CALIB_MIN_GAIN = 0.02
BEHAVIOR_ML_MIN_PER_CLASS = 5      # S3 reuses it; do not redeclare in S3
BEHAVIOR_CALIB_GRID_HEAD_DOWN = (0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6)
BEHAVIOR_CALIB_GRID_LIE_HOOF = (0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50)
BEHAVIOR_CALIB_GRID_LIE_EXTENT = (0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6)
BEHAVIOR_CALIB_GRID_WALK_SPEED = (0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50, 0.55, 0.60)
BEHAVIOR_CALIB_GRID_ACTIVE_SPEED = (0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0)
BEHAVIOR_CALIB_GRID_ACTIVE_DISPLACEMENT = (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2)
```

Thresholds themselves already exist in `config.py:146-151` (`BEHAVIOR_HEAD_DOWN`,
`BEHAVIOR_LIE_HOOF`, `BEHAVIOR_LIE_EXTENT`, `BEHAVIOR_WALK_SPEED`,
`BEHAVIOR_ACTIVE_SPEED`, `BEHAVIOR_ACTIVE_DISPLACEMENT`); `DEFAULT_THRESHOLDS` in
`behavior_rules.py` is built from them.

### i18n keys the new messages use

Existing keys reused: `stats.calibrate`, `stats.calibrate.reset`, `stats.calibrate.done`,
`stats.calibrate.err`, `behavior.thresholds.title`, `behavior.<class>`,
`confirm.calibrationReset.title/text`, `cmd.act.calibration`.

New keys, RU and EN together (minimum; add what the markup needs, never a literal):

```
behavior.panel.title           behavior.panel.counts        behavior.panel.manual
behavior.panel.withoutSource   behavior.panel.perClass      behavior.panel.weakClass
behavior.panel.minForMl        behavior.calibrate.saved     behavior.calibrate.noGain
behavior.calibrate.notEnough   behavior.calibrate.result    behavior.thresholds.pose
behavior.thresholds.motion     behavior.thresholds.units.torso
behavior.thresholds.units.torsoPerSec                     behavior.drink.excluded
behavior.review.open           behavior.review.title        behavior.review.empty
behavior.review.columns.*      behavior.review.disagreements
behavior.review.total          behavior.review.notProducible
```

## Verified facts

- `sklearn` 1.8.0, `numpy` 2.2.5 are installed under `py -3.13` (3.13.1);
  `sklearn.model_selection.GroupKFold` and `sklearn.metrics.f1_score` import and run.
  Checked by the orchestrator in this environment. Confidence: verified locally.
- The plan's §3.4 formulas with `DEFAULT_THRESHOLDS` on
  `tests/fixtures/behavior_project31.json` (no motion, `measure()` from S1) give
  **18/23 = 0.7826** and **5 disagreements**: 2 stand→eat, 1 stand→lie, 1 eat→stand,
  1 walk→stand; one stand frame has no nose (`predicted None`, not a disagreement).
  Computed by the orchestrator against the committed fixture; the owner accepted this
  number as the contract (below). The plan's "4 disagreements" was an estimate.
- `tests/test_shell_contract.py` pins `PHASE6_ID_COUNT = 537` and
  `PHASE6_UNIQUE_ACTION_COUNT = 153` over `index.html`. That test is **not** in this
  stage's file list and must not change. The UI design below keeps both counts identical.
- `js/command_palette.js:227` calls `window.runCalibration()` with no argument.
- `:8010` is the only browser instance; the orchestrator owns it.

## Acceptance

Operative list. It is the stage's list with items 1, 2 and 9 pinned to the owner decision.

1. `python scripts/behavior_eval.py --project 31 --engine rules` prints
   `18/23 = 0.783` (agreement ≥ 0.78). `--engine legacy` still prints
   `4/23 = 0.174` byte-comparably to the S1 gate (the legacy path is untouched).
2. Calibration on project 31 returns `saved=true|false` with metrics that justify it;
   when `saved=true`, `metrics.cv_macro_f1 >= metrics.baseline_macro_f1` and the stored
   thresholds are the ones `GET /thresholds` returns; when `saved=false`, nothing is
   written and `GET /thresholds` still answers `source="default"`.
3. A pre-existing `behavior_thresholds_31` (legacy key) has no effect: rules use the
   defaults, or the v2 calibration when one exists.
4. `GET /thresholds` returns only live values plus units-bearing keys, `source`, `stale`,
   `engine`, `excluded_classes`; no `drink_thr`/`active_delta`/`active_per_frame`/
   `active_bbox_ratio`.
5. Browser check on `:8010`: 1280/1440/1920, light/dark, keyboard only, reduced motion,
   clean console, RU and EN, no clipped text.
6. `python scripts/check_ui_rules.py`: no counter above preflight, `main_js_lines` does
   not grow (it must fall by the removed wrappers).
7. `python scripts/check_i18n.py` → 0.
8. The palette command still calibrates the active project; the settings button calibrates
   the project open in the settings modal (bug 4).
9. On project 31 with default thresholds the review endpoint answers `total = 24`,
   `disagreements = 5` with the matrix of Verified facts; the number equals what
   `scripts/behavior_eval.py --project 31 --engine rules` prints as
   `labelled/24 - agree/23` adjusted for the `drink` rule (0 drink labels on 31). The
   seeded `:8010` project shows the same 5 rows as disagreements.
10. Every review row's `reason` contains the measured number and the threshold it was
    compared with (`nose_drop=1.26 >= 1.00`), or `drink_not_producible`.
11. The review modal: RU/EN, both themes, keyboard, reduced motion, focus returns to the
    trigger on Esc.
12. `tests/test_shell_contract.py` passes **unchanged**: `git diff` on it is empty and
    `index.html` still has 537 ids and 153 unique `data-action` values.
13. `python scripts/check_agent_roster.py` is green.
14. No golden contract from `AGENTS.md` §2 is touched; `services/behavior_geometry.py`,
    `services/motion_service.py`, `app.py`, `schemas.py` show an empty diff.
15. The one frozen assertion that pins the retired v1 thresholds key set
    (`tests/test_behavior_api.py::TestMovedEndpointsAnswer::test_thresholds_keep_the_shipped_default_keys`)
    is rewritten to the v2 payload; the test keeps its meaning ("the endpoint answers the
    shipped default thresholds"), nothing is deleted or skipped.
16. A rules prediction that reaches the DB through `services/pipeline_service.py` stores
    `behavior_source="heuristic"`, never `"rules"`; the API still answers `source="rules"`.
    Pinned by a test (`tests/test_behavior_source.py` or a pipeline-level test) that asserts
    the stored value, and `"rules"` never reaches `Annotation.behavior_source`.
17. Calibration persists a 600+ character v2 payload through the additive
    `behavior_calibrations` table (`project_id` PK, `payload` TEXT, `created_at`), not
    through `Setting.value`; a round-trip test on sqlite reads the same thresholds and
    metrics back, and `DELETE /calibrate` clears the row and the three legacy keys. Nothing
    writes the calibration JSON to `settings` any more (`Setting.value` stays
    `varchar(255)`; no ALTER).
18. `GET /api/projects/{id}/validate` requires a session (401) and project access (403),
    proven by a team-mode test; a granted user still gets 200.

## Verification commands

```
py -3.13 -m pytest -q tests/test_behavior_rules.py tests/test_behavior_calibration.py \
    tests/test_behavior_rules_project31.py tests/test_behavior_review.py \
    tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py
py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py \
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py \
    tests/test_i18n_contract.py tests/test_idor.py
py -3.13 scripts/behavior_eval.py --project 31 --engine rules
py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
python scripts/check_ui_rules.py
python scripts/check_i18n.py
python scripts/check_agent_roster.py
npm run typecheck:features
py -3.13 -m ruff check services/behavior_rules.py services/behavior_service.py \
    routers/behavior.py config.py scripts/behavior_eval.py
```

`pytest` must be run as `py -3.13 -m pytest`: plain `python` on PATH is 3.15 without the
packages. The full fast suite runs in the orchestrator's gate, not in the children's
reports.

## Preflight numbers

```
emoji 0 | inline_css 285 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (hard maximum 12306)
check_i18n.py 0 | check_agent_roster.py clean (8 agents, 7 subagents)
index.html ids 537 | unique data-actions 153  (tests/test_shell_contract.py pins)
```

Baseline to beat (S1 gate, `--engine legacy`): `4/23 = 0.174`.

## Environment

- `:8010` only. `:8000` is the owner's instance and is never touched, not even probed.
- The orchestrator starts/restarts `:8010`; children never start, restart or stop it.
- The demo data root `%TEMP%\pdb-baseline` was missing. The owner authorised the
  orchestrator to seed it on 2026-12-13; the orchestrator seeds a sqlite database with
  the project-31 fixture (24 labelled frames, sources NULL) plus one empty project, and
  restarts the instance. The visual auditor logs in to that instance only.
- No YOLO inference, training or model download. Rules calibration (sklearn
  `GroupKFold`/metrics) is allowed; RandomForest is S3 and must not run here.
- Visual states to capture: project settings → "Поведение" default; after a calibrate
  request (saved and `no_improvement` if reachable); thresholds dialog; review modal with
  the 5 disagreements; review empty state (project without labels); both themes; RU and
  EN; keyboard focus ring; reduced motion.

## Owner decisions already made

1. **The plan's formulas win over its acceptance estimate.** Default thresholds give
   18/23 = 0.783 and **5** disagreements on the committed fixture; the test pins that
   matrix. The plan's "disagreements = 4" is superseded (owner answer, 2026-12-13).
   Rules are not tuned to reach 4.
2. Labels in project 31 are human labels; their quality is judged by review mode, not by
   fitting thresholds (plan §4).
3. `drink` is never produced by the rules; it stays in the dictionary, export and manual
   labelling; `excluded_classes: ["drink"]` (plan §2.1).
4. Three S1 bugs stay closed; bug 4 (settings button calibrated the "current" project) is
   fixed here by targeting the project open in the modal.
5. Calibration must genuinely improve, not save the first grid point (plan §4).
6. Recompute and the ML gate are S3.
7. The demo data root may be seeded by the orchestrator (owner answer, 2026-12-13).
8. **Calibration storage is an additive table** (owner answer, 2026-12-13):
   `behavior_calibrations(project_id PK, payload TEXT, created_at)`. The plan's
   `settings` key does not fit `varchar(255)`; widening the column would be a non-additive
   migration, and `AGENTS.md` §2 allows adding tables.
9. **The pre-existing `GET /projects/{id}/validate` IDOR is fixed in this run** (owner
   answer, 2026-12-13), even though `app.py` is otherwise frozen: one
   `get_current_user` + `check_project_access` pair and a team-mode test. The file grows by
   those lines only.

## Decisions I made (orchestrator, recorded for the auditor)

- **Bug 4 without touching the frozen shell contract.** `index.html` keeps its 537 ids and
  153 unique `data-action` values. The three shipped actions `runCalibration`,
  `resetCalibration`, `showBehaviorThresholds` stay on the three shipped buttons; in
  `js/main.js` their existing `window.*` handlers become thin wrappers that call the new
  module with `_projectModalTarget.id` **when the project settings modal is open**, and
  with `currentProjectId` otherwise (so the command palette keeps working). The new
  "Проверить разметку" button has no `data-action`: the module binds it by class and gets
  the same resolved project id through one injected resolver. This keeps
  `tests/test_shell_contract.py` untouched (acceptance 12).
- **The review modal is built by `js/features/behavior-review.js` with
  `js/components/modal.js` (`createModal`)**, not pasted into `index.html`: the shell
  contract forbids new ids, and the kit modal is the shipped way to open a dialog. The file
  list's "index.html (модалка проверки)" is satisfied by the panel block markup; the modal
  content is module-owned. User-visible result is the plan's.
- **`summary.model` is `{exists}` only** in S2; version/staleness/promotion are S3 fields.
  The panel does not render model status in this stage.
- **`min_per_class`** is exposed by `summary` and read from
  `config.BEHAVIOR_ML_MIN_PER_CLASS = 5` (the number the plan prints in the UI sketch and
  in the S3 constants). S3 reuses this constant.
- **`review` disagrees without motion** (same input as `behavior_audit`): a single frame
  has no `dt_sec`. This reproduces the owner-approved 5.
- **The calibrate "not enough data" response keeps the plan's Russian `error` string**
  and adds `key`/`min_required` so the panel can localise. The UI renders `t(key)`.
- **`scripts/behavior_eval.py --engine ml` is parsed but answers "not available in this
  stage"** (exit 2) instead of faking an ML path; S3 fills it. `--engine auto` behaves as
  `rules` until S3, and prints `engine auto -> rules (no model in S2)`.
- **`--folds`** prints the grouped CV of the effective thresholds and of the defaults
  (macro-F1, accuracy, folds, excluded classes), read-only. It exists so acceptance 2 can
  be checked without writing settings.
- **Round 2 (after the server half returned `blocked`):** I added
  `tests/test_behavior_api.py` to the server half because one assertion pins the v1
  thresholds keys that acceptance 4 retires — the plan wins, the assertion is rewritten to
  the same meaning. I added `services/pipeline_service.py` because plan §3.7 requires the
  database to keep `heuristic`/`classifier` while the API says `rules`/`classifier`; the
  existing `_src = r.get("source") or "heuristic"` line would otherwise store `"rules"`.
  That is the mapping the plan already decided, not new scope.
- **`only_disagreements` defaults to `true`** (the implementer's reading, accepted): the
  endpoint exists for "check labelling", the panel sends the flag explicitly, and `total`
  and `disagreements` always count the whole set.

## Stop conditions

- a golden contract of `AGENTS.md` §2 would have to change;
- the brief contradicts `AGENTS.md`, the code or the design docs — report, do not pick;
- a non-additive migration, a new dependency, or a security weakening;
- `main_js_lines` above 11803, or `index.html` ids/actions above 537/153;
- the rules fall below 70 % on the fixture — freeze the numbers, report the confusion
  matrix, do not tune thresholds;
- a test would have to be weakened, deleted or skipped to make the stage pass;
- a path outside `## Ownership` needs an edit;
- brain `:8010` cannot be started, or vision is unavailable, when a visual bullet must be
  verified;
- a security P0 that can only be closed by widening the file list.
