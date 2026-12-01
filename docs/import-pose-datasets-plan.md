# DatasetBuilder — импорт COCO и YOLO-pose со скелетами

**Статус:** proposed, к реализации в отдельной сессии
**Дата:** 2026-12-01
**Ветка/версия:** после V16.0.0, ориентир V16.1.0
**Связанные документы:** `AGENTS.md`, `docs/IMAGE-PIPELINE.md`,
`docs/i18n-contract.md`, `docs/design/DESIGN.md`, `docs/design/motion-spec.md`

---

## 0. Как пользоваться этим планом

План разбит на три фазы. Их можно делать последовательно, не ломая
работающий импорт:

1. **Phase 1 — ядро импорта.** Координаты, COCO-keypoints, YOLO-pose,
   автосоздание кастомной схемы, behavior-алиасы, `flip_idx`, тесты.
   После этой фазы датасет Mendeley (194 кадра, 22 точки, 1280×720)
   импортируется напрямую и на нём можно обучать pose-модель.
2. **Phase 2 — UX конфликта схемы.** Preflight `inspect` + `commit`,
   модалка «оставить / заменить / отмена», политика старых точек,
   backup старой схемы.
3. **Phase 3 — необязательные улучшения.** Точный циклический граф
   (`edges`), выбор COCO-файлов, очистка orphan-точек, per-point
   `canonical`.

Phase 1 и Phase 2 — обязательные. Phase 3 — только если понадобится
визуальная точность 1:1 или ручное управление.

**Главный принцип:** не менять формат `ProjectKeypointSchema` в Phase 1.
Схема остаётся списком `{name, label_ru, label_en, parent}`. Рёбра
скелета в обучении, экспорте, авторазметке и behavior не участвуют —
поэтому временная потеря циклов COCO-графа ничего не ломает.

---

## 0.1 Порядок исполнения

**Phase 1:**

1. `file_service`: `letterbox_content_rect` + `original_norm_to_letterbox`;
   `display_image_service.crop_box` делегирует; тесты.
2. `_src_*` в COCO/CVAT; `_remap_box_to_letterbox`; тест 1280×720.
3. `parse_coco_detailed`: keypoints, `none`, дубликаты, `v=0`; тесты.
4. `_find_coco_files` / `_select_coco_files`; тест на Mendeley-наборе.
5. `keypoint_schema_service`: tree, schema, auto, backup; тесты.
6. Фильтр keypoints по схеме проекта; ответ/лог.
7. YOLO-pose: `data.yaml`, имена, `5+3N`; тесты.
8. Behavior-алиасы; тесты.
9. `flip_idx`; `kpt_names`/`skeleton` в экспорте.
10. Сброс кеша схемы в UI; приёмка Mendeley.

**Phase 2:**

1. `schema_diff` + `ensure(policy)`.
2. Token store + `routers/imports.py` + permissions.
3. `schema_policy` в `_process_dataset_zip`; commit.
4. `showChoice` + третья кнопка в `#dialogModal`.
5. `js/features/import-dataset.js` + i18n + wiring.
6. Тесты + браузерная проверка.

**Phase 3:** по отдельному решению, после приёмки Phase 1–2.

## 1. Цель и границы

### 1.1 Цель

Пользователь скачивает готовый датасет с рамками и скелетами
(COCO или YOLO-pose), загружает zip в приложение и получает:

- корректно спозиционированные рамки и keypoints в 640-пространстве;
- кастомную схему скелета, взятую из датасета (имена точек и связи);
- работающее определение поведения для датасетов с осмысленными
  именами точек;
- возможность сразу обучить pose-модель и запустить авторазметку.

### 1.2 Non-goals

- Не улучшаем качество самой pose-модели и не меняем train-пайплайн,
  кроме `kpt_shape`/`flip_idx`.
- Не делаем автоматическое слияние разных схем в одну.
- Не удаляем и не переименовываем старые keypoints автоматически.
- Не поддерживаем несколько разных `kpt_shape` в одном проекте
  (Ultralytics pose это не поддерживает).
- Не добавляем новые зависимости.
- Не трогаем golden contracts из `AGENTS.md` §2; наоборот, импорт
  начинает соблюдать контракт 640-пространства.

---

## 2. Текущее состояние: факты, на которых строится план

### 2.1 Импорт

| Что | Где | Поведение сейчас |
|---|---|---|
| Роут импорта | `app.py:2069` `POST /api/projects/{project_id}/import` | принимает zip, определяет формат, зовёт `_process_dataset_zip` |
| Определение формата | `services/zip_import_service.py:280` `detect_format` | возвращает **первый** COCO JSON, CVAT XML или `labels/` |
| COCO | `services/zip_import_service.py:145` `parse_coco` | читает только `bbox`; `annotations[].keypoints`, `categories[].keypoints`, `categories[].skeleton` игнорируются |
| YOLO | `services/zip_import_service.py:167` `parse_yolo` | читает только `cls xc yc w h`; колонки pose игнорируются |
| CVAT | `services/cvat_service.py:100` `parse_cvat_xml` | единственный парсер, который создаёт keypoints из `<skeleton><points>` |
| Label Studio | `services/zip_import_service.py:248` | только `rectanglelabels` |
| Запись аннотаций | `services/zip_import_service.py:540-562` | создаёт `Annotation` из нормализованных координат парсера |
| Фильтр keypoints | `services/zip_import_service.py:573-585` | `if nm in KEYPOINT_VALID` — **глобальные 17**, а не схема проекта |
| Ответ | `services/zip_import_service.py:601-608` | `format`, `imported_images`, `matched_images`, `added_annotations`, `unmatched_count` и т.д. |

### 2.2 Координаты

- `services/file_service.py:116` `letterbox()` приводит любое изображение к
  640×640 с полями `(114,114,114)`.
- `_process_dataset_zip` сохраняет letterbox-JPEG (`:477`) и пишет
  `width=640`, `height=640`, `original_width/height=исходные`.
- Аннотации хранятся в 640-пространстве: `js/features/display-crop.js:4`
  прямо это фиксирует.
- Парсеры же нормализуют координаты по **исходному** кадру
  (`_px_xywh_to_norm`, `x/iw`, `y/ih`) и записывают их без пересчёта.
- Следствие: для неквадратного кадра (1280×720) рамки и точки уезжают
  по вертикали примерно в 1.78 раза ещё до всяких скелетов.

### 2.3 Схема скелета

- Дефолтная схема: `config.py:56-74` — 17 точек, поле `parent`.
- Хранение: `models.py:170` `ProjectKeypointSchema`
  (`project_id` unique, `schema_json` Text).
- Чтение: `config.py:225` `get_keypoint_schema_for_project()` → список
  кортежей `(name, label_ru, label_en, parent)`.
- API:
  - `GET/PUT/DELETE /api/projects/{id}/keypoint_schema` —
    `routers/projects.py:613-679`;
  - `GET /api/keypoint_schema?project_id=` — `routers/ml.py:239`,
    отдаёт `names` + `edges`, где `edges` строятся из `parent`.
- UI: `js/main.js:694` `loadKeypointSchema()` кеширует схему по
  `projectId`; `js/main.js:4806` после импорта вызывает `loadImages()`,
  но **не** сбрасывает кеш схемы.

### 2.4 Поведение

- `services/behavior_service.py:92` `_kp_lookup()` собирает
  `{name: (x,y)}` по точным именам.
- Эвристики (`:152-269`) и признаки классификатора (`:393-432`)
  используют канонические имена:
  `nose`, `head_top`, `neck`, `withers`, `mid_spine`, `hip`,
  `tail_base`, `hoof_FL/FR/RL/RR`.
- `_get_stable_center` (`:111`) смотрит на ORM-объекты по точным именам.
- Следствие: датасет с именами `Snout`, `Left shoulder`, `Left flank`
  даёт `behavior=None`, причина `no_visible_keypoints`.

### 2.5 Обучение и экспорт

- `services/train_service.py:68` `prepare_training_dataset_pose()`:
  `n_points = len(schema)`, `name_to_idx` по схеме;
  `_ann_keypoints_as_list` (`:34`) заполняет отсутствующие точки
  `[0,0,0]`, видимость `<0.5` пишет как `v=1`.
