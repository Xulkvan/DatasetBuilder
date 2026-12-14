# s1-inspector-train-project-focus

- **Id:** 2026-12-14-s1-inspector-train-project-focus
- **Date:** 2026-12-14
- **Source:** plan `docs/16.2.0-interaction-fixes-plan.md` §`S1`
- **Class:** planned
- **Split:** sequential (`ui` → `server`)
- **Audit plan:** code+visual
- **ADR:** not required (plan §S1), no backend change, version stays `V16.2.0`
- **Base commit:** `ed5b969`

## Goal

Four independent frontend defects of V16.2.0 are closed in one stage:

1. Inspector actions that the server performs for a whole frame stop asking for a selected box:
   they ask for an open image, or for a frame that has at least one box, and nothing else.
2. The size labels in the training dialog name the selected model family (`YOLOv8` / `YOLO11` /
   `YOLO26`) for all five sizes and in both locales.
3. Switching project closes the frame of the previous project — after saving unsaved edits first —
   so no foreign frame and no foreign boxes stay on screen.
4. Paging frames with the keyboard moves the list focus ring onto the frame that is now open.

After the stage: no inspector state message says "select a box first" for a frame-level action;
`parse.js`-free pure modules carry the family-label logic, the project-switch state cleanup and the
focus predicate; the guard policy is pinned by `tests/test_shell_contract.py` instead of a list of
handlers; three new JS unit tests cover the pure functions; the V16.2.0 changelog names the four
fixes in RU and EN.

## Non-goals

- No new buttons, sections, tokens, settings, endpoints, migrations, dependencies or version bump.
- No change to permissions, CSRF/CSP, upload, import, backup, export (security audit not needed).
- Do not auto-open the first frame of the new project; do not change ArrowUp/ArrowDown inside the
  list (focus moves without changing the frame — that stays).
- Do not reset filter, search, sort or the list scroll position on a project switch.
- Do not change `_performSave`, autosave or the save queue.
- Do not touch `js/features/w2a/list-keyboard.js` (frozen, baseline `3c76a31`) or any other module
  frozen by `tests/test_shell_contract.py`.
- No CSS change: the focus ring is fixed by moving focus, not by styling.
- No ML inference, training or model download anywhere in this run.

## Ownership

`ui` is `index.html`, `style.css`, `i18n.js`, `js/**`, `docs/design/**`; `server` is everything else.

- `ui` — `js/main.js` — guards per step 2, `_validateBehavior`, `_updateTrainSelects`, project
  click handler, `isDirty` getter in `_defs`, the new import lines.
- `ui` — `js/features/inspector-guards.js` — `hasBoxesOnImage`, `requireBoxesOnImage`.
- `ui` — `js/features/train-size-labels.js` — new pure module.
- `ui` — `js/features/project-switch.js` — new module.
- `ui` — `js/features/list-focus-follow.js` — new module.
- `ui` — `js/features/w2a.js` — install `installListFocusFollow()`.
- `ui` — `i18n.js` — the five keys of step 3 + `_updateTrainSelects()` in `setLang`.
- `ui` — `js/changelog.js` — four RU + four EN "Fixes" lines in the existing V16.2.0 entry.
- `server` — `tests/test_shell_contract.py` — guard policy table instead of the current handler
  list, plus the export check.
- `server` — `tests/js/train-size-labels.test.mjs` — new.
- `server` — `tests/js/project-switch.test.mjs` — new.
- `server` — `tests/js/list-focus-follow.test.mjs` — new.

Nothing else is in scope. An edit outside these paths is a finding.

## Cross-layer contract

The halves share no endpoint. They share exactly these names, and the `server` half tests them
after the `ui` half has written them:

- i18n keys (both locales): `inspector.noBoxes`, `train.size.smallFamily`,
  `train.size.mediumFamily`, `train.size.largeFamily`, `train.size.xlargeFamily`.
  Values are fixed in the stage section below and must not be re-worded.
