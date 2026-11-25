# Phase 5 audit — 2026-11-26

- **Phase 5 commit:** `3cb9569` — `feat(shell): align motion and accessibility`
  (full `3cb956916fd4e000e96645da7626febcfd31d03d`, 2026-11-26 00:22 +0300).
- **Phase 4 commit (baseline of the diff):** `6c1e844` — `Audit phase 4`
  (parent of Phase 5; the Phase 4 implementation is `37360d3` + `5447623` + `50ece74`).
- **Branch:** `V16-Beta`.
- **git status:** clean tree, 17 untracked entries — the 16 executor PNGs under
  `evidence/2026-11-26-phase5/` (untracked by design) and this audit folder.
  Nothing staged, nothing deleted, nothing checked out.
- **Окружение аудита:** Windows 11, Python 3.13.1 (`C:\Program Files\Python313`),
  Node 24.21, Chrome 158 (headless, `--remote-debugging-port=9222`, отдельный
  профиль `%TEMP%\pdb-audit5-chrome`), app-инстанс `http://127.0.0.1:8015`,
  `DATA_ROOT=%TEMP%\pdb-audit5`, `DB_ENGINE=sqlite`, `PORT=8015` — **копия**
  501-строчного baseline (`%TEMP%\pdb-baseline`, 503 строки, 2 заранее
  удалённых id 501/502). Реальная `data/dataset.db` и MySQL из `.env` не
  открывались на запись.
- **Вердикт: PASS WITH FINDINGS.**
- **Готовность к Phase 6: да**, при условии, что P1-01/P1-02 закрываются
  отдельным маленьким коммитом до или в начале Phase 6 (обе находки
  пре-существующие и не затрагивают responsive-слой; архитектурных блокеров
  нет).

Метод: diff, computed styles, `getAnimations()`, CDP
`Emulation.setEmulatedMedia` / `CSS.forcePseudoState` / `Input.dispatchKeyEvent`,
кадровые интервалы rAF, Lighthouse, скриншоты. Отчёт исполнителя и его PNG как
доказательство не использовались.

---

## 1. Сводка P0/P1/P2

| Уровень | Кол-во | Что |
|---|---|---|
| **P0** | 0 | нет: frozen trash/save цел, глобальный override удалён, data-motion удалён, a11y-trap'ов не добавлено, ни одна команда не потеряна |
| **P1** | 2 | P1-01: 13 видимых русских подписей attr-бара не переводятся в EN (пре-существующая поверхность Phase 4, нарушение AGENTS §4.6 и loophole в `check_i18n.py`); P1-02: `#inspectorMoreBtn` недостижим с клавиатуры — перенесённый P2-01 из аудита Phase 4, Phase 5 его не закрыл |
| **P2** | 10 | perf-гейт pane-тоггла на 4× CPU; отсутствие close-анимации rail-панели/More относительно motion-spec §3; возврат фокуса в legacy-модалках; альфа focus-ring; 400 vs 420 мс в документации; инертные legacy-классы; `role="switch"` без `aria-checked`; transition на `.tag-chip`; нет записи в `changelog.js`; Lighthouse agentic-note |

Все P0-контракты (letterbox 640, нормализованные координаты, export-метаданные,
frozen trash/save, fail-closed security) не затронуты: диф не содержит
`services/`, `routers/`, `models.py`, `security.py`, `config.py`,
`view-transition.js`, `drag-trash.js`, `w2a/*`, `w2b/trash-view.js`.

---

## 2. Находки

