# DESIGN.md — DatasetBuilder 16

**Direction:** Apple Pro App. The clarity and physicality of Apple software,
at the density of a professional tool (Xcode, Final Cut, Logic).

This document is the contract for every visual decision in 16.x. If a value is
not here or in `style.css` tokens, it does not exist yet — propose it first.

Where a value describes a target the current build has not reached, the
component says so explicitly (for example the 32px row). Typography, colour and
the image pipeline were measured against the build on 2026-11-22 (M1) and are
unchanged by the shell. **Layout §5 and the interaction states were reconciled
with the shipped 16.0 shell on 2026-11-26 (Phase 7)**: the values there are the
Phase 6 measurements, not the planned ones.

---

## 1. Principles

1. **The data is the interface.** Photos, boxes and keypoints get the contrast,
   space and attention. Chrome recedes.
2. **Density is a feature.** Users work for hours. 28–36px rows, 13–15px text,
   tight but breathable grouping. No marketing-page air.
3. **Direct manipulation.** If something can be dragged, it follows the pointer
   with real physics; if it can be toggled, it answers immediately.
4. **One moving idea.** Each interaction has at most one motion story.
5. **Materials mean hierarchy.** The shell is solid: toolbar, sidebar, rail,
   inspector, rail panels and sheets use opaque surfaces with hairlines. Glass
   and translucency belong only to transient overlays that float over content
   (popovers, menus, the drag ghost), never to the shell or a content card.
6. **Restraint over decoration.** No gradients for decoration, no glow, no
   shadow stacking, no animation on data that changes often.

Anti-goals: playful bounce, rainbow accents, card-in-card nesting, giant
headlines inside the app, decorative glass on every surface.

---

## 2. Typography

**Family:** `Inter Variable` (self-hosted `woff2`, OFL) with
`-apple-system, "SF Pro Text", "Segoe UI", system-ui` fallback.
No CDN — CSP is `font-src 'self' data:`.

- Asset: `fonts/InterVariable.woff2` (weight axis 100–900), licence in
  `fonts/Inter-LICENSE.txt`. Served from `/fonts/`, also bundled by `build.spec`.
- `@font-face` uses `font-display: swap`; `index.html` preloads the file with
  `as="font" crossorigin` so first paint does not reflow.
- Root stays `100%` (user text size is respected); the app chrome base is
  **13px**. The legacy rem scale is now honest: `0.8125rem = 13px`,
  `0.9375rem = 15px`, `1.0625rem = 17px`.

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `--font-11` | 11 / 1.35 | 500 | badges, meta, table captions |
| `--font-12` | 12 / 1.4 | 400–500 | secondary labels, hints |
| `--font-13` | 13 / 1.45 | 400 | body, rows, controls (default) |
| `--font-15` | 15 / 1.45 | 400–500 | section titles, primary body |
| `--font-17` | 17 / 1.35 | 600 | modal titles |
| `--font-20` | 20 / 1.25 | 600 | page titles |
| `--font-24` | 24 / 1.2 | 600 | rare hero numbers |
| `--font-28` | 28 / 1.15 | 600 | empty-state headline |

Rules:

- Base UI text is **13px**, not 17px. 17px is for document-like surfaces only.
- Document surfaces (guide, version history) read at `--font-15`; modal
  titles stay `--font-17`. Everything else in the app is 11–15px.
- No UI text below **11px**; badges use 11 rather than 9–10. M5 measured 10px
  badges and kbd hints and moved both to `--font-11`;
  `tests/test_design_tokens.py` enforces the kit's floor.
- Numbers in stats, counts, timers and metrics use
  `font-variant-numeric: tabular-nums`.
- Letter-spacing: `-0.01em` at 20px+, `0` at 13px, `0.01em` for all-caps labels.
- Uppercase only for 11px section labels, with `letter-spacing: 0.06em`.
- Max two weights per screen (400 + 600). 500 for controls.
- RU text is ~8–12% longer than EN: every truncation needs an `EN` check.

---

## 3. Colour

Semantic tokens first; palette values live only in the token blocks.

### Light

| Token | Value | Use |
|---|---|---|
| `--bg-app` | `#f5f5f7` | app background |
| `--surface-1` | `#ffffff` | panels, rows |
| `--surface-2` | `#fbfbfd` | inset areas |
| `--surface-3` | `#f0f0f2` | wells, tracks |
| `--text-primary` | `#1d1d1f` | |
| `--text-secondary` | `#6e6e73` | |
| `--text-tertiary` | `#8e8e93` | timestamps, placeholders |
| `--separator` | `rgba(0,0,0,0.08)` | hairlines |
| `--control-border` | `#8e8e93` | input/select boundary (3:1 on surface-1) |
| `--segmented-track` | `#f5f5f7` | segmented track (keeps 4.5:1 for unselected text) |
| `--fill-1` | `rgba(0,0,0,0.04)` | hover |
| `--fill-2` | `rgba(0,0,0,0.08)` | pressed / track |
| `--accent` | `#0071e3` | actions, selection |
| `--accent-hover` | `#0068d1` | accent text hover; darkens to keep contrast |
| `--accent-fill` | `#0071e3` | primary button fill (white text 4.5:1) |
| `--accent-fill-hover` | `#0068d1` | primary hover; darker, never lighter |
| `--success` | `#248a3d` | |
| `--warning` | `#b25000` | |
| `--danger` | `#d70015` | ink: delete icons, error text (5.38:1 on surface-1) |
| `--danger-fill` | `#d70015` | danger button/badge fill; white text 5.38:1 |

