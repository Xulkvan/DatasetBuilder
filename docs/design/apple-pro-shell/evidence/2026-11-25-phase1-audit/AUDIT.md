# Phase 1 audit — 2026-11-25

- **Проверяемый коммит:** `9344ef8` — `feat(shell): add window frame and toolbar zones`; родитель `1e1df07`.
- **Ветка / git status:** `V16-Beta`; `HEAD 9344ef8`; в дереве только `?? docs/design/apple-pro-shell/evidence/`. Staged/deleted файлов нет; untracked не очищался. Коммит меняет только `index.html` (+142/−62) и добавляет `css/shell.css` (162 строки).
- **Окружение:** Windows 11; Python `C:\Program Files\Python313\python.exe` 3.13.1; Chrome 158.0.8127.37; viewport через chrome-devtools `1280x800x1`, `1440x900x1`, `1920x1080x1`, `1180x800x1`, `1100x800x1`, `1024x768x1`, `860x800x1`; DPR 1; темы light/dark; RU/EN; reduced motion `reduce` отдельным прогоном.
- **Изолированный инстанс:** `127.0.0.1:8011`, `DATA_ROOT=%TEMP%\pdb-audit`, `DB_PATH=%TEMP%\pdb-audit\data\audit.db`, `DB_ENGINE=sqlite`. Пользовательский сервер `127.0.0.1:8000` не останавливался; `data/dataset.db` не мутировался. В изолированный инстанс загружено одно изображение (baseline PNG) для selected/attr/tags/trash-сценариев.
- **Итоговый вердикт:** **PASS WITH FINDINGS**.
- **Готовность к Phase 2:** **да, с условиями** — Phase 1 exit criteria на 1280 выполнены, P0/P1 нет; первая задача Phase 2 — заявленный overflow ≤1180 и закрытие P2 из §2.
- **Executor pass 2026-11-25:** подтверждённых P0/P1 в отчёте нет; все девять P2 оставлены как `DEFERRED` (нет явного «fix now»); код, тесты, i18n и frozen-файлы не менялись; коммит не создавался.

---

## 1. Сводка

| Severity | Количество |
|---|---:|
| P0 — блокирует Phase 2 | 0 |
| P1 — должно быть исправлено до Phase 2 | 0 |
| P2 — долг/нитка, можно отложить с согласия владельца | 9 |

P0 нет: ни одна команда не потеряна и не переименована, golden contracts не тронуты, security/DB/export не менялись. P1 нет: Phase 1 exit criteria на 1280 выполнены; найденные дефекты не ломают core-flow и не требуют остановки перед Phase 2. Все девять находок — P2, но F-01/F-02/F-03/F-05/F-07/F-08/F-09 должны быть закрыты до Phase 3 или явно приняты владельцем.

---

## 2. Находки

