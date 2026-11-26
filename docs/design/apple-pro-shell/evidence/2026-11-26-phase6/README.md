# Phase 6 evidence — responsive and overlay — 2026-11-26

- **Branch:** `V16-Beta`.
- **Phase 5 fixes baseline:** `79cad44` — `fix(shell): address phase 5 audit findings`
  (HEAD at phase start: `8029fca` — `Audit phase 5`, an evidence-only commit on
  top of `79cad44`).
- **Phase 6 commit:** `feat(shell): add responsive widths and inspector band`
  (this commit; this evidence folder is added in the same commit).
- **Окружение:** Windows 11, Python 3.13.1 (`C:\Program Files\Python313`),
  Node 24.21, Chrome 158 (headless, CDP on `127.0.0.1:9222`), app instance
  `http://127.0.0.1:8016`, `DATA_ROOT=%TEMP%\pdb-phase6`,
  `DB_ENGINE=sqlite`, `PORT=8016`, `DEBUG=0` — a copy of the 501-row baseline
  (`%TEMP%\pdb-baseline`; 503 rows in `images`, 2 rows deleted on purpose).
  The real `data/dataset.db` and the MySQL instance from `.env` were not opened.
- `git status --short` before the first edit: empty. Untracked `ui-*.html` and
  PNG outside this folder were not touched. The PNGs in this folder are
  intentionally left untracked (no permission to commit images).

## 0. Preconditions — gates before any change

```text
$PY -m pytest -q -m "not slow and not ml"            573 passed, 3 skipped in 77.50s
$PY -m pytest -q tests/test_shell_contract.py         87 passed in 2.20s
$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                                      18 passed in 6.97s
$PY -m ruff check .                                   All checks passed!
$PY scripts/check_ui_rules.py
  emoji 0/0 | inline_css 300/300 | important_css 64/78 | patch_tags 267/267
  raw_hex_css 79/79 | cyrillic_html 0/0 | window_globals 516/517
  main_js_lines 12345/12421
  OK: no UI debt regression.
$PY scripts/check_i18n.py                             OK: no new untranslated strings (baseline: 0)
npm run typecheck:features                            tsc --noEmit, exit 0
```

Phase 5 audit: **P0 = 0**; P1-01 and P1-02 are recorded as FIXED in
`evidence/2026-11-26-phase5-audit/AUDIT.md` §10. Phase 6 therefore started.

## 1. Baseline width matrix — measured before the change

Method: `Emulation.setDeviceMetricsOverride` per width, settle to final
computed values (25 rAF), read `documentElement.scrollWidth`, the three toolbar
zone rects, `getComputedStyle('.c-workspace').gridTemplateColumns`, the
inspector position/width, sidebar/rail widths, and optional-item placement.
Instance: `127.0.0.1:8016`, 501 live rows, light theme, RU, default state
(expanded, inspector open, stored width 300).

| Width | h-scroll | grid columns (sidebar / rail / content / inspector) | mode | inspector | resizer | optional in | zones overlap | 1 row |
|---|---|---|---|---|---|---|---|---|
| 1920 | no | 248 / 0 / 1372 / 300 | expanded | 300 column | shown | center | no | yes |
| 1440 | no | 248 / 0 / 892 / 300 | expanded | 300 column | shown | center | no | yes |
| 1280 | no | 248 / 0 / 732 / 300 | expanded | 300 column | shown | center | no | yes |
| 1279 | no | 248 / 0 / 731 / 300 | expanded | 300 column | shown | center | no | yes |
| 1180 | no | 248 / 0 / 632 / 300 | expanded | 300 column | shown | More | no | yes |
| 1181 (emulated 1182) | no | 248 / 0 / 634 / 300 | expanded | 300 column | shown | center | no | yes |
| 1101 (emulated 1102) | no | 248 / 0 / 554 / 300 | expanded | 300 column | shown | center | no | yes |
| 1100 | no | 248 / 0 / 552 / 300 | expanded | 300 column | shown | More | no | yes |
| 1099 | no | 0 / 52 / 1047 / 0 | rail | hidden (overlay closed) | hidden | More | no | yes |
| 1024 | no | 0 / 52 / 972 / 0 | rail | hidden (overlay closed) | hidden | More | no | yes |
| 980 | no | 0 / 52 / 928 / 0 | rail | hidden (overlay closed) | hidden | More | no | yes |
| 860 | no | 0 / 52 / 808 / 0 | rail | hidden (overlay closed) | hidden | More | **yes, 2 px** | yes |