### Dark

`--bg-app #000`, `--surface-1 #1c1c1e`, `--surface-2 #232325`,
`--surface-3 #2c2c2e`, `--text-primary #f5f5f7`, `--text-secondary #a1a1a6`,
`--text-tertiary #8e8e93`, `--separator rgba(255,255,255,0.10)`,
`--control-border #8e8e93`, `--segmented-track #2c2c2e`,
`--fill-1 rgba(255,255,255,0.06)`, `--fill-2 rgba(255,255,255,0.10)`,
`--accent #0a84ff`, `--accent-hover #0a63c4`, `--accent-fill #0a6fd8`,
`--accent-fill-hover #0a63c4`, `--success #30d158`, `--warning #ff9f0a`,
`--danger #ff453a`, `--danger-fill #d70015`.

`--danger` is ink only. Behind white text the bright red measured 3.54:1
(light `#ff3b30`) and 3.30:1 (dark `#ff453a`), so fills use `--danger-fill`:

Rules:

- Text contrast ≥ 4.5:1; UI boundaries and icons ≥ 3:1.
- Selection = accent tint at 10–14%, not a saturated fill.
- Status colours are semantic only (success/warning/danger), never decorative,
  and never a primary fill: the full-pipeline action is `--accent-fill` (M5).
- No raw hex in components. If a component needs a one-off, add a token.
- Dark mode is not an inversion: re-check elevation, shadows and glass.

---

## 4. Space, radius, elevation

**Spacing (4px grid):** `--space-1 4`, `--space-2 8`, `--space-3 12`,
`--space-4 16`, `--space-5 20`, `--space-6 24`, `--space-7 28`, `--space-8 32`,
`--space-9 36`, `--space-10 40`.

**Control heights:** `--control-sm 28`, `--control-md 32`, `--control-lg 36`,
`--toolbar 44`, `--statusbar 28`. The 16.0 **shell** (ADR-0021) sets its own
measured heights: unified toolbar **52**, sidebar **272**, rail **52**,
inspector **300** (240–380, capped to 260 in the 1100–1279 band). `--toolbar`
remains the legacy single-row control token; it is not the shell bar height.

**Radius:** `--radius-xs 4`, `--radius-sm 6` (rows, controls, inputs),
`--radius-md 10` (popovers, menus), `--radius-lg 14` (cards, sheets, modals),
`--radius-xl 20` (rare containers), `--radius-pill 999`.
Legacy `--radius-card` aliases `--radius-lg`.

**Elevation:**

| Token | Light | Dark | Use |
|---|---|---|---|
| `--elev-1` | `0 1px 2px rgba(0,0,0,.05)` | `0 1px 2px rgba(0,0,0,.55)` | rows, sticky headers |
| `--elev-2` | `0 4px 16px rgba(0,0,0,.08)` | `0 6px 20px rgba(0,0,0,.60)` | popover, menu, drag ghost |
| `--elev-3` | `0 16px 48px rgba(0,0,0,.18)` | `0 24px 64px rgba(0,0,0,.72)` | modal, sheet |

The six legacy shadow names remain as aliases:
`--shadow-soft → elev-1`, `--shadow-glass/hover/lift/lift-accent → elev-2`,
`--shadow-modal → elev-3`. No component declares a new shadow.

Glass: `--glass-bg` + `--glass-border` + `backdrop-filter: blur(20px) saturate(180%)`.
Glass only on transient overlays that float over content — **popover, menu,
tooltip, drag ghost** (W6.1, owner decision 2026-11-26). Modals, sheets and the
command palette are **solid** `--surface-1` with a `--separator` hairline and
`--elev-3`; the scrim behind them is dim + **2px** blur (`--modal-backdrop`),
the settings-modal treatment, at every width. The full-viewport file-drop
shield (`.drop-overlay`) is a scrim, not a panel: `--bg-glass` fill, the same
**2px** blur, and the accent dashed frame carries the affordance — a large
surface never carries the 20px glass filter. The shell chrome (toolbar,
sidebar, rail, inspector, rail panels) is solid (D17), never glass, and never on
a content card.

---

## 5. Layout

The 16.0 shell (ADR-0021, `docs/design/apple-pro-shell/`) is a **window frame**,
not a dashboard: one full-width toolbar row, a workspace grid, a trailing
inspector.

```
┌──────────────────────────────────────────────────────────────┐
│ header.c-toolbar  52px   leading │ center │ trailing         │
├───────────┬─────┬──────────────────────────────┬─────────────┤
│ sidebar   │rail │ main.c-content               │ inspector   │
│ 272 / 0   │52/0 │ canvas + list, the only      │ 300/260/0   │
│           │     │ large scrolling area         │ attr + tags │
└───────────┴─────┴──────────────────────────────┴─────────────┘
```