| ID | Severity | Area | Finding | Expected | Evidence | Fix sketch |
|---|---|---|---|---|---|---|
| **P1-01** | P1 | i18n / inspector | В EN-локали 13 видимых подписей attr-бара остаются русскими: `трекинг`, `с предыдущим`, `интерполяция`, `из похожего`, `авто`×2, `аудит`, `скелет`, `вектор`, `размытие`, `версии`, `валидация`, `ко всем`. Текст захардкожен в `<span>` без `data-i18n`; переведён только `data-i18n-tooltip`. | «Zero hardcoded user-facing strings in `js/**` or `index.html`» (AGENTS §4.6); DoD «RU/EN» | `index.html:736,738,759,768,…` (напр. `<button id="attrLinkPrevBtn" data-tooltip="С предыдущим" data-i18n-tooltip="attr.linkPrev"><span>с предыдущим</span>`); браузер в EN: `count:13`, `parentId: attrTrackBtn/attrLinkPrevBtn/attrInterpolateBtn/attrSmartCopyBtn/attrPredictBehBtn/attrAuditBehBtn/attrSkeletonPoseBtn/attrDeleteSkelBtn/attrVectorBtn/attrClearBlurBtn/attrVersionsBtn/attrValidateBehBtn/attrApplyAllBtn`; PNG `1280-en-selected.png` | Добавить `data-i18n` на каждый `<span>` + ключи RU/EN (напр. `attr.linkPrev.label`) и, что важнее, закрыть loophole: `scripts/check_i18n.py` должен считать строку покрытой только при `data-i18n` на самом текстовом узле, а не при любом `data-i18n*` на предке. **Пре-существующая (Phase 4), Phase 5 не вводила и не чинила.** |
| **P1-02** | P1 | a11y / More | `#inspectorMoreBtn` (chrome-строка в More) недостижим с клавиатуры: стрелки циклически обходят 8 пунктов `.c-toolbar__more-group` и возвращаются с `focusModeBtn` на `runAsyncAutolabel`, а Tab закрывает меню. | Перенесённый P2-01 аудита Phase 4, явно отнесённый к Phase 5 a11y: «каждая chrome-кнопка достижима» | ArrowDown ×10 → `[clearBoxes, streamsBtn, tracksBtn, videoPlayerBtn, trackMgmtBtn, webhooksBtn, focusModeBtn, runAsyncAutolabel, clearBoxes, streamsBtn]`, `inspectorMoreBtn` ни разу; Tab с первой строки → `menuOpen:false`, фокус уходит на `c-rail__button`. Структура: `#toolbarMoreMenu` = `.c-toolbar__more-group` (8 items) + `.c-toolbar__more-item.c-toolbar__more-chrome` (`#inspectorMoreBtn`, `role=menuitem`) | Включить chrome-строку в roving-список `toolbar-overflow.js` (сейчас обработчик привязан к группе) либо дать ей собственный tab-stop. Влияние ограничено: основной `#inspectorToggleBtn` в тулбаре достижим и имеет `Ctrl+Alt+I`. **Пре-существующая, Phase 5 не трогала `toolbar-overflow.js`.** |
| P2-01 | P2 | perf | Pane-тоггл (grid 248↔52) на 4× CPU даёт p95 33.3–33.4 мс и 2–3 кадра >33.4 мс в 2 из 3 прогонов; idle-пол 16.9 мс. При `transition:none` (reduced) p95 17.0–17.1. | motion-spec §8: p95 ≤16.7, max ≤33.4, 0 кадров >33.4 | §6 ниже; `css/shell.css:250` (`grid-template-columns .18s`), в Phase 5 не менялось | Анимация layout-свойства неизбежно считает layout на каждый кадр — либо принять (структурный переход разрешён motion-spec §4.2), либо снять переход на 4× / измерить с трейсом на реальном GPU. В отчёте исполнителя этого сценария нет вовсе (только scroll+drag из `perf-m4.mjs`). |
| P2-02 | P2 | motion | У rail-панели и More синхронизированная close-анимация отсутствует (владелец убирает узел из layout сразу). | motion-spec §3: «Rail panel close | close | opacity + 2px, 80–120 ms»; «Menu close» | README исполнителя §9.1; `workspace-shell.js:275` `closePanel`, `toolbar-overflow.js` | Задокументировано как limitation; нужен отложенный `hidden`/`display` на 80–120 мс в Phase 3/2 модулях. |
| P2-03 | P2 | a11y / focus | Escape в legacy-модалке (проверено на `#settingsModal`) закрывает её, но фокус уходит в `body`, а не на `#settingsBtn`. | verification.md §8 «focus returns» | `document.activeElement` = `""` (body) после Escape; `keyboard.js:160` → `window.closeSettings()` без `returnFocus`; `js/ui.js:97-101` возвращает фокус только если он передан | Передавать триггер в `closeSettings()`/`closeModal()` через тот же `returnFocus`, что у нового `modal.js`. **Пре-существующая (legacy ui.js), Phase 5 не касалась.** |
| P2-04 | P2 | a11y / focus ring | Focus-ring — `2px solid rgba(10,132,255,0.5)` (light) / `.7` (dark), offset 2px. Структурно совпадает с AGENTS §4.4/§8, но на белом контраст кольца ≈1.8:1 (<3:1 WCAG 2.4.11 для focus appearance). | «Focus ring visible: 2px accent, 2px offset» + WCAG 2.2 AA 2.4.11 | `style.css:221-242`; измерено на `.c-rail__button`: `outline rgba(10,132,255,0.7) solid 2px; offset 2px` (dark) | Поднять альфу до непрозрачного акцента (light) — один токен; решение владельца, т.к. меняет вид всего приложения. **Пре-существующая.** |
| P2-05 | P2 | docs/code | `indicatorSaved` = **400 мс**, а `verification.md §5` и `motion-spec §3` обещают **420 мс**. | Одно число в трёх местах | `style.css:489`; в диффе строка не менялась | Привести документы к 400 мс (код frozen) или наоборот — отдельным решением. **Пре-существующая.** |
| P2-06 | P2 | dead code | `main.js`/`canvas.js` продолжают навешивать классы удалённой анимации (`just-updated`, `just-unflagged`, `img-fade-in`, `skeleton-pop`, `batch-processed`, `settling`/`box-enter`) и проверять `row-leaving`. Визуального эффекта нет (CSS-правила удалены), но это мёртвый код. | CSS без анимации + мёртвые переключатели = долг | `js/main.js:2977-2980,5320-5322,5838,7852-7854,8131`; `js/canvas.js:478-496`; grep `.draw-dot` = 0 | Удалить переключатели в Phase 7 (main.js только уменьшается). Исполнитель это задокументировал (§9.1 item 5). |
| P2-07 | P2 | a11y | `.c-switch__input` имеет `role="switch"` и нативный `checked`, но `aria-checked` не выставлен. Состояние экспонируется нативным чекбоксом (Lighthouse a11y 100), однако ARIA-контракт `switch` требует `aria-checked`. | Явное состояние | `read-switch.js` → `{role:"switch", ariaChecked:null, checked:true}` | Выставлять `aria-checked` в `components.js`/`updateSwitch` либо убрать `role="switch"` и оставить `role="checkbox"`. |
| P2-08 | P2 | motion/data | `.tag-chip` сохраняет `transition: background-color/color/border-color/opacity 120ms`. | motion-spec §3 «Tags toggle | none»; §5 «colour/opacity state changes remain» | `style.css:1192-1193` (не менялось); computed на чипе: `transition-property background-color, color, border-color, opacity; 0.12s` | Оставить (это tint состояния, а не движение) либо задокументировать исключение в motion-spec. Требует решения владельца. |
| P2-09 | P2 | process | Нет записи в `js/changelog.js` для user-visible изменения (motion/a11y). | AGENTS §8: RU+EN строка + `current:true` | `git show --stat 3cb9569` — `js/changelog.js` отсутствует; README §9.1 item 6 (deferred) | Добавить в тот же doc-pass, что и DESIGN/motion-spec. |
| P2-10 | P2 | tooling | Lighthouse «agentic-browsing» 0: `<header role="toolbar">` имеет aria-label **и** текстовое содержимое («Accessibility tree is not well-formed»); SEO 75 — нет `meta-description` (для self-hosted приложения не важно). | — | Lighthouse snapshot: a11y 100, best-practices 100, SEO 75, agentic 0 | Информационно; к Phase 6 отношения не имеет (приложение не индексируется). |

---

## 3. Проверки A–G

### A. Scope