| ID | Severity | Status | Area | Finding | Expected per plan | Evidence | Fix sketch |
|---|---|---|---|---|---|---|---|
| F-01 | P2 | DEFERRED | Toolbar leading / D3 / i18n | `#toolbarTitle` — статическая строка `Dataset Builder`, а не название проекта и не счётчик. Строка не обновляется при выборе проекта и не имеет `data-i18n`. | `decisions.md` D3 и `shell-spec.md` §3.1: leading = sidebar toggle + **project title + count**; title truncates. | `index.html:137`; `grep -R "toolbarTitle"` даёт только это объявление, JS-ссылок нет; на 1280 выбран проект «Первый проект» с 1 изображением, а toolbar показывает `Dataset Builder` (скриншоты `1280x800-light-selected.png`, `1280x800-dark-selected.png`); в EN/RU строка одинаковая. | Подключить title к текущему проекту/количеству в `workspace-shell.js` (Phase 2/3) или, если это осознанный бренд, изменить D3 и добавить i18n-ключ. |
| F-02 | P2 | DEFERRED | Status bar / layout | После выноса toolbar из `.main` status-bar остался с legacy `top: 86px`; на 1280 сообщение появляется на `y=154`, то есть на ~102 px ниже toolbar (bottom 52) и поверх canvas. | Статус должен читаться сразу под toolbar / у верха content, без «плавающего» разрыва; D7. | `style.css:984-990` (`position: sticky; top: 86px`), `index.html:496`; computed на 1280: toolbar bottom 52, `#statusBar` top 86, `#status` y=154; скриншот `1280x800-dark-status.png`. | В `shell.css` задать `.main .status-bar { top: 0; }` (или перенести status в shell) и проверить обе темы; не менять `setStatus`/`#status`. |
| F-03 | P2 | DEFERRED | A11y / toolbar roles | `role="toolbar"` стоит на `<header>`; Lighthouse помечает роль как неподходящую для элемента. У `.c-toolbar__center` и `.c-toolbar__trailing` есть `role="group"`, но нет доступных имён. | `shell-spec.md` §9: `role="toolbar"` + `role="group" + aria-label` на зонах; корректная ARIA-семантика. | `index.html:128,140,185`; a11y tree: группы без имени; Lighthouse snapshot: Accessibility 97, `agent-accessibility-tree` = 0, узел `body > div.c-window > header.c-toolbar`. | Перенести `role="toolbar"` на нейтральный `div`/внутренний контейнер или оставить `<header>` без role; добавить `aria-label`/`aria-labelledby` зонам и RU/EN-ключи. |
| F-04 | P2 | DEFERRED | Dark/light contrast | Текст и иконки проходят 4.5:1, но границы/разделители — нет: light `rgba(0,0,0,.08)` на белом даёт 1.20:1; dark `rgba(255,255,255,.1)` на `#1c1c1e` — 1.34:1. | `shell-spec.md` §9: boundaries/icons ≥3:1; проверить light/dark. | `css/shell.css:39-45,114-119`; computed `--separator`; расчёт по фактическим цветам: light 1.20, dark 1.34; текст/иконки: 5.07–16.83, primary 4.70/4.91. | Ввести более сильный shell-separator token (не менять глобальный без проверки) или сделать границу различимой за счёт surface-контраста; проверить оба режима. |
| F-05 | P2 | DEFERRED | Tour / console | После завершения тура (7 шагов) любое событие `resize` вызывает `Uncaught TypeError: Cannot read properties of undefined (reading 'el')` в `_tourRender`. | Тур не должен оставлять активные слушатели/невалидный индекс; console clean. | `js/main.js:9597-9604` (resize → `_tourRender`, `TOUR_STEPS[_tourIdx]`); `js/main.js:9664-9667` (`_tourEnd` не снимает слушатели и не сбрасывает `_tourIdx`); воспроизведено: 7×Next → `window.dispatchEvent(new Event('resize'))` → console error. `main.js` в коммите не менялся, дефект pre-existing. | Guard `if (_tourIdx >= TOUR_STEPS.length) return;` и/или снимать scroll/resize-слушатели в `_tourEnd`, сбрасывать индекс; правка main.js — отдельным bugfix с согласованием ratchet. |
| F-06 | P2 | DEFERRED | Toolbar overflow ≤1180 | На 1180/1100/1024/860 зоны перекрываются: 1180 — focus/export 9.9 px; 1100 — webhooks/export 17.9, focus/export 28; 1024 — trackMgmt/export 23.9, webhooks/export 28, focus/export 28; 860 — 7 перекрытий. `Export` частично уходит под center-кнопки (hit-test в центре Export попадает в webhooks/video). | Phase 1: на 1280 один ряд; overflow ≤1180 — известная зона Phase 2. Не должно быть wrap/потери узлов/горизонтального скролла. | Скриншоты `1100x800-light-selected.png`, `1024x768-light-selected.png`, `860x800-light-selected.png`; измерения в §4; на 1280 перекрытий нет, hit-test всех 16 видимых команд чистый. | Phase 2: `More` + `toolbar-overflow.js`, двигать те же узлы, сначала SAM/freeze/hard, затем data/integration; сохранить autolabel/save/skeleton. |
| F-07 | P2 | DEFERRED | i18n / EN | При `setLang('en')` видимые текстовые подписи переводятся, но legacy icon-only тултипы/aria и часть attr bar остаются русскими: «Режим скелета», «SAM-сегментация», «Заморозить или разморозить», «Фоновая авторазметка», «RTSP-стримы», «Треки», «Плеер видео», «Управление треками», «Focus-режим», attr «авто/аудит/скелет/трекинг/…». | README: RU и EN оба рендерятся; новые строки не хардкодятся; F1. | `window.setLang('en')` возвращает `lang=en`, но `#skeletonModeBtn` aria/tooltip = `Режим скелета (Shift+K)`; скриншот `1280x800-light-en-selected.png` (видимые EN-подписи) и `1280x800-dark-en-tooltip-ru.png` (русский тултип в EN UI). Стартовые теги команд **побайтно SAME** с `9344ef8^`, то есть это pre-existing legacy, не переписанное Phase 1. | Добавить `data-i18n-tooltip`/`data-i18n-aria-label` и RU/EN-ключи для legacy controls; это отдельный i18n-проход, не менять start tags в Phase 2 вслепую. |
| F-08 | P2 | DEFERRED | Contract test | `tests/test_shell_contract.py` проверяет manifest ids/actions, отсутствие дублей id, frozen nodes, `.attr-actions`, primary и 19 записей manifest, но не проверяет зоны toolbar, legacy-aliases на узлах, принадлежность узлов контейнерам, hidden-состояние контекстных команд, точный набор id/action после фазы или отсутствие orphan-команд. | `verification.md` §2: DOM contract, зоны, aliases, no-loss; тест должен ловить перемещение команды в чужой контейнер. | `tests/test_shell_contract.py:101-199`; 12 passed. Независимый old/new diff в этом аудите дал 0 удалённых id/action и 0 добавленных action, но тест такую ошибку не поймал бы. | Добавить парсер DOM/ancestor assertions: `.c-toolbar__leading/center/trailing`, `.toolbar/.sidebar/.sidebar-body/.attr-bar/.tag-chips-bar/.attr-actions`, `#attrBar`/`#tagChipsBar` в `.main` до Phase 4, inspector пуст; сверять полный snapshot id/action. |
| F-09 | P2 | DEFERRED | Evidence/docs | Папка `evidence/2026-11-25-phase1` untracked, README в ней нет; `README.md` pack всё ещё говорит «Implementation status: not started». | `verification.md` §10: evidence под датированной папкой; implementation plan: после фазы обновить evidence. | `git status --short` → только `?? docs/design/apple-pro-shell/evidence/`; в phase1-папке 9 PNG, README отсутствует; baseline-папка содержит README и tracked; `README.md:6` — «not started». | Добавить README (дата, коммит, окружение, viewports, что изменилось, known gaps), решить с владельцем, коммитить ли PNG; обновить статус pack. |