- **Toolbar.** `header.c-toolbar` is one row, 52px, three zones:
  leading (sidebar toggle + project title), centre (Автометка, Сохранить with
  the save dot, Скелет, SAM, Заморозка, Сложный), trailing (Экспорт, the single
  accent-fill «Полная разметка», `More`, Отменить while an operation runs, and
  the inspector toggle **rightmost** — W4.3). It never wraps to
  a second row and never scrolls horizontally. Items are borderless 28×28
  symbols; hover/selected = tint; press = tint, **no scale** for any shell
  control, primary included.
- **Sidebar / rail.** Expanded sidebar **272px**; collapsed rail **52px** with
  home, projects, upload, images and trash. Upload is **one row of three compact
  tiles** — Add photos, Import (ZIP) and Source — each icon over a label that may
  wrap to two lines and is never truncated (W1.1). The toolbar toggle is the only
  expand control. The rail panels are the live
  `.brand` / `.sidebar-body` nodes floated next to the rail — no copies, one
  panel at a time. Below **1100px** the shell forces the rail visual without
  overwriting the stored mode. **Trash view** (W5.4, resolved 2026-11-27) hides
  the project rows and keeps the Projects header, because the bin in that header
  is the way out of Trash; the pane then shows only `#imagesSection` with its
  trash title, actions bar and the deleted projects/images. Leaving Trash
  restores the rows and the active selection, since only `display` is toggled.
  The bin itself stays in the **Projects header** (owner reversal, 2026-11-27)
  and scrolls with the project list; the open lid paints outside the 16px icon
  box (W5.3) and the drag park is clamped to the viewport on both axes (W5.2).
- **Inspector.** Trailing pane **300px**, resizable 240–380 by pointer and
  keyboard, persisting `pdb_inspector_width`. In the **1100–1279px** band the
  column is capped at **260px** (`min(stored, 260)`) with the resizer hidden and
  a 1px divider; the stored width is never rewritten. Below **1100px** the
  inspector is a modal overlay (300px + scrim, `role="dialog"`, trap, Escape,
  focus return) and the column is 0. The pane has **no title bar and no close
  button** (owner decision, 2026-11-26): the toolbar toggle is the only control,
  the overlay closes with Escape or the scrim, and the region keeps its
  accessible name through `aria-label`. The pane scrolls once — `#attrBar` and
  `#tagChipsBar` share one scroll wrapper, so tags scroll with the sections and
  never own a second scrollbar.
- **Attribute bar and tags.** `#attrBar` and `#tagChipsBar` live **inside the
  inspector**, not in a bottom panel. Tags are the last section; both keep their
  ids, display logic and the `.attr-actions` container. Both are always visible
  while a project is open: with no image or no selected box a guarded action
  explains itself in the toolbar status instead of hiding the control. The meta
  strip keeps a stable height — the timestamp row is reserved at `--control-sm`
  and shows a placeholder without a frame — so the tag block never moves when an
  image or a video frame is selected.
- **No bottom status bar.** The status host lives at the end of the toolbar
  leading zone; it is static, collapses when empty, and never covers the canvas.
  Marked progress (`167 / 501`) lives in the Images section header and the
  Images rail panel.
- **Focus mode** (`html[data-focus-mode="1"]`) hides sidebar, rail, inspector
  and the workspace's sidebar toggle, and closes any open rail panel; the
  toolbar and content stay. `#canvasHost` is the photo area and never scrolls:
  the card hugs the fitted image, and the hints stay a footer row below it.

Responsive width table (measured Phase 6):

| Width | Sidebar | Rail | Inspector | Toolbar |
|---|---|---|---|---|
| ≥1280 | 272 | 0 | 300 (stored 240–380), resizer | centre tools; optional in centre while the bar is >1180 |
| 1100–1279 | 272 | 0 | **260** (`min(stored, 260)`), no resizer, 1px divider | optional (SAM/Заморозка/Сложный) in `More` at ≤1180 |
| <1100 | 0 | 52 | **overlay 300**, column 0 | optional in `More`; `More` and every command reachable |
| 860 | 0 | 52 | overlay | one row; centre may sit ~11px off centre (documented tolerance) |

`autolabel`, save and skeleton are permanent centre items at every width (D19);
no command is ever lost, only moved into `More`.

- **Content.** `.c-content` is the only large scrolling area; the toolbar and
  rail never scroll away. The canvas never scrolls: the photo is fitted to the
  space left by the toolbar, the sidebar/rail, the inspector and the hints row,
  capped at 2× (V16.1.0). The hints are a fixed footer row of `.main`, so they
  stay visible and are subtracted from the photo budget.
- **Surfaces.** Toolbar, sidebar, rail, inspector, rail panels and sheets are
  **solid** (`surface-1`/`surface-2`), separated by 1px hairlines. No Liquid
  Glass in the shell or the content layer; glass is limited to transient
  overlays (popovers, menus, the drag ghost) where it floats over content.
