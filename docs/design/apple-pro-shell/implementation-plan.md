# Implementation plan — Apple Pro shell

Phased execution plan. Each phase is shippable and revertible. Do not start a
phase until the previous phase's exit criteria are green.

Read [`agent-brief.md`](agent-brief.md) before touching code.

---

## 0. Preconditions

- Owner decisions D1–D20 are accepted.
- ADR-0021 is accepted.
- Working tree is clean except for this documentation pack.
- Baseline screenshots exist at 1280, 1440, 1920 in light and dark.
- The app runs locally (`python run.py`) and the 500-row test instance is
  available for performance work.

If any of these is false, stop and report; do not improvise.

---

## 1. File map

### New files

| File | Purpose |
|---|---|
| `css/shell.css` | Shell layout, toolbar zones, rail, floating panels, inspector. Tokens only. |
| `js/features/workspace-shell.js` | Modes, persistence, rail panels, trash pre-hook, focus interaction. |
| `js/features/toolbar-overflow.js` | Reparent optional toolbar nodes into More on narrow widths. |
| `js/features/inspector-shell.js` | Empty state observer, resizable divider, overlay behaviour. |
| `tests/test_shell_contract.py` | DOM contract: ids/actions, zones, no duplicates, tags/inspector. |

### Modified files

| File | Change |
|---|---|
| `index.html` | New shell DOM; toolbar zones; rail; inspector container; move `#attrBar` and `#tagChipsBar`; More menu; no command removed. |
| `style.css` | Move/neutralise legacy shell layout blocks; keep component styles. No new debt. |
| `css/components.css` | Add `right-start` popover placement and rail-panel arrow if needed. |
| `js/main.js` | Import the new feature modules; add `#inspector` to the global deselect ignore list (one selector on an existing line). No feature logic; line count must not increase. |
| `js/theme.js` | Close rail panel when focus mode turns on; expose no new globals. |
| `i18n.js` | New RU/EN keys for More, inspector sections, rail labels, empty state. |
| `docs/adr/README.md` | Add ADR-0021 row **only when the owner allows editing existing docs**. This pack deliberately did not touch it. |

### Frozen files — do not edit

| File | Reason |
|---|---|
| `js/features/view-transition.js` | Trash crossfade; frozen. |
| `js/features/drag-trash.js` | Drag physics, trash drop, undo; frozen. |
| `js/features/drag-geometry.js` | Drag math; frozen. |
| `js/features/w2a/save-indicator.js` | Save accessible text; frozen. |
| `js/features/w2a/attr-bar.js` | Blur button label/observer; frozen. |
| `js/features/w2a/sidebar-rows.js` | Row decorators; frozen. |
| `js/features/w2a/list-keyboard.js` | Roving tab stops; frozen. |
| `js/features/w2b/trash-view.js` | Trash empty state; frozen. |

If a task seems to require editing one of these, stop and write an addendum in
`decisions.md`. Do not edit first.

---

## 2. Phase 0 — Baseline and guardrails

**Goal:** make loss detectable before moving anything.

Tasks:

1. Capture the action manifest from `index.html`:
   - every `id`;
   - every `data-action`;
   - `data-requires`, `data-expert-only`, `data-hide-in-local`;
   - duplicate-id check.
2. Compare with [`action-manifest.json`](action-manifest.json). Fix the manifest
   if it missed a real control; do not remove entries to make it pass.
3. Add `tests/test_shell_contract.py`:
   - the manifest ids/actions exist exactly once;
   - `#trashToggleBtn`, `#saveIndicator`, `#saveIndicatorText`, `#attrBar`,
     `#tagChipsBar` are present once;
   - the toolbar has 19 commands;
   - the inspector contains `#attrBar` and `#tagChipsBar` (this assertion starts
     failing in phase 4, so add it with `xfail`/skip until then or add it in
     phase 4).
4. Capture baseline screenshots: 1280, 1440, 1920, light/dark, empty state,
   image selected, trash view, attr bar visible.
5. Record baseline performance for pane-like operations if available.

Exit criteria:

- Manifest test green.
- Screenshots committed under `docs/design/apple-pro-shell/baseline/` (or an
  existing baseline folder).
- No product code changed.

---

## 3. Phase 1 — Shell skeleton

**Goal:** replace the floating card layout with a window frame + toolbar +
workspace grid, while every existing command is still visible and functional.

Tasks:

1. Add `css/shell.css`:
   - `.c-window`, `.c-toolbar`, `.c-toolbar__leading/center/trailing`,
     `.c-workspace`, `.c-sidebar`, `.c-content`, `.c-inspector`.
   - Tokens only; no raw hex; no `!important`.
   - Toolbar 52px; sidebar 272 (update 2026-11-26); inspector 300; solid
     surfaces.