### 2.1. Executor status

| ID | Status | Evidence |
|---|---|---|
| F-01 | DEFERRED | P2; явного «fix now» в отчёте/чате нет; код не менялся. |
| F-02 | DEFERRED | P2; явного «fix now» в отчёте/чате нет; код не менялся. |
| F-03 | DEFERRED | P2; явного «fix now» в отчёте/чате нет; код не менялся. |
| F-04 | DEFERRED | P2; явного «fix now» в отчёте/чате нет; код не менялся. |
| F-05 | DEFERRED | P2; pre-existing; явного «fix now» нет; код не менялся. |
| F-06 | DEFERRED | P2; известная зона Phase 2; явного «fix now» нет; код не менялся. |
| F-07 | DEFERRED | P2; pre-existing legacy i18n; явного «fix now» нет; код не менялся. |
| F-08 | DEFERRED | P2; тестовое покрытие; явного «fix now» нет; код не менялся. |
| F-09 | DEFERRED | P2; evidence/docs; явного «fix now» нет; код не менялся. |


### 2.2. Baseline checks (executor, before code edits)

- `git status --short --branch`: `## V16-Beta`; `?? docs/design/apple-pro-shell/evidence/`.
- `git log -3 --oneline`: `9344ef8`, `1e1df07`, `6927416`.
- `C:\Program Files\Python313\python.exe --version`: Python 3.13.1.
- `pytest -q -m "not slow and not ml"`: **498 passed, 3 skipped** in 66.91s.
- `pytest -q tests/test_shell_contract.py`: **12 passed** in 1.11s.
- `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py`: **18 passed** in 8.22s.
- `ruff check .`: All checks passed.
- `scripts/check_ui_rules.py`: OK; `main_js_lines 12383 / baseline 12421` (-38), `window_globals 516 / 517` (-1), остальные счётчики delta 0.
- `scripts/check_i18n.py`: OK (legacy baseline 0).
- `npm run typecheck:features`: exit 0.

Все baseline-проверки зелёные до изменений. Кодовых изменений нет; поэтому browser-матрица Phase 1 остаётся в силе из §5, повторный прогон не требуется.


---

## 3. Выполненные проверки