- `services/train_service.py:48` `_compute_flip_by_names()` понимает
  только суффиксы `_FL/_FR/_RL/_RR/_L/_R`; `Left shoulder`/`l_ear`
  не распознаёт.
- `services/export_service.py:127` `_kp_yolo_row()` и запись
  `data.yaml` (`:304-313`) пишут `kpt_shape` и `flip_idx`, но **не**
  пишут имена точек.
- COCO-экспорт (`services/export_service.py:480-545`) пишет
  `categories[].keypoints` и `annotations[].keypoints`, но не
  `skeleton`.
- Авторазметка (`services/ml_service.py:288`) уже использует схему
  проекта — кастомная схема ей подходит.

### 2.6 Лимиты

`config.py:165-174`:

- zip ≤ **2048 МБ** (`MAX_IMPORT_MB`);
- распаковано ≤ **10240 МБ** (`MAX_EXTRACTED_MB`);
- файлов ≤ **10 000** (`MAX_EXTRACTED_FILES`);
- одно изображение ≤ 50 МБ (`MAX_UPLOAD_MB`);
- pHash-порог дубликатов — 6 (`config.py:107`).

BamaPig2D: zip 8.02 ГБ, после распаковки 9.23 ГБ — не проходит по zip
лимиту, близко к лимиту распаковки. Mendeley: 258 МБ — проходит.

### 2.7 Проверенные датасеты

| Датасет | Факты | Формат | Лицензия |
|---|---|---|---|
| **Mendeley Pig pose estimation** (Brunner et al., 2026) | 194 кадра 1280×720, 1 737 инстансов, 22 точки, 4 сплита (100 train / 24 val / 36 test / 34 cluster) | COCO keypoints; `categories[].keypoints` + `skeleton`; в архиве 7 JSON, из них 3 варианта train (`_old`, `_occ-filtered`) | CC BY 4.0, 258 МБ |
| **BamaPig2D** (MAMMAL, 2022) | 3 340 изображений, 10 356 + 1 148 инстансов, 23 слота / 19 валидных точек, 4 `none` | COCO + силуэты | repo MIT, просят цитирование, 8.02 ГБ |
| **AP-10K** (2021) | 10 015 изображений, 54 вида, 17 точек | COCO | CC BY 4.0 |
| **Zenodo 20370788** | 5 300 кадров, 63 600 инстансов, 9 точек + поведение | YOLOv8n-pose + CVAT | CC BY 4.0, основной zip 2.6 ГБ |
| **SwinePose v2** | 3 814 кадров, 15 точек, вид сбоку | COCO | CC BY 4.0, файлы restricted |

Mendeley — приёмочный датасет Phase 1: он маленький, напрямую
скачивается и полностью покрывает сценарий «рамки + скелет + поведение».

### 2.7.1 Источники

- Mendeley, Pig pose estimation — https://doi.org/10.17632/sn49zt6jpw.1
  (файл `pig_pose_estimation.zip`, 257 682 189 байт, CC BY 4.0).
- BamaPig2D — https://github.com/anl13/MAMMAL_datasets
  (Google Drive/Baidu, 8.02 ГБ zip; ключи `g_jointnames`/`g_bones` в
  `utils.py`).
- AP-10K — https://github.com/AlexTheBad/AP-10K (CC BY 4.0).
- SwinePose v2 — https://doi.org/10.5281/zenodo.19358699 (CC BY 4.0,
  файлы restricted).
- Pig Skeleton/Image Behavior — https://doi.org/10.5281/zenodo.20370788
  (CC BY 4.0, YOLOv8n-pose + CVAT, 9 точек).

---

## 3. Принятые решения (decision log)

| # | Решение | Обоснование |
|---|---|---|
| D1 | Поддерживаем COCO и YOLO-pose, не только COCO | Пользователь может принести датасет из другого приложения |
| D2 | Behavior должен работать для импортированных датасетов | Иначе импорт «сырой»: точки есть, поведения нет |
| D3 | Алиасы behavior — чистая функция нормализации имени, без изменения схемы | Не требует миграций, работает для COCO/Bama/AP-10K; экзотические имена можно переименовать в редакторе |
| D4 | Формат схемы в Phase 1 не меняем; COCO-циклы → spanning tree | Рёбра не участвуют в ML; риск правки формата выше пользы |
| D5 | Автосоздание схемы — только когда в проекте нет keypoints; существующую схему не перезаписываем без подтверждения | Не ломаем разметку |
| D6 | При замене схемы старые keypoints остаются в БД (orphan), не удаляются и не переименовываются | Обратимо, без потери данных; переименование many-to-one невозможно корректно |
| D7 | Старую схему при замене сохраняем в backup-файл | Страховка без миграции |
| D8 | `none`-плейсхолдеры COCO выкидываем с пересчётом индексов | Не создаём мёртвые выходы модели |
| D9 | Несколько COCO JSON: сплиты мержим, варианты одной разметки — один по каноническому имени | Иначе Mendeley импортирует 100 кадров вместо 194 или утраивает train |
| D10 | YOLO без имён → `kp_1..kp_N` + предупреждение | Имена невозможно вывести; точки всё равно импортируются |
| D11 | Phase 2 — модалка конфликта с `keep/replace/cancel` | Пользователь должен видеть последствия |
| D12 | Старый прямой `POST /import` остаётся для API с политикой `auto` | Обратная совместимость |

---

## 4. Целевой поток импорта

```
zip
 └─ detect:
     ├─ COCO: все JSON с images+annotations
     │    ├─ выбрать сплиты, отбросить варианты одной разметки
     │    ├─ parse boxes + keypoints + category meta
     │    └─ schema: names, source_indices, skeleton
     ├─ YOLO: data.yaml (kpt_shape, kpt_names, skeleton) + labels
     └─ CVAT / LS / images_only — как сейчас
 └─ выбрать доминирующую категорию
     └─ приоритет: category.name == project.object_class
 └─ схема:
     ├─ имена совпали с текущей        → использовать текущую
     ├─ нет keypoints в проекте        → создать/заменить из датасета
     ├─ датасет — надмножество текущей → заменить (старые имена сохраняются)
     └─ иначе                          → keep (Phase 1) / модалка (Phase 2)
 └─ пересчёт координат: src → 640 letterbox
 └─ вставка Annotation + Keypoint по схеме проекта
 └─ ответ: counts, schema_created/replaced, keypoints_imported/skipped
```

---

# PHASE 1 — ядро импорта

## 5.1 Общая математика letterbox

**Проблема:** формула `letterbox()` сейчас продублирована в
`display_image_service.crop_box()`. Нужен один источник истины.

**Файл:** `services/file_service.py` (рядом с `letterbox`).

```python
def letterbox_content_rect(org_w, org_h, size=640) -> tuple[int, int, int, int]:
    """(pad_x, pad_y, content_w, content_h) для letterbox-а."""
```

- `pad_x = (size - content_w) // 2`, `pad_y = (size - content_h) // 2`;
- `content_w = max(1, round(org_w * min(size/org_w, size/org_h)))`, аналогично `content_h`;
- ровно та же арифметика, что в `letterbox()`.

Затем:

- `services/display_image_service.py:48` `crop_box()` переписать на вызов
  `letterbox_content_rect()` (поведение не меняется, тесты
  `tests/test_display_image.py` должны остаться зелёными).
- Добавить в `file_service.py`:

```python
def original_norm_to_letterbox(x_norm, y_norm, src_w, src_h, size=640):
    pad_x, pad_y, cw, ch = letterbox_content_rect(src_w, src_h, size)
    return ((x_norm * cw + pad_x) / size,
            (y_norm * ch + pad_y) / size)
```

## 5.2 `_src_w` / `_src_h` в парсерах

Парсер должен вернуть размеры кадра, к которым он нормализовал
координаты. Иначе импортёр не отличит внешний кадр 1280×720 от
собственного экспорта приложения в 640×640.

- `parse_coco`: в каждый бокс добавить
  `"_src_w": int(img.get("width") or 0)`, `"_src_h": ...`.
- `parse_cvat_xml` (`services/cvat_service.py`): в `rec` и `sk_rec`
  добавить `_src_w=iw`, `_src_h=ih`.
- `parse_yolo` / `parse_label_studio`: `_src_*` не нужны — импортёр
  возьмёт `im.original_width/height` (YOLO/LS нормализуют к самому
  изображению).

## 5.3 Пересчёт координат в `_process_dataset_zip`

