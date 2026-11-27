# ADR-0021: Apple Pro shell — unified toolbar, rail navigation, trailing inspector

## Статус

Accepted (owner decision 2026-11-25). **Implemented in V16.0.0**: phases 0-6
shipped on `V16-Beta`, phase 7 (verification and cleanup) closed on
2026-11-26. Implementation follows
`docs/design/apple-pro-shell/implementation-plan.md`; this ADR records the
decision, not the code. Evidence, gates and the debt register live in
`docs/design/apple-pro-shell/evidence/2026-11-26-phase7/README.md`.

## Реализация

| Phase | Commit | Evidence |
|---|---|---|
| 1 toolbar + zones | `9344ef8` | `evidence/2026-11-25-phase1` |
| 2 More + overflow | `6544068`, `3c76a31` | `evidence/2026-11-25-phase2` |
| 3 sidebar to rail | `b4cb865` | `evidence/2026-11-25-phase3` |
| 4 inspector | `1e1df07` | `evidence/2026-11-25-phase4` |
| 5 motion + a11y | `3cb9569`, `79cad44` | `evidence/2026-11-26-phase5` |
| 6 responsive + overlay | `48d56c7`, `10e207a` | `evidence/2026-11-26-phase6` |
| 7 verification + docs | `312b3bf`, `79e1dda` (audit fix) | `evidence/2026-11-26-phase7` |

The Phase 6 audit closed at P0 = 0 with its single P1 fixed in `10e207a`. The
remaining P2 items are classified in the phase 7 debt register; the local ones
(tour resize guard, focus return, boot `lang`, resizer capture, More state tint,
runtime menu positioning, first-frame rail fallback) were fixed in the
2026-11-26 P2 reconciliation, and the rest are ACCEPTED/DEFERRED with a reason. The legacy aliases (`.toolbar`, `.attr-bar`, `.tag-chips-bar`,
`.sidebar`, `.sidebar-body`, `.attr-actions`) are still required by
`js/main.js` and the frozen drag module.

## Контекст

The 16.x shell is a web dashboard wearing Apple colours:

- a floating, rounded, glass toolbar card inside the content area, which wraps
  to two rows at 1280 (882×94 in RU) and mixes text buttons with bordered
  square icon buttons;
- a 340px sidebar with a 24px wordmark, an author credit and a grid of header
  actions;
- an attribute bar pinned at the bottom as a glass panel with 20+ outlined
  chips — a tag cloud rather than an inspector;
- every dialog centred with a glass gradient and a 40px backdrop blur;
- 19 glass surfaces and 32 legacy keyframes, including bounces on annotation
  boxes and infinite pulses;
- no compact navigation state; hiding the sidebar removes navigation entirely.

ADR-0019 accepted a two-row toolbar and a bottom attribute bar as a compromise:
“Свернуть toolbar в один ряд — на 1280 не помещается; скрывать действия в меню
«…» меняет продукт, а не раскладку.” The owner has now approved a different
composition: a one-row toolbar with an overflow menu, a rail, and a trailing
inspector. Apple HIG Toolbars, Sidebars, Split views, Panels, Windows, Motion
and Accessibility provide the rules used by the new pack
(`docs/design/apple-pro-shell/hig-basis.md`).

## Решение

1. **One-row unified toolbar.** Full width, 52px, three zones: leading
   (sidebar toggle + project title), centre (frequent tools), trailing
   (inspector, export, primary, More). One prominent action, trailing:
   «Полная разметка». Toolbar items are borderless 28×28 symbols. The centre
   collapses into the More overflow menu; it never wraps to a second row.
2. **Sidebar and rail.** Expanded 272px. Collapsed 52px rail with home,
   projects, upload, images, then trash at the bottom. The home panel is the
   existing `.brand`; section panels are the existing `.sidebar-body` showing
   one live section. No DOM copies, no duplicate ids. One panel at a time,
   arrow, Escape, focus return. **Update 2026-11-26: expanded sidebar 272px**;
   the rail's own expand button is removed, the toolbar toggle is the only
   expand control.
3. **Trailing inspector.** The existing `#attrBar` and `#tagChipsBar` move into
   a trailing inspector (300px, resizable 240–380; overlay below 1100px, strict). Solid
   surface, no glass. Tags are the last section. The empty state is explicit.
4. **Trash is frozen.** `#trashToggleBtn`, the lid rotation, drag-to-trash, the
   list ↔ trash crossfade, toast/undo and the keyboard path are unchanged. The
   existing wrapper is moved between the Projects header and the rail; it is
   never duplicated. A document-capture pre-hook opens the Images panel before
   the existing transition runs in rail mode.
5. **Save indicator is frozen.** `#saveIndicator`, `#saveIndicatorText`,
   `.save-wrap`, `clean/dirty/saved` and the 400ms pulse remain (the
   documents said 420ms until the phase 7 reconciliation; the CSS was
   not changed).