| Check ID | Verdict | Evidence |
|---|---|---|
| A1 | PASS | `git show --stat 9344ef8`: только `css/shell.css` (A, 162) и `index.html` (M, +142/−62). `git diff --name-only 9344ef8^ 9344ef8 -- js i18n.js package.json tests ui-*.html style.css css/components.css` — пусто. |
| A2 | PASS | Old/new: ids removed `[]`, added `['i-sidebar','inspector','sidebarToggleBtn','toolbarTitle']`; data-action removed `[]`, added `[]`; 19 toolbar start tags — все **SAME**; duplicate ids 0; новых duplicate data-action нет (26 старых close/zoom-дублей вне toolbar не изменились). |
| A3 | PASS | `check_ui_rules.py`: `main_js_lines 12383 / baseline 12421 / delta -38`; `window_globals 516 / 517 / -1`; emoji/inline/important/patch/raw/cyrillic — delta 0. |
| A4 | PASS | `git status --short`: только `?? docs/design/apple-pro-shell/evidence/`; staged/deleted нет; `ui-*.html` не менялись. |
| A5 | PASS | В `index.html` нет `toolbarMoreGroup`, `c-rail`, `data-shell-mode`, `data-rail-panel`, `data-inspector-open`; `#inspector` пуст и hidden; `#attrBar`/`#tagChipsBar` в `.main`; status bar не удалён; `shell.css` без `@keyframes`/transition. |
| B1 | PASS | DOM: `.c-window > header.c-toolbar.toolbar > .c-toolbar__leading/.c-toolbar__center/.c-toolbar__trailing`; `.c-window > .c-workspace > aside.c-sidebar.sidebar + main.c-content.main#mainContent + aside.c-inspector#inspector`. `#inspector` — zero children, `aria-hidden=true`. |
| B2 | PASS | 19 toolbar-команд; 16 видимых и 3 hidden (`bulkTagBtn`, `fileOpsBtn`, `cancelOpBtn`) на 1280; start tags всех 19 **SAME** с родителем, включая `disabled`, `style="display:none;"`, `data-requires`, `data-expert-only`, `data-i18n*`. |
| B3 | PASS | Aliases: `.toolbar` на header, `.sidebar` на aside, `.sidebar-body` на scroll-контейнере, `.attr-bar` на `#attrBar`, `.tag-chips-bar` на `#tagChipsBar`, `.attr-actions` внутри `#attrBar`. |
| B4 | PASS | `#attrBar` и `#tagChipsBar` остаются в `main.main`; их start tags **SAME**; display-логика принадлежит прежнему `main.js`; tags в `#inspector` ещё нет. |
| B5 | PASS | `#trashToggleBtn`, `#saveIndicator`, `#saveIndicatorText`, `#attrBar`, `#tagChipsBar`, `#pipelineBtn` start tags **SAME**; save-wrap-блок **SAME**; indicator 16×16 в top-right Save; `#trashToggleBtn` один, `#i-trash-lid` один. |
| B6 | PASS | `html.parser` + браузер: duplicate ids 0; div/aside/main/header/section/button открыты/закрыты 525/525, 2/2, 1/1, 1/1, 3/3, 220/220; динамически 552 id, дублей 0. |
| B7 | PASS | В `.c-toolbar` `#pipelineBtn` — единственный `.c-button--primary`; остальные 18 команд не accent-fill; 20-я кнопка — chrome-`#sidebarToggleBtn`. |
| C1 | PASS | `css/shell.css` после удаления комментариев: raw hex `[]`, `!important` `[]`, `transition: all` `[]`, inline style `[]`; `<link>` shell идёт после `style.css` и `css/components.css` (`index.html:10-12`). |
| C2 | PASS | На 1280/1440/1920 toolbar `52px`, один ряд; centerOffset `0`; зоны не перекрываются; toolbar/zones `scrollWidth == clientWidth`; 16 видимых кнопок полностью внутри toolbar, 3 hidden по контракту (нулевой rect ожидаем). Computed `flex-wrap: wrap` — legacy-свойство, но `display:grid` делает его инертным. |
| C3 | PASS | 1280: `doc.scrollWidth=1280`, `clientWidth=1280`; sidebar 248; content `min-width: 0`; inspector `display:none`, ширина 0. То же на 1440/1920/1180/1100/1024/860. |
| C4 | PASS | `.c-toolbar` control 28×28, font 13, radius 6, border transparent, SVG 16×16, `:active` transform `none`; selected/hover — tint; рамок нет. |
| C5 | PASS | Computed: `.c-toolbar` `position: static`, radius 0, shadow none, backdrop none; `.c-sidebar` solid `rgb(35,35,37)`/`rgb(251,251,253)`, backdrop none; `.app` computed `display:flex` (legacy `grid-template-columns:340px 1fr` осталось в style.css, но не применяется); `.main` padding `16px 24px 0` — без двойного. Legacy `.status-bar top:86px` остался — F-02. |
| C6 | FAIL | Токены определены в обеих темах; text/icon contrast 4.66–16.83, primary 4.70/4.91; **separators 1.20 (light) / 1.34 (dark) < 3:1** — F-04. Новые shell-поверхности без glass; legacy `#attrBar`/`#status` ещё с `backdrop-filter: blur(20px)` — Phase 4/5, см. §7. |
| C7 | PASS | Focus mode: `html[data-focus-mode=1]`, sidebar `display:none`/0, workspace `grid-template-columns: 1280px`, content x=0 w=1280, toolbar 52px, doc 1280/1280, canvas scroll 1211/1211; скриншот `1280x800-dark-focus.png`. |
| C8 | PASS | 1280 — чисто. 1180/1100/1024/860 — один ряд, высота 52, нет page scroll, все 19 узлов в DOM; но есть перекрытия (F-06), известная зона Phase 2. На 1024/860 hit-test в центре Export попадает в center-кнопку; Export остаётся частично кликабельным. |
| D1 | PASS | Boot 8011: console — 1 log `[video/capabilities]`, 0 errors; network 82 запроса: все 200/304, failed 0. Скриншоты сняты после reload. |
| D2 | PASS | Upload одного PNG → список 1 строка; выбор строки → `#canvasCard` виден, `#attrBar display:flex`, `#tagChipsBar flex`; tags «Тегов нет — создай первый»; empty после reload — attr/tags hidden. |
| D3 | PASS | Открыты/закрыты: export-меню, tracks, streams, trackMgmt, webhooks, command palette, shortcuts, settings, pipeline modal, tag create; Escape закрывает, фокус возвращается для export/tracks/settings. Full pipeline/autolabel/clear/trash-empty не запускались; video player без видео не открылся. |
| D4 | PASS | `#saveIndicator` 16×16 top-right, children 2, text live region; clean → saved после Save (класс `saved`, затем clean); dirty не воспроизведён — нет box/annotation, см. §6. |
| D5 | PASS | Trash: click → trash view «Корзина пуста», back → list; drag строки на trash → row removed, badge `1`, toast «В корзину: 1 изображение / Отменить»; `Ctrl+Z` вернул строку, badge скрыт. Lid/DOM не менялись; визуальный frame-by-frame не снят. |
| D6 | PASS | 1280 и 1024: tour steps 1–7 отрисованы; spotlight для autolabel/skeleton/save — `y=6,h=40`, внутри viewport; шаги 1–3 видны. После завершения тура + resize — uncaught TypeError (F-05). |
| D7 | FAIL | `window.setStatus('…')` → `#status` виден, opacity 1, но y=154 при toolbar bottom 52; `#statusBar` top 86; скриншот `1280x800-dark-status.png` — F-02. |
| D8 | PASS | Backend/geometry не менялись; runtime: загруженный файл после letterbox — 640×640 RGB, corner `(114,114,114)`, original 1280×800; `data/dataset.db` не мутировался. |
| E1 | PASS | Tab от skip-link: `autolabelBtn` → save → skeleton → sam → hard → clear → async → streams → tracks → video → trackMgmt → webhooks → focus → export → pipeline → sidebar version → author → palette…; disabled `#sidebarToggleBtn`/freeze пропускаются, порядок toolbar → sidebar. Toggle — документированный placeholder до Phase 3. |
| E2 | FAIL | `role=toolbar` на `<header>` (Lighthouse `agent-accessibility-tree`), `role=group` у center/trailing без `aria-label`; статический `#toolbarTitle` — текстовый child toolbar — F-03. |
| E3 | PASS | Все icon-only кнопки toolbar имеют непустые `aria-label` и `data-tooltip`; `title`-атрибутов 0; новые `#sidebarToggleBtn` тоже имеет имя и tooltip. |
| E4 | PASS | Focus ring виден (computed outline accent, ~1.6px в этом прогоне, не удалён); skip-link переводит фокус в `#mainContent`; export/tracks/settings возвращают фокус на trigger после Escape. |
| E5 | PASS | Lighthouse snapshot 1280 dark: Accessibility 97, Best Practices 100, SEO 80, Agentic 0; failed: `target-size` (pre-existing author link), `meta-description` (pre-existing), `agent-accessibility-tree` (header role toolbar — F-03). |
| F1 | FAIL | `setLang('en')` работает; sidebar/visible labels EN; на 1280 текст не обрезан. Но icon-only tooltips/aria и часть attr bar остаются RU — F-07; скриншоты `1280x800-light-en-selected.png`, `1280x800-dark-en-tooltip-ru.png`. |
| F2 | FAIL | Новая `#toolbarTitle` — hardcoded `Dataset Builder`, без `data-i18n`, без JS-обновления, не project title/count — F-01. |
| F3 | PASS | `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0)`; `pytest -q tests/test_i18n_contract.py` в составе 18 passed. |
| G1 | PASS | `pytest -q -m "not slow and not ml"` → **498 passed, 3 skipped** in 70.21s; shell contract **12 passed**; ui/design/i18n **18 passed**; `ruff check .` → All checks passed; `check_i18n` OK; `check_ui_rules` OK (ratchet -1/-38); `npm run typecheck:features` exit 0. Python 3.13.1. |
| G2 | FAIL | 12 тестов покрывают ids/actions/frozen/primary/19 manifest, но не зоны/aliases/ancestors/hidden-состояние/полный snapshot — F-08. |
| G3 | PASS | Сверено: phase1 evidence 9 PNG (1280/1440/1920), baseline 10 PNG + README; phase1 README нет, папка untracked; baseline tracked. Фактические изменения соответствуют §7; процессный gap — F-09. |
| H1 | PASS | Нет More/overflow/rail/inspector-shell/переноса tags; `#inspector` пуст; `#attrBar`/tags в `.main`; status bar на месте; новых анимаций нет. |
| H2 | PASS | Ограничение ≤1180 задокументировано в `implementation-plan.md` (Phase 2) и комментарии `css/shell.css:121-136`; не замаскировано. |
| H3 | PASS | Phase 5/6 (motion, reduced-motion/transparency/contrast, responsive, status bar, attr bar glass) не выдаются за Phase 1; см. §7. |

