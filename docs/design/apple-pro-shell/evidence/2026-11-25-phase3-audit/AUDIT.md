# Phase 3 audit — 2026-11-25

- **Phase 3 commit:** `b4cb8656a37a6522570d6560d93f1635e4d49bf0` — `feat(shell): add rail and floating panels` (HEAD of `V16-Beta`; parent `62ccb47` = `Audit phase 2`).
- **Phase 2 commit:** `6544068ea58fb3f99fc28a4304f5af6c15cd8cda` — `feat(shell): add toolbar More menu and overflow`. Phase 2 audit fixes landed in `3c76a31`; `62ccb47` is the Phase 2 audit report commit.
- **git status:** nothing staged (`git diff --cached` empty), no tracked file modified, 18 untracked entries = 17 executor PNGs under `evidence/2026-11-25-phase3/` + this audit directory. The Phase 3 evidence README is committed inside `b4cb865`.
- **Окружение:** Windows 11, Python 3.13 (`C:\Program Files\Python313\python.exe`), Chrome via `chrome-devtools` MCP (debug profile; window occluded, so rAF/animation start is throttled — noted where it affects a measurement) and `browse` MCP (visible browser; used for trusted pointer drag and the first-visit auto-tour). Isolated app instance on `127.0.0.1:8014`, `DATA_ROOT=%TEMP%\pdb-audit3` (port 8013 was already occupied by the executor's instance).
- **Важное ограничение окружения:** this project runs on **MySQL** (`.env: DB_ENGINE=mysql`), so `DATA_ROOT` isolates uploads/thumbs but **not** the database. Trash/drag tests therefore touched the shared MySQL row state. The two images deleted during the audit (`image.id` 326, 323, `deleted_at` 2026-11-25T18:14/18:16Z) were restored through the app's own endpoint (`POST /api/images/{id}/restore`); verified after: project 12 has 32 active images, 0 duplicates, trash 15 rows, global badge «Корзина, 18 объектов» — the pre-audit state. The SQLite `data/dataset.db` was never opened by the app and its mtime is unchanged (06.11.2026 19:03:14).
- **Вердикт:** **PASS WITH FINDINGS** — 1×P1, 0×P0.
- **Готовность к Phase 4:** **да, после однострочного исправления P1-01** (или с ним первым пунктом Phase 4). Структурных блокеров нет.

---

## 1. Сводка P0/P1/P2

- **P0 — 0.** Нет потерянных/дублированных команд, нет сломанного trash/drag/tour, панель не обрезана, потери фокуса нет, frozen-файлы не изменены.
- **P1 — 1.** `P1-01`: модалки, пересобранные kit-шеллом (`.c-modal-backdrop.is-legacy-stack.open`: настройки, экспорт, импорт) не закрывают rail-панель; из-за этого первый Escape закрывает панель под модалкой, а не модалку. Нарушает exit criterion D9 и `shell-spec.md` §8/§12.
- **P2 — 5** (долг/нитки, не блокируют Phase 4): неиспользуемый i18n-ключ; hidden expand на <1100 (отступление от формулировки C1, задокументировано); клик по toast Undo снаружи закрывает панель; `<html lang>` не обновляется при загрузке с `pdb_lang=en` (legacy, не Phase 3); пустая область rail не закрывает панель (частичное «outside click»).

---

## 2. Находки

| ID | Severity | Area | Finding | Expected | Evidence | Fix sketch |
|---|---|---|---|---|---|---|
| P1-01 | **P1** | Панели / модалки / Escape | Kit-модалки (`#settingsModal`, `#exportModal`, `#importSourceModal`, `#fullImportModal`) живут как `.c-modal-backdrop.is-legacy-stack.open`. `OVERLAY_SELECTOR` знает только `.c-modal-backdrop.is-open`, `.modal-backdrop.open`, `.c-sheet-backdrop.*`, `.command-palette-backdrop.open` — поэтому панель под модалкой остаётся открытой. Первый Escape затем перехватывается capture-обработчиком панели (`stopPropagation`), панель закрывается, модалка остаётся открытой. | Модалка/шит закрывают панель до открытия; Escape закрывает верхний слой. | `js/features/workspace-shell.js:58-64` (селекторы), `js/features/w2b/dialog-shell.js:19` (`is-legacy-stack`), `js/components/modal.js:48` (`c-modal-backdrop`). Runtime: `panel=home`, `#settingsModal.className="c-modal-backdrop is-legacy-stack open"`, `brandDisplay=grid`; после 1-го Escape `panel=none`, `settingsOpen=true`; после 2-го — `settingsOpen=false`. PNG `1280-light-settings-modal-over-panel.png`. | Добавить `.c-modal-backdrop.is-legacy-stack.open, .c-modal-backdrop.is-legacy-stack.closing` (и/или общий `.c-modal-backdrop.open`) в `OVERLAY_SELECTOR`; проверить, что Escape не перехватывается при открытом overlay. Одна правка селектора + регресс-тест. |
| P2-01 | P2 | i18n | Ключ `sidebar.rail.collapse` добавлен в RU и EN, но нигде не используется. | Новые ключи используются или не добавляются. | `i18n.js:251`, `i18n.js:2189`; `grep rail.collapse index.html js/**` → 0 совпадений. | Удалить ключ или использовать его для expand/collapse-подписи. |
| P2-02 | P2 | Rail / responsive | На `<1100px` `#railExpandBtn` скрыт: rail содержит 4 panel-кнопки + trash, а не 6 контролов, как сформулировано в C1. | C1: «5 кнопок + expand»; при узкой ширине расширение невозможно. | `css/shell.css:427-431` (`@media (width < 1100px) { #railExpandBtn { display:none } }`), computed `display:none` на 1099/1024/980/860; evidence README §3.3. | Либо принять формулировку exit criteria («expand скрыт там, где не работает»), либо оставить disabled-контрол (хуже). |
| P2-03 | P2 | Trash / панель | Клик по «Отменить» в toast считается outside pointerdown и закрывает открытую Images-панель. | Undo не должен разрушать контекст списка. | Runtime: panel `images` → `none` сразу после клика `button.c-toast__action`; undo при этом сработал (badge 21→20). | Добавить `.c-toaster` в ignore-лист outside-close или не закрывать панель при pointerdown в toast. |
| P2-04 | P2 | i18n / a11y | При загрузке со сохранённым `pdb_lang=en` тексты английские, но `<html lang>` остаётся `ru`: `setLang()` пишет `lang`, а boot-путь только читает `_i18nDetectLang()`. Не Phase 3. | `<html lang>` соответствует языку. | Runtime: `lang="ru"`, labels `Home/Projects/Upload/Images/Trash, 20 items/Expand sidebar`; `i18n.js:3915-3920` (setLang) vs `3884-3897` (detect, без записи `lang`). | В boot после определения языка выставлять `document.documentElement.lang`. |
| P2-05 | P2 | Rail / outside close | Pointerdown по пустой части rail (не по кнопке) не закрывает панель: обработчик игнорирует весь `.c-rail`. | «Outside pointerdown» закрывает панель; rail — вне панели. | `workspace-shell.js:362` (`target.closest('…, .c-rail')`). | Игнорировать только `[data-rail-target], #railExpandBtn, #trashToggleBtn`, а не весь rail. |

---

## 3. Проверки A–I

| Check | Verdict | Evidence |
|---|---|---|
| **A1** Scope/гигиена | PASS | Phase 3 diff: `css/shell.css`, `index.html`, `i18n.js`, `js/features/workspace-shell.js`, `js/main.js`, `tests/test_shell_contract.py`, evidence README. `git diff 62ccb47 b4cb865 -- js/main.js` = 1 insertion/1 deletion (one import line). `grep "window\.[A-Za-z_]+\s*=" workspace-shell.js` → 0. `check_ui_rules`: `main_js_lines 12383/12421`, `window_globals 516/517`. |
| **A2** Нет Phase 4/5 | PASS | `#inspector` есть, `innerHTML.length=0`, width 0; `#attrBar`/`#tagChipsBar` внутри `#mainContent`; `.status-bar` присутствует (`index.html:553`, `is-empty`); test `test_attr_bar_and_tags_stay_in_main_content_until_phase4` green. |
| **A3** Frozen/TOUR | PASS | `git diff --stat 62ccb47 b4cb865 -- <8 frozen modules>` пусто; `git diff 6544068 b4cb865 -- js/main.js | grep TOUR_STEPS/_tourRender` пусто; `test_frozen_modules_are_unchanged` (8 параметров) green. |
| **A4** Untracked/staged | PASS | `git diff --cached` пусто; `git status --short` — только `??` (17 PNG фазы 3 + этот audit-каталог). Ничего не застейджено и не удалено. |
| **B1** Storage | PASS | `pdb_shell_mode='garbage'` + reload → `data-shell-mode=expanded`, grid `248/0/1032/0`; сохранённое значение не перезаписано. Читаются только `expanded`/`rail` (`workspace-shell.js:67-73`). |
| **B2** 1280 expanded/rail | PASS | 1280 expanded: `248px 0px 1032px 0px`, sidebar 248, rail `display:none`, toolbar 52. Stored `rail` → click toggle: `0px 52px 1228px 0px`, sidebar 0, rail 52; reload → `mode=rail`, `stored=rail` сохранён. |
| **B3** ≤1099 forced | PASS | 1099 (stored expanded): grid `0px 52px 1047.2px 0px`, `stored=expanded` не изменён; 1100 → `248px 0px 852px 0px`, `sidebarW=248` (stored восстановлен). |
| **B4** Ручной toggle | PASS | ≥1100 toggle пишет `pdb_shell_mode` (rail→expanded и обратно). На 1099 toggle открывает home-панель (`panel=home`, `aria-controls=brandPanel`), `stored` остаётся `expanded`. |
| **B5** Toggle/ARIA | PASS | `#sidebarToggleBtn` не disabled; 1280 expanded: `aria-expanded=true`, `aria-controls=projectSidebar`; 1280 rail: `false`; 1099: `aria-controls=brandPanel`, `aria-expanded` следует за home-панелью. |
| **B6** Expand | PASS | `#railExpandBtn` на 1280: click → `mode=expanded`, `stored=expanded`, grid 248/0, фокус переведён на `#sidebarToggleBtn`. На ≤1099 expand скрыт, а не no-op; toggle открывает home-панель. |
| **C1** Rail состав | PASS WITH NOTE | 52px; сверху вниз home, projects, upload, images, `[data-rail-slot=trash]`, expand. Все кнопки 28×28, `aria-label`+`data-tooltip`; trash — существующий `#trashToggleBtn` (label «Корзина, 18 объектов»). На <1100 expand скрыт (P2-02). |
| **C2** Tint/focus | PASS | 28×28. Hover: `background rgba(255,255,255,0.06)`, `color rgb(245,245,247)`. Selected (`aria-expanded=true`): `fill-1` + `accent` (`rgb(10,132,255)`). CSS ring `2px solid var(--accent)`, offset 2px (`shell.css:403-406`); computed в этом Chrome 1.6px/rgba(…,0.7) — см. §6. |
| **C3** Trash один | PASS | Runtime `document.querySelectorAll('#trashToggleBtn').length=1`, `#trashBadge=1`, `.sidebar-trash=1`; rail содержит только слот `data-rail-slot="trash"`, узел переносится. |
| **C4** Перенос trash | PASS | Expanded: `.sidebar-trash` внутри `#sectionProjects` (после `#projectsSectionTitle`); rail: внутри `.c-rail__trash`. DOM-узел один; badge 18, `aria-label` «Корзина, 18 объектов», `#i-trash-lid` на месте, `aria-pressed` меняется при trash view. |
| **C5** Rail без чужих команд | PASS | Дети rail: 4 `button[data-rail-target]`, `span.c-rail__trash`, `#railExpandBtn`. Нет palette/settings/versions. Новых `data-action` нет; у trash остаётся существующий `data-action="toggleTrash"` (перенос, не новая команда). |
| **D1** Home = live `.brand` | PASS | Панель — `#brandPanel` (тот же узел). 9 действий: `openVersions`, `openCommandPalette`, `openShortcuts`, `guideBtn`, `tourBtn`, `usersBtn`, `profileBtn`, `loginBtn`, `settingsBtn` + author link; `aria-labelledby=brandTitle` → «Dataset». |
| **D2** Section panels live | PASS | Панель — `#sidebarBodyPanel`; в projects-панели `#projectsSection=flex`, upload/images `none`; в upload — только upload; в images — только images. `#projectsSection/#uploadSection/#imagesSection` встречаются по одному разу, runtime `duplicateIds=[]`. |
| **D3** Одна панель | PASS | home→projects→upload→images переключаются напрямую; повторный клик по той же кнопке закрывает (`panel=none`, фокус на кнопке); outside/Escape закрывают. |
| **D4** role/aria | PASS | На панели `role=dialog`, `aria-modal=false`, `aria-labelledby` = `brandTitle`/`sectionProjects`/`sectionUpload`/`sectionTitle`; при закрытии все три атрибута удаляются. |
| **D5** Фокус | PASS | Первый контрол: home → `.version-badge`; projects → первая строка проекта; upload → «Извлечь кадры из видео»; images → `#selectAllCheck`. Escape и повторный клик возвращают на trigger; outside-click оставляет фокус на `#mainContent` (не крадёт); Tab уходит из панели в rail/main — trap нет. |
| **D6** Геометрия панели | PASS | `position:fixed`, width 288, `max-height:min(70vh,520px)` (=520), `z-index:40`, solid `--surface-1`, `overflow:auto`, radius 10. Стрелка: `.c-sidebar::before`, left 47px, 9×9, rotate 45°, z 41, top = центр trigger. `computed left=52px`; измеренный x=50 во время enter-анимации (translateX(-2px)), после — 52. |
| **D7** Toolbar | PASS | Panel top 148, toolbar bottom 52 → пересечения нет; z-шкала: rail 20, toolbar 30, panel 40, More 50 (computed), arrow 41, kit-модалка 1010. Кнопки toolbar остаются кликабельными. |
| **D8** Меню внутри панели | PASS | В Images-панели клик «Фильтры» → `panel=images`, меню открыто; 1-й Escape закрывает меню, панель остаётся; 2-й Escape закрывает панель (фокус → «Изображения»). |
| **D9** Модалка/палитра/focus mode | **FAIL** | Палитра (`Ctrl+K`) закрывает панель (`panel=none`, `#commandPaletteModal ... open`); focus mode (`Ctrl+\`) закрывает панель, sidebar/rail `none`, toolbar 52. **Kit-модалка не закрывает**: `panel=home` при `#settingsModal.c-modal-backdrop.is-legacy-stack.open`; 1-й Escape закрывает панель, модалка остаётся. См. P1-01. |
| **D10** Resize 1100 | PASS | Панель открыта → resize 1099: `panel=none`, mode `rail`, `stored` не изменён; 1100: mode восстановлен (`expanded`, 248px), фокус на `#sidebarToggleBtn`. |
| **D11** Drag | PASS | Во время pointer-drag из Images-панели: `body.is-dragging=true`, ghost 265×44 присутствует, `panel=images` (не закрывается). После drop: `is-trash-hot is-lid-open`, ghost убран, `dragging=false`. |
| **D12** Узкие ширины | PASS | 1024/980/860: panel `x=52` (computed), 288×520, bottom 668 (внутри 768/800), `overflow:auto`, `scrollH(1323)>clientH(518)`, только images-секция видима, `documentElement.scrollWidth == innerWidth`, `clipped=false`. |
| **E1** Trash click в rail | PASS | Клик по trash при `panel=none`: capture-хук открывает Images с `data-instant="1"` и `animation-name:none`; затем существующий crossfade: заголовок «Содержимое корзины», `aria-pressed=true`, 18 строк. |
| **E2** Pre-hook порядок | PASS | `workspace-shell.js:433-440` — только `openPanel('images',{instant:true,focus:false})`, без `preventDefault`/`stopPropagation`; порядок подтверждён состоянием (panel+instant до смены заголовка). |
| **E3** Фокус при trash | PASS | После клика `document.activeElement=#trashToggleBtn`; фокус не уходит на строку; `focus:false` в pre-hook. |
| **E4** Drag/drop/undo | PASS | Threshold/ghost: ghost появляется после pointer-move, `body.is-dragging=true`. Над корзиной класс `is-lid-open`. Drop → toast «В корзину: 1 изображение» + кнопка «Отменить» (`.c-toaster[role=status][aria-live=polite]`), badge/label обновились («Корзина, 21 объект»), Undo вернул 21→20. |
| **E5** Trash view | PASS | Закрытие/открытие панели сохраняет trash-режим (title «Содержимое корзины», 18 строк, `aria-pressed=true`); badge и plural live («18 объектов», «20 объектов», «21 объект»). |
| **E6** Reduced motion | PASS | `prefers-reduced-motion: reduce`: панель `animation-name=rail-panel-in-fade` (только opacity), `transform:none`, x=52 (без travel), состояние полное. Lid — frozen-модуль без изменений; шаговую анимацию визуально не перепроверял (см. §6). |
| **F1** Tour из rail | PASS | Клик `#tourBtn` в home-панели: `panel=none`, `data-tour-expanded=1`, `stored=rail`, sidebar 248, rail `none`, grid 248/0/1032/0, trash переехал в Projects header; step 1 «Проекты», spotlight 77.5×29.4 над `#projectsSectionTitle`. Шаги 4/5/7: spotlight над `#autolabelBtn`, `#skeletonModeBtn`, все цели `offsetParent!=null`. |
| **F2** Авто-тур 1024 | PASS | В видимом браузере (`browse`): `localStorage.removeItem('pdb_tour_done')` + reload на 1024×768 → `data-tour-expanded=1`, sidebar 248, rail `none`, `stored=expanded` не изменён, sections projects/upload/images `display:flex`, spotlight 77.5×29.4 над title (x24,y198.7). В occluded-профиле первый замер дал fallback 12×12 — артефакт остановленного rAF, см. §6. |
| **F3** TOUR_STEPS/_tourRender | PASS | Диff `js/main.js` — только строка import; `TOUR_STEPS`/`_tourRender` не изменены; после тура `data-tour-expanded` снят, trash вернулся в rail, на 1280 mode `rail` восстановлен. |
| **F4** Фокус в туре | PASS WITH NOTE | После старта тура `activeElement=#tourBtn`, `offsetParent!=null` (сайдбар развёрнут туром) — потери фокуса нет. Во время шагов после клика «Далее» фокус на `BODY` — это поведение существующего тура, не Phase 3. |
| **G1** Focus mode | PASS | `Ctrl+\`: panel `none`, sidebar/rail `display:none`, grid `1280px`, toolbar 1280×52, focusMode `1`, `#focusModeBtn aria-pressed=true`. |
| **G2** Phase 2 More | PASS | More: 8 пунктов, `z=50`, `aria-expanded=true`, роли menuitem; 19 команд по манифесту (`test_toolbar_manifest_has_19_commands`, `test_every_toolbar_command_is_in_index_html` green). |
| **G3** Save/attr/tags/canvas | PASS | `#saveIndicator` 16×16 `save-indicator clean`, `#saveIndicatorText` «Все изменения сохранены»/«All changes saved»; выбор строки → `#attrBar display:flex`, tags=1, title «29/30 — Dataset Builder»; модалки/тултипы открываются. |
| **G4** Console/network | PASS | Console: 1 info-лог (`[video/capabilities]`), 0 error/warn/assert. Network: 98 запросов, 83×200 + 15×304, 0 failed. `ResizeObserver loop` не наблюдался. |
| **H1** Контекст rail | PASS | Rail: `.c-sidebar` `backdrop-filter:none`, `filter:none`, `transform:none`, `contain:none`, `overflow:visible`; `.c-rail`/`.c-workspace` — то же (computed). |
| **H2** Solid/dark | PASS | Light panel `rgb(255,255,255)`, dark panel `rgb(28,28,30)` (`--surface-1`), rail dark `rgb(35,35,37)` (`--surface-2`), border `rgba(255,255,255,0.1)`; `backdrop-filter:none`; glass нет. |
| **H3** Токены/долг | PASS | `shell.css`: нет `!important`, `transition: all`, raw hex (совпадения только в комментариях строк 7-8); в diff `index.html` нет `style=`; тест `test_shell_css_has_rail_panel_states_and_no_new_debt` green. |
| **H4** z-index | PASS | Computed: rail 20, toolbar 30, panel 40, More 50; arrow 41; kit-модалка 1010. |
| **H5** Reduced motion | PASS | Панель — opacity-only (`rail-panel-in-fade`), `transform:none`, полное состояние; глобальный 0.001ms override — legacy, Phase 5. |
| **I1** RU/EN | PASS WITH NOTE | EN: `Home`, `Projects`, `Upload`, `Images`, `Trash, 20 items`, `Expand sidebar`, `Images` заголовок; RU: «Главная/Проекты/Загрузка/Изображения/Корзина, 18 объектов/Развернуть панель». Обрезания нет (`scrollWidth==clientWidth`), 288px панель. Замечание: `<html lang>` остаётся `ru` при EN-текстах (P2-04, legacy). |
| **I2** i18n гейты | PASS | `scripts/check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0)`; `tests/test_i18n_contract.py` (в наборе 18) green; `check_ui_rules` `cyrillic_html 0/0`. |
| **I3** ARIA/фокус | PASS | `aria-expanded`/`aria-controls` на toggle и rail-кнопках; tab-порядок: More → panel content → rail Home→Projects→Upload→Images→Trash→Expand → BODY; trap нет; ring виден (authored 2px/2px). |
| **I4** Гейты | PASS | См. вывод ниже. |
| **I5** Долг/метрики | PASS | `main_js_lines 12383` (baseline 12421, −38), `window_globals 516` (baseline 517, −1), остальные счётчики без изменений; evidence README фазы 3 в коммите и описывает ограничения. |

### I4 — фактический вывод команд

```text
$PY -m pytest -q -m "not slow and not ml"
536 passed, 3 skipped in 77.25s

$PY -m pytest -q tests/test_shell_contract.py
50 passed in 1.67s

$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
18 passed in 6.16s

$PY -m ruff check .
All checks passed!

$PY scripts/check_ui_rules.py
emoji 0/0 | inline_css 300/300 | important_css 78/78 | patch_tags 267/267
raw_hex_css 79/79 | cyrillic_html 0/0 | window_globals 516/517 (-1)
main_js_lines 12383/12421 (-38) -> OK: no UI debt regression.

$PY scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

npm run typecheck:features
tsc --noEmit -p tsconfig.features.json  (exit 0, без вывода)
```

---

## 4. Измерения по ширинам/режимам/темам

Все значения — `getComputedStyle` / `getBoundingClientRect` в изолированном инстансе.

| Ширина | Режим | `grid-template-columns` | Sidebar | Rail | Панель | `scrollWidth` |
|---:|---|---|---:|---|---|---:|
| 1280 | expanded | `248px 0px 1032px 0px` | 248 | hidden | — | 1280 |
| 1280 | rail | `0px 52px 1228px 0px` | 0 | 52 | home `52,52 288×101.6` | 1280 |
| 1280 | rail | — | 0 | 52 | projects `52,84 288×167`; upload `52,116 288×224.9`; images `52,148 288×520` | 1280 |
| 1100 | expanded (stored) | `248px 0px 852px 0px` | 248 | hidden | — | 1100 |
| 1100 | rail (stored rail) | `0px 52px 1048px 0px` | 0 | 52 | — | 1100 |
| 1099 | forced rail | `0px 52px 1047.2px 0px` | 0 | 52 | images `288×520`, bottom 668 | 1099 |
| 1024 | forced rail | `0px 52px 972px 0px` | 0 | 52 | images `288×520`, bottom 668 (vh 768) | 1024 |
| 980 | forced rail | `0px 52px 928px 0px` | 0 | 52 | images `288×520` | 980 |
| 860 | forced rail | `0px 52px 808px 0px` | 0 | 52 | images `288×520` | 860 |

- **Темы:** light panel `rgb(255,255,255)`; dark panel `rgb(28,28,30)`; rail dark `rgb(35,35,37)`; `backdrop-filter:none` в обеих.
- **Режимы/состояния, проверенные в браузере:** expanded, rail, forced rail, home/projects/upload/images/closed, trash view (list↔trash), focus mode, тур (шаги 1, 3, 4, 5, 7 + авто-тур), light/dark, RU/EN, reduced motion, drag/ghost/drop/undo, меню Фильтры внутри панели, More, командная палитра, настройки/экспорт-модалки.
- **Focus-first по панелям:** home → `V16.0.0 — История версий`; projects → первая строка проекта; upload → «Извлечь кадры из видео»; images → `#selectAllCheck`.
- **Z-шкала (computed):** rail 20, toolbar 30, panel 40, arrow 41, More 50, kit-модалка 1010.

---

## 5. Скриншоты

Каталог: `docs/design/apple-pro-shell/evidence/2026-11-25-phase3-audit/`

| Файл | Что подтверждает |
|---|---|
| `1280-light-expanded.png` | Expanded 248px, toolbar 52px, light |
| `1280-light-rail.png` | Rail 52px, 4 panel-кнопки + trash + expand |
| `1280-light-home-panel.png` | Home — live `.brand`, 288px, без glass |
| `1280-light-images-panel.png` | Images-панель, только images-секция, скролл |
| `1280-dark-images-panel.png` | Тёмная тема, solid `rgb(28,28,30)` |
| `1280-en-images-panel.png` | EN-локаль, панель/rail |
| `1024-light-images-panel.png` | 1024: forced rail, панель в пределах экрана |
| `860-light-images-panel.png` | 860: панель не обрезана, контент скроллится |
| `1280-light-settings-modal-over-panel.png` | **P1-01**: kit-модалка настроек открыта, home-панель осталась открытой под ней |

Скриншоты не застейджены (untracked), как и требовалось.

---

## 6. Не проверено и почему

1. **Точная толщина focus ring 2px.** CSSOM содержит `.c-rail__button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }` (`shell.css:403-406`), но `getComputedStyle` в этом Chrome отдаёт `1.6px` / `offset 1.6px` / `rgba(10,132,255,0.7)`. Контрольный inline-элемент в той же странице тоже масштабируется (`border:10px → 9.6px`, `outline-offset:10px → 9.6px`), т.е. это артефакт окружения/масштабирования, а не правило Phase 3. Точные 2px визуально не подтверждены.
2. **Физика drag 1:1, магнитный парк и шаги lid.** Debug-окно Chrome occluded, rAF остановлен: ghost не двигался за курсором в scripted-серии (x=37 оставался), поэтому 1:1-следование не измерялось. Доказаны: порог, появление ghost, `body.is-dragging`, `is-lid-open`, drop, toast, undo, badge/plural. Шаговая анимация lid и 420ms pulse — frozen-файлы без diff, визуально заново не снимались.
3. **1440/1920.** Матрица задания — 1280/1100/1099/1024/980/860; 1440/1920 не измерялись в этой сессии.
4. **Экранный диктор.** Реального AT нет; проверены ARIA-атрибуты, a11y-дерево (snapshot), tab-порядок.
5. **Контраст в числах.** Числовой расчёт контраста не выполнялся; проверены токены и обе темы визуально.
6. **Очень низкие окна (<768px).** Панель имеет `max-height:min(70vh,520px)`, но rail без `overflow:auto`; на высоте <600 возможен выход нижних кнопок за экран — не входит в матрицу и не проверялось.
7. **Первичный auto-tour в occluded-профиле.** Первый замер дал spotlight 12×12 в (−6,−6), потому что rAF был приостановлен; в видимом браузере тот же сценарий дал корректную геометрию. Считаю артефактом среды, но отмечаю.

---

## 7. Долги, не блокирующие Phase 4

- **Закрытие панели модалкой** (P1-01) — единственный P1; исправляется одним селектором, рекомендуется отдельным маленьким коммитом до старта Phase 4.
- Мёртвый ключ `sidebar.rail.collapse` (P2-01).
- Hidden expand на <1100 против формулировки C1 (P2-02) — решить: принять формулировку или оставить контрол.
- Toast Undo закрывает Images-панель (P2-03).
- `<html lang>` при сохранённой EN-локали (P2-04, legacy i18n).
- Пустая область rail не закрывает панель (P2-05).
- Нет exit-анимации панели (заявлено в evidence README как Phase 5).
- Drag-to-project в rail и две панели одновременно — по-прежнему deferred (D2/D18).

---

## 8. Рекомендация

Phase 3 реализован по плану: rail 52px, панели — живые `.brand`/`.sidebar-body`, один узел trash, pre-hook корзины, тур из rail, frozen-файлы и `TOUR_STEPS` не тронуты, гейты зелёные, `main.js` не вырос, дублей id/команд нет. Exit criteria выполнены, кроме D9 для kit-модалок.

**Решение:** PASS WITH FINDINGS.

**Phase 4:** начинать можно, но **сначала** закрыть P1-01 (добавить `.c-modal-backdrop.is-legacy-stack.open`/`.closing` или `.c-modal-backdrop.open` в `OVERLAY_SELECTOR` и покрыть регресс-тестом на закрытие панели модалкой и на Escape-порядок). Это одна правка селектора + тест; после неё Phase 4 стартует без унаследованного a11y-бага. Остальные находки — P2, их можно вести в общем долге Phase 4/5.

---

## 9. Fix log — 2026-11-25 (post-audit)

**Fix commit:** `4834617` — `fix(shell): address phase 3 audit findings` (parent `b4cb865`).
**Scope:** только P1-01. P2 не менялись (не было явного «fix now»). Phase 4/5 не начинались.

| ID | Status | Изменение | Файлы | Evidence | Тест |
|---|---|---|---|---|---|
| **P1-01** | **FIXED** | В `OVERLAY_SELECTOR` добавлен `.c-modal-backdrop.is-legacy-stack.open` (+ комментарий): kit-модалки настроек/экспорта/импорта теперь закрывают rail-панель и не перехватывают первый Escape. | `js/features/workspace-shell.js:58-66`; `tests/test_shell_contract.py:658-674` | Reproduced before: `panel=home`, `#settingsModal.className="c-modal-backdrop is-legacy-stack open"`, старое множество `overlayMatchOld=false`, новое `overlayMatchNew=true`; 1-й Escape → `panel=none, settingsOpen=true`; 2-й → `settingsOpen=false`. After: открытие настроек → `panel=none`, `brandDisplay=none`, `role/aria-modal=null`, фокус остаётся в модалке (`hideHintsToggle`, `activeInModal=true`); 1-й Escape → `settingsOpen=false`; повторное открытие панели и same-button/Escape работают. PNG `after-1280-light-settings-modal-panel-closed.png` (до: `1280-light-settings-modal-over-panel.png`). | `test_overlay_selector_closes_panels_for_kit_legacy_dialogs` (проверяет, что класс, которым `dialog-shell.js` помечает kit-модалки, покрыт `OVERLAY_SELECTOR`). `pytest tests/test_shell_contract.py` → 51 passed. |
| P2-01 | DEFERRED | Не трогали: нет «fix now». | — | Аудит §2. | — |
| P2-02 | DEFERRED | Не трогали: требует решения владельца о формулировке C1. | — | Аудит §2. | — |
| P2-03 | DEFERRED | Не трогали: не входит в P1, меняет outside-close политику. | — | Аудит §2. | — |
| P2-04 | DEFERRED | Legacy i18n boot, не Phase 3. | — | Аудит §2. | — |
| P2-05 | DEFERRED | Не трогали: меняет outside-close политику rail. | — | Аудит §2. | — |

### Гейты после фикса

```text
$PY -m pytest -q -m "not slow and not ml"       537 passed, 3 skipped in 68.06s
$PY -m pytest -q tests/test_shell_contract.py    51 passed in 1.69s
$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                                 18 passed in 6.22s
$PY -m ruff check .                              All checks passed!
$PY scripts/check_ui_rules.py                    OK: no UI debt regression
                                                 (emoji 0, inline 300/300, !important 78/78,
                                                  raw hex 79/79, cyrillic 0, window 516/517,
                                                  main.js 12383/12421)
$PY scripts/check_i18n.py                        OK: no new untranslated strings
npm run typecheck:features                       tsc --noEmit, exit 0
```

### Браузерная матрица после фикса

| Проверка | Результат |
|---|---|
| 1280 expanded / rail | `248/0/1032/0` sidebar 248, rail hidden / `0/52/1228/0` rail 52; toolbar 52; `pdb_shell_mode` пишется при ручном toggle |
| 1100 / 1099 | 1099 forced rail `0/52/1047.2/0`, `stored=expanded` не перезаписан, expand hidden; 1100 → `248/0/852/0`, sidebar 248 |
| 1024 / 980 / 860 | rail forced; Images panel 288×520 @ (52,148), bottom 668, не обрезана, скроллится; `scrollWidth==innerWidth` |
| Панели home/projects/upload/images | одна за раз; live `.brand`/`.sidebar-body`; только своя секция; focus-first: version badge / project row / video button / `selectAllCheck` |
| same button / другой switch / outside / Escape | закрывает/переключает; outside → `panel=none`, фокус на `mainContent`; Escape → фокус на trigger |
| Меню Фильтры внутри Images | панель остаётся `images`; 1-й Escape закрывает меню, 2-й — панель (фокус на «Изображения») |
| Модалка / palette / focus mode | настройки закрывают панель (фикс) и 1-й Escape закрывает модалку; `Ctrl+K` → `panel=none`; `Ctrl+\` → sidebar/rail `none`, toolbar 52 |
| Trash click в rail | `panel=images`, `data-instant=1`, `animation-name:none`, crossfade → «Содержимое корзины», `aria-pressed=true`, 18 строк, фокус на trash; обратно в список работает |
| Trash drag/drop/undo/lid | ghost + `body.is-dragging`, `is-trash-hot is-lid-open`; drop → toast «В корзину: 1 изображение / Отменить», badge 18→19; Undo → badge 18; финальное состояние БД = 18 |
| Tour из rail | `data-tour-expanded=1`, sidebar 248, rail hidden, panel closed, step 1 «Проекты», spotlight 77.5×29.4 над title; после тура rail и trash возвращаются, `stored=rail` |
| Save / attr / tags | `#saveIndicator` 16×16 `clean`, текст локализован; выбор строки → `#attrBar display:flex`, 1 тег |
| Light / dark / RU / EN / reduced motion | dark panel `rgb(28,28,30)`, `bf:none`; EN labels `Home/Projects/Upload/Images/Trash, 18 items/Expand sidebar`, без обрезания; reduced motion `rail-panel-in-fade`, `transform:none` |
| Console / network | 1 info-лог (`video/capabilities`), 0 error/warn; 149 запросов, 99×200 + 50×304, 0 failed |

### Остаточный риск

- После закрытия kit-модалки, открытой из rail-панели, фокус оказывается на `BODY`: `js/ui.js` возвращает фокус на кнопку «Настройки», но панель уже закрыта и кнопка скрыта, поэтому браузер фокус не ставит. Это не фокус в скрытом элементе, но и не возврат на `#sidebarToggleBtn`. Не исправлялось: такой находки нет в AUDIT.md, а правка затрагивает общий focus-return в `ui.js` (вне P1).
- Панель закрывается через 220ms `closing`-анимацию модалки; отдельный селектор `.closing` не добавлен — при `panel=none` это не наблюдаемо.

**Готовность к повторному аудиту:** P1-01 закрыт; P0 — 0. Phase 4 не начат.