**Файл:** `services/zip_import_service.py`, вокруг `:540-562`.

```python
def _remap_box_to_letterbox(b: dict, src_w: int, src_h: int) -> dict:
    if not src_w or not src_h:
        return b
    if src_w == FIXED_SIZE[0] and src_h == FIXED_SIZE[1]:
        return b  # уже 640-пространство
    pad_x, pad_y, cw, ch = letterbox_content_rect(src_w, src_h)
    sx, sy = cw / src_w, ch / src_h

    x1 = b["x"] * src_w * sx + pad_x
    y1 = b["y"] * src_h * sy + pad_y
    x2 = (b["x"] + b["w"]) * src_w * sx + pad_x
    y2 = (b["y"] + b["h"]) * src_h * sy + pad_y
    out = dict(b)
    out["x"] = clamp01(x1 / 640)
    out["y"] = clamp01(y1 / 640)
    out["w"] = clamp01((x2 - x1) / 640)
    out["h"] = clamp01((y2 - y1) / 640)
    out["keypoints"] = [
        {**kp,
         "x": clamp01((kp["x"] * src_w * sx + pad_x) / 640),
         "y": clamp01((kp["y"] * src_h * sy + pad_y) / 640)}
        for kp in b.get("keypoints", [])
    ]
    return out
```

В цикле создания аннотаций:

```python
src_w = int(b.get("_src_w") or im.original_width or im.width or 0)
src_h = int(b.get("_src_h") or im.original_height or im.height or 0)
b = _remap_box_to_letterbox(b, src_w, src_h)
```

**Почему так, а не в каждом парсере:**

- собственный CVAT/COCO экспорт приложения уже в 640-пространстве:
  `_src_* = 640` → no-op;
- внешний COCO/CVAT с 1280×720 → пересчёт;
- YOLO/LS → `im.original_*`;
- исправляются не только точки, но и рамки во всех форматах.

**Инвариант:** после импорта `Annotation.x/y/w/h` и `Keypoint.x/y` —
в 0..1 letterbox-пространства 640×640. Это контракт `AGENTS.md` §2.

## 5.4 COCO: keypoints, имена, `none`, категории

**Файл:** `services/zip_import_service.py`.

Ввести вспомогательную структуру (dict/dataclass):

```python
{
  "id": 5,
  "name": "pig",
  "names": [...],            # имена схемы, без placeholders, уникальные, <=32
  "source_indices": [...],   # индексы в annotations[].keypoints
  "skeleton": [[i, j], ...], # 0-based пары уже в индексах names
  "ann_count": 895,
}
```

Алгоритм:

1. Прочитать `categories`.
2. Для каждой категории:
   - взять `category.get("keypoints")` (только list);
   - нормализовать имена: `strip`, схлопнуть пробелы, обрезать до 32,
     устранить дубликаты суффиксом `_2`, `_3`;
   - выкинуть placeholder-имена: `none`, `None`, `""`, `n/a`, `na`;
   - сохранить `source_indices` — позиции оставшихся имён в исходном
     массиве;
   - `skeleton` привести к 0-based и пересчитать через `source_indices`;
   - посчитать `ann_count`.
3. Для каждой аннотации:
   - `cat = categories.get(ann["category_id"])`;
   - `bbox` обязателен (если нет — посчитать min/max по видимым точкам,
     это дешёвая устойчивость);
   - `kp_flat = ann.get("keypoints") or []`;
   - для `k, src_i` из `enumerate(source_indices)`:
     `x, y, v = kp_flat[3*src_i : 3*src_i+3]`;
     если `v <= 0` — пропустить;
     добавить `{name: names[k], x: x/src_w, y: y/src_h, visibility: 1.0}`;
   - `_src_w/_src_h` — из `images[]`.
4. Вернуть `(boxes_by_stem, meta)`.

Сигнатуры:

```python
def parse_coco_detailed(json_path, default_label=DEFAULT_OBJECT_CLASS):
    """-> (dict[str, list[dict]], dict)"""

def parse_coco(json_path, default_label=DEFAULT_OBJECT_CLASS):
    """Backward-compatible wrapper -> только boxes."""
```

`parse_coco` остаётся, потому что `app.py:135` реэкспортирует его.

**Visibility:** `v=1` (occluded, but labeled) и `v=2` (visible) → `1.0`.
В приложении видимость бинарная; отсутствующие точки не пишем вовсе,
чтобы `train_service` заполнил их `v=0` и loss их игнорировал.

**Multi-category:** у приложения один `object_class`. Все рамки
получают label проекта (как сейчас). Keypoints берутся по категории
аннотации. Схема — по доминирующей категории:

1. категория с `name == project.object_class` (case-insensitive);
2. иначе категория с максимальным `ann_count`.

Если у других категорий другой набор точек — их точки не попадут в
схему и будут пропущены в импорте; это считается и логируется.

## 5.5 Несколько COCO JSON в одном zip

**Проблема:** `detect_format` возвращает первый JSON. В Mendeley 7 JSON:
`vitpose_train.json`, `vitpose_train_old.json`,
`vitpose_train_occ-filtered.json`, `vitpose_val.json`,
`vitpose_test.json`, `cluster_selection.json` и один вспомогательный.
Слепой парсинг всех утроит train.

**Алгоритм выбора:**

1. Найти все `*.json` в распакованном архиве.
2. Прочитать с лимитом (например, 256 МБ на файл); оставить только
   dict с `images` и `annotations`.
3. Сгруппировать по набору stem-ов изображений:
   - два файла в одной группе, если пересечение stem-ов непусто;
   - транзитивное замыкание.
4. В каждой группе выбрать один файл:
   - сначала отбросить имена, содержащие `old`, `occ-filtered`,
     `filtered`, `backup`, `copy` (case-insensitive);
   - из оставшихся — с максимальным числом аннотаций;
   - при равенстве — короткий путь/раньше в сортировке.
5. Распарсить выбранные, смержить `boxes_by_stem`.
6. Дедуплицировать точные боксы в рамках stem:
   `(round(x,6), round(y,6), round(w,6), round(h,6))`.

Для Mendeley это даст: train + val + test + cluster = 194 кадра,
1 737 инстансов; `_old`/`_occ-filtered` пропущены.

Сигнатуры:

```python
def _find_coco_files(zip_dir: str) -> list[str]
def _select_coco_files(paths: list[str]) -> tuple[list[str], list[str]]
```

`detect_format` оставляем для CVAT/LS/YOLO; при `fmt == "coco"`
`_process_dataset_zip` вызывает `_find_coco_files` + `_select_coco_files`
вместо одного `src`.

**Логирование/ответ:** `coco_files_selected`, `coco_files_skipped`.

Phase 2 может показать список и дать выбрать вручную.

## 5.6 YOLO-pose: `data.yaml`, имена, skeleton

**Файл:** `services/zip_import_service.py`, `parse_yolo`.

### 5.6.1 Мини-парсер `data.yaml`

PyYAML в текущем окружении может отсутствовать; тащить зависимость не
нужно. Нужны только простые ключи:

```python
def _read_pose_yaml(path) -> dict:
    """key: value; значения-списки через ast.literal_eval."""
```

- строки `key: value`, комментарии `#` обрезать;
- если значение начинается с `[`, `{`, `'`, `"` — `ast.literal_eval`;
- иначе — `str`/`int`;
- ошибки не валят импорт: возвращаем то, что прочитали.

Поддерживаемые ключи:

- `kpt_shape: [N, 3]` — число точек;
- `kpt_names: [...]` — имена (необязательно);
- `skeleton: [[i, j], ...]` — рёбра (необязательно, 1-based или 0-based);
- `names: [...]` / `nc` — классы (используются как fallback).

Дополнительно ищем `keypoint_schema.json` в корне архива:

```json
{"names": ["nose", "..."], "skeleton": [[1, 2], [2, 3]]}
```

### 5.6.2 Парсинг label-строк

```python
n_kpt = int(data.get("kpt_shape", [0, 3])[0]) or inferred_from_first_line
names = data.get("kpt_names") or schema_json_names or [f"kp_{i+1}" ...]
parts = line.split()
if len(parts) >= 5 + 3 * n_kpt:
    for i in range(n_kpt):
        px, py, v = map(float, parts[5 + 3*i : 8 + 3*i])
        if v > 0:
            keypoints.append({"name": names[i], "x": px, "y": py, "visibility": 1.0})
```

