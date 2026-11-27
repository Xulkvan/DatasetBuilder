# Agent brief — execute the Apple Pro shell plan

You are implementing a documented shell redesign. This is not a greenfield
design task and not an invitation to reinterpret the product.

**Read in this order before touching code:**

1. `README.md`
2. `decisions.md`
3. `hig-basis.md`
4. `inventory.md` + `action-manifest.json`
5. `shell-spec.md`
6. `motion-spec.md`
7. `implementation-plan.md`
8. `verification.md`

The ADR is `../../adr/0021-apple-pro-shell.md`.

---

## 1. Non-negotiables

1. **No command is lost or duplicated.** The manifest is the baseline.
2. **Do not edit the frozen files:**
   - `js/features/view-transition.js`
   - `js/features/drag-trash.js`
   - `js/features/drag-geometry.js`
   - `js/features/w2a/save-indicator.js`
   - `js/features/w2a/attr-bar.js`
   - `js/features/w2a/sidebar-rows.js`
   - `js/features/w2a/list-keyboard.js`
   - `js/features/w2b/trash-view.js`
3. **Do not change the trash logic or animations.** Move the existing
   `#trashToggleBtn`; never recreate it. The Images panel must be visible before
   the existing view-transition runs, via a document-capture pre-hook.
4. **Do not replace the save indicator.** Keep `#saveIndicator`,
   `#saveIndicatorText`, `.save-wrap`, `clean/dirty/saved`, the 400ms pulse.
5. **Do not add commands.** `More` is an overflow container. No `Сброс`, no
   second `Заморозить`, no new AI button.
6. **Do not rewrite the annotation/export contract.** 640×640 letterbox,
   normalised coordinates, `scale/pad_x/pad_y`.
7. **`js/main.js` must not grow.** New behaviour lives in `js/features/*`; wire
   it with imports only.
8. **No new debt:** no `!important`, raw hex, inline `style="…"`, emoji,
   `window.*`, `transition: all`, or runtime CDN.
9. **Offline-first:** no Google Fonts, no external images, no CDN.
10. **RU and EN both work.** New labels go to `i18n.js` in both locales.
11. **Tour targets never overflow.** `autolabel`, `saveAnnotations` and
    `skeletonModeBtn` are permanent center items. When the tour starts from rail,
    expand the sidebar first; do not edit `TOUR_STEPS`.
12. **Keep the legacy aliases and the deselect guard.** `.toolbar`,
    `.attr-bar`, `.tag-chips-bar`, `.sidebar`, `.sidebar-body` and
    `.attr-actions` must exist on the new nodes. Add `#inspector` to the global
    deselect ignore list when the inspector lands.

---

## 2. Required behaviour

### Toolbar

- 52px, one row, three zones.
- Leading: sidebar toggle + project title.
- Center: autolabel, save (with the existing dot), skeleton, SAM, freeze, hard.
- Trailing: inspector, export, primary «Полная разметка», More.
- Icons 28×28, no borders; hover/selected = tint; press = tint, no scale.
- Overflow moves the same nodes into More; never clones; never wraps.
- Only `SAM`, `freeze` and `hard` may overflow. `autolabel`, save and skeleton
  stay visible because the onboarding tour targets them.

### Sidebar / rail

- Expanded: 272px (update 2026-11-26), current brand and sections, one row of
  three upload tiles.
- Rail: 52px; home, projects, upload, images, trash. The toolbar toggle is the
  only expand control.
- Home panel = the live `.brand`; section panels = the live `.sidebar-body`
  showing one section. One panel at a time.
- Starting the onboarding tour from rail expands the sidebar and closes the
  panel before the tour handler runs.
- Panel: fixed next to the rail, 288px, arrow, Escape/outside click, focus
  return.
- `.c-sidebar` must not have `backdrop-filter`/`filter`/`transform`/`contain`
  in rail mode, or the fixed panel is clipped.

### Inspector

- Trailing 300px, resizable 240–380, overlay below 1100px (strict).
- Contains every attr control and tags at the bottom.
- Solid surface; no glass.
- Empty state when no box is selected.

### Motion

- Use `motion-spec.md` exactly.
- Panes 180ms; panels/menus 120ms fade; switch 180ms no bounce.
- No motion on rows, boxes, tags, hover.
- Reduced motion: no travel, opacity only, no pulse, no bounce, no blur.
- Reduced transparency: solid shell.

---

## 3. Phase gates

Execute `implementation-plan.md` phase by phase.

- Do not start phase N+1 until phase N's exit criteria are green.
- After each phase, update the evidence and run the relevant checks.
- If a phase's exit criteria fail, stop and report; do not “fix forward” into
  the next phase.

---

## 4. Stop conditions

Stop and ask (or write an addendum in `decisions.md`) if:

- a task requires editing a frozen file;
- a command would be removed, renamed or duplicated;
- the trash drag or crossfade cannot be preserved;
- the save indicator would need a new structure;
- `#attrBar`/`#tagChipsBar` would need a copy;
- `main.js` would need new logic;
- a golden contract would change;
- the rail panel is clipped by an ancestor and the fix requires a new portal
  layer;
- HIG and the owner decision conflict (the owner decision wins for this scope,
  but record it).

Do not silently improvise.

---

## 5. Verification discipline

Before claiming a phase is done:

- run `pytest -q tests/test_shell_contract.py`;
- run the phase-specific browser checks from `verification.md`;
- inspect console and network;
- check light/dark and reduced motion;
- report the actual command output, not a summary of intent.

Never claim “done”, “fixed” or “passing” without the output in the same report.

---

## 6. Reporting format

For each phase, report:

1. **Files changed/added.**
2. **What changed** (short, factual).
3. **What was deliberately not touched** (frozen files).
4. **Commands run + results** (paste the key lines).
5. **Browser checks** (widths, themes, console, network).
6. **Known gaps / deferred items.**
7. **Next phase readiness** (yes/no + why).

Keep the report factual. Do not praise the design or the implementation.
