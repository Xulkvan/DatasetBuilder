# Phase 4 — trailing inspector and tags (2026-11-25)

- **Phase 4 commit:** `feat(shell): add trailing inspector and tags` (the commit that
  contains this README). Parent: `c6915d9` (`Audit phase 3`).
- **Branch:** `V16-Beta`.
- **Prerequisite check:** the Phase 3 audit has **0 open P0/P1** — its single P1
  (kit dialogs did not close the rail panel) is `FIXED` in `4834617`, so Phase 4
  was allowed to start.
- **Scope:** `index.html`, `css/shell.css`, `js/features/inspector-shell.js`,
  `js/main.js` (two single-line edits, no growth), `i18n.js`,
  `tests/test_shell_contract.py`, this README.
- **Frozen files untouched:** `view-transition.js`, `drag-trash.js`,
  `drag-geometry.js`, `w2a/save-indicator.js`, `w2a/attr-bar.js`,
  `w2a/sidebar-rows.js`, `w2a/list-keyboard.js`, `w2b/trash-view.js`
  (`test_frozen_modules_are_unchanged` green), trash/save visuals, Phase 2
  toolbar behaviour, Phase 3 rail and panels.

---

## 1. Environment

| Item | Value |
|---|---|
| OS | Windows 11 |
| Python | `C:\Program Files\Python313\python.exe` (3.13) |
| App instance | `http://127.0.0.1:8014`, `DATA_ROOT=%TEMP%\pdb-phase4`, `DEBUG=0` |
| Browser automation | `playwright` MCP (headless Chromium, per-stage fresh page) |
| DB | shared MySQL from `.env` (as in the Phase 3 audit) — read-only except the tag chip toggle, which was toggled back (§5.4) |

Screenshots were taken at 1280/1440/1920 (column), 1100 (last column width), and
1099/1024/860 (overlay). PNGs are **untracked on purpose** (not staged).

---

## 2. What changed

### 2.1 DOM (`index.html`)

- `#attrBar` and `#tagChipsBar` were **moved** out of `<main>` into
  `aside.c-inspector#inspector` — the same live nodes, same ids, same
  `data-action`s, same `style.display` logic. `.attr-bar` / `.tag-chips-bar`
  legacy aliases are kept.
- `#attrBar` is split into five sections plus a meta strip, every control kept:
  `attrSectionObject` (behaviour, animal ID + new/clear, tracking, link previous,
  interpolation, smart copy), `attrSectionQuick` (auto behaviour, audit, skeleton
  pose, delete skeleton, vector), `attrSectionDisplay` (blur mode, clear blur),
  `attrSectionActions` (snapshot, versions, validation, apply all — inside the one
  `.attr-actions` container `_installAttrBar` needs), `reviewSection` wrapping the
  untouched `#reviewActionsGroup`, and `#attrSectionMeta` (`#attrCounter`,
  `#attrTiming`). 20 manifest buttons + 2 fields + 2 displays, no new command.
- `#tagChipsBar` is the last block, with a new first child
  `.tag-chips-title` (`data-i18n="inspector.tags"`) so the title hides with the bar.
- Inspector chrome: `#inspectorTitle` (`h2`), `#inspectorCloseBtn`,
  `#inspectorResizer` (`role="separator"`, 240/380/300, `tabindex="0"`),
  `#inspectorEmpty` (`role="status"`, `hidden`). Static `aria-hidden` removed;
  `aria-labelledby="inspectorTitle"` added. `#inspectorScrim` is a sibling.
- Toggles: `#inspectorToggleBtn` in `.c-toolbar__trailing` before `#exportBtn`
  and `#inspectorMoreBtn` in the More menu **outside** `#toolbarMoreGroup`. Both
  are chrome: `data-inspector-toggle`, `aria-controls="inspector"`,
  `aria-expanded`, `aria-label` + tooltip, no `data-action`.
- New sprite symbol `#i-panel-right` (24×24, `currentColor`, stroke 1.75).

### 2.2 CSS (`css/shell.css`)

- `--inspector-w` (default 300px) drives the last workspace column via
  `--inspector-col`; `html[data-inspector-open="0"]` collapses it to 0.
- Inspector: solid `--surface-2`, 1px left divider, `z-index: 20`, flex column,
  44px header (11px uppercase title), scrolling `#attrBar`, tag block last
  (`max-height: 40%`), calm empty state, no glass, no `backdrop-filter`.
- Legacy card neutralised **scoped** (`#attrBar` keeps glass/radius/shadow rules
  in `style.css`): radius 0, no shadow, no max-width, margins 0.