- 5 колонок → только бокс;
- `v=0` → пропуск;
- `label` = класс проекта;
- `_src_*` не заполняем — импортёр возьмёт `im.original_*`.

### 5.6.3 Безымянный YOLO

Если имён нет:

- генерируем `kp_1 … kp_N`;
- схема без рёбер (точки);
- в ответе/логе флаг `unnamed_keypoints: true`;
- UI/лог предупреждает: «переименуйте точки в настройках проекта,
  иначе behavior не определится».

### 5.6.4 Экспорт приложения

Чтобы round-trip из собственного YOLO-экспорта не терял имена:

- `services/export_service.py:304-313` (и legacy-писатель в
  `app.py:2609-2620`) добавить в `data.yaml`:
  - `kpt_names: [...]` из схемы;
  - `skeleton: [[i+1, j+1], ...]` из `parent` (1-based для совместимости).
- Это не ломает Ultralytics: неизвестные ключи он игнорирует.

## 5.7 `services/keypoint_schema_service.py` (новый)

Чистые функции без FastAPI:

```python
def normalize_names(raw_names) -> list[str]
def split_placeholders(names) -> tuple[list[str], list[int]]
def coco_parents_from_skeleton(names, skeleton) -> list[str | None]
def schema_dicts(names, parents, labels=None) -> list[dict]
def schema_from_coco_category(cat) -> list[dict]
def schema_from_yolo(meta) -> list[dict]
def current_schema_dicts(db, project_id) -> list[dict]
def project_has_keypoints(db, project_id) -> bool
def keypoint_counts_by_name(db, project_id) -> dict[str, int]
def schema_diff(current, incoming, existing_counts) -> dict
def ensure_project_schema(db, project_id, incoming, policy="auto") -> dict
def backup_schema(project_id, schema_dicts) -> str | None
```

### 5.7.1 Skeleton → parent (spanning tree)

COCO `skeleton` — произвольный граф, у приложения один `parent` на
точку. Делаем дерево:

1. Привести рёбра к 0-based:
   - если есть индекс 0 → уже 0-based;
   - иначе `(a-1, b-1)`;
   - отбросить self-loops и индексы вне диапазона.
2. Построить adjacency.
3. BFS/DFS от точки с максимальной степенью (tie — меньший индекс).
4. Для каждого непосещённого соседа `parent[neighbor] = name[current]`.
5. Для остальных компонент — новый корень (`parent=None`).
6. Циклы закрываются за счёт `visited`; лишние рёбра отбрасываются.

Все точки сохраняются, рёбер становится `N - components`.

### 5.7.2 `schema_diff`

```python
{
  "current_names": [...],
  "incoming_names": [...],
  "names_equal": bool,            # как множества
  "order_changed": bool,
  "incoming_superset": bool,      # все текущие имена есть во входящей
  "added": [...],
  "removed": [...],
  "matching_names": int,
  "edges_changed": bool,
  "existing_keypoints": int,
  "orphan_names": [...],          # removed, у которых есть данные
  "orphan_keypoint_count": int,
}
```

`edges_changed`: сравнить `parent` по имени (нормализовать к
неориентированным парам или к `parent`-отношению).

### 5.7.3 `ensure_project_schema`

Политики:

- `keep` — ничего не менять;
- `replace` — заменить схему, сохранить backup старой, вернуть
  `{"replaced": True, "backup_path": ...}`;
- `auto`:
  - нет keypoints в проекте → создать/заменить;
  - имена совпадают (множества) → заменить (безопасно: старые имена
    все есть в новой);
  - входящая — надмножество текущей → заменить (orphan-ов нет);
  - иначе → keep;
- если текущая схема совпадает с входящей по именам и `parent` —
  no-op.

Создание/замена:

```python
row = db.query(ProjectKeypointSchema).filter_by(project_id=project_id).first()
if row is None:
    db.add(ProjectKeypointSchema(project_id=project_id,
                                 schema_json=json.dumps(schema, ensure_ascii=False)))
else:
    row.schema_json = json.dumps(schema, ensure_ascii=False)
db.flush()
```

Без миграций: таблица уже есть.

### 5.7.4 Backup

`backup_schema()`:

- если старая схема — дефолтная 17, backup не нужен (её можно вернуть
  через DELETE-эндпоинт);
- если кастомная — писать
  `BACKUP_DIR/keypoint_schema_project_<id>_<timestamp>.json`
  (`{schema: [...], replaced_at, reason}`);
- вернуть путь для лога/ответа.

### 5.7.5 Критичность: дерево vs циклический граф

- Обучение, экспорт, авторазметка и behavior **не используют рёбра**.
  Модель учит координаты точек; `parent` нужен только для рисования
  линий и режима скелета.
- Дерево сохраняет все точки и `N - components` связей; теряются только
  «лишние» линии (например, контур туловища). Основные цепочки
  (голова—шея—спина—таз—ноги) остаются.
- Дефолтная схема приложения — тоже дерево, поэтому поведение UI
  консистентно.
- Практический вывод: для Phase 1 этого достаточно. Если демо требует
  визуальной точности 1:1 — Phase 3 `edges`.

### 5.7.6 Почему формат схемы не меняем

`ProjectKeypointSchema.schema_json` читают:

- `config.get_keypoint_schema_for_project` (4 поля);
- training/export (имена, порядок, `parent`);
- manual save (`routers/images.py`);
- UI `/api/keypoint_schema` (names + edges из parent);
- backup (`schemas_backup.KeypointSchemaEntry`).

Ни один из них не использует `edges`/`canonical`. Если добавить поля:

- `PUT /api/projects/{id}/keypoint_schema` сохранит только то, что
  прислал UI-редактор, и может потерять новые поля;
- backup-модель отбросит их, пока не обновить `schemas_backup.py`;
- понадобится merge-on-save по имени + тест round-trip.

Это не «сломает логику», но создаст тихую потерю данных. Поэтому в
Phase 1 формат не меняем: tree + alias matcher. Phase 3 добавляет поля
осознанно, с тестами round-trip.

## 5.8 Автосоздание схемы в импорте

**Файл:** `services/zip_import_service.py`, после парсинга COCO/YOLO и
до вставки аннотаций.

```python
incoming = schema_from_coco_category(dominant_cat)
# или schema_from_yolo(meta)
schema_state = ensure_project_schema(db, project_id, incoming, policy="auto")
```

Порядок:

1. images уже импортированы и закоммичены (как сейчас);
2. parse → meta;
3. `ensure_project_schema` (flush);
4. `valid_names = {k[0] for k in get_keypoint_schema_for_project(db, project_id)}`;
5. аннотации/keypoints;
6. commit.

`get_keypoint_schema_for_project` увидит созданную строку после flush.

## 5.9 Вставка keypoints по схеме проекта

**Файл:** `services/zip_import_service.py:573-585`.

Заменить:

```python
if nm in KEYPOINT_VALID:
```

на:

```python
valid_names = {k[0] for k in get_keypoint_schema_for_project(db, project_id)}
...
seen = set()
for kp in kps:
    nm = str(kp.get("name", "")).strip()
    if nm and nm in valid_names and nm not in seen:
        seen.add(nm)
        db.add(Keypoint(...))
        keypoints_imported += 1
    else:
        keypoints_skipped_schema += 1
```

Это одновременно чинит ручной импорт в проект с кастомной схемой:
сейчас `KEYPOINT_VALID` его ломает.

## 5.10 Behavior-алиасы

**Новый файл:** `services/keypoint_aliases.py` (чистый, без БД).

```python
def canonical_keypoint_name(name: str) -> str | None
def canonical_keypoints(keypoints, *, aggregate=True) -> dict[str, tuple[float, float]]
```

### 5.10.1 Нормализация

- lower-case, `_`/`-` → пробел, схлопнуть пробелы;
- side-токены: `left`, `right`, `l`, `r` (prefix/suffix);
- part-токены и приоритеты:

| Паттерн | Canonical |
|---|---|
| `snout`, `nose` | `nose` |
| `head top`, `top of head`, `head` | `head_top` |
| `ear` + side | `ear_L` / `ear_R` |
| `neck` | `neck` |
| `withers`, `shoulder` | `withers` |
| `spine`, `back`, `flank`, `center`, `centre` | `mid_spine` |
| `hip`, `pelvis` | `hip` |
| `tail` | `tail_base` |
| `elbow` + side | `knee_FL` / `knee_FR` |
| `hand`, `paw`, `front paw` + side | `hoof_FL` / `hoof_FR` |
| `knee`, `stifle` + side | `hock_RL` / `hock_RR` |
| `foot`, `back paw`, `hind paw` + side | `hoof_RL` / `hoof_RR` |
| `hock` + side | `hock_RL` / `hock_RR` |

- `front`/`hind` в имени уточняет переднюю/заднюю конечность;
- неизвестное имя → `None`.

### 5.10.2 Агрегация

`canonical_keypoints`:

- считает canonical для каждой точки;
- группирует по canonical;
- для дублей (Left/Right shoulder, Left/Right flank, Left/Right hip)
  усредняет `x/y` по видимым (`visibility >= 0.5`);
- если видимых нет — canonical отсутствует.

### 5.10.3 Интеграция

- `_kp_lookup` → `canonical_keypoints(...)`; `received_names` можно
  оставить исходными для диагностики, но эвристики читают canonical.
- `_get_stable_center` → преобразовать ORM-точки в dict и использовать
  тот же helper.
- `_behavior_features` → уже использует `_kp_lookup`, поэтому получит
  canonical автоматически.

Тесты:

- Mendeley: `Snout/Neck/Left shoulder/Left flank/Left hip/Left hand/
  Left foot` → корректные canonical;
- Bama: `l_ear`, `l_shoulder`, `center`, `l_knee`, `l_foot`;
- AP-10K: `L_Shoulder`, `L_Elbow`, `L_Front_Paw`, `L_Hip`, `L_Knee`,
  `L_Back_Paw`;
- `kp_1` → `None`;
- синтетическая поза → `predict_behavior_from_keypoints` возвращает
  `stand`/`lie`, а не `no_visible_keypoints`.

Ограничение: для `kp_N` behavior не заработает, пока пользователь не
переименует точки в редакторе схемы. Это документируется в UI/логе.

## 5.11 `flip_idx`

**Файл:** `services/train_service.py:48` `_compute_flip_by_names`.

Расширить:

- сохранить текущие суффиксы `_FL/_FR/_RL/_RR/_L/_R`;
- добавить:
  - `Left ` / `Right ` (в любом месте имени, word boundary);
  - `l_` / `r_` prefix;
  - `L_` / `R_` prefix;
  - ` left` / ` right` suffix;
  - `Base left ear` → `Base right ear`;
  - `Left shoulder` → `Right shoulder`.

Реализация: нормализовать имя (lower, separators → space), найти
side-токен, заменить на противоположный, найти в `name → index`.
Если пара не найдена — identity.

Тесты: default 17, Mendeley 22, Bama 23/19, AP-10K 17.

Дополнительно: `services/export_service.py` для кастомных схем
использовать тот же helper при записи `flip_idx` (сейчас там
`range(n)`).

## 5.12 Экспорт: имена и skeleton

- YOLO `data.yaml`: `kpt_names`, `skeleton` (см. 5.6.4).
- COCO `categories[]`: добавить `skeleton` из `parent` (1-based),
  чтобы round-trip и сторонние consumer'ы видели связи.
  `services/export_service.py:500-510`.
- Не менять `_build_letterbox_meta` и 640-контракт.

## 5.13 UI: сброс кеша схемы после импорта

`js/main.js:4806`:

```js
await loadKeypointSchema(currentProjectId, true); await loadImages();
```

Одна строка, количество строк `main.js` не растёт (замена одной
строки). Если Phase 2 выносит поток в `js/features/import-dataset.js`,
этот вызов переезжает туда.

## 5.14 Ответ импорта и логи

Дополнить `_process_dataset_zip`:

```python
{
  "status": "ok",
  "format": "coco",
  "imported_images": ...,
  "matched_images": ...,
  "added_annotations": ...,
  "keypoints_imported": ...,
  "keypoints_skipped_schema": ...,
  "schema_created": bool,
  "schema_replaced": bool,
  "schema_points": int,
  "schema_backup": str | None,
  "coco_files_selected": [...],
  "coco_files_skipped": [...],
  "unnamed_keypoints": bool,
}
```

`log_status("success", "import", ...)` — добавить точки/схему/файлы.
Никаких `print`.

## 5.15 Batch/память

- Для Bama: ~11k аннотаций × 19 точек ≈ 209k `Keypoint`.
- Не держать всё в одной куче: при накоплении 500 аннотаций —
  `db.flush()` (не commit), затем продолжать.
- `_chunks()` в файле уже есть — использовать.
- Не делать commit на каждый чанк: частичный импорт хуже, чем один
  commit в конце; flush снижает memory pressure.

## 5.16 Тесты Phase 1

Новые файлы:

- `tests/test_import_coco_keypoints.py`
  - `test_parse_coco_reads_names_and_keypoints`
  - `test_parse_coco_skips_v0`
  - `test_parse_coco_removes_none_placeholders_and_remaps`
  - `test_parse_coco_merges_disjoint_splits`
  - `test_parse_coco_skips_old_and_filtered_variants`
  - `test_import_coco_remaps_1280x720_to_letterbox`
  - `test_import_coco_creates_custom_schema`
  - `test_import_coco_keeps_existing_schema`
  - `test_import_coco_without_keypoints_does_not_create_schema`
  - `test_import_coco_multi_category_uses_dominant`
- `tests/test_import_yolo_pose.py`
  - `test_yolo_pose_reads_kpt_names_and_skeleton`
  - `test_yolo_pose_generates_names_when_missing`
  - `test_yolo_pose_parses_5_plus_3n`
  - `test_yolo_pose_remaps_to_letterbox`
- `tests/test_keypoint_schema_service.py`
  - `test_skeleton_cycle_becomes_tree`
  - `test_skeleton_0_based_and_1_based`
  - `test_placeholder_indices_remapped`
  - `test_schema_diff_superset`
  - `test_schema_diff_orphans`
- `tests/test_behavior_aliases.py`
  - Mendeley/Bama/AP-10K names
  - aggregation Left/Right shoulder
  - `kp_1` unknown
  - behavior returns non-null on synthetic pose
- `tests/test_flip_by_names.py`
  - default 17, Mendeley, Bama, AP-10K

Регрессии (должны остаться зелёными):

- `tests/test_cvat_real.py` — CVAT round-trip;
- `tests/test_display_image.py` — `crop_box`;
- `tests/test_smart_import.py` — обычный zip;
- `tests/test_import_cancel*.py`;
- `tests/test_zip_bomb.py`;
- `tests/test_ui_rules.py`, `tests/test_design_tokens.py`,
  `tests/test_i18n_contract.py`.

## 5.17 Приёмка Phase 1

### Mendeley (основной)

1. Скачать `pig_pose_estimation.zip` (258 МБ).
2. Создать новый проект, `object_class = pig`, дефолтная схема.
3. Импортировать zip **без конвертера**.
4. Ожидаемо:
   - `format = coco`;
   - 194 изображения (или 193 при pHash-дубликате пересечения
     train/val — проверить `skipped_duplicates`);
   - ~1 737 аннотаций;
   - `schema_created = true`, 22 точки, `parent` из COCO skeleton;
   - `coco_files_selected` = train/val/test/cluster,
     `coco_files_skipped` = `_old`, `_occ-filtered`;
   - `keypoints_imported` ≈ 38k.
5. Открыть кадр 1280×720: рамки и скелет совпадают с исходником;
   контент занимает 640×360 в центре 640×640.
6. `GET /api/images/{id}/annotations` → по 22 keypoints на инстанс.
7. `GET /api/projects/{id}/keypoint_schema` → `source=custom`, 22 точки.
8. Подготовить обучение → `data.yaml`:
   `kpt_shape: [22, 3]`, `flip_idx` меняет Left/Right.
9. Behavior на синтетической/реальной позе возвращает поведение, не
   `no_visible_keypoints`.
10. Обучить 1–2 эпохи, проверить, что обучение стартует; авторазметка
    даёт 22 точки.

### Bama (после)

- 23 слота → 19 точек, `none` отсутствуют;
- 3 340 изображений (импорт частями или `MAX_IMPORT_MB=8192`);
- `kpt_shape: [19, 3]`;
- behavior-алиасы работают (`l_shoulder`, `center`, `l_hip`).