2. Restructure `index.html`:
   - `.app` becomes `.c-window > .c-toolbar + .c-workspace`.
   - Move the existing toolbar buttons into the three zones. Do not delete any.
   - Keep the existing ids/actions.
   - Keep `.brand` and `.sidebar-body` as the sidebar children.
   - Add an empty `.c-inspector` container for phase 4 as a **hidden/0-width
     placeholder**; the attr bar can remain in `.main` until phase 4. Do not
     take 300px from the content before the inspector exists.
   - **Keep the mandatory legacy aliases** on the new nodes: `.toolbar`,
     `.attr-bar`, `.tag-chips-bar`, `.sidebar`, `.sidebar-body`, and
     `.attr-actions` inside `#attrBar`. `main.js` still queries them.
3. Neutralise the legacy `.app`, `.sidebar`, `.main`, `.toolbar` layout rules by
   scoping them or moving them to `shell.css`. Do not delete component styles.
4. Keep the toolbar one row. If a node does not fit, do not wrap; this is what
   phase 2's overflow will solve.
5. Verify the app boots, lists load, selecting an image still works, the attr
   bar still appears (temporarily in `.main`), modals still open.

Exit criteria:

- One-row toolbar at 1280 with all 19 commands present (some may be visually
  tight; overflow is phase 2).
- No horizontal page scroll at 1280.
- No JS errors; no failed requests.
- Manifest test green.
- Light/dark screenshots at 1280/1440/1920.

---

## 4. Phase 2 — Toolbar composition and overflow

**Goal:** one-row Apple toolbar with a centred tool group, a trailing primary,
a More menu, and a lossless overflow.

Tasks:

1. Add `More` (`ellipsis`) on the trailing edge, after the primary.
2. Move the inventory's More-only commands into the More menu:
   `runAsyncAutolabel`, `clearBoxes`, `streamsBtn`, `tracksBtn`,
   `videoPlayerBtn`, `trackMgmtBtn`, `webhooksBtn`, `focusModeBtn`.
3. Keep `bulkTagBtn` / `fileOpsBtn` / `cancelOpBtn` in the trailing group,
   hidden by their existing logic; they are contextual, not More.
4. Add `js/features/toolbar-overflow.js`:
   - `ResizeObserver` on the toolbar;
   - move `button.optional` nodes into `#toolbarMoreGroup` when they do not fit;
   - restore them in order;
   - never clone; never duplicate ids;
   - close/defer while the More menu is open.
5. Mark center items:
   - `data-toolbar="permanent"`: `autolabel`, save, `skeleton` — **never**
     overflow; `TOUR_STEPS` targets them.
   - `data-toolbar="optional"`: `SAM`, `freeze`, `hard` — may move to More.
6. Remove `kbd` chips from dense toolbar buttons; keep the shortcut strings in
   tooltips, the More menu and the shortcut sheet.
7. Ensure the primary is the only accent-fill button.

Exit criteria:

- 1280: one row; centered tools; primary trailing; More visible.
- 1100: `SAM`/`freeze`/`hard` in More; centre still has autolabel, save,
  skeleton.
- 980: autolabel, save, skeleton remain visible; there is no subtitle node
  (N/A — Phase 7 reconciliation).
- Every command reachable at every width.
- Toolbar has no second row at any tested width.
- Tour steps 4, 5, 7 still highlight visible nodes at 1280 and 1024.
- Manifest test green.

---

## 5. Phase 3 — Rail and floating panels

**Goal:** collapsed sidebar becomes a 52px rail; home/projects/upload/images
open as non-modal panels; trash stays a visible target.

Tasks:

1. Add `.c-rail` with home, projects, upload, images, trash, expand.
2. Add `js/features/workspace-shell.js`:
   - read/validate `pdb_shell_mode`;
   - set `html[data-shell-mode]`;
   - set/clear `html[data-rail-panel]`;
   - position `.brand` or `.sidebar-body` as a fixed panel next to the rail;
   - one panel at a time;
   - outside pointerdown/Escape close;
   - focus first control; return focus to the rail button;
   - close panel on focus mode, sheet, menu, palette, or mode change;
   - `matchMedia('(max-width: 1099px)')` forces rail visual and closes panels
     without overwriting the stored preference.
3. Remove `backdrop-filter`/`filter`/`transform` from `.c-sidebar` in rail
   context so the fixed panel is not clipped. Use a solid surface.
4. Move the `.sidebar-trash` wrapper (button + badge) between the Projects
   header and the rail. One node, moved; do not duplicate.
5. Add the trash pre-hook:
   - document-level capture listener for `#trashToggleBtn`;
   - if rail and Images panel is not open, open it with `data-instant="1"`;
   - do not prevent default or stop propagation;
   - the existing `view-transition.js` then runs unchanged.
6. Hide other sections when a panel is open via
   `html[data-rail-panel="projects"] .sidebar-body > ... { display:none }`.
