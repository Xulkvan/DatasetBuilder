# ADR-0026: Движок поведения v2 — измерения в длинах торса, правила, калибровка, гейт ML

## Статус

Accepted (V16.2.0). Решение принято и реализовано в S1–S3 (2026-12-13/14).
Источник требований — `docs/behavior-v2-plan.md` §2–§4;
реализация — этапы S1–S3 (`services/behavior_geometry.py`, `services/behavior_rules.py`,
`services/behavior_service.py`, `services/behavior_model.py`, `routers/behavior.py`).
Развивает ADR-0025: явное каноническое имя точки в схеме проекта — вход измерения.

## Контекст

До v2 поведение считалось эвристикой «bbox-relative»: `nose_y` сравнивался с
`bbox.y + 0.8 * bbox.h`, `hoof_offset` — с долей высоты рамки, `drink` выдавался по одному
порогу `nose_y > bbox.y + 0.8 * bbox.h`. Одна и та же поза на 16:9 и на 1:1 давала разный
ответ, `drink` появлялся на каждом наклоне головы, а пороги нельзя было перенести на другую
камеру или другое животное. ML-ветка («если классификатор уверен > 60 %, он перебивает
эвристику») смешивала два источника в одном ответе, артефакт `models/behavior_clf_project_<id>.pkl`
не был ни версионирован, ни проверяем, а сохранение модели происходило без всякого гейта.

Нужно одно решаемое архитектурное описание: что именно измеряется, в каких единицах, в каком
порядке применяются правила, как калибруются пороги, при каких условиях модель вообще имеет
право отвечать, и что считается «поведением» в метрике.

## Решение

### 1. Измерения — один слой, единицы в длинах торса

`services/behavior_geometry.measure(keypoints, bbox=None, motion=None, canonical_by_name=None)`
— единственная реализация «как выглядит скелет». Она не знает ни БД, ни HTTP, ни правил;
правила (S2) читают `Measurements`, ML-артефакт (S3) читает `feature_vector`. Ключевые точки
проходят через `services.keypoint_aliases.canonical_keypoints`: видимость `< 0.5` отбрасывается,
имя переводится в канонический словарь, явная карта проекта `canonical_by_name` (ADR-0025)
побеждает матчер имён.

| Поле | Формула | Единица |
|---|---|---|
| `body_len` | `hypot(withers, hip)`, иначе `0.6 * hypot(bbox.w, bbox.h)` | доля кадра |
| `nose_drop` | `(nose_y - spine_y) / body_len` | длины торса |
| `nose_forward` | `(nose_x - spine_x) / body_len` | длины торса |
| `head_drop` | `(nose_y - (withers or neck)_y) / body_len` | длины торса |
| `head_clearance` | `(leg_y - nose_y) / body_len` | длины торса |
| `hoof_offset` | `(leg_y - spine_y) / body_len` | длины торса |
| `body_extent` | `(max_y - min_y по spine+legs) / body_len` | длины торса |
| `spine_tilt` | `atan2(withers_y - hip_y, withers_x - hip_x)` | радианы |
| `speed` | `displacement / dt_sec` | длины торса / секунда |
| `displacement` | `motion.delta / body_len` | длины торса |
| `cx, cy, w, h, aspect` | из bbox, иначе из видимых точек | доли кадра (`aspect` безразмерен) |

`spine_*` — медиана видимых `withers/mid_spine/hip/tail_base`; `leg_*` — среднее первой
непустой группы `hoof_*`, затем `knee_*`, затем `hock_*` по сторонам `FL/FR/RL/RR`. Секунды
берутся из `motion["dt_sec"]`, иначе `frame_gap / motion["fps"]`, иначе `frame_gap` — тот же
порядок, что в `services/motion_service`. Ноль `body_len` — «не измерено», а не бесконечность.

