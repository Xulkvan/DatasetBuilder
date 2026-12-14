# DatasetBuilder — определение поведения v2: геометрия, калибровка, ML

**Статус:** proposed — к исполнению через оркестратор (`/stage docs/behavior-v2-plan.md S1`)
**Дата:** 2026-12-13
**Версия:** после V16.1.0, ориентир V16.2.0
**Связанные документы:** `AGENTS.md`, `docs/backend-doctrine.md`,
`docs/apple-hig-digest.md`, `docs/i18n-contract.md`, `docs/agents/README.md`,
`docs/agents/brief-template.md`, `docs/adr/`

---

## 0. Как пользоваться этим планом

### 0.1 Порядок: четыре прогона

Этапы идут строго по порядку. Каждый этап — один brief, один аудит, один
commit (`docs/agents/runs/2026-12-13-behavior-v2-s<N>/`). Следующий этап
не начинается, пока гейт предыдущего не зелёный. Команда запуска:

```
/stage docs/behavior-v2-plan.md S1
```

(и далее `S2` … `S4`). Класс задачи — `planned`: оркестратор вырезает
раздел этапа в brief **дословно** и заполняет `brief-template.md`;
этот файл входит в коммит S1, чтобы `Source: plan` был в истории.

| Этап | Что появляется | Split | Аудит |
|---|---|---|---|
| **S1** | измерения, `dt_sec` у motion, eval-скрипт, фикстура, `routers/behavior.py`, три бага, `behavior_source` | server | code+security |
| **S2** | правила v2, калибровка v2, блок в настройках, «Проверить разметку» | sequential (server → ui) | code+visual |
| **S3** | ML v2 (артефакт, CV, гейт), пересчёт, статус модели | sequential (server → ui) | code+visual |
| **S4** | ADR, README, changelog, версия, финальный eval | parallel | code |

Почему четыре, а не шесть:

- **S1** не меняет предсказания, его «нулевой эффект» доказывают
  существующие тесты; отдельный аудит ради этого избыточен. Зато в том же
  коммите появляется видимый результат: bbox и источники меток.
- **S2** — единственный коммит, который меняет предсказания всех
  проектов и который стоит откатывать отдельно. Проверка разметки
  проверяет именно правила и без них бессмысленна — поэтому она здесь.
- **S3** — риск тихой деградации модели (версия схемы, гейт); смешивать
  с правилами нельзя.
- **S4** — релизная формальность, не этап разработки.

### 0.2 Preflight (снять до S1, записать в `gate.md`)

```
main_js_lines        11803   (жёсткий максимум 12306)
inline_css             285   (максимум 300)
important_css           64   (максимум 64)
patch_tags             265   (максимум 267)
raw_hex_css             48   (максимум 79)
window_globals         513   (максимум 516)
emoji / cyrillic_html    0   (максимум 0)
check_i18n.py            0
```

Legacy-число для сравнения: на проекте 31 (24 кадра, 24 ручные метки,
23 кадра с пригодными точками) старый движок даёт **4/23 = 17.4 %**
(с bbox) — это «до». Если в вашей базе число другое, зафиксируйте его
в gate и используйте его как baseline.

### 0.3 Что считается закрытым

Только связка: зелёный `gate.md` + финальный аудит без P0/P1 +
`Tree-SHA256` совпадает (см. `docs/agents/README.md`).

### 0.4 Жёсткие стоп-условия (действуют на всех этапах)

- `:8000` не трогать. E2E только на `:8010`.
- Никакой YOLO-инференс, YOLO-обучение, скачивание моделей.
- Обучение **RandomForest поведения** на синтетических фикстурах и на
  данных `:8010` — разрешено владельцем (см. §4).
- Чтение базы приложения скриптом `scripts/behavior_eval.py` — только
  `SELECT`, без записи; владельцем разрешено.
- Golden contracts `AGENTS.md` §2 не менять. Если этап требует — стоп,
  вопрос владельцу и ADR.
- Новых зависимостей нет (`scikit-learn` уже в `requirements.txt:28`).

---

## 1. Диагноз: что сломано и чем это доказано

Все факты проверены 2026-12-13 на проекте 31 «Свиньи_практика»
(24 кадра из `Свиньи.mp4`, 61 рамка, 24 ручные метки: 13 stand, 10 eat,
1 walk; 6 животных; 1 кадр/сек).

| # | Дефект | Где | Доказательство |
|---|---|---|---|
| 1 | `app.py` объявляет **дубль** `PredictBehaviorIn` без `bbox` и затеняет корректный класс из `schemas.py:193-196`; `getattr(payload,"bbox",None)` всегда `None` | `app.py:1748-1770` | `app.PredictBehaviorIn.model_fields == ['keypoints','animal_id']`, у `schemas.PredictBehaviorIn` поле `bbox` есть; в проде `_bbox=None` → `deprecated:true` и признаки без нормировки |
| 2 | Порог `drink_thr` из настроек не читается предиктором: при bbox берётся `bbox_y + 0.8*h`, без bbox — константа | `services/behavior_service.py:128-138` | значения 0.05 / 0.80 / 0.99 дают одинаковый результат; все 75 комбинаций калибровки дают 4/24 |
| 3 | Калибровка перебирает 3 «мёртвых» параметра; motion не передаёт | `behavior_service.py:352-412` | сохранено `{drink_thr:0.7, active_delta:0.1, active_per_frame:0.02}`; предикты до и после совпадают побитово |
| 4 | «Калибровать/Сбросить/Показать пороги» работают с `currentProjectId`, а не с проектом в модалке | `js/main.js:8898-8936` | шестерёнка в списке проектов не меняет активный проект (`js/main.js:1366`) |
| 5 | Фронт не отправляет `behavior_source` → у всех меток `NULL` | `js/canvas.js:152-160`, `js/keyboard.js:266-271` | в БД 24/24 `behavior_source IS NULL` |
| 6 | ML обучается на bbox-нормированных признаках, а в UI-кнопке получает абсолютные | `behavior_service.py:418-457` vs `app.py:1769` | на одних и тех же 24 кадрах: с bbox 100 %, без bbox 54 % |
| 7 | Обучение не переразмечает и не применяется: кнопка «поведение» пропускает рамки с уже заданным поведением | `js/main.js:3471-3473`, `pipeline_service.py:329` | после «Обучить» метки в БД не меняются |
| 8 | Эвристика теряет `withers` (visibility=0 у 7/24 кадров), падает на `hip`/bbox | `keypoint_aliases.py:162` | 155/408 точек с `visibility=0`, среди них чаще всего `withers`, `mid_spine`, `tail_base` |