- Rows: label left / control right, 28px; action buttons in a 2-column grid with
  `min-width: 0` and ellipsis + tooltips.
- Resizer: 1px line + 8px hit area, `col-resize`, visible focus ring, wide+open only.
- Overlay `@media (width < 1100px)`: fixed 300px pane (`z-index: 40`), scrim
  (`z-index: 35`, `--modal-backdrop`, no blur), last grid column 0, content not
  squeezed.
- Focus mode hides the pane, the scrim and both toggles.
- `180ms --ease-emphasized` grid transition, disabled by `html[data-resizing="1"]`
  and by `prefers-reduced-motion`.
- No `!important`, raw hex, inline style or `transition: all`.

### 2.3 Module (`js/features/inspector-shell.js`)

Imported from the existing side-effect import line in `js/main.js`. Idempotent
(`data-inspector-ready`), no `window.*`, strict JSDoc.

- Width: `pdb_inspector_width`, clamp 240–380, default 300, applied via
  `--inspector-w`; pointer drag with capture (`data-resizing` off-transition,
  persist on pointerup); keyboard `ArrowLeft/Right` ±8 (left = wider),
  `Home`=240, `End`=380, persist on keyup, `aria-valuenow` in sync.
- Wide: `data-inspector-open` 0/1 + `pdb_inspector_open`; a closed pane is
  `inert` + `aria-hidden` (not in the tab order). Toggles never steal focus;
  close returns focus to a visible toggle.
- Narrow: `data-inspector-overlay` 0/1 (transient), fixed 300px + scrim,
  `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, focus on the close
  button, `trapFocus` from `js/ui.js`, Escape and scrim click close and return
  focus to the trigger. `pdb_inspector_open` is never written from the narrow
  path; crossing 1100 closes the overlay and restores the stored wide state.
- Mutex: opening the overlay closes a rail panel / the More menu through their
  own Escape contract (no Phase 3 state is written from this module).
- Opening a modal/sheet from the overlay closes the overlay first (single trap).
- Empty state: `MutationObserver` on `#attrBar` mirrors `display` into
  `#inspectorEmpty`. `#reviewSection` is hidden exactly while
  `#reviewActionsGroup` is hidden. Neither `_refreshAttrBar` nor `renderTagChips`
  was touched.

---

## 3. Commands and actual output

```text
$PY -m pytest -q -m "not slow and not ml"        551 passed, 3 skipped in 69.97s
$PY -m pytest -q tests/test_shell_contract.py     65 passed in 1.73s
$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                                  18 passed in 6.34s
$PY -m ruff check .                               All checks passed!
$PY scripts/check_ui_rules.py                     emoji 0/0 | inline 300/300 | !important 78/78
                                                  patch 267/267 | raw hex 79/79 | cyrillic 0/0
                                                  window 516/517 | main.js 12383/12421
                                                  OK: no UI debt regression.
$PY scripts/check_i18n.py                         OK: no new untranslated strings (baseline: 0)
npm run typecheck:features                        tsc --noEmit, exit 0 (no output)
```

`js/main.js`: one import appended to the existing side-effect import line and
`|| el.closest('#inspector')` added to the existing deselect guard — 12383 lines
before and after (baseline 12421).

---

## 4. Browser matrix

### 4.1 Geometry

| Width | Mode | `grid-template-columns` | Inspector | Notes |
|---:|---|---|---|---|
| 1920 | expanded | `248px 0px 1372px 300px` | 300 @ x=1620 | column |
| 1440 | expanded | `248px 0px 892px 300px` | 300 @ x=1140 | column |
| 1280 | expanded | `248px 0px 732px 300px` | 300 @ x=980 | column |
| 1100 | expanded | `248px 0px 552px 300px` | 300 @ x=800 | still a column |
| 1099 | forced rail | `0px 52px 1047.2px 0px` | hidden | overlay closed on load/resize |
| 1099 | overlay open | `0px 52px 1047.2px 0px` | fixed 300 @ x=799 | scrim on, content 1047 |
| 1024 | overlay open | `0px 52px 972px 0px` | fixed 300 @ x=724 | |
| 860 | overlay open | `0px 52px 808px 0px` | fixed 300 @ x=560 | |
| 1280 | resized | `248px 0px 652px 380px` / `…792px 240px` | 380 / 240 | clamped 240–380 |

No width produced a horizontal page scroll (`documentElement.scrollWidth ==
innerWidth` at every step).

### 4.2 Behaviour

