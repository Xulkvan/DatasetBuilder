# Phase 6 audit — 2026-11-26

- **Phase 6 commit:** `48d56c7416acf3178255fae7be3f34431c5bff20` —
  `feat(shell): add responsive widths and inspector band` (2026-11-26 04:21:37 +0300),
  parent `8029fca` (`Audit phase 5`), diff **4 files, +483/−1**:
  `css/shell.css`, `js/features/workspace-shell.js`, `tests/test_shell_contract.py`,
  `docs/design/apple-pro-shell/evidence/2026-11-26-phase6/README.md`.
- **Phase 5 baseline:** implementation `3cb9569` (`feat(shell): align motion and
  accessibility`), audit fixes `79cad44` (`fix(shell): address phase 5 audit
  findings`); `8029fca` is the evidence-only `Audit phase 5` commit that is the
  Phase 6 parent. The `79cad44..48d56c7` diff also contains the Phase 5 audit
  evidence; the Phase 6-only diff is `8029fca..48d56c7`.
- **Branch:** `V16-Beta`.
- **git status:** no tracked modifications, nothing staged, nothing deleted.
  21 untracked entries before this report: the executor's 20 untracked Phase 6
  PNGs under `evidence/2026-11-26-phase6/` and this audit folder. No untracked
  file was removed or staged.
- **Environment:** Windows 11, Python 3.13.1 (`C:\Program Files\Python313`),
  Node 24.21, Chrome 158.0.8127.37 (headless, CDP `127.0.0.1:9222`, profile
  `%TEMP%\pdb-audit6-chrome`). App instance `http://127.0.0.1:8017`,
  `DATA_ROOT=%TEMP%\pdb-audit6`, `DB_ENGINE=sqlite`, `DEBUG=0` — a copy of
  `%TEMP%\pdb-baseline` (503 rows in `images`, 2 `is_deleted=1`, 501 live).
  The real `data/dataset.db` was not opened (mtime 2026-11-06, unchanged) and
  the MySQL instance from `.env` was not used.
  **Deviation from the brief:** port 8016 was already occupied by a leftover
  Phase 6 server (`PID 25540`, `python run.py`, started 03:33). To guarantee
  isolation the audit used 8017 with the same code and its own DATA_ROOT.
- **Verdict:** **PASS WITH FINDINGS** (P0 = 0, P1 = 1, P2 = 10).
- **Ready for Phase 7:** **yes, conditionally** — fix P1-01 first; the rest
  (P2-01/P2-02/pre-paint/docs/changelog) are exactly Phase 7 cleanup work.
- **Fix pass (2026-11-26):** **P1-01 FIXED** in `10e207a`; P2-01…P2-10 remain
  **DEFERRED** (see §11). The Phase 7 condition above is satisfied.

Evidence is code diff, computed styles, `getBoundingClientRect`, `scrollWidth`,
`getAnimations()`, CDP `Emulation.setDeviceMetricsOverride`, forced pseudo
states, real key/mouse events, paint timing, console/network events and PNGs.
The executor's README and PNGs were treated as claims, not proof.

---

## 1. Сводка P0/P1/P2

| Severity | Count | Items |
|---|---|---|
| **P0** | 0 | Нет потери команд, page scroll, второй строки, сломанного frozen save/trash, сломанного overlay/focus или перезаписи storage. |
| **P1** | 1 | **P1-01** — Escape во время drag-to-trash в rail закрывает панель Images, не отменяет drag; отпускание над корзиной всё равно удаляет изображение. |
| **P2** | 10 | Pre-paint flash <1100; tour step 1 spotlight из rail; ghost уходит за нижний край у rail-корзины; reduced-motion lid всё ещё 180 ms; центр 860 смещён на 11.1 px; doc conflicts (1100/1180/1024/980); F-01 title; нет changelog; неточности evidence README; статические тесты без behavioral-покрытия. |

Ни один golden contract (`§2 AGENTS.md`) не изменён: `services/`, `routers/`,
`models.py`, `security.py`, `config.py`, `app.py` в диффе отсутствуют; frozen
модули (`view-transition.js`, `drag-trash.js`, `drag-geometry.js`, `w2a/*`,
`w2b/trash-view.js`) не тронуты.

---

## 2. Находки