| Check | Verdict | Evidence |
|---|---|---|
| A1 Только ожидаемые файлы; `main.js` не вырос; нет новых `window.*` | **PASS** | diff: `style.css +147/−162`, `css/components.css +58/−16`, `css/shell.css +34/−0`, `index.html +3/−3`, `i18n.js +6/−0`, `js/canvas.js +0/−25`, `js/main.js +6/−44`, `tests/test_shell_contract.py +257/−0`, README. `main.js`: 12 383 → 12 345 (baseline 12 421); `check_ui_rules` window-globals 516/517 (−1). `git diff | Select-String '^\+.*window\.'` = 0 |
| A2 Нет Phase 6/7 (responsive/status bar не начаты) | **PASS** | `index.html` изменён только на 3 атрибута `role`/`aria-label` у существующих div'ов; `#statusBar` на месте (`index.html:571`); `workspace-shell.js`/`toolbar-overflow.js`/`inspector-shell.js` в диффе отсутствуют; медиа-запросы ширины не менялись |
| A3 Нет новых команд/id; поведение не изменено | **PASS** | новых `id=` в `index.html` = 0; новых `data-action` = 0; `test_shell_contract.py` 85/85; единственное намеренное изменение поведения — снятие FLIP (`renderImageList({flip})` → `{force}`), мёртвый параметр `highlightIds` удалён, вызовов не было (grep = 0) |

### B. Reduced motion

| Check | Verdict | Evidence |
|---|---|---|
| B1 Глобальный `0.001ms !important` удалён, per-component остался | **PASS** | `style.css` не содержит `0.001ms` (grep = 0); новый блок `style.css:4049-4114`, `components.css:927-976`, `shell.css:225,287,402`; `!important` в CSS нет ни на одном `animation`/`transition` (grep = 0). `!important` всего 64 (было 78) |
| B2 Pane: 180ms emphasized; reduced instant | **PASS** | computed `.c-workspace` = `grid-template-columns 0.18s cubic-bezier(0.2,0,0,1)`; reduced = `transition-property:none, 0s` (`shell.css:287-289`) |
| B3 Rail panel/More: 120ms opacity+2px; reduced opacity only | **PASS** | rail: `rail-panel-in` 120 ms, `translateX(-2px)` from-keyframe, `role=dialog aria-modal=false`; reduced: `rail-panel-in-fade`, **80 ms**, `transform:none`. More: transition `opacity 0.12s, transform 0.12s` ease-out, computed `translateY(-2px)`; reduced: `transition-property:opacity`, 0.12 s, `transform:none` |
| B4 Меню (.sort-menu/.custom-select/.color-picker/.model-actions/.bulk-bar) 2px fade 120ms; reduced fade без scale | **PASS** | `@keyframes menuMaterialize` = `translateY(-2px)→0`, без `scale()`; 7 потребителей переведены на `var(--dur-fast) var(--ease-out)`; reduced → `menuFadeIn` 80 ms. Popover: `c-popover-in` 180 ms `translateY(-2px)`, reduced → `c-fade-in` 120 ms, `transform:none`, keyframes `[opacity:0→1]` |
| B5 Modal/sheet/popover/toast: reduced fade без scale; sheet trap | **PASS (modal/popover/toast), CSS-only для sheet** | `.c-modal`: normal `transform, opacity 0.18s`; reduced `opacity 0.12s`, `transform:none`; legacy `.modal` reduced = `modalFadeIn` 80 ms; `.c-toast` reduced = `c-fade-in`, exit only opacity. **`c-sheet` в рантайме не создаётся** (`createSheet` экспортируется, вызовов нет) — trap листа проверен только кодом/тестом (§7) |
| B6 Switch: emphasized, без spring/overshoot; reduced instant | **PASS** | `.c-switch__thumb` = `transform 0.18s cubic-bezier(0.2,0,0,1)`; `--ease-spring` в `components.css` ровно 1 раз — frozen trash lid (тест `test_spring_curve_is_only_the_frozen_trash_lid`); Space переключает (`checked:true`), thumb `translateX(13.26→14)`; reduced: `transition-property:none` |
| B7 Save: saved pulse 420/400 ms сохранён; dirty-loop удалён; reduced none | **PASS** | dirty: `animation-name:none`, фон `rgb(255,159,10)`, `aria-label`/`#saveIndicatorText` = «Есть несохранённые изменения»; saved: `indicatorSaved`, **400 ms**, `iterations:1`, затем класс снимается; reduced: saved `animation:none` |
| B8 Trash lid: существующее вращение; reduced 2px; crossfade; не изменено | **PASS** | normal `is-lid-open` → `rotate(-45deg)` (`matrix(0.707,-0.707,0.707,0.707)`), `0.18s cubic-bezier(.34,1.56,.64,1)`; reduced → `translateY(-2px)`, `transition-property:none`; drag-тест: ghost/ld/hot/toast/Undo работают (expanded и rail); `::view-transition-*` reduced = `animation:none`. frozen-тест зелёный |
| B9 Data: rows/boxes/tags/badges/skeleton без анимации; draw-dot нет; FLIP off | **PASS** | row/box/tag/badge: `animation-name:none` (normal и reduced), `rowAnim=0, tagAnim=0`; `.draw-dot` в DOM = 0 и в CSS отсутствует; `flashDrawDot` удалён; `renderImageList` без captureRects/FLIP/`row-entering`/200 ms ghost; `test_data_motion_classes_have_no_animation_left` и `test_rows_do_not_flip_or_slide` зелёные |
| B10 Нет travel на hover/press; press = tint | **PASS** | forced `:active` на `#pipelineBtn`: `transform:none`, `filter:brightness(0.96)`; rail button active: `transform:none`, фон `--fill-2`; inspector close hover: `transform:none`; ни blur/z/bounce в шелл-правилах |
| B11 Спиннеры/прогресс только для реальной операции | **PASS** | `infinite` остались: `c-spin` (busy), `trainingPulse` (только при `isTraining`, `main.js:7674`), `spin`×2 (загрузка), `pipelineSpin` (running) — соответствуют списку исключений motion-spec |

### C. Reduced transparency / contrast