| Check | Result |
|---|---|
| 20 attr buttons + 2 fields + 2 displays + tags inside `#inspector` | 21 button nodes in `#attrBar` = the 20 manifest buttons + the `.custom-select-trigger` that `upgradeSelect` generates; every manifest id present |
| Sections | `attrSectionObject`, `attrSectionQuick`, `attrSectionDisplay`, `attrSectionActions`, `reviewSection`; titles Объект / Быстрые действия / Отображение / Действия / Проверка |
| `.attr-actions` | one container inside `#attrBar`; `_installAttrBar` finds it (validate button already present) |
| box selected | `#attrBar` visible (`display:''` → flex), `#inspectorEmpty` hidden, counter «выделено: 1» |
| no box, image open | `#attrBar` stays **active** (auto works without a box — documented behaviour of `_refreshAttrBar`), counter «выдели рамку», empty state hidden |
| no image | `#attrBar display:none`, `#tagChipsBar display:none`, `#inspectorEmpty` shown («Нет открытого изображения»), `role="status"` |
| tags | bar `display:flex`, title «Теги» visible, bar is the last child of `#inspector`, `+ Тег` opens `#tagCreateModal` |
| review | `#reviewActionsGroup` is `display:none` (unchanged legacy state) → `#reviewSection` hidden with it, no empty title |
| empty state / review observers | driven only by mutations of `#attrBar` / `#reviewActionsGroup` |
| resize pointer | drag → `data-resizing=1`, transition `none`, `aria-valuenow` 340 → 380; drag past the minimum clamps at 240; `pdb_inspector_width` = 380 / 240 |
| resize keyboard | `End` 380, `ArrowRight` 372, `ArrowLeft` 380 (clamp), `Home` 240; stored on keyup |
| persistence | reload → `--inspector-w: 240px`, inspector 240 |
| 240px | `#attrBar` `scrollWidth == clientWidth` (257), zero clipped buttons, labels ellipsised with tooltips |
| wide close | `data-inspector-open=0`, column 0, pane `display:none` + `inert` + `aria-hidden=true`, both toggles `aria-expanded=false`, `pdb_inspector_open=0` |
| closed pane tab order | 0 of 45 Tab presses landed inside `#inspector` |
| shortcut `Ctrl+Alt+I` | opens/closes; ignored while focus is in an input/select (verified: parked on `#selectAllCheck` it does nothing) |
| More row | `role=menuitem`, `data-inspector-toggle`, no `data-action`, **outside** `#toolbarMoreGroup` (group still has exactly 8 command rows); activation closes the menu and toggles the pane, focus back on `#toolbarMoreBtn` |
| overlay | `position:fixed`, 300px, `role=dialog`, `aria-modal=true`, `aria-labelledby=inspectorTitle`, focus on `#inspectorCloseBtn`, `trapFocus` attached (`__focusTrapped`) |
| focus trap | 40/40 Tab presses stayed inside the overlay |
| Escape / scrim | both close; focus returns to `#inspectorToggleBtn` |
| tag modal from overlay | overlay closes first (`data-inspector-overlay=0`, pane `display:none`, scrim hidden), only `#tagCreateModal` keeps the trap, focus in the modal, cancel restores |
| rail panel ↔ overlay | panel open (`images`) + `Ctrl+Alt+I` → panel `none`, overlay open, focus on close; toolbar toggle path behaves the same |
| selection guard | `pointerdown` on the header / a section title / the divider keeps `State.selectedIndex`; a control click on the canvas still clears it (`-1`) |
| focus mode | `Ctrl+\` → `data-focus-mode=1`, pane and both toggles `display:none`, main 1280; exit restores the 300px column and the toggles |
| tags toggle | chip `пепе` on project 14: `aria-pressed false → true` (count 1 → 2), second click back to `false` (count 1) — DB restored |
| tags bulk | two checked rows → «Применить к 2 изображения» in `#tagChipsBulk`, title still visible |
| RU/EN | RU «Инспектор / Объект / … / Теги / Нет открытого изображения»; EN «Inspector / Object / Quick actions / Display / Actions / Review / Tags / No image open / Hide inspector»; zero clipped spans, no page scroll |
| light/dark | light inspector/bar `rgb(251,251,253)`; dark `rgb(35,35,37)` = `--surface-2`; divider `rgba(255,255,255,0.1)`; `backdrop-filter:none` in both |
| scrim colours | light `rgba(0,0,0,0.24)`, dark `rgba(0,0,0,0.55)` (`--modal-backdrop`), no blur |
| reduced motion | `prefers-reduced-motion: reduce` → close/open completes instantly at 60ms (0 → 300), `.c-workspace` transition collapsed by the legacy global override (Phase 5 replaces it), no travel |
| console / network | 0 errors, 0 warnings, 0 page errors, 0 failed requests, 0 HTTP ≥ 400 during the full interaction pass (image + box + inspector toggles + More + command palette) |

