# Decisions — Apple Pro shell

Owner decisions from the design review on **2026-11-25**. These are binding for
the implementation; if one becomes wrong, add a dated addendum below instead of
changing history silently.

---

## D1. Brand block stays

The sidebar keeps `Dataset`, `Builder · V16.0.0` and `create by Xulkvan`.
Do not replace it with a compact app title or move the author credit to About.
The version badge remains the history-versions control and keeps
`accessible-names.js` behaviour.

## D2. Rail contents

The collapsed rail has **five existing controls plus expand**:

1. home
2. projects
3. upload
4. images
5. trash (the existing `#trashToggleBtn`, kept visible because it is a drag
   target)
6. expand

There are no palette/settings/versions buttons in the rail. Those live inside
the **home panel**, which is the existing sidebar header (`.brand`) floating
next to the rail. This is not a copy of the header; it is the same DOM.

## D3. Toolbar is centred

The toolbar is a three-zone grid: leading (`sidebar toggle`, project title),
center (frequent tools), trailing (`inspector`, `export`, primary, `More`).
The center group is truly centred, not pushed right by a flexible leading
column.

## D4. Primary action

The only prominent (accent-fill) button is **«Полная разметка»**
(`#pipelineBtn`). `Автометка` is a normal toolbar item. `Экспорт` is a normal
toolbar item with a trailing ellipsis in its tooltip.

## D5. Center toolbar set

Center, left to right:

`Автометка`, `Сохранить` (with the existing save dot), `divider`, `Скелет`,
`SAM`, `Заморозка`, `Сложный`.

`Очистить`, `Экспорт` and all data/integration commands are not in the center.
`Очистить` goes to `More`; `Экспорт` goes to the trailing edge.

## D6. Overflow

`More` is an overflow **container**, not a new command. It holds existing
commands only:

`runAsyncAutolabel`, `clearBoxes`, `streamsBtn`, `tracksBtn`,
`videoPlayerBtn`, `trackMgmtBtn`, `webhooksBtn`, `focusModeBtn`.

If a command is moved to `More`, it is still the same node with the same
`id`/`data-action`; no duplicates.

## D7. Inspector contents

The trailing inspector hosts the complete existing attribute bar plus tags:

- Объект: behaviour, animal ID (+ new / clear), tracking, link previous,
  interpolation, smart copy.
- Быстрые действия: auto/predict behaviour, audit, skeleton pose, delete
  skeleton, vector.
- Отображение: blur mode, clear blur regions.
- Действия: snapshot, versions, validation, apply to all.
- Проверка: submit for review, approve, reject.
- Теги: the existing `#tagChipsBar` at the bottom.

No invented commands. In particular, do **not** add `Сброс` or a second
`Заморозить` to the inspector; freeze stays in the toolbar.

## D8. Tags at the bottom

Tags are image-level, not box-level. They live in the inspector **below** the
action sections, as the last section. `#tagChipsBar`, `#tagChipsList`,
`#tagChipsBulk` and `openTagCreate` keep their ids and behaviour.

## D9. Density

macOS defaults:

- base text **13px**, minimum **10px**;
- controls **28×28**;
- text fields **32px** high;
- toolbar **52px**;
- sidebar **272px** (update 2026-11-26; the phase-1 brief said 248), rail **52px**,
  inspector **300px** (min 240, max 380).

Do not use 44×44 as the desktop control size; that is the general hit-region
rule for touch/vision. Keep 28px hit targets and at least 24px pointer spacing.

## D10. Save indicator is frozen

Keep the existing `.save-wrap` + `#saveIndicator` + `#saveIndicatorText`
structure, the 16px dot at the top-right of the save button, the `clean` /
`dirty` / `saved` classes and `pulseSaveIndicator()`.

Do not replace it with text above the button; that was an earlier template idea
and the owner rejected it.

## D11. Trash is frozen

`#trashToggleBtn`, `.c-trash-target`, `#i-trash-lid`, the lid rotation, the
trash view crossfade, drag-to-trash, toast/undo and the keyboard path are not
rewritten. Only the button's location changes:

- expanded: Projects header, as today;
- rail: a visible rail item.

The same node is moved; it is never duplicated.

## D12. Focus mode

`html[data-focus-mode="1"]` hides both sidebar and rail and the inspector; the
toolbar remains. The existing `js/theme.js` implementation stays the owner of
the state. The shell closes any open rail panel when focus mode turns on.

## D13. Inspector size

Default 300px. Resizable 240–380px with a visible 1px divider and a keyboard
path. Below 1100px the inspector becomes an overlay panel instead of a column.

HIG gives no pixel value for an inspector; 300 is a design choice, not a quote.

## D14. No fake macOS window chrome

Do not draw traffic lights or a fake title bar. HIG Windows says avoid custom
window UI and do not replicate system appearance. In the browser the app is a
web surface; in a native pywebview shell the real frame stays.

## D15. No bottom status bar