- **Photo proportions (16.0 W5).** The canvas viewport is the visible rectangle
  of the letterboxed model asset (`new_w × new_h` from
  `original_width/height`); the stage is shifted by `-pad` and pointer input
  maps back into the 640 space. List rows use `thumb?v=2`, the preview uses
  `/display`, and a neutral `--surface-3` sits behind the image — never the grey
  letterbox. `UI_DISPLAY_CROP=0` reverts the server response only; annotation
  coordinates do not change. An edit never writes a box outside the photo:
  move, resize and the keyboard nudge clamp the whole frame to this visible
  rectangle (W3.2), and a frame larger than the photo is squeezed to it.
  Measured on the isolated 500-image instance (2026-11-23): a 1920×1080 row
  gives a 640×360 viewport with `pad_y = 140`; a 1080×1920 upload gives a
  360×640 viewport with `pad_x = 140`. The preview is capped at `72vh`; a 16:9
  asset shows at 694×391 content inside a 726×391 box (the 16px side padding is
  inside the box), a 9:16 asset at 460×762. `/display` and `/thumb?v=2` send
  `no-cache` + ETag: their URL does not encode the blur state, so a 24h
  max-age would serve an unblurred asset after a region is added.
- **Canvas fit (V16.1.0).** `fit ≤ 2` is the base scale of the visible crop and
  `zoom` is the user factor `1…8` on top of it, so the badge reads 100% when the
  whole photo is visible. The viewport is `crop × fit`, pan is in viewport CSS
  px, and `S = fit × zoom` feeds every 640-space mapping (pointer input, stage
  translate, blur regions, chrome-inside). Annotation coordinates, the 640
  letterbox and export metadata are unchanged; only display scaling moves.
- Sticky section headers inside long lists; 1px separator, no shadow.
- Modals: max 720px wide; sheets slide from the right for detail/edit,
  centre for decisions. 38 legacy modals — migrate the top 10 only.
  Measured widths on the migrated set: settings and export 520, import 400,
  login 360, confirm dialog 460, training 640, metrics 760, preview 760,
  command palette 600 (radius 14, solid `--surface-1` — W6.1, no entrance
  animation — motion-spec §2).
  The centre dialogs cap at `calc(100vh - 48px)`: settings measures 520×976 at
  1024 height and 520×1032 at 1080; export is 520×576 at every width; the
  palette is 600×666 at 1024 and 600×700 at 1080; preview is 760×503 with a
  726×391 image box (694×391 content for a 16:9 asset). All measured 2026-11-23
  (M5).
- Command palette rows (W9, 2026-11-27) carry a 16px kind icon (an image row
  shows its 24px thumbnail instead), a two-line body — title with `<mark>` on
  the matched characters, subtitle — and the shortcut; a typed query adds a
  small `--font-11` kind label. The list stays the only scroll owner (60vh) and
  a `--font-11` footer repeats the keyboard hints (arrows, Enter, Esc). The
  surface is unchanged: solid `--surface-1`, no entrance, no glass.

---

## 6. Components

Each component has: default, hover, active/pressed, focus-visible, selected,
disabled, loading, error. No component ships without dark values.

**The kit (16.0 W2a)** lives in `js/components/*` (factories, strict types) and
`css/components.css` (one `.c-*` block per component, tokens only). Factories
take an explicit `deps` object (`t`, `document`, `focusTrap`) and never create
globals. The class contract is usable from static markup as well; the migrated
screens use the classes, W2b screens will call the factories.

