# Phase 5 — motion and accessibility (2026-11-26)

- **Phase 5 commit:** `feat(shell): align motion and accessibility` (the commit
  that contains this README). Parent: `6c1e844` (`Audit phase 4`).
- **Branch:** `V16-Beta`.
- **Prerequisite check:** the Phase 4 audit has **0 open P0/P1**
  (`evidence/2026-11-25-phase4/README.md`). Its ten limitations are recorded,
  none P0/P1, so Phase 5 was allowed to start.
- **Scope:** `style.css`, `css/components.css`, `css/shell.css`, `index.html`,
  `i18n.js`, `js/main.js` (two values changed, no growth), `js/canvas.js`,
  `tests/test_shell_contract.py`, this README.
- **Frozen files untouched:** `view-transition.js`, `drag-trash.js`,
  `drag-geometry.js`, `w2a/save-indicator.js`, `w2a/attr-bar.js`,
  `w2a/sidebar-rows.js`, `w2a/list-keyboard.js`, `w2b/trash-view.js`
  (`test_frozen_modules_are_unchanged` green). The save `saved` pulse and the
  trash lid/crossfade keep their reduced states; only the CSS that surrounds
  them changed.

---

## 1. Environment

| Item | Value |
|---|---|
| OS | Windows 11 |
| Python | `C:\Program Files\Python313\python.exe` (3.13) |
| App instance (matrix) | `http://127.0.0.1:8015`, `DATA_ROOT=%TEMP%\pdb-phase5`, `DEBUG=0`, shared MySQL from `.env` (read-only) |
| App instance (perf) | `http://127.0.0.1:8010`, isolated `DATA_ROOT=%TEMP%\pdb-baseline`, `DB_ENGINE=sqlite`, 501 active rows (Phase 0 instance) |
| Browser automation | `playwright` MCP (headless Chromium, fresh page) |
| Browser profiling | Chrome + remote debugging on `127.0.0.1:9222`, anti-throttling flags from the Phase 0 method |
| Locale/theme | switched through the app controls (`#langSegment`, `#themeSegment`), never by editing the DOM |

PNGs are **untracked on purpose** (not staged). Names below are stable for
re-capture.

---

## 2. What changed

### 2.1. `style.css`

- Deleted the global `*, *::before, *::after { animation-duration: 0.001ms
  !important; … }` override and replaced it with a **per-component** block at
  the end of the file (after every rule it overrides).
- Legacy menus (`.sort-menu`, `.bulk-bar`, `.color-picker-menu`,
  `.class-search-menu`, `.custom-select-menu`, `.model-actions-menu`, export /
  bulk / file menus use `.sort-menu`) now enter with a **2px fade at 120ms**;
  `menuMaterialize` no longer scales.
- Removed data motion: `rowEnter/rowLeave/rowHighlight/rowUpdated/rowUnflagged/
  batchFlash`, `boxEnter/boxSettle`, `drawDot`, `debugBoxIn`, `samPreviewIn`,
  `alIn`, `smoothFadeIn`, `shimmer`, `skeletonPulse`, `skeletonPop`,
  `indicatorPulse`.
- Rows, boxes, thumbnails, tag chips and skeleton dots are now static; the dirty
  save dot is a colour, not a loop. `indicatorSaved` (frozen) is untouched.
- Press is a tint: `.btn-primary:active` lost `scale(0.98)` and its transform
  transition.
- `--ease-spring` is no longer used by progress; the only consumer in the
  codebase is the frozen trash lid.
- Added `@media (prefers-reduced-motion: reduce)` rules for modals/alerts
  (opacity only), legacy menus (opacity only), status/tooltip, drop overlay,
  tour overlay/tooltip, active-learning banner, legacy `.switch`, the password
  blur reveal, section/storage chevrons, and the view transition (instant).
  The rail panel fade is capped at 80ms in reduced mode.
- Added `@media (prefers-reduced-transparency: reduce)` for status, menus,
  modal/sheet chrome and the scrim (solid `--surface-1`, no
  `backdrop-filter`; the scrim keeps `--modal-backdrop`). The tooltip keeps its
  inverted dark/light background and only loses the blur, so its text stays
  legible.