---

## 4. Измерения

### 4.1. Toolbar по ширинам (light; темы на 1280 также dark)

| Viewport | Toolbar rect | centerOffset | Зоны (x…right) | Overlaps | doc scroll | Visible / hidden |
|---|---|---|---:|---|---|---:|
| 1280×800 | x0 y0 1280×52 | 0.0 | leading 12…303.2; center 311.2…968.8; trailing 1008.9…1268 | 0 (кроме parent-child save-wrap) | 1280 / 1280 | 16 / 3 |
| 1440×900 | x0 y0 1440×52 | 0.0 | leading 12…383.2; center 391.2…1048.8; trailing 1168.9…1428 | 0 | 1440 / 1440 | 16 / 3 |
| 1920×1080 | x0 y0 1920×52 | 0.0 | leading 12…623.2; center 631.2…1288.8; trailing 1648.9…1908 | 0 | 1920 / 1920 | 16 / 3 |
| 1180×800 | x0 y0 1180×52 | 0.0 | leading 12…253.2; center 261.2…918.8; trailing 908.9…1168 | focus/export 9.9 | 1180 / 1180 | 16 / 3 |
| 1100×800 | x0 y0 1100×52 | 0.0 | leading 12…213.2; center 221.2…878.8; trailing 828.9…1088 | webhooks/export 17.9; focus/export 28 | 1100 / 1100 | 16 / 3 |
| 1024×768 | x0 y0 1024×52 | 0.0 | leading 12…175.2; center 183.2…840.8; trailing 752.9…1012 | trackMgmt/export 23.9; webhooks/export 28; focus/export 28 | 1024 / 1024 | 16 / 3 |
| 860×800 | x0 y0 860×52 | 0.0 | leading 12…93.2; center 101.2…758.8; trailing 588.9…848 | 7 overlaps: streams/export 9.9; tracks/export 28; video/export 28; trackMgmt/export 15.6 + pipeline 8.4; webhooks/pipeline 28; focus/pipeline 28 | 860 / 860 | 16 / 3 |

