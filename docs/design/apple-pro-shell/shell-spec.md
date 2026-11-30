# Shell specification

Target anatomy, state model and DOM contract for the Apple Pro shell. Read
[`decisions.md`](decisions.md) and [`inventory.md`](inventory.md) first.

---

## 1. Window anatomy

```
.c-window
├─ header.c-toolbar                     52px, three zones
│  ├─ .c-toolbar__leading               sidebar toggle + project title
│  ├─ .c-toolbar__center                frequent tools
│  └─ .c-toolbar__trailing              inspector, export, primary, More
└─ .c-workspace                        grid
   ├─ aside.c-sidebar                  272px (expanded) / 0 (rail)
   │  ├─ .brand                       header; floats as "home" panel in rail
   │  └─ .sidebar-body                 sections; floats as a section panel in rail
   ├─ nav.c-rail                       52px (rail) / 0 (expanded)
   ├─ main.c-content
   └─ aside.c-inspector#inspector      300px (min 240, max 380) / 0
```

Rules:

- No custom window frame and no fake traffic lights. The browser/pywebview
  provides the frame.
- The toolbar is a real full-width bar, not a floating rounded card.
- The content is the only large scrolling area. The toolbar and rail do not
  scroll away.
- The inspector is a pane, not a bottom bar. This follows the HIG Windows
  guidance to put inspector information on the trailing side of a split view.

---

## 2. State model

State lives in data attributes, not globals:

| Attribute | Values | Owner |
|---|---|---|
| `html[data-shell-mode]` | `expanded` / `rail` | `workspace-shell.js` |
| `html[data-rail-panel]` | `none` / `home` / `projects` / `upload` / `images` | `workspace-shell.js` |
| `html[data-inspector-open]` | `1` / `0` | `inspector-shell.js` |
| `html[data-focus-mode]` | `0` / `1` | existing `js/theme.js` |

Persistence (localStorage keys, validated on read):

| Key | Values | Default |
|---|---|---|
| `pdb_shell_mode` | `expanded` / `rail` | `expanded` |
| `pdb_inspector_open` | `1` / `0` | `1` |
| `pdb_inspector_width` | 240–380 integer | `300` |

`data-rail-panel` is transient: never persisted, always `none` on load.

Responsive rule:

- Below **1100px** (strict `width < 1100px`), the shell forces the rail visual
  and closes any rail panel; the stored `pdb_shell_mode` is not overwritten.
  Exactly 1100px is still the wide layout: expanded sidebar plus the 260px
  inspector column (D13).
- At 1100px and above, the stored mode is restored.
- Below 1100px the inspector becomes an overlay; the stored width is kept for
  the desktop layout.

The state module is the only writer of these attributes. CSS reads them; no
other module toggles them directly.

---

## 3. Toolbar

### 3.1. Zones

| Zone | Contents | Behaviour |
|---|---|---|
| Leading | sidebar toggle, project title, status host | always visible; title truncates; not customisable; the status host collapses when empty |
| Center | `autolabelBtn`, save group, divider, `skeletonModeBtn`, `samBtn`, `freezeBtn`, `hardBtn` | common tools; only `SAM`/`freeze`/`hard` may collapse to overflow; `autolabel`/save/skeleton are permanent items (`data-toolbar="permanent"`) |
| Trailing | inspector toggle, `exportBtn`, primary `pipelineBtn`, `More` | always visible; primary is the only accent fill |

- The center is truly centered: `.c-toolbar` is
  `grid-template-columns: minmax(0,1fr) auto minmax(0,1fr)`.
- Toolbar height 52px. Icon buttons 28×28, no border, radius 6.
- Hover = tint; selected = tint + accent icon; press = darker tint. No scale.
- Icon-only buttons have `aria-label` and a tooltip. Use the existing global
  tooltip host; no `title` attributes.
- The save group keeps the existing `.save-wrap` + `#saveIndicator` +
  `#saveIndicatorText`; the dot sits at the top-right of the save button.

### 3.2. Primary

`#pipelineBtn` is the only `.c-button--primary` in the toolbar. It stays a text
button with the play icon. It sits on the trailing edge before `More`.