Отсутствующее свидетельство — `None`, никогда `0.0`: «носа не видно» и «нос лежит ровно на
спине» не должны сливаться в одно число, потому что правила их различают
(`need_nose_and_spine` против `stand`). `quality` — доля доступных обязательных якорей
(`nose`, спина, `body_len`), `visible` / `missing` — имена точек, не фичи.

Стоимость: O(n log n) по точкам одной аннотации, без I/O.

### 2. Правила — первое совпадение выигрывает

`services/behavior_rules.predict(measurements, thresholds)` читает только `Measurements`.
Шесть порогов живут в `config.py` и в `DEFAULT_THRESHOLDS`, чтобы калибровочная сетка и
значения по умолчанию не расходились. Порядок:

| # | Условие | Ответ | `confidence` |
|---|---|---|---|
| 0 | нет видимых точек | `None`, `no_visible_keypoints` | 0.0 |
| 0 | `nose_drop is None` (нет носа или спины) | `None`, `need_nose_and_spine` | 0.0 |
| 1 | есть движение, `speed >= active_speed` и `displacement >= active_displacement` | `active` | 0.75 |
| 2 | есть движение, `speed >= walk_speed` | `walk` | 0.72 |
| 3 | `hoof_offset < lie_hoof`, либо (нет копыт) `body_extent < lie_extent` | `lie` | 0.78 |
| 4 | `nose_drop >= head_down` | `eat` | 0.80 |
| 5 | иначе | `stand` | 0.60 |

Единицы порогов — те же, что у полей, с которыми они сравниваются:

| Порог | Значение | Единица |
|---|---|---|
| `head_down` | `BEHAVIOR_HEAD_DOWN = 1.0` | длины торса |
| `lie_hoof` | `BEHAVIOR_LIE_HOOF = 0.35` | длины торса |
| `lie_extent` | `BEHAVIOR_LIE_EXTENT = 1.10` | длины торса |
| `walk_speed` | `BEHAVIOR_WALK_SPEED = 0.25` | длины торса / секунда |
| `active_speed` | `BEHAVIOR_ACTIVE_SPEED = 1.00` | длины торса / секунда |
| `active_displacement` | `BEHAVIOR_ACTIVE_DISPLACEMENT = 0.60` | длины торса |

`confidence` фиксирована по ветке: это подсказка UI и ключ сортировки аудита, а не вероятность
и не вето. `reason` всегда называет сравнённые числа (`"nose_drop=1.26 >= 1.00"`), поэтому
спор с ручной меткой объясняется без профилировщика. `walk` и `active` возможны только когда
вызывающий передал движение: один кадр секунд не имеет. `resolve_thresholds` отбрасывает
неизвестные ключи и удалённые имена v1 (`drink_thr`, `active_delta`, `active_per_frame`,
`active_bbox_ratio`), а нечисловое значение откатывает к умолчанию.

`PRODUCIBLE_CLASSES = ("stand", "lie", "eat", "walk", "active")`;
`EXCLUDED_CLASSES = ("drink",)`. Стоимость: O(1) — шесть сравнений и один dict.

### 3. Калибровка — групповая CV и guard на улучшение

`services/behavior_service.calibrate_behavior_thresholds(db, project_id)` подбирает те же шесть
порогов по меткам самого проекта.

* Вход — размеченные аннотации с пригодными измерениями (`nose_drop is not None`). Если ручных
  меток (`behavior_source == "manual"`) не меньше 10, фитируются только они
  (`manual_only: true`); иначе берутся все источники (`manual_only: false`). Меньше 10 пригодных
  или меньше 2 групп — ответ `{"key": "behavior.calibrate.notEnough", "min_required": 10}`,
  ничего не пишется.
* Разбиение — `GroupKFold(n_splits=min(5, число групп))`; группа — `animal:<id>`, иначе
  `video:<id>`, иначе `image:<id>`. Префикс не даёт совпасть `animal_id == 1` и `video_id == 1`:
  одно животное никогда не оказывается по обе стороны фолда.