Продуктовые следствия:

- На проекте 31 правило «нос ниже 80 % высоты рамки» отправляет в `drink`
  почти всех стоящих свиней: 14/24.
- Метки ручные, но 3 из 12 `stand` имеют опущенную голову
  (`nose_drop` 1.15–1.68 торса) — это либо ошибки разметки, либо кадры,
  где свинья стоит с опущенной головой. Без режима проверки это не
  выяснить.
- Простое правило «голова ниже спины» на этих данных даёт **19/23 = 82.6 %**
  при пороге 0.9–1.2 длины торса. Это и есть потолок правил; всё, что
  ниже — чинится кодом, всё, что выше — только контекстом (зона поилки)
  или ML.

---

## 2. Продуктовое решение (что должно получиться)

### 2.1 Классы

| Класс | Кто может определить | Примечание |
|---|---|---|
| `stand` | правила | поза |
| `lie` | правила | поза |
| `eat` | правила | «голова опущена» |
| `walk` | правила | нужно движение (видео) |
| `active` | правила | нужно движение (видео) |
| `drink` | **только ML или зона поилки** | на одном кадре неотличим от `eat` |

Правила **не выдают `drink`**: без зоны воды/кормушки это гадание.
`drink` остаётся в словаре, в экспорте и в ручной разметке; ML может его
выучить по абсолютной позиции в кадре (камера фиксированная).
`GET /behavior/thresholds` возвращает `excluded_classes: ["drink"]`,
UI пишет это словами.

### 2.2 Источник предсказаний

На проект хранится `behavior_engine_<id>`: `auto` (по умолчанию) /
`rules` / `ml`.

- `auto` — если есть обученная, не устаревшая и **promoted** модель,
  используется она; иначе правила.
- `rules` — только правила.
- `ml` — только модель (для отладки; если модели нет — ошибка 409).

Смешивания «модель, но с вето эвристики по уверенности» больше нет:
источник один на проект, и он виден в UI.

### 2.3 Что видит пользователь

1. В настройках проекта блок «Поведение»:
   `Размечено: 24 · вручную: 0 · без источника: 24`, разбивка по классам,
   предупреждения о недоборе (`walk: 1 — нужно ≥5`). Метки, сохранённые
   до этого обновления, источника не имеют — UI пишет это словами и
   предлагает калибровку «по всем меткам».
2. «Калибровать» → запрос, затем строка:
   `Калибровка: точность 82.6 % на отложенных кадрах (было 78.3 %),
   сохранено` **или** `не улучшило — оставлены значения по умолчанию`.
3. «Показать пороги» → живые значения, сгруппированные «Поза» /
   «Движение», с пометкой единиц (длины торса, длины торса/сек).
4. «Обучить ML» → при недоборе честный отказ с точным списком, чего не
   хватает; при успехе — OOF-метрики, сравнение с правилами и статус
   `активна` / `не активна: правила точнее`.
5. «Пересчитать поведение» → выбор «только пустые» / «все», прогресс,
   итог `обновлено N, пропущено M`. Ручные метки не затираются в режиме
   «только пустые».
6. «Проверить разметку» → список кадров, где правило уверенно спорит с
   меткой, с причиной и переходом на кадр.

### 2.4 Метрики успеха (сквозные)

| Метрика | Цель | Где проверяется |
|---|---|---|
| Правила на проекте 31 (23 кадра с якорями) | **≥ 78 %** | `tests/test_behavior_rules_project31.py` на фикстуре |
| Калибровка не ухудшает | CV-метрика ≥ дефолтов − 0 | `tests/test_behavior_calibration.py` |
| Отказ калибровки на шуме | `saved=false` | там же |
| ML не активируется без данных | 400 + `missing` | `tests/test_behavior_model.py` |
| ML активируется на достаточных данных | `promoted=true` на синтетике | там же |
| Старая модель не используется | `stale=true`, правила | там же |
| bbox доходит до предикта | `diag.bbox_provided=true` | `tests/test_behavior_api.py` |
| Пересчёт меняет метки и источник | source=`heuristic`/`classifier` | `tests/test_behavior_recompute.py` |

---

## 3. Архитектура

### 3.1 Слои (новые модули)

```
services/behavior_geometry.py  — измерения из keypoints + bbox + motion
services/behavior_rules.py     — пороги по измерениям → класс (правила v2)
services/behavior_model.py     — артефакт ML: загрузка, версия, предсказание, обучение
services/behavior_service.py   — оркестрация: выбрать движок, вернуть ответ; калибровка
routers/behavior.py            — все HTTP-точки поведения
scripts/behavior_eval.py       — офлайн-оценка (не в request path)
js/features/behavior-panel.js  — весь UI блока поведения в настройках проекта
```

Правило слоёв: `behavior_geometry` не знает про БД, правила и HTTP;
`behavior_rules` не знает про БД; `behavior_model` получает готовый
вектор измерений; `behavior_service` — единственное место, где
собираются данные из БД.

### 3.2 Измерения (`services/behavior_geometry.py`)