| ID | Severity | Area | Finding | Expected | Evidence | Fix sketch |
|---|---|---|---|---|---|---|
| **P1-01** | **P1** | trash / rail / keyboard | В rail с открытой панелью Images `Escape` во время drag перехватывается capture-listener'ом `workspace-shell.js` (`document.addEventListener('keydown', …, true)`), панель закрывается и вызывается `stopPropagation()`; bubble-handler `drag-trash.js` (`onKeyDown`, only `Escape`, line 832) не получает событие. Ghost и armed-bin остаются; `mouseReleased` над корзиной удаляет изображение (badge 3→4, DB `is_deleted` 3→4). В expanded тот же сценарий отменяет drag и ничего не удаляет. | Escape отменяет жест первым (drag владеет Escape), панель остаётся открытой; после отмены — никакого удаления. | `workspace-shell.js:394-401` vs `drag-trash.js:832-840`; `esc-drag.json`: `afterEsc {panel:"none", ghost:true, binHot:true, bodyDrag:true}`, `afterRelease {badge:"4", toast:"В корзину: 1 изображение"}`; expanded control `esc-drag-expanded.json`: `afterEsc {ghost:false, bodyDrag:false}`, no delete. DB 3→4. Pre-existing Phase 3, surfaced by Phase 6 rail-drag scope. | В capture-keydown `workspace-shell.js` вернуть ранний `return`, если `document.body.classList.contains('is-dragging')` (как уже сделано в его pointerdown-обработчике), либо зарегистрировать drag-cancel на capture раньше панели. Не менять `drag-trash.js`. |
| **P2-01** | P2 | responsive / first paint | `<html>` жёстко отдаёт `data-shell-mode="expanded"` (`index.html:2`). При ширине <1100 первый paint — expanded 248 px; `workspace-shell.js` ставит `rail` только на `DOMContentLoaded`. Измерено: 1024 first-paint 192 ms, mode-change 439.8 ms, кадры 173–317 ms `{mode:"expanded", sidebar:248}`; 1099 first-paint 160 ms, change 404.6 ms. | Первый paint уже соблюдает width table: rail при <1100. | `prepaint2.json`; `index.html:2`. | CSS-fallback до `html[data-shell-ready="1"]` (`@media (width < 1100px)` форсирует rail-визуал) или крошечный inline/head-скрипт, выставляющий `data-shell-mode` по `matchMedia` до первого paint. |
| **P2-02** | P2 | tour / rail | Старт тура из rail: step 1 spotlight не совпадает с целью и не пересчитывается. Измерено: spotlight top **267.3**, target `#projectsSectionTitle` top **198.4** (Δ **68.9 px**) через 2.4 s; остальные шаги совпадают (±6 px). Причина: `_tourRender` мерит во время 180 ms перехода sidebar, `syncTour` перерисовывает только один раз в rAF. | Spotlight на цели на всех шагах, включая первый после раскрытия sidebar. | `tour-misalign.json` (t=1911…6437, spot 267.3 неизменен), `tour.json` step 1, PNG `1024-tour-from-rail-step1.png` (spotlight на «Создать проект», текст — «Проекты»). | После старта из rail перерисовать тур по `transitionend` на `.c-workspace` (или таймауту >180 ms) ещё раз; не менять `TOUR_STEPS`. |
| **P2-03** | P2 | trash / rail geometry | При armed drag в rail (1024×768) ghost паркуется под корзиной: `translate3d(12px, 776px, 0)` при viewport height 768 — ghost полностью за нижним краем. Пользователь видит открытую крышку и ring, но не ghost. В expanded (bin у верха) парковка видима. | Ghost остаётся видимым (или паркуется над корзиной) при любой позиции bin. | `trash.json` `armed.ghostTransform:"translate3d(12px, 776px, 0px)"`; PNG `1024-rail-drag-armed.png` (ghost отсутствует, lid открыт). Pre-existing W6 geometry, surfaced by rail. | В `drag-trash.js` clamp парковки в viewport (или парковать сверху, если снизу нет места); это frozen-файл — нужно решение владельца/ADR. |
| **P2-04** | P2 | reduced motion (pre-existing) | Под `prefers-reduced-motion: reduce` крышка корзины всё равно анимируется 180 ms: `.c-trash-target.is-lid-open .c-trash-target__lid` (0,3,0, `transition-duration: var(--dur-normal)`) перебивает reduced-правило `.c-trash-target__lid { transition: none }` (0,1,0). Transform корректен (`matrix(1,0,0,1,0,-2)`), но это не «2 px step». | Reduced motion: 2 px без перехода/пружины. | `components.css:842-846` и `931-938`; `trash2.json` `armed {lidTransform:"matrix(1,0,0,1,0,-2)", lidTransition:"0.18s"}`. | Поднять специфичность reduced-правила до `.c-trash-target.is-lid-open .c-trash-target__lid { transition: none; transform: translateY(-2px) }`. |
| **P2-05** | P2 | toolbar / D3 / evidence | На 860 px центр сдвинут влево на **11.1 px** от середины viewport (`centerOffsetFromMid = -11.1`), т.к. `minmax(min-content, 1fr)` для trailing шире симметричной доли. Перекрытия нет, все команды видимы; на 980/1024/1280/1440/1920 offset = 0. README говорит «~5 px». | «Centre is truly centred» на всех ширинах, либо документированный допуск. | `widths.json` (860), `trailing.json`; README §4. | Либо принять и записать допуск для 860, либо на <980 вынести ещё один trailing-элемент в More, чтобы trailing ≤ 1fr. |
| **P2-06** | P2 | docs | Четыре конфликта: (a) `implementation-plan.md §8` — «forced rail at ≤1100; overlay at ≤1100», а `D13`/`shell-spec §10` — «below 1100»; код и тест — strict `<1100`, ровно 1100 = expanded + 260 column; (b) `shell-spec §10` строка «1100–1280: optional toolbar items → More» против `§3.4`/кода `NARROW_WIDTH = 1180` (1279 держит optional в центре); (c) `verification.md §3` «1024 save-only centre» против D19 (autolabel/save/skeleton); (d) «title subtitle at ≤980» — subtitle-элемента нет. | Один согласованный текст; 1100-граница и 1180-порог зафиксированы владельцем. | `implementation-plan.md:326-327`, `shell-spec.md:60-64,371-375`, `decisions.md:127-130`, `verification.md:68-73`, `workspace-shell.js:39`, `toolbar-overflow.js:25`; измерения 1100/1180/1279. | Phase 7 doc-pass: привести plan §8 и shell-spec §10 к D13/§3.4 или изменить код по решению владельца. |
| **P2-07** | P2 | docs / UI debt | `#toolbarTitle` — статический `"Dataset Builder"` (`index.html:141`), не имя проекта/счётчик (F-01 Phase 2). B9 Phase 6 требует только truncation и отсутствие subtitle — оба выполнены; F-01 остаётся. | Leading title = проект (+ счётчик), как в D3/shell-spec. | `misc.json.title {text:"Dataset Builder", childCount:0, nextSibling:null}`; `index.html:141`; `main.js` не содержит `toolbarTitle`. | Phase 7: обновлять title из `loadImages`/проекта; не в Phase 6. |
| **P2-08** | P2 | process / changelog | Нет записи в `js/changelog.js` о user-visible responsive change (AGENTS §8). Phase 6 намеренно не трогал changelog (A2), но это долг Phase 7. | RU+EN строка, `current:true`, предыдущая снята. | `git show --stat 48d56c7` — changelog отсутствует; README §12.4. | Phase 7 changelog-pass вместе с Phase 5 P2-09. |
| **P2-09** | P2 | evidence accuracy | README расходится с измерениями: (1) «tour spotlight matches» — step 1 Δ69 px; (2) «~5 px» на 860 — фактически 11.1; (3) «resize lands instantly» — `transitionrun`+`transitioncancel` всё ещё возникают (см. N-01); (4) «1101/1181 reported as 1102/1182» — мой CDP вернул ровно 1101/1180/1181, это quirk их harness, не продукта. Perf-таблица README (pane p95 16.9/17.1) не воспроизвелась: у меня p95 33.3–33.4 (см. §7). | Evidence README = фактические числа. | `tour-misalign.json`, `widths.json`, `crossings.json`, `perf-phase6.txt`. | Phase 7: исправить README/добавить audit-ссылку; не переписывать историю. |
| **P2-10** | P2 | test coverage | Новые тесты — статические строковые ratchet'ы: band-string, strict `<1100`, константы 1100/1100/1180, permanent attrs, counts 527/152, `main.js ≤12345`, наличие `data-pane-instant`. Нет behavioral-тестов на: storage не перезаписывается при resize, 240 vs 380 в band, rail-Escape, pre-paint. | Контрактные тесты ловят регрессию поведения, а не только текст. | `tests/test_shell_contract.py:1416-1528`. | Phase 7: добавить unit/e2e для storage и rail-Escape (P1-01 regression test). |