7. Add `pdb_shell_mode` persistence and expand button.
8. Add `aria-expanded`/`aria-controls`; `role="dialog"` on the panel.
9. Tour integration: document-capture on `#tourBtn`; if rail, expand the
   sidebar and close the panel before the existing tour handler runs. Do not
   edit `TOUR_STEPS` or `_tourRender`.

Exit criteria:

- Rail is 52px; 5 buttons + expand; all six have labels/tooltips.
- Home panel shows the existing `.brand` with all 9 header actions.
- Projects/upload/images panels show the live sections, not copies.
- One panel only; Escape and outside click close; focus returns.
- Trash is visible in rail; clicking it opens Images and runs the existing
  crossfade.
- Drag from the Images panel to the rail trash works; lid animation runs; drop
  and undo work.
- Starting the tour from rail expands the sidebar; steps 1–3 and 4/5/7
  highlight visible nodes.
- No focus loss; no duplicate ids.
- Light/dark screenshots.

---

## 6. Phase 4 — Inspector and tags

**Goal:** move the attribute bar and tags into a trailing inspector without
changing their behaviour.

Tasks:

1. Move `#attrBar` from `.main` into `.c-inspector` (same node).
2. Move `#tagChipsBar` into `.c-inspector`, after `#attrBar` (same node).
3. Restructure the internal rows into sections:
   - Объект, Быстрые действия, Отображение, Действия, Проверка, Теги.
   - Keep every id/data-action; do not add `Сброс`/`Заморозить`.
4. Style:
   - solid `surface-2`, no glass, no backdrop-filter on `#attrBar`;
   - rows 28–30px; label left, control right;
   - action buttons in 2/3-column grids;
   - tag chips wrap in a column; add a `tag-chips-title` inside the bar so it
     hides with the bar.
5. Add `js/features/inspector-shell.js`:
   - observe `#attrBar` display and toggle `.c-inspector__empty`;
   - resizable divider 240–380, keyboard arrows/Home/End;
   - persist `pdb_inspector_width`;
   - below 1100px, overlay mode with scrim and the existing focus trap;
   - toggle via toolbar, More, and `Alt+Cmd+I`.
6. Add `data-inspector-open` persistence.
7. Keep `#reviewActionsGroup` visibility logic; hide the section title when the
   group is hidden.
8. Ensure the tag bar's `renderTagChips()` display logic still works.
9. Keep `.attr-actions` inside `#attrBar` so `_installAttrBar` can insert the
   validate button.
10. Add `#inspector` (or `.c-inspector`) to the global deselect ignore list in
    `js/main.js:10631–10645`. One selector edit; no new lines/logic. Verify
    clicking the inspector header, section title or divider does not clear the
    box selection.

Exit criteria:

- Inspector contains all 20 attr buttons + fields + tags; no command missing.
- Empty state appears when no box is selected; attr bar hidden.
- Tags toggle and bulk text work; adding a tag still opens the existing modal.
- Resize 240–380 works by pointer and keyboard; width persists.
- Below 1100 the overlay opens/closes; focus trap; Escape.
- No glass in the inspector.
- Clicking inspector header/section title/divider does not clear the selection.
- Manifest test green; tags are inside `#inspector`.

---

## 7. Phase 5 — Motion and a11y

**Goal:** replace decorative/legacy motion with the Apple criteria; make reduced
modes complete.

Tasks:

1. Add the pane transitions (180ms emphasized) and panel/menu fades (120ms).
2. Remove the switch overshoot: `--ease-emphasized`, no stretch/bounce.
3. Remove hover/press travel from shell controls; press = tint.
4. Remove data flourishes from the shell path: no box enter/settle, no row
   enter/leave, no tag animation, no badge loop.
5. Replace the global `0.001ms !important` reduced-motion override with
   per-component rules (see `motion-spec.md` §5).
6. Add `prefers-reduced-transparency` and `prefers-contrast` token overrides.
7. Keep the existing save pulse and trash lid; do not “improve” them.
8. A11y pass:
   - `aria-expanded`/`aria-controls`;
   - panel `role="dialog"` non-modal; sheets trapped;
   - toolbars groups;
   - focus visible;
   - 28px targets + spacing;
   - accessible names for new icon-only controls;
   - i18n RU/EN for new labels.
9. Do not add motion to the rail panel when it is opened by the trash pre-hook;
   `data-instant="1"`.

Exit criteria:

- Reduced motion: panes instant, panels/menus/sheets fade, switch instant,
  trash steps, no save pulse.
- Reduced transparency: solid shell.
- Keyboard-only pass: tab/arrow/Escape, focus return, no trap outside sheets.
- No animation on rows/boxes/hover; no blur/z/bounce.
- Light/dark contrast pass.

---