There is no bottom bar. Save status stays in the existing save dot. Marked
progress (`167 / 501`) lives in the Images section header and in the Images rail
panel.

## D16. Motion

Follow the Apple criteria, not a pile of effects:

- feedback is brief and purposeful;
- no motion on frequent UI (hover, rows, boxes, tags);
- no looping decorative animation;
- no blur in/out, no z-depth, no bounce on state changes;
- springs only where a gesture carries momentum (existing drag);
- reduced motion is a complete alternative, not a broken half-state;
- reduced transparency makes chrome solid.

The switch loses its overshoot. The trash lid and save pulse are exceptions:
they already exist and are frozen.

## D17. Surfaces

Solid shell: toolbar, sidebar, rail, inspector, panels and sheets. No Liquid
Glass in the content layer; glass is not used on the attribute bar or inspector.
The existing trash/save visuals are not re-skinned.

## D18. Rail is a composition, not an Apple component

Apple HIG does not define a "rail". This design composes three documented
patterns: a compact sidebar when space is limited, toolbar items, and
non-modal popovers. The home panel and section panels must therefore behave
like popovers: one at a time, arrow to the trigger, Escape, return focus.

## D19. Tour targets never overflow; tour expands from rail

The onboarding tour (`TOUR_STEPS` in `js/main.js`) has nine steps and targets:

- `#projectsSectionTitle`, `#uploadSection`, `#sectionTitle` (sidebar sections);
- `[data-action="autolabel"]` (`#autolabelBtn`) and
  `[data-action="saveAnnotations"]` (centre toolbar);
- `#canvasHost`;
- `#inspector`, or `#inspectorToggleBtn` when the pane is closed
  (`_tourInspectorTarget`);
- `#exportBtn` and the sidebar command palette button
  (`[data-action="openCommandPalette"]`).

Therefore:

- **No tour target may overflow.** `autolabel` and `saveAnnotations` are not
  `button.optional`; `#exportBtn` and the palette button must never move into
  `More`. The overflow manager may move `SAM`, `freeze`, `hard` and the
  explicitly listed data/integration commands only.
- `#skeletonModeBtn` **must never move into `More`** either, but not because of
  the tour (W11.1 dropped it from `TOUR_STEPS`): it is a permanent centre item
  (`data-toolbar="permanent"`).
- If the shell is in rail mode when the tour starts, expand the sidebar first.
  The tour's first three steps target the Projects, Upload and Images sections,
  which are hidden inside the rail panel.
- The expansion is a shell concern: a document-capture listener on `#tourBtn`
  expands and closes the rail panel before the existing tour handler runs. Do
  not rewrite the tour steps or the tour renderer.

This decision overrides the earlier breakpoint wording that moved `autolabel`
and `skeleton` to More.

## D20. Legacy selector aliases and global deselect

`js/main.js` still queries legacy selectors outside the new shell:

- `10631–10645`: the global pointerdown deselect ignores `.toolbar`,
  `.attr-bar`, `.tag-chips-bar`;
- `10935`, `10945–10946`: the canvas guard ignores `.toolbar`, `.attr-bar`;
- `3035`, `3450`, `10479`: the list scroller resolves `.sidebar-body`;
- `4836–4849`: `_installAttrBar` inserts the validate button into
  `.attr-actions`.

Therefore the new shell must keep these classes as **mandatory aliases** on the
same elements:

| Legacy selector | New element |
|---|---|
| `.toolbar` | `header.c-toolbar` |
| `.attr-bar` | `#attrBar` inside the inspector |
| `.tag-chips-bar` | `#tagChipsBar` inside the inspector |
| `.sidebar` | `aside.c-sidebar` |
| `.sidebar-body` | the scrolling/floating sections container |
| `.attr-actions` | the action-button container inside `#attrBar` |

Additionally, add `#inspector` (or `.c-inspector`) to the global deselect
ignore list when the inspector is introduced. Otherwise clicking the inspector
header, a section title or the resize divider clears the box selection before
the control receives the event.

These are compatibility constraints, not permission to rename ids or rewrite
handlers. The `#inspector` change is a one-selector edit on an existing line;
`main.js` must not grow.

---

## Deferred

| Item | Decision |
|---|---|
| Drag image onto a project while in rail mode | Not supported in v1. Drag-to-project requires the expanded sidebar. Revisit after the shell ships. |
| Two rail panels open at once | Not allowed. One at a time, per HIG Popovers. |
| Resizable sidebar | Not in v1. |
| Touching the trash visual language | Not in v1. Frozen. |
| Rewriting DESIGN.md / motion-spec.md | Separate documentation pass after the shell ships. |

---

## Addenda

Add new dated sections here if a decision changes.

### 2026-11-25 — initial record

All D1–D18 recorded from the owner's answers and the design review.

### 2026-11-25 — tour and selector compatibility

D19 and D20 added after the pre-implementation review of `js/main.js`. The
overflow plan and the compatibility constraints are now part of the contract.

