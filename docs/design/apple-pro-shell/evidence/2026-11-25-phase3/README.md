# Phase 3 evidence — rail and floating panels

- **Date:** 2026-11-25
- **Branch:** `V16-Beta`
- **Commit:** `feat(shell): add rail and floating panels` (this commit)
- **Precondition:** `docs/design/apple-pro-shell/evidence/2026-11-25-phase2-audit/AUDIT.md`
  reports **P0 = 0, P1 = 0 open**. P1-01 and P1-02 were fixed in `3c76a31`;
  Phase 3 was started only after that.
- **Environment:** Windows 11, Python 3.13 (`C:\Program Files\Python313\python.exe`),
  Node/tsc from `node_modules`, Chrome via `chrome-devtools` MCP and Playwright MCP
  for screenshots. Isolated instance `127.0.0.1:8013` with
  `DATA_ROOT=%TEMP%\pdb-phase3`; `data/dataset.db`, `uploads/` and `thumbs/` were
  copied there. The user's server on `:8000` and `data/dataset.db` were not touched.

---

## 1. Scope

Changed/added:

| File | Change |
|---|---|
| `index.html` | `data-shell-mode`/`data-rail-panel` defaults, `nav.c-rail#shellRail`, panel/section ids, enabled `#sidebarToggleBtn`, `#i-home` and `#i-upload` sprite symbols. |
| `css/shell.css` | Four-column workspace, 52px rail, rail rules, fixed floating panels, arrow, focus mode, tour override, instant mode. |
| `js/features/workspace-shell.js` | New module: mode/storage, forced rail, trash placement, panels, focus/outside/Escape closing, trash pre-hook, tour override. |
| `js/main.js` | One side-effect import appended to the existing import line; line count unchanged (12 383). |
| `i18n.js` | `sidebar.rail.aria`, `.home`, `.expand`, `.collapse` in RU and EN. |
| `tests/test_shell_contract.py` | 23 Phase 3 contract checks (DOM, classes, CSS guardrails, module wiring, frozen-file hashes via git). |

Not touched: `view-transition.js`, `drag-trash.js`, `drag-geometry.js`,
`w2a/save-indicator.js`, `w2a/attr-bar.js`, `w2a/sidebar-rows.js`,
`w2a/list-keyboard.js`, `w2b/trash-view.js`, `TOUR_STEPS`, `_tourRender`,
`#attrBar`, `#tagChipsBar`, `style.css`, `css/components.css`.

The frozen-module check is executable:
`tests/test_shell_contract.py::test_frozen_modules_are_unchanged` compares each
file byte-for-byte (normalised line endings) with `3c76a31`.

---

## 2. Behaviour

### Mode, storage, forced rail

- `pdb_shell_mode` is validated on read: only `expanded` / `rail`; anything else
  is `expanded`.
- At `width >= 1100px` the stored mode is applied; the toolbar toggle writes the
  new mode and `#railExpandBtn` returns to `expanded`.
- At `width < 1100px` the rail is forced. The stored value is read but not
  rewritten. Crossing the boundary closes the open panel and restores the stored
  mode when there is room.
- `#sidebarToggleBtn` is a real control at every width: wide — expand/collapse;
  narrow — opens/closes the home panel, with `aria-controls="brandPanel"` and
  `aria-expanded` following the panel. A visible control never silently no-ops.
- `#railExpandBtn` is hidden below 1100px: there is nothing to expand there, so a
  disabled/no-op control is not left in the rail.

### Trash placement

The original `.sidebar-trash` wrapper (button + badge + lid) is **moved**, never
cloned. Expanded: after `#projectsSectionTitle`. Rail: into
`[data-rail-slot="trash"]`. Listeners, `aria-pressed`, badge observer and the
composed accessible name survive because the node is the same
(EN rail read back `Trash, 18 items`).

### Panels