* Метрика — невзвешенный macro-F1 по `PRODUCIBLE_CLASSES` с поддержкой `>= 3`
  (`_CALIB_MIN_CLASS_SUPPORT`); редкие классы (`drink`, при малой поддержке `walk`) исключаются
  и перечисляются в `excluded_classes`.
* Поиск — coordinate descent, два прохода, сетки из `config.py`
  (`BEHAVIOR_CALIB_GRID_*`); `walk_speed` ищется только при поддержке `walk >= 3`,
  `active_*` — только при поддержке `active >= 3`. Равенство сохраняет более раннее значение,
  поэтому умолчания выигрывают, если данные не предпочитают другое.
* Guard: сохранять, только если OOF macro-F1 `>=` macro-F1 умолчаний `+`
  `BEHAVIOR_CALIB_MIN_GAIN = 0.02`. Иначе `{"saved": false, "reason": "no_improvement"}`
  и запись не производится; в ответе при этом возвращаются пороги, которые реально действуют
  сейчас (сохранённая калибровка или умолчания).
* Хранилище — таблица `behavior_calibrations` (`models.BehaviorCalibration`:
  `project_id` PK, `payload` TEXT, `created_at`), а не `Setting`: payload v2 — это
  `{"version": 2, "thresholds": {...}, "metrics": {...}, "producible_classes": [...],
  "data_fingerprint": "<sha256>", "manual_only": bool, "created_at": "<ISO>"}`, 600+ символов, а
  `Setting.value` — `varchar(255)`. Таблица создаётся `Base.metadata.create_all`, то есть
  аддитивной миграцией; `ALTER` не выполняется.
* После сохранения сбрасывается кэш порогов и движка (`invalidate_thresholds_cache`), чтобы
  следующее предсказание увидело новые значения без ожидания TTL 60 с.
* `data_fingerprint` — `sha256` по отсортированным `"{annotation_id}:{label}:{source}"` всех
  размеченных аннотаций; он служит только признаком устаревания (`stale`), не секретом.
  `DELETE /behavior/calibrate` удаляет строку, оба устаревших ключа
  `behavior_thresholds_<id>` / `behavior_thresholds_global` и до-фиксовый
  `behavior_calibration_<id>`.

Стоимость: O(размеченные аннотации) с выборкой ключевых точек по 500 строк; никогда O(images).

### 4. Гейт ML — модель отвечает только когда её допустили

`services/behavior_model` хранит пару файлов на проект —
`models/behavior/behavior_clf_project_<id>_v2.pkl` (Pipeline: `SimpleImputer(strategy="median")`
+ `RandomForestClassifier(n_estimators=200, class_weight="balanced", min_samples_leaf=2,
random_state=42)`) и `..._v2.meta.json`. Устаревший `models/behavior_clf_project_<id>.pkl`
не загружается никогда и репортится как `stale` / `legacy_artifact`.

Отказы обучения (`ModelRefused` → HTTP 400 `{"detail": {...}}`), до первого дерева и до записи
файла:

| Условие | `key` | Числа в теле |
|---|---|---|
| больше `BEHAVIOR_ML_MAX_SAMPLES = 10000` обучаемых метк (считается `COUNT(*)` до измерения) | `error.mlTooManySamples` | `n_samples`, `max_samples` |
| меньше `BEHAVIOR_ML_MIN_SAMPLES = 20` сэмплов или `BEHAVIOR_ML_MIN_GROUPS = 3` групп | `error.mlNotEnoughSamples` | `n_samples`, `n_groups`, `min_samples`, `min_groups` |
| поддержка класса ниже `BEHAVIOR_ML_MIN_PER_CLASS = 5` | `error.mlNotEnoughClassSamples` | `missing`, `min_per_class` |