6. **No new commands.** `More` is an overflow container. The complete inventory
   is `docs/design/apple-pro-shell/action-manifest.json`.
7. **Solid shell.** Toolbar, sidebar, rail, inspector, panels and sheets are
   solid; no Liquid Glass in the content layer; reduced transparency is
   handled.
8. **Motion criteria over effects.** No animation on frequent UI/data; no
   blur/z/bounce; panes 180ms; panels/menus 120ms; switch without overshoot;
   reduced motion is a complete alternative. The trash lid and save pulse are
   preserved exceptions.
9. **Tour and legacy selector compatibility.** `autolabel`, save and skeleton
   never overflow to More; the tour expands the sidebar when started from rail.
   `.toolbar`, `.attr-bar`, `.tag-chips-bar`, `.sidebar`, `.sidebar-body` and
   `.attr-actions` remain as aliases on the new nodes; `#inspector` joins the
   global deselect ignore list. These keep existing `main.js` handlers working
   without a rewrite.

**Update 2026-11-26 (pre-release review, supersedes the affected clauses above).**
The shipped shell measures **272px** for the expanded sidebar (see item 2) and
one row of three upload tiles at that width. The **status host** lives at the end
of the toolbar leading zone — there is no bottom status bar. The inspector keeps
**no title bar, no close button and no empty state** (owner decision of
2026-11-26): the toolbar toggle is the only control, the overlay closes with
Escape or the scrim, and `aria-label` carries the accessible name. The bin stays
in the **Projects header** (owner reversal, 2026-11-27 — the W5.1 move into
`.brand` was reverted) and scrolls with the project list; Trash view hides the
project rows while the header and the bin stay operable. The inspector scrolls
once: `#attrBar` and `#tagChipsBar` share one scroll wrapper, so tags never own a
second scrollbar.

## Последствия

+ The shell reads as a professional macOS-style tool rather than a web
  dashboard: one toolbar row, persistent navigation, a real inspector.
+ Every existing command remains reachable; the manifest makes loss testable.
+ The trash and save behaviours that already work are protected from the
  redesign.
+ Fewer glass surfaces and no decorative loops reduce paint/compositor cost and
  visual noise.
+ Reduced motion/transparency/contrast become first-class instead of a global
  “turn everything off” rule.

− The toolbar composition changes; the 16.x screenshots and the ADR-0019
  toolbar conclusion are obsolete.
− The rail panel technique depends on the sidebar not using
  `backdrop-filter`/`filter`/`transform` (fixed descendants would be clipped).
− Drag-to-project in rail mode is deferred; with one panel at a time, images
  and projects cannot both be visible. Expanded mode retains it.
− The rail is a composition (sidebar + toolbar + popover), not a literal HIG
  component; this must be stated in reviews.
− The legacy aliases are temporary scaffolding: they keep old handlers working
  but must not become the permanent naming scheme.
− The attribute bar and tags move; internal markup is re-sectioned while ids
  and handlers stay.
− DESIGN.md and motion-spec.md become partially stale for the shell scope until
  a separate documentation pass updates them.

## Альтернативы

1. **Keep the floating rounded toolbar** — visually “Apple-like” but not a
   macOS window toolbar; it wraps at 1280 and hides the hierarchy. Rejected.
2. **Keep the bottom attribute bar** — HIG Windows warns against critical
   actions in a bottom bar; the bar consumes the canvas height and reads as a
   chip cloud. Rejected.
3. **Duplicate the sidebar sections inside rail popovers** — would break
   `MutationObserver`s, roving tab stops, virtual-scroll state and drag
   scrollers. Rejected.
4. **Use a sheet for the inspector** — a modal task is the wrong model for a
   persistent selection inspector; Panels/Split views point to a trailing pane.
   Rejected.
5. **Add a second panel so drag-to-project works in rail** — violates the
   one-popover rule and adds state. Deferred instead.
6. **Full rewrite of style.css** — too risky; the shell is migrated in place
   with a new `css/shell.css` and phased DOM moves. Rejected.

## Ссылки

- Pack: `docs/design/apple-pro-shell/README.md`
- Apple HIG basis: `docs/design/apple-pro-shell/hig-basis.md`
- Inventory: `docs/design/apple-pro-shell/inventory.md`,
  `docs/design/apple-pro-shell/action-manifest.json`
- Shell: `docs/design/apple-pro-shell/shell-spec.md`
- Motion: `docs/design/apple-pro-shell/motion-spec.md`
- Plan: `docs/design/apple-pro-shell/implementation-plan.md`
- Verification: `docs/design/apple-pro-shell/verification.md`
- Supersedes in part: ADR-0019 (toolbar and bottom attribute bar conclusions).
  ADR-0019's fixed chrome / scrolling canvas model remains.
- Amends in part: ADR-0015 (motion tokens remain; reduced-motion handling and
  the switch curve are refined by `motion-spec.md`).
