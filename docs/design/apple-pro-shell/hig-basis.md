# Apple HIG basis

This file maps the shell decisions to the Apple Human Interface Guidelines.
It is a source map, not a copy of the HIG. Pages were read on **2026-11-25**;
re-open a page before treating a rule as load-bearing.

Apple HIG: <https://developer.apple.com/design/human-interface-guidelines/>

---

## 1. Source map

| Area | Apple page | What we use from it |
|---|---|---|
| Principles | [Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles) | Purpose, agency, familiarity, simplicity, craft, delight; consistency and clear feedback. |
| macOS context | [Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos) | Large display, keyboard + pointer, long productivity sessions, menu bar, shortcuts, resizable windows, personalisation. |
| Window | [Windows](https://developer.apple.com/design/human-interface-guidelines/windows) | Frame + body; toolbar in the frame; avoid custom window UI; avoid critical actions in a bottom bar; an inspector lives on the trailing side of a split view. |
| Toolbar | [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars) | Leading/center/trailing zones; max ~3 groups; overflow menu; one prominent action on the trailing edge; symbols without borders; reduce custom backgrounds; hide/restore for focus. |
| Sidebar | [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) | Leading side; hide/show with a known interaction; two levels max; avoid critical actions at the bottom; extend content beneath; compact control when space is limited. |
| Split view | [Split views](https://developer.apple.com/design/human-interface-guidelines/split-views) | Sidebar + content + inspector; panes can be hidden; reveal via toolbar/menu/shortcut; thin 1px divider; min/max pane sizes. |
| Panel / inspector | [Panels](https://developer.apple.com/design/human-interface-guidelines/panels) | Inspector shows the selected item and updates automatically; simple controls (sliders/steppers); standard panel, not a HUD. |
| Buttons | [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) | Style/content/role; press state; one or two prominent buttons; style not size; primary = most likely; never primary for destructive; 44×44 is the general hit region; square buttons are for in-view actions, not toolbars. |
| Toolbar buttons | [Icons](https://developer.apple.com/design/human-interface-guidelines/icons) | Recognisable symbols, consistent weight; selected state is supplied by the system in standard toolbars. |
| Pop-up buttons | [Pop-up buttons](https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons) | Flat mutually exclusive list, useful default, space-efficient. |
| Segmented controls | [Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls) | 2–7 related choices; don't mix text and images; use a tab view for main-window view switching. |
| Search | [Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields) | Search at the trailing side of a macOS toolbar; search at the top of a sidebar when filtering navigation; search while typing. |
| Menus | [Menus](https://developer.apple.com/design/human-interface-guidelines/menus) | Clear labels, logical groups, separators, checkmarks, icons only when they add meaning. |
| Popovers | [Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers) | Transient; arrow points at the trigger; one at a time; no cascading popovers; smooth size transition when the content resizes. |
| Sheets | [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) | Scoped task; macOS card floats over a dimmed parent; one sheet at a time; Cancel + Done; a panel when input repeats. |
| Alerts | [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts) | Sparingly; up to three buttons; default trailing, Cancel leading; destructive style only for unintended destructive actions; Escape cancels. |
| Modality | [Modality](https://developer.apple.com/design/human-interface-guidelines/modality) | Modal only when it helps focus; keep tasks short; one modal; obvious dismissal. |
| Toggles | [Toggles](https://developer.apple.com/design/human-interface-guidelines/toggles) | Obvious state, not colour alone; switches/checkboxes in the body, not the toolbar. |
| Menu bar | [The menu bar](https://developer.apple.com/design/human-interface-guidelines/the-menu-bar) | Every toolbar command should also exist as a command; disable unavailable items instead of hiding them; standard shortcuts. |
| Motion | [Motion](https://developer.apple.com/design/human-interface-guidelines/motion) | Purposeful, brief, optional; avoid motion on frequent UI; let people cancel; animated symbols where meaningful. |
| Reduced motion | [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) | Reduce automatic/repetitive animation; tighten springs; follow gestures; no z-depth; fades instead of x/y/z; no blur in/out; cautious with blinking; minimise time-boxed UI. |
| Symbols | [SF Symbols](https://developer.apple.com/design/human-interface-guidelines/sf-symbols) | Appear/Disappear, Bounce, Scale, Pulse, Variable Color, Replace, Magic Replace, Wiggle, Breathe, Rotate, Draw On/Off; use judiciously. |
| Typography | [Typography](https://developer.apple.com/design/human-interface-guidelines/typography) | macOS default 13pt, minimum 10pt; optical sizing; size-specific tracking; hierarchy from weight + size + leading. |
| Layout | [Layout](https://developer.apple.com/design/human-interface-guidelines/layout) | Hierarchy, alignment, grouping, progressive disclosure, controls vs content, adaptability. |
| Materials | [Materials](https://developer.apple.com/design/human-interface-guidelines/materials) | Liquid Glass is a functional layer for controls/navigation; don't use it in the content layer; use sparingly; respect reduced transparency. |
| Drag and drop | [Drag and drop](https://developer.apple.com/design/human-interface-guidelines/drag-and-drop) | Drag image at ~3 points; translucent; continuous feedback; highlight valid destinations; invalid drop returns or scales/fades; auto-scroll; progress for slow transfer. |
| Progress | [Progress indicators](https://developer.apple.com/design/human-interface-guidelines/progress-indicators) | Prefer determinate; be accurate; keep moving; let people halt; don't switch circular to bar. |
| Loading | [Loading](https://developer.apple.com/design/human-interface-guidelines/loading) | Show something immediately; don't block the whole app; progress for more than a moment. |
| Feedback | [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) | Status near the item; alerts for critical; confirm significant actions; don't warn about expected data loss. |

---

## 2. Rules we actually rely on

Short quotes are included only where the wording matters.

### Toolbar

- The toolbar has **leading, center and trailing** areas. Leading holds
  navigation and the title; center holds common controls; trailing holds
  important controls, inspector buttons, search, More and the primary action.
- Keep the number of groups to about **three**.
- Avoid layouts that make items overflow by default; use the system overflow
  menu. Do not wrap to a second row.
- "Only specify one primary action, and put it on the trailing side of the
  toolbar."
- "toolbar items don't include a bezel." Prefer system symbols without borders.
- Reduce custom toolbar backgrounds and tinted controls; use a scroll-edge
  effect when content scrolls under it.
- Hiding the toolbar for focus is allowed, but there must be a reliable way to
  restore it.

### Sidebar, split view, panel

- A sidebar needs space; when space is limited, a more compact control is a
  legitimate alternative.
- Let people hide the sidebar; provide more than one way to bring it back.
- Do not put critical information or actions at the bottom of a sidebar.
- A split view can host a sidebar, content and an inspector; panes can be
  hidden and restored from a toolbar button, menu or shortcut.
- "Consider using a panel to present inspector functionality." The inspector
  shows the selected item and updates automatically; prefer sliders/steppers
  for simple adjustments; prefer a standard panel over a HUD.

### Windows

- A macOS window is a frame plus a body; the frame can include window controls
  and a toolbar.
- "Avoid creating custom window UI" and do not try to replicate the system
  appearance.
- Avoid critical information/actions in a bottom bar; people move windows so the
  bottom edge is hidden.

### Buttons and controls

- A button needs a press state.
- Keep prominent buttons to one or two per view; use style, not size, to
  distinguish the preferred choice.
- The general hit region is 44×44 pt, but the macOS control-size table gives
  **28×28 default / 20×20 minimum**. Use 28 on macOS-like desktop UI.
- macOS default text is **13pt**, minimum **10pt**.
- A macOS "square button" is an icon-only control for in-view actions such as
  add/remove rows; it is explicitly not for toolbars. A toolbar item has no
  bezel. Content buttons are rounded rectangles with a radius concentric to
  their container; capsules are a watchOS/visionOS pattern, not macOS.

### Popovers, menus, sheets

- A popover is transient, points at its trigger, shows one at a time and must
  not cascade. If its content changes size, animate the size change.
- A sheet is a scoped task; on macOS it is a card floating over a dimmed parent.
  Show one sheet at a time; Cancel + Done; use a panel when input repeats.
- An alert is for critical, actionable information. Do not use alerts for
  common undoable actions; at most three buttons; default trailing, Cancel
  leading; Escape cancels.

### Motion

- "In apps, generally avoid adding motion to UI interactions that occur
  frequently."
- Motion must be brief, precise, purposeful and optional; do not make people
  wait for it; let people cancel it.
- Under Reduce Motion, Apple asks for: tighter springs, gesture-tracked motion,
  no z-depth animation, fades instead of x/y/z transitions, and no animating
  into/out of blurs.
- Fast, blinking or repetitive animation can distract, cause dizziness or, in
  rare cases, seizures; minimise time-boxed UI.
- SF Symbols gives a vocabulary for symbol animation (appear/disappear, bounce,
  scale, pulse, variable colour, replace/magic replace, wiggle, breathe, rotate,
  draw on/off) and asks for judicious use. Pulse is for ongoing activity;
  bounce is a single emphasis.

### Materials

- Liquid Glass is a functional layer for controls/navigation, not content.
- Use it sparingly; do not stack light translucent surfaces.
- Handle Reduce Transparency and Increase Contrast.

### Drag and progress

- Show a translucent drag image early (~3 points), keep feedback continuous,
  highlight only valid destinations, and on an invalid drop return the item or
  scale/fade it.
- Auto-scroll a destination when needed; show progress for slow transfers.
- Prefer determinate progress; keep it moving; allow cancellation where safe.

---

## 3. What the HIG does not specify

These are design choices, not Apple rules. Do not claim otherwise in code
comments or reviews.

| Topic | Reality |
|---|---|
| A "rail" | The HIG has sidebars, toolbars, tab bars, popovers — not a rail. This design composes them. |
| Milliseconds / cubic-bezier values | The HIG gives criteria, not tokens. The project tokens supply the numbers. |
| A command palette | Not a HIG component. It is an app-specific search/command surface. |
| Toast notifications | Not a HIG component. Status should normally be integrated near the item; alerts are for critical information. The existing toast+undo is frozen for trash, but it is not a reason to add more toasts. |
| Inspector width in pixels | The HIG asks for sensible min/max pane sizes and a visible divider. 300px is our choice. |
| Text-field height in pixels | The HIG gives control-size defaults; 32px for text fields is a deliberate comfort choice. |
| Exact toolbar order of specific commands | The HIG gives zones and grouping rules; the order is product judgement. |
| A "More" button | The HIG calls for an overflow menu; the trigger is an affordance, not a new command. |

---

## 4. Re-check list before each phase

- Toolbars: does the toolbar remain one row at 1280, with leading/trailing
  intact and center collapsing to overflow?
- Sidebars: is there more than one way to restore the panel? Is anything
  critical at the bottom?
- Panels: is the inspector a standard panel, not a HUD? Are the controls simple?
- Popovers: one at a time, arrow, Escape, return focus, no cascade?
- Sheets: one at a time, Cancel + Done, focus trap?
- Motion: any animation on frequent UI? Any blur/z/bounce? Does Reduce Motion
  produce a complete static state?
- Materials: any glass in the content layer? Does Reduce Transparency make it
  solid?
- Accessibility: keyboard path, accessible names, contrast, focus visible.