**N-01 (note, not a finding):** при каждом пересечении 1279↔1280 и 1099↔1100
браузер всё ещё создаёт `grid-template-columns` transition и отменяет его через
6–19 ms (`transitionrun` … `transitioncancel`). Визуальной интерполяции нет:
на 1× и 4× первый же кадр после resize уже конечный (`732px 300px` /
`771px 260px` / `0 52px 1047px 0`); один немедленный сэмпл успел застать
transition running до `transitioncancel`, следующий кадр — финальный. То есть
«instant» достигнут по кадрам, но не по факту создания transition. Не P2, т.к. UI не
страдает; зафиксировано по требованию F4.

---

## 3. Проверки A–G

| Check | Verdict | Evidence |
|---|---|---|
| **A1** only expected files; `main.js` not grown; no new `window.*` | **PASS** | `git diff --name-status 79cad44 48d56c7`: только `css/shell.css`, `js/features/workspace-shell.js`, `tests/test_shell_contract.py`, evidence README. `main.js` 12345 lines (baseline 12421, ratchet 12345). Новых `window.*` присваиваний нет; `window.matchMedia/rAF` — чтения. |
| **A2** no Phase 7 work (changelog/DESIGN/motion-spec/aliases untouched) | **PASS** | Same diff list; `js/changelog.js`, `docs/design/DESIGN.md`, `docs/design/motion-spec.md`, aliases not in diff. |
| **A3** no new commands/ids/data-action; 19 commands + More | **PASS** | `index.html` at 79cad44 vs now: ids 527/527 unique, actions 178 total/152 unique both sides. Toolbar `data-action` = 19 unique at every width; `#toolbarMoreBtn` visible; More = 12 rows at 1024/980/860 (3 optional + 8 static + inspector chrome). |
| **A4** 260 band without localStorage write on window resize | **PASS** | Instrumented `Storage.prototype.setItem`: resize series 1280→1100→1279→1440 wrote **nothing**; the only writes were the explicit user pane toggle (`pdb_shell_mode` rail/expanded). `pdb_inspector_width`/`pdb_shell_mode` unchanged by breakpoints; `inspector-shell.js:497-508` re-reads, never writes. |
| **B1** ≥1280: sidebar 248, inspector 300/stored, full center | **PASS** | 1920/1440/1280: grid `248px 0px … 300px`, inspector 300, stored 300, resizer block, optional in center. |
| **B2** 1100–1279.99: column 260; 240 stays 240; 380→260; resizer hidden; divider | **PASS** | 1279/1180/1101/1100: inspector 260, resizer `none`, `border-left:1px`. Stored 240 → 240 in band; stored 380 → 260 in band; stored value preserved (`240`/`380`). |
| **B3** 1099: forced rail, overlay 300, scrim, close, Escape, focus return | **PASS** | Grid `0 52 … 0`; opening overlay at 1099: width 300, `role=dialog`, `aria-modal=true`, scrim `block`, focus `inspectorCloseBtn`; Escape → closed, focus `inspectorToggleBtn`, scrim `none`. |
| **B4** 1100 boundary vs D13 / plan §8 | **PASS (behavior), P2-06 (doc)** | Actual at exactly 1100: expanded sidebar + 260 column + resizer hidden. This matches D13/shell-spec “below 1100” and the Phase 6 test; it contradicts `implementation-plan §8` “≤1100”. Classified doc conflict, not a code bug. |
| **B5** 1024: rail, overlay, permanent center, More, all commands reachable | **PASS** | Grid `0 52 972 0`; overlay usable (see C5); center permanent `autolabel/save/skeleton`; More 12 rows includes all 3 optional; 19 toolbar actions present; no page scroll. |
| **B6** 1180/980/860: optional in More, permanent in center, one row, no clipping | **PASS** | Optional `sam/freeze/hard` all in `#toolbarMoreGroup` at 1180/980/860; permanent stay center; 1 row height 52; clipping scan RU/EN at 1180/980/860: `[]`. |
| **B7** no horizontal page scroll at 1920/1440/1024 (and all tested) | **PASS** | `documentElement.scrollWidth - innerWidth = 0` at 1920/1440/1280/1279/1180/1101/1100/1099/1024/980/860. |
| **B8** no zone overlap; no second row | **PASS** | `zonesOverlap` false everywhere; row-band scan = 1 band, toolbar height 52, top spread 4.58 px (divider only). At 860 center offset -11.1 px but no overlap. |
| **B9** title truncates; subtitle absent; no new element | **PASS** | Long title (659 px) truncates with `text-overflow:ellipsis` at 860/1024/1280/1440 (`client 266/359/439/519`); `subtitleCount=0`; no new element in `index.html` diff. |
| **B10** stored inspector width survives 1280→1100→1279→1440; resizer returns | **PASS** | Stored 300 at every step; resizer `block` at 1280/1440, `none` at 1100/1279; 240/380 series: 240→240→240; 380→260→380. Resizer keyboard at 1280: ArrowLeft ×2 = 316, End 380, Home 240, restored 300. |
| **C1** one panel; home = live `.brand`; sections = live `.sidebar-body` | **PASS** | Opening home then projects: `data-rail-panel` follows, home hidden, projects visible; panels are `#brandPanel` / `#sidebarBodyPanel` (not clones); second click on projects closes. |
| **C2** panel not clipped at 1024/1100/1280; top/height clamp at 768 | **PASS** | 1024×768: 288×520, top 148, bottom 668 ≤768, max-height 520, `position:fixed`, scroller `overflow-y:auto` (client 518 / scroll 18207). Same at 1100/1280 (with 260/300 column). |
| **C3** 1099↔1100 closes panel/overlay, no dirty attrs, no focus loss | **PASS** | 1099 panel images → 1100: `data-rail-panel=none`, panel closed, focus `.c-rail__button`; 1024 overlay → 1100: `data-inspector-overlay=0`, column 260, focus `#inspectorToggleBtn`; 1100→1099: overlay stays closed, column 0, stored `expanded` intact. |
| **C4** widen restores stored mode/width; forced rail does not overwrite mode | **PASS** | 1024 rail / stored expanded → 1440: mode expanded, sidebar 248, inspector 300, resizer block; back to 1024: rail, stored still expanded; `resizeWrites=[]`. |
| **C5** overlay role/aria/trap/Escape/scrim/close/focus return; content not 0 | **PASS** | `role=dialog`, `aria-modal=true`, scrim block; 21 focusable HTMLElements with a selected image; Tab from last → `inspectorCloseBtn`, Shift+Tab from first → last; Escape/close/scrim all close and return focus to `#inspectorToggleBtn`; content stays 972 at 1024 (the overlay is fixed and does not shrink the column). |
| **C6** selection guard | **PASS** | Instrumented `window.clearSelection`: pointerdown on `.c-inspector__header` = 0, `.c-inspector__section-title` = 0, `#inspectorResizer` = 0; control pointerdown on `.c-content` = 1. |
| **C7** overlay does not block the only close path | **PASS** | Three independent close paths tested: Escape, `#inspectorCloseBtn`, scrim click. |
| **D1** trash drag in rail at 1024 and 1280 | **PASS WITH P1-01/P2-03** | 1024: 3 px → no ghost; 12 px → ghost; ghost 1:1 + scale/rotate; bin `is-trash-hot`+`is-lid-open`; lid `rotate(-45deg)`; drop badge 2→3 + toast with Undo; Undo restores DB (`is_deleted=0`) and badge. 1280 rail: same ghost/lid/hot. Escape bug see P1-01; ghost park see P2-03. |
| **D2** trash click in rail: instant panel + frozen crossfade | **PASS** | Click with home panel open: at 80 ms `panel=images`, `data-instant=1`, `#imagesSection` flex, 2 trash rows; at 700 ms same; panel animation disabled, crossfade owns the motion. |
| **D3** reduced motion: lid 2 px, ghost no tilt, row disappears at once | **PASS WITH P2-04** | Reduced: ghost inline `translate3d(128px,316px,0)` (no scale/rotate); lid transform `matrix(1,0,0,1,0,-2)`; counter `animation-name:none`; row removal is a DOM update (no row animation; Phase 5 B9). Lid still transitions 0.18 s (P2-04). |
| **D4** tour at 1280 and 1024; from rail expands sidebar | **PASS WITH P2-02** | 1280: 7/7 steps active, targets visible, spotlight = target ±6, tooltip in viewport. 1024 rail: click tour from home panel → `data-tour-expanded=1`, sidebar 248, panel closed, stored expanded; 7/7 steps visible, tooltips in viewport; finish → rail, sidebar 0, grid `0 52 …`. Step 1 spotlight Δ69 px (P2-02). |
| **D5** save indicator unchanged; 420 ms pulse | **PASS (frozen) — 420 ms literal NOT met** | Frozen file not in diff; `#saveIndicator` class `saved` → `indicatorSaved`, **0.4 s**, 1 iteration, aria-label present. 400 vs 420 is Phase 5 P2-05 (pre-existing). |
| **E1** 19 commands/More; center centred; one accent primary | **PASS** | 19 unique toolbar actions at every width; center offset 0 at 1920/1440/1280/1024/980, -11.1 at 860 (P2-05); `#pipelineBtn` is the only accent fill. |
| **E2** rail/panels; inspector/tags; attr controls; tags last | **PASS** | `#attrBar` and `#tagChipsBar` inside `#inspector`; `.attr-actions` inside `#attrBar`; order `resizer, header, attrBar, tagChipsBar, inspectorEmpty`; tags after attr; row selection makes attr bar `flex` and tags `flex`; overlay close keeps attr bar. |
| **E3** light/dark; RU/EN; no clipped labels at 1024/1280 | **PASS** | PNGs at 1024/1100/1279/1280/1440 light+dark, RU, and EN at 1024/1280/1440; toolbar/rail clipping scan RU/EN at 1024/1180/1280/980/860 = `[]`. Inspector labels are ellipsis by design with tooltips. |
| **E4** reduced motion/transparency/contrast | **PASS WITH P2-04** | Emulated `reduce/reduce/more`: `.c-workspace` transition `none`; panel `rail-panel-in-fade` 0.08 s; More transition `opacity` only; toolbar/inspector/scrim `backdrop-filter:none`; lid 2 px (but P2-04). Phase 6 adds no colours, contrast unchanged from Phase 5 pass. |
| **E5** console clean; no failed requests | **PASS** | One informational `[video/capabilities]` log; `exceptions=[]`, `loadingFailed=[]`, HTTP ≥400 `[]` across load + More/panels/overlay/resize. |
| **F1** `tests/e2e/perf-m4.mjs` on isolated 500-row instance | **PASS** | See §7; idle p95 16.8, scroll p95 16.7–16.8, drag 4× p95 16.7, 0 frames >33.4. |
| **F2** scenarios: pane, rail panel, inspector, More, drag-to-trash rail | **PASS** | All five measured at 4× CPU; see §7. |
| **F3** p95 ≤16.7, max ≤33.4, 0 >33.4 or document floor/delta | **PASS WITH EXCEPTION** | All new Phase 6 paths (rail panel, More, drag rail, resize) pass. Pane toggle still p95 33.3–33.4 / max 50 / 1–4 frames >33.4 — exactly Phase 5 P2-01 (layout animation), not a Phase 6 change. Idle floor 16.7. |
| **F4** 1279↔1280 and 1099↔1100 no long layout jank; record a 180 ms transition | **PASS WITH NOTE** | Frame deltas p95 16.8 / max 16.8 / 0 >33.4 at 1×; at 4× the first frame after each crossing is already final (no interpolated grid). `transitionrun`+`transitioncancel` still fire (6–19 ms) — N-01. |
| **G1** static tests really check 260 band, `<1100`, permanent items, no new id/action | **PASS** | `test_shell_contract.py:1447-1528`: exact `min(var(--inspector-w), 260px)`, resizer `display:none`, `@media (width < 1100px)` + no `<=1100`/`max-width:1100`, `NARROW_QUERY`, `NARROW_WIDTH=1180`, permanent attrs, id 527/action 152, `main.js ≤12345`, `data-pane-instant`. Coverage gap P2-10. |
| **G2** all gates | **PASS** | `580 passed, 3 skipped`; contract `94 passed`; ui/design/i18n `18 passed`; ruff `All checks passed!`; `check_ui_rules`: emoji 0, inline 300/300, important 64/78, patch 267/267, raw hex 79/79, cyrillic 0, window 516/517, main.js 12345/12421; `check_i18n` OK baseline 0; `tsc --noEmit` exit 0. |
| **G3** main.js lines/window globals; UI debt; evidence README accuracy | **PASS WITH P2-09** | main.js 12345 (unchanged); window 516/517; debt counters at or below baseline; README inaccuracies listed P2-09. |
| **G4** new debts: stale docs, pre-paint, inner scroll 1101–1147, overlay over toolbar, F-01, changelog | **PASS WITH FINDINGS** | Pre-paint P2-01; docs P2-06; F-01 P2-07; changelog P2-08. Inner scroll 1101–1147 **absent** (toolbar/zone `scrollWidth==clientWidth`, page 0). Overlay over the trailing toolbar is modal by design (z 40 > toolbar 30); the overlay supplies its own close path. |