Обучаются только `manual`-метки и строки без источника; `heuristic`/`classifier` — собственный
ответ движка, и обучать на нём модель, которая должна его обыгрывать, нельзя. Кадр без видимых
точек сэмплом не является. Валидация — та же `GroupKFold(min(5, групп))` по тем же группам
(`animal:`/`video:`/`image:`), метрики out-of-fold.

Промоушен: `promoted = oof_macro_f1 >= rules_macro_f1 + BEHAVIOR_ML_PROMOTE_GAIN`, где
`BEHAVIOR_ML_PROMOTE_GAIN = 0.05`, а `rules_macro_f1` — те же правила на тех же сэмплах.
Артефакт сохраняется в любом случае (обучение состоялось), но `promoted` в meta — то, что
разрешает движку `auto` им пользоваться; не промотированная модель остаётся диагностикой и
доступна только явному `engine=ml`.

Загрузка (`load_model`) отказывает, если `model_version != 2`, `feature_schema_version != 1`,
`feature_names` не совпадают с `services.behavior_geometry.feature_names()`, список `classes`
пуст или не совпадает с `classes_` распакованной модели: состояние `stale` с причиной
(`feature_schema_mismatch`, `model_version_mismatch`, `legacy_artifact`, `meta_missing`,
`unreadable`). Сломанный файл — отчёт, а не 500.

Инференс: модель отвечает, только если максимальная вероятность `>= BEHAVIOR_ML_MIN_PROBA = 0.55`;
ниже порога она воздерживается (`None`) и никогда не подменяет ответ угадыванием. Кэш ручек
ключуется `(path, mtime)` обоих файлов, одно обучение на проект сериализуется блокировкой на
проект, а запись идёт через `os.replace` (пара `.pkl` + `.meta.json` не бывает наполовину новой).

### 5. Версия схемы признаков

`BEHAVIOR_FEATURE_SCHEMA_VERSION = 1` в `config.py`, реэкспортируется как
`services.behavior_geometry.FEATURE_SCHEMA_VERSION`. Порядок и состав вектора задаёт
`feature_names()` — 15 полей: `body_len, nose_drop, nose_forward, head_drop, head_clearance,
hoof_offset, body_extent, spine_tilt, speed, displacement, cx, cy, w, h, aspect`. Отсутствующее
значение в векторе — `nan`, а не `0.0`, чтобы импьютер отличал «якоря нет» от «якорь в нуле».
Версия схемы и `feature_names` записываются в meta и проверяются при загрузке; менять их можно
только новым этапом, вместе с `BEHAVIOR_ML_MODEL_VERSION` (сейчас 2).

### 6. Политика `drink`

`drink` правилами не выдаётся никогда: на одном кадре «пьёт» и «ест» — одна и та же поза, а
зоны поилки в этом релизе нет. Класс остаётся в словаре, в экспорте и в ручной разметке;
`GET /behavior/thresholds` возвращает `excluded_classes: ["drink"]`, а режим «Проверить
разметку» помечает каждую `drink`-метку спором с причиной `drink_not_producible` — это именно
то, что человек должен посмотреть. Выдать `drink` может только ML (выучив абсолютную позицию
на фиксированной камере) или будущая зона поилки.

### 7. Один движок на проект, без вето

`settings`-ключ `behavior_engine_<id>` хранит `auto` (по умолчанию), `rules` или `ml`
(`ENGINE_CHOICES`). `POST /behavior/engine`: слово вне словаря — 400 `error.badEngine`, `ml`
без загружаемого артефакта — 409 `error.mlUnavailable` (конфликт состояния, а не разметка
запроса); сохранённое слово при отказе не меняется.

`auto` использует модель, только если она загружаема **и** `promoted`, иначе правила. `rules`
модель не грузит вообще. `ml` отвечает моделью, а при её отсутствии или воздержании —
`ml_unavailable`, без тихого отката в правила: отладочный переключатель не должен смешивать
два источника. Ответ `predict_behavior` несёт `source` (`rules` / `classifier`) и
`engine` (`rules` / `ml`) вместе с прежними ключами (`behavior`, `confidence`, `reason`,
`motion`, `diag`, `received_names`, `deprecated`, `warning`).