## 8. Phase 6 — Responsive and overlay

**Goal:** make the shell correct at 1024–1920 without a second toolbar row.

Tasks:

1. Implement the width table in `shell-spec.md` §10.
2. Forced rail below 1100px (strict `<1100`; exactly 1100 is wide); close
   panels; restore the stored mode on widen.
3. Inspector 260px in the 1100–1279px band; overlay below 1100px.
4. Toolbar overflow: optional tools → More at ≤1180. The 980/860 rows of the
   early plan were superseded by D19: `autolabel`, save and skeleton stay in the
   centre at every width, and there is no subtitle element to hide.
5. Truncate the project title; there is no subtitle node.
6. Test 1024/1280/1440/1920, RU and EN, light and dark — plus the boundary
   widths 1100/1099 and 1280/1279.

Exit criteria:

- No horizontal page scroll; no two-row toolbar.
- All panes reachable at every width.
- Trash drag works in rail at 1024 and 1280.
- Inspector overlay usable at 1024.
- No clipped RU labels.

---

## 9. Phase 7 — Verification and cleanup

Tasks:

1. Run the full suite in [`verification.md`](verification.md).
2. Remove compatibility aliases only after every screen is migrated; do not
   delete legacy rules in the same PR as behaviour changes.
3. Update the inventory/manifest if (and only if) the owner approved a real
   command change.
4. Reconcile `DESIGN.md`/`motion-spec.md` in a separate documentation pass.
5. Keep the ADR-0021 row in `docs/adr/README.md` in sync with this pack.

Exit criteria:

- Definition of Done in `verification.md` is fully checked.
- No regression in trash, save, tags, export, i18n, or ML coordinates.

**Status (2026-11-26): done.** Evidence:
[`evidence/2026-11-26-phase7/README.md`](evidence/2026-11-26-phase7/README.md)
(commits, debt register, docs reconciliation, gates, browser matrix, perf).

Phase 7 did **not** remove the legacy aliases: `.toolbar`, `.attr-bar`,
`.tag-chips-bar`, `.sidebar`, `.sidebar-body` and `.attr-actions` are still read
by `js/main.js` and the frozen drag module, so deleting them would be a
behaviour change, not a cleanup. The manifest was not changed: no command
changed. The inventory/manifest therefore stay at their 2026-11-25 capture.

---

## 10. Risk register

| Risk | Probability | Impact | Mitigation |
|---|---|---|---|
| A command is lost during DOM moves | medium | high | manifest test every phase; no clones |
| Trash drag breaks in rail | medium | high | keep one `#trashToggleBtn`; panel is `.sidebar-body`; pre-hook before view-transition |
| Fixed panel is clipped by `backdrop-filter` | medium | high | solid sidebar; no filter/transform/contain on the ancestor |
| Duplicate ids after rail | medium | high | contract test; move, never copy |
| Attribute handlers break after re-sectioning | medium | high | keep ids/data-action; no wrapper that swallows clicks |
| Toolbar overflow loses a command | low | high | reparent same nodes; manifest test at each breakpoint |
| Tour highlights a hidden node | medium | high | autolabel/save/skeleton never overflow; expand before tour from rail |
| Global deselect clears box selection | medium | high | keep `.toolbar`/`.attr-bar`/`.tag-chips-bar` aliases; add `#inspector` to the ignore list |
| `.attr-actions` removed during re-sectioning | low | medium | keep the container; `_installAttrBar` depends on it |
| Legacy alias removed too early | medium | high | keep `.sidebar`/`.sidebar-body`/`.toolbar`/`.attr-bar`/`.tag-chips-bar` until handlers migrate |
| `main.js` grows | medium | medium | new modules only; ratchet test |
| Reduced motion becomes all-or-nothing | medium | medium | per-component rules; 80ms opacity |
| Rail panel steals focus from trash click | low | medium | `data-instant` and no focus on the trash pre-hook |
| Drag-to-project missing in rail | known | low | deferred; document; require expanded |
| i18n keys missing | medium | low | add RU+EN; `check_i18n.py` |
| Visual regression at 1280 | medium | medium | screenshots; RU/EN; light/dark |

---

## 11. Rollback

- No runtime feature flag. Each phase is a revertible commit (or a small series).
- Keep compatibility aliases/legacy selectors until phase 7, so reverting a
  single phase does not orphan a screen.
- Never commit a phase with a broken trash/save/tag path “to fix later”.
- If a phase cannot meet its exit criteria, stop; do not start the next one.

---

## 12. Deferred items

- Drag-to-project in rail.
- Two simultaneous panels.
- Resizable sidebar.
- Re-skinning the trash/save visuals.
- Rewriting DESIGN.md/motion-spec.md.
- A full “Apple” pass on modals/sheets beyond the shell scope.

Record any new deferral in `decisions.md`, not here.