- Added `@media (prefers-contrast: more)` token overrides:
  light `--separator .28`, `--separator-strong .42`; dark `.32` / `.48`.
  Aliases resolve through `var()`, so `--hairline` follows.

### 2.2. `css/components.css`

- `.c-switch__thumb`: `--ease-spring` → `--ease-emphasized`; no overshoot,
  stretch or bounce. Track tint stays 120ms.
- `.c-button--primary:active`: `scale(0.98)` → `filter: brightness(0.96)`.
- Reduced motion: switch instant, segmented thumb instant, modal/sheet fade with
  no scale/slide, popover/toast fade with no travel, toast exit opacity only,
  drag ghost/lid rules unchanged.
- Reduced transparency: `.c-popover`, `.c-sheet`, `.c-modal`, `.c-toast`,
  `.c-drag-ghost` solid `--surface-1`; modal/sheet backdrops keep their tint and
  lose the blur.

### 2.3. `css/shell.css`

- Selected sidebar/inspector toggles get the §3.1 "selected = tint + accent
  icon" state plus a hover tint (Phase 4 limitation 10).
- Added `prefers-reduced-transparency` for `.c-toolbar`, `.c-sidebar`, `.c-rail`,
  `.c-inspector`, `.c-toolbar__more-menu`, `.c-inspector__scrim` (solid, no
  blur; the scrim keeps `--modal-backdrop`).
- Existing pane transition (180ms `--ease-emphasized`), More menu (120ms
  opacity + 2px), rail panel (120ms opacity + 2px), `data-instant="1"` and the
  reduced pane/panel rules are unchanged and verified.

### 2.4. `index.html` + `i18n.js`

- `.c-toolbar__leading`, `.c-toolbar__center`, `.c-toolbar__trailing` are now
  `role="group"` with `aria-label` and `data-i18n-aria-label`
  (`toolbar.leading.aria`, `toolbar.center.aria`, `toolbar.trailing.aria` in
  RU and EN). Nothing moved.

### 2.5. `js/main.js` + `js/canvas.js`

- Removed the row FLIP path: `renderImageList` no longer imports `flipRows`,
  captures rects, adds `row-leaving`/`row-entering`/`just-highlighted`, or
  waits 200ms before removing a row. The filter/sort call sites now pass
  `{ force: true }`, a rename of the old full-rebuild flag, so the virtual-list
  early-return optimisation is not accidentally re-enabled for a changed list.
  Rows are removed immediately and never slide, stagger or highlight.
  `js/main.js` shrank from 12 383 to 12 345 lines.
- Removed `flashDrawDot`, its timer/element state and its call from
  `installCanvasListeners`; the drawing preview box and the coordinate maths are
  untouched.

---

## 3. Motion matrix

| Surface | Normal | Reduced | Allowed exception |
|---|---|---|---|
| Sidebar ↔ rail | grid columns 248↔52, 180ms `--ease-emphasized` | instant | — |
| Inspector open/close | grid column 300↔0, 180ms emphasized | instant | — |
| Rail panel open | opacity + 2px, 120ms ease-out | opacity only, 80ms (`rail-panel-in-fade`) | — |
| Rail panel close | immediate (attribute removal; no JS close delay) | immediate | documented limitation |
| Toolbar More | opacity + 2px, 120ms | opacity only, 120ms linear | — |
| Legacy menus | 2px fade, 120ms | fade, 80ms | — |
| Popover | existing enter, 180ms | fade only | — |
| Modal / alert | existing fade + scale .98 | fade only, 80ms | — |
| Sheet | existing fade + 16px slide | fade only | — |
| Toast | existing 6px rise | fade only; exit opacity only | — |
| Switch | thumb 180ms emphasized, track 120ms | instant | — |
| Toolbar/rail/inspector press | tint only | tint only | — |
| Rows / boxes / tags / thumbnails / skeleton dots | none | none | — |
| Dirty save dot | colour only | colour only | — |
| Saved pulse | 400ms one-shot (frozen) | none | frozen save indicator |
| Trash lid | −45° (frozen) | 2px step | frozen trash |
| Trash view change | crossfade (frozen) | instant | frozen view transition |
| Progress/spinner | determinate/spinner | spinner allowed | real ongoing operation |
| Training pulse | 1.6s loop on the training settings button | static | genuine ongoing training |
| Drag ghost | 1:1, no easing | no tilt/scale | frozen drag |