Permanent tour targets (`autolabelBtn`, save group, `skeletonModeBtn`) stayed in
`.c-toolbar__center` at every width. `#toolbarMoreBtn` was visible everywhere.

### 1.1. Defects recorded before the change

| ID | Defect | Measured | Expected by Phase 6 |
|---|---|---|---|
| **R-01** | Inspector 300 px at 1100–1279 instead of the 260 px band; resizer visible there. | 1279/1180/1101/1100 → `300px`, resizer `block` | `min(var(--inspector-w), 260px)` at 1100 ≤ w < 1280, resizer hidden, divider line kept |
| **R-02** | Crossing 1100 (and 1280/1180) animates the grid for 180 ms on a window resize. | After a resize from 860 to 1920 the computed columns were still mid-transition (`114.475px 27.9875px … 138.475px`); at 1099 the sidebar was still `216px` wide | Breakpoint changes caused by a resize are instant; a user pane toggle may keep the 180 ms |
| **R-03** | 860 px: centre and trailing toolbar zones overlap. | `center.right = 527`, `trailing.left = 525` → 2 px | Zones never overlap; one row; no command clipped |

Not defects in the baseline: no horizontal page scroll; one toolbar row; 1180
moves all three optional tools to More and 1181 restores them by measurement;
`autolabel`/save/`skeleton` never leave the centre; the inspector overlay is
closed by default below 1100.

## 2. Documentation conflicts (recorded, not silently fixed)

1. **`shell-spec.md` §10 and `verification.md` §3 say "save-only centre" at 1024
   and "860–980 save only".** This contradicts D19, `shell-spec.md` §3.4 and the
   Phase 2 exit criteria: `autolabel`, save and `skeleton` are permanent tour
   targets and never move to More. Phase 6 follows D19/§3.4/Phase 2; all three
   stay in the centre at 1024/980/860. **Phase 7 doc debt.**
2. **`implementation-plan.md` §8 says "forced rail at ≤1100"; D13 says "below
   1100 the inspector becomes an overlay"; the code uses `width < 1100`.** Phase
   6 keeps the strict boundary: exactly 1100 px still has the expanded sidebar
   and the inspector column (at the 260 px cap); 1099 px and below force the rail
   and the overlay. Changing it to `<= 1100` needs an owner decision.
3. **"Title subtitle at ≤980"** — the toolbar has no subtitle element (confirmed
   by the Phase 2 audit). Phase 6 does not add one; only `#toolbarTitle`
   truncation is verified. F-01 (title = project name/count) stays out of scope.

## 3. Change summary

| File | Change |
|---|---|
| `css/shell.css` | Toolbar trailing column is `minmax(min-content, 1fr)` so the trailing controls keep their width and cannot overlap the centre at 860 (D3 still holds at roomy widths, where both sides resolve to the same `1fr`). Added `html[data-pane-instant="1"] .c-workspace { transition: none; }`. Added `@media (width >= 1100px) and (width < 1280px)` with `--inspector-col: min(var(--inspector-w), 260px)` and `html[data-inspector-open="1"] .c-inspector__resizer { display: none; }`. |
| `js/features/workspace-shell.js` | `markBreakpointShift()` sets `data-pane-instant` for two frames on a breakpoint change (1099/1100 and the 1280 band edge) so a window resize lands instantly; the rail/stored-mode logic is unchanged. |
| `tests/test_shell_contract.py` | +7 static contract tests: 1100–1279 band cap 260, strict `< 1100` overlay boundary, breakpoint constants (1100 / 1100 / 1180), permanent items never optional, no new ids/actions (527 / 152), `main.js` line ratchet, resize-transition state. |
| `index.html`, `i18n.js`, `js/main.js`, `js/features/inspector-shell.js`, `js/features/toolbar-overflow.js` | Not changed. |

Frozen files (`view-transition.js`, `drag-trash.js`, `drag-geometry.js`,
`w2a/save-indicator.js`, `w2a/attr-bar.js`, `w2a/sidebar-rows.js`,
`w2a/list-keyboard.js`, `w2b/trash-view.js`), the 19-command set, ids,
`data-action` values and the More inventory are unchanged.