```python
FEATURE_SCHEMA_VERSION = 1

@dataclass(frozen=True)
class Measurements:
    body_len: float | None      # длина торса в долях кадра
    nose_drop: float | None     # (nose_y - spine_y) / body_len
    nose_forward: float | None  # (nose_x - spine_x) / body_len
    head_drop: float | None     # (nose_y - withers|neck_y) / body_len
    head_clearance: float | None  # (leg_y - nose_y) / body_len
    hoof_offset: float | None   # (leg_y - spine_y) / body_len
    body_extent: float | None   # (max_y - min_y по spine+legs) / body_len
    spine_tilt: float | None    # радианы
    speed: float | None         # длины торса / секунду
    displacement: float | None  # длины торса
    cx: float; cy: float; w: float; h: float; aspect: float
    visible: tuple[str, ...]
    missing: tuple[str, ...]
    quality: float              # 0..1, доля обязательных якорей

def measure(keypoints, bbox=None, motion=None,
            canonical_by_name=None) -> Measurements: ...

def feature_names() -> tuple[str, ...]: ...          # стабильный порядок
def feature_vector(m: Measurements) -> list[float]: ...  # отсутствующее = nan
```

Правила вычисления (детерминированные, без БД):

- `spine_*` — медиана по видимым `withers/mid_spine/hip/tail_base`
  (`visibility >= 0.5`, через `services.keypoint_aliases.canonical_keypoints`).
- `leg_*` — среднее по видимым `hoof_FL/FR/RL/RR`; если ни одной —
  `knee_*`, затем `hock_*`.
- `body_len = hypot(withers, hip)` если обе видимы, иначе
  `0.6 * hypot(bbox.w, bbox.h)`, иначе `None`.
- `speed = displacement / dt_sec`; `dt_sec` берётся из `motion["dt_sec"]`,
  иначе `frame_gap / fps`, иначе `frame_gap`.
- Все вертикальные величины делятся на `body_len` → инвариантны к
  масштабу кадра и к размеру животного.
- `quality` = число доступных обязательных якорей (`nose`, `spine`,
  `body_len`) / 3.

### 3.3 Движение (`services/motion_service.py`)

- Новый `torso_center(annotation, keypoints)`: среднее по видимым
  `withers/mid_spine/hip/tail_base`; fallback — центр bbox. **Голова не
  входит в центр** (сейчас входит `nose`, из-за этого качание головы
  выглядит как ходьба: у `stand` в проекте 31 «скорость» доходила до
  1.06 длины торса/с).
- `_check_motion` дополнительно возвращает `dt_sec`:
  `abs(cur.timestamp_sec - prev.timestamp_sec)`, если оба заданы и > 0,
  иначе `frame_gap / video.fps`, иначе `frame_gap`.
- `delta`, `frame_gap`, `bbox_moved_ratio`, `from`, `to`, `center_source`
  остаются (их читают тесты и старый код).

### 3.4 Правила v2 (`services/behavior_rules.py`)

```python
# значения приходят из config.py (BEHAVIOR_HEAD_DOWN, ...), здесь — для читаемости
DEFAULT_THRESHOLDS = {
    "head_down": 1.0,            # длины торса
    "lie_hoof": 0.35,            # длины торса
    "lie_extent": 1.10,          # длины торса
    "walk_speed": 0.25,          # длины торса / сек
    "active_speed": 1.00,
    "active_displacement": 0.60,
}

PRODUCIBLE_CLASSES = ("stand", "lie", "eat", "walk", "active")

def predict(m: Measurements, thresholds: dict) -> dict:
    # -> {"behavior": str|None, "confidence": float, "reason": str, "diag": dict}
```

Порядок (первое совпадение выигрывает):

1. `motion` есть и `speed >= active_speed` и `displacement >= active_displacement` → `active`;
2. `motion` есть и `speed >= walk_speed` → `walk`;
3. `(hoof_offset is not None and hoof_offset < lie_hoof)` или
   `(hoof_offset is None and body_extent is not None and body_extent < lie_extent)`
   → `lie`;
4. `nose_drop >= head_down` → `eat`;
5. иначе → `stand`.

Если `nose_drop is None` → `behavior=None`, `reason` =
`"need_nose_and_spine"`; если нет ни одного кадра движения — `walk` и
`active` не выдаются, и это нормально.

`confidence` — фиксированная по ветке (0.80 eat, 0.78 lie, 0.75 active,
0.72 walk, 0.60 stand); она нужна для UI и аудита, не для «вето».

`reason` всегда содержит числа: `"nose_drop=1.26 >= 1.00"`.

### 3.5 Калибровка v2 (`services/behavior_service.calibrate_behavior_thresholds`)

Вход: ручные метки (`behavior_source='manual'`), у которых есть
пригодные измерения. Если ручных меньше 10, но всего пригодных ≥ 10 —
берём все метки, в ответе `manual_only: false` и предупреждение
(именно этот путь сейчас у проекта 31: 24 метки с `source=NULL`).
Если пригодных меньше 10 — `{"error": "Мало данных (нужно >= 10
размеченных поведений)"}`.

- Разбиение: `GroupKFold(n_splits=min(5, n_groups))`; группа —
  `animal_id`, иначе `video_id`, иначе `image_id`. Кадры одного
  животного не попадают одновременно в train и в оценку.
- Цель: macro-F1 по `PRODUCIBLE_CLASSES`, у которых в метках
  поддержка ≥ 3; остальные (`drink`, редкий `walk`) исключаются из
  метрики и перечисляются в `excluded_classes`.
- Поиск: coordinate descent, 2 прохода, сетки из `config`:
  `head_down 0.6..1.6 шаг 0.1`, `lie_hoof 0.10..0.50 шаг 0.05`,
  `lie_extent 0.6..1.6 шаг 0.1`, `walk_speed 0.05..0.60`,
  `active_speed 0.5..2.0`, `active_displacement 0.3..1.2`.