| Component | Class root | Sizes | Notes |
|---|---|---|---|
| Button | `.c-button` + `--primary/--secondary/--ghost/--danger` | `--sm 28`, `--md 32`, `--lg 36` | kbd hint in `.c-button__kbd`; press is a tint for every tier, no scale |
| IconButton | `.c-button.c-icon-button` | 28/32/36 square | `aria-label` mandatory, tooltip recommended, count badge `.c-icon-button__badge` |
| Field | `.c-field` | 32 control | real `<label for>`, hint/error via `aria-describedby`, error is `role="alert"`; `control` = input / textarea / checkbox / radio / file |
| Select | `.c-select` | hidden `.c-select__control` 32; visible trigger 36 (28 in the `.attr-bar` adapters) | reuses the shared `.custom-select` listbox: the native `<select>` stays hidden and owns the value, `.options`, `change` and form submission; `enhanceSelect()` renders the rounded glass menu (`.custom-select-menu`, `backdrop-filter`), and the visible label names the trigger via `for`/`aria-labelledby`; `#behaviorSelect` in the inspector runs the same listbox directly |
| Segmented | `.c-segmented` | 28 item (22 in `--sm`); 34 outer box | radiogroup, one tab stop, arrows, matched-geometry thumb (transform 180ms) |
| Switch | `.c-switch` | 32×18 | checkbox with `role="switch"`; thumb 180ms `--ease-emphasized`, no overshoot |
| Popover | `.c-popover` | 28 rows | anchored, flips, Esc + outside click, no focus trap; `.c-popover--menu` for the legacy menus, `--inline` for the command list. The inline variant resets `max-height`/`overflow`, so the command palette's screen block owns the 60vh scroll container |
| Tooltip | declaration only | 12px | renders through `#global-tooltip` in `js/ui.js`; `title` is banned |
| Sheet | `.c-sheet` | 400/560 | right slide, focus trap injected from `js/ui.js`; no 16.0 screen uses it after the owner decision to centre every dialog |
| Modal | `.c-modal` | 400/520/720 | centre, top-drop 12px + 0.995 scale (W6.2), focus trap injected |
| Toast | `.c-toast` + `.c-toaster` | — | one `role="status"` host, undo action |
| EmptyState | `.c-empty-state` | — | icon 40 (20 compact), one sentence, one action |
| Row | `.c-row` | 36 measured | `__title`, `__meta`, `__actions`; marker `::before` |
| KeypointMap | `.c-kpmap` | row `<select>` is the app-wide native select (14 px text, 8/12 padding, 34.4 px measured — **not** `--control-sm`: the block's own rule is (0,2,1) and loses to the app-wide `select:not(…)` at (0,2,2)); the row list scrolls at `--space-10 × 8` (320 px, so five `kp_N` rows of ~42 px fit at 1280×720) | canonical keypoint mapping table (`.c-kpmap__rows`, `__row`, `__name`, `__select`, `__save`, `__status`): one `<label>` per row names its `<select>`; states default / hidden-empty (`[hidden]`) / busy (`is-disabled` + `aria-busy`) / saved (`role="status"`, `role="alert"` on failure) |
- **Button** — primary (accent fill), secondary (accent outline), ghost (neutral
  outline), danger. Height 28/32/36. Press = tint for every tier
  (`background` shift, `brightness(.96)` for primary), no scale, no hover lift.
  The shell toolbar additionally pins `transform: none` on press.
- **IconButton** — 28/32 square, radius 6, hover fill-1, tooltip required.
- **Segmented** — track `--segmented-track`, selected thumb surface-1 + elev-1,
  matched-geometry slide 180ms.
- **Field variants (W2b)** — `control: 'input' | 'textarea' | 'checkbox' |
  'radio' | 'file'`. A choice field is one `<label>` (16px box in a 24px row)
  so the text is the accessible name and there is no dead zone. Errors stay
  `role="alert"` + `aria-describedby`.
- **Settings modal (W2b)** — owner decision 2026-11-23: every dialog is
  centred. `#settingsModal` is a `c-modal` (520) with a fixed header, a body
  that owns the scroll and an always-visible footer. `js/ui.js` owns the trap
  and focus return. The kit also keeps `createSheet` for a future right-side
  detail panel; no 16.0 screen uses it today.
- **Keypoint mapping (Phase 3.6)** — the `.c-kpmap` block in the project
  settings writes only a point's `canonical` field (ADR-0025): it never renames
  a keypoint, an annotation or a file, and the schema merge keeps `edges`,
  `label_ru`, `label_en` and `parent`.
- **Legacy menus (W2b)** — sort / filter / export / bulk tag / file operations
  keep their ids and content nodes; `createPopover` owns placement, outside
  click and Esc. The filter menu keeps native checkboxes and is a dialog, not a
  menu. The command palette result list uses the same block in its inline
  variant and the shared roving tab stop.
- **Row actions (W2b)** — row actions are real `<button>`s, not
  `span[role=button]`. Image and trash actions reveal on hover or row focus;
  project settings/delete reveal on hover or `:focus-within`. A photo row in the
  project list carries one 24px kebab (`.img-more`) that opens the `.c-popover`
  action menu — rename / show on disk / delete (S3, N6) — so the filename keeps
  the row; trash rows keep their two buttons (owner decision D3).
- **Behaviour and box chrome (W3.3)** — behaviour is one monochrome sprite symbol
  per value (`#i-behavior-eat` … `#i-behavior-active`) with the translated name
  in the tooltip and the accessible name; colour is never the signal. Each box
  carries one `.box-chrome` row — confidence label, behaviour icon, animal ID —
  drawn at inverse-zoom scale (`transform: scale(var(--inv-zoom, 1))`) with its
  `transform-origin` at the frame corner, and moves inside the frame near the top
  edge. The row is `pointer-events: none` except the tooltip-only behaviour chip,
  so the box interior stays free for drawing. Neither the icon nor the row
  animates: the row is never transitioned (its scale is a static compensation for
  canvas zoom), the icon swaps its `href`, the row is written with the box frame.
- **Field** — 32px, surface-1, 1px separator, focus ring accent; error text 12px.
- **Select / Menu** — popover, radius 10, elev-2, 28px rows, checkmark on right.
- **Checkbox / Radio / Switch** — 16/18/32px; switch thumb 180ms on
  `--ease-emphasized`, **no overshoot or spring** (`--ease-spring` is the frozen
  trash lid only). Pointer targets are ≥24×24 (WCAG 2.2); the row checkbox draws
  a 16px box with a 24px hit area.
- **Tooltip** — 12px, surface-1 inverse in dark, 400ms open delay, 0ms close,
  never for essential information.
- **Sheet** — right side 400px, slides with `--ease-emphasized`, scrim 24%.
- **Modal** — centre, top-drop 12px + 0.995 scale + fade 180ms (W6.2); the
  `#dialogModal` alert scale 0.98→1 instead; focus trap, Esc closes.
- **Toast** — bottom-left above status bar, elev-2, 4s + undo action.
- **EmptyState** — icon 40px at 60% opacity, one sentence, one action.
- **Row** — 36px measured (32 is the target): the virtual scroller computes
  `top` from `ROW_H` in `js/main.js`, so height moves only together with
  `ROW_H`. Hover fill-1, selected accent tint (8–16%) + 2px accent marker.
  Image-row actions take no space at rest (width 0) and become 24px targets on
  hover or while the row or one of its actions has focus. Kit
  `.c-row__actions` (trash) keep their 50px slot and only fade in
  (opacity/visibility), so hovering never reflows the title; the trash title
  therefore measured 108px in the pre-shell 340px sidebar (M5) next to the 45px
  days meta — the 16.0 sidebar is 272px, so the truncation is unchanged in
  behaviour and the full name stays in its tooltip and `aria-label`. The selected row keeps its
  filename.
- **Progress** — 4px track, accent fill, no stripes, no shine.
- **Drag ghost (W6)** — `.c-drag-ghost`: a floating row proxy, 28px thumb +
  13px name (truncated) + count badge when more than one row is dragged. Glass,
  `elev-2`, `scale(1.02)`, tilt ≤ 1.5° from horizontal velocity, no transition on
  position (the transform is written once per frame). Max width 260px; the
  name truncates, the row label is never rebuilt from parts. While the magnet is
  in range it parks **just under** the bin — measured `left = bin.left`,
  `top = bin.bottom + 16` — so the bin, its lid, the accent ring and the 16px
  count badge stay visible. (M4 parked at `+6` and the badge overlapped the
  ghost's corner; M5 measured the badge at `bin.bottom + 12` and moved the park
  down 10px, covered by the CDP e2e.) **W5.2 (item 12, kept by the 2026-11-27
  review):** the park is clamped — the ghost parks under the bin when it fits
  above `innerHeight - 8`, otherwise it flips above
  (`bin.top - 16 - ghost.height`); `top` is clamped to
  `8 … innerHeight - ghost.height - 8` and `left` to
  `max(8, bin.left) … innerWidth - ghost.width - 8`. It stays visible with the
  sidebar bin and the rail bin alike (the rail bin sits at the bottom, where the
  park always flips). `will-change: transform` lives on this
  element only, which exists only for the duration of a drag. Source row:
  `.is-dragging-source` 40% opacity **and its actions hidden** (width 0, opacity
  0, visibility hidden), so a long name keeps the normal truncation while it is
  the source (M4 D2, closed in M5). Project drop target: `.is-drop-target` accent
  tint + 1px ring.
- **Trash target (W6)** — `.c-trash-target`: the bin in the Projects header (the
  rail slot in rail mode). Its
  outline (`#i-trash-lid`) is a separate SVG group (`transform-box: fill-box`,
  hinge at 11% / 100%) that rotates −45° when the magnet is armed —
  `--dur-normal` on `--ease-spring` — and closes with `--dur-lift` /
  `--ease-standard`. Under reduced motion it steps down 2px instead. Armed state
  = accent tint + 1px inset ring. W5.3: the
  icon's SVG root is `overflow: visible` inside `.c-trash-target`, so the open
  lid **paints outside the 16px icon box** instead of being clipped by the
  viewport; it is a 28px button, so the lid ink stays inside the button box and
  never covers the count badge. The 16px count badge sits at the bin's
  bottom-right (`bottom: -4px`), clear of the lid's moving end (e2e: no overlap
  with the open lid); it does overlap the bin's own bottom-right corner and the
  parked ghost's corner, which is the accepted icon-button badge position. The
  static `#i-trash` symbol (body + lid) stays the icon for every other surface.