## 4. Width matrix after the change

Measured with the same method. `stored width = 300` (default), RU, light.

| Width | h-scroll | grid columns | mode | inspector | resizer | optional in | zones overlap | 1 row |
|---|---|---|---|---|---|---|---|---|
| 1920 | no | 248 / 0 / 1372 / 300 | expanded | 300 | block | center | no | yes |
| 1440 | no | 248 / 0 / 892 / 300 | expanded | 300 | block | center | no | yes |
| 1280 | no | 248 / 0 / 732 / 300 | expanded | 300 | block | center | no | yes |
| 1279 | no | 248 / 0 / 771.2 / **260** | expanded | **260** | **none** | center | no | yes |
| 1180 | no | 248 / 0 / 672 / **260** | expanded | **260** | none | More | no | yes |
| 1182 (1181+) | no | 248 / 0 / 674.4 / **260** | expanded | **260** | none | center | no | yes |
| 1102 (1101) | no | 248 / 0 / 594.4 / **260** | expanded | **260** | none | More | no | yes |
| 1100 | no | 248 / 0 / 592 / **260** | expanded | **260** | none | More | no | yes |
| 1099 | no | 0 / 52 / 1047.2 / 0 | rail | hidden | none | More | no | yes |
| 1024 | no | 0 / 52 / 972 / 0 | rail | hidden (overlay closed) | none | More | no | yes |
| 980 | no | 0 / 52 / 928 / 0 | rail | hidden | none | More | no | yes |
| 860 | no | 0 / 52 / 808 / 0 | rail | hidden | none | More | **no** (was 2 px) | yes |

At 860 the leading zone is 303 px, centre 323–517, trailing 525–848: the centre
shifts left by ~5 px from the mathematical middle only because the trailing
controls cannot shrink; `min-content` is the floor that keeps every command
visible and the zones apart.

Note: the CDP viewport override returns 1102/1182 for odd 1101/1181 requests in
this build. The 1100/1102 and 1180/1182 pairs bracket the same boundaries.

## 5. The 260 px band (1100–1279)

- Implementation is CSS-only: `--inspector-col: min(var(--inspector-w), 260px)`
  inside `@media (width >= 1100px) and (width < 1280px)`. `--inspector-w` is the
  stored width; it is never rewritten by a resize.
- `pdb_inspector_width` was set to 240 and read back after 1920/1280/1279/1100/
  1024: `240` at every step. Effective column: 240 at 1920, 1280, 1279 and 1100
  (`min(240, 260) = 240`); the saved 240 is not inflated to 260.
- With the default 300 the band shows 260 at 1279/1180/1102/1100; at 1280 the
  stored 300 returns.
- The resizer is hidden in the band (`display: none`, out of the tab order). The
  1 px divider line stays: it is the inspector's `border-left`.
- At ≥1280 the resizer returns: the keyboard path (focus + ArrowLeft/ArrowRight/
  Home/End) is unchanged; a 300 → 308 change persisted in the same session.
- Storage writes still happen only on pointerup/keyup of the resizer; no width
  write occurs on resize or at the band boundary.
- `data-inspector-open="0"` still collapses the column to 0 in the band
  (specificity of the closed rule is higher than the band rule).

## 6. The 1100/1099 boundary

- The boundary is strict and unchanged: `(width < 1100px)` in CSS and
  `NARROW_QUERY = '(width < 1100px)'` in both shell modules. Exactly 1100 px
  keeps the expanded sidebar and the inspector column; 1099 px forces the rail
  and makes the inspector an overlay.
- 1024 rail → overlay open → widen to 1100: `data-inspector-overlay=0`, inspector
  becomes a 260 px column, focus returns to `#inspectorToggleBtn`,
  `aria-expanded` follows the visible state.
- 1100 → 1099 with the wide inspector open: rail is forced, the inspector column
  is hidden, no overlay auto-opens, the stored wide preference is preserved.
- A rail panel open at 1099 and a widen to 1100: `data-rail-panel=none`, focus
  lands on the visible toolbar toggle (`#sidebarToggleBtn`), the rail button is
  gone from layout.