Hidden at all widths: `bulkTagBtn`, `fileOpsBtn`, `cancelOpBtn` (by existing contract). At 1280 hit-test всех 16 видимых кнопок чистый; на 1024/860 hit-test в центре `Export` попадает в center-кнопку (F-06), но `Export` остаётся частично кликабельным.

### 4.2. 19 команд на 1280 (x…right, px)

| # | action | Visible | x…right | Notes |
|---:|---|---|---:|---|
| 1 | `autolabel` | yes | 311.2…452.2 | center |
| 2 | `runFullPipeline` | yes | 1106.4…1268 | trailing, primary |
| 3 | `runAsyncAutolabel` | yes | 748.8…776.8 | center (Phase 2 → More) |
| 4 | `saveAnnotations` | yes | 456.2…484.2 | center, save-wrap |
| 5 | `toggleSkeletonMode` | yes | 501.2…529.2 | center |
| 6 | `toggleSamMode` | yes | 533.2…561.2 | center |
| 7 | `toggleFreezeSelected` | yes | 565.2…593.2 | disabled |
| 8 | `toggleHardCurrent` | yes | 597.2…625.2 | center |
| 9 | `clearBoxes` | yes | 642.2…744.8 | center (Phase 2 → More) |
| 10 | `toggleBulkTagMenu` | no | — | hidden until selection |
| 11 | `toggleFileOpsMenu` | no | — | hidden until selection |
| 12 | `openStreamMgmtModal` | yes | 780.8…808.8 | center |
| 13 | `openTracksModal` | yes | 812.8…840.8 | center |
| 14 | `openVideoPlayerFromCurrent` | yes | 844.8…872.8 | center |
| 15 | `openTrackMgmtModal` | yes | 876.8…904.8 | center |
| 16 | `openWebhooksModal` | yes | 908.8…936.8 | center |
| 17 | `toggleExportMenu` | yes | 1008.9…1102.4 | trailing |
| 18 | `toggleFocusMode` | yes | 940.8…968.8 | center |
| 19 | `cancelActiveOperation` | no | — | hidden until running |

Chrome-узлы (не команды): `#sidebarToggleBtn` 12…40 (disabled placeholder), `#toolbarTitle` 48…?; `#sidebarToggleBtn` не входит в 19.

### 4.3. Computed styles (1280; dark/light)