- The live `.brand` (home) and `.sidebar-body` (projects/upload/images) become
  `position: fixed` panels at `left: 52px`, `288px` wide,
  `max-height: min(70vh, 520px)`, `z-index: 40`, solid `--surface-1`, no
  `backdrop-filter`. Only the requested section is displayed.
- One panel at a time. Same rail button closes; another switches. Non-modal:
  `role="dialog"`, `aria-modal="false"`, `aria-labelledby` to the live title.
  No focus trap.
- Focus enters the first interactive element; Escape and a repeat click return
  focus to the trigger. An outside click closes without stealing focus. If the
  trigger becomes hidden (mode/focus-mode change), focus goes to
  `#sidebarToggleBtn`, never to an invisible panel.
- Closes on outside pointerdown, Escape (only when no modal/menu/palette is
  open), mode change, focus mode, a modal/sheet/palette opening, or the toolbar
  More menu opening. Filter/sort menus opened **inside** the Images panel do not
  close it; Escape is left to the open menu first.
- Opening animates opacity + 2px `translateX` with `--dur-fast`; reduced motion
  uses opacity only; `html[data-instant="1"]` disables the panel animation.

### Trash pre-hook

A document-capture `click` on `#trashToggleBtn` opens the Images panel with
`data-instant="1"` when the shell is in rail mode and Images is not already open.
It never calls `preventDefault`/`stopPropagation`; `view-transition.js` then runs
unchanged. If Images is already open, the hook does nothing.

### Tour

- `#tourBtn` capture: in rail mode set `html[data-tour-expanded="1"]`, close the
  panel, do not change `pdb_shell_mode` or the tour code.
- `.tour-overlay.active` is observed (including the first-visit auto-tour). The
  same expansion happens and a `resize` is dispatched after a frame so
  `_tourRender` re-measures; `TOUR_STEPS`/`_tourRender` are untouched.
- When `.active` is removed, `data-tour-expanded` is removed and the rail returns
  at narrow widths.

---

## 3. Decisions made during execution

1. **Static trash location vs contract wording.** Phase 3.1.5 keeps
   `.sidebar-trash` in the Projects header for the expanded default. The rail
   therefore contains the empty `[data-rail-slot="trash"]` in static HTML; JS
   moves the live node at runtime. The contract test asserts the slot plus
   exactly one `#trashToggleBtn`, not literal static containment.
2. **Breakpoint query.** `(width < 1100px)` is used in JS and CSS instead of
   `(max-width: 1099px)`. In the audited environment DPR/zoom produced
   `1099.000016` CSS px, which is not `<= 1099`; the range form expresses the
   intended "below 1100" exactly and still keeps 1100 wide.
3. **Expand at ≤1099.** Hidden with CSS (one of the two allowed options in
   Phase 3.2.7). Hovering/focusing a control that cannot work would be a lie.
4. **Panel arrow.** Painted by `.c-sidebar::before` (fixed, `z-index: 41`) rather
   than the panel's own `::before`: the panel scrolls (`overflow: auto`) and
   would clip a 9px square placed outside its box.
5. **Toolbar More closes the panel.** In addition to the required
   modal/sheet/palette observer, a class observer on `#toolbarMoreMenu` closes
   the panel when More opens by keyboard. Filter/sort popovers are not observed
   and not blanket-closed.

---

## 4. Commands and actual output

```powershell
$PY = "C:\Program Files\Python313\python.exe"
& $PY -m pytest -q -m "not slow and not ml"
# 536 passed, 3 skipped in 65.70s

& $PY -m pytest -q tests/test_shell_contract.py
# 50 passed in 1.73s

& $PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
# 18 passed in 6.25s

& $PY -m ruff check .
# All checks passed!

& $PY scripts/check_ui_rules.py
# emoji 0/0, inline_css 300/300, important_css 78/78, patch_tags 267/267,
# raw_hex_css 79/79, cyrillic_html 0/0, window_globals 516/517 (-1),
# main_js_lines 12383/12421 (-38) -> OK: no UI debt regression.

& $PY scripts/check_i18n.py
# OK: no new untranslated strings (legacy baseline: 0).

npm run typecheck:features
# tsc --noEmit -p tsconfig.features.json -> exit 0
```