---

## 4. Data motion removed, and how it was checked

- Static contract tests assert no `animation` on `.box.settling`,
  `.box.box-enter`, `.draw-dot`, `.img-row.row-entering/.row-leaving/
  .just-highlighted/.just-updated/.just-unflagged/.batch-processed`, `.skeleton`,
  `.skeleton-point.next`, `.skeleton-point.skeleton-pop`, `.img-fade-in`,
  `.save-indicator.dirty`, and that the corresponding `@keyframes` are gone.
- Browser probe on a selected image with 2 boxes and a tag:
  `rowAnimation none`, `boxAnimation none`, `tagAnimation none`,
  `dirtyAnimation none`, `#pipelineBtn transform none`.
- Rows now render through the non-FLIP path; a removed row is removed on the
  next frame (no 200ms ghost). Sort/filter still forces a full rebuild.
- `flashDrawDot` is absent from `canvas.js` and `.draw-dot` is absent from
  `style.css`; the `.box.preview` element still shows the in-progress rectangle.

Deliberately kept (documented exceptions):
`indicatorSaved` 400ms one-shot, trash lid rotation + reduced 2px step, trash
view crossfade, drag ghost 1:1, real progress spinners, `trainingPulse`.

---

## 5. Accessibility pass

- Toolbar zones are labelled groups in RU and EN; the toolbar itself keeps
  `role="toolbar"` and its label.
- `aria-expanded`/`aria-controls` verified on the sidebar toggle, inspector
  toggle, More and all four rail panel buttons.
- Rail panel: `role="dialog"`, `aria-modal="false"`,
  `aria-labelledby`, focus enters the first visible control, Escape closes,
  focus returns to the rail button; **no trap**.
- Inspector overlay at 1024: `role="dialog"`, `aria-modal="true"`, focus on the
  close button, 36/36 Tab presses stayed inside, Escape closed it and returned
  focus to `#inspectorToggleBtn`.
- More menu: Escape closed it and focus returned to `#toolbarMoreBtn`.
- Focus ring remains the shared 2px accent ring with 2px offset; verified
  `:focus-visible` on a rail button.
- Targets: toolbar and rail controls stay 28×28, More rows 28px, inspector
  action buttons ≥28px. Nothing was reduced.
- `#sidebarToggleBtn` and `#inspectorToggleBtn` now show their selected state
  with a tint and accent icon.

---

## 6. Commands and actual output

```text
$PY -m pytest -q -m "not slow and not ml"        571 passed, 3 skipped in 79.04s
$PY -m pytest -q tests/test_shell_contract.py     85 passed in 2.30s
$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                                  18 passed in 8.79s
$PY -m ruff check .                               All checks passed!
$PY scripts/check_ui_rules.py                     emoji 0/0 | inline 300/300 | !important 64/78
                                                  patch 267/267 | raw hex 79/79 | cyrillic 0/0
                                                  window 516/517 | main.js 12345/12421
                                                  OK: no UI debt regression.
$PY scripts/check_i18n.py                         OK: no new untranslated strings (baseline: 0)
npm run typecheck:features                        tsc --noEmit, exit 0 (no output)
```

`js/main.js`: 12 345 lines after the FLIP removal (12 383 before; baseline
12 421). Only list rendering and the two call-site flags changed.

---

## 7. Browser matrix

### 7.1. Normal motion

