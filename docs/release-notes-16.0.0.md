# DatasetBuilder 16.0.0 — заметки к выпуску

**Дата:** 2026-11-30 · **Ветка:** `V16-Beta` · **HEAD:** `17878d82ebef` · **Версия:** `V16.0.0`

**Статус:** релизный аудит 2026-11-30 закрыл девять блокеров — доступ к
авторазметке, координаты ручного размытия, диагностический backfill, 422 для
неподдерживаемого класса, RBAC новых маршрутов, fail-closed приватность,
правый клик по скелету, `original_*` во всех путях загрузки и гигиену.
Тег `V16.0.0` не создан, PR не открывался, `main` не изменялся. Полная
санитизированная сводка проверок — `docs/verification-16.0.0.md`.

---

## 1. Главное

- **Интерфейс Apple Pro App.** Токены цвета, типографики, отступов, радиусов и
  теней; базовый кегль панелей 13px, Inter Variable поставляется локально;
  глобальный «прыгающий» hover удалён, состояния кнопок разведены по уровням.
- **Единый язык движения.** `js/motion.js` — единственное место, где живут
  длительности и кривые; `prefers-reduced-motion` доведён до полного режима.
- **Фотографии в исходных пропорциях.** Холст, список и просмотр показывают
  видимый прямоугольник модели без серых полей; разметка остаётся в
  пространстве 640×640, ML-конвейер не изменён.
- **Перетаскивание в корзину.** Указатель с порогом 6px, крышка корзины,
  отмена в уведомлении, `Delete` / `Shift+Delete` / `Ctrl+Z`, удержание 220ms
  на touch.
- **Иконки и i18n.** Эмодзи в UI — 0, набор иконок из спрайта; слой
  форматирования (`Intl`), английский для всех экранов и истории версий,
  `data-i18n*` на HTML-атрибутах.
- **Доступность и производительность.** Focus-ring не удаляется, у
  иконочных кнопок есть имена; Lighthouse a11y 100 на основных поверхностях;
  500-строчный скролл и drag укладываются в бюджет кадра.

## 2. Миграция с 15.8.0

Изменений схемы БД, ломающих совместимость, нет: миграции только добавляют
nullable-колонки и таблицы, разметка и файлы не переписываются. Перед
обновлением сделайте бэкап: скопируйте `DATA_ROOT` целиком или снимите
«Полный бэкап проекта».

1. **Производные миниатюры.** Список и просмотр читают
   `thumbs/<id>_v2*.jpg`; файлы создаются лениво при первом запросе. Старые
   `<id>.jpg` остаются на диске для обратной совместимости — не удаляйте их.
   Имена версионированы, чистить браузерный кэш не нужно. `/thumb?v=2` и
   `/display` отдают `no-cache` + `ETag`: после добавления зоны размытия
   браузер не покажет старый кадр.
2. **Флаг `UI_DISPLAY_CROP`.** По умолчанию включён. `UI_DISPLAY_CROP=0` в
   `.env` плюс перезапуск возвращает прежнее поведение (полный кадр с серыми
   полями); координаты разметки при этом не меняются. Флаг планируется убрать
   в 16.1.
3. **Старые записи без `original_width/height`** показываются полным кадром —
   это безопасное поведение. `scripts/backfill_original_dims.py` теперь
   только диагностика: он показывает, сколько строк измеримо, и **не** пишет
   `original_*`; `--apply` отклоняется с кодом 2. Причина: в сохранённом
   файле 640×640 виден только размер контента, а `original_*` обязан описывать
   исходный кадр до letterbox. Настоящее заполнение требует исходных файлов
   или манифеста загрузки.
4. **Шрифт.** Inter Variable поставляется из `fonts/`; CDN не используется.
   Сборка без `fonts/` откатится на системный стек.
5. **Откат.** `UI_DISPLAY_CROP=0` — для показа фото; удаление импорта
   `js/features/drag-trash.js` — для перетаскивания; старые имена токенов
   оставлены алиасами, поэтому прежний CSS продолжает работать.

## 3. Проверено в этой сессии

Все команды выполнены 2026-11-30 на HEAD `17878d82ebef`, Python 3.13.