### 2026-11-26 — Phase 7 reconciliation (owner decisions)

1. **Save pulse is 400ms.** `style.css` ships `indicatorSaved` at 400ms; this
   pack and `docs/design/motion-spec.md` said 420ms. The owner decided to bring
   the **documents to the code**: `verification.md §5` and both motion specs now
   say 400ms. The frozen `.save-indicator` stylesheet was not edited. 400ms is
   the contract until a separate, owner-approved change updates the visual.
2. **D13 boundary confirmed: strict `< 1100px`.** Exactly 1100px keeps the
   expanded sidebar and the 260px inspector column. `implementation-plan §8` and
   the old `shell-spec §10` said “≤1100”; they are corrected, and
   `tests/test_shell_contract.py` locks the strict query.
3. **F-01 stays deferred.** `#toolbarTitle` remains the static product title,
   not the project name + count. B9 (truncation, no subtitle) is met; wiring a
   project title is product behaviour, not Phase 7 cleanup.
4. **Legacy aliases stay.** `.toolbar`, `.attr-bar`, `.tag-chips-bar`,
   `.sidebar`, `.sidebar-body` and `.attr-actions` still have live
   runtime/CSS/test consumers (`js/main.js`, frozen `drag-trash.js`), so they are
   not removed.
5. **Remaining P2 items are classified, not silently fixed.** The Phase 7 debt
   register records each one as ACCEPTED/DEFERRED with its reason; the only code
   cleanup authorised is the removal of dead animation hooks.
6. **Rail background click keeps the panel.** The rail is the popover host; a
   pointerdown on its empty area (`workspace-shell.js:387`) keeps the open panel
   and the trigger context, while a click outside the rail closes it. Recorded as
   ACCEPTED, not FIXED.

### 2026-11-26 — P4-P1-02 acceptance and the canvas auto-fit follow-up

1. **P4-P1-02 / P7-02 accepted for V16.0.0.** The 640px stage stays 1:1; the
   682px card (640 + 2×20px padding + 2×1px border) is wider than the content
   column below ~1258px, so `#canvasHost` keeps its horizontal inner scroll
   (158px at 1100, 18px at 1280). This matches ADR-0019's single inner-scroller
   model; page scroll stays 0 and every command stays reachable. The owner
   accepted this for the release (2026-11-26).
2. **Follow-up task recorded:** auto-fit the canvas below the threshold so the
   whole 640 stage is visible without horizontal scrolling. The implementation
   brief lives in
   [`backlog/2026-11-26-canvas-autofit.md`](backlog/2026-11-26-canvas-autofit.md).
   It is **not** part of V16.0.0 and **not Phase 8**; it starts only after a
   separate owner approval and must keep the 640 storage space and export
   metadata unchanged.
3. **P7-01 is a test-geometry defect, not a drag defect.** On touch the row
   actions are always visible (`@media (hover: none)`); the e2e start point
   (120px, clamped to half a 197px row) landed on `.img-action.img-rename`,
   which drag-trash rightly ignores. The fix is confined to
   `tests/e2e/drag-trash.mjs` (start on the row thumbnail); `drag-trash.js` and
   the product are not changed.

### 2026-11-26 — P2 register reconciled with the code (after the Phase 7 audit)

The Phase 7 audit (`0c79139`) found that five register rows did not match the
tree. The statuses were corrected; the code was fixed only where the fix is
local and does not change a product decision:

1. **F-02 is DEFERRED (cosmetic), not FIXED.** The base `.status-bar` rule is
   still `top: 86px`; `top: 0` exists only in the `≤720px` query. The host has
   height 0 and `#status` is absolute, so there is no layout impact. `DESIGN.md`
   now matches the code.
2. **Phase 2 P2-01…P2-05 are FIXED (re-verified).** The active tint is mirrored
   at the group specificity, the runtime menu inset became
   `--menu-x/--menu-y`, the mojibake is gone and guarded by a test, and the
   state round-trip keeps its static guards.
3. **The 860px centre offset is ACCEPTED as a tolerance**, not "not
   reproduced": RU −11.1px, EN 0; no overlap, all commands visible.
4. **The inspector open/close is the same accepted structural-grid exception as
   the pane toggle** (p95 26.3/35.2 at a 17.8ms floor); `verification.md` now
   records both exceptions instead of claiming 16.7–16.8 for the inspector.
5. **Local code fixes shipped with this reconciliation:** the tour no longer
   throws after `resize` when it has ended; `closeModal` falls back to
   `#mainContent` when the captured trigger is hidden; `applyI18nToDOM` writes
   `<html lang>` on boot; the resizer keeps its 9px hit area inside the clipped
   pane and guards `setPointerCapture`; a `<1100px` first-frame CSS fallback
   paints the forced rail before the shell module boots.
6. **No golden contract, frozen module, command or layout decision changed.**
   `js/main.js` did not grow (the tour guard replaced a line).