### Behaviour block (V16.2 S2)

`#projectCalibrationGroup` — project settings → **Поведение / Behavior** — is the one place
the rules, the calibration and the labelling check are driven from (plan
`docs/behavior-v2-plan.md` §S2). Markup: `index.html` inside the group;
behaviour: `js/features/behavior-panel.js` (block) and `js/features/behavior-review.js`
(check-labelling dialog, built with `createModal` and mounted into the legacy stack).

- **Classes.** `.c-behavior` (root), `__counts`, `__count`, `__flag`, `__weak`,
  `__actions`, `__classifier`, `__status`; `__review-button` (the "Check labeling"
  trigger — it keeps the `.btn` row layout; the list root is `__review`, never the
  button); `__thr`, `__thr-group`, `__thr-title`,
  `__thr-row`, `__thr-label`, `__thr-value`, `__thr-unit`, `__thr-meta`, `__thr-stale`,
  `__thr-excluded` (thresholds dialog); `__review`, `__review-meta`, `__review-empty`,
  `__review-scroll`, `__review-table`, `__review-row`, `__review-file`, `__review-col--*`
  (review list). S3 adds `__model`, `__model-title`, `__model-line`
  (`is-active`, `is-warning`), `__engine`, `__engine-label`, `__engine-select`,
  `__recompute`, `__progress`. No id and no `data-action` is added: the block is addressed by these
  classes, by `data-behavior-part` / `data-behavior-action` hooks bound in the module, and by the
  existing `#projectCalibrationGroup` / `#projectClassifierStatus` (`#projectClassifierStatus` is the
  `__classifier` element inside `.c-behavior__model` — the model host — and has exactly one writer,
  `js/features/behavior-panel.js`).