### 4.3 Audit fixes (2026-11-25, post-review)

A fresh-context review of the phase commit reproduced five integration defects; all are fixed and re-measured in the same browser session.

| # | Defect | Repro (before) | After |
|---|---|---|---|
| 1 | Clicking the scrim cleared the box selection (the scrim is a sibling of `#inspector`, so the global deselect did not ignore it) | overlay → scrim click: `State.selectedIndex 0 → -1`, counter «выдели рамку» | `selectedIndex` stays 0, counter «выделено: 1», focus back on `#inspectorToggleBtn`; `#inspectorScrim` added to the same deselect line |
| 2 | `Escape` in the overlay closed the pane and left the portaled behaviour listbox floating | listbox open → Escape: overlay `0`, `.custom-select.open` still true, menu `display:block`, trigger `aria-expanded=true`, pane hidden | 1st Escape closes only the listbox (overlay `1`, menu closed, focus on the close button); 2nd Escape closes the pane |
| 3 | After one overlay open, the wide column kept the shared `trapFocus` listener (no teardown) → Tab could never leave the pane (WCAG 2.1.2) | trap attached, Tab from the last pane control wrapped back to the resizer | Tab from the last pane control leaves the pane (focus → body/toolbar); the overlay still traps 20/20 |
| 4 | `Ctrl+Alt+I` acted while a dialog was open (wide path collapsed the column and pulled focus out of the dialog) | modal open, shortcut → `data-inspector-open 1 → 0`, `pdb_inspector_open 0`, focus on the toolbar toggle | dialog open, shortcut → state unchanged (`open=1`, `stored=1`), focus stays on the modal button; the overlay path also refuses (`overlay=0`); after closing the dialog the shortcut works again |
| 5 | The tag block inherited `flex-wrap: wrap`, so many tags wrapped into a second column and pushed `+ Тег` outside the 300px pane | 14 chips at 240px: `+ Тег` measured `x=1276` (outside the pane) | `flex-wrap: nowrap` + `min-height:0` + non-shrinking children: 14 chips at 240px, add button `x=1053` inside the pane (1040–1280), block scrolls (`272 > 230`), no page scroll |

New screenshot: `1280-light-tags-many-240.png` (14 chips at the 240px minimum).
New contract tests: `test_inspector_and_scrim_are_in_the_global_deselect_ignore_list`,
`test_escape_yields_to_an_open_menu_or_popover`,
`test_open_overlay_refuses_while_a_modal_owns_the_screen`,
`test_focus_trap_is_released_when_the_pane_is_a_column`,
`test_tag_block_never_wraps_into_a_second_column`.


---

## 5. Findings

### 5.1 Phase 3 regression found and fixed (P1 class)

`grid-template-columns` reserves a **0px rail column** at index 2, but the rail is
`display:none` in the expanded mode, so CSS auto-placement dropped `.main` into
that 0px column: at 1280 expanded the content pane measured **48px** wide and the
canvas was overflowed/clipped. The Phase 3 audit measured only the grid template
and the sidebar, so this went unnoticed (`1280-light-expanded.png` in
`evidence/2026-11-25-phase3/` shows the empty content area).

Phase 4 makes the placement explicit for all four panes
(`.c-workspace > .c-sidebar|.c-rail|.c-content|.c-inspector { grid-column: 1|2|3|4 }`)
and pins `.main` to column 1 in focus mode. Verified: content 732px at 1280,
1047px at 1099, 1280px in focus mode. This was required for Phase 4's own exit
criteria (inspector in the last column, content not squeezed), so it was fixed
here rather than carried forward.

### 5.2 Default width bug caught during verification

`clampWidth(localStorage.getItem(...))` turned the missing key (`null`) into `0`
and clamped it to 240. `readWidth()` now returns 300 when the key is absent.

### 5.3 Empty-state semantics