---

## 4. Width matrix

Measured with `Emulation.setDeviceMetricsOverride`, settled 500 ms, default
stored state (`pdb_shell_mode=expanded`, `pdb_inspector_open=1`,
`pdb_inspector_width=300`), RU, light. Heights: 1080/900/800/768.

| Width | Mode | Grid columns (sidebar / rail / content / inspector) | Inspector | Resizer | storedW | Page scroll | Optional in | Notes |
|---|---|---|---|---|---|---|---|---|
| 1920 | expanded | 248 / 0 / 1372 / 300 | 300 | block | 300 | 0 | center | one row, centered |
| 1440 | expanded | 248 / 0 / 892 / 300 | 300 | block | 300 | 0 | center | one row, centered |
| 1280 | expanded | 248 / 0 / 732 / 300 | 300 | block | 300 | 0 | center | boundary ≥1280 |
| 1279 | expanded | 248 / 0 / 771 / 260 | **260** | none | 300 | 0 | center | band, divider 1 px |
| 1180 | expanded | 248 / 0 / 672 / 260 | **260** | none | 300 | 0 | **More** | 1180 threshold |
| 1101 | expanded | 248 / 0 / 593 / 260 | **260** | none | 300 | 0 | More | band |
| 1100 | expanded | 248 / 0 / 592 / 260 | **260** | none | 300 | 0 | More | exactly 1100 = wide |
| 1099 | rail | 0 / 52 / 1047 / 0 | 0 (closed) | none | 300 | 0 | More | forced rail |
| 1024 | rail | 0 / 52 / 972 / 0 | 0 (closed) | none | 300 | 0 | More | desktop floor |
| 980 | rail | 0 / 52 / 928 / 0 | 0 (closed) | none | 300 | 0 | More | one row |
| 860 | rail | 0 / 52 / 808 / 0 | 0 (closed) | none | 300 | 0 | More | centre −11.1 px (P2-05) |