| Surface | Key computed values |
|---|---|
| `.c-toolbar` | light `rgb(255,255,255)`, dark `rgb(28,28,30)`; `position: static`; `height: 52px`; radius `0`; shadow `none`; backdrop `none`; bottom border 1px `--separator` |
| `.c-workspace` | `display:grid`; 1280: `248px 1032px 0px`; height 748; `overflow:hidden` |
| `.c-sidebar` | 248×748; solid light `rgb(251,251,253)` / dark `rgb(35,35,37)`; backdrop `none`; radius 0; no shadow; padding 24/20 |
| `.c-content` / `.main` | `min-width: 0`; `overflow:hidden`; padding `16px 24px 0`; height 748; width 1032 |
| `.c-inspector` | `display:none`; width 0; `aria-hidden=true`; empty |
| `.status-bar` | `position: sticky`; `top: 86px`; height 0; y=154 on 1280 (F-02) |
| `#attrBar` | still legacy glass: `rgba(28,28,30,.86)` + `blur(20px) saturate(1.8)`, radius 14; Phase 4 debt |
| `#tagChipsBar` | transparent, no backdrop, no shadow |
| `.app` | computed `display:flex`; legacy `grid-template-columns: 340px 1fr` remains declared but inert |

### 4.4. Contrast (actual computed colors)

| Sample | Light | Dark |
|---|---:|---:|
| Toolbar title | 5.07 | 6.61 |
| Toolbar secondary text | 16.83 | 15.63 |
| Toolbar icon (currentColor) | 16.83 | 15.63 |
| Primary text on accent | 4.70 | 4.91 |
| Sidebar h1 | 16.28 | 14.41 |
| Sidebar section label | 4.91 | 6.10 |
| Attr label | 4.66 | 8.16 |
| Attr button text | 15.46 | 19.29 |
| Toolbar/sidebar separator | **1.20** | **1.34** |

Text/icons pass 4.5:1; separators fail 3:1 (F-04). Primary is only ~0.2 above the AA threshold in light.

### 4.5. Theme tokens

Both themes define `--surface-1`, `--surface-2`, `--separator`, `--text-primary`, `--text-secondary`, `--control-sm` 28px, `--font-13` 13px, `--space-1..6`, `--accent`, `--bg-app`, `--fill-1`. Dark values: `#1c1c1e`, `#232325`, `rgba(255,255,255,.1)`, `#f5f5f7`, `#a1a1a6`, `#0a84ff`, `#000000`; light values: `#ffffff`, `#fbfbfd`, `rgba(0,0,0,.08)`, `#1d1d1f`, `#6e6e73`, `#0071e3`, `#f5f5f7`.

---

## 5. Скриншоты

Все пути относительно `docs/design/apple-pro-shell/evidence/2026-11-25-phase1-audit/`. Размеры проверены PIL; каждый файл — viewport, не full page.

| Файл | Что видно |
|---|---|
| `1280x800-light-empty.png` | 1280 light, empty; full-width 52px toolbar, 248 sidebar, hidden inspector, no attr/tags |
| `1280x800-dark-empty.png` | то же, dark |
| `1280x800-light-selected.png` | 1280 light, image selected; attr bar in `.main`, tags line, no inspector |
| `1280x800-dark-selected.png` | то же, dark |
| `1280x800-light-trash.png` | 1280 light, trash view; «Корзина пуста»; toolbar unchanged |
| `1280x800-dark-trash.png` | то же, dark |
| `1440x900-light-selected.png` | 1440 light; один toolbar row; center centered |
| `1440x900-dark-selected.png` | то же, dark |
| `1920x1080-light-selected.png` | 1920 light; один row; широкие зоны |
| `1920x1080-dark-selected.png` | то же, dark |
| `1100x800-light-selected.png` | 1100; focus/export overlap (F-06) |
| `1024x768-light-selected.png` | 1024; trackMgmt/webhooks/focus под export (F-06) |
| `860x800-light-selected.png` | 860; 7 overlaps; title `Data...`, sidebar 248 |
| `1280x800-light-en-selected.png` | EN light; visible labels EN; legacy icon/attr RU (F-07) |
| `1280x800-dark-en-selected.png` | EN dark |
| `1280x800-dark-en-tooltip-ru.png` | EN dark; tooltip «Режим скелета (Shift+K)» по-русски (F-07) |
| `1280x800-dark-focus.png` | focus mode; sidebar hidden, toolbar remains, content full |
| `1280x800-dark-status.png` | status pill at y≈154, over canvas (F-02) |

Каждый screenshot снят в chrome-devtools через `Emulation.setDeviceMetricsOverride`/viewport `WxHx1`; тема переключалась через `data-theme` (фактические токены) и/или emulation. В selected-состоянии внутри canvas виден baseline PNG (тестовое изображение), а не реальный кадр; на геометрию/стили это не влияет.

---

## 6. Что не проверено и почему

