# Phase 4 audit — 2026-11-25

> **Fix mode 2026-11-25:** P1-01 **FIXED** (`js/ui.js` + regression test), P1-02 **DEFERRED** (responsive/Phase 6, owner decision), P2 unchanged. See §9 for status and before/after evidence.

- **Phase 4 commit:** `37360d3921029345b83bbb816fc5dbc6483ae7d1` — `feat(shell): add trailing inspector and tags` (2026-11-25 22:13:09 +0300).
- **Post-review fix commit:** `544762372859dfdd319cbf5c5601ce1a5c3781b5` — `fix(shell): address phase 4 audit findings` (22:32:58 +0300, current `HEAD` of `V16-Beta`). The audit covers the tree at `HEAD`; `37360d3` alone is not the state under review.
- **Phase 3 commit:** `b4cb8656a37a6522570d6560d93f1635e4d49bf0` — `feat(shell): add rail and floating panels`; `c6915d93d6772c8929889193a2c35e4a25e2096c` — `Audit phase 3` (docs only). Diff range used: `b4cb865..5447623` (includes the Phase 3 audit fix `4834617`; the Phase 4-only files are those of `37360d3` + `5447623`).
- **git status:** clean for tracked files. Only untracked evidence:
  `?? docs/design/apple-pro-shell/evidence/2026-11-25-phase4/` (executor's 22 PNGs + README) and the new `?? .../2026-11-25-phase4-audit/` created by this audit. No tracked file was modified, staged or deleted by the audit.
- **Environment:** Windows 11, Python 3.13 (`C:\Program Files\Python313\python.exe`), Chrome via `chrome-devtools` MCP (CDP). App instance: `http://127.0.0.1:8014`, `DATA_ROOT=%TEMP%\pdb-audit4`, `DB_ENGINE=sqlite` (overriding `.env`'s MySQL), `STARTUP_SCAN=off`, fresh schema seeded with 1 project / 4 images (2 annotated) / 14 tags. All tag toggles, bulk checks and box edits ran only on that isolated copy. The real `data/dataset.db` was never opened; no data rows were written to the `.env` MySQL. (The first launch before isolation used the `.env` MySQL and, like any normal app start, ran the additive startup migrations; the audit itself issued only GETs there.) The executor's README and PNGs were treated as claims, not evidence.
- **Verdict: PASS WITH FINDINGS.** Scope, DOM composition, resize, overlay mechanics, persistence and the selection guard are correct. Two P1s block the literal Phase 4 exit criteria: the overlay trap escapes when the tag bar is hidden (empty state), and at 1100–~1245px the 300px inspector squeezes the canvas into a horizontal scroller (visible regression at a supported width).
- **Readiness for Phase 5: NO until P1-01 and P1-02 are fixed or explicitly accepted.** P1-01 is a one-line filter change plus a regression test; P1-02 needs an owner decision (fit-to-window zoom, or the shell-spec §10 "inspector 260 at 1100–1280" band).

## 1. Сводка P0/P1/P2

| Severity | Count | Items |
|---|---|---|
| P0 | 0 | No lost/duplicated command, no broken resize/overlay/selection, no frozen regression. |
| P1 | 2 | P1-01 overlay focus trap escapes in the empty state (fails "focus trap"). P1-02 canvas is horizontally cut at 1100–~1245 with the 300px inspector (fails E6 "canvas не обрезан"). |
| P2 | 8 | P2-01…P2-08 (keyboard reach of the More row, EN labels, `lang`, resizer hit area, stale trap flag, focus return, storage normalisation, spec copy). |

## 2. Находки

| ID | Severity | Area | Finding | Expected | Evidence | Fix sketch |
|---|---|---|---|---|---|---|
| P1-01 | P1 | a11y / overlay | With no image open (`#attrBar` and `#tagChipsBar` both `display:none`), opening the inspector overlay at ≤1099 attaches the shared trap, but **Tab leaves the dialog**. Focus goes from `#inspectorCloseBtn` to the skip link / `#sidebarToggleBtn`. Cause: `js/ui.js:113-124` builds the focusable list with `[href]` and keeps nodes where `el.offsetParent !== null`; for SVG `<use>` `offsetParent` is **`undefined`**, so the hidden `#i-x-circle` icon (review row) becomes `last`, and `document.activeElement === last` is never true. With an image + tags visible the trap works (30/30 Tab inside), so the executor's 40/40 check missed the empty state. | ≤1100 overlay: focus is contained (exit criteria; shell-spec §6.3/§9). | 1099×800, no image, overlay open: filtered focusables = 22, last = `<use href="#i-x-circle">`, `typeof offsetParent === "undefined"`, `visibleReal` last is the close button. 3 trusted Tab presses: `OUT:A` → `OUT:sidebarToggleBtn`; `#inspector.contains(activeElement) === false`. Same session with image+tags: 30/30 `IN:`. Code: `js/ui.js:108-126`, `js/features/inspector-shell.js:296-306`. | Filter real HTML controls: `el instanceof HTMLElement && el.offsetParent !== null` (or `el.getClientRects().length > 0`), or skip `use`/`svg`. Add a browser regression: overlay + empty state, Tab from close must stay inside. Also benefits legacy dialogs whose last focusable is an icon `<use>`. |
| P2-01 | P2 | a11y | `#inspectorMoreBtn` is not reachable with the keyboard: the Phase 2 roving handler is bound to `#toolbarMoreGroup`, and Tab from the last group row closes the menu. Pointer and the toolbar toggle + `Ctrl+Alt+I` still work. | Every chrome toggle reachable | `index.html:231-237` (row is outside `#toolbarMoreGroup`); executor README §6.1; verified row has `data-inspector-toggle`, no `data-action`. | Add the chrome row to the roving order or give it a distinct tab stop in `toolbar-overflow.js` (Phase 5 a11y). |
| P2-02 | P2 | i18n | In EN the inspector is mixed-language: section titles are English, but the moved attribute buttons keep hardcoded Russian text (`трекинг`, `с предыдущим`, `интерполяция`, `из похожего`, `авто`, `аудит`, `скелет`, `вектор`, `размытие`, `версии`, `валидация`, `ко всем`; review row too). | EN surface has no RU literals | `1280-en-selected.png`; `index.html:735-738,746-750,758-759,767-770,779-781` (no `data-i18n`, only `data-i18n-tooltip`). The strings predate Phase 4 (same labels in `b4cb865:index.html`), so this is inherited debt, not a new string. `scripts/check_ui_rules.py` counts `cyrillic_html` only on lines **without** any `data-i18n*`, so these lines pass the ratchet. | Add `data-i18n` + RU/EN keys for the 12 labels and the review row; tighten `cyrillic_html` to ignore only the element that owns `data-i18n`, not the line. |
| P2-03 | P2 | a11y / i18n | `<html lang>` stays `"ru"` after switching to EN; nothing updates it on locale change (`accessible-names.js:22` reads it for `Intl`). | `lang` follows the UI locale | `document.documentElement.lang === "ru"` while `localStorage.pdb_lang === "en"` and all inspector strings are EN; grep: no `documentElement.lang` assignment in `js/**`. | Set `document.documentElement.lang` in `applyI18nToDOM()` (`i18n.js`). Pre-existing; blocks a clean a11y pass. |
| P1-02 | P1 | responsive | The 640px canvas does not fit the content column in the 1100–~1245 band and at the 380px inspector: at **1100×800 with the default 300** inspector the grid is `248px 0px 552px 300px`, `#canvasHost` is 483px wide and 682px of scroll content, the canvas is 640 (right edge 933 vs host right 766) — **167px of the image is off-screen behind an inner horizontal scroller**. At 1280/380 the host is 594 vs canvas 640; at 1280/300 the canvas is fully visible but a 19px cosmetic scrollbar remains (`#canvasCard` 682 vs host 663). shell-spec §10 also asks for a 260px inspector in 1100–1280, which is not implemented. | The canvas remains fully visible (or auto-fits) at every supported width; E6 "canvas не обрезан" | `1100×800, open`: `grid 248px 0px 552px 300px`, content `552`, host `clientW 483 / scrollW 682`, canvas `640`, canvas `right 933`, host `right 766`; `1100/380`: content 472, canvas right 933 vs content right 720; `1280/380`: host 594 vs canvas 640. Before Phase 4 the inspector column was 0, so the same viewport had 852px of content and no canvas scroll — this is a Phase 4-introduced squeeze. | Fit-to-window zoom on workspace resize (`AppState.zoom`), or implement the shell-spec §10 band (260px at 1100–1280) **and** fit the canvas; or clamp `--inspector-w` against the measured content width. Do not hide the overflow. |
| P2-05 | P2 | resize | The 8px hit area is clipped to ~5px: `.c-inspector__resizer { left:-4px; width:9px }` inside `.c-inspector { overflow:hidden }`, so it cannot be grabbed from the canvas side; the visible line sits next to the 1px border. Also `setPointerCapture` is unguarded (`inspector-shell.js:423`) and throws for a synthetic pointer (not for real input). | 8px hit area, no console error | `css/shell.css:735-745`; measured resizer `x=976.8..985.8` inside pane `x=980`; console `Uncaught NotFoundError: setPointerCapture` only with synthetic `PointerEvent`. Real pointer drag 248→380 works. | Move `overflow:hidden` to the scroll children or place the resizer as a sibling; wrap `setPointerCapture` in `try/catch`. |
| P2-06 | P2 | focus | `#inspector.__focusTrapped` remains `true` after the overlay closes (shared trap has no teardown). The column Tab guard (`inspector-shell.js:374-384`) prevents a keyboard trap — verified: Tab from the last column control leaves to `BODY` — but the flag/listener stay. | No stale trap | 1099→1280: `trapped true`, overlay `0`, Tab from `.tag-chip-add` → `BODY`. | Add a teardown or gate the shared handler by `data-inspector-overlay` (as the guard does) inside `trapFocus`. |
| P2-07 | P2 | focus return | Closing a modal opened from the overlay returns focus to `BODY`: open overlay → `+ Тег` → cancel leaves focus on `BODY`; `Settings` → Escape also `BODY`. | Focus returns to the invoker | measured `document.activeElement` after cancel/Escape = `BODY`. | Restore the trigger inside the modal close path (legacy `ui.js`), or have `inspector-shell` remember the last focus and restore it. |
| P2-08 | P2 | storage | Invalid `pdb_inspector_width` is clamped on read but left in storage (`"9999"`, `"abc"`, `"-50"` stay until the next write). | Validated/normalised key | read/reload table in §4. | Rewrite the key once on boot if `clampWidth(raw) !== raw`. |
| P2-09 | P2 | spec/UI copy | Empty-state copy and trigger diverge from shell-spec §6.1 (".c-inspector__empty «Выберите рамку»"): the implementation says «Нет открытого изображения» and appears only when `#attrBar` hides (no image). With an image and no box the bar stays active (`main.js:3578` "панель всегда активна — авто работает без выделения"). | Owner decision | `index.html:804-806`; `main.js:3575-3576`; measured C2. | Either accept the current `_refreshAttrBar` contract and update shell-spec §6.1, or add a "no box" state. Do not change `main.js` silently. |

## 3. Проверки A–I

| Check | Verdict | Evidence |
|---|---|---|
| A1 Scope: only expected files; `main.js` not grown; no new `window.*` | PASS | Phase 4 files: `css/shell.css`, `index.html`, `i18n.js`, `js/main.js`, `js/features/inspector-shell.js`, `tests/test_shell_contract.py` (+ evidence README). `js/main.js` = **12383 → 12383** lines (`git show b4cb865:js/main.js` vs HEAD); diff 2/2 (import line + deselect line). `check_ui_rules`: `window_globals 516/517`, `main_js_lines 12383/12421`. No `window.X =` in `inspector-shell.js` (contract test). `js/features/workspace-shell.js` change in the range belongs to the Phase 3 fix `4834617`, not Phase 4. |
| A2 No Phase 5/6; no status-bar removal; no motion polish required | PASS | `#statusBar` still in `index.html:571`; the legacy reduced-motion override `style.css:2043-2045` (`0.001ms !important`) is untouched, i.e. Phase 5 has not started; the only new transition is the structural `grid-template-columns` (`shell.css:250`). |
| A3 No new commands; toggles are chrome without `data-action` | PASS | `data-action` set is identical before/after: **152/152**, no added/removed actions. `#inspectorToggleBtn` / `#inspectorMoreBtn` have `data-inspector-toggle`, no `data-action`; More group still has 8 command rows (`rows` dump: async autolabel, clear, streams, tracks, video, trackMgmt, webhooks, focus). |
| B1 `#attrBar` and `#tagChipsBar` inside `#inspector`, not `.main` | PASS | `attrBar.parentElement.id === "inspector"`, `tagChipsBar.parentElement.id === "inspector"`, `document.querySelector('.main #attrBar') === null`; `tests/test_shell_contract.py:779-796` walks real containment (`_innards`). |
| B2 20 attr buttons + `behaviorSelect` + `animalIdInput` + counter/timing + tag ids present | PASS | All 24 manifest ids inside `#attrBar` (test 779); 21 button nodes = 20 manifest buttons + generated `.custom-select-trigger`; `attrCounter`, `attrTiming`, `tagChipsList`, `tagChipsBulk`, `tag-chip-add` present; duplicate ids `[]`. Behaviour verified live: select → `boxes[0].behavior` `eat→walk→eat`; ID → `101→777→101`. |
| B3 `.attr-actions` inside `#attrBar`; `_installAttrBar` validate button | PASS | `index.html:766`; exactly one `class="attr-actions"`; `#attrBar.__bound === true`; `#attrValidateBehBtn` present (insert path not triggered, already in markup). |
| B4 `#reviewActionsGroup` / `#reviewSection`; title hidden with the group | PASS | Initial: group `display:none`, section `hidden`, `display:none`. Forced `group.style.display='flex'` → section `hidden=false`, `display:flex`; back to `none` → section hidden. Observer at `inspector-shell.js:476-493`. |
| B5 Tags last; title inside the bar; add/toggle/bulk work | PASS | DOM order `#attrBar` → `#tagChipsBar` → `#inspectorEmpty`; first child `.tag-chips-title` (`inspector.tags`). Toggle `пепе` off/on changed `aria-pressed` and the count (isolated DB); bulk with 2 checked rows → «Применить к 2 изображения»; 4 rows → «Применить к 4 изображения»; `+ Тег` opens `#tagCreateModal`. |
| B6 No «Сброс», no second «Заморозить», no new command | PASS | 152/152 actions; grep of `#attrBar` text/ids shows only the 20 manifest buttons; no `data-action` toggles. |
| C1 No image: attrBar hidden, empty visible, tags hidden | PASS | `attr none`, `tags none`, `empty display:flex`, `hidden=false`, text «Нет открытого изображения», `role=status`, rect `x=981 y=96 w=299 h=704`. |
| C2 Image without box: **documented divergence** | PASS WITH NOTE | `attr display:flex`, `empty hidden`, `tags flex`, counter «выдели рамку», select/ID empty. This is `_refreshAttrBar`'s existing "panel always active" contract (`main.js:3578`); the plan's exit wording "empty appears when no box is selected" is not implemented and is recorded as P2-09, not a code defect. |
| C3 Box selected: attrBar visible, empty hidden | PASS | `selectedIndex 0`, counter «выделено: 1», `behavior "eat"`, `animalId "101"`, `empty hidden`, tags visible. |
| C4 Empty does not overlap tags; role/status | PASS | Empty is the last sibling; when it is shown, tags are `display:none` (no image) — `overlap:false`; `role="status"` and `hidden` when the bar is active. |
| D1 Sections: Объект/Быстрые/Отображение/Действия/Проверка/Теги | PASS | 5 sections + hidden review inside `#attrBar`; titles in order; tags as the last block. Computed `display:flex` for visible sections, `none` for the hidden review. |
| D2 Rows 28–30, label left / control right, 2/3-col action grids | PASS | Row heights `28`, `28`; label x `993`, control x `1077/1045`, control right `1258`; grids `130.4px 130.4px` (2 columns) ×4 (three `.c-inspector__grid` + `.attr-actions`). |
| D3 240px: no horizontal scroll/clipping; RU/EN | PASS | 240: `#attrBar scrollWidth == clientWidth == 229`, zero controls beyond the pane right edge, `+ Тег` inside (`1053..1113` in `1040..1280`), page `scrollWidth 1280`; long labels ellipsised with tooltips (RU «с предыдущим», «интерполяция»…; EN titles Object/Quick actions/…). Hidden review/timing nodes produce the only zero-rect "clipped" hits (not visible). |
| D4 Inspector/attrBar solid; computed `backdrop-filter: none`; no glass | PASS | Light `rgb(251,251,253)`, dark `rgb(35,35,37)` = `--surface-2`, `backdropFilter "none"`, divider `rgba(0,0,0,0.08)` / `rgba(255,255,255,0.1)`; scrim `rgba(0,0,0,0.24)` / `rgba(0,0,0,0.55)`. |
| D5 Focus mode hides inspector and toggles; exit restores | PASS | During: `data-focus-mode=1`, inspector/scrim/toggles `display:none`, content 1280. Exit: `open=1`, pane 300, grid `248/0/732/300`, toggle visible. |
| E1 Default 300, min 240, max 380, invalid storage clamped | PASS | Table in §4; `9999→380`, `abc→300`, `100→240`, `-50→240`, `300.7→300`, missing key→300. |
| E2 Pointer drag; 1px line + 8px hit; no selection; transition off during drag | PASS (with P2-05) | Real drag resizer→canvas: 248→380, `stored 380`, `data-resizing` removed on up; probe during drag: `transitionProperty "none" | 0s` (was `grid-template-columns | 0.18s`), `window.getSelection()` empty, restored after. Hit area effective ~5px (P2-05). |
| E3 Keyboard ±8, Home=240, End=380, `aria-valuenow` | PASS | With focus on `#inspectorResizer`: End→380/380, ArrowRight→372, Home→240, ArrowLeft→248; `aria-valuenow` follows; grid follows after the 180ms transition. |
| E4 Persist on pointerup/keyup; reload | PASS | `pdb_inspector_width` written on `pointerup`/`keyup`; reload applied 372 (and 240/380 in other runs). |
| E5 Closed/overlay: resizer hidden, not in tab order | PASS | Closed: resizer `display:none`, inspector `inert` + `aria-hidden`, programmatic focus of `#inspectorCloseBtn` and `#inspectorResizer` lands back on `#inspectorToggleBtn`; overlay: resizer `display:none`. |
| E6 240/300/380 controls do not break; canvas not clipped | **FAIL (P1-02)** | 240: no clip, grids 2-col, attrBar scrolls. 300 (1280): canvas fully visible but a 19px cosmetic `#canvasHost` H-scrollbar. 380 (1280): canvas 640 > host 594 → horizontal scroll inside the canvas. **1100/300 (a supported width): content 552, host 483, canvas 640, image cut by 167px behind an inner scroller** (before Phase 4 this viewport had 852px of content). |
| F1 Wide default open; `pdb_inspector_open`; closed column 0, content expands, inert | PASS | Default open; close → `open=0`, stored 0, after transition column 0, content 1192 at 1440 / 1032 at 1280, pane `display:none`/`inert`/`aria-hidden`, both toggles `aria-expanded=false`, focus to toolbar toggle; reload stays closed. |
| F2 ≤1099 overlay: fixed 300 + scrim; role/aria-modal; trap; Escape/scrim/close; focus return; no two traps | **FAIL (P1-01)** | Mechanics PASS: fixed 300 (`x=799` at 1099, `724` at 1024, `560` at 860), `role=dialog`, `aria-modal=true`, `aria-labelledby=inspectorTitle`, focus close, scrim, Escape/scrim/close all close with focus return to the trigger, content not squeezed, opening closes a rail panel. Trap: PASS with image+tags (30/30), **FAIL in the empty state (3/3 Tab outside)**. |
| F3 1099/1100 boundary; resize closes overlay; wide state from storage | PASS | 1100: column `248/0/552/300`, `position:relative`, `overlay=0`. From 1099 with the overlay open → 1100 closes it, restores `open=1` + 300 from storage, `role` removed, focus to toggle. Crossing down 1280→1099 hides the pane (overlay closed) until toggled — documented behavior, not an auto-open. |
| F4 Tag modal from overlay: one trap, modal works | PASS (with P2-07) | Overlay → `+ Тег`: overlay `0`, pane hidden, scrim hidden, only `#tagCreateModal` visible, focus `#newTagNameInline`, modal trapped; cancel closes. Focus lands on `BODY` afterwards (P2-07). |
| F5 Toggles sync: toolbar/More/close/shortcut; `aria-expanded` | PASS | Toolbar toggle, `Ctrl+Alt+I`, close and More row all change `data-inspector-open`/`pdb_inspector_open`; both toggles update `aria-expanded`; More row closes the menu and returns focus to `#inspectorToggleBtn`. Shortcut is ignored while focus is in an `input/select` (by design). |
| F6 Overlay and rail panel never both open | PASS | Panel images → toolbar toggle: panel `none`, overlay `1`; overlay open → click on the rail is intercepted by the 35-z scrim, overlay closes, panel does not open. No two layers in any run. |
| F7 Focus mode: overlay closed; toggles unavailable; exit restores | PASS | Overlay open at 1099 → focus mode: `overlay=0`, pane/scrim/toggles `none`, content 1099; exit → toggle back, content 1047 (overlay stays closed; manual reopen). |
| G1 `#inspector` added to deselect in one line; `main.js` not grown | PASS | `main.js:10638` same line adds `#inspector` (+ `#inspectorScrim` in the fix commit); 12383 lines before/after; no other logic. |
| G2 Header/section title/divider/empty/toolbar/attrBar/tagBar clicks keep the selection | PASS | Selected box 0: 8 targets, `selectedIndex 0` / counter «выделено: 1» after each; real CDP clicks on the header title and the divider also kept 0. |
| G3 Canvas click still clears the selection | PASS | Pointerdown on empty canvas: `-1`, counter «выдели рамку», `.box.selected` count 0. |
| H1 Phase 1–3 regressions: trash/save/attr/tags trash view; rail/panels; More; tour | PASS | Trash click → `viewMode trash`, «Содержимое корзины», tags hidden, attr hidden, empty shown; back → `main`, 4 rows, tags visible. Rail Images panel opens (role dialog, non-modal); More opens (8 rows + chrome); tour from rail expands the sidebar (`data-tour-expanded=1`, panel closed) and skips back to rail; save indicator still `.save-wrap` + 16×16 dot + `#saveIndicatorText`. |
| H2 Modals/menus/tooltips; console clean; no failed requests | PASS | Settings modal opens with trap and closes on trusted Escape; tooltip host `#global-tooltip` shows «Инспектор (⌘⌥I)»; console: 1 log (`[video/capabilities]`), 0 errors/warnings; 90 requests on the final pass, all `200`/`304`, 0 failed. (The only console errors observed were `setPointerCapture` from synthetic `PointerEvent`s dispatched by the audit; no real-input error.) |
| H3 Layout 1280/1440/1920; light/dark; RU/EN | PASS | Table in §4; no page horizontal scroll at any width; EN renders (but mixed labels — P2-02); light/dark surfaces/divider/scrim measured. |
| I1 New strings RU/EN; no hardcode; check_i18n/test_i18n green | PARTIAL | 14 new keys present in RU and EN (both blocks in `i18n.js`); `check_i18n.py` → 0; `test_i18n_contract.py` green. But the moved attribute labels remain hardcoded Russian in EN (P2-02), so the literal "no hardcode" is not met. |
| I2 Header/toggle/close/resizer/empty have names; focus ring; tab order | PASS (small note) | `h2#inspectorTitle` labels the aside; toggles/close/resizer have `aria-label` + tooltip; empty `role=status`; resizer focusable by Tab; focus ring `2px accent` with `outline-offset:-2px` (design says 2px offset — intentional due to the pane clip, note only). |
| I3 ARIA: separator values, dialog/trap, `aria-expanded` sync, inert closed | PASS | `role=separator`, `aria-orientation=vertical`, `aria-valuemin=240`, `aria-valuemax=380`, `aria-valuenow` 240–380; overlay `dialog`/`aria-modal`/`aria-labelledby`; toggles synced; closed pane `inert` + `aria-hidden`; rail panel keeps `role=dialog`/`aria-modal=false`. |
| I4 All gates | PASS | `pytest -q -m "not slow and not ml"` → **555 passed, 3 skipped** (70s); `pytest -q tests/test_shell_contract.py` → **69 passed**; `test_ui_rules + test_design_tokens + test_i18n_contract` → **18 passed**; `ruff check .` → clean; `check_ui_rules.py` → no regression (table: 0/300/78/267/79, window 516/517, main 12383/12421); `check_i18n.py` → 0; `npm run typecheck:features` → exit 0. `mypy` was not in the prescribed I4 list and was not run. |
| I5 Contract test really checks containment/ids; evidence README | PASS (coverage gap) | `_innards` performs a same-tag depth walk; `test_every_attr_id_from_the_manifest_is_inside_the_inspector` checks all 24 ids in both `#inspector` and `#attrBar`; `test_attr_bar_is_split_into_sections` uses class-token counts; `test_index_ids_are_unique`, frozen nodes, frozen modules (git baseline) are real assertions. No test covers runtime focus containment — add one with P1-01. Evidence README exists and is committed in both Phase 4 commits. |

## 4. Измерения по ширинам/состояниям

### 4.1 Ширины

| Viewport | Mode | `grid-template-columns` | Inspector | Content | Notes |
|---:|---|---|---|---:|---|
| 1920×1080 | expanded | `248px 0px 1372px 300px` | 300 @ x=1620 | 1372 | canvas 640 @ 604; page scrollW 1920 |
| 1440×900 | expanded | `248px 0px 892px 300px` | 300 @ x=1140 | 892 | canvas 640 @ 364 |
| 1280×800 | expanded | `248px 0px 732px 300px` | 300 @ x=980 | 732 | canvas 640; page scrollW 1280 |
| 1280×800 | 240 | `248px 0px 792px 240px` | 240 | 792 | no clip; labels ellipsised |
| 1280×800 | 380 | `248px 0px 652px 380px` | 380 | 652 | canvas host 594 → H-scroll (P1-02) |
| 1100×800 | expanded | `248px 0px 552px 300px` | 300 | 552 | last column width; canvas 640 > host |
| 1099×800 | forced rail, overlay closed | `0px 52px 1047.2px 0px` | hidden | 1047 | overlay is manual |
| 1099×800 | overlay open | same | fixed 300 @ x=799 | 1047 | scrim on, resizer hidden |
| 1024×768 | forced rail, overlay | same | fixed 300 @ x=724 | 972 | |
| 860×800 | forced rail, overlay | same | fixed 300 @ x=560 | 808 | toolbar 52 / one row |

No width produced `documentElement.scrollWidth > innerWidth`.

### 4.2 Состояния

| State | Measured |
|---|---|
| No image | attr `none`, tags `none`, empty `flex` (981,96 299×704), `role=status`, no overlap |
| Image, no box | attr `flex`, tags `flex`, empty `hidden`, counter «выдели рамку», select/ID empty |
| Box selected | `selectedIndex 0`, counter «выделено: 1», behavior `eat`, ID `101`, empty hidden |
| Closed | column 0, content 1032 (1280), pane `none`+`inert`+`aria-hidden`, toggles `aria-expanded=false`, stored 0, survives reload |
| Overlay | fixed 300, z 40, scrim z 35, dialog/aria-modal, focus close, content unchanged |
| Focus mode | pane/scrim/toggles `none`, content 1280; exit restores 300 |
| Light / dark | `rgb(251,251,253)` / `rgb(35,35,37)`, `backdropFilter:none`, divider `.08` / `.1` |
| Reduced motion | `.c-workspace` transition `1e-06s` (legacy override), open/close completes in <60ms |
| Persistence | `pdb_inspector_width`: 372 survives reload; 9999→380, abc→300, 100→240, -50→240, 300.7→300; `pdb_inspector_open=0` survives reload |

## 5. Скриншоты

All PNGs are in `docs/design/apple-pro-shell/evidence/2026-11-25-phase4-audit/` (untracked, captured in this audit).

| File | Proves |
|---|---|
| `1280-light-selected.png` | 300px column, five sections, `.attr-actions`, tags last, selection + values |
| `1280-dark-selected.png` | dark `surface-2`, dividers, no glass, selection |
| `1280-en-selected.png` | EN section titles / toggle / empty copy; mixed RU button labels (P2-02) |
| `1280-light-no-image.png` | empty state, attrBar/tags hidden |
| `1280-light-image-no-box.png` | image open, no box: bar active, counter «выдели рамку» |
| `1280-light-inspector-closed.png` | closed pane, content expanded |
| `1280-light-resizer-240.png` | 240px minimum, ellipsised rows, resizer focus |
| `1280-light-focus-mode.png` | focus mode hides pane and toggles |
| `1280-light-more-menu.png` | 8 command rows + inspector chrome row |
| `1280-light-tags-bulk.png` | «Применить к 2 изображения» |
| `1280-light-tags-many-240.png` | 14 chips at 240, add button inside, bar scrolls |
| `1440-light-selected.png` | wider column 892, inspector 300 |
| `1920-light-selected.png` | 1372 content, inspector 300 |
| `1099-light-overlay-closed.png` | forced rail, overlay not auto-opened |
| `1099-light-overlay-open.png` | fixed 300, scrim, dialog, close focused |
| `1099-dark-overlay-open.png` | dark scrim `.55`, solid pane |
| `1024-light-overlay-open.png` | overlay at the narrow floor |
| `860-light-overlay-open.png` | overlay at 860, one-row toolbar |

## 6. Не проверено и почему

- **Trash drag semantics** (6px threshold, ghost, lid, undo, keyboard Delete): not exercised — the module is frozen and `test_frozen_modules_are_unchanged` is green; dragging rows risked creating trash state on the isolated instance only. No evidence either way beyond the view toggle.
- **Tag create / delete / permanent delete**: only the open/cancel path of `#tagCreateModal` was exercised; no tag was created or deleted. Tag toggle off/on was exercised and restored on the isolated DB.
- **Performance** (p95 frame time, 4× CPU): not measured (no trace run).
- **1180 / 980 breakpoints** and the full overflow matrix: not measured; only 1280/1440/1920/1100/1099/1024/860.
- **Multi-select inspector values** (common attributes of several boxes): not tested; only the bulk tag text was.
- **Pre-paint flash for a stored closed/240/380 width** (executor limitation #7): not captured; requires a cold load with throttling and a frame-level capture.
- **`mypy`**: not in the prescribed I4 command list; not run.
- **Firefox/Safari**: not tested (Windows Chrome only).
- **Synthetic-only artifacts**: the audit dispatched synthetic `PointerEvent`s for the divider probe; `setPointerCapture` threw in that path (P2-05). Real `drag`, `click` and `press_key` runs produced no console error.

## 7. Долги, не блокирующие Phase 5

1. P2-02 EN labels (add `data-i18n`, tighten `cyrillic_html`).
2. P2-03 `<html lang>` on locale switch.
3. P2-01 More-row keyboard order.
4. P2-05 resizer hit area / guarded `setPointerCapture`.
5. P2-06 stale `__focusTrapped` (no functional trap thanks to the column guard).
6. P2-07 focus return after modals.
7. P2-08 storage normalisation; P2-09 empty-state copy decision; pre-paint bootstrap (executor #7); overlay covering the trailing toolbar (accepted by spec); no overlay exit animation (Phase 5).
8. Static-only contract tests: no runtime trap/selection test in `tests/`; add one with the P1 fix.

## 8. Рекомендация

1. **Fix P1-01 before declaring Phase 4 done** (it fails an explicit exit criterion): in `js/ui.js::trapFocus()` require `el instanceof HTMLElement` (or `getClientRects().length`) before `offsetParent`; add a browser/story test for "overlay + empty state, Tab from close stays inside". This also repairs the same latent defect in legacy dialogs.
2. **Fix P1-02 or accept it in writing**: fit the canvas to the content column (auto-zoom on resize) and/or implement the shell-spec §10 band (260px inspector at 1100–1280). Today 1100×800 with the default 300px inspector cuts 167px of the image behind an inner scroller; 1280/380 scrolls by 46px. This is the largest visible regression of the phase.
3. Keep the post-review fixes (`5447623`) — the scrim guard, Escape-yields-to-menu, modal guard and column-Tab release all reproduced correctly and are covered by tests.
4. Then start Phase 5 (motion + a11y). Carry P2-02/P2-03 into the Phase 5 a11y list; they are visible in the EN surface, not architectural.
5. Owner decision needed on P2-09 (empty-state copy vs `_refreshAttrBar`): it is a design contract, not an implementation slip.
6. Do not carry the executor's screenshots as proof: they are untracked, and their "40/40 Tab" claim does not hold in the empty-state overlay (see `1099-light-overlay-closed.png` state + P1-01 repro).

## 9. Fix status — 2026-11-25 (fix mode)

| ID | Status | Change | Files | Evidence |
|---|---|---|---|---|
| P1-01 | **FIXED** | `trapFocus()` may only count real HTML controls: `el instanceof HTMLElement && (el.offsetParent !== null || el === document.activeElement)`; short comment explains the SVG `offsetParent` trap | `js/ui.js` (1 logical line + 2 comment lines), `tests/test_shell_contract.py` (+23 lines) | below |
| P1-02 | **DEFERRED** | No code change. Responsive/Phase 6 work is prohibited in fix mode; needs an owner decision (fit-to-window zoom or the shell-spec §10 260px band) | — | still reproducible, see below |
| P2-01…P2-09 | **DEFERRED** | No "fix now" from the owner; findings untouched | — | original §2 evidence |
| P0 | — | None existed | — | — |

### P1-01 — FIXED

Reproduction before (1099×800, no image, inspector overlay open, focus on `#inspectorCloseBtn`):

- focusable-filter result: **22** nodes; last = `<use href="#i-x-circle">` (hidden review icon), `typeof offsetParent === "undefined"`;
- 3 trusted Tab presses: `OUT:A` → `OUT:sidebarToggleBtn`, `#inspector.contains(activeElement) === false`.

After:

- same state: **1** focusable (`#inspectorCloseBtn`); 4 Tab presses leave focus on the close button (`focusin` log `[]`, `inside: true`);
- image + tags visible at 1099: 30/30 Tab events stay `IN:` (no regression);
- wide column 1280 after a previous overlay: Tab from the last visible control (`.tag-chip-add`) leaves to `BODY` — the column is still not a keyboard trap;
- legacy dialogs benefit too: `#settingsModal` has 34 focusables; Tab from the last (`btn btn-primary`) wraps to the first and stays inside (previously an icon `<use>` could become `last` and let Tab escape);
- Escape/scrim/close and focus return unchanged (`#inspectorToggleBtn`);
- new test `tests/test_shell_contract.py::test_focus_trap_counts_only_html_controls` fails against the old filter line and passes now.

Gate delta: shell contract **69 → 70 passed**; fast suite **555 → 556 passed, 3 skipped**; targeted **18 passed**; `ruff` clean; `check_ui_rules` unchanged (0/300/78/267/79, window 516/517, main 12383/12421); `check_i18n` 0; `typecheck:features` exit 0.

Browser matrix after the fix (isolated instance, 1 project / 4 images / 14 tags):

| Area | Result |
|---|---|
| 1280/1440/1920 | `248/0/732–1372/300`, pane 300, canvas 640, page scrollW = viewport, `backdrop-filter:none` |
| 1100 | column `248/0/552/300`; P1-02 still visible (canvas right 933 > content right 800) |
| 1099 closed | rail, pane `none`, content 1047, resizer `none` |
| 1099 overlay | fixed 300 @ x=799, dialog/aria-modal, scrim, focus close, resizer `none` |
| 1024 / 860 | overlay 300 @ 724 / 560, content 972 / 808, toolbar 52 one row |
| closed | `open=0`, stored 0, column 0, content 1032, inert+aria-hidden, both toggles false, children unfocusable |
| 240/300/380 | 240: attrBar 229/229, 0 clipped controls, add chip inside; 380: 380 stored; End/Home/ArrowLeft/aria-valuenow correct |
| light/dark | `rgb(251,251,253)` / `rgb(35,35,37)`, divider `.08` / `.1`, `backdrop-filter:none` |
| RU/EN | EN inspector header/empty/toggle/resizer/sections correct; empty overlay trap contained; `<html lang>` still `ru` (P2-03, unchanged) |
| reduced motion | `.c-workspace` `1e-06s`; overlay opens/closes <80ms, focus correct |
| toggles | toolbar, More row, close, `Ctrl+Alt+I` all sync `aria-expanded` and `pdb_inspector_open`; More closes and returns focus |
| tag-create from overlay | overlay closes, only `#tagCreateModal` visible, focus `#newTagNameInline`, trap attached; cancel closes (focus `BODY` — P2-07 unchanged) |
| rail panel ↔ overlay | scrim blocks the rail click (overlay closes, panel stays `none`); panel → toolbar toggle closes the panel and opens the overlay |
| focus mode | overlay closes; pane/scrim/toggles `none`; exit restores the toggle |
| selection | real clicks on the inspector header and divider keep `selectedIndex 0`; empty canvas click → `-1` |
| tags | toggle `пепе` off→on restored; bulk text and add modal unchanged; 14 chips at 240 |
| regressions | 24 manifest ids in `#attrBar`, 20 buttons (+ generated trigger), one `.attr-actions`, validate button, review section hidden with its group, tags last with title first child, `#attrBar.__bound`, no duplicate ids, no `.main #attrBar` |
| console/network | 1 log (`[video/capabilities]`), 0 errors/warnings; 90 requests, all `200`/`304`, 0 failed |

Screenshot: `fix-1099-empty-overlay-focus.png` (empty-state overlay, close focused, post-fix). Untracked, like the rest of the audit evidence.

### P1-02 — DEFERRED

Reproduced on the post-fix tree: 1100×800 with inspector 300 → `grid 248px 0px 552px 300px`, content 552, `#canvasHost` 483 vs canvas 640 (right 933 vs host 766); at 1280/380 the host is 594 vs canvas 640. The fix is a responsive change (auto-fit zoom or the shell-spec §10 "260px at 1100–1280" band), which this fix-mode run explicitly forbids, and it changes layout policy rather than a local bug. **Owner decision required**; no code was touched.

### Residual risks / next audit

- P1-01 is fixed at the shared helper; the only risk is a dialog that relied on an SVG element being counted as focusable — none in the repo (icons are `aria-hidden`), and the settings modal now wraps correctly.
- P1-02 remains the single open P1; until it is decided, Phase 4's "canvas не обрезан" at supported widths is not satisfied.
- P2-01/P2-03/P2-09 remain visible a11y/i18n/spec debts and belong to the Phase 5 list after the owner's call on P1-02.