Toolbar at every row: height 52, one band, 19 unique `data-action`, More visible.
`documentElement.scrollWidth === innerWidth` at all 11 widths.

---

## 5. Проверки 1100/1099 и 1279/1280

**1100 vs 1099 (actual):**
- 1100: `data-shell-mode=expanded`, grid `248px 0px 592px 260px`, inspector 260,
  resizer `none`, optional in More, content 592, stored `300` intact.
- 1099: `data-shell-mode=rail`, grid `0px 52px 1047px 0px`, inspector column 0,
  overlay closed, optional More, content 1047, stored `300` intact.
- Overlay opened at 1099: 300 px, `role=dialog`, `aria-modal=true`, scrim block,
  close focus; Escape returns focus to `#inspectorToggleBtn`.
- Doc verdict: **doc conflict**, not a code bug. D13 says “below 1100”, the
  Phase 6 test locks strict `<1100`; `implementation-plan §8` says “≤1100”.
  Owner decision needed if ≤1100 was intended.

**1279 vs 1280:**
- 1279: 260 column, resizer hidden, divider 1 px, stored 300.
- 1280: 300 column, resizer visible, stored 300.
- Crossing: no interpolated grid at 1× or 4×; first post-resize frame is final.
  `transitionrun`/`transitioncancel` still occur (6–19 ms) — N-01.