| Check | Verdict | Evidence |
|---|---|---|
| C1 shell/меню solid, `backdrop-filter` none | **PASS** | `prefers-reduced-transparency: reduce` через CDP: `toolbar/sidebar/inspector/more` → `backdrop-filter:none`, фон `--surface-2`/`--surface-1`; `.c-modal`/`.modal-backdrop`/`.c-popover`/`.c-sheet`/`.c-toast`/`.c-drag-ghost` (dummy-узлы с реальными классами) → `backdrop-filter:none`, `rgb(28,28,30)`; scrim сохраняет `--modal-backdrop`; tooltip остаётся инвертированным, теряет только blur |
| C2 contrast: усиленные сепараторы light/dark, только токены | **PASS** | light: `--separator .28`, `--separator-strong .42`, `--hairline` → `.28`; dark: `.32`/`.48`; рамки toolbar/sidebar/inspector читают токен; в блоке нет raw hex |
| C3 Light/dark contrast pass | **PASS** | light: title 5.07, secondary 16.83, primary-label 4.70, row 15.46, inspector title 4.91, rail icon 4.91; dark: 6.61 / 15.63 / 4.91 / 19.29 / 6.10 / 6.10. Lighthouse a11y **100** (dark). `#saveIndicatorText` — `sr-only` (1×1, clip), его низкий ratio не является дефектом |
| C4 Focus ring 2px accent / 2px offset | **PASS** | computed на `.c-rail__button` при реальном Tab: `outline rgba(10,132,255,.7) solid 2px; outline-offset 2px` (кольцо видно на всех скриншотах) |

### D. A11y

| Check | Verdict | Evidence |
|---|---|---|
| D1 Toolbar groups названы; role=toolbar/groups корректны | **PASS** | `<header role="toolbar" aria-label="Панель инструментов разметки">`; `.c-toolbar__leading/center/trailing` = `role=group` + `aria-label` + `data-i18n-aria-label` (`index.html:133,144,175`); EN: «Sidebar and project» / «Annotation tools» / «Actions and export» |
| D2 aria-expanded/controls синхронны | **PASS** | rail: `expanded` true только у открытой панели; sidebar toggle: `projectSidebar`/`true` в expanded, `brandPanel`/`false` при `<1100`; inspector toggle: `inspector`/`true`; More: `false` при Escape, `true` при открытии |
| D3 Rail panel: role=dialog non-modal, Escape, возврат фокуса, без trap | **PASS** | `role=dialog`, `aria-modal=false`, `aria-labelledby=sectionProjects`; фокус входит в первый контрол; 6×Tab выходят из панели (нет trap); Escape → панель закрыта, `document.activeElement === trigger`, `aria-expanded=false`, `role` снят |
| D4 Sheet/alert trap; inspector overlay trap; лишних trap нет | **PASS (modal + overlay), sheet не в рантайме** | settings modal: 40 Tab — 0 выходов; inspector overlay (1024, с выбранной рамкой, 21 focusable): 20 Tab — 0 выходов, `prevented:0`, фокус реально ходит по контролам; wide-inspector (1280): Tab с последнего контрола выходит из панели (`skip-link`) — trap не «протекает» в колонку; пустое состояние overlay = один focusable (close) — Tab циклится на нём законно |
| D5 Icon-only controls названы; не title-only | **PASS** | 36 видимых кнопок (toolbar+rail+inspector+More rows): `missingName:[]`, `titleOnly:[]`, `noTooltip:[]` |
| D6 Targets ≥24 (шелл ≥28) | **PASS** | `<24px` в шелле = 0; rail/toolbar/close = 28×28 |
| D7 Keyboard-only: tab/arrow/Escape, возврат фокуса, нет потери | **PASS with P2-03/P1-02** | строки: ArrowDown 1→2, End→последняя отрисованная, Home→первая отрисованная, Enter выбирает; More: Escape закрывает и возвращает фокус на `#toolbarMoreBtn`; rail: Escape + возврат на rail-кнопку; overlay: Escape → `data-inspector-overlay=0`, `document.activeElement === #inspectorToggleBtn`, `aria-expanded=false` (широкое состояние сохранено); legacy-модалка: Escape закрывает, **фокус в body** (P2-03); chrome-строка More недостижима (P1-02) |
| D8 RU/EN новые подписи; i18n-гейты зелёные | **PASS for Phase 5 labels** | 3 новых ключа есть в RU и EN (`i18n.js:362-364, 2319-2321`), EN рендерится; `check_i18n.py` OK (baseline 0); `test_i18n_contract` 18/18. **Отдельно:** 13 старых подписей не переводятся (P1-01) |

### E. Регрессии Phase 1–4

| Check | Verdict | Evidence |
|---|---|---|
| E1 Toolbar 19 команд/More; rail/panels; inspector/tags; trash/save | **PASS** | 19 записей манифеста: 16 видимы, 3 (`bulkTagBtn`, `fileOpsBtn`, `cancelOpBtn`) контекстные по дизайну; More = 8 команд (`runAsyncAutolabel`, `clearBoxes`, `openStreamMgmtModal`, `openTracksModal`, `openVideoPlayerFromCurrent`, `openTrackMgmtModal`, `openWebhooksModal`, `toggleFocusMode`), `autolabel`/`skeleton`/`save` в More отсутствуют; 0 дублей id в документе; ровно 1 `.c-button--primary`; `#trashToggleBtn`/`#saveIndicator`/`#attrBar`/`#tagChipsBar` по 1; `#attrBar`/`#tagChipsBar` внутри `#inspector`; drag→trash→toast→Undo работает в expanded и в rail (row исчезает, «Moved to trash: 1 image · Undo», Undo возвращает строку; в БД остались только 2 заранее удалённых id 501/502); save: dirty→saved→clean |
| E2 Layout 1280/1440/1920, light/dark; без обрезки | **PASS** | 1280/1440/1920 × light/dark: 1 ряд тулбара (3 зоны на одном `top`), нет `hscroll`, нет обрезанных кнопок (`clipped:[]`), инспектор на месте; 1024: forced rail, инспектор-overlay 300px, нет hscroll; 1100: последняя ширина с колонкой 300px (принято в Phase 4, 260px — Phase 6) |
| E3 Console чистый; без failed requests | **PASS** | 1 сообщение `[video/capabilities] [object Object]` (log, не ошибка); 98 запросов, 0 не-2xx/3xx |

### F. Performance — см. §6