`js/main.js` diff is 1 insertion / 1 deletion; the file stays at 12 383 lines.
The tests use the existing manifest (19 toolbar commands); no command was added,
removed or duplicated.

---

## 5. Browser matrix

Chrome via `chrome-devtools`, RU, light unless stated, isolated instance. Values
from `getComputedStyle`/`getBoundingClientRect`.

| Width | Mode | Grid columns | Sidebar | Rail | Toolbar | docSW/CW |
|---:|---|---|---:|---|---|---|
| 1280 | expanded | 248 / 0 / 1032 / 0 | 248 | hidden | 52, one row | 1280/1280 |
| 1280 | rail | 0 / 52 / 1228 / 0 | 0 | 52 | 52, one row | 1280/1280 |
| 1100 | expanded (stored) | 248 / 0 / 852 / 0 | 248 | hidden | 52 | 1100/1100 |
| 1099 | forced rail | 0 / 52 / 1047.2 / 0 | 0 | 52 | 52 | 1099/1099 |
| 1024 | rail | 0 / 52 / 972 / 0 | 0 | 52 | 52 | 1024/1024 |
| 980 | rail | 0 / 52 / 928 / 0 | 0 | 52 | 52 | 980/980 |
| 860 | rail | 0 / 52 / 808 / 0 | 0 | 52 | 52 | 860/860 |

At 1099 the stored preference stayed `expanded`; at 1100 it was restored.
`#railExpandBtn` read `none` at 1099/1024/980/860 and `inline-flex` at 1100/1280.

Panel geometry (1280, rail): home `x 52, y 52, 288 × 102`; projects
`52, 84, 288 × 167`; upload `52, 116, 288 × 225`; images
`52, 148, 288 × 520`. Each panel shows exactly its own section (the other two
read `display: none`). All four are `position: fixed`, `overflow: auto`, solid
`--surface-1`, dark `rgb(28, 28, 30)`, `backdrop-filter: none`, `z-index: 40`.
At 860/980/1024/1099 the Images panel stayed `x 52, y 148, 288 × 520` and
`right/bottom` were inside the viewport (`clipped: false`).

Focus-first read-back: home → `.version-badge`; projects → the first project row;
upload → the video-extract button; images → `#selectAllCheck`. None of them
focused the panel container.

With `data-instant="1"` (trash pre-hook) the panel computed
`animation-name: none`, so only the trash crossfade runs.

Focus mode at 1024: columns `1024px`, sidebar `none`, rail `none`, panel `none`,
focus moved to `#sidebarToggleBtn` when the panel had focus.

Tour at 1024 from rail: `data-tour-expanded="1"`, sidebar 248, rail `none`,
stored mode untouched; step 1 spotlight `x 18, y 187, w 77` over
`#projectsSectionTitle` (`x 24, y 193, w 65`). The first-visit auto-tour produced
the same state and the same step-1 geometry. `_tourEnd()` restored the rail.

Trash in rail: click opens Images instantly (`data-instant="1"`), title becomes
«Содержимое корзины», `aria-pressed=true`, 18 trash rows; a second click returns
the list while the panel stays. Escape removes `data-instant`.

Drag in rail: pointer drag from an Images row produced the ghost,
`body.is-dragging`, the panel stayed open; drop showed the toast
«В корзину: 1 изображение / Отменить», badge 18 → 19; Ctrl+Z restored it to 18.
Pointer cancel returns the ghost and keeps the row.

Console after reload: no error/warn/assert messages. Network: 103 requests,
all 200/304, 0 failed.

### Screenshots