| Check | Measured |
|---|---|
| `.c-workspace` transition | `grid-template-columns`, `0.18s` |
| More menu | `opacity, transform`, `0.12s`, `cubic-bezier(0,0,.2,1)`, `backdrop-filter none` |
| More open/close | `aria-expanded true → false`; focus returned to `#toolbarMoreBtn` |
| Rail panel | `rail-panel-in`, `0.12s`; `role=dialog`, `aria-modal=false`, focus inside; Escape returned focus |
| Switch thumb | `cubic-bezier(0.2, 0, 0, 1)` (emphasized), no spring |
| Primary press | no `transform`; tint only |
| Rows / boxes / tags | `animation-name none` |
| Console / network | 0 errors, 0 warnings, 0 failed requests (314 requests checked) |

Widths 1280/1440/1920 were captured in light and dark; the 1280 layout was
checked with the inspector open, the rail open, a rail panel, More, and an
inspector overlay at 1024. RU and EN both render; the only "clipped" matches in
the toolbar were the `sr-only` save-indicator strings, which are visually
hidden by design.

### 7.2. Reduced motion

`prefers-reduced-motion: reduce` emulated:

- `.c-workspace` `transition-duration 0s`, `transition-property none`;
- More `opacity` only, `0.12s`, `linear`, `transform none`;
- rail panel `rail-panel-in-fade`, `0.08s`, `transform none`;
- switch track/thumb `0s`; saved dot `animation none`;
- legacy `.sort-menu` `c-fade-in`, `0.08s`;
- popover `animation none`; modal transform `none`, transform transition `0s`;
- tooltip `opacity` only, `transform none`;
- rows/boxes `animation none`; password blur and chevrons snap.

### 7.3. Reduced transparency

CDP `Emulation.setEmulatedMedia` with
`prefers-reduced-transparency: reduce` (Playwright's `emulateMedia` does not
expose this feature):

- `matchMedia(...).matches === true`;
- toolbar / rail / inspector / More `backdrop-filter: none`;
- sidebar in rail mode is transparent by design (0 width); in expanded mode it
  is `--surface-2`;
- `.modal`, `.modal-backdrop`, `.c-popover`, `.c-sheet` all report
  `backdrop-filter none`; the scrim keeps `--modal-backdrop`.

### 7.4. Increased contrast

`prefers-contrast: more` emulated:

| Theme | `--separator` | `--separator-strong` | Toolbar border |
|---|---|---|---|
| light | `rgba(0,0,0,0.28)` | `rgba(0,0,0,0.42)` | `rgba(0,0,0,0.28)` |
| dark | `rgba(255,255,255,0.32)` | `rgba(255,255,255,0.48)` | `rgba(255,255,255,0.32)` |

`--hairline` resolves to the stronger `--separator`.

### 7.5. Performance (isolated 501-row instance, Phase 0 method)

```text
idle     p50 16.7  p95 16.8  max 17.0  n=119
scroll #1 p50 16.7  p95 16.8  max 17.3  >33.4 0  n=240
scroll #2 p50 16.7  p95 16.8  max 33.2  >33.4 0  n=240
scroll #3 p50 16.7  p95 16.8  max 17.3  >33.4 0  n=240
idle 4x  p50 16.7  p95 16.9  max 31.9
drag 4x  p50 16.7  p95 16.9  max 17.1  >33.4 0  n=99
```

Reading: the measured p95 is the idle rAF floor of this display (16.8–16.9ms),
0.1ms above the numeric 16.7 gate; the max 33.2ms is a scheduler stall also
present in the idle/4× idle lines, and **no frame exceeded 33.4ms**. The 500-row
scroll and the 4× drag sit at the environment floor, matching the Phase 0
baseline (17.8ms on that display).

---

## 8. Screenshots

`docs/design/apple-pro-shell/evidence/2026-11-26-phase5/` (untracked, not
staged)