### 3.3. More

`More` is an overflow container, not a command:

- A 28×28 `ellipsis` icon button with `aria-haspopup="menu"`,
  `aria-expanded`, tooltip.
- Opens a `role="menu"` popover anchored to the button.
- Holds existing commands only (see inventory §1).
- One menu at a time; Escape closes; focus returns to the trigger.
- Menu items are 26–28px rows, label left, shortcut right.
- Since W4.2 the menu carries **no inspector row**: the panel has no header and
  no close button, and the trailing toolbar toggle (plus Escape and the scrim on
  the overlay) is the only control.

### 3.4. Overflow manager

`js/features/toolbar-overflow.js`:

- Watches the toolbar width with a `ResizeObserver`.
- Moves `button.optional` nodes into a `#toolbarMoreGroup` inside the More menu
  when they no longer fit.
- Restores them to their original placeholders, in the original order, when
  there is room.
- **Moves nodes, never clones them.** `id`, `data-action` and listeners stay.
- Never allows a second toolbar row.
- Breakpoints (measured Phase 6):
  - `toolbar.clientWidth ≤ 1180`: `SAM`, `freeze`, `hard` → More. At 1181 and
    above they stay in the centre.
  - At every width, `autolabel`, save and skeleton stay in the centre; `More`
    keeps its static commands.
  - A viewport subtitle does not exist: the leading zone is the toggle plus one
    truncating title. "Hide the subtitle at ≤980" was an early plan line and is
    **N/A** (Phase 7 reconciliation).
  - Below 1100 the shell is already in rail mode, so the centre never gains more
    items when the viewport narrows further; the overflow manager only removes.
- **Tour targets never overflow.** `autolabel` and `saveAnnotations` are tour
  targets and are not `button.optional`; they stay in the centre at every width.
  `skeletonModeBtn` is not a tour target but is a permanent centre item
  (`data-toolbar="permanent"`), so it stays for the same reason. The trailing
  tour targets (`#exportBtn` and the sidebar command palette button) must never
  move into `More`. Moving a tour target breaks `TOUR_STEPS` in `js/main.js`.
- The manager must not run while the More menu is open; queue the reflow until
  it closes, or close the menu first.

---

## 4. Sidebar and rail

### 4.1. Expanded sidebar

- Width 272px, solid `surface-2`, 1px right divider.
- `.brand` stays as today: `Dataset`, `Builder · V16.0.0`, `create by`, two rows
  of icon actions. Do not remove or reorder commands.
- `.sidebar-body` scrolls; sections keep their current order: Projects, Upload,
  Images.
- Rows stay 28px; section headers 11px uppercase; counts tabular.

### 4.2. Rail

- Width 52px, solid `surface-2`, 1px right divider.
- Buttons, top to bottom: home, projects, upload, images, then trash at the
  bottom.
- 28×28, tooltip, `aria-label`, `aria-expanded` for panel buttons.
- Trash is the existing `#trashToggleBtn`; it is a visible drag target. It is
  not inside a popover.
- The toolbar sidebar toggle is the only expand control; it returns to
  `expanded` and restores `pdb_shell_mode`.

### 4.3. Floating panels without DOM copies

The sections are live nodes with observers, roving tab stops and virtual-scroll
state. Do not clone them.

Mechanism:

- In rail mode, when a section button is activated, the shell sets
  `html[data-rail-panel="..."]`.
- The corresponding live node becomes a fixed panel:
  - home → `.brand`;
  - projects/upload/images → `.sidebar-body`, showing only that section.
- Panel geometry: `position: fixed; left: 52px; top: <anchor>; width: 288px;
  max-height: min(70vh, 520px); z-index: 40; overflow: auto; background:
  var(--surface); border: 1px solid var(--separator); border-radius: 8px;
  box-shadow: var(--elevation-2)`.
- Arrow: a 9px rotated square on the left edge, vertically aligned to the rail
  button. The arrow is decorative and `aria-hidden`.
- Only one panel at a time. Opening a second one closes the first.
- Close on: outside pointerdown, Escape, mode change, focus mode, opening a
  sheet/menu/palette, or activating the same rail button again.