The empty state appears when `#attrBar` hides itself, i.e. when **no image is
open**. With an image open and no box selected the bar stays fully active, which
is the documented `_refreshAttrBar` contract ("панель всегда активна — авто
работает без выделения"). The copy therefore says «Нет открытого изображения»,
not «Выберите рамку»; changing that is a separate owner decision.

### 5.4 Shared data touched

Only the tag chip on project 14 was toggled (on, then off) to prove
`renderTagChips` wiring; the chip count returned to its original value (1).
Project 12 has no tags, and no image, annotation or trash row was created,
edited or deleted by this phase.

---

## 6. Known limitations

1. **More-row keyboard reach.** `#inspectorMoreBtn` lives outside
   `#toolbarMoreGroup`, so the Phase 2 roving-key handler (bound to the group)
   does not walk to it, and Tab from the last group row closes the menu. The row
   is pointer-reachable; keyboard users have the toolbar toggle and `Ctrl+Alt+I`.
   Fixing the roving order means editing Phase 2 `toolbar-overflow.js`, which is
   out of scope for this phase.
2. **Label ellipsis at 240px.** Long action labels («с предыдущим»,
   «интерполяция») are ellipsised at the minimum width; the tooltip carries the
   full name. No text overflows the pane.
3. **Grid transition under reduced motion** is still collapsed by the legacy
   global `0.001ms !important` override in `style.css`; Phase 5 replaces it with
   per-component rules.
4. **Overlay covers the trailing toolbar.** A fixed 300px pane above the toolbar
   is what `shell-spec.md` §6.3 asks for; the primary action is reachable after
   closing the pane (Escape, scrim, close button, or the still-visible toggle).
5. **No exit animation** for the overlay (Phase 5 motion pass).
6. **Resizer hit area is ~5px, inside the pane.** `left: -4px` is clipped by the
   pane's `overflow: hidden`, so the divider cannot be grabbed from the canvas
   side and the `::before` line sits next to the `border-left` (2px separator).
   Pointer drag and keyboard work; widening the hit area needs the clip moved to
   the scroll children (owner call).
7. **No pre-paint state bootstrap.** `<html data-inspector-open="1">` is the
   first paint; a user with `pdb_inspector_open=0` (or a 240/380 width) sees one
   frame of the 300px column before the module applies the stored state. Fixing
   it needs a line in `js/theme-init.js`, outside this phase's file set.
8. **Focus-mode and breakpoint handoffs** rely on the browser: entering focus
   mode with focus inside the pane (or crossing 1100 with focus in the overlay)
   lands focus on `<body>`. The sidebar has the same pre-existing behaviour in
   `js/theme.js`.
9. **No behavioural unit test for the state machine** (`clampWidth`,
   `readOpen`, overlay transitions). The new contract tests are DOM/source
   assertions plus the browser matrix above; `tests/js/*.test.mjs` (fake DOM)
   is available for a follow-up.
10. **Both inspector toggles are not tinted while the pane is open.** §3.1 asks
    for "selected = tint + accent icon"; the sidebar toggle has the same gap, so
    this rides with the Phase 5 a11y/motion pass.


---

## 7. Screenshots

`docs/design/apple-pro-shell/evidence/2026-11-25-phase4/` (untracked, not staged)

| File | What it proves |
|---|---|
| `1280-light-selected.png` | 300px column, five sections, meta strip, tags last |
| `1280-light-image-no-box.png` | image open, no box: bar active, counter «выдели рамку» |
| `1280-light-no-image.png` | no image: calm empty state, tags hidden |
| `1280-light-inspector-closed.png` | closed pane, content takes the full column |
| `1280-light-resizer-240.png` | 240px minimum, ellipsised rows, resizer focus ring |
| `1280-light-more-menu.png` | More with 8 command rows + the inspector chrome row |
| `1280-light-tags.png` | a real project tag chip in the inspector |
| `1280-light-tags-bulk.png` | «Применить к 2 изображения» bulk text |
| `1280-light-focus-mode.png` | focus mode hides pane and toggles |
| `1280-light-reduced-motion.png` | reduced motion state after an instant open |
| `1280-dark-selected.png` | dark theme, solid surface-2, visible dividers |
| `1280-en-selected.png` | EN locale, no clipped text |
| `1440-light-selected.png`, `1920-light-selected.png` | wider columns |
| `1100-light-selected.png` | last width that still uses a column |
| `1099-light-overlay-closed.png` | forced rail, overlay not opened by resize |
| `1099-light-overlay-open.png` | fixed 300px pane, scrim, close focused |
| `1099-light-tag-modal.png` | tag modal over the closed overlay |
| `1024-light-overlay-open.png`, `860-light-overlay-open.png` | narrow overlay |
| `1024-dark-overlay-open.png` | dark scrim `rgba(0,0,0,0.55)` |
| `1280-light-tags-many-240.png` | 14 tag chips at the 240px minimum (audit fix 5) |