- `data-pane-instant` is set for two frames and removed; no persistent state.

---

## 6. Trash / tour / focus / a11y

- **Drag 1024 rail:** threshold 6 px honoured (3 px no ghost, 12 px ghost);
  ghost 1:1 (`translate3d(...) scale(1.02) rotate(θ)`); lid `rotate(-45deg)`;
  bin `is-trash-hot`; drop → badge 2→3, toast «В корзину: 1 изображение /
  Отменить»; Undo → DB `is_deleted=0`, badge 2. Live list did not re-add the
  row within 1.8 s after Undo (frozen `restoreImages()` path, pre-existing;
  reload shows the row).
- **Drag 1280 rail:** ghost/lid/hot confirmed. **P1-01:** Escape closes the
  Images panel and does not cancel; release over the bin deletes. Expanded
  control cancels correctly.
- **P2-03:** at 1024×768 the armed ghost parks at `y=776`, fully below the
  768 viewport; lid/ring remain the only visible feedback.
- **Trash click in rail:** `data-rail-panel=images` and `data-instant=1` within
  80 ms; `#imagesSection` flex; trash rows render; the frozen crossfade runs.
- **Reduced motion:** ghost has no tilt/scale; lid transform `-2px`; counter
  `animation-name:none`; row removal is immediate (no row animation). Lid still
  transitions 0.18 s (P2-04).
- **Tour 1280:** 7/7 steps, targets visible, spotlight target ±6, tooltip inside
  viewport. **Tour 1024 from rail:** expands to 248, closes panel, keeps stored
  `expanded`; 7/7 steps; on finish returns to rail/sidebar 0. Step 1 spotlight
  Δ69 px (P2-02).
- **Focus:** rail panel focus enters first control; Escape returns to the rail
  trigger; overlay focus starts on close, 21 focusables with selected image,
  Tab wraps last→first, Shift+Tab wraps first→last; Escape/close/scrim return
  to the toolbar toggle; closed pane has `inert` + `aria-hidden`.
- **Selection guard:** 0 `clearSelection` calls on inspector header/section
  title/resizer; 1 on content control.
- **A11y names:** every icon-only control in the tested chrome has an
  accessible name/tooltip; focus ring visible on `#pipelineBtn`
  (`1280-focus-ring.png`). No emoji added. Full SR announcement pass not run.

---

## 7. Perf

Method: untraced rAF deltas, `tests/e2e/perf-m4.mjs` and the same recorder for
the Phase 6 interactions, 4× CPU (except resize crossings), 1280×1024,
isolated 501-live-row instance. Gate: p95 ≤16.7, max ≤33.4, 0 frames >33.4.

```text
perf-m4.mjs
idle         p50 16.7  p95 16.8  max 16.8  n=119
scroll #1    p50 16.7  p95 16.8  max 16.8  >33.4 0  n=240
scroll #2    p50 16.7  p95 16.7  max 16.8  >33.4 0  n=240
scroll #3    p50 16.7  p95 16.8  max 16.8  >33.4 0  n=240
idle 4x      p50 16.7  p95 16.8  max 16.8
drag 4x      p50 16.7  p95 16.7  max 16.8  >33.4 0  n=101
```