- Stored mode is never overwritten by the forced rail: stored `expanded` stayed
  `expanded` at 1024 and returned at 1200; a user-set stored `rail` stayed `rail`
  at 1099 and at 1200 (restored, not forced).

## 7. Toolbar at 1180 / 980 / 860

- 1180: `SAM`, `freeze`, `hard` are in `#toolbarMoreGroup`; 1181+ by measurement
  they return to the centre when they fit (`1182` measured: all three centre, no
  overlap).
- 980 and 860: the permanent centre is `autolabelBtn`, save group, divider,
  `skeletonModeBtn`; the three optional tools stay in More. `#toolbarMoreBtn`
  visible; one row; no horizontal page scroll.
- More at 1180/980/860 renders the same 12 rows: 3 optional tools + 8 static
  commands + the inspector chrome row. Escape closes it and returns focus to
  `#toolbarMoreBtn`; arrows/Home/End walk the whole menu including the chrome
  row; Tab closes the menu and moves on (no trap).
- Resize with More open, 860 → 1100: the menu stays open, the focused row
  (`runAsyncAutolabel`) keeps focus, overflow reflow is deferred until close.
- No clipped labels in RU or EN at 1280/1024/980/860. The only element whose
  `scrollWidth` exceeds `clientWidth` is `.save-wrap` (32 vs 28 px), which is the
  frozen 16 px save dot overhanging by 4 px — not text clipping.
- `#toolbarTitle` is `overflow:hidden; text-overflow:ellipsis; white-space:nowrap`;
  a long project name truncates at 1024/980/860 in both locales. There is no
  subtitle element and none was added.

## 8. Panes, trash and tour at 1024 / 1280

- 1024 inspector overlay: 300 px fixed right, scrim displayed, `role=dialog`,
  `aria-modal=true`, close button focused, content column stays **972 px**.
  With a box selected there are 21 focusable controls; Tab from the last wraps to
  the first, no escape. Escape/close/scrim closes and returns focus to
  `#inspectorToggleBtn` with `aria-expanded=false`.
- Selection guard: instrumented `window.clearSelection`; pointerdown on the
  inspector header, a section title, the resize divider and the tags title
  produced **0** calls; a pointerdown on the content produced **1**. (Phase 4
  contract preserved.)
- Rail panels at 1024: one panel at a time, `role=dialog`, focus enters, Escape
  closes and returns focus to the rail button; `aria-expanded` follows.
- Trash click in rail: Images opens immediately (`data-instant=1`, images
  section visible) and the frozen trash view crossfade follows; rows become
  `trash-row`.
- Trash drag at 1280 and at 1024 rail (synthetic pointer sequence, 6 px
  threshold): ghost appears, lid opens (`is-lid-open`), trash target is hot,
  row disappears, badge increments, toast has Undo. Undo restored the row in the
  database (`is_deleted=0`) and decremented the badge. In this probe the rendered
  list did not re-add the row within ~1.3 s after the Undo click; the frozen
  `restoreImages()` calls `window.loadImages`, which is outside Phase 6 and was
  not changed. Recorded as a pre-existing observation, not a Phase 6 change.
- Tour at 1280 (expanded): all 7 steps highlight visible nodes; the spotlight
  rect matches each target ±6 px.
- Tour at 1024 (rail): the first click expands the sidebar to 248 px, closes the
  panel, then steps 1–7 are visible and the spotlight matches; on finish the
  shell returns to rail. `TOUR_STEPS` was not edited.

## 9. Commands and gates — actual output after the change

```text
$PY -m pytest -q -m "not slow and not ml"            580 passed, 3 skipped in 70.80s
$PY -m pytest -q tests/test_shell_contract.py         94 passed in 1.86s
$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                                      18 passed in 5.92s
$PY -m ruff check .                                   All checks passed!
$PY scripts/check_ui_rules.py
  emoji 0/0 | inline_css 300/300 | important_css 64/78 | patch_tags 267/267
  raw_hex_css 79/79 | cyrillic_html 0/0 | window_globals 516/517
  main_js_lines 12345/12421
  OK: no UI debt regression.
$PY scripts/check_i18n.py                             OK: no new untranslated strings (baseline: 0)
npm run typecheck:features                            tsc --noEmit, exit 0
```