- Параметр `walk_speed`/`active_speed` настраивается только при
  поддержке `walk`/`active` ≥ 3; иначе остаётся дефолт (иначе
  калибровка «настраивает» движение по данным, где его нет).
- Guard: сохранять, только если CV macro-F1 ≥ дефолтной на ≥
  `BEHAVIOR_CALIB_MIN_GAIN = 0.02`; иначе `{"saved": false, "reason":
  "no_improvement"}` и ничего не писать.
- Сохранение: `behavior_calibration_<project_id>` (v2 JSON, см. §3.6),
  сброс кэша порогов (TTL 60 с) — `invalidate_thresholds_cache`.
- Ответ: `{saved, accuracy, baseline_accuracy, n_pairs, thresholds,
  metrics: {cv_macro_f1, baseline_macro_f1, cv_accuracy,
  baseline_accuracy, n_samples, n_groups, folds, per_class,
  excluded_classes}, manual_only}`.
  `accuracy` и `n_pairs` сохраняются для совместимости старого UI.

### 3.6 Ключи настроек и артефакты

`settings`:

```
behavior_calibration_<project_id> = {
  "version": 2,
  "thresholds": {"head_down":.., "lie_hoof":.., "lie_extent":..,
                 "walk_speed":.., "active_speed":.., "active_displacement":..},
  "metrics": {"cv_macro_f1":.., "baseline_macro_f1":.., "cv_accuracy":..,
              "baseline_accuracy":.., "n_samples":.., "n_groups":..,
              "folds":.., "per_class": {..}, "excluded_classes": [..]},
  "producible_classes": ["stand","lie","eat","walk","active"],
  "data_fingerprint": "<sha256>",
  "created_at": "<ISO>"
}
behavior_engine_<project_id> = "auto" | "rules" | "ml"
```

`data_fingerprint` = `sha256` по отсортированным строкам
`"{annotation_id}:{behavior}:{behavior_source or ''}"` для меток,
попавших в обучение/калибровку. Используется только для `stale`, не для
секретов.

Старые ключи `behavior_thresholds_<id>` и `behavior_thresholds_global`
**не читаются**; `DELETE /calibrate` удаляет и их.

Артефакт ML:

```
models/behavior/behavior_clf_project_<id>_v2.pkl
models/behavior/behavior_clf_project_<id>_v2.meta.json
{
  "model_version": 2,
  "feature_schema_version": 1,
  "project_id": .., "object_class": "..",
  "feature_names": [..],
  "classes": [..], "weak_classes": {"walk": 1},
  "n_samples": .., "n_groups": ..,
  "metrics": {"oof_macro_f1":.., "oof_accuracy":.., "rules_macro_f1":..,
              "rules_accuracy":.., "per_class": {..}, "confusion": [..]},
  "promoted": true,
  "sklearn_version": "..", "trained_at": "<ISO>",
  "data_fingerprint": "<sha256>"
}
```

Правила загрузки: файл без `feature_schema_version == 1` или с чужим
`model_version` **не загружается**; `GET /classifier_meta` возвращает
`{"exists": true, "stale": true, "reason": "feature_schema_mismatch"}`.
Старый `models/behavior_clf_project_<id>.pkl` считается устаревшим.

### 3.7 HTTP (итоговый контракт)

Все точки — в `routers/behavior.py`, пути не меняются.

| Метод | Путь | Право | Ответ |
|---|---|---|---|
| POST | `/api/images/{id}/predict_behavior` | `model.inference` | `{behavior, confidence, reason, source, engine, motion, diag, received_names, deprecated}` |
| POST | `/api/images/{id}/behavior_audit` | `model.inference` | без изменений |
| POST | `/api/projects/{id}/behavior/calibrate` | `model.inference` | см. §3.5 |
| DELETE | `/api/projects/{id}/behavior/calibrate` | `model.inference` | `{status:"reset"}` |
| GET | `/api/projects/{id}/behavior/thresholds` | `annotation.write` | `{effective, source:"calibrated"|"default", metrics, stale, engine, excluded_classes}` |
| POST | `/api/projects/{id}/behavior/train_classifier` | `model.manage` | `{trained, promoted, n_samples, classes, metrics}` / 400 `{key, fallback, missing, min_per_class}` |
| GET | `/api/projects/{id}/behavior/classifier_meta` | `annotation.write` | meta или `{exists:false}` / `{exists:true, stale:true}` |
| POST | `/api/projects/{id}/behavior/recompute` | `pipeline.run` | `{status:"started", mode}` / 409 |
| GET | `/api/projects/{id}/behavior/summary` | `annotation.write` | `{labeled, manual, per_class, anchors_ok, calibration, model}` |
| GET | `/api/projects/{id}/behavior/review` | `annotation.write` | `{rows:[..], total, disagreements}` |
| POST | `/api/projects/{id}/behavior/engine` | `project.manage` | `{project_id, engine}` |

`source` в ответе предсказания: `"rules"` или `"classifier"`.
`engine` — фактически использованный (`rules`/`ml`).

**Важно:** `Annotation.behavior_source` в БД остаётся в словаре
`heuristic | manual | classifier` (`schemas.py:61-67` — валидатор не
пропустит другое). Поэтому:

- предсказание правилами пишет в БД `heuristic`, в API отдаёт
  `source="rules"`, `engine="rules"`;
- предсказание моделью пишет в БД `classifier`, в API `source="classifier"`,
  `engine="ml"`;
- ручная метка — `manual`.

Не менять словарь БД: его читают экспорт, статистика и бэкап.

---

## 4. Глобальные ограничения (для каждого этапа)

- Golden contracts `AGENTS.md` §2 не трогать; координаты остаются в
  640-пространстве, letterbox не меняется, миграции аддитивные.
- Новых зависимостей нет; `scikit-learn>=1.4` уже есть.
- `js/main.js` не растёт (жёсткий максимум 12306, текущий 11803);
  новый UI — `js/features/behavior-panel.js`; старое выносим.