| File | What it proves |
|---|---|
| `1280-light-selected.png`, `1280-dark-selected.png` | inspector open, selected image + 2 boxes, solid chrome |
| `1440-light-selected.png`, `1440-dark-selected.png` | wider pane, one-row toolbar |
| `1920-light-selected.png`, `1920-dark-selected.png` | widest layout |
| `1280-light-more-menu.png` | More menu, 8 command rows + inspector chrome row |
| `1280-light-rail.png` | 52px rail with trash target |
| `1280-light-rail-projects.png` | live Projects panel, `role=dialog`, focus inside |
| `1280-light-reduced-motion.png` | reduced state after the instant panel/120ms fade |
| `1280-light-reduced-transparency.png` | solid More menu, no blur |
| `1280-light-contrast-more.png`, `1280-dark-contrast-more.png` | stronger separators in both themes |
| `1280-light-focus.png` | visible focus ring on a rail control |
| `1024-light-inspector-overlay.png` | forced rail + inspector overlay |
| `1280-en-selected.png` | EN labels and toolbar zone names |

---

## 9. Known limitations

1. **No close animation for the rail panel or the More menu.** Both are removed
   from layout by their owner the moment the state attribute/class changes;
   adding a 80–120ms exit needs a delayed `hidden` in
   `workspace-shell.js` / `toolbar-overflow.js`, which Phase 5's file set does
   not include. Open animation and reduced open behaviour are complete.
2. **`prefers-reduced-transparency` has no Playwright `emulateMedia` option.**
   It was verified through CDP directly; the call is recorded in §7.3.
3. **Perf p95 is the display floor (16.8–16.9ms).** The numeric 16.7ms gate is
   below this environment's idle cadence; the comparison that matters is to the
   16.8ms idle line and to the Phase 0 17.8ms instance, and no frame exceeded
   33.4ms.
4. **Legacy `.btn-primary` and `.c-button--primary` now press with a tint.**
   The `.zoom-controls button:active` 0.9 scale is canvas chrome, outside the
   shell surface list, and was left unchanged.
5. **Legacy class toggles for removed motion are inert, not deleted.**
   `main.js` still adds `just-updated`/`just-unflagged`, checks `row-leaving`,
   toggles `img-fade-in`, `skeleton-pop`, `box-enter`/`settling`, and
   `canvas.js` still names the old draw-dot path in comments; none has a CSS
   animation or transition any more, so there is no visual effect. Deleting
   them is a separate `main.js` cleanup (it only shrinks), kept out of this
   commit to avoid touching more frozen-adjacent list code.
6. **`js/changelog.js` entry deferred.** AGENTS §8 asks for a RU/EN changelog
   line for user-visible behaviour, but the Phase 5 file set explicitly excludes
   `js/changelog.js`. The shell now `current` entry should be updated in the
   documentation pass, together with DESIGN/motion-spec reconciliation.
7. **Separator contrast under `prefers-contrast: more`.** `--separator` is a
   decorative hairline (≈2.0:1 light / ≈2.9:1 dark on `--surface-1`);
   `--separator-strong` clears 3:1 in light and ≈4.9:1 in dark. The comment in
   `style.css` was narrowed accordingly; raising the decorative hairline to 3:1
   would turn every divider into a heavy rule and is an owner design call.

---

### 9.1. Post-review fixes (2026-11-26)

A fresh-context review of the phase diff reported **0 Critical, 0 Important,
10 Minor**. The reduced-mode/test items were fixed in the same commit:

- password blur reveal (`.temp-pw`) and section/storage chevrons now snap under
  reduced motion;
- rail-panel reduced fade capped at `--dur-instant` (80ms);
- the tour overlay fades instead of popping under reduced motion;
- selected sidebar/inspector toggles keep a hover tint;
- the reduced-motion test now slices from the **last** media query and asserts
  the Phase-5 block, and the data-motion test rejects `transition` as well as
  `animation`;
- the contrast comment was narrowed to decorative dividers vs
  `--separator-strong`.

Deferred: `::view-transition-group(root)` safety net (unreachable while
`view-transition.js` returns early under reduce), inert legacy class toggles
(item 5), and the changelog entry (item 6).

---

## 10. Phase 6 readiness

Yes. Phase 5's exit criteria are green: reduced motion is per-component and
complete, reduced transparency is solid, contrast tokens are stronger in both
themes, data motion is gone, the switch no longer springs, shell controls press
with a tint, toolbar zones are labelled, the rail panel is a non-modal dialog
with Escape/focus return, and sheets/overlay keep their traps. Responsive work
(Phase 6) is untouched.
