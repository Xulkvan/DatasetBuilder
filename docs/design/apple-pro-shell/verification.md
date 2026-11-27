# Verification and Definition of Done

Every phase ends with the narrowest checks that prove it. The full set runs
before the shell is considered shipped.

---

## 1. Commands

Run from the repository root on Windows:

```powershell
python run.py                                   # http://127.0.0.1:8000
pytest -q -m "not slow and not ml"              # fast suite
pytest -q tests/test_shell_contract.py          # new DOM contract test
pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
ruff check .
mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
python scripts/check_ui_rules.py                # ratchet: must not regress
python scripts/check_i18n.py                    # must be 0
npm run typecheck:features                      # strict: new modules only
```

If a command is unavailable, say so explicitly; do not silently skip it.

---

## 2. Contract tests

`tests/test_shell_contract.py` must prove:

- every `id` and `data-action` from `action-manifest.json` exists;
- no duplicate `id` in `index.html`;
- `#trashToggleBtn`, `#saveIndicator`, `#saveIndicatorText`, `#attrBar`,
  `#tagChipsBar` appear exactly once;
- the toolbar has the 19 expected commands;
- the primary is `#pipelineBtn` and there is no second `.c-button--primary`
  in the toolbar;
- after phase 4, `#attrBar` and `#tagChipsBar` are inside `#inspector`;
- no new `window.*` assignment in the new modules;
- `js/main.js` line count did not increase.

The manifest is the baseline. If the owner approves a real command change,
update the manifest deliberately in the same change.

---

## 3. Browser matrix

Use `chrome-devtools` for console/network/layout/a11y and `browse` for a real
session where useful.

For each of **1280, 1440, 1920**:

- light theme;
- dark theme;
- console clean;
- no failed requests;
- no horizontal page scroll;
- toolbar is one row;
- primary is the only accent-fill button;
- center group is visually centred;
- rail panel opens/closes; one at a time;
- inspector empty state and selected state;
- tags toggle and bulk text;
- RU and EN; no clipped text at 1280.

At **1024**:

- forced rail;
- inspector overlay;
- centre keeps `autolabel`, save and skeleton (D19); `SAM`/freeze/hard are in More;
- all commands still reachable.

---

## 4. Trash regression (frozen)

Run all of these in **expanded** and **rail**:

1. Drag a single image row to the trash:
   - 6px threshold;
   - ghost follows 1:1;
   - lid opens at the magnetic zone;
   - drop settles into the bin;
   - row disappears; counter pulses once;
   - toast with Undo appears; Undo restores.
2. Drag a multi-selection (checkboxes) to the trash; badge count and toast
   plural are correct.
3. Keyboard `Delete` on a focused row; `Shift+Delete` permanent flow; `Ctrl/Cmd+Z`
   restores the last move.
4. Click the trash in expanded: list ↔ trash crossfade; back returns.
5. Click the trash in rail: Images panel opens instantly, then the existing
   crossfade runs; no panel animation competes with it.
6. Drag while the Images rail panel is open: auto-scroll works; trash target is
   visible; drop/undo work.
7. Drag over an invalid area: ghost returns or fades; no false “drop” promise.
8. Reduced motion: lid steps 2px, ghost does not tilt/park, row disappears
   instantly, counter does not pulse.

Any change to these behaviours is a failure. Do not “fix” the trash module.

---

## 5. Save indicator (frozen)

- The dot is 16px at the top-right of the save button.
- `clean` = green check; `dirty` = warning; `saved` = one **400ms** pulse
  (the CSS value; the earlier 420ms wording was corrected in Phase 7).
- `aria-label` and `#saveIndicatorText` update in RU and EN.
- On locale switch, the accessible text re-renders.
- Saving marks clean; editing marks dirty.
- No text label above the button; no replacement control.

---

## 6. Tags

- Tags are in the inspector, last section.
- `renderTagChips()` still controls visibility.
- Toggle a tag: chip state, count, `aria-pressed`, row meta refresh.
- Bulk selection: “Применить к N” text; applying tags to many images works.
- Add tag: the existing `#newTagNameInline` modal flow works.
- Trash view: tags hidden.
- No tag animation.

---

## 7. Toolbar inventory at each breakpoint

At 1280, 1180, 1100, 1024, 980, 860:

- every command from `action-manifest.json` is reachable exactly once;
- optional items are either in the toolbar or in More, never both;
- `autolabel`, save and skeleton are **never** in More at any tested width;
- More closes on Escape and outside click; focus returns;
- no duplicate ids;
- no second row;
- tour steps 4, 5 and 7 highlight a visible node at 1280 and 1024;
- starting the tour from rail expands the sidebar and makes steps 1–3 visible.