---

# PHASE 2 — UX конфликта схемы

## 6.1 Новые endpoints

**Новый файл:** `routers/imports.py` (не растить `app.py`).

Регистрация: одна строка `app.include_router(_imports_router.router)`
рядом с остальными (`app.py:909-965`).

Права в `services/route_permissions.py`:

```python
("POST", "/api/projects/{id}/import/inspect",        "annotation.write"),
("POST", "/api/projects/{id}/import/commit",         "annotation.write"),
("POST", "/api/projects/{id}/import/inspect/cancel", "annotation.write"),
```

### 6.1.1 `POST /api/projects/{project_id}/import/inspect`

Multipart `file`. Делает:

1. Сохраняет zip в `IMPORT_DIR/_inspect_<token>.zip` (не удаляет).
2. Читает **только** annotation-файлы из zip (JSON/YAML) с лимитом
   размера; изображения не распаковывает.
3. Определяет формат, схему датасета, counts.
4. Считает diff с текущей схемой проекта.
5. Кладёт `{token: {path, project_id, user_id, created_at}}` в
   in-memory store.
6. Возвращает:

```json
{
  "token": "uuid",
  "format": "coco",
  "files": {"selected": ["..."], "skipped": ["..."]},
  "images": 194,
  "annotations": 1737,
  "incoming_schema": {"source": "coco", "names": ["..."], "edges": [[0, 1]]},
  "current_schema": {"source": "custom|default", "names": ["..."]},
  "diff": {
    "names_equal": false,
    "order_changed": true,
    "incoming_superset": false,
    "added": ["..."],
    "removed": ["..."],
    "matching_names": 3,
    "edges_changed": true,
    "existing_keypoints": 0,
    "orphan_names": [],
    "orphan_keypoint_count": 0
  },
  "needs_confirmation": false,
  "recommended_policy": "auto",
  "unnamed_keypoints": false,
  "warnings": []
}
```

`needs_confirmation`:

- `false`, если нет входящей схемы (только рамки);
- `false`, если в проекте нет keypoints;
- `false`, если `incoming_superset` или `names_equal`;
- `true`, если есть существующие keypoints и есть `removed`
  (имена, которые исчезнут из схемы).

### 6.1.2 `POST /api/projects/{project_id}/import/commit`

JSON:

```json
{"token": "uuid", "schema_policy": "keep|replace|auto"}
```

- проверяет token: проект, пользователь, TTL;
- достаёт zip;
- вызывает `_process_dataset_zip` с `schema_policy`;
- удаляет temp zip и token;
- возвращает расширенный ответ Phase 1.

### 6.1.3 `POST /api/projects/{project_id}/import/inspect/cancel`

JSON `{"token": "..."}` → удаляет zip/token, ничего не импортирует.

### 6.1.4 Token store

- module-level `IMPORT_INSPECTIONS: dict[str, dict]`;
- TTL 1 час; при каждом inspect/commit — `_cleanup_inspections()`;
- при старте приложения — удалить `_inspect_*.zip` старше 24 часов;
- token — `uuid4().hex`; path строится сервером, не из запроса;
- при рестарте token теряется: UI показывает ошибку и просит повторить.

## 6.2 `schema_policy` в `_process_dataset_zip`

```python
def _process_dataset_zip(..., schema_policy: str = "auto") -> dict:
```

Перед вставкой keypoints:

```python
schema_state = ensure_project_schema(
    db, project_id, incoming_schema, policy=schema_policy
)
```

- `auto` — правила 5.7.3;
- `keep` — не менять; фильтр по текущей схеме;
- `replace` — заменить; backup; фильтр по новой схеме (все точки
  пройдут).

Старый прямой `POST /import` передаёт `auto`.

## 6.3 Старые точки при `replace`

Политика (D6):

1. **Не удалять** строки `Keypoint`.
2. **Не переименовывать**.
3. После смены схемы они не видны UI/training/export, потому что их
   имён нет в `get_keypoint_schema_for_project`.
4. Старую схему сохранить в backup-файл.
5. В ответе: `orphan_keypoints` — сколько строк осталось вне схемы.
6. В модалке: «Старые точки останутся в базе, но станут невидимыми.
   Их можно вернуть, восстановив схему из backup».

Почему не rename: `Left shoulder` + `Right shoulder` → `withers` —
many-to-one; `withers` уже может существовать; обратное преобразование
невозможно.

Почему не delete: необратимо; backup схемы не восстанавливает данные.

Опционально в Phase 3: явное действие «удалить keypoints, которых нет
в текущей схеме» с подтверждением.

## 6.4 UI

### 6.4.1 Примитив `showChoice`

`js/ui.js`:

```js
export function showChoice({ title, text, choices, danger })
// choices: [{ value, label, kind: "primary"|"ghost"|"danger" }]
// -> Promise<value|null>
```

- использует `#dialogModal`;
- в `index.html` добавить третью кнопку `#dialogExtra` рядом с
  `#dialogCancel`/`#dialogOk` (строки ~1267-1281);
- стили — существующие `.btn`, без inline style;
- focus trap/Escape — существующие `openModal`/`trapFocus`.

Альтернатива без нового примитива: два `showConfirm` (replace → confirm
danger → keep) — хуже UX, но меньше кода. Рекомендуется `showChoice`.

### 6.4.2 `js/features/import-dataset.js` (новый)

Экспорт:

```js
export async function runDatasetImport({ file, projectId, onProgress })
```

Поток:

1. `POST .../import/inspect` с файлом; прогресс загрузки.
2. Если `needs_confirmation === false` → `POST .../import/commit`
   с `schema_policy = recommended_policy`.
3. Если `true` → `showChoice`:
   - `keep` → commit `keep`;
   - `replace` → commit `replace`;
   - `null` → `POST .../inspect/cancel`.
4. Показать результат: images, annotations, keypoints, schema
   created/replaced, warnings.
5. Обновить `loadKeypointSchema(projectId, true)` и `loadImages()`.

Тексты модалки:

- заголовок: «Схема скелета отличается»;
- тело: текущая схема N точек / датасет M точек; совпало X; новых Y;
  старых без пары Z (K keypoints станут невидимыми);
- предупреждение: «Разметка на изображениях, которые есть в датасете,
  будет заменена импортом»;
- если пользователь выбирает `keep` и `matching_names == 0` —
  отдельное предупреждение: «Будет импортировано 0 точек скелета;
  только рамки»;
- кнопки: «Оставить текущую», «Заменить схемой датасета», «Отмена».

### 6.4.3 `js/main.js`

`handleImport` (строки 4713-4845) заменить на тонкую обёртку:

```js
import { runDatasetImport } from './features/import-dataset.js';
// ...
async function handleImport() {
  const input = document.getElementById('importInput');
  if (!input.files.length) return;
  const file = input.files[0];
  input.value = '';
  if (!currentProjectId) { setStatus(t('toast.pickProject')); return; }
  await runDatasetImport({ file, projectId: currentProjectId });
}
```

`main.js` уменьшается; новые фичи — в `js/features/`.

### 6.4.4 i18n

Добавить в `i18n.js` RU/EN:

```
import.schema.title
import.schema.body
import.schema.current
import.schema.incoming
import.schema.matching
import.schema.added
import.schema.removed
import.schema.orphans
import.schema.replaceWarning
import.schema.keep
import.schema.replace
import.schema.cancel
import.result.keypoints
import.result.schemaCreated
import.result.schemaReplaced
import.unnamedKeypoints
```

Без эмодзи; оба языка; `scripts/check_i18n.py` — 0.

## 6.5 Тесты Phase 2

Backend:

- `test_import_inspect_no_conflict_when_fresh`;
- `test_import_inspect_conflict_when_names_removed`;
- `test_import_commit_keep_skips_nonmatching`;
- `test_import_commit_replace_creates_orphans_and_backup`;
- `test_import_commit_token_ttl_and_project_scope`;
- `test_import_cancel_deletes_temp_zip`.

UI/ручное:

- модалка на 1280/1440/1920, light/dark, RU/EN;
- клавиатура: Tab/Shift+Tab, Enter, Escape;
- `prefers-reduced-motion`: без анимаций;
- после keep/replace схема в canvas обновляется без перезагрузки;
- отмена не меняет проект.