- `js/features/inspector-guards.js` exports: `hasBoxesOnImage()`, `requireBoxesOnImage()`.
  Existing `hasImage`, `hasBox`, `requireImage`, `requireBox` keep their signatures.
- `js/features/train-size-labels.js` exports: `trainFamilyLabel(family)`,
  `trainSizeLabels(family, t)`; returns `{n,s,m,l,x}` strings.
- `js/features/project-switch.js` exports: `commitOpenImageForSwitch()`, `closeOpenImage()`;
  both take `window`/`document` as optional parameters with defaults, and the module has **no
  `import`** (the unit test loads the source through `data:text/javascript`).
- `js/features/list-focus-follow.js` exports: `shouldMoveFocus(focusedRow, activeRow)`,
  `installListFocusFollow()`; **no `import`** either.
- New read-only `window.isDirty` getter, declared in the `_defs` table of `main.js` (the
  `Object.defineProperty` loop), never as `window.isDirty =`.
- No request/response shape, no error code, no HTTP status changes.

## Repo facts the orchestrator verified before writing this brief

These come from the tree at `ed5b969`; they exist so neither half has to re-derive them, and they
do not widen scope.

- `window.AppState = State` and `window.State = State` are set at `js/main.js:863-864`, so
  `AppState.boxes` is readable from a module.
- `multiSelected` itself is **not** on `window`; `window.State.multiSelected` is the exposed
  handle (`js/main.js:864`, used this way at `js/main.js:7751`). `closeOpenImage()` must clear
  `window.State.multiSelected`, not `window.multiSelected`.
- `window.saveAnnotations` is published at `js/main.js:8960`; `saveAnnotations({ silent: true })`
  is the branch `selectImage` already uses (`js/main.js:4928`).
- The other entry points `closeOpenImage()` needs are all on `window`: `_clearDebugBoxes` (8591),
  `_refreshAttrBar` (8634), `markClean` (8752), `renderTagChips` (8790), `resetHistory` (8794),
  `scrollListToImage` (8803), `showCanvas` (8816), `updateDelBoxBtn` (8851), `renderBoxes` (8906).
- `isDirty` is `let isDirty = false` at `js/main.js:881`, in scope of the `_defs` table at
  `js/main.js:9081-9098`.
- `_validateBehavior` is `window._validateBehavior = async function () { … }`
  (`js/main.js:10922`), **not** a top-level `function` declaration. The rewritten contract test
  must locate its block by that header.
- `_defs` registers globals through `Object.defineProperty`, so adding `isDirty` there does not
  increment the `window_globals` counter.