| Check | Verdict | Evidence |
|---|---|---|
| F1 `perf-m4`-метод на изолированном 500-row инстансе | **PASS (выполнено)** | свой harness по тому же методу (untraced rAF, 4× CPU, 1280×1024, 501 строка) — §6 |
| F2 Gate p95 ≤16.7 / max ≤33.4 / 0 >33.4, или floor+delta | **FAIL для pane-тоггла, PASS для menu/rail/inspector/drag** | §6 |
| F3 Нет jank на pane/rail/menu/drag | **PASS with P2-01** | menu p95 16.8, rail (2-й/3-й прогон) 17.0–17.1, inspector 16.8–17.0, drag 16.9 |

### G. Tests/i18n/долги

| Check | Verdict | Evidence |
|---|---|---|
| G1 Статические тесты на 0.001ms, reduced/transparency/contrast, switch, data | **PASS** | 11 новых тестов в `tests/test_shell_contract.py` (+257 строк): `test_reduced_motion_is_per_component_not_a_global_override`, `test_reduced_transparency_*`, `test_increased_contrast_*`, `test_switch_thumb_uses_emphasized_curve_not_a_spring`, `test_spring_curve_is_only_the_frozen_trash_lid`, `test_data_motion_classes_have_no_animation_left`, `test_draw_dot_is_removed_from_canvas_and_css`, `test_rows_do_not_flip_or_slide`, `test_menu_materialize_is_a_two_pixel_fade_not_a_scale`, `test_panes_and_menus_use_the_spec_durations`, `test_reduced_motion_keeps_fades_and_drops_travel`, `test_toolbar_zones_are_labelled_groups` |
| G2 Все гейты | **PASS** | см. §5.1 |
| G3 main.js/window/долг; evidence README | **PASS** | `main_js_lines 12345/12421`, `window_globals 516/517`, `important_css 64/78`, остальные счётчики без роста; README исполнителя существует и совпадает с фактами (571 passed, 85 passed, 18 passed, числа долга) |

---

## 4. Motion-таблица normal/reduced (измерено)

| Поверхность | Normal (computed / getAnimations) | Reduced | Исключение |
|---|---|---|---|
| Sidebar↔rail, inspector | `.c-workspace` `grid-template-columns 0.18s cubic-bezier(.2,0,0,1)` | `transition:none` | структурный переход разрешён §4.2 |
| Rail panel open | `rail-panel-in` 120 ms, `translateX(-2px)→0`, `role=dialog` | `rail-panel-in-fade` **80 ms**, `transform:none` | — |
| Rail panel close | мгновенно (узел убирается из layout) | мгновенно | **отклонение от §3 (P2-02)** |
| Toolbar More | `opacity, transform` 0.12 s ease-out, `translateY(-2px)` | `opacity` 0.12 s linear, `transform:none` | — |
| Legacy menus | `menuMaterialize` 120 ms, `translateY(-2px)`, без scale | `menuFadeIn` 80 ms | — |
| Popover | `c-popover-in` 180 ms, `translateY(-2px)` | `c-fade-in` 120 ms, `transform:none` | — |
| Modal | `transform, opacity` 0.18 s (scale .98→1) | `opacity` 0.12 s, `transform:none`; legacy `.modal` — `modalFadeIn` 80 ms | — |
| Toast | (компонент) | `c-fade-in`; exit — только opacity, `transform:none` | — |
| Switch | thumb `transform 0.18 s` emphasized, track tint 120 ms | `transition:none`, состояние мгновенное | — |
| Press (toolbar/rail/inspector/primary) | `transform:none`, тинт / `brightness(.96)` | то же | — |
| Rows / boxes / tags / badges / skeleton | `animation-name:none` у всех | `none` | — |
| Draw dot | отсутствует в CSS и DOM | — | удалён |
| Dirty save | цвет `rgb(255,159,10)`, `animation:none` | то же | — |
| Saved pulse | `indicatorSaved` 400 ms ×1 | `animation:none` | frozen save (P2-05 docs) |
| Trash lid | `rotate(-45deg)`, `0.18 s cubic-bezier(.34,1.56,.64,1)` | `translateY(-2px)`, transition none | frozen |
| Trash view change | view transition (frozen) | `::view-transition-* { animation:none }` | frozen |
| Drag ghost / drop | 1:1, tilt+scale (`matrix(1.02, ±0.003…)`) | existing | frozen |
| Spinners / pipeline | `c-spin`, `spin`, `pipelineSpin` | работают (реальная операция) | исключение |
| Training pulse | `1.6 s infinite` только при `isTraining` | `none` (`.icon-btn.training-pulse::after`) | реальный процесс |

---

## 5. Измерения / эмуляции / скриншоты

### 5.1. Гейты (фактический вывод)

```text
$PY -m pytest -q -m "not slow and not ml"          571 passed, 3 skipped in 77.41s
$PY -m pytest -q tests/test_shell_contract.py       85 passed in 2.08s
$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                                    18 passed in 6.75s
$PY -m ruff check .                                 All checks passed!
$PY scripts/check_ui_rules.py
  emoji 0/0 | inline_css 300/300 | important_css 64/78 | patch_tags 267/267
  raw_hex_css 79/79 | cyrillic_html 0/0 | window_globals 516/517 | main_js_lines 12345/12421
  OK: no UI debt regression.
$PY scripts/check_i18n.py                           OK: no new untranslated strings (baseline: 0)
npm run typecheck:features                          tsc --noEmit, exit 0
```

### 5.2. Эмуляции

- `Emulation.setEmulatedMedia` `prefers-reduced-motion: reduce` →
  `matchMedia(...).matches === true`, все computed в §4.
- `prefers-reduced-transparency: reduce` → `true`; solid shell/меню (§C1).
  Playwright/`chrome-devtools.emulate` этой фичи не умеют — использован
  прямой CDP.
- `prefers-contrast: more` → `true`; токены `0.28/0.42` (light),
  `0.32/0.48` (dark).
- `CSS.forcePseudoState` — `:active`/`:hover`/`:focus-visible` на
  `#pipelineBtn`, rail-, inspector-кнопках; `transform` везде `none`.
- `Input.dispatchKeyEvent` — Tab/Arrow/End/Home/Enter/Space/Escape
  (реальные DOM-события, подтверждены логгером на `document`).

### 5.3. Скриншоты (мои, независимые от PNG исполнителя)