---

# PHASE 3 — необязательные улучшения

## 7.1 Точный циклический граф (`edges`)

Если нужно рисовать COCO-скелет 1:1:

- расширить `schema_json` до объекта:
  ```json
  {"schema_list": [...], "edges": [["a","b"], ...]}
  ```
  либо оставить list и добавить `edges` в каждый point (хуже).
- `get_keypoint_schema_for_project` должен принимать оба формата;
- `GET /api/keypoint_schema` отдаёт сохранённые `edges`, если есть,
  иначе строит из `parent`;
- `PUT` принимает `edges`; UI-редактор при сохранении не должен их
  терять (merge по имени);
- `schemas_backup.KeypointSchemaEntry` обновить, иначе backup срежет
  `edges`;
- тест round-trip: import → save → backup → restore.
- Training/export/behavior не меняются.

## 7.2 Per-point `canonical`

Если эвристики имён недостаточно:

```json
{"name": "p1", "label_ru": "...", "label_en": "...", "parent": "p0",
 "canonical": "nose"}
```

- `keypoint_aliases.canonical_keypoints` сначала читает `canonical`,
  потом matcher;
- PUT/backup должны сохранять поле (merge);
- UI-редактор можно не менять, поле задаётся импортом/API.

## 7.3 Выбор COCO-файлов

В Phase 2 `inspect` уже возвращает список selected/skipped. Добавить в
модалку чекбоксы для ручного выбора; commit принимает `coco_files`.
Это надёжнее эвристики для нестандартных архивов.

## 7.4 Очистка orphan-keypoints

Отдельное действие в настройках проекта:

- «Удалить keypoints, которых нет в текущей схеме»;
- показать count, подтверждение danger;
- SQL по `Keypoint.name NOT IN schema_names` + project scope;
- не автоматически.

## 7.5 История схем

Хранить предыдущие схемы (файлы или таблица) и дать «восстановить
схему». Пока достаточно backup-файла.

## 7.6 YOLO name mapping UI

Для `kp_1..kp_N` — таблица «точка → каноническое имя» в настройках,
чтобы behavior заработал без переименования всех точек вручную.

---

# 8. Маппинги датасетов

## 8.1 Mendeley (22 точки)

COCO names:
`Snout, Neck, Base left ear, Base right ear, Tip left ear, Tip right ear,
Left shoulder, Right shoulder, Left elbow, Right elbow, Left hand,
Right hand, Left flank, Right flank, Left hip, Right hip, Left knee,
Right knee, Left foot, Right foot, Base tail, Tip tail`.

Alias → canonical:

| COCO | canonical |
|---|---|
| Snout | nose |
| Neck | neck |
| Base left/right ear | ear_L / ear_R |
| Tip left/right ear | ear_L / ear_R (дубль; агрегация) |
| Left/Right shoulder | withers (среднее) |
| Left/Right elbow | knee_FL / knee_FR |
| Left/Right hand | hoof_FL / hoof_FR |
| Left/Right flank | mid_spine (среднее) |
| Left/Right hip | hip (среднее) |
| Left/Right knee | hock_RL / hock_RR |
| Left/Right foot | hoof_RL / hoof_RR |
| Base tail | tail_base |
| Tip tail | tail_base (дубль; агрегация) |

`head_top` отсутствует; behavior использует `neck` как fallback
(`head_ref_y`). Для pose-обучения это не проблема: 22 точки схемы.

## 8.2 BamaPig2D (23 слота → 19)

- `none` × 4 → выкинуть, индексы пересчитать.
- Aliases:
  - `nose` → nose;
  - `l_ear/r_ear` → ear_L/ear_R;
  - `center` → mid_spine;
  - `l_shoulder/r_shoulder` → withers;
  - `l_hip/r_hip` → hip;
  - `tail` → tail_base;
  - `l_elbow/r_elbow` → knee_FL/knee_FR;
  - `l_paw/r_paw` → hoof_FL/hoof_FR;
  - `l_knee/r_knee` → hock_RL/hock_RR;
  - `l_foot/r_foot` → hoof_RL/hoof_RR.
- Схема: 19 точек; `parent` из skeleton.

## 8.3 AP-10K (17)

- `Nose` → nose;
- `Neck` → neck;
- `Root of Tail` → tail_base;
- `L_Shoulder/R_Shoulder` → withers;
- `L_Elbow/R_Elbow` → knee_FL/knee_FR;
- `L_Front_Paw/R_Front_Paw` → hoof_FL/hoof_FR;
- `L_Hip/R_Hip` → hock_RL/hock_RR (для копытных AP-10K hip = stifle);
- `L_Knee/R_Knee` → hock_RL/hock_RR (ankle/hock; дубль canonical);
- `L_Back_Paw/R_Back_Paw` → hoof_RL/hoof_RR;
- `L_Eye/R_Eye/L_Ear/R_Ear` → ear_L/ear_R (глаза → None).

## 8.4 YOLO

- `kpt_names`/`keypoint_schema.json` → имена/рёбра;
- иначе `kp_N` + warning;
- aliases работают только для осмысленных имён.

## 8.5 Собственный экспорт

- YOLO: `kpt_names`, `skeleton`;
- COCO: `categories[].keypoints` уже есть, добавить `skeleton`.

---

# 9. Краевые случаи и инварианты

1. **Неквадратный кадр** — обязательный пересчёт; иначе рамки/точки
   уезжают.
2. **Собственный экспорт 640×640** — `_src_* = 640`, пересчёт no-op
   (нельзя использовать `original_*` для CVAT/COCO, иначе двойной
   пересчёт).
3. **COCO `v=0`** — не писать точку; `train_service` заполнит `v=0`.
4. **`none`-плейсхолдеры** — выкинуть и пересчитать индексы и skeleton.
5. **Дубликаты имён** — суффикс `_2`, `_3`; длина массива сохраняется.
6. **Имя > 32 символов** — обрезать с суффиксом, сохранить уникальность
   (`Keypoint.name` — `String(32)`).
7. **`UniqueConstraint(annotation_id, name)`** — `seen` на аннотацию.
8. **Несколько JSON** — сплиты мержить, варианты одной разметки
   выбирать; иначе дубли/потеря.
9. **pHash-дедуп** — порог 6; видео-кадры могут выкидываться; в ответе
   `skipped_duplicates`.
10. **Bama 8 ГБ** — не проходит zip-лимит; импорт частями или
    `MAX_IMPORT_MB=8192`; 10 ГБ распаковки — близко.
11. **Старые keypoints** — не удалять/не переименовывать; orphan +
    backup схемы.
12. **Схема проекта** — не перезаписывать при наличии keypoints без
    подтверждения.
13. **Ultralytics `kpt_shape`** — 22/19 точек пересоберут pose-head;
    предобученная 17-точечная голова не переносится 1:1. Для 194
    кадров качество будет скромным; для Bama — лучше.
14. **Behavior для `kp_N`** — не работает; предупредить, дать
    переименовать.
15. **CVAT с чужими именами** — автосхема не создаётся (Phase 1);
    точки импортируются только при совпадении имён; рамки
    пересчитываются.
16. **Multi-category COCO** — одна схема (доминирующая); остальные
    категории — рамки без точек.
17. **EXIF/ориентация** — существующее поведение; не менять в этой
    задаче.
18. **Одинаковые stem в разных папках** — pHash/rename; редкий край;
    логировать.

---

# 10. Безопасность и производительность

- Новые роуты — `check_project_access` + `route_permissions` +
  CSRF middleware (все POST).
- Token: uuid, серверный path, проверка project/user, TTL.
- Temp zip: удаление при commit/cancel/TTL; cleanup при старте.
- Inspect читает annotation-файлы с лимитом (не распаковывает все
  изображения); commit использует `_safe_extract_zip`.
- Batch: flush каждые 500 аннотаций; не commit на чанк.
- Никаких `print`; `log`/`log_status`.
- Не ослаблять CSP/CSRF/RBAC.

---

# 11. Проверка

## 11.1 Команды

```powershell
pytest -q -m "not slow and not ml"
pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py `
          tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py `
          tests/test_flip_by_names.py
ruff check .
mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
python scripts/check_ui_rules.py
python scripts/check_i18n.py
python scripts/check_agent_roster.py
npm run typecheck:features
```

## 11.2 Браузер