| Scenario (4× CPU) | p50 | p95 | max | >33.4 | n | Gate |
|---|---|---|---|---|---|---|
| idle | 16.7 | 16.7 | 16.8 | 0 | 119 | PASS |
| pane 1 | 16.7 | **33.3** | 33.4 | 1 | 46 | FAIL p95 (P2-01 Phase 5) |
| pane 2 | 16.7 | **33.3** | 50.0 | 4 | 91 | FAIL p95/max |
| pane 3 | 16.7 | **33.4** | 49.9 | 3 | 45 | FAIL p95/max |
| rail panel 1 | 16.7 | 16.8 | 33.3 | 0 | 157 | PASS |
| rail panel 2 | 16.7 | 16.7 | 16.7 | 0 | 50 | PASS |
| rail panel 3 | 16.7 | 16.7 | 16.8 | 0 | 105 | PASS |
| inspector 1 | 16.7 | **33.3** | 33.4 | 0 | 230 | p95 miss (variance) |
| inspector 2 | 16.7 | 16.8 | 16.8 | 0 | 52 | PASS |
| inspector 3 | 16.7 | 16.8 | 33.4 | 0 | 107 | PASS |
| More ×3 | 16.7 | 16.7 | 16.8 | 0 | 42–85 | PASS |
| drag to trash in rail | 16.7 | 16.8 | 16.8 | 0 | 91 | PASS |
| resize 1279↔1280 (1×) | 16.7 | 16.8 | 16.8 | 0 | 57 | PASS |
| resize 1099↔1100 (1×) | 16.7 | 16.7 | 16.8 | 0 | 55 | PASS |

Phase 5 audit baseline: idle p95 16.9–17.0; pane 33.3–33.4; rail 17.0–17.1;
inspector 16.8–17.0. Phase 6 is on or slightly better than the same floor; the
pane layout animation and its ~50 ms Windows stalls are the unchanged Phase 5
P2-01. Phase 6 introduces no new perf regression.

---

## 8. Не проверено и почему

| Not verified | Why |
|---|---|
| Real screen-reader announcements (NVDA/JAWS) | No SR in this environment; only DOM/ARIA states and keyboard focus were verified. |
| Firefox / Safari / pywebview desktop build | Platform of record and audit environment is Chrome 158; layout engines differ. |
| MySQL / team mode / RBAC route checks | Isolated `DB_ENGINE=sqlite` by brief; `.env` MySQL not opened. |
| Real `data/dataset.db` | Forbidden by brief; mtime 2026-11-06 unchanged. |
| Functional execution of all 19 commands | Only presence/reachability/inventory; command handlers were verified in Phases 1–5 and are not in the Phase 6 diff. |
| Lighthouse a11y/SEO/agentic + full contrast recalculation | Phase 5 pass; Phase 6 adds no colours or a11y structure. P2-10 Phase 5 remains. |
| Pointer drag at 1920 / 1440 | Geometry is the same expanded layout; drag tested at 1280 expanded and 1024/1280 rail. |
| Tour steps 2/3/6 content correctness beyond visibility/spotlight | Step text/i18n is unchanged and Phase 5-scoped; Phase 6 only checks layout/reachability. |
| `prefers-contrast: more` visual pass | Emulated and media matched; Phase 6 has no colour changes, so no new contrast pair. |
| Phase 0 perf numbers | Not present in the repo; compared against the Phase 5 audit baseline instead. |
| Undo live list re-render | DB and badge restored; the frozen `restoreImages()` path did not re-add the row in the probe window (pre-existing, not a Phase 6 change). |

---

## 9. Долги, не блокирующие Phase 7

1. **Phase 5 P2-01** — expanded↔rail is a layout animation: 4× p95 33.3–33.4,
   max 50, 1–4 frames >33.4. Unchanged by Phase 6; documented as environment
   floor + known layout cost.
2. **Phase 5 P2-02/P2-03/P2-04** — rail panel close is instant; legacy modal
   Escape focus return; focus-ring alpha. Not re-audited in depth; files not in
   the Phase 6 diff.
3. **Phase 5 P2-05** — save pulse is 400 ms in CSS, docs say 420 ms. Frozen
   value, measured 0.4 s.
4. **Phase 5 P2-06/P2-07/P2-08** — dead data-motion classes, `role=switch`
   without `aria-checked`, `.tag-chip` tint. Unchanged.
5. **Phase 5 P2-09/P2-10** — changelog and Lighthouse agentic/SEO. Phase 6 adds
   P2-08 (changelog) on top.
6. **Phase 6 P2-01** — pre-paint flash below 1100 (250 ms at 1024).
7. **Phase 6 P2-02** — tour step 1 spotlight from rail.
8. **Phase 6 P2-03** — ghost parks off-screen at the rail bin on short viewports.
9. **Phase 6 P2-04** — reduced-motion lid still 180 ms.
10. **Phase 6 P2-05** — 860 centre −11.1 px vs README “~5”.
11. **Phase 6 P2-06** — doc conflicts (1100, 1180 band row, 1024 save-only,
    subtitle at 980).
12. **Phase 6 P2-07** — F-01 static toolbar title.
13. **Phase 6 P2-09** — evidence README precision.
14. **Phase 6 P2-10** — behavioral test coverage for storage/rail-Escape/pre-paint.

---

## 10. Рекомендация

**Phase 6 is complete against its written exit criteria.** The width table holds
after boot at 1920/1440/1280/1279/1180/1101/1100/1099/1024/980/860; the 260 px
band is correct (240 stays 240, 380 caps to 260, resizer hidden, divider kept,
stored width never rewritten); the 1099 overlay is usable with role/scrim/trap/
Escape/focus return; the toolbar keeps 19 commands and one row with no page or
inner horizontal scroll; RU/EN and light/dark do not clip; frozen save/trash and
the Phase 1–5 structures are intact; all G2 gates are green.

**Verdict: PASS WITH FINDINGS (P0 = 0, P1 = 1, P2 = 10).**