| Гейт | Команда | Результат |
|---|---|---|
| Быстрый набор тестов | `py -3.13 -m pytest -q -m "not slow and not ml"` | 741 passed, 3 skipped |
| Целевые релизные тесты | `pytest -q tests/test_autolabel_access.py tests/test_autolabel_debug_unsupported_class.py tests/test_backfill_original_dims.py tests/test_display_privacy_failclosed.py tests/test_route_permissions_16.py tests/test_api_v2_upload_original_dims.py tests/test_sam_cancel.py tests/test_display_image.py` | 69 passed |
| JS-контракты | `npm run test:js` | 150 pass, 0 fail |
| Строгие типы новых модулей | `npm run typecheck:features` | чисто |
| Линт | `py -3.13 -m ruff check .` | All checks passed |
| Типы, легаси-база | `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | 94 ошибки в 14 файлах — ровно baseline `mypy-baseline.txt` |
| Долговой ratchet | `python scripts/check_ui_rules.py` | дельты 0 или ниже: `main_js_lines` 11939/12306, `inline_css` 286/300, `raw_hex_css` 48/79 |
| i18n-легаси | `python scripts/check_i18n.py` | 0 (проверка блокирующая) |
| Shell e2e | `npm run test:e2e:shell` (изолированный инстанс :8010) | 9/9; первый прогон дал 8/9 из-за тайминга удаления ghost после Escape, повтор — 9/9 |
| Браузерная матрица | Chrome 158, CDP, :8010 | 1280/1440/1920 × светлая/тёмная, RU: 0 ошибок консоли, 0 горизонтального переполнения; RU/EN на 1280 |
| Reduced motion | CDP `prefers-reduced-motion: reduce` | `matchMedia` = true, `transition-duration` кнопки 0s, вёрстка целая |

## 4. Что исправлено в этой сессии

1. **IDOR в авторазметке.** `autolabel_debug` проверяет доступ к изображению;
   пакетный запуск проверяет проект и каждый `image_id` до старта worker'а,
   смешанные проекты и чужие ID отклоняются. Local mode работает как раньше.
2. **Координаты ручного размытия.** Драг переводится в пространство 640×640
   через `normalizedRectFromPoints` с учётом crop, zoom и pan и обрезается по
   видимой фотографии; проводка вынесена в `js/features/blur-draw.js`.
3. **Backfill `original_*`.** Скрипт больше не пишет размер контента в
   `original_width/height`; `--apply` возвращает код 2.
4. **Debug replace.** Пустой `target_ids` даёт 422 до чтения и удаления
   аннотаций — как в обычной авторазметке.
5. **RBAC.** `GET /api/images/{id}/display` (`annotation.write`) и
   `POST /api/images/{id}/sam_cancel` (`model.inference`) зарегистрированы в
   таблице маршрутов.
6. **Приватность fail-closed.** Ошибка чтения blur-регионов и сбой генерации
   дают 503 вместо чистого исходника; сырой ассет отдаётся только когда
   успешный запрос подтвердил отсутствие регионов.
7. **Правый клик по скелету.** Точка ищется в нормализованном пространстве
   через `getRel`; на неквадратном фото удаляется точка под курсором.
8. **`original_*` при загрузке.** API v2, CLI и RTSP сохраняют размер кадра до
   letterbox; `width/height` остаются 640.
9. **Гигиена.** `git diff --check` чист, убраны хвостовой пробел в `style.css`
   и пустая строка в `tests/test_reduced_motion.py`.

## 5. Известный принятый долг

- **28 легаси-модальных окон** и длинный хвост inline-`<svg>` — план ограничивает
  миграцию топ-10 экранами (ADR-0020).
- **32px строки** заморожены на 36px: `ROW_H` управляет виртуальным скроллом,
  переезд — отдельный PR с трейсом.
- **mypy — 94 ошибки**, это принятая база, а не регрессия.
- **Физический touch** остаётся ручным чек-листом.

## 6. Не проверено

- **PyInstaller-сборка и smoke test** — не выполнялись в этой сессии.
- **Реальная YOLO-инференция** — тесты используют стабы модели; веса не
  запускались.
- **Ручное размытие и правый клик в браузере** — геометрия покрыта unit-тестами
  (`tests/js/display-crop.test.mjs`, `tests/js/keypoint-hit.test.mjs`), но
  браузерного сценария для них нет.
- **CLI и RTSP-пути `original_*`** — проверены чтением кода; тест есть только
  для API v2.
- **`npm run test:e2e:fixes`** — прогон прервался на сценарии 2
  (Shift+N/Ctrl+Z, вне этого релизного набора); результаты не заявляются.

---

# DatasetBuilder 16.0.0 — release notes (EN)

**Date:** 2026-11-30 · **Branch:** `V16-Beta` · **HEAD:** `17878d82ebef` · **Version:** `V16.0.0`

**Status:** the 2026-11-30 release audit closed nine blockers — autolabel
access, manual-blur coordinates, the diagnostic backfill, the 422 for an
unsupported class, RBAC for the new routes, fail-closed privacy, the skeleton
right-click, `original_*` in every ingestion path, and hygiene. The `V16.0.0`
tag was not created, no PR was opened and `main` was not changed. The full
sanitized verification summary is `docs/verification-16.0.0.md`.

## Highlights

- **Apple Pro App interface:** colour, type, spacing, radius and elevation
  tokens; 13px chrome type with a self-hosted Inter Variable; the global hover
  lift is gone and interaction states are tiered.
- **One motion language:** `js/motion.js` owns every duration and curve, and
  `prefers-reduced-motion` is a complete mode.
- **Photos in their original proportions:** canvas, list and preview show the
  visible crop with no letterbox bars; annotations stay in the 640×640 space
  and the ML pipeline is untouched.
- **Drag to trash:** 6px pointer threshold, opening lid, undo toast,
  `Delete` / `Shift+Delete` / `Ctrl+Z`, 220ms touch hold.
- **Icons and i18n:** no emoji in the UI, sprite-only icons, an `Intl`
  formatting layer, English for every screen and the version history,
  `data-i18n*` on HTML attributes.
- **Accessibility and performance:** focus rings kept, icon buttons named,
  Lighthouse accessibility 100 on the main surfaces, the 500-row scroll and
  drag inside the frame budget.

## Migration from 15.8.0

There is no breaking schema change: migrations only add nullable columns and
tables. Back up `DATA_ROOT` (or take a full project backup) before upgrading.

1. **Derived thumbnails:** the list and preview read `thumbs/<id>_v2*.jpg`,
   generated lazily on first request. Legacy `<id>.jpg` files stay on disk;
   do not delete them. Names are versioned, so no browser cache purge is
   needed. `/thumb?v=2` and `/display` send `no-cache` + `ETag`, so a stale
   frame cannot survive a new blur region.
2. **`UI_DISPLAY_CROP` flag:** on by default. `UI_DISPLAY_CROP=0` plus a
   restart restores the old full frame with grey bars; annotation coordinates
   do not change. The flag is planned for removal in 16.1.
3. **Rows without `original_width/height`** render the full frame, which is the
   safe behaviour. `scripts/backfill_original_dims.py` is now diagnostic only:
   it reports how many rows are measurable and never writes `original_*`;
   `--apply` exits 2. The stored 640×640 file only exposes the content size,
   while `original_*` must describe the pre-letterbox source. A real backfill
   needs the original files or an upload manifest.
4. **Font:** Inter Variable ships from `fonts/`, never a CDN; a build without
   `fonts/` falls back to the system stack.
5. **Rollback:** `UI_DISPLAY_CROP=0` for photo display, removing the
   `js/features/drag-trash.js` import for dragging; legacy token names remain
   as aliases, so old CSS keeps working.

## Verification (this session)

Every command ran on 2026-11-30 at HEAD `17878d82ebef` with Python 3.13.

| Gate | Result |
|---|---|
| Fast suite (`pytest -q -m "not slow and not ml"`) | 741 passed, 3 skipped |
| Targeted release tests (8 files) | 69 passed |
| JS contracts (`npm run test:js`) | 150 pass, 0 fail |
| Strict feature types | clean |
| `ruff check .` | All checks passed |
| mypy on `app.py services/ routers/` | 94 errors in 14 files — exactly `mypy-baseline.txt` |
| UI debt ratchet | every delta 0 or lower; `main_js_lines` 11939/12306 |
| i18n legacy scan | 0 (blocking) |
| Shell e2e on the isolated :8010 instance | 9/9; the first run gave 8/9 on a ghost-removal timing race, the rerun 9/9 |
| Browser matrix (Chrome 158, CDP) | 1280/1440/1920 × light/dark, RU: no console errors, no horizontal overflow; RU/EN at 1280 |
| Reduced motion | `matchMedia` true, button `transition-duration` 0s, layout intact |

## Fixed in this session

1. **Autolabel IDOR:** `autolabel_debug` checks image access; batch start
   checks the project and every `image_id` before the worker exists, rejecting
   foreign and mixed-project ids. Local mode is unchanged.
2. **Manual blur coordinates:** the drag is converted to the 640 space through
   `normalizedRectFromPoints` with crop, zoom and pan and clamped to the visible
   photo; the wiring moved to `js/features/blur-draw.js`.
3. **`original_*` backfill:** the script no longer writes the content size into
   `original_width/height`; `--apply` exits 2.
4. **Debug replace:** an empty `target_ids` returns 422 before annotations are
   read or deleted, matching the regular autolabel.
5. **RBAC:** `GET /api/images/{id}/display` (`annotation.write`) and
   `POST /api/images/{id}/sam_cancel` (`model.inference`) are registered.
6. **Fail-closed privacy:** a blur-region read error or a generation failure
   returns 503 instead of the clean source; the raw asset is served only after a
   successful query confirmed there are no regions.
7. **Skeleton right-click:** the point is found in normalized space through
   `getRel`, so a cropped photo deletes the point under the pointer.
8. **`original_*` on ingest:** API v2, the CLI and RTSP store the pre-letterbox
   frame size; `width/height` stay 640.
9. **Hygiene:** `git diff --check` is clean; the trailing space in `style.css`
   and the EOF blank line in `tests/test_reduced_motion.py` are gone.

## Known accepted debt

- The 28 legacy modals and the inline-SVG long tail (ADR-0020).
- 32px rows stay at 36px until a separate PR with a 500-row trace.
- mypy sits at 94 accepted baseline errors.
- A physical touch-device check remains a manual checklist item.

## Not verified

- **PyInstaller build and smoke test:** not run in this session.
- **Real YOLO inference:** tests use model stubs; no weights were executed.
- **Manual blur and right-click in a browser:** geometry is unit-tested
  (`tests/js/display-crop.test.mjs`, `tests/js/keypoint-hit.test.mjs`), but
  there is no browser scenario for them yet.
- **CLI and RTSP `original_*` paths:** reviewed in code; only the API v2 path
  has a test.
- **`npm run test:e2e:fixes`:** aborted at scenario 2 (Shift+N/Ctrl+Z, outside
  this release set); no results are claimed.