- Ноль новых emoji, inline `style=`, `!important`, raw hex, `window.*`.
- Все строки UI — через `t()`/`data-i18n*`, RU и EN одновременно.
- `transition` только `transform/opacity/filter`; новые анимации не
  нужны (блок статичный), но `prefers-reduced-motion` не ломать.
- Каждый write-endpoint — permission dependency + CSRF middleware + audit.
- Никакой блокирующей ML-инференции в request path: у behaviour —
  лёгкие вычисления по уже загруженным точкам. Обучение RandomForest на
  ≤ 10 000 строк — синхронно (секунды), больше — отказ; пересчёт —
  только фоном через pipeline.
- Все новые тесты — в `tests/test_behavior_*.py` (по одному файлу на
  область), фикстуры — в `tests/fixtures/`.

**Решения владельца, принятые в обсуждении (не переоткрывать):**

- Метки в проекте 31 — ручные. Их качество проверяется режимом
  «Проверить разметку», а не подгонкой правил.
- `eat` и `drink` на одном кадре неразличимы → правила выдают `eat`,
  `drink` — только ML или зона поилки (в этом плане зоны нет).
- Три бага (bbox, `drink_thr`, чужой проект) чинятся обязательно.
- Калибровка должна реально улучшать, а не сохранять первое попавшееся.
- ML должен быть настоящим: CV, гейт, версия схемы, честный отказ.
- Обучение RandomForest поведения на синтетических фикстурах и данных
  `:8010` разрешено; YOLO-обучение/инференс/скачивание — нет.
- Пересчёт по умолчанию — только по пустым рамкам.
- `drink` в метрику калибровки не входит без зоны поилки.

---

## 5. Review Focus (риски, которые проверяем тестами)

1. **Масштаб и сдвиг.** Одна и та же поза на кадре 640×640 и на кадре,
   где животное в 2 раза меньше, должна классифицироваться одинаково.
2. **Потеря якорей.** `withers` с `visibility=0` (38 % точек) не должна
   ронять правило: оно обязано использовать `hip`/`body_len` и вернуть
   осмысленный класс, а не `None`.
3. **Движение по секундам.** Кадры с шагом 1 с и шагом 0.04 с при
   одинаковом смещении не должны давать одинаковую скорость.
4. **Утечка между фолдами.** Кадры одного животного не должны быть
   одновременно в train и в оценке калибровки/ML.
5. **Тихая деградация модели.** Старый `.pkl`, чужая схема признаков или
   рассинхрон классов не должны давать предсказания: только отказ +
   `stale`.

---

## 6. Этапы

---

### S1 — Фундамент и баги (измерения, роутер, три бага)

**Класс:** planned · **Split:** server · **Audit:** code+security · **ADR:** не нужен

#### Цель

Появляется один детерминированный способ превратить `(keypoints, bbox,
motion)` в набор чисел, все HTTP-точки поведения живут в одном доменном
роутере, три бага закрыты, сервер различает ручную и машинную метку.
Предсказания **не меняются** (правила и модель трогает S2/S3), но
видимый результат уже есть: bbox доходит до предикта, источник меток
пишется, «калибровка» больше не может уйти в чужой проект.

#### Не-цели

- Не менять правила, пороги и `predict_behavior_from_keypoints`
  (это S2).
- Не менять набор ML-признаков — иначе старый `.pkl` перестанет
  загружаться раньше S3. Допустимо только добавить параметр
  `canonical_by_name` (задача 21).
- Не переносить чужие домены (`streams`, `validate_behavior`).

#### Файлы

- Create: `services/behavior_geometry.py`
- Modify: `services/motion_service.py`
- Modify: `config.py` (константы ниже)
- Create: `scripts/behavior_eval.py`
- Create: `routers/behavior.py`
- Create: `tests/test_behavior_geometry.py`
- Create: `tests/test_motion_time.py`
- Create: `tests/test_behavior_api.py`
- Create: `tests/test_behavior_source.py`
- Create: `tests/fixtures/behavior_project31.json` (генерируется скриптом)
- Modify: `app.py` (удалить перенесённые блоки, локальный дубль
  `PredictBehaviorIn`, добавить `include_router`)
- Modify: `routers/ml.py` (удалить `behavior_audit`, `calibrate`,
  `thresholds`)
- Modify: `routers/projects.py` (удалить `train_classifier`,
  `classifier_meta`)
- Modify: `schemas.py` — переиспользовать существующий
  `PredictBehaviorIn` (в нём уже есть `bbox`, `schemas.py:193-196`)
- Modify: `routers/images.py` (логика `behavior_source`)
- Modify: `services/behavior_service.py` (`_behavior_features` и
  `_try_classifier` принимают `canonical_by_name`)
- Modify: `services/route_permissions.py` — только если перенос открыл
  путь, которого нет в списке (новых путей S1 не добавляет)

#### Константы (`config.py`)

```python
BEHAVIOR_FEATURE_SCHEMA_VERSION = 1   # services/behavior_geometry re-exports it
BEHAVIOR_HEAD_DOWN = 1.0
BEHAVIOR_LIE_HOOF = 0.35
BEHAVIOR_LIE_EXTENT = 1.10
BEHAVIOR_WALK_SPEED = 0.25
BEHAVIOR_ACTIVE_SPEED = 1.00
BEHAVIOR_ACTIVE_DISPLACEMENT = 0.60
```

(все — в единицах «длины торса» и «длины торса/сек», см. §3.2)

#### Задачи

##### A. Измерения и время

1. **Тест: масштаб.** В `tests/test_behavior_geometry.py` фикстура
   `stand_rig` (все якоря, pig стоит). `measure()` на исходных точках и
   на точках, умноженных на 0.5 (и bbox тоже), даёт одинаковые
   `nose_drop`, `hoof_offset`, `body_extent` с точностью `1e-9`.