**Phase 7 can start — conditionally.** Fix **P1-01** in the first Phase 7 change
(Escape must cancel a rail drag before the panel handler swallows it; add the
regression test). Then take the P2 list in this order: pre-paint flash (P2-01),
docs conflicts + changelog (P2-06/P2-08), tour spotlight (P2-02), ghost park
(P2-03 — frozen drag file, needs the owner's decision), reduced lid (P2-04),
860 centre (P2-05), F-01 (P2-07), README/test coverage (P2-09/P2-10).

No Phase 7 code was written and no commit was made during the original audit, and
the real dataset was not touched.

---

## 11. Fix pass — 2026-11-26 (P1 only)

Scope: only **P1-01** from §2. P2 items were not authorized and are unchanged.

| ID | Status | Change / reason | Evidence |
|---|---|---|---|
| **P1-01** | **FIXED** | `js/features/workspace-shell.js`: the document capture keydown for Escape now returns while `document.body.classList.contains('is-dragging')`, so `drag-trash.js` receives Escape and cancels the gesture. The rail panel stays open. `drag-trash.js` (frozen), the panel close rules and the expanded path are unchanged. | **Before** `esc-drag-before.json`: `afterEsc {panel:"none",ghost:true,binHot:true,bodyDrag:true}`; `afterRelease {badge:"3",toast:"В корзину: 1 изображение"}`, DB 2→3. **After** `esc-drag-after.json`: `afterEsc150/650 {panel:"images",binHot:false,lidOpen:false,bodyDrag:false,badge:"2"}` and the ghost clears; a second Escape closes the panel and returns focus to the rail button; release at the bin leaves `badge:"2"`, no toast, DB 2→2. 1280 rail `drag1280-after.json`: `cancelled {panel:"images",ghost:false,binHot:false}`. Expanded control still cancels (no delete). Regression test: `tests/test_shell_contract.py::test_escape_during_a_drag_is_left_to_the_drag_module`. |
| **P0** | none | No P0 existed. | — |
| **P2-01 … P2-10** | **DEFERRED** | Not authorized by the fix brief. P2-03 needs the frozen drag file/owner decision; P2-06/P2-08 are Phase 7 doc/changelog work; the rest are Phase 7 polish. | AUDIT §2 unchanged. |

**After-fix gates (full set):** `581 passed, 3 skipped`; contract `95 passed`;
ui/design/i18n `18 passed`; ruff `All checks passed!`; `check_ui_rules` counters
unchanged (`emoji 0`, `inline 300/300`, `important 64/78`, `patch 267/267`,
`raw 79/79`, `cyrillic 0`, `window 516/517`, `main.js 12345/12421`);
`check_i18n` OK baseline 0; `tsc --noEmit` exit 0.

**After-fix browser:** width matrix identical at 1920/1440/1280/1279/1180/1101/
1100/1099/1024/980/860 (`widths-after.json`); no page scroll; one toolbar row;
inspector 300/260/overlay; `pdb_inspector_width` unchanged; light/dark, RU/EN and
reduced motion checked; console 1 informational log, 0 exceptions, 0 failed/4xx.
Tour 1280 7/7 aligned; 1024 from rail expands and returns (step 1 spotlight P2-02
still deferred). Trash drag/drop/Undo at 1024 and drag/cancel at 1280 verified;
save pulse and lid unchanged.

**After-fix perf (501-row instance):** `perf-m4.mjs` idle p95 16.8, scroll
16.7–16.8, drag 4× p95 16.8, 0 >33.4. Phase 6 paths (rail panel, inspector,
More, drag rail, resize) p95 16.7–16.8, 0 >33.4. Pane toggle still p95 33.3
(Phase 5 P2-01, unchanged). No Phase 6 perf regression.

**Changed files:** `js/features/workspace-shell.js`,
`tests/test_shell_contract.py`. No CSS/i18n change; `js/main.js` unchanged.
Commit: `10e207a` — `fix(shell): address phase 6 audit findings` (code/tests only).
This AUDIT.md update and the after-fix PNGs are uncommitted pending permission.

---

### Audit evidence files (this folder)

`1024-light-rail.png`, `1024-dark-rail.png`, `1024-light-overlay.png`,
`1024-dark-overlay.png`, `1024-en-rail.png`, `1024-tour-from-rail-step1.png`,
`1024-rail-drag-armed.png`, `1100-light.png`, `1100-dark.png`,
`1279-light.png`, `1279-dark.png`, `1280-light.png`, `1280-dark.png`,
`1280-en.png`, `1280-focus-ring.png`, `1440-light.png`, `1440-dark.png`,
`1440-en.png`, `980-more.png`, `860-more.png`.

After the P1-01 fix: `1024-rail-escape-cancelled.png`,
`after-1024-light-rail.png`, `after-1024-dark-rail.png`,
`after-1024-light-overlay.png`, `after-1024-en-rail.png`,
`after-1280-light.png`, `after-1280-dark.png`, `after-1100-light.png`,
`after-1279-light.png`, `after-1440-light.png`, `after-860-more.png`.

Raw measurement JSONs live outside the repo in `%TEMP%\pdb-audit6-tools`
(`widths.json`, `resize.json`, `crossings.json`, `cross4x.json`, `panels2.json`,
`tour.json`, `tour-misalign.json`, `trash.json`, `trash2.json`,
`esc-drag.json`, `esc-drag-expanded.json`, `prepaint2.json`, `misc.json`,
`final.json`, `perf-phase6.txt`, `perf-m4.txt`, `gates.txt`).