- Focus: first interactive element in the panel; on close, return to the rail
  button. Do not trap focus (non-modal).
- `role="dialog"`, `aria-modal="false"`, `aria-labelledby` pointing to a short
  title.

**Important CSS constraint:** `.c-sidebar` must not have `backdrop-filter`,
`filter`, `transform` or `contain: paint` in rail mode. Those properties create
a containing block for fixed descendants and would clip the panel. Use a solid
surface instead of glass.

**Why this preserves drag-to-trash:** `.sidebar-body` remains the scroll
container. When it floats, it has a real width, so `drag-trash`'s cached
scroller is valid. When no panel is open, no image rows are visible, so no drag
can start. No changes to `drag-trash.js` are required.

### 4.4. Drag-to-project in rail

Deferred (D2/D18). With one panel at a time, images and projects cannot both be
visible in rail mode. Drag-to-project requires the expanded sidebar. Document
this in the UI copy/tooltip if needed; do not invent a second panel.

### 4.5. Onboarding tour from rail

`TOUR_STEPS` in `js/main.js` targets nine elements, in order:

1. `#projectsSectionTitle`
2. `#uploadSection`
3. `#sectionTitle`
4. `[data-action="autolabel"]`
5. `#canvasHost`
6. `#inspector`, or `#inspectorToggleBtn` when the pane is closed
   (`_tourInspectorTarget`)
7. `[data-action="saveAnnotations"]`
8. `#exportBtn`
9. `[data-action="openCommandPalette"]`

- `autolabel`, save and skeleton are permanent toolbar items (D19);
  `#skeletonModeBtn` is not a tour target and stays in the centre because it is
  `data-toolbar="permanent"`, not because of the tour.
- `#exportBtn` and the palette button are trailing/sidebar commands: they must
  never move into `More` (D19).
- If the tour starts while the shell is in rail mode, the shell expands the
  sidebar first (document-capture on `#tourBtn`, then close the rail panel).
  The first three tour steps need the live sections visible.
- Do not rewrite `TOUR_STEPS`, `_tourRender` or the tour overlay as part of the
  shell work. Expanding the sidebar is enough.

---

## 5. Trash (frozen)

<a id="trash-frozen"></a>

The following are frozen:

- `#trashToggleBtn`, `#trashBadge`, `.sidebar-trash`.
- `.c-trash-target`, `#i-trash-lid`, the −45° lid rotation and its reduced-motion
  step.
- `js/features/drag-trash.js` behaviour: 6px threshold, ghost, magnetic park,
  drop, undo, keyboard.
- `js/features/view-transition.js` crossfade for the list ↔ trash view.
- Toast/undo copy and channels.
- `accessible-names.js` pluralised trash name.

The only change is the button's location:

- expanded: in the Projects header, as today;
- rail: a rail item.

The `.sidebar-trash` wrapper (button + badge) is moved between the two slots.
It is never duplicated. `accessible-names.js` and the view-transition listener
survive the move because the node is the same.

### 5.1. Click in rail

`view-transition.js` expects `#imagesSection` to be visible. In rail mode the
sidebar is 0-width, so the shell must open the Images panel **before** the
existing handler runs.

Implementation contract:

- `workspace-shell.js` adds a **document-level capture** listener for clicks on
  `#trashToggleBtn`.
- If the shell is in rail mode and the Images panel is not open, it opens the
  panel with `data-instant="1"` (no panel animation) and does not focus a row.
- It does not call `preventDefault`/`stopPropagation`.
- The existing `view-transition.js` target listener then runs normally and
  performs the same crossfade.
- Document capture runs before target capture, so the order is guaranteed
  without editing the trash module.

### 5.2. Drop in rail

The trash is visible, so drag-to-trash works. The Images panel is the source
list; its scroller is the floating `.sidebar-body`, which is wide and visible
while dragging. No new code path.

### 5.3. Trash view

If the user is in `viewMode === 'trash'`, the Images panel shows the trash rows.
Closing the panel keeps the mode; reopening shows trash again. This is the
existing state, not a new mode.