В БД словарь источника прежний и не меняется (`Annotation.behavior_source`:
`heuristic | manual | classifier`): правила пишут `heuristic`, модель — `classifier`, ручная
правка — `manual` (`routers/images._behavior_source_for_save` выводит источник из строки, а не
из запроса). `POST /behavior/recompute` запускает только стадию поведения в фоне:
`mode="empty"` (по умолчанию) заполняет кадры без метки, `mode="all"` перезаписывает
(`pipeline mode="replace"`); идущий pipeline — 409. Прогресс — существующий
`GET /pipeline/status`.

Права — по `services/route_permissions.py`: `model.inference` для predict, audit, calibrate;
`model.manage` для `train_classifier`; `pipeline.run` для recompute; `project.manage` для
переключателя движка; чтения (`thresholds`, `summary`, `review`, `classifier_meta`) —
`annotation.write`. Сверху — `check_project_access` / `check_image_access` (IDOR на проект и
кадр).

## Последствия

* Один набор порогов работает на разных камерах и размерах животного: всё нормировано на длину
  торса (проверяется `tests/test_behavior_rules.py::test_scale_invariance_of_rule`).
* `drink` больше не появляется на каждом наклоне головы; цена — `drink` выставляется только
  вручную, моделью или будущей зоной. Это осознанная потеря полноты ради честности.
* Калибровка не может ухудшить проект: она либо улучшает OOF macro-F1 минимум на 0.02, либо не
  пишет ничего. Плата — на маленьких проектах она чаще отказывается (проект 31: отказ,
  improvement 0.0).
* У модели нет права голоса без групповой CV и гейта `+0.05`; ложный промоушен возможен только
  при утечке в разбиении, а оно групповое по животному/видео/кадру.
* Версия схемы признаков и `model_version` в meta означают, что смена вектора ломает старые
  артефакты явно (`stale`) вместо тихого чтения «правильного числа неправильных величин».
* Два кэша (пороги и слово движка, TTL 60 с) и кэш артефакта держат предсказание свободным от
  запросов к настройкам на каждом кадре; все пути записи инвалидируют их, а TTL остаётся второй
  линией для многопроцессного запуска.
* Легаси-эвристика `_predict_behavior_from_keypoints_orig` остаётся байт-в-байт: она —
  baseline офлайн-оценки (`scripts/behavior_eval.py --engine legacy`, проект 31: 4/23 = 0.174
  против 18/23 = 0.783 у правил v2).
* Стоимость на кадр: O(n log n) по точкам аннотации; чтения панели — O(размеченные), блоками по
  500, не O(images).

## Альтернативы

* Оставить пороги в долях bbox и «починить» их коэффициентами — отклонено: единица измерения
  зависит от кадра, порог нельзя перенести, а `drink` остаётся неразрешимым.
* Смешивать источники (модель с вето эвристики по уверенности) — отклонено: один ответ на
  проект, названный в ответе и в UI, проверяем; смешение нельзя ни измерить, ни отладить.
* Сохранять калибровку без guard и показывать «улучшение» по train-метрике — отклонено:
  первое попавшееся значение выдавалось за улучшение.
* `KFold` вместо `GroupKFold` — отклонено: кадры одного животного по обе стороны фолда дают
  утечку и завышенный OOF.
* Хранить калибровку в `Setting`, как v1, — отклонено: `varchar(255)` не вмещает payload
  с метриками; отдельная таблица — аддитивная миграция без `ALTER`.
* Промотировать модель по абсолютной точности — отклонено: сравнение с правилами на тех же
  данных и запас +0.05 единственное, что отличает «модель лучше» от «данные лёгкие».
* Выдавать `drink` правилом по `nose_y` — отклонено: это гадание, а не измерение.