2. **Тест: сдвиг.** Вычесть `0.1` из всех `x,y` и из bbox → те же
   относительные величины.
3. **Тест: потеря `withers`.** `withers` с `visibility=0.0`;
   `missing` содержит `"withers"`; `body_len` считается по `bbox`;
   `nose_drop` не `None` (есть `hip`).
4. **Тест: пустой вход.** `measure([], None, None)` → все величины
   `None`, `quality == 0.0`; `feature_vector` состоит из `nan`.
5. **Тест: видимость.** Точка с `visibility=0.4` игнорируется.
6. **Тест: канонические имена.** `p1/p2/p3` + `canonical_by_name` →
   измерения считаются как `nose/withers/hip`.
7. **Тест: время.** `motion={"delta":0.1,"frame_gap":2,"dt_sec":2.0}`,
   `body_len=0.2` → `speed == 0.25`; без `dt_sec`, `fps=2.0`,
   `frame_gap=2` → `dt_sec=1.0` → `speed == 0.5`.
8. **Тест: дегенеративная рамка.** `bbox.w==bbox.h==0` не делит на ноль.
9. **Тест: порядок признаков.** `len(feature_vector(m)) ==
   len(feature_names())`, значения по индексам соответствуют именам.
10. **Тест: motion по секундам.** В `tests/test_motion_time.py`:
    два кадра с `timestamp_sec` 0.0 и 3.0 → `dt_sec == 3.0`; без
    таймстемпов, `video.fps=2.0`, `frame_gap=2` → `dt_sec == 1.0`;
    `bbox_moved_ratio` по-прежнему присутствует.
11. **Тест: центр без головы.** Кадр с `nose` и `hip`; движение только
    носа (нос сдвинулся, hip нет) → `delta`/`speed` ≈ 0.
12. **Скрипт `scripts/behavior_eval.py`.**
    `--project 31 --engine legacy` печатает: всего рамок, размечено,
    по классам, согласие, матрицу ошибок. `legacy` обязан передавать
    `bbox` аннотации (как это делает pipeline) — иначе число не
    сравнить с «до». `--json` — тот же вывод машиночитаемо.
    `--dump-fixture PATH` сохраняет
    `{annotation_id, image_id, group, behavior, bbox, points:[{name,x,y,visibility}]}`
    для кадров с меткой. Скрипт только читает БД: никаких `commit()`,
    в конце `rollback()` и `close()`.
13. Сгенерировать `tests/fixtures/behavior_project31.json` и закоммитить.
14. **Регрессия:** `pytest -q tests/test_behavior.py tests/test_behavior_bbox.py
    tests/test_behavior_aliases.py tests/test_keypoint_canonical.py` — зелёные.

##### B. Роутер, баги, источник меток

15. **Перенос.** Создать `routers/behavior.py`; перенести
    `predict_behavior` (`app.py:1748-1776`), `behavior_audit`
    (`routers/ml.py:157-188`), `calibrate` POST/DELETE
    (`routers/ml.py:191-210`), `thresholds` GET
    (`routers/ml.py:212-229`), `train_classifier`
    (`routers/projects.py:1171-1184`), `classifier_meta`
    (`routers/projects.py:1211-1219`). Пути — байт-в-байт прежние.
    `app.include_router(behavior.router)`; `app.py` должен уменьшиться.
    Локальный `class PredictBehaviorIn` в `app.py:1748` удалить и
    импортировать `schemas.PredictBehaviorIn` (там уже есть `bbox`).
    У `predict_behavior` добавить `user: dict = Depends(get_current_user)`
    и `check_image_access(db, image_id, user)` — сейчас у точки нет
    явной зависимости, она полагается только на middleware.
16. **Тест: маршруты не задвоены.** `tests/test_behavior_api.py`:
    `TestClient(app)` отвечает 200/400/403 на каждом пути; в
    `app.openapi()["paths"]` каждая точка встречается один раз.
17. **Тест: bbox доходит.** POST `/api/images/{id}/predict_behavior` с
    `bbox` → ответ `diag.bbox_provided is True` и `deprecated`
    отсутствует. (Регрессия бага 1.)
18. **Тест: без bbox.** Тот же запрос без `bbox` → `deprecated is True`,
    `diag.bbox_provided is False`.
19. **Тест: проект берётся из изображения.** Предикт для изображения
    проекта A при активном проекте B использует пороги A (monkeypatch
    `_get_thresholds_cached`, проверить id).
20. **Тест: источник при сохранении.** `tests/test_behavior_source.py`:
    - изменение `behavior` без `behavior_source` → в БД `manual`;
    - изменение `behavior` с `behavior_source="manual"` → `manual`;
    - сохранение без изменения `behavior` → прежний `source` сохранён;
    - создание аннотации с `behavior` → `manual`;
    - `behavior=None` → `source` не выставляется.
21. **Тест: канонические имена в классификаторе.** `_behavior_features` и
    `_try_classifier` принимают `canonical_by_name` и передают его в
    `_kp_lookup`; тест с `{"p1":"nose"}` и подменённым загрузчиком
    возвращает `source="classifier"`.
22. **Тест: доступ.** POST `/api/images/{id}/predict_behavior` без сессии
    → 401/403 (middleware); пользователь без доступа к проекту → 403
    (как в `tests/test_idor.py`).
23. **Права.** Перенесённые пути уже есть в `route_permissions.py`;
    проверить, что middleware не отдаёт 403 на них и что новых
    незарегистрированных `/api/` путей не появилось
    (`grep -n "behavior" services/route_permissions.py`).
24. **Регрессия:** все прежние тесты поведения и `tests/test_idor.py`
    зелёные.

#### Acceptance

1. Все тесты S1 зелёные: новые и существующие (`test_behavior*`,
   `test_keypoint_canonical`, `test_idor`).
2. `python scripts/behavior_eval.py --project 31 --engine legacy`
   печатает `agreement` в диапазоне 0.15–0.20 (зафиксировать точное
   число в gate).