| Файл | Что показывает |
|---|---|
| `1280-dark-selected.png` | 1280, dark, выбрана рамка, инспектор + теги, 1 ряд тулбара |
| `1280-light-selected.png` | 1280, light, то же |
| `1440-dark-selected.png`, `1440-light-selected.png` | 1440, dark/light |
| `1920-dark-selected.png`, `1920-light-selected.png` | 1920, dark/light |
| `1280-en-selected.png` | EN: зоны тулбара переведены; 13 подписей attr-бара — нет (P1-01) |
| `1280-dark-more-menu.png` | More: 8 команд, focus-ring, `aria-expanded=true` |
| `1280-dark-rail-projects.png` | rail + плавающая панель Projects (`role=dialog`) |
| `1280-dark-reduced-transparency.png` | solid shell, `backdrop-filter:none` |
| `1280-dark-contrast-more.png` | усиленные сепараторы (`--separator .32`) |
| `1024-dark-inspector-overlay.png` | 1024: forced rail + inspector overlay 300px + scrim |

---

## 6. Perf

Метод тот же, что в `tests/e2e/perf-m4.mjs` (untraced, rAF-дельты,
`Page.addScriptToEvaluateOnNewDocument` не нужен), изолированный инстанс
`127.0.0.1:8015`, 501 строка, 1280×1024, 4× CPU, headless Chrome 158.

```text
idle                    p50 16.7  p95 17.0  max 17.4  >33.4 0  n=119
idle 4x                 p50 16.7  p95 16.9  max 17.1  >33.4 0  n=119

pane 1                  p50 16.7  p95 33.3  max 33.4  >33.4 0  n=44
pane 2                  p50 16.7  p95 33.3  max 33.4  >33.4 2  n=89
pane 3                  p50 16.7  p95 33.3  max 50.1  >33.4 3  n=131

rail panel 1            p50 16.6  p95 17.0  max 83.3  >33.4 4  n=307
rail panel 2            p50 16.7  p95 17.1  max 33.3  >33.4 0  n=259
rail panel 3            p50 16.7  p95 17.0  max 17.2  >33.4 0  n=51

more 1/2/3              p95 16.8 / 16.8 / 17.0   >33.4 0
inspector 1/2/3         p95 16.9 / 16.8 / 17.0   >33.4 0 / 1 (33.7) / 0
drag                    p50 16.6  p95 16.9  max 17.2  >33.4 0  n=79

# изоляция причины: тот же pane-тоггл, transition vs none
pane normal 4x  #1      p95 33.4  max 66.6  >33.4 2  (grid-template-columns 0.18s)
pane normal 4x  #2      p95 33.3  max 33.4  >33.4 0
pane normal 4x  #3      p95 33.4  max 34.1  >33.4 3
pane reduced 4x #1      p95 17.1  max 66.9  >33.4 2  (transition: none 0s)
pane reduced 4x #2      p95 17.0  max 33.2  >33.4 0
pane reduced 4x #3      p95 16.9  max 33.4  >33.4 0
```

Чтение:

- **Floor** этого окружения — 16.9 мс p95 на 4× (числовой гейт 16.7 ниже
  каденса; исполнитель это уже отметил).
- **Pane-тоггл** стабильно даёт p95 33.3–33.4 при включённом переходе и 17.0
  без него. То есть это цена анимации `grid-template-columns` (layout на
  каждый кадр), а не случайный stall; одиночные 66–83 мс — Windows-планировщик,
  они есть и в reduced-прогоне.
- **Menu/rail(2,3)/inspector/drag** — на полу, gate зелёный. Первый прогон rail
  (83.3 мс, 4 кадра) — стоимость первого открытия панели (рендер живого списка),
  повторные чистые.
- Переход pane не менялся в Phase 5 (`css/shell.css:250`, до коммита то же), т.е.
  это **не регрессия Phase 5**, но заявленный в `motion-spec §8` гейт для
  сценария, который Phase 5 обязан проверять, в отчёте исполнителя отсутствует
  (там только `perf-m4` scroll+drag) — P2-01.

---

## 7. Не проверено и почему

| Что | Почему | Статус |
|---|---|---|
| Sheet (`c-sheet`) в рантайме: trap, reduced-fade | `createSheet` экспортируется из `js/components/index.js`, но ни один feature его не вызывает — в этом билде листа нет | NOT VERIFIED (runtime); CSS + тест подтверждают правила |
| Точные тайминги/плавность «на глаз» (slow-motion запись) | В headless-браузере внутри одного `evaluate` кадры не производятся (проверено: `requestAnimationFrame` замирает) — тайминги снимались метаданными `getAnimations()` + computed, а не покадрово | NOT VERIFIED (визуальная плавность); длительности/кривые подтверждены |
| Multi-select drag, `Delete` на строке, `Shift+Delete`, `Ctrl+Z` после permanent | Прогнан только одиночный drag→Undo (frozen-модуль не менялся, `test_frozen_modules_are_unchanged` зелёный); permanent-delete намеренно не выполнялся | NOT VERIFIED (не запускалось) |
| Рисование рамки и отсутствие draw-dot «в бою» | Интерактивное рисование не выполнялось (не хотел плодить аннотации); `flashDrawDot` удалён из кода, `.draw-dot` отсутствует в CSS и в DOM | PARTIAL (код + DOM + тест) |
| Tag toggle (анимация чипа) | В сиде 0 тегов (`tags` = 0), чипов для клика нет; правило проверено computed-стилем и тестом | PARTIAL |
| `prefers-contrast`/`reduced-transparency` на реальной ОС | Эмуляция CDP, не системная настройка | PARTIAL |
| `forced-colors: active` (Windows High Contrast) | Не входит в Phase 5 exit criteria | NOT VERIFIED |
| Реальный GPU-трейс | Headless software rendering; floor задокументирован | NOT VERIFIED |
| `axe` отдельным прогоном | Использован Lighthouse a11y (100) | PARTIAL |
| Android/coarse pointer | Десктоп-only правило | NOT VERIFIED |

---

## 8. Долги, не блокирующие Phase 6

1. P1-01 — i18n attr-бара + loophole в `check_i18n.py` (маленький, но обязательный фикс).
2. P1-02 — chrome-строка More в roving-порядок (`toolbar-overflow.js`).
3. P2-01 — pane-переход на 4×: принять как цену структурной анимации или
   измерить на GPU и записать в motion-spec.