---

## 8. Accessibility

Keyboard-only pass:

- Tab to sidebar toggle, title, toolbar groups, rail, inspector, tags.
- Rail panel: focus enters; Escape closes; focus returns to the rail button.
- Sheet: focus trap; Escape; focus returns.
- Rows: arrow/Home/End; Enter/Space.
- Switch: Space/Enter; `aria-checked`.
- Resize divider: arrows/Home/End.
- No focus loss when a panel closes while a child had focus.
- Clicking a section title, the tags bar or the divider does **not**
  clear the box selection (`#inspector` in the global deselect ignore list).
- Clicking `.toolbar`, `#attrBar` or `#tagChipsBar` does not clear the selection.

Names and contrast:

- Every icon-only control has an accessible name and a tooltip.
- `role="toolbar"` + group labels.
- Text contrast ≥ 4.5:1; boundaries/icons ≥ 3:1; light and dark.
- Focus ring visible: 2px accent, 2px offset.
- Hit targets 28px with ≥24px pointer spacing.
- Reduced motion/transparency/contrast checks per `motion-spec.md` §8.

---

## 9. Performance

Use the existing 500-row instance and 4× CPU throttle.

Scenarios:

- toggle expanded ↔ rail;
- open/close home, projects, images panels;
- open/close inspector;
- open More;
- drag an image to the trash in rail.

Gate (same method as the existing motion work):

- p95 ≤ 16.7ms;
- no frame > 33.4ms;
- report next to the idle rAF cadence; an absolute number below the display
  cadence is not reachable.

Known accepted exception 1 (Phase 5 P2-01, re-measured in Phase 6 and Phase 7):
the expanded ↔ rail toggle animates `grid-template-columns`, so on a 4× CPU
throttle it measures p95 33.3–33.9ms with 1–4 frames over 33.4ms. That is the
documented cost of the structural pane transition; the idle floor is the
display cadence (16.7–17.8ms depending on the session).

Known accepted exception 2 (Phase 7 audit P2-05): the inspector opens and closes
the same grid column, so it carries the same cost. At 4× CPU / 17.8ms floor it
measures p95 26.3ms close and 35.2ms open with 2–8 frames over 33.4ms (Phase 6
audit; the executor table reports 35.4/34.7). Register it with the pane. Every
non-grid shell path (rail panel, More, drag, resize) stays at the session floor.

If the rail panel (`position: fixed` + live section) causes layout thrash,
measure before changing the design; do not “optimise” by cloning the lists.

---

## 10. Visual evidence

Capture and keep:

- 1280 light/dark, image selected, empty state;
- 1440 light/dark;
- 1920 light/dark;
- 1024 rail + inspector overlay;
- home panel, projects panel, images panel;
- More menu;
- inspector with tags;
- reduced-motion panel/sheet states (optional screenshots).

Store under `docs/design/apple-pro-shell/evidence/` with a dated folder. Do not
overwrite the 16.x baseline screenshots.

---

## 11. Definition of Done

A shell change is done only when all apply:

- [ ] All commands from the manifest are present exactly once.
- [ ] Toolbar is one row at 1280; centre is centred; primary trailing; icons
      without borders.
- [ ] Rail has home/projects/upload/images/trash; the toolbar toggle is the only
      expand control; one panel; Escape; focus return.
- [ ] Home panel is the live `.brand` with all header actions.
- [ ] Projects/upload/images panels are the live sections; no clones.
- [ ] Trash works in expanded and rail; logic and animations unchanged.
- [ ] Save indicator unchanged.
- [ ] Inspector contains all attr controls and tags in one scroll, no header,
      no close button, no empty state; resize; overlay below 1100px (strict).
- [ ] Clicking a section title or the divider does not clear the
      selection; `.attr-actions` still hosts the validate button.
- [ ] The tour works at 1280 and 1024; from rail it expands the sidebar.
- [ ] No bottom status bar; progress in Images.
- [ ] No motion on rows/boxes/hover; reduced motion complete; reduced
      transparency solid; contrast checked.
- [ ] Light/dark, 1280/1440/1920, RU/EN, keyboard-only.
- [ ] Contract, i18n, UI-rules, typecheck and perf gates green.
- [ ] No new `!important`, raw hex, inline style, emoji, `window.*`, or
      `main.js` growth.
- [ ] No golden contract touched (640 letterbox, normalised coordinates, export
      metadata).