3. `tests/fixtures/behavior_project31.json` содержит 24 записи,
   23 из них с `nose` и хотя бы одной точкой спины.
4. Предсказания не изменились: `predict_behavior_from_keypoints` не
   тронут, `git diff services/behavior_service.py` — только
   `canonical_by_name`.
5. `grep -c "def predict_behavior" app.py` → 0; `app.py` стал короче.
6. `grep -c "behavior/calibrate" routers/ml.py` → 0.
7. bbox-тест зелёный (баг 1 закрыт).
8. `behavior_source` пишется как `manual` при ручном изменении (баг 5).
9. `_try_classifier` видит канонические имена (баг 6).
10. Все маршруты доступны по прежним путям; дублей в OpenAPI нет.
11. `python scripts/check_agent_roster.py` зелёный.

#### Verification

```
pytest -q tests/test_behavior_geometry.py tests/test_motion_time.py
pytest -q tests/test_behavior_api.py tests/test_behavior_source.py
pytest -q tests/test_behavior.py tests/test_behavior_bbox.py \
         tests/test_behavior_aliases.py tests/test_keypoint_canonical.py \
         tests/test_idor.py
python scripts/behavior_eval.py --project 31 --engine legacy
python scripts/check_agent_roster.py
ruff check services/behavior_geometry.py services/motion_service.py \
           scripts/behavior_eval.py routers/behavior.py routers/images.py
```

#### Stop

- Если `_check_motion` нельзя сделать детерминированным (нет `fps` у
  видео, таймстемпы нулевые) — зафиксировать, какой фолбэк используется,
  и не менять существующие поля.
- Если перенос маршрута меняет схему ответа или ломает API v2 —
  остановиться и отчитаться: путь и тело ответа обязаны остаться
  совместимыми.

---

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

---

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

---

### S4 — ADR, документация, версия, финальная приёмка

**Класс:** planned · **Split:** parallel (server + ui, пути не пересекаются) ·
**Audit:** code · **ADR:** — этот этап его и пишет

#### Файлы

- Create: `docs/adr/NNNN-behavior-engine-v2.md` (номер выдаёт оркестратор)
- Modify: `docs/adr/README.md` (строка в таблице)
- Modify: `README.md` (раздел «Поведение»: убрать обещания, которых нет,
  описать единицы порогов, отказ ML, пересчёт)
- Modify: `js/changelog.js` (RU/EN, `current: true`, снять предыдущий)
- Modify: `version.py` (`V16.2.0`), `package.json` (`16.2.0`)
- Create: `docs/agents/runs/2026-12-13-behavior-v2-s4/final-eval.md`
  (числа: legacy / rules / calibrated / ML на проекте 31)

#### Acceptance

1. ADR описывает: измерения, порядок правил, единицы, калибровку с
   группированной CV, гейт ML, версию схемы признаков, политику
   `drink`.
2. README не обещает `drink` от правил и «автоматическое использование
   ML вместо эвристики» без гейта.
3. Changelog: RU и EN, без emoji, один `current: true`.
4. Версии синхронны.
5. Полный быстрый прогон зелёный.

#### Verification

```
pytest -q -m "not slow and not ml"
pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
python scripts/check_ui_rules.py
python scripts/check_i18n.py
python scripts/check_agent_roster.py
npm run typecheck:features
ruff check .
mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
python scripts/behavior_eval.py --project 31 --engine rules --json
```

---

## 7. Сквозной приёмочный сценарий (после S4, на `:8010`)

1. Открыть проект с 3+ животными и ручными метками поведения.
2. «Проверить разметку» → список расхождений, переход на кадр работает.
3. «Калибровать» → числа до/после, сохранение только при улучшении.
4. «Показать пороги» → живые значения, единицы, `drink` помечен как
   неавтоматизируемый.
5. «Обучить ML» при недоборе → точный отказ; после добавления меток —
   успех, OOF-метрики и статус «активна/не активна».
6. «Пересчитать поведение» → прогресс, итог, `behavior_source`
   изменился, ручные метки в режиме «только пустые» целы.
7. Перезапуск `:8010` → калибровка и модель на месте, кэш не мешает.
8. Старый `.pkl` в `models/` → статус «устарела», предсказания от правил.

---

## 8. Реестр рисков

| Риск | Вероятность | Что делаем |
|---|---|---|
| Метки шумные → потолок правил ~80 % | высокая | режим проверки (S2), честные числа, без обещаний 95 % |
| 24 кадра мало для ML | высокая | отказ до ≥5/класс, правила остаются основным движком |
| Смена правил ломает старые тесты | средняя | S2 явно перечисляет переписываемые тесты, смысл сохраняется |
| Разные единицы у правил и ML | низкая | один вектор измерений, версия схемы, тест порядка |
| UI и бэкенд разъезжаются по контракту | средняя | контракт §3.7 в brief; visual-audit на каждую UI-половину |
| Калибровка переобучается на 24 кадрах | высокая | GroupKFold, guard +2 п.п., отказ при отсутствии выигрыша |

---

## 9. Прогресс

| Этап | Статус | Дата | Прогон |
|---|---|---|---|
| S1 | закрыт | 2026-12-13 | `docs/agents/runs/2026-12-13-behavior-v2-s1/` |
| S2 | закрыт | 2026-12-14 | `docs/agents/runs/2026-12-13-behavior-v2-s2/` |
| S3 | закрыт | 2026-12-14 | `docs/agents/runs/2026-12-13-behavior-v2-s3/` |
| S4 | закрыт | 2026-12-14 | `docs/agents/runs/2026-12-13-behavior-v2-s4/` |

### Журнал

