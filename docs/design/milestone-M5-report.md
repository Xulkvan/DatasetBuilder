# Milestone M5 — completion slice: icons, polish, evidence

**Date:** 2026-11-23 · **Branch:** `V16-Beta` · **Base:** `e22cad1`
**Scope:** `docs/16.0.0-plan.md` §8 (W7 icons) and the M5 row of §9
("remaining screens, W7 icons, polish"). W4 batch 2, the 28 unmigrated legacy
modals and M6 release steps were **not** taken; §"What is deliberately not done"
says why.

**Status:** **W7 closed. M5 not closed.** W7 and every M4/M3 P2 that was assigned
to M5 are done and evidenced; the milestone itself stays open because the plan's
"remaining screens" is i18n batch 2 plus the legacy-modal migration, and both are
explicitly out of this pass.

---

## 1. What shipped

### W7 — icons (closed)

| Item | Result |
|---|---|
| Emoji in UI sources | **23 → 0**. The 22 own occurrences were console markers in `clean_exe.py`, `fix_missing_funcs.py`, `reset_admin.py`, `run.py`, `run_coverage.py` and one test comment; `.opencode/` (vendored agent skill) joined `SKIP_DIRS` with a comment. Baseline lowered to 0. |
| Text glyphs used as icons | `▶ ◀ II` (video), `▶ Видео`, `← Предыдущий`, `Следующий →`, `↻` (dev panel), `×` (sidebar search clear, class search, box delete, keypoint schema, webhook/user delete) → sprite references in `js/features/icons.js` (`setIcon`, `setIconWithLabel`, `setMediaIcon`). |
| Duplicated inline SVG | The 26 identical close paths in `index.html` collapsed into `#i-close`; `dataQualityModal`'s multi-line variant included. The sidebar search clear also lost two duplicated `data-i18n-*` attributes while being edited (M3 P2 #4). |
| New sprite symbols | `i-pause`, `i-arrow-left`, `i-skip-back` (64 → 67 symbols). |
| Geometry | 24×24 viewBox, `currentColor`, stroke 2 at 14–16px, round caps/joins; video controls measured 16×16 / 2px; modal close 15×15 rendered inside `.icon-btn`. |
| Accessible names | Video controls: `aria-label` + `data-i18n-aria-label` (`video.play/pause/prevFrame/nextFrame`), tooltips; the play/pause toggle rewrites icon, name, tooltip and both i18n keys together (`tests/js/icons.test.mjs`). |
| i18n | Arrows left the translated strings (`tracks.playerPrev/Next`, `video.watch`); new `video.play|pause|prevFrame|nextFrame`, `common.refresh` in RU and EN. The V16.0.0 changelog entry ships `changesEn`; legacy entries stay RU-only until W4 batch 2 (`tests/js/changelog.test.mjs`). |
| Contract test | `tests/test_icon_contract.py`: every `<use>` resolves, the close path exists once, video controls keep their i18n names, every dialog has a name. |

### Polish — the P2s M4/M3 assigned to M5

| Source | Item | Fix |
|---|---|---|
| M4 P2 #1 | Palette entrance on a 100+/day keyboard action | animation and keyframes deleted; the palette is present the frame it opens. Legacy glass finished: radius 16 → `--radius-lg` (14), `blur(40px)/200%` → DESIGN §4 `blur(20px) saturate(180%)`. Test and motion-spec rewritten together. |
| M4 P2 #4 (D2) | Dragged source row revealed its actions, truncating the name to `baseline_00…` | `.img-row.is-dragging-source .img-action` and `.c-row.is-dragging-source .c-row__actions` keep width 0 / opacity 0 / hidden. |
| M4 P2 #5 (D3) | Bin badge sat on the parked ghost's corner | park moved from `bin.bottom + 6` to `+ 16`; the badge bottom measures `bin.bottom + 12`. |
| M3 P2 #6 | Hard delete left `_v2*` derived thumbs on disk | `_remove_thumb` globs `<id>_v2*.jpg` after the base and `_blur` files (test first, red on HEAD, green after). |
| M2 deviation 1 | 1440 was never re-captured | full main view at 1440 light + dark (plus 1280/1920), RU and EN. |
| M3 P2 #7 | No axe/Lighthouse pass in M3 | Lighthouse snapshot on main (light + dark), palette and video player: **a11y 100**, agentic 100. |
| M5 found | `#videoPlayerModal` was an unnamed `role="dialog"` (Lighthouse a11y 97, agent tree 0) | `aria-labelledby="videoPlayerTitle"`, `<h2 id=… data-i18n="video.title">`. `fullBackupModal` / `fullImportModal` named as well; `test_icon_contract.py` now refuses an unnamed dialog. |
| W7 found | Two `<img src="">` placeholders (broken-image audit) | `src="data:,"` — a valid empty resource, still replaced at runtime. |