- **Full pipeline / autolabel / clear / trash empty** — не запускались: ML/долгие и потенциально разрушительные сценарии; для Phase 1 не требовались. Команды открываются/присутствуют, но фактический запуск — NOT VERIFIED.
- **dirty save** — не воспроизведён: в изолированном инстансе нет annotation/box; изменение `#behaviorSelect` без выделенной рамки не пометило dirty. clean/saved проверены; dirty — NOT VERIFIED.
- **video player с реальным видео** — нет видео-ассета; кнопка не открыла modal. NOT VERIFIED.
- **contextual `bulkTagBtn` / `fileOpsBtn` / `cancelOpBtn`** — не активированы: нет box-выделения/долгой операции; hidden-состояние проверено DOM. NOT VERIFIED по поведению.
- **trash multi-select, Delete/Shift+Delete, keyboard-only drag** — проверен только одиночный drag + `Ctrl+Z`; остальное NOT VERIFIED. Lid-анимация визуально не снята; DOM/символ `#i-trash-lid` не изменены.
- **tag create/apply** — открыт/закрыт modal; создание тега и `aria-pressed`/bulk не проверены. NOT VERIFIED.
- **prefers-reduced-transparency / prefers-contrast** — chrome-devtools MCP не даёт отдельного feature-toggle; shell solid by default, но режимы не эмулировались. NOT VERIFIED; Phase 5.
- **reduced motion** — прогон `prefers-reduced-motion: reduce` выполнен: shell без собственных transition/animation; унаследованный глобальный override даёт `1e-06s`/`transition-property: all`. Полный per-component режим — Phase 5.
- **500-row performance / drag FPS** — не запускался; Phase 5.
- **export formats / golden metadata runtime** — backend не менялся; runtime export не проверялся. NOT VERIFIED.
- **1100/1024/860 в dark и EN** — измерялись/сняты в light; геометрия не зависит от темы, но dark/EN на этих ширинах не сняты.
- **реальный `data/dataset.db`** — только чтение; мутации не выполнялись. Пользовательский сервер 8000 не останавливался.

---

## 7. Долги, не являющиеся дефектами Phase 1

- `#attrBar` и `#status` ещё используют legacy glass (`backdrop-filter: blur(20px)`); это Phase 4/5 (D17, shell-spec §6), не Phase 1.
- Глобальный reduced-motion override `0.001ms !important` остаётся; motion-spec §5 требует per-component — Phase 5.
- Sidebar при 248px переносит `Source` и Images-actions на вторую строку (`css/shell.css:121-136`); это сознательная адаптация до rail/panel, не потеря команд.
- `#sidebarToggleBtn` — disabled placeholder без `data-action`, `aria-controls` нет; комментарий `index.html:130` прямо говорит «Phase 3 wires». До Phase 3 допустимо, дальше — нет.
- `More`, rail, inspector-shell, перенос tags, responsive ≤1180 — Phase 2/3/4/6; в коммите их нет.
- Pre-existing Lighthouse `target-size` (author link) и `meta-description` (SEO) — не Phase 1.
- Pre-existing duplicate `data-action` вне toolbar (close/zoom handlers) — не изменились; toolbar-набор уникален.
- Pre-existing hardcoded RU tooltips/attr labels в EN (F-07) — не переписаны Phase 1; это legacy i18n debt.
- `#toolbarTitle` и status offset — Phase 1 chrome, но не входят в формальные exit criteria; вынесены в P2.

---

## 8. Рекомендация для Phase 2

1. **Начинать Phase 2 можно**: Phase 1 exit criteria на 1280 выполнены, 19 команд не потеряны, start tags не переписаны, primary один, golden contracts/security/DB не тронуты, fast suite/ruff/typecheck/i18n/UI-ratchet зелёные.
2. **Первая задача Phase 2 — F-06**: More + `toolbar-overflow.js`, двигать те же узлы; на 1180/1100/1024/860 убрать перекрытия, сохранить autolabel/save/skeleton и не допустить второго ряда/потери/horizontal scroll.
3. **До Phase 3 закрыть или явно принять**: F-01 (project title/count), F-02 (status offset), F-03 (group labels + header role), F-05 (tour resize guard), F-07 (legacy EN tooltips/attr labels), F-08 (ancestor/alias contract tests), F-09 (evidence README/status).
4. **F-04** (separator contrast) решить на уровне shell-token, не глобального `--separator`, и проверить обе темы.
5. **Не трогать** `#trashToggleBtn`, save-indicator, `#attrBar`/`#tagChipsBar` до Phase 4; не менять `main.js` ради shell-фич; тур-баг F-05 — отдельный маленький bugfix с согласованием ratchet.
6. **Evidence**: добавить README в phase1-папку (commit, env, viewports, light/dark, known gaps) и решить с владельцем, коммитить ли PNG; иначе Phase 2 унаследует ту же неопределённость.

**Phase 2 можно начинать, потому что** коммит `9344ef8` действительно собрал окно, один ряд toolbar и workspace-grid без потери и переписывания 19 команд, без изменений JS/i18n/backend/security, с зелёными контрактными и статическими проверками; найденные дефекты — P2 (title, status offset, a11y-имена/роль, contrast, tour resize, legacy EN, тестовое покрытие, evidence), а не блокеры Phase 2. Первым делом Phase 2 обязан закрыть перекрытия ≤1180, которые сейчас являются известной зоной Phase 2, а не дефектом Phase 1.