- **2026-12-13 — S1 закрыт.** Появились измерения
  (`services/behavior_geometry.py`), роутер (`routers/behavior.py`, семь
  путей без изменений), `dt_sec` и `torso_center`, eval-скрипт и фикстура
  проекта 31. Baseline «до» из `gate.md`: **4/23 = 0.174** без motion
  (число §0.2); с motion — `1/23 = 0.043`, поэтому default
  `--motion audit`, а путь `predict` печатается рядом как диагностика.
  Закрыты: bbox доходит до предикта, `behavior_source` пишется как
  `manual` при ручной правке, `_try_classifier` принимает канонические
  имена (подключение в публичной обёртке — S2/S3). Отложено и записано в
  `gate.md`: `_try_classifier` не подключён end-to-end, `motion.delta=None`
  даёт `0.0` вместо `None`, два мёртвых импорта в `routers/ml.py`,
  префикс `group` в фикстуре (`animal:`/`video:`/`image:`).
- **2026-12-14 — S2 закрыт.** Правила v2 читают позу относительно торса
  (`services/behavior_rules.py`), `drink` правилами не выдаётся; калибровка
  v2 — `GroupKFold`, macro-F1 по классам с поддержкой ≥ 3, подъём на
  2 п.п. и честный отказ; в настройках проекта — блок «Поведение» и
  «Проверить разметку». Числа из `gate.md`: правила **18/23 = 0.783**
  (legacy 4/23 без изменений), review на проекте 31 — `total 24,
  disagreements 5` (2 stand→eat, 1 stand→lie, 1 eat→stand, 1 walk→stand;
  кадр без носа не считается) — это одобренная владельцем матрица,
  приёмка «4 расхождения» отменена. Калибровка на 31 отказывается
  (`saved=false`, выигрыш 0.0), сохранение доказывается на синтетике.
  Хранение калибровки перенесено в аддитивную таблицу
  `behavior_calibrations(project_id, payload TEXT)` — JSON калибровки
  637+ символов не влезал в `Setting.value varchar(255)`; попутно закрыт
  pre-existing IDOR `GET /projects/{id}/validate`. `main_js_lines`
  11803 → 11784, `index.html` 537 id / 153 `data-action` без изменений.
  Отложено и записано в `gate.md`: O(N) пересчёт `summary`/`review`/
  `thresholds`, синхронный фит калибровки на 10k+ меток, гонка инвалидации
  кэша после purge, ключ `behavior.thresholds.engine.ml` для S3,
  `classifier_meta` без `exists` (pre-existing, S3 перепишет).
- **2026-12-14 — S3 закрыт.** `services/behavior_model.py`: артефакт
  `models/behavior/behavior_clf_project_<id>_v2.{pkl,meta.json}` с
  `model_version 2` и схемой признаков 1 (порядок = `feature_names()` из
  геометрии), `GroupKFold` с OOF-метриками, гейт `+0.05` над правилами и
  честный отказ с точными числами; один движок на проект
  (`behavior_engine_<id>`: `auto|rules|ml`), вето эвристики и «движение
  побеждает модель» сняты; «Пересчитать поведение» запускает только стадию
  поведения через существующий pipeline; панель показывает статус модели,
  переключатель движка и итог пересчёта на активном языке. Числа из
  `gate.md`: проект 31 отказывает `missing={"walk":1}` (400), синтетика
  36 меток — OOF macro-F1 **1.0** против правил **0.8333**, `promoted`;
  обучение на 9 999 метках **6.8 с** (было 127–171 с, найдено аудитом).
  Закрыт P1: артефакт и `behavior_engine_<id>` переживали безвозвратное
  удаление проекта и наследовались новым id — purge удаляет файлы, ключ и
  кэши (P1), OOF считается пакетно под локом на проект (P2). Вердикты
  аудитов: code PASS WITH NOTES, visual/security — FAIL в первом раунде,
  PASS WITH NOTES после исправлений. `main_js_lines` 11784 → 11756,
  `index.html` 537 id / 153 `data-action` без изменений, `check_i18n` 0.
  ADR-**0026** зарезервирован за S4. Отложено и записано в `gate.md`:
  O(N) read models, лок обучения без таймаута и рост его таблицы, поле
  `n_samples` при потолке, `engine.effective` при вручную удалённом
  артефакте, `scripts/behavior_eval.py --engine ml`, отказ для
  одноклассового проекта (S4/ADR-0026).
- **2026-12-14 — S4 закрыт.** Релиз V16.2.0 оформлен документально:
  `docs/adr/0026-behavior-engine-v2.md` фиксирует измерения в длинах торса,
  порядок правил с уверенностью по ветке, единицы каждого порога, калибровку
  с групповой CV и guard +0.02, гейт ML +0.05 при схеме признаков 1/версии
  артефакта 2 и политику `drink`; README больше не обещает ни `drink` от
  правил, ни ML без гейта и не держит `bbox-relative`/`Grid Search`/старый
  `.pkl`; changelog получил двуязычную запись V16.2.0 (`current` снят с
  V16.1.0). Версии синхронны: `version.py` `V16.2.0`, `package.json` и бейдж
  `16.2.0`, `AGENTS.md` §8. Итоговые числа из `final-eval.md` на проекте 31
  (живая MySQL, только `SELECT`): legacy **4/23 = 0.174**, правила
  **18/23 = 0.783**, калибровка не сохраняется (effective == defaults,
  macro-F1 0.8199), ML честно отказывает (`walk 1 < 5`). Вердикты аудитов —
  code и visual PASS WITH NOTES, 0 P0/P1; `main_js_lines` 11756 без
  изменений, `check_i18n` 0, `npm run test:js` 267/267. Отложено и записано в
  `gate.md`: строка стадий README и формула `body_len` в ADR (P3-формулировки),
  контраст бейджа `текущая` (pre-existing), сообщение
  `behavior_eval.py --engine ml`, докстринг `routers/behavior.py` против
  таблицы прав, пробел в allow-list `backend-implementer` (README/AGENTS
  пришлось отдать `fixer`).