4. P2-02 — close-анимации rail-панели/More (Phase 3/2 модули).
5. P2-03 — возврат фокуса в legacy-модалках (ui.js / keyboard.js).
6. P2-04 — непрозрачный focus-ring (решение владельца, меняет вид всего UI).
7. P2-05..P2-10 — доки/мёртвый код/`role=switch`/changelog/Lighthouse — Phase 7 pass.

---

## 9. Рекомендация

**Phase 5 выполнен по плану и в объёме:** все 9 задач §7 implementation-plan
реализованы, exit criteria (reduced motion, reduced transparency, contrast,
keyboard pass, отсутствие data-motion и blur/z/bounce) подтверждены
измерениями; frozen trash/save, команды, layout Phase 1–4 не сломаны; все
обязательные гейты зелёные; долг по `!important`, `main.js` и `window.*`
уменьшился.

**Вердикт: PASS WITH FINDINGS.** Два P1 — оба пре-существующие и оба лежат вне
файлов, которые Phase 5 имел право менять; ни один не является следствием
этого коммита. **Phase 6 можно начинать**, но:

1. до первого коммита Phase 6 закрыть P1-01 и P1-02 (это ~2 небольшие правки:
   `data-i18n` на 13 `<span>` + ключи, и включение chrome-строки в roving);
2. P2-01 внести в perf-заметку Phase 6, чтобы повторный замер responsive-слоя
   сравнивался с теми же 16.9/33.3 мс;
3. P2-05/P2-06/P2-09 отдать в Phase 7 (docs + `main.js` cleanup + changelog),
   как и планировалось.

---

### Приложение: как воспроизвести

```powershell
$d = "$env:TEMP\pdb-audit5"; if (Test-Path $d) { Remove-Item $d -Recurse -Force }
Copy-Item "$env:TEMP\pdb-baseline" $d -Recurse
$env:DATA_ROOT=$d; $env:DB_ENGINE="sqlite"; $env:PORT="8015"; $env:DEBUG="0"
& "C:\Program Files\Python313\python.exe" run.py          # http://127.0.0.1:8015
# Chrome с CDP:
& "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" --headless=new `
  --remote-debugging-port=9222 --user-data-dir="$env:TEMP\pdb-audit5-chrome" `
  --window-size=1440,900 http://127.0.0.1:8015/
# затем CDP: Emulation.setEmulatedMedia / CSS.forcePseudoState /
# Input.dispatchKeyEvent и чтение getComputedStyle + getAnimations()
```

Скрипты-обвязки (CDP-клиент, пробники, perf-harness, drag-тест) лежали в
`%TEMP%\pdb-audit5-tools` и в репозиторий не добавлялись — в коммит попадает
только этот `AUDIT.md` и PNG.

---

## 10. Fix pass — статусы находок (2026-11-26)

Коммит: **`79cad44` — `fix(shell): address phase 5 audit findings`**
(4 файла: `index.html`, `i18n.js`, `js/features/toolbar-overflow.js`,
`tests/test_shell_contract.py`; `+115/−16`).

Вердикт и таблица §2 выше описывают **аудированный** коммит `3cb9569`; ниже —
только статусы и доказательства после исправления. Находки не переписаны.

Открытых P0 не было. По правилам этой сессии исправлялись **только P0/P1**;
P2 не трогались (явного «fix now» не было).

| ID | Status | Изменение | Файлы | Тест / evidence |
|---|---|---|---|---|
| P1-01 | **FIXED** | 13 видимых подписей attr-бара получили `data-i18n`; 12 новых ключей (`attr.*.label`; `attr.auto.label` обслуживает два чипа) с RU и EN значениями. RU-текст оставлен байт-в-байт прежним (строчные), поэтому русская локаль визуально не изменилась. | `index.html:735-737,746-750,759,768-770`; `i18n.js:389-401` (RU), `i18n.js:2359-2371` (EN) | `test_inspector_action_labels_are_translated` (static). Браузер EN: 13/13 чипов EN, скан видимого кириллического текста в `#inspector` = **0** (было 13); обрезки нет — 13 кнопок по 136 px, `fontFits:true`. PNG `after-1280-en-inspector.png`, `after-1280-ru-inspector.png` |
| P1-02 | **FIXED** | Roving-фокус переведён со `#toolbarMoreGroup` на весь `#toolbarMoreMenu` (`menuItems()` = `menu.querySelectorAll(...)`), `keydown` повешен на меню. Chrome-строка попала в общий порядок. | `js/features/toolbar-overflow.js:132-140` (`menuItems`), `:248-250` (listener) | `test_more_menu_roving_covers_the_chrome_row` (static). Браузер: 10×ArrowDown даёт `clearBoxes, streamsBtn, tracksBtn, videoPlayerBtn, trackMgmtBtn, webhooksBtn, focusModeBtn, **inspectorMoreBtn**, runAsyncAutolabel` (было — фокус не доходил); Enter на строке переключает инспектор (`data-inspector-open` 1→0 и 0→1), меню закрывается; Escape с chrome-строки закрывает меню и возвращает фокус на `#toolbarMoreBtn`; Tab по-прежнему закрывает меню и уводит фокус вперёд (меню не превратилось в trap) |

### 10.1. P2 — не исправлялись (нет «fix now»)

P2-01…P2-10 остаются в силе без изменений. P2-01 (pane p95 на 4× CPU)
перепроверён после фикса: числа те же (см. 10.4), фикс его не касается.

### 10.2. Воспроизведение и проверка P1 до/после

**P1-01 (RU-подписи в EN).** Воспроизведено на изолированном инстансе:
локаль EN, выбрано изображение с рамкой, скан видимого текста в `#inspector`
→ `count:13` (трекинг, с предыдущим, интерполяция, из похожего, авто ×2, аудит,
скелет, вектор, размытие, версии, валидация, ко всем). После фикса → `count:0`.
RU после фикса: те же 13 строк в том же регистре (`трекинг`, `с предыдущим`, …),
`buttonOverflows:false` у всех.