---

## 6. Inspector

### 6.1. Structure

```
aside.c-inspector#inspector
  header.c-inspector__header      "Инспектор" + close
  .c-inspector__subtitle          file · selection count (optional)
  #attrBar                        live node, moved from .main
  #tagChipsBar                    live node, moved from .main, last section
  .c-inspector__empty             "Выберите рамку"
```

- `#attrBar` keeps its `style.display` logic from `main.js`.
- `#attrBar` keeps an `.attr-actions` container; `_installAttrBar` inserts the
  validate button into it if it is missing.
- `#tagChipsBar` keeps `renderTagChips()` and its `style.display` logic.
- The tag section is the last section (D8). Add a section title inside the bar
  (`tag-chips-title`) so it hides together with the bar; do not add a separate
  title that can remain visible when the bar is hidden.
- Empty state: `inspector-shell.js` observes `#attrBar`'s `style`/`display` and
  toggles `.c-inspector__empty`; it does not change `main.js`.

### 6.2. Sections

| Section | Controls |
|---|---|
| Объект | behaviour select, animal ID + new/clear, tracking, link previous, interpolation, smart copy |
| Быстрые действия | auto/predict, audit, skeleton pose, delete skeleton, vector |
| Отображение | blur mode, clear blur regions |
| Действия | snapshot, versions, validation, apply all |
| Проверка | submit, approve, reject (hidden unless review role) |
| Теги | `#tagChipsBar` last |

Rows: label left, control right, 28–30px. Use pop-up buttons for mutually
exclusive lists, switches for binary, steppers/sliders for numbers. No chip
cloud, no glass.

### 6.3. Resize

- Default 300px; min 240; max 380.
- A 1px divider with a larger invisible hit area (8px) supports pointer drag.
- Keyboard: focus the divider, ArrowLeft/ArrowRight change width by 8px,
  Home/End go to min/max.
- Persist `pdb_inspector_width` on pointerup/keyup, clamped.
- Below 1100px the inspector is an overlay panel: fixed right, 300px wide,
  scrim, `role="dialog"`, focus trap from `js/ui.js`, Escape closes. The toggle
  in the toolbar opens it.

---

## 7. Status and progress

- No bottom status bar (D15).
- Save state: existing dot only.
- Marked progress: `167 / 501` in the Images section header and in the Images
  rail panel; 3px determinate bar; `aria-label` with the full sentence.
- Errors: inline near the action or an alert for critical/irreversible actions;
  do not add more auto-dismissing toasts.

---

## 8. Layering

Use the existing scale, do not invent a parallel one:

| Layer | z-index |
|---|---|
| toolbar | 30 |
| rail / sidebar | 20 |
| rail panel | 40 |
| toolbar More menu | 50 |
| existing `.c-popover` | 1200 |
| existing modal/sheet backdrop | 1000+ |
| global tooltip | 100000 |

A sheet or alert must always be above the rail panel. A rail panel must close
before a sheet opens.

---

## 9. Accessibility

- `aria-expanded` + `aria-controls` on sidebar toggle, inspector toggle, More,
  rail panel buttons.
- Rail panel: `role="dialog"`, `aria-modal="false"`, short label, Escape,
  focus return; no focus trap.
- Sheet/alert: existing trap from `js/ui.js`.
- Toolbar zones: `role="toolbar"` on the bar, `role="group"` + `aria-label` on
  zones.
- Icon-only controls: `aria-label` + tooltip.
- Rows: existing roving tab stop; do not add 500 tab stops.
- Switch: `role="switch"` + `aria-checked`.
  > **Phase 7 note (2026-11-26):** the shipped `c-switch` sets `role="switch"` on
  > a native checkbox and relies on `checked`; an explicit `aria-checked` mirror
  > is **deferred** (see the Phase 7 debt register), not silently claimed.
- Tags: `aria-pressed`.
- Empty state: `role="status"`.
- Focus ring: 2px solid accent, 2px offset; never remove it.
- Hit targets: 28px control, at least 24px pointer spacing; 44 only for coarse
  pointers.