### Defect found by the new slow-drag test (fixed)

The W6 pointer drag disabled the row's native `draggable` only **after** the 6px
threshold. Chrome starts its own HTML5 drag at ~5px, so a slow (4px-step) drag
lost the pointer stream before `startDrag()` ran: no ghost, native drag ghost
instead. `onPointerDown` now clears `draggable` immediately (`wasDraggable`
restored in `finishDrag` **and** `cleanup`, so a plain click keeps the legacy
HTML5 cross-project move). The e2e scenario that exposed it is now a regression
test.

---

## 2. Gates — command → output

Environment: Windows 11, Python 3.13.1, node 24.21.0, Chrome 157 on CDP 9222,
app on `127.0.0.1:8010` (`DATA_ROOT=%TEMP%\pdb-baseline`, `DB_ENGINE=sqlite`,
501 images).

| Gate | Command | Output |
|---|---|---|
| Full fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | see §2.1 |
| Changed areas | `pytest -q tests/test_icon_contract.py tests/test_motion_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_components_contract.py tests/test_reduced_motion.py tests/test_a11y_buttons.py tests/test_display_image.py tests/test_static_assets.py` | `67 passed in 8.70s` |
| JS contracts | `npm run test:js` | `47 pass, 0 fail` |
| Strict types | `npm run typecheck:features` | clean (no output) |
| Lint | `py -3.13 -m ruff check .` | `All checks passed!` |
| Types, legacy baseline | `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | `Found 116 errors in 20 files` — unchanged from M2/M4 |
| Debt ratchet | `python scripts/check_ui_rules.py` | `emoji 0`, `cyrillic_html 162`, `main_js_lines 12422`, every delta 0 |
| i18n legacy | `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 309)` |
| Drag e2e | `npm run test:e2e` | `8/8 scenarios passed` — reproduced 2026-11-23 after the audit; every CDP call now has a 20s deadline (`E2E_CALL_TIMEOUT_MS`) so a stalled tab fails with the method name instead of hanging |
| Performance | `node tests/e2e/perf-m4.mjs` | see §5 |

Baseline lowered deliberately (`--write-baseline`): `emoji 23 → 0`,
`cyrillic_html 164 → 162`. Nothing else moved; `main.js` is line-neutral
(`icons.js` import +1, dev-panel refresh −1).

### 2.1 Full fast suite

```
482 passed, 3 skipped in 77.24s
```

Re-run intact after the audit fixes (last pass before this edit: 62.29s; the
suite is unchanged, the wall clock is machine noise).

The three skips are the same environment skips as every earlier milestone: two
Prometheus health tests (package declared, absent from this interpreter) and the
Windows symlink test. M4 close recorded 477 passed; the +5 are
`test_icon_contract.py` (4) and `test_permanent_delete_removes_derived_v2_assets`.

---

## 3. Browser evidence

Chrome DevTools MCP / CDP, viewport set only with `emulate({viewport: "1280x1024x1" |
"1440x1024x1" | "1920x1080x1"})` (dpr 1). Screenshots in
`docs/design/baseline/2026-11-23-m5/` (git-ignored). `tests/e2e/capture-m5.mjs`
is the reproducible capture for the cells added after the audit.

### 3.1 Captured matrix

| Surface | RU light | RU dark | EN light | EN dark |
|---|---|---|---|---|
| main | 1280, 1440, 1920 | 1280, 1440, 1920 | 1280, 1440, 1920 | 1280, 1440, 1920 |
| palette | 1280, 1440, 1920 | 1280, 1440, 1920 | 1280, 1440, 1920 | 1280, 1440, 1920 |
| video player | 1280 | 1280 | — | 1280 |
| tracks modal | 1280 | — | — | — |
| users modal | 1280 | — | — | — |
| sidebar search clear | 1280 | — | — | — |
| preview | 1440 in `preview-light-1280.png` | — | — | — |

`main-selected-{light,dark}-1440.png` is the same state with the selection ring
visible; `main-{light,dark}-1440.png` is the plain 1440 cell.

The first pass was missing main at 1920 dark and every EN cell below 1440;
`capture-m5.mjs` fills exactly those plus the palette at 1920 and in EN, and
refuses to overwrite an existing file. The empty cells above are the legacy
modal, search and preview surfaces — their dark/EN and 1920 states are **not**
captured. The 2026-11-22 baseline recorded "Russian only … EN was not captured",
so EN coverage starts with this milestone.

**Known gap visible in the new EN shots:** two command-palette rows
(`Очистить всю разметку проекта`, `Переименовать текущий проект`) are still
Russian (`js/command_palette.js`). That is W4 batch 2, declared open in §7, not
an M5 regression.

### 3.2 Measured facts

| Check | Measurement | Artifact |
|---|---|---|
| Main, image 1 selected | canvas 640×640, attribute bar `display:flex`, no clipped chrome | `main-*-{1280,1440,1920}.png` |
| Palette, light/dark, 1280/1440/1920 | 600×666 at 1024 height, 600×700 at 1080; `animation-name: none`; `border-radius: 14px`; `backdrop-filter: blur(20px) saturate(1.8)`; list 614px / 4317px | `palette-*-*.png` |
| Video player (no video in the isolated data, so a fixed 320px box) | 3 sprite buttons 16×16, stroke 2px, `aria-label` + `data-i18n-aria-label` + tooltip; play/pause rewrites `{"aria":"Pause","tooltip":"Pause","ariaKey":"video.pause","tooltipKey":"video.pause","href":"#i-pause"}` and back, in RU and EN | `video-player-*.png`, §9 |
| Tracks modal (static close button) | `<use href="#i-close">`, 15×15 box, `getBBox` 12×12 | `tracks-modal-ru-light-1280.png` |
| Sidebar search clear (18px control) | icon 14×14 inside the 18×18 button at `+2,+3`; one tooltip + one aria key; the leading-icon rule is scoped out | `sidebar-search-clear-light-1280.png` |
| Preview (W5 unaffected by the `data:,` placeholder) | `/api/images/1/display?w=1200`, natural 1200×675, content 694×391 | `preview-light-1280.png` |
| Drag, slow path | 4px steps: ghost appears at 8px, `.is-dragging-source` action `width:0`, `opacity:0`, `visibility:hidden` | `npm run test:e2e` output |
| Drag, parked ghost | ghost `top 167.6`, badge `bottom 155.9` → 11.7px gap, `overlap=false` | e2e output |
| Keyboard | Ctrl+K → palette open, focus `commandInput`; Esc → closed, focus `settingsBtn` | browser probe (not committed) |
| Reduced motion | palette `animation: none`, radius 14, opacity 1, transform none; drag e2e P1-4 | emulated media |
| Console | 1 message: `[video/capabilities] [object Object]` (application log); 0 errors, 0 warnings | console probe |
| Network | 106 requests, 0 failed, 0 ≥ 400 | network probe |

---

## 4. Lighthouse (snapshot, desktop, 1280×1024)

| Surface | A11y | Best Practices | Agentic | Failing audits |
|---|---:|---:|---:|---|
| main, light | **100** | 100 | 100 | `meta-description` only |
| main, dark | **100** | 100 | 100 | `meta-description` only |
| palette, dark | **100** | 100 | 100 | `meta-description` only |
| video player, dark | **100** | 100 | 100 | `meta-description` only |

Before the name fix the video player scored **97** with `aria-dialog-name` and
`agent-accessibility-tree` failures. `meta-description` is baseline defect #4 and
outside 16.0 (no workstream owns the document shell). Reports:
`docs/design/baseline/2026-11-23-m5/lighthouse-*/report.{json,html}`.

### Design detector (`impeccable detect`, changed files)

9 findings, **0 new**: `pulsing-dot`, `dark-glow`, `side-tab` (×2), `overused-font`
(Inter, owner-mandated), `bounce-easing` (`--ease-spring`, motion-spec §1),
`low-contrast`, `clipped-overflow-container`, `em-dash-overuse`. All are the
documented incumbent language or legacy surfaces; the two `broken-image`
findings this pass introduced were fixed (`src="data:,"`).

---

## 5. Performance — same method as the 2026-11-22 baseline and M4

`tests/e2e/perf-m4.mjs`, isolated 501-row instance, 1280×1024, untraced,
`scrollTop` stepped once per frame, 240 frames, after warm-ups; drag at 4× CPU.

| Run | p50 | p95 | max | > 33.4ms |
|---|---|---|---|---|
| idle rAF | 16.7 | 17.0 | 17.2 | 0 |
| scroll #1 | 16.7 | 16.9 | 17.3 | 0 |
| scroll #2 | 16.7 | 16.8 | 25.9 | 0 |
| scroll #3 | 16.7 | 16.8 | 17.0 | 0 |
| idle 4× | 16.7 | 17.0 | 17.3 | — |
| drag 4× | 16.7 | 17.0 | 33.4 | 1 at the boundary |

Reads as M4 close: scroll and drag p95 sit at the idle line, so the path adds no
measurable cost; no frame crossed 33.4 ms. The drag change (native `draggable`
cleared at pointerdown) does not touch the per-frame path.

---

## 6. Decisions

1. **The palette opens instantly, it is not shortened.** A 240 ms scale-and-rise
   on a keyboard action used dozens of times a day is a cost paid on every
   invocation for no information. The scrim still fades; reduced motion was
   already instant.
2. **The parked ghost moves down, not right.** Parking at `bin.right + 8` would
   push a 266px ghost further over the canvas; `+16` keeps the "under the bin"
   composition and clears the badge by 11.7px.
3. **`draggable` is cleared on pointerdown.** The legacy HTML5 path is restored
   on both exit paths, so the cross-project HTML5 move keeps working when the
   gesture is a click.
4. **`×` at 22px became a 14px sprite, not a smaller glyph.** 14px is the icon
   floor; the glyph was the only thing below it.
5. **`.opencode/` is excluded from the emoji counter.** It is agent tooling
   installed and replaced outside the app bundle; the counter still covers every
   shipped source. Recorded here instead of silently filtering UI files.

---

## 7. What is deliberately not done

| Item | Why | Owner |
|---|---|---|
| 28 legacy modals (tracks, video, logs, guide, versions, webhooks, users, profile, …) | Plan non-goal: "Rewriting all 38 modals. Migrate the top 10." Two were touched only for their dialog name. | W2b extension / later |
| Long tail of unique inline `<svg>` blocks (80 distinct) | Per-screen migration work, not a sprite pass; W7's dedupe target was the repeated close path. | screen migrations |
| W4 batch 2 — `cyrillic_html` 162, `main.js` 309 Russian lines, changelog categories | Separate workstream; M5 is design, and the release DoD wants 0 before M6. | W4 |
| Legacy changelog entries | The V16.0.0 entry ships `changesEn`; entries older than V16 predate the EN pass and fall back to RU (`changesFor`). | W4 batch 2 / M6 |
| Toast keyframes, reduced-motion view-swap fade, `::view-transition` feel | motion-spec mandates the current reduced-motion behaviour; toasts do not stack yet; these stay M4 P2. | post-16.0 |
| Physical touch device | Protocol-level `Input.dispatchTouchEvent` passes; palm rejection needs hardware. | manual QA |
| `meta-description` | Outside 16.0, no workstream owns the shell. | owner decision |

## 8. Risks for M6

- **The counter says 0 emoji but the i18n baseline is still 309.** W7's gate is
  met; the release DoD is not. Do not read this report as "16.0 is done".
- **The palette and the drag now differ from every M0–M4 screenshot.** Any
  before/after comparison must use the M5 set as "before" for those two surfaces.
- **`src="data:,"` must stay.** Reverting to `src=""` reintroduces a request to
  the page URL and the broken-image audit.
- **`test_icon_contract.py` resolves symbol ids statically.** Adding a `<use>` for
  a runtime-injected symbol would fail it; add the symbol to the sprite.

## 9. Audit follow-up (2026-11-23)

Independent M5 audit: **PASS with remarks, no P0**. The four P1 findings and what
closed them (P2 findings stay in the backlog):

| Finding | Cause | Fix | Evidence |
|---|---|---|---|
| P1-1 report claimed a matrix the folder did not contain | the first pass captured main 1920 light but not dark, and EN only at 1440 | `tests/e2e/capture-m5.mjs` adds main 1920 dark, EN 1280/1440/1920 light+dark, palette 1920 + EN; §3 lists only cells that exist and names the empty ones | 14 new PNG in `docs/design/baseline/2026-11-23-m5/` (matrix §3.1, dimensions verified) |
| P1-2 changelog lines were RU-only | `renderVersions()` always read `v.changes` | V16.0.0 entry gets `changesEn` (21 lines); `changesFor(entry, lang)` picks the locale and falls back to RU for legacy entries; `main.js` stays line-neutral | `tests/js/changelog.test.mjs`; browser probe: EN shows `A new look for the sidebar…`, RU shows the Russian line |
| P1-3 play/pause tooltip stayed one verb behind | `setMediaIcon()` wrote the icon and aria-label but not `data-tooltip`/`data-i18n-tooltip` | one `applyLabel()` writes name + tooltip + both i18n keys in the same call | `tests/js/icons.test.mjs`; browser probe: `Pause/Pause/video.pause/video.pause`, survives `setLang('en')` |
| P1-4 touch scenario could hang the run | `send()` had no deadline; a throttled tab left the promise pending forever | 20s per-CDP-call deadline (configurable), 10s fetch timeout | `E2E_CALL_TIMEOUT_MS=1` fails all 8 with `CDP Page.enable did not answer in 1ms`; normal run `8/8 scenarios passed` |

Python fast suite is unchanged at 482 passed (the new contracts are JS tests in
`npm run test:js`, 47 total).