**P1-02 (chrome-строка More).** Воспроизведено: меню открыто, 10×ArrowDown →
`inspectorMoreReached:false`, порядок зацикливался на `focusModeBtn`. После
фикса → `inspectorMoreReached:true`, Enter активирует строку, Escape
возвращает фокус, Tab закрывает меню.

Замечание по методике: в этом окружении `Input.dispatchKeyEvent` с
`key:"Enter"` без поля `text:"\r"` не порождает нативный click — поэтому
активация проверялась с корректным событием (и отдельно через `.click()`);
это ограничение харнесса, не приложения.

### 10.3. Гейты после фикса (полный вывод)

```text
$PY -m pytest -q -m "not slow and not ml"          573 passed, 3 skipped in 81.41s
$PY -m pytest -q tests/test_shell_contract.py       87 passed in 1.99s   (+2 новых)
$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                                    18 passed in 6.92s
$PY -m ruff check .                                 All checks passed!
$PY scripts/check_ui_rules.py
  emoji 0/0 | inline_css 300/300 | important_css 64/78 | patch_tags 267/267
  raw_hex_css 79/79 | cyrillic_html 0/0 | window_globals 516/517 | main_js_lines 12345/12421
  OK: no UI debt regression.
$PY scripts/check_i18n.py                           OK: no new untranslated strings (baseline: 0)
npm run typecheck:features                          tsc --noEmit, exit 0
```

`main.js` не изменялся (12 345, базовая линия 12 421). Новых `!important`,
raw hex, inline-стилей, emoji, `window.*`, `transition: all` нет — диф
содержит только атрибуты, записи словарей и область roving-фокуса.

### 10.4. Браузерная матрица после фикса (изолированный инстанс 8015)

| Проверка | Результат |
|---|---|
| normal: pane 180 ms | `.c-workspace` `grid-template-columns 0.18s cubic-bezier(.2,0,0,1)` |
| normal: rail panel / More 120 ms | rail `rail-panel-in` 120 ms; More `opacity, transform` 0.12 s, `translateY(-2px)` |
| normal: switch без spring | `.c-switch__thumb` `transform 0.18s cubic-bezier(0.2,0,0,1)` |
| normal: press без travel | forced `:active` `#pipelineBtn` → `transform:none`, `filter:brightness(0.96)` |
| normal: rows/boxes/tags | `animation-name:none` у всех; `docAnimations:[]` |
| reduced: panes instant | `.c-workspace` `transition:none` |
| reduced: panels/menus fade | More `transition-property:opacity` 0.12 s, `transform:none` |
| reduced: switch instant | `transition-property:none` |
| reduced: save pulse none | `.save-indicator.saved` `animation:none` |
| reduced: trash lid 2 px | `translateY(-2px)`, `transition:none` (normal `rotate(-45deg)` не изменён) |
| reduced: no global 0.001 ms | в CSS отсутствует; `!important` на animation/transition = 0 |
| reduced transparency | toolbar/sidebar/inspector/More/`.c-modal`/backdrop → `backdrop-filter:none`, scrim сохраняет тинт |
| contrast more | light `--separator .28/.42`, dark `.32/.48`; рамки читают токен |
| keyboard: More | Arrow/Home/End включая chrome-строку; Escape → focus на trigger; Tab закрывает и уводит фокус |
| keyboard: rail panel | фокус входит, 6×Tab выходят (нет trap), Escape закрывает и возвращает фокус на rail-кнопку |
| keyboard: overlay 1024 | 20×Tab — 0 выходов, 0 `prevented`, 20 разных контролов; Escape возвращает фокус на `#inspectorToggleBtn` |
| keyboard: wide inspector | 2×Tab с последнего контрола → `skip-link` вне панели (trap не протекает в колонку) |
| console / network | 1 информационный log (`[video/capabilities]`), 82 запроса, 0 не-2xx |
| команды | 19 записей манифеста (16 видимы, 3 контекстные), More = 8 + chrome, 0 дублей id, 1 primary, trash/save/attrBar/tags по 1 внутри инспектора |

### 10.5. Perf после фикса (тот же метод, 4× CPU, 501 строка)

```text
idle                    p50 16.7  p95 17.1  max 33.2  >33.4 0  n=119
idle 4x                 p50 16.7  p95 17.0  max 17.3  >33.4 0  n=119
pane 1                  p50 16.7  p95 50.0  max 50.3  >33.4 3  n=40
pane 2                  p50 16.7  p95 17.0  max 33.4  >33.4 2  n=93
pane 3                  p50 16.7  p95 33.3  max 33.4  >33.4 3  n=137
rail panel 1/2/3        p95 16.9 / 17.0 / 16.9   >33.4 0 / 0 / 0
more 1/2/3              p95 16.8 / 17.1 / 16.9   >33.4 0
inspector 1/2/3         p95 17.0 / 16.8 / 17.0   >33.4 0
drag                    p50 16.7  p95 16.9  max 17.0  >33.4 0  n=81
```

В пределах шума аудита: pane-тоггл по-прежнему упирается в цену
`grid-template-columns` на 4× CPU (P2-01, не регрессия), остальные сценарии на
полу окружения.

### 10.6. Остаточные риски этого фикса

1. **Гейт `cyrillic_html` не ловит такие строки.** Причина не в
   `data-i18n-tooltip` (как предполагалось в §2), а в том, что
   `scripts/check_ui_rules.py` исключает строки с `<svg`, а attr-баровые
   кнопки все с инлайновым `<svg>`. Ужесточение правила покраснеет на других
   легаси-строках `index.html` и вырастит baseline — это отдельное решение
   владельца (P2, не входило в P1).
2. **Скрытая секция `#reviewSection`** (`готово к проверке`, `одобрить`,
   `вернуть`) по-прежнему без `data-i18n`; она `hidden` в этом билде и в
   находку P1-01 не входила.
3. **`<html lang>` при загрузке.** Обнаружено попутно: при сохранённой EN-локали
   после перезагрузки `document.documentElement.lang` остаётся `ru` (атрибут
   синхронизируется только при переключении в рантайме). Пре-существующее, в
   AUDIT.md не значилось — не исправлялось; кандидат в отдельную a11y-задачу.
4. **Changelog.** Записи в `js/changelog.js` для user-visible изменения нет —
   это общий P2-09 фазы 5, а не часть данного P1-фикса.