- Contrast: text 4.5:1, boundaries/icons 3:1; test light and dark.
- Reduced motion/transparency/contrast: see [`motion-spec.md`](motion-spec.md).

---

## 10. Responsive

| Width | Layout |
|---|---|
| ≥1280 | expanded sidebar 272, inspector 300 (stored 240–380), full center toolbar; optional tools in the centre while the bar is wider than 1180 |
| 1100–1279 | expanded sidebar 272, inspector column `min(stored, 260)`, resizer hidden with a 1px divider; optional tools → More at ≤1180 |
| <1100 | forced rail 52, inspector column 0 + overlay 300, optional tools in More |
| 860 (tested floor) | rail + overlay, one row; the centre may sit ~11px off centre (accepted tolerance) |

Rules:

- Never wrap the toolbar to a second row.
- `autolabel`, save and skeleton are permanent centre items at every width
  (D19); no command is lost, only moved into `More`.
- The rail is not persisted when it is forced by width; the user's wide mode is
  restored when there is room.
- The inspector overlay has a scrim and a close button; it does not resize the
  content.
- Test at 1280, 1440, 1920; 1024 is the narrow desktop floor. Phase 6 measured
  1920/1440/1280/1279/1180/1101/1100/1099/1024/980/860.

---

## 11. CSS/DOM contract

New classes:

```
.c-window
.c-toolbar .c-toolbar__leading .c-toolbar__center .c-toolbar__trailing
.c-workspace
.c-sidebar .c-rail .c-content .c-inspector
.c-rail__panel
.c-inspector__header .c-inspector__subtitle .c-inspector__empty
```

Data attributes:

```
html[data-shell-mode="expanded|rail"]
html[data-rail-panel="none|home|projects|upload|images"]
html[data-inspector-open="1|0"]
html[data-focus-mode="0|1"]
.c-sidebar[data-instant="1"]   // used by the trash pre-hook
```

Rules:

- `css/shell.css` loads after `css/components.css`; it uses tokens only.
- No `!important`, no raw hex, no inline styles, no `transition: all`.
- **Legacy aliases are mandatory**, not optional, until `main.js` handlers are
  migrated:
  - `header.c-toolbar` also has `.toolbar`;
  - `#attrBar` also has `.attr-bar`;
  - `#tagChipsBar` also has `.tag-chips-bar`;
  - `aside.c-sidebar` also has `.sidebar`;
  - the scrolling/floating sections container keeps `.sidebar-body`;
  - the action-button container inside `#attrBar` keeps `.attr-actions`
    (`_installAttrBar` inserts the validate button into it).
- When the inspector is introduced, add `#inspector` (or `.c-inspector`) to the
  global deselect ignore list in `js/main.js:10631–10645`. Otherwise clicking
  a section title, the tags bar or the divider clears the box
  selection. This is a one-selector edit; `main.js` must not grow.
- If a legacy rule must be neutralised, do it with a scoped selector in
  `shell.css`, not by deleting the rule in `style.css` in the same phase.

---

## 12. Edge cases to handle

- No image selected: the inspector keeps its sections and tags (no header, no
  empty state since W4.2); a guarded action explains itself in the toolbar
  status, and the meta strip reserves its height.
- Trash view: tags hidden (`renderTagChips` already hides); inspector shows
  trash selection if any; no drag-to-project in rail.
- Multi-selection: tags bulk text; inspector shows common attributes; apply to
  all remains an explicit action.
- Expert mode off: existing `data-expert-only` controls hidden; do not change
  their hiding logic, only their container.
- Local vs team: header actions `data-hide-in-local`; login/profile/users stay
  in the brand panel.
- Review role off: review section hidden; do not leave an empty section title.
- Locale switch: rail labels, inspector section titles, More, empty state and
  panel labels re-render; `accessible-names.js` keeps composed trash/version
  names.
- Toolbar overflow while the More menu is open: close or defer; never move a
  focused node out from under the user.
- Rail panel open while a modal opens: close the panel first.
- Drag active: do not change shell mode; do not close the Images panel.
- Window resize across 1100: close panels; restore/force mode without losing
  the stored preference.