- Every file under `js/features/**` is picked up automatically by `tsconfig.features.json`
  (`strict`, `checkJs`, `noImplicitAny`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
  The three new modules therefore need `// @ts-check` and complete JSDoc types or
  `npm run typecheck:features` fails.
- The guard-policy assertion "no `requireBox(` in an image-level handler" must not prefix-match
  `requireBoxesOnImage(`; match the call literal `requireBox()`.
- Current guard call sites in `js/main.js`: 3403, 3419, 3437 (`requireBox()`); 3448, 3473, 3494,
  3583, 3698, 4331, 8829 (`requireImage() || requireBox()`); 3628, 10196, 10233 (`requireImage()`);
  4132, 4583 (`requireBox()`); 10925 (`requireBox()` inside `_validateBehavior`); import at 53.
- `#imageListInner` exists (`index.html:537`), rows are `row.className = 'img-row …'`
  (`js/main.js:2735`) with `data-image-id`; `.active` is what `renderImageList` toggles.
- `js/keyboard.js:287-288` maps ArrowRight/ArrowDown → `window.navigateImage(1)` and
  ArrowLeft/ArrowUp → `window.navigateImage(-1)`.
- `setLang()` lives at `i18n.js:4544` and already calls `_refreshAttrBar` (4560) and
  `renderTagChips` (4557); `applyI18nToDOM()` runs before them and rewrites `data-i18n` text.
- `js/changelog.js:19` opens `{ version: 'V16.2.0', current: true, changes: [ … ] }` with an
  «Исправления» category (line 32) and a `Fixes` category (line 48).
- `npm run test:js` is `node --test "tests/js/*.test.mjs"`; `npm run typecheck:features` is
  `tsc --noEmit -p tsconfig.features.json`; ruff is available only as `python -m ruff`.

## Verified facts (external)

`none`. Nothing here depends on an external library, version, standard or CVE.

## Plan stage, cut verbatim (`docs/16.2.0-interaction-fixes-plan.md` §S1)

### S1 — Инспектор, подписи обучения, смена проекта, фокус списка

**Статус:** planned · **Split:** sequential (`ui` → `server`) · **Audit:** code + visual · **ADR:** не требуется

Один этап: все четыре правки фронтовые, независимые, без новых серверных
контрактов и без изменений бэкенда; один прогон дешевле двух.

#### Цель

Действия инспектора требуют только то, что им нужно (кадр или рамка); размеры
модели в окне обучения подписаны выбранным семейством на обоих языках; смена
проекта закрывает кадр прошлого проекта, сохранив несохранённые правки; при
листании кадров с клавиатуры фокус и его кольцо совпадают с открытым кадром.

#### Границы (non-goals)

- Никаких новых кнопок, секций, токенов и настроек.
- Не менять права, CSRF/CSP, загрузку/импорт/бэкап/экспорт (security-аудит не
  нужен).
- Не открывать автоматически первый кадр проекта; не менять поведение
  ArrowUp/ArrowDown внутри списка (перемещение фокуса без смены кадра — норма).
- Не сбрасывать при смене проекта фильтр, поиск, сортировку и прокрутку списка.
- Не менять `js/main.js::_performSave`, автосохранение и очередь сохранений.
- Не трогать `js/features/w2a/list-keyboard.js` (заморожен baseline `3c76a31`).
- Никаких изменений бэкенда; версия остаётся V16.2.0, ADR не пишется.

#### Файлы и ownership

`ui` (frontend-implementer):

- `js/main.js` — guard-ы по шагу 2, `_validateBehavior`, `_updateTrainSelects`,
  обработчик проекта, геттер `isDirty`, строки импортов.
- `js/features/inspector-guards.js` — `hasBoxesOnImage`, `requireBoxesOnImage`.
- `js/features/train-size-labels.js` — новый чистый модуль.
- `js/features/project-switch.js` — новый модуль.
- `js/features/list-focus-follow.js` — новый модуль.
- `js/features/w2a.js` — установка `installListFocusFollow()`.
- `i18n.js` — ключи по шагу 3 + вызов `_updateTrainSelects()` в `setLang`.
- `js/changelog.js` — строки «Исправлено» в V16.2.0 (RU + EN, без эмодзи).

`server` (backend-implementer, после `ui`):

- `tests/test_shell_contract.py` — таблица политики guard-ов вместо текущего
  списка (проверять и отсутствие запрещённого guard-а).
- `tests/js/train-size-labels.test.mjs` — новый (все семейства × 5 размеров,
  `__active__` без префикса).
- `tests/js/project-switch.test.mjs` — новый (фейковые `window`/`document`:
  пустой кадр, чистый кадр, грязный успешный, грязный с ошибкой; порядок
  очистки состояния).
- `tests/js/list-focus-follow.test.mjs` — новый (`shouldMoveFocus`: нет фокуса,
  фокус на чекбоксе, фокус на той же строке, фокус на другой строке).

Текст changelog для V16.2.0 (раздел «Исправления»/«Fixes»):

- «Исправлено: действия инспектора по кадру (поведение, скелет, аудит, вектор,
  связывание с предыдущим, копирование из похожего, валидация) больше не
  требуют выделенной рамки — достаточно открытого фото.»
- «Исправлено: в окне обучения размер модели подписывается выбранным семейством
  (YOLOv8 / YOLO11 / YOLO26), включая large и xlarge, и переводится вместе с
  интерфейсом.»
- «Исправлено: смена проекта закрывает открытый кадр прошлого проекта
  (несохранённые правки сохраняются заранее) и не оставляет его на экране.»
- «Исправлено: при листании кадров с клавиатуры фокус и его обводка переходят на
  открытый кадр, а не остаются на исходном.»
- EN-пары — те же четыре пункта.

#### Контракт между половинами

- Серверные ручки не меняются. Для справки (проверено): `link_from_prev` и
  `behavior_audit` работают по кадру, `validate_behavior` принимает
  `{image_id, true_behavior}`, `autolabel_pose` запускается по кадру.
- Новые i18n-ключи: `inspector.noBoxes`, `train.size.smallFamily`,
  `train.size.mediumFamily`, `train.size.largeFamily`,
  `train.size.xlargeFamily` (оба языка).
- Новые публичные функции модулей: `hasBoxesOnImage`, `requireBoxesOnImage`,
  `trainSizeLabels`, `commitOpenImageForSwitch`, `closeOpenImage`,
  `installListFocusFollow`, `shouldMoveFocus`.
- Новый read-only геттер `window.isDirty` (без `window.X =`, счётчик
  `window_globals` не растёт).

#### Шаги

**1. Инспектор — новый guard.** В `js/features/inspector-guards.js` добавить:

- `hasBoxesOnImage()` — `Boolean(AppState && Array.isArray(AppState.boxes) &&
  AppState.boxes.length > 0)`;
- `requireBoxesOnImage()` — без кадра отдаёт `inspector.selectImage`, кадр без
  рамок — `inspector.noBoxes`; оба через `report()` (статус + warning haptic).

Экспортировать обе функции, расширить typedef окна полем `AppState`. `hasBox()`
и `requireBox()` не менять.

**2. Инспектор — замена guard-ов в `js/main.js`.** Ровно по матрице:

- `requireBox()` остаётся: `_applyBehaviorToTargets`, `_applyAnimalIdToTargets`,
  `_assignNextAnimalId`, `_applyAllToPhoto`, `_deleteSkeleton`.
- `requireBoxesOnImage()` ставится вместо `requireImage() || requireBox()`:
  `_autoDetectBehavior`, `_autoSkeletonPose`.
- `requireImage()` без рамки: `_linkFromPrev`, `_handleSmartCopy`,
  `auditBehaviorCurrent`, `toggleMotionVector`, `_autoDetectBehaviorQuiet`.
  В `_validateBehavior` убрать `requireBox()`; проверку `window.currentImageId`
  заменить на `requireImage()`, проверку проекта оставить.
- Не менять: `_startTracking`, `toggleBlurMode`, `clearBlurRegions`,
  `createVersionSnapshot`, `openDatasetVersionsModal`, `_submitForReview`,
  `_approveImage`, `_rejectImage`, `toggleTagChip`, `openTagCreate`, диалог
  интерполяции (`js/features/interpolation.js`).

**3. Обучение.** Создать `js/features/train-size-labels.js`:

```js
trainFamilyLabel(family)   // v8→YOLOv8, v11→YOLO11, v26→YOLO26, иначе ''
trainSizeLabels(family, t) // {n,s,m,l,x} → строки из i18n
```

В `_updateTrainSelects` убрать `famName` и переписать **все пять** опций через
`trainSizeLabels`; `__active__` и неизвестное значение дают пустой префикс. В
`i18n.js` добавить ключи RU+EN:

| Ключ | RU | EN |
|---|---|---|
| `train.size.smallFamily` | `{family}s (small)` | `{family}s (small)` |
| `train.size.mediumFamily` | `{family}m (medium)` | `{family}m (medium)` |
| `train.size.largeFamily` | `{family}l (large)` | `{family}l (large)` |
| `train.size.xlargeFamily` | `{family}x (xlarge)` | `{family}x (xlarge)` |
| `inspector.noBoxes` | `На этом фото нет ни одной рамки` | `No boxes on this photo` |

`train.size.nanoFamily` уже существует; `train.size.nano` оставить (на него
ссылается `index.html`). В `setLang()` рядом с `_refreshAttrBar` добавить вызов
`_updateTrainSelects()`: `applyI18nToDOM()` иначе откатывает подпись `n`.

**4. Смена проекта.** Создать `js/features/project-switch.js` без импортов;
`window` и `document` — параметры с дефолтом, чтобы юнит-тест подставлял фейки.

- `commitOpenImageForSwitch()`: кадра нет → `true`; `isDirty === false` →
  `true`; иначе `await saveAnnotations({ silent: true })` → `true`, исключение →
  `false` (ошибку уже показал `_performSave`).
- `closeOpenImage()`: `State.currentImageId = null`, `State.boxes = []`,
  `State.selectedIndex = -1`, `multiSelected.clear()`, снять `src` у `#image`,
  удалить `.missing-image-placeholder`, `_clearDebugBoxes()`, `renderBoxes()`,
  `showCanvas(false)`, `resetHistory()`, `markClean()`, `updateDelBoxBtn()`,
  `_refreshAttrBar()`, `renderTagChips()`.
- В `main.js` добавить read-only геттер `['isDirty', () => isDirty, null]` в
  список `_defs` (`main.js:9081-9098`).
- Обработчик проекта (`main.js:1380-1403`) становится `async`; порядок ровно
  такой:

```js
if (currentProjectId === p.id) return;
if (!(await commitOpenImageForSwitch())) return;   // false — сохранение упало
++_selectToken;                                    // незавершённый selectImage не допишет рамки
allImages = []; imagesList = [];
currentProjectId = p.id;
_rememberProjectId(currentProjectId);
closeOpenImage();                                  // State + холст + история + теги
selectedForDelete.clear(); activeTagIds.clear(); sessionSeen = new Set();
```

Первый кадр нового проекта **не открывать** (решение владельца).

**5. Фокус списка.** Создать `js/features/list-focus-follow.js` без импортов:
`shouldMoveFocus(focusedRow, activeRow)` и `installListFocusFollow()`.

- Observer на `#imageListInner`: `{ subtree: true, childList: true,
  attributes: true, attributeFilter: ['class'] }` — `.active` меняют
  `renderImageList`/`syncVisibleRows`.
- Двигать фокус только если `document.activeElement` — **сама строка**
  (`classList.contains('img-row')`), а активная строка другая.
- Активной строке `tabindex="0"`, прежней `tabindex="-1"`,
  `activeRow.focus({ preventScroll: true })`.
- Вызвать установку из `js/features/w2a.js::boot()` после
  `installListKeyboard()`. `list-keyboard.js` не менять (заморожен baseline
  `3c76a31`).

**6. Changelog.** Четыре строки RU и четыре EN в текущую запись V16.2.0
(`js/changelog.js`, раздел «Исправления»/«Fixes», без эмодзи) — текст в блоке
«Текст changelog» выше в этом разделе. Версию не менять.

**7. Тесты (server-половина, после ui).**

- `tests/test_shell_contract.py`: заменить словарь `guarded` на политику
  «обработчик → обязательный guard» и отдельно утверждать, что у image-level
  обработчиков **нет** `requireBox(`; добавить `hasBoxesOnImage` и
  `requireBoxesOnImage` в проверку экспортов.
- `tests/js/train-size-labels.test.mjs` — новый: четыре семейства × пять
  размеров, `__active__`/неизвестное без префикса.
- `tests/js/project-switch.test.mjs` — новый: нет кадра, чистый кадр, грязный +
  успешное сохранение, грязный + исключение; проверить порядок вызовов и
  итоговое `State`.
- `tests/js/list-focus-follow.test.mjs` — новый: `shouldMoveFocus` для «нет
  фокуса», «фокус на чекбоксе», «та же строка», «другая строка».

Модули юнит-тестируются по образцу `tests/js/list-selection.test.mjs` (текст
модуля → `data:text/javascript`), поэтому у трёх новых модулей не должно быть
`import`.

#### Stop — спросить владельца, не гадать

- Придётся править `js/features/w2a/list-keyboard.js` или другой замороженный
  модуль — значит, дизайн фокуса неверен: остановиться, предложить вариант.
- Понадобится правка бэкенда, схемы, прав или контракта сохранения — это вне
  этапа.
- `main_js_lines` выходит за 11760 не из-за форматирования — остановиться и
  показать, какие строки добавились.
- Для приёмки требуется реальный вызов инференса или обучение — спросить
  разрешение.

#### Приёмка

1. Кадр открыт, рамка не выделена: «поведение» открывает свой диалог выбора,
   «скелет», «аудит», «вектор», «с предыдущим», «из похожего», «валидация»
   выполняются или отвечают предметной ошибкой; ни одно из них не пишет
   «Сначала выдели рамку».
2. На кадре без рамок «поведение» и «скелет» отвечают «На этом фото нет ни
   одной рамки»; на кадре с рамками работают как раньше.
3. «Ко всем», «удалить скелет», интерполяция, поведение/номер/+ID/сброс
   по-прежнему требуют выделенную рамку и объясняют это статусом.
4. Кадр не открыт: ни одна из перечисленных кнопок не даёт 404/исключения,
   статус — «Сначала выберите изображение».
5. Окно обучения: `v8/v11/v26` → все пять подписей с выбранным семейством;
   `__active__` → без префикса; после RU↔EN английских литералов в подписях
   нет.
6. Успешная авто-поза не показывает «выдели рамку» после своего результата.
7. Смена проекта при открытом кадре: `State.currentImageId === null`, `#image`
   без `src`, `State.boxes.length === 0`, виден empty state, счётчик инспектора
   — «выберите изображение», ни одна строка списка не `.active`.
8. Смена проекта при грязном кадре: перед переключением уходит POST
   `/api/images/{id}/annotations`; при искусственной ошибке сохранения проект
   не меняется, видна ошибка.
9. Фокус в списке + ←/→ (и N/P) → `document.activeElement` — строка с `.active`,
   у прежней строки `tabindex="-1"`, кольцо на открытом кадре.
10. Стрелки с холста (фокус вне списка) фокус в списке не двигают; фокус на
    чекбоксе/кнопке строки не перехватывается.
11. `python scripts/check_ui_rules.py` — ни один счётчик не выше preflight,
    `main_js_lines` ≤ 11760 (hard maximum плана; ожидаемо 11756).
12. `python scripts/check_i18n.py` → `0`; `pytest -q tests/test_shell_contract.py
    tests/test_i18n_contract.py tests/test_ui_rules.py` зелёные;
    `npm run test:js` зелёный; `npm run typecheck:features` чистый.
13. Changelog V16.2.0 содержит четыре строки RU и четыре EN, без эмодзи и без
    хардкода в `js/**`.
14. Визуальная проверка на `:8010` (инстанс поднимает оркестратор через
    `scripts/demo_instance.ps1`): обе темы, 1280/1440/1920, клавиатурный проход,
    `prefers-reduced-motion` — без обрезанного текста в инспекторе и окне
    обучения; ML-инференс не запускается (см. «Проверка»).

#### Проверка

```powershell
python scripts/check_ui_rules.py
python scripts/check_i18n.py
pytest -q tests/test_shell_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py
pytest -q -m "not slow and not ml"
npm run test:js
npm run typecheck:features
python -m ruff check .
python scripts/check_agent_roster.py
```

`ruff` в этом окружении есть только как модуль (`python -m ruff`), бинаря в
`PATH` нет — гейт должен звать именно `python -m ruff`.

**Браузер.** Только `:8010`; поднимает и перезапускает его оркестратор:
`powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Restart`.
После правки JS/CSS достаточно Ctrl+F5 (HTML/CSS/JS отдаются с `no-cache`).

**Правило ML.** Model inference, обучение и скачивание моделей в этом этапе не
запускаются. Ложное требование рамки доказывается до запроса:

- кадр без рамок → «поведение» и «скелет» отвечают «На этом фото нет ни одной
  рамки» (запрос не уходит);
- кадр с рамками и без выделения → «поведение» открывает диалог «только пустые /
  перезаписать» (Escape) — само появление диалога доказывает, что guard-а рамки
  больше нет; «аудит»/«вектор»/«с предыдущим»/«из похожего»/«валидация» дают
  свой предметный ответ.
- «скелет» на кадре с рамками в браузере не нажимать: это запуск pose-модели.
  Его ложное требование проверяется на кадре без рамок (guard срабатывает до
  запроса) и контрактным тестом.

Если для приёмки нужен реальный вызов инференса, оркестратор спрашивает
разрешение владельца отдельно и не делает это сам.

**Сценарий визуальной проверки.** Кадр с рамками и без выделения; кадр без
рамок; переключение семейства на YOLO26 и YOLO11 в окне обучения + RU↔EN;
открыть кадр и переключить проект; поставить фокус на строку списка и
полистать ←/→ и N/P. Обе темы, 1280/1440/1920, клавиатурный проход,
`prefers-reduced-motion`.

## Acceptance (numbered, checkable)

The fourteen bullets of the stage section are the acceptance. Restated as the exact checks the
auditors run:

1. **Inspector, frame-level actions.** On an open frame with boxes and no selection, each of
   `#attrPredictBehBtn`, `#attrAuditBehBtn`, `#attrVectorBtn`, `#attrLinkPrevBtn`,
   `#attrSmartCopyBtn`, `#attrValidateBehBtn` gets past the guard: behaviour opens its
   only-empty/overwrite dialog, the others answer with their own subject error or reach the
   request. None prints the box message. With no frame open, all of them print
   `inspector.selectImage` and send no request.
2. **Inspector, box-level actions unchanged.** `#behaviorSelect`, `#animalIdInput`,
   `#animalIdNewBtn`, `#animalIdClearBtn`, `#attrDeleteSkelBtn`, `#attrApplyAllBtn` and the
   interpolation dialog still demand a selected box and say so.
3. **Zero-box frame.** `#attrPredictBehBtn` and `#attrSkeletonPoseBtn` on a frame with zero boxes
   print the new `inspector.noBoxes` text and no request leaves the page; on a frame with boxes
   they behave as before.
4. **Quiet behaviour pass.** `_autoDetectBehaviorQuiet()` uses `requireImage()` only.
5. **Training labels.** For `v8`, `v11`, `v26` all five options carry that family, including
   `l` and `x`; `__active__` and unknown values render an empty prefix; after RU↔EN no English
   literal `(small)`/`(medium)` from JS remains — every label comes from `t()`.
6. **Project switch, open frame.** `window.State.currentImageId === null`, `#image` has no
   `src`, `window.State.boxes.length === 0`, the empty state is visible, the inspector counter
   names "select an image", no row has `.active`.
7. **Project switch, dirty frame.** The switch awaits `saveAnnotations({ silent: true })`; a
   rejected save cancels the switch (`currentProjectId` unchanged, no `closeOpenImage()`), a
   resolved save continues it. `++_selectToken` happens before the clear.
8. **Focus follows the open frame.** With the focus on a list row, ←/→ and N/P leave
   `document.activeElement` on the row with `.active`, the previous row at `tabindex="-1"`, and
   focus from the canvas, Tab or the palette moves nothing.
9. **Ratchet.** `main_js_lines` ≤ 11760 and no counter above preflight.
10. **Contracts.** `check_i18n.py` = 0; the three named pytest files green; `npm run test:js`
    green including the three new files; `npm run typecheck:features` clean.
11. **Changelog.** Four RU and four EN lines under «Исправления»/`Fixes` in the current V16.2.0
    entry, no emoji, no hardcoded RU in `js/**` outside `i18n.js`/`js/changelog.js`.
12. **Visual.** On `:8010`, both themes, 1280/1440/1920, keyboard pass, reduced motion: no
    clipped text in the inspector or the training dialog.

## Verification commands

- `python scripts/check_ui_rules.py` — no counter above preflight; `main_js_lines` ≤ 11760
- `python scripts/check_i18n.py` — `0`
- `pytest -q tests/test_shell_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py`
- `pytest -q -m "not slow and not ml"`
- `npm run test:js`
- `npm run typecheck:features`
- `python -m ruff check .`
- `python scripts/check_agent_roster.py`

## Preflight numbers

Recorded by the orchestrator on `ed5b969` before any child; the hard maximum wins.

```
main_js_lines        11756   hard maximum 11760 (plan §S1)
inline_css             283   limit 300
important_css           64   limit 64
patch_tags             262   limit 267
raw_hex_css             48   limit 79
cyrillic_html            0   limit 0
emoji                    0   limit 0
window_globals         512   limit 516
check_i18n.py            0
```

## Environment

- `:8010` only; `:8000` is the owner's instance and is never touched.
- The orchestrator starts/restarts `:8010` (`scripts/demo_instance.ps1 -Start|-Restart`); children
  never start, restart or stop a server. `:8010` was healthy at preflight
  (`DATA_ROOT=%TEMP%\pdb-baseline`).
- No ML inference, training or model download. In particular do not press `#attrSkeletonPoseBtn`
  on a frame that has boxes, and do not confirm a behaviour-detection request.
- Visual states to capture: an open frame with boxes and nothing selected; a frame with zero
  boxes; the training dialog at `v8`, `v11`, `v26` and `__active__`, RU and EN; a project switch
  with an open frame; list focus before and after ←/→ and N/P. Both themes, 1280/1440/1920,
  reduced motion.
- Demo data note (measured by the orchestrator): project 1 «S2 demo behaviour» has 24 images
  and 24 annotations — **every image has exactly one box**, so no zero-box frame exists yet.
  Project 3 «S3 recompute scratch» has 3 images / 4 annotations, project 4 «S3 ML demo» 12
  images / 36 annotations. To get a zero-box frame, open one image of the scratch project and
  delete its box in the UI, then save; that is a demo-data operation, not a product change.
  Record what was changed.
- Acceptance 4 (quiet behaviour pass) and the `l`/`x` halves of acceptance 5 are covered by the
  code contract tests, because the browser path would need pose inference.

## Owner decisions already made

- Project switch closes the frame and does **not** auto-open the first frame of the new project
  (plan header, owner confirmation 2026-12-14).
- `:8010` is the only server for this run.
- Audit is `code+visual`; no security audit and no ADR (plan §S1).

## Stop conditions

- A frozen module (`js/features/w2a/list-keyboard.js`, or any other file pinned by
  `tests/test_shell_contract.py`) has to change — the focus design is wrong; stop and propose.
- A backend, schema, permission or save-contract change turns out to be needed.
- `main_js_lines` goes above 11760 for reasons other than formatting — stop and show the added
  lines.
- Acceptance would need real model inference or training.
- A golden contract from `AGENTS.md` §2 would change; a migration, dependency or security setting
  would be involved.
- The two halves would need different i18n key names or values from the table above.