- Mendeley: импорт, 194/193 изображения, 22 точки, скелет на свинье.
- Light/dark, 1280/1440/1920.
- RU/EN: модалка и результат.
- Keyboard-only: модалка, кнопки, focus ring.
- `prefers-reduced-motion`: статичное состояние.
- Train 1–2 эпохи; авторазметка.
- CVAT/COCO/YOLO round-trip: координаты не изменились.

## 11.3 DoD (по AGENTS.md §7)

- [ ] Поведение проверено в реальном браузере.
- [ ] Light/dark.
- [ ] Keyboard + screen-reader names.
- [ ] RU/EN без обрезки на 1280.
- [ ] `prefers-reduced-motion`.
- [ ] Нет новых emoji/inline style/`!important`/raw hex/`window.*`.
- [ ] `js/main.js` не вырос (Phase 2 — уменьшился).
- [ ] Регрессионные тесты.
- [ ] `check_agent_roster.py` зелёный (если новые агенты — нет).
- [ ] Golden contracts §2 не нарушены; ADR при необходимости.
- [ ] `check_i18n.py` = 0; `check_ui_rules.py` без регрессий.

---

# 12. Файлы: что менять

## Phase 1

| Файл | Изменение |
|---|---|
| `services/file_service.py` | `letterbox_content_rect`, `original_norm_to_letterbox` |
| `services/display_image_service.py` | `crop_box` → общий helper |
| `services/zip_import_service.py` | `parse_coco_detailed`, `parse_coco` wrapper, multi-JSON, `parse_yolo` pose, `_remap_box_to_letterbox`, schema-aware keypoints, response/log |
| `services/cvat_service.py` | `_src_w/_src_h` в `parse_cvat_xml` |
| `services/keypoint_schema_service.py` | новый: схема, tree, diff, ensure, backup |
| `services/keypoint_aliases.py` | новый: canonical matcher + aggregation |
| `services/behavior_service.py` | использовать canonical lookup в `_kp_lookup`, `_get_stable_center`, `_behavior_features` |
| `services/train_service.py` | `_compute_flip_by_names` prefix/word matching |
| `services/export_service.py` | `kpt_names`/`skeleton` в YOLO `data.yaml`; `skeleton` в COCO; flip helper |
| `app.py` | legacy YOLO `data.yaml` writer: `kpt_names`/`skeleton` |
| `js/main.js` | одна строка сброса кеша схемы после импорта |
| `i18n.js` | только если Phase 1 добавляет UI-строки (лучше без) |
| `tests/...` | новые + регрессии |

## Phase 2

| Файл | Изменение |
|---|---|
| `routers/imports.py` | новый: inspect/commit/cancel, token store |
| `app.py` | одна строка `include_router` |
| `services/route_permissions.py` | права на новые роуты |
| `services/zip_import_service.py` | `schema_policy` parameter |
| `services/keypoint_schema_service.py` | `schema_diff`, `ensure(policy)` |
| `js/ui.js` | `showChoice` |
| `js/features/import-dataset.js` | новый поток импорта |
| `js/main.js` | тонкая обёртка `handleImport` |
| `index.html` | третья кнопка `#dialogExtra` |
| `i18n.js` | ключи модалки/результата |
| `tests/...` | inspect/commit/conflict/token |

## Phase 3

| Файл | Изменение |
|---|---|
| `models.py`/`schemas_backup.py` | формат `edges`/`canonical` (если решим) |
| `config.py`/`routers/ml.py`/`routers/projects.py` | чтение/сохранение edges |
| `js/ui.js`/`index.html`/`style.css` | редактор/визуализация edges |
| `routers/imports.py` | выбор COCO-файлов |
| настройки проекта | очистка orphan |

---

# 13. Риски и компромиссы

| Риск | Митигация |
|---|---|
| Ultralytics пересобирает pose-head под 22/19 точек | Для демо ок; для качества — Bama или маппинг на 17 |
| Behavior-алиасы не покрывают экзотические имена | Переименование в редакторе; Phase 3 `canonical` |
| Эвристика выбора COCO-вариантов ошибается | Phase 2 — список файлов/чекбоксы |
| Замена схемы делает старые точки невидимыми | Backup схемы, orphan-политика, модалка |
| 8 ГБ Bama не проходит лимит | Импорт частями / env |
| pHash выкидывает похожие кадры | `skipped_duplicates` в ответе; порог в конфиге |
| Tree вместо графа | Визуально; Phase 3 `edges` |
| UI-модалка ломает main.js ratchet | Вынести поток в `js/features/`, main.js уменьшается |
| Двойной пересчёт координат | `_src_*` из парсера, не `original_*` для COCO/CVAT |
| Дубли `annotation_id,name` | `seen` + нормализация имён |

---

# 14. Rollout, документация, версия

- Phase 1 обратно совместим: импорты без keypoints работают как
  раньше; старый `POST /import` — политика `auto`.
- Phase 2 добавляет новые роуты; старый остаётся.
- Changelog (`js/changelog.js`):
  - RU: «Импорт COCO/YOLO-pose: рамки и keypoints пересчитываются в
    640-пространство, кастомный скелет создаётся из датасета,
    поведение работает с именами точек из датасета».
  - EN: аналогично.
  - `current: true`, предыдущую убрать.
- `version.py` → `APP_VERSION = "V16.1.0"`, `package.json` → `16.1.0`
  (если владелец согласен).
- `README.md`: обновить строку про импорт (COCO/YOLO keypoints).
- `docs/IMAGE-PIPELINE.md`: добавить раздел «Import coordinate remap»
  (src → 640 letterbox) и инвариант.
- `docs/i18n-contract.md`: не меняется.
- ADR: рекомендуется `docs/adr/00XX-dataset-import-keypoints.md` —
  политика схемы, orphan, keep/replace, backup. Добавить строку в
  `docs/adr/README.md`.
- `docs/design/DESIGN.md`: не меняется (новых поверхностей нет, кроме
  третьей кнопки диалога; она использует существующие `.btn`).

---

# 15. Открытые вопросы

1. Версия: V16.1.0 или без bump до отдельного релиза?
2. Phase 2 в том же релизе или отдельным?
3. COCO-файлы: эвристика (Phase 1) или сразу чекбоксы в модалке?
4. `edges` (точный граф) — Phase 3 или никогда?
5. Backup схемы: файл в `backups/` или запись в settings?
6. Orphan-точки: оставлять (рекомендуется) или дать кнопку очистки
   сразу?

---

# 16. Приложение: примеры форматов

## 16.1 COCO (фрагмент Mendeley)

```json
{
  "images": [{"id": 8, "file_name": "easy_cluster_keyframes_merged_100.png",
              "width": 1280, "height": 720}],
  "annotations": [{
    "id": 1, "image_id": 8, "category_id": 5,
    "bbox": [363, 399, 71, 88],
    "keypoints": [427, 456, 2, 403, 438, 2, 412, 436, 2, "..."],
    "num_keypoints": 22
  }],
  "categories": [{
    "id": 5, "name": "pig",
    "keypoints": ["Snout", "Neck", "Base left ear", "..."],
    "skeleton": [[1, 2], [2, 3], [2, 4], [2, 7], "..."]
  }]
}
```

## 16.2 YOLO-pose label

```
0 0.5123 0.6100 0.1200 0.1800 0.5000 0.5500 2 0.5200 0.5600 2 ...
```

`data.yaml`:

```yaml
nc: 1
names: ['pig']
kpt_shape: [22, 3]
kpt_names: ['Snout', 'Neck', 'Base left ear', '...']
skeleton: [[1, 2], [2, 3], [2, 4]]
flip_idx: [0, 1, 4, 3, 2, ...]
```

## 16.3 Схема проекта

```json
[
  {"name": "Snout", "label_ru": "Snout", "label_en": "Snout", "parent": null},
  {"name": "Neck",  "label_ru": "Neck",  "label_en": "Neck",  "parent": "Snout"}
]
```

## 16.4 Inspect response

См. 6.1.1.

---

**Итог:** Phase 1 делает импорт COCO/YOLO-pose функциональным и
пригодным для демо на Mendeley; Phase 2 закрывает UX конфликта схемы
для проектов с уже существующей разметкой; Phase 3 — точность 1:1 и
ручное управление. Формат схемы и golden contracts не меняются.