Screenshots are saved in this folder but are **not staged** (owner permission
pending): `1280-light-expanded.png`, `1280-light-rail.png`,
`1280-light-home-panel.png`, `1280-light-projects-panel.png`,
`1280-light-upload-panel.png`, `1280-light-images-panel.png`,
`1280-dark-images-panel.png`, `1280-light-trash-view.png`,
`1280-light-drag-to-trash.png`, `1280-en-images-panel.png`,
`1100-light-images-panel.png`, `1099-light-images-panel.png`,
`1024-light-images-panel.png`, `980-light-images-panel.png`,
`860-light-images-panel.png`, `1024-light-tour-step1.png`,
`1024-light-focus-mode.png`.

Note: the long-running Chrome DevTools session used for functional checks had an
occluded window, where Chrome suspends CSS animation start; `Page.captureScreenshot`
also timed out (even on `about:blank`). The captures above were taken with the
Playwright MCP browser after finishing any pending animation; the functional
state was measured in the Chrome session (both browsers load the same files from
`:8013`).

---

## 6. Fresh-context review fixes

The final review and the closing browser pass found six issues. Each has a
static contract test in `tests/test_shell_contract.py`:

1. **`data-instant` lost the cascade.** The panel rule set the `animation`
   shorthand at a higher specificity than the first instant rule, so the trash
   pre-hook still animated the panel. The instant rule now includes
   `[data-shell-mode="rail"]`, `.c-window`, `.c-workspace` and declares
   `animation: none`; the browser read back `animation-name: none`.
2. **Escape died after one project modal.** A hidden `.class-search-menu` node
   survives the modal; the bare guard matched it forever. The guard is now
   `.class-search-menu:not([hidden])`. Verified with a hidden survivor in the
   DOM: Escape still closes the panel.
3. **`focusFirst` trusted the first DOM match.** The hidden Projects section is
   first in DOM order, so Upload/Images focused the panel container. It now
   walks all candidates and skips `offsetParent === null`. Verified: images →
   `#selectAllCheck`, upload → the video button, projects → the first row.
4. **Only one section was requested, two were shown.** `#imagesSection` has an
   ID-specific legacy `display:flex`, which beat the class-only rail hide rule;
   the Projects/Upload panels included the image list. The hide rule now names
   the three section ids. Panel heights corrected: projects 167, upload 225,
   images 520.
5. **Tour showed a sidebar without its trash.** The tour override is CSS-only;
   the trash stayed in the hidden rail. `data-tour-expanded` now also moves the
   trash to the Projects header (and back on tour end), and
   `#sidebarToggleBtn` reports `aria-expanded="true"` while the wide layout is
   visibly expanded by the tour.
6. **Width-driven mode change could drop focus.** Focus on a sidebar row (when
   the rail is forced) or on the reparented trash is now rescued: the toggle, or
   the same trash button after the move.

The Projects/Upload/Tour screenshots were recaptured after fix 4/5.

---

## 7. Known limitations / deferred

- Rail panel **close** is instant; only the open transition is implemented. The
  close fade belongs to Phase 5 motion.
- Drag-to-project in rail remains deferred (one panel at a time, D2/D18).
- Two panels at once are not supported.
- No inspector, no tags move, no status-bar removal: Phase 4/5 territory.
- `--rail-panel-top` / `--rail-panel-arrow-y` are runtime CSS properties set on
  `html`; the static HTML remains free of inline styles.
- The panel's `overflow: auto` means the arrow is painted by the sidebar; see
  decision 4.

---

## 8. Phase 4 readiness

**Yes.** Phase 3 exit criteria hold: rail composition and labels, live panels,
single panel, Escape/outside close with focus return, trash visible and working
in rail with the unchanged crossfade/drag/undo, tour expansion, RU/EN, light/dark,
no duplicate ids, no command loss, no frozen-file changes, green gates.
Phase 4 was not started.
