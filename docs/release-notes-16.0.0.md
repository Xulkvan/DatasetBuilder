# DatasetBuilder 16.0.0 — заметки к выпуску

**Дата:** 2026-11-23 · **Ветка:** `V16-Beta` · **Версия:** `V16.0.0`

**Статус:** релизная механика выполнена (версия, changelog, README, заметки),
но глобальный DoD `docs/16.0.0-plan.md` §0 **не закрыт**: остаётся W4 batch 2
(легаси-строки i18n — 309 в `js/main.js`, 162 в `index.html`). Тег `V16.0.0`
поэтому не создан.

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
  форматирования (`Intl`), английский для переведённых экранов, `data-i18n*`
  на HTML-атрибутах.
- **Доступность и производительность.** Focus-ring не удаляется, у
  иконочных кнопок есть имена; Lighthouse a11y 100 на основных поверхностях;
  500-строчный скролл и drag укладываются в бюджет кадра (см. §5).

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
3. **Старые записи без `original_width/height`** показываются полным кадром.
   Для исходных пропорций прогоните на копии данных
   `python scripts/backfill_original_dims.py` и проверьте долю неоднозначных
   кадров перед применением на рабочей базе.
4. **Шрифт.** Inter Variable поставляется из `fonts/`; CDN не используется.
   Сборка без `fonts/` откатится на системный стек.
5. **Откат.** `UI_DISPLAY_CROP=0` — для показа фото; удаление импорта
   `js/features/drag-trash.js` — для перетаскивания; старые имена токенов
   оставлены алиасами, поэтому прежний CSS продолжает работать.

## 3. Проверено в этой сессии

| Гейт | Команда | Результат |
|---|---|---|
| Быстрый набор тестов | `py -3.13 -m pytest -q -m "not slow and not ml"` | 484 passed, 3 skipped |
| JS-контракты | `npm run test:js` | 52 pass, 0 fail |
| Строгие типы новых модулей | `npm run typecheck:features` | чисто |
| Линт | `py -3.13 -m ruff check .` | All checks passed |
| Типы, легаси-база | `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | 116 ошибок, без изменений |
| Долговой ratchet | `python scripts/check_ui_rules.py` | все дельты 0 |
| i18n-легаси | `python scripts/check_i18n.py` | 309 (без прироста) |
| Drag/trash e2e | `node tests/e2e/drag-trash.mjs` на `127.0.0.1:8010` | 9/9 сценариев |
| Версия в рантайме | `curl http://127.0.0.1:8010/api/version` | `{"version":"V16.0.0"}` |
| Браузер | Chrome, демо-инстанс 501 изображение | 0 ошибок консоли, 112 запросов, все 200 |

## 4. Что осознанно не вошло

- **W4 batch 2 (i18n):** 309 строк `js/main.js` и 162 строки `index.html` без
  `data-i18n*`; исторические записи changelog только на русском. Это блокер
  §0, а не дефект 16.0-интерфейса.
- **28 легаси-модальных окон** и длинный хвост уникальных inline-`<svg>` —
  план прямо ограничивает миграцию топ-10 экранами.
- **32px строки:** заморожены на 36px, потому что `ROW_H` в `js/main.js`
  управляет виртуальным скроллом; переезд — отдельный PR с трейсом.
- **mypy-база 116 ошибок** и `meta-description` — вне 16.0 по плану.
- **Физическое touch-устройство** — протокольный `Input.dispatchTouchEvent`
  проходит, проверка ладонью остаётся ручной.

---

# DatasetBuilder 16.0.0 — release notes (EN)

**Status:** release mechanics are complete (version, changelog, README,
release notes), but the global definition of done in
`docs/16.0.0-plan.md` §0 is **not** met: W4 batch 2 (309 legacy i18n lines in
`js/main.js`, 162 in `index.html`) is still open, so the `V16.0.0` tag was
not created.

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
  formatting layer, English for migrated screens, `data-i18n*` on HTML
  attributes.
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
3. **Rows without `original_width/height`** render the full frame. Run
   `python scripts/backfill_original_dims.py` on a copy, review the ambiguous
   share, then apply to production.
4. **Font:** Inter Variable ships from `fonts/`, never a CDN; a build without
   `fonts/` falls back to the system stack.
5. **Rollback:** `UI_DISPLAY_CROP=0` for photo display, removing the
   `js/features/drag-trash.js` import for dragging; legacy token names remain
   as aliases, so old CSS keeps working.

## Verification (this session)

484 backend tests passed (3 environment skips), 52 JS contracts, 9/9 drag/trash
e2e scenarios, strict typecheck clean, `ruff` clean, mypy unchanged at 116
legacy errors, every ratchet counter delta 0, `check_i18n.py` unchanged at 309,
the running app reports `V16.0.0`, and the browser run produced no console
errors and 112 successful requests.

## Deliberately out of scope

W4 batch 2 i18n, the 28 legacy modals and the inline-SVG long tail, the 32px
row freeze (tied to `ROW_H`), the mypy baseline, `meta-description`, and a
physical touch-device check.