- **Counts strip.** `__counts` is a gap-only flex row: every count is its own child and the
  column gap (`--space-3`, row gap `--space-1`) **is** the separator. There is no separator
  element and no `·` glyph, so a wrapped line starts and ends on a whole count at
  1280/1440/1920 in RU and EN — never on a dangling separator.
- **Model line (`__model`).** Four honest states, each a sentence, never a badge:
  no artifact ("model not trained", plus the weak-class sentence when the labels
  cannot train yet), usable + promoted ("active: OOF F1 x, rules y"), usable but not
  promoted ("not active: the rules are better"), present but unusable ("unusable:
  <reason>"). `outdated` (labels changed since training) is a second warning line — it
  asks for a retrain and never silently disables a promoted model. Metrics are
  `Intl` percentages; the rules baseline sits beside the model's OOF score.
- **Engine switch (`__engine`).** One native `<select>` (auto/rules/ml) that the module
  binds; it mirrors `summary.engine.configured` and snaps back to the stored word when
  the server refuses (`ml` with no artifact is a 409, announced as an alert). It carries
  `data-behavior-part` and `data-i18n-aria-label`, no id and no `data-action`.
- **Recompute (`__recompute`, `__progress`).** Two real buttons (empty / all). "All" goes
  through the shipped confirm with the number of labelled frames. `__progress` is a
  `role="status"` line: progress while the stage runs, then the итог. The итог renders the
  behaviour stage's own counts (`установлено N, пропущено M` in the pipeline log) through
  `t()` — `behavior.recompute.stageDone` / `stageApplied` — so an EN UI stays English; when the
  pipeline's line carries no counts (skipped, stopped, error) it is printed verbatim, never a
  fabricated number. The block stays static; there is no spinner and nothing for
  `prefers-reduced-motion` to switch off. The polling timer is cleared on a locale
  switch, on a terminal status and when the settings modal closes; the first poll happens
  immediately after the POST, then on the interval.
- **States.** `.is-warning` (calibration refused, labels stale after calibration,
  unusable/stale artifact, labels changed since training), `.is-success` (saved),
  `.is-error` (request failed, `role="alert"`;
  `role="status"` otherwise), `.is-disagreement` (review row: the rule's answer is
  emphasised with weight). A state is a quiet plate — neutral ink, full 1px border in the
  semantic colour — never a one-sided bar and never a coloured sentence. The weak class in
  the counts line carries `is-warning` **and** a `(!)` flag: colour is never the signal.
- **`saved=false` is a warning, not a success.** The line says in words that nothing was
  saved, the toolbar status stays neutral (never green) and the block draws only the
  `--warning` border of that plate. `--warning` (#ff9500 light) is below AA as text and
  below 3:1 as a lone boundary, so it is never the ink of a sentence and never the only
  signal — the words carry the state.
- **Tokens.** `--surface-1`/`--separator` (dialog surface, hairlines), `--fill-1` (state
  plate, hover), `--text-secondary` for meta, `--text-primary` for values, `--accent` for
  the file link, `--warning`/`--success`/`--danger` as state **borders** only,
  `--font-11`/`--font-12`/`--font-13`, `--space-*`, `--radius-sm`. No raw hex, no
  `!important`, no shadow, no gradient.
- **Motion.** The block is static: no transition and no entrance, so
  `prefers-reduced-motion` has nothing to disable. The thresholds and review dialogs keep
  the shipped kit behaviour (fade; no travel under reduced motion).
- **Content.** Numbers are `Intl`-formatted (`formatNumber`, percent and tabular figures),
  every string is i18n in RU and EN, `drink` is listed as an excluded class in words and
  never as a threshold, and every review row prints the backend's numeric justification
  (`nose_drop=1.26 >= 1.00`) verbatim.
- **Live locale switch.** Both dialogs re-render their body on `pdb-lang-change` while they
  are open — the thresholds rows (`__thr` content) and the review list — after
  `applyI18nToDOM` has retitled the shell, so a switch never leaves a half-translated
  dialog and needs no close/reopen.

---

## 7. Interaction states

| State | Treatment |
|---|---|
| Hover | fill-1 tint, 120ms; no movement on dense controls |
| Pressed | fill-2 tint (`brightness(.96)` for the primary); no scale anywhere in the shell or the 16.0 kit |
| Focus | 2px accent ring, 2px offset; never `outline: none` |
| Selected | accent tint (`--accent-soft`, 8% light / 16% dark) + 2px accent marker |
| Disabled | 40% opacity, no hover/active response |
| Loading | inline 14px spinner, preserve layout width |
| Error | danger border + 12px message, never colour alone |
| Dragging | source 40% opacity + actions revealed, ghost `elev-2` + 1.5° tilt max, parked under the bin (motion-spec §3) |

**State classes:** `.is-active` is canonical; `.active` is kept as an alias for
the legacy screens while they migrate. `.is-busy` swaps the label for a 14px
spinner and keeps the width. `.is-invalid` marks a field error (border + text,
never colour alone). `.is-selected` is the row/segment selection state.

**Tiers** (one vocabulary, no global `button:hover` transform):

| Tier | Hover | Press | Never |
|---|---|---|---|
| `.btn-primary` | accent-fill-hover tint | `brightness(.96)` tint, no scale | lift, shadow growth |
| `.btn-secondary` | accent-soft tint | `--bg-active` tint | lift |
| `.btn-ghost` | fill-1 tint | fill-2 tint | lift |
| `.btn-danger` | brightness +8% | brightness −6% | bounce |
| `.icon-btn` | fill-1 tint, text-primary | fill-2 tint | scale, travel |
| `.row` / list rows | fill-1 tint | fill-2 tint | lift, shadow |
| Cards (`stat-card`, `upload-zone`) | tint / `--elev-1` | state change only | bounce, spring |

`.btn-danger` and `.c-button--danger` paint `--danger-fill`, never the ink token,
so white text stays at 5.38:1 in both themes; the badges use the same fill.

---

## 8. What changes from 15.8

1. Base text 17px → 13px; type scale becomes a real scale.
2. Global `button:hover` lift removed. Interaction feedback becomes per-tier.
3. Surfaces get three levels; shadows get calmer and fewer.
4. Rows tighten to 32px; icon buttons to 28/32. **Density freeze:** the shipped
   row is 36px while `ROW_H` in `js/main.js` drives virtual-scroll hit-testing;
   the 32px target moves only together with `ROW_H` in W4, one PR with a
   500-row scroll trace and a baseline refresh. Until then 36 is the contract.
5. Emoji → sprite icons (see `icons.md`).
6. Glass is limited to transient overlays over content; the shell chrome is
   solid.
7. Motion gets tokens and a budget (see `motion-spec.md`).
8. Light/dark checked together; no dark-only tokens.
9. The shell is a fixed window frame: a full-width one-row toolbar, a workspace
   grid with sidebar/rail, content and a trailing inspector. The attribute bar
   and tags live in the inspector; no bottom bar (ADR-0021).
10. The `c-*` kit is the only source for new controls; screens migrate by
    swapping classes, never by copying CSS.
11. Selection feedback keeps accent ink on a **solid surface** (`--surface-1` +
    `--separator`), not on the accent wash: 12px accent-on-`accent-soft` was
    3.86:1 (tag bulk chip) and 4.18:1 (bulk bar). This is the contrast fix for
    baseline defect #1, not a new aesthetic — the accent stays the ink.
12. Primary fills use `--accent-fill` and darken on hover
    (`--accent-fill-hover`). Dark `--accent #0a84ff` with white text is 3.65:1;
    `#0a6fd8` is 4.91:1. The bright accent stays for ink, selection and focus,
    never behind small white text.
13. Danger fills use `--danger-fill` for the same reason: white on the bright
    red measured 3.54:1 (light `#ff3b30`) and 3.30:1 (dark `#ff453a`). Light
    `--danger` ink moved to `#d70015` (DESIGN's documented value, 5.38:1 on
    `--surface-1`); dark ink stays `#ff453a` (4.98:1 on `#1c1c1e`).
14. Primary actions never paint a gradient. The full-pipeline button was an
    accent→success gradient; white on the dark success green measured 2.02:1
    and the accent end 3.65:1, so the label failed AA on part of its own
    background. It is now a plain `.c-button--primary` (`--accent-fill`, 4.91:1
    in dark), and `tests/test_design_tokens.py` keeps gradients off the primary
    tier.
15. A per-project **confidence threshold** (5–95%, step 1%; empty or reset =
    the global 25%) filters autolabel saves — single, batch, pipeline and debug
    alike. Existing boxes are never deleted by a threshold change (W8).
16. **Behaviour is an icon, not a colour** (W3.3), and every box has one chrome
    row instead of three floating chips. The sidebar row indicator uses the same
    symbols.
17. **Undo/redo is per image** for boxes and blur (⌘Z / ⌘Y or ⇧⌘Z); the list
    delete keeps its own undo in the toast, and tags are not undoable in this
    pass (W2).
18. **Dialogs are solid and move like macOS.** Modals, sheets and the command
    palette are `--surface-1` with a `--separator` hairline; the scrim is dim +
    **2px** blur; large dialogs top-drop and `#dialogModal` scales 0.98→1 (W6).
19. **The command palette searches the whole app** — commands, images,
    projects, tags, settings sections, guide steps and shortcut rows — with
    fuzzy ranking and a `<mark>` on the matched characters (W9).
20. **Drag-to-trash is viewport-safe:** the ghost's park is clamped on both axes,
    and the open lid paints outside its 16px icon box instead of being clipped
    (W5.2, W5.3). Starting the tour from Trash is refused with a toast (W5.4).

Migration is incremental: tokens → primitives → screens. No big-bang rewrite of
`style.css`, no framework, no build step.