`main.js` is unchanged at 12 345 lines (baseline 12 421). No new `!important`,
raw hex, inline style, emoji, `window.*`, `transition: all`, `id` or
`data-action`. index.html still has 527 ids and 152 unique `data-action` values.

## 10. Browser, emulation and screenshots

Emulations: CDP viewport override per width; `prefers-reduced-motion: reduce`;
`prefers-reduced-transparency: reduce`; `prefers-contrast: more`; 4× CPU
throttle. Light and dark were checked through the real `data-theme` attributes.
RU and EN were checked with `setLang('ru'|'en')`.

Console after the final navigation: one informational log
(`[video/capabilities] [object Object]`), no errors. Network: no 4xx/5xx
responses in the captured window.

PNG files in this folder (untracked, not committed):

| File | Shows |
|---|---|
| `1920-light.png`, `1920-dark.png` | 1920, light/dark, inspector 300 column |
| `1440-light.png`, `1440-dark.png` | 1440, light/dark |
| `1280-light.png`, `1280-dark.png` | 1280 boundary, inspector 300, resizer |
| `1279-inspector-260.png` | 1279, 260 band, no resizer |
| `1101-inspector-260.png` | 1101 (emulated 1102), 260 band |
| `1100-inspector-column.png` | exactly 1100: expanded sidebar + 260 column |
| `1099-rail.png` | 1099: forced rail, overlay closed |
| `1024-light-rail.png`, `1024-dark-rail.png` | 1024 rail, light/dark |
| `1024-light-inspector-overlay.png`, `1024-dark-inspector-overlay.png` | 1024 overlay 300 + scrim |
| `980-toolbar-more.png`, `860-toolbar-more.png` | More at 980/860 |
| `1024-en.png`, `1280-en.png` | EN at 1024/1280 |
| `1024-reduced-motion-overlay.png` | reduced motion, overlay |
| `1280-focus-ring.png` | focus ring on `#pipelineBtn` |

During the run the headless screenshot capture occasionally timed out at
1440/1920 and was retried; the listed files were all produced by the final
attempts. `Page.captureScreenshot` timeouts are an environment artefact, not an
application error.

## 11. Performance (4× CPU, 1280×800, 501-row instance)

Same untraced rAF method as `tests/e2e/perf-m4.mjs`: p50/p95/max of frame
deltas; the idle cadence is reported next to each scenario.

```text
idle                         p50 16.7  p95 17.1  max 17.3  >33.4 0  n=119
pane rail -> expanded        p50 16.7  p95 17.1  max 33.3  >33.4 0  n=89
pane expanded -> rail        p50 16.7  p95 16.9  max 50.0  >33.4 2  n=89
rail panel open              p50 16.7  p95 17.0  max 17.4  >33.4 0  n=89
inspector close              p50 16.7  p95 16.8  max 16.8  >33.4 0  n=89
```

Phase 5 audit baseline for the same environment: idle 4× p95 16.9–17.0; pane
33.3–33.4; rail 17.0–17.1; inspector 16.8–17.0. Phase 6 is on the environment
floor for the band/rail work. The expanded→rail pass has two 50 ms frames, the
same Windows scheduling stalls Phase 5 measured in reduced-motion runs
(50–83 ms); p95 is still at the floor. P2-01 (grid animation cost on 4× CPU)
remains a Phase 5 note.

## 12. Known limitations

1. **Panning 1101/1181 is reported as 1102/1182** by the CDP override in this
   Chrome build; the band and overflow behaviour is identical on both sides of
   the boundary.
2. **Trash Undo list refresh** — database and badge update; the frozen
   `restoreImages()` path did not re-render the row in this probe window. Not
   changed in Phase 6.
3. **P2-01** — the expanded→rail transition is a layout animation; two 50 ms
   frames on the 4× throttle. p95 is at the idle floor.
4. Phase 5 P2 items (focus-ring alpha, 400/420 ms docs, `role=switch`
   `aria-checked`, `.tag-chip` tint, legacy modal focus return, changelog) are
   untouched and remain Phase 7 candidates.
5. No `#toolbarTitle` subtitle was added (documentation conflict 3).

## 13. Ready for Phase 7

Yes. No P0/P1 open, all gates green, commands/ids/frozen modules unchanged.
Phase 7 should first reconcile the three documentation conflicts in §2, then do
the docs/changelog/alias pass. Phase 7 was not started here.
