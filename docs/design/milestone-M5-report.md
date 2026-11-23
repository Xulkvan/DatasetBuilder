# Milestone M5 — closed: icons, polish, evidence

**Date:** 2026-11-23 · **Branch:** `V16-Beta` · **Base:** `8e2505d` + this tree
**Scope:** `docs/16.0.0-plan.md` §8 (W7 icons) and the M5 row of §9
("remaining screens, W7 icons, polish"), including the close audit.

**Status: M5 is closed for its own scope.** The top-10 screens were migrated in
W2b (closed 2026-11-23), W7 is at `emoji = 0`, the M4/M3 P2s assigned to M5 are
done, and the close audit found and fixed three defects that only a full
before/after pass reveals (the trash round-trip lost the W5 crop, the primary
action failed AA on its own gradient, and the kit shipped 10px text). The two
items that are **not** M5's by the plan stay open and are named in §9: the 28
legacy modals (plan non-goal: "migrate the top 10") and W4 batch 2 (i18n 162
HTML / 309 `main.js` lines), which remains the M6 release blocker. M6's version
bump, changelog block, README and tag were not touched.

---

## 1. What shipped

### 1.1 W7 — icons (closed)

| Item | Result |
|---|---|
| Emoji in UI sources | **23 → 0**. The 22 own occurrences were console markers in `clean_exe.py`, `fix_missing_funcs.py`, `reset_admin.py`, `run.py`, `run_coverage.py` and one test comment; `.opencode/` (vendored agent skill) joined `SKIP_DIRS` with a comment. Baseline lowered to 0. |
| Text glyphs used as icons | `▶ ◀ II` (video), `▶ Видео`, `← Предыдущий`, `Следующий →`, `↻` (dev panel), `×` (sidebar search clear, class search, box delete, keypoint schema, webhook/user delete) → sprite references in `js/features/icons.js`. |
| Duplicated inline SVG | The 26 identical close paths in `index.html` collapsed into `#i-close`; `dataQualityModal`'s multi-line variant included. |
| New sprite symbols | `i-pause`, `i-arrow-left`, `i-skip-back` (64 → 67 symbols). |
| Geometry | 24×24 viewBox, `currentColor`, stroke 2 at 14–16px, round caps/joins; video controls 16×16 / 2px; modal close 15×15 inside `.icon-btn`. |
| Accessible names | Video controls: `aria-label` + `data-i18n-aria-label` (`video.play/pause/prevFrame/nextFrame`), tooltips; play/pause rewrites icon, name, tooltip and both i18n keys together (`tests/js/icons.test.mjs`). |
| i18n | Arrows left the translated strings; new `video.play|pause|prevFrame|nextFrame`, `common.refresh` in RU and EN. The V16.0.0 changelog entry ships `changesEn`. |
| Contract test | `tests/test_icon_contract.py`: every `<use>` resolves, the close path exists once, video controls keep their i18n names, every dialog has a name. |

### 1.2 Polish assigned by M4/M3

| Source | Item | Fix |
|---|---|---|
| M4 P2 #1 | Palette entrance on a 100+/day keyboard action | animation and keyframes deleted; the palette is present the frame it opens. Radius 16 → `--radius-lg` (14), `blur(40px)/200%` → DESIGN §4 `blur(20px) saturate(180%)`. Test and motion-spec rewritten together. |
| M4 P2 #4 (D2) | Dragged source row revealed its actions, truncating the name | `.img-row.is-dragging-source .img-action` and `.c-row.is-dragging-source .c-row__actions` keep width 0 / opacity 0 / hidden. |
| M4 P2 #5 (D3) | Bin badge sat on the parked ghost's corner | park moved from `bin.bottom + 6` to `+ 16`; the badge bottom measures `bin.bottom + 12`. |
| M3 P2 #6 | Hard delete left `_v2*` derived thumbs on disk | `_remove_thumb` globs `<id>_v2*.jpg` after the base and `_blur` files (test first, red on HEAD, green after). |
| M2 deviation 1 | 1440 was never re-captured | full main view at 1440 light + dark (plus 1280/1920), RU and EN, in this matrix. |
| M3 P2 #7 | No axe/Lighthouse pass in M3 | Lighthouse snapshots in §2.6. |
| M5 found | `#videoPlayerModal` was an unnamed `role="dialog"` | `aria-labelledby="videoPlayerTitle"`; `fullBackupModal` / `fullImportModal` named too; the contract test refuses an unnamed dialog. |
| W7 found | Two `<img src="">` placeholders | `src="data:,"` — a valid empty resource, still replaced at runtime. |

### 1.3 Close audit — defects found by the full matrix

**P1 — the trash round-trip lost the W5 crop.** Opening the trash clears the
current image; W2a restored the selection on `aria-pressed="false"`, but that
happens *before* `loadProjects()` re-fetches the main list. `selectImage()` ran
while `allImages` still held the trash entries, its metadata lookup failed, and
`State.crop` fell back to 640×640 instead of the image's 640×360 crop. The
photo came back as a full letterboxed square with grey bars and a square
viewport (annotations stayed aligned; only the proportions were wrong).
`js/features/w2a/selection-restore.js` now waits for the restored row
(`.img-row[data-image-id=…]:not(.row-leaving)`, which only exists after the new
list renders) and selects then, with a ~3s fallback for a filter that hides the
row. Evidence: before `vp 640×640`, after `vp 640×360`; new CDP scenario
`P1-9 the trash round-trip keeps the W5 crop` in `npm run test:e2e`.

**P1 — the primary action failed AA on half of its own background.**
`#pipelineBtn` painted `linear-gradient(135deg, var(--accent), var(--success))`
behind white 13px text. White on the dark success green is **2.02:1**, on the
dark accent **3.65:1** — both below 4.5:1, and a gradient also breaks DESIGN §3
("status colours are semantic only") and §7 (primary tier = `--accent-fill`).
The override is gone; the button is a plain `.c-button--primary`,
`rgb(10,111,216)` in dark (4.91:1) and `rgb(0,113,227)` in light (4.70:1),
measured in the browser for both themes. `tests/test_design_tokens.py` pins
both the fill and its contrast.

**P2 — kit text below the 11px floor.** The browser measured the trash badge
and the kbd hints at **10px**, against DESIGN §2 "no UI text below 11px; badges
use 11 rather than 9–10". `.c-button__kbd`, `.c-icon-button__badge` and the
W2a `.c-icon-button .badge` now use `var(--font-11)`; the measurement probe
returns no element under 11px. The contract test scans `components.css` and
the W2a badge.

**Changelog.** Three user-visible lines added to the V16.0.0 entry in RU and EN
(trash round-trip proportions, primary fill, 11px floor). Legacy entries stay
RU-only until W4 batch 2.

---

## 2. Gates — command → output

Environment: Windows 11, Python 3.13.1, node 24.21.0, Chrome 157 on CDP 9222,
isolated app on `127.0.0.1:8010` (`DATA_ROOT=%TEMP%\pdb-baseline`,
`DB_ENGINE=sqlite`, 501 images + 2 trashed).

| Gate | Command | Output |
|---|---|---|
| Full fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | **484 passed, 3 skipped in 75.43s** |
| Changed areas | `pytest -q tests/test_icon_contract.py tests/test_motion_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_components_contract.py tests/test_reduced_motion.py tests/test_a11y_buttons.py tests/test_display_image.py tests/test_static_assets.py` | **69 passed in 14.87s** |
| JS contracts | `npm run test:js` | **47 pass, 0 fail** |
| Strict types | `npm run typecheck:features` | clean (no output) |
| Lint | `py -3.13 -m ruff check .` | **All checks passed!** |
| Types, legacy baseline | `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | **Found 116 errors in 20 files** — unchanged |
| Debt ratchet | `python scripts/check_ui_rules.py` | §2.5 — every delta 0, no baseline write |
| i18n legacy | `python scripts/check_i18n.py` | **OK: no new untranslated strings (legacy baseline: 309)** |
| Drag e2e | `npm run test:e2e` | **9/9 scenarios passed** (new P1-9) |
| Performance | `node tests/e2e/perf-m4.mjs` | §2.7 |
| Lighthouse | `chrome-devtools` MCP, snapshot, desktop | §2.6 |
| Console / network | `capture-m5-close.mjs` listeners | **0 errors, 0 failed requests** |

The three skips are the same environment skips as every earlier milestone: two
Prometheus health tests (package declared, absent from this interpreter) and the
Windows symlink test. M5's first pass recorded 482 passed; the +2 are the new
`test_design_tokens.py` contracts (primary fill, 11px floor).

### 2.1 Full fast suite

```
484 passed, 3 skipped in 75.43s (0:01:15)
```

### 2.2 Changed areas

```
69 passed in 14.87s
```

### 2.3 JS and types

```
ℹ tests 47   ℹ pass 47   ℹ fail 0
tsc --noEmit -p tsconfig.features.json      (no output)
```

### 2.4 Lint and types

```
All checks passed!
Found 116 errors in 20 files (checked 65 source files)
```

### 2.5 Debt ratchet (no counter moved)

```
rule                   now  baseline   delta
emoji                    0         0       0
inline_css             300       300       0
important_css           78        78       0
patch_tags             267       267       0
raw_hex_css             79        79       0
cyrillic_html          162       162       0
window_globals         517       517       0
main_js_lines        12422     12422       0

OK: no UI debt regression.
```

No `--write-baseline` was needed: nothing fell. The primary-fill comment
initially quoted the success hex and pushed `raw_hex_css` to 80; the comment was
reworded, not the baseline.

### 2.6 Lighthouse (snapshot, desktop, `#main`)

| Surface | A11y | Best Practices | Agentic | SEO | Failing audits |
|---|---:|---:|---:|---:|---|
| main, light (image selected) | **100** | 100 | 100 | 80 | `meta-description` only |
| main, dark (image selected) | **100** | 100 | 100 | 80 | `meta-description` only |
| palette, dark | **100** | 100 | 100 | 80 | `meta-description` only |

`meta-description` is baseline defect #4, outside 16.0 (no workstream owns the
document shell). The pipeline-button change is a contrast fix that Lighthouse
does not score (it skips gradient backgrounds), so it is proven by the computed
fill + token contrast test instead. Reports:
`docs/design/baseline/2026-11-23-m5-close/lighthouse-*/report.{json,html}`.

### 2.7 Performance — same method as the 2026-11-22 baseline and M4

`tests/e2e/perf-m4.mjs`, isolated 501-row instance, 1280×1024, untraced,
`scrollTop` stepped once per frame, 240 frames, after warm-ups; drag at 4× CPU.

| Run | p50 | p95 | max | > 33.4ms |
|---|---|---|---|---|
| idle rAF | 16.7 | 17.1 | 33.5 | — |
| scroll #1 | 16.7 | 16.8 | 17.2 | 0 |
| scroll #2 | 16.7 | 16.8 | 17.2 | 0 |
| scroll #3 | 16.7 | 16.8 | 16.9 | 0 |
| idle 4× | 16.7 | 17.0 | 17.1 | — |
| drag 4× | 16.7 | 17.0 | 17.3 | 0 |

The 33.5ms outlier sits on the idle pass; the gate applies to scroll and drag,
where no frame crossed 33.4ms and p95 sits at the 17.1ms idle line. The new
restore path runs on a click, not in the frame loop.

---

## 3. Screenshots — before / after

### 3.1 Method

`tests/e2e/capture-m5-close.mjs` (new, re-runnable) captures 12 cells (1280×1024,
1440×1024, 1920×1080 × light/dark × RU/EN) and eight surfaces per cell: sidebar,
toolbar, attribute bar, full page, settings modal, export modal, trash view,
command palette, plus a reduced-motion palette and a preview. Every crop is an
element rect at dpr 1 with the PNG width asserted, and it waits for the canvas
to show the W5 crop before the shot — the first attempt captured a stale
640×640 canvas because it did not wait, which is a capture bug, not a product
one. 98 PNG + `measurements.json` land in
`docs/design/baseline/2026-11-23-m5-close/` (git-ignored).

The "before" set is the 2026-11-22 M0 baseline (RU only; EN did not exist
pre-16.0). `%TEMP%\m5-close-diff.py` produced 36 side-by-side and 36 delta-heat
PNG (`m5c-<surface>-<theme>-<width>-ba.png` / `-diff.png`).

### 3.2 Result per surface (RU; other theme same direction)

| Surface | Size before → after | Mean Δ | Pixels Δ>8 | Changed bbox |
|---|---|---:|---:|---|
| sidebar, light 1280 | 340×1024 → same | 17.46 | 23.9% | (20,24)–(338,1000) |
| sidebar, dark 1280 | same | 19.81 | 25.0% | (20,24)–(338,1000) |
| toolbar, light 1280 | 866×107 → **882×94** | 22.99 | 22.1% | full width |
| toolbar, light 1920 | 1250×63 → **1159×54** | 29.71 | 28.5% | full width |
| attribute bar, light 1280 | 866×166 → **882×126** | 15.23 | 22.3% | full |
| settings, light 1280 | 520×922 → **520×976** | 31.68 | 45.9% | full |
| export, light 1280 | 520×754 → **520×576** | 16.69 | 42.6% | full |
| trash, light 1280 | 340×1024 → same | 7.85 | 11.8% | (20,24)–(320,589) |

1440 and 1920 follow the same pattern (toolbar 1042×94 and 1159×54; attribute
bar 126 at all widths; settings 1032 at 1080; palette 700 at 1080).

### 3.3 Discrepancies found in the before/after review

| # | Surface | Observation | Status |
|---|---|---|---|
| D1 | sidebar | Structural, intended: 36px rows, kit filter bar, aspect-preserving thumbs, status dots, project actions on hover, 11px trash badge. Copy differs because the 2026-11-22 shot is the real project (46 images) and this matrix is the isolated 501-image instance — structural comparison only. | redesign, expected |
| D2 | toolbar | 107→94px tall, 866→882 wide at 1280 (content-sized kit buttons, 28/32/36 tiers); emoji → sprite; primary is a flat accent fill; kbd hints are 11px (1920 RU 1158→1159). | intended + M5 fix |
| D3 | attribute bar | 166→126px (40px shorter); emoji icons → sprite; section labels 11px uppercase. In EN the option labels (`авто`, `аудит`, `скелет`, `вектор`, `трекинг`, `с предыдущим`, `интерполяция`, `из похожего`, `размытие`, `версии`, `валидация`, `ко всем`, `выдели рамку`) stay Russian, while `blur mode` / `snapshot` are Latin in RU. | W4 string work (open P2) |
| D4 | settings | 520×922 → 520×976 (1032 at 1080); the line clipped under the header (defect #11) is gone; header/body/footer, body owns the 1866px scroll. Long paths still break mid-word below the fold; the model "Скачать" button is still Russian in EN. | fixed / W4 remainder |
| D5 | export | 520×754 → 520×576; bordered card list → flat native radio rows; full content and footer fit at 1280. | intended |
| D6 | trash | RU label truncates: the text span has 127px for 170px of content at the 340px sidebar; EN ("TRASH CONTENTS") fits. In EN, the count line ("2 изображения в корзине"), "Очистить всё" and the row meta "28 дн." stay Russian. Row title is 108px because the 50px actions slot and 45px days meta are reserved. | label + copy = W4 (open P2); title = accepted trade-off (no hover reflow) |
| D7 | palette | 600×666 at 1024, 600×700 at 1080; `animation: none`, radius 14px, `blur(20px) saturate(1.8)` in every cell. EN still has Russian command rows. | intended / W4 (open P2) |
| D8 | preview | 760×503, image box 726×391, 16:9 content 694×391 from `/display?w=1200` (natural 1200×675). | W5 confirmed |
| D9 | kit text | Badge and kbd were 10px in the first pass; now 11px, probe returns no text below the floor. | M5 fix |
| D10 | method | First capture pass shot a stale 640×640 canvas (no readiness wait). The script now waits for the cropped viewport; not a product defect. | method note |
| D11 | rows | 36px shipped vs the 32px target (density freeze tied to `ROW_H`). | documented freeze |

Measured facts folded back into `DESIGN.md`: toolbar 882×94 / 1042×94 /
1159×54 (1048 EN at 1920), attribute bar 126 with an untagged image (157 with
wrapped chips), export 520×576, palette 600×666/700, preview 760×503 with a
726×391 image box, trash title 108px and the action-slot trade-off, the 11px
floor and the no-gradient primary rule. `motion-spec.md` records that the close
added no motion and carries the M5 performance run.

---

## 4. Keyboard, reduced motion, console, network

| Check | Measurement |
|---|---|
| Ctrl+K | palette open, focus `commandInput`; Esc closes (`#commandPaletteModal.open` gone) |
| Settings trigger | real click on `#settingsBtn`, Esc closes, focus returns to `settingsBtn` at +70ms |
| Export | Esc closes the modal (opened through `openExportModal`, the toolbar control is a menu anchor) |
| Reduced motion | palette `animation: none`, `transform: none`, `opacity: 1`; drag e2e P1-4 travel 0.00px |
| Console | 0 errors, 0 warnings during the full 12-cell capture |
| Network | 0 failed requests, 0 responses ≥ 400 |

---

## 5. Open P2 (carried, not hidden)

| # | Item | Owner |
|---|---|---|
| 1 | RU trash section label truncates at 340px (127px available / 170px needed); EN fits. Needs a shorter key or a header layout change. | W4 batch 2 |
| 2 | EN still shows Russian in several legacy controls: the attribute-bar option labels, the settings "Скачать" button, palette command rows, the trash count line and "Очистить всё"/"28 дн." (`js/main.js`, `js/command_palette.js`, `index.html`). | W4 batch 2 |
| 3 | Attribute bar `blur mode` / `snapshot` are Latin in RU. | W4 batch 2 |
| 4 | Legacy changelog entries (pre-V16) are RU-only; the V16 entry is bilingual. | W4 batch 2 / M6 |
| 5 | Trash row title measures 108px (50px actions slot + 45px days meta). Full name stays in tooltip/aria; collapsing the slot on hover would reflow the title. | design decision, post-16.0 |
| 6 | Toast entry is a keyframe, not a transition (`components.css:704`); only matters if toasts ever stack. | post-16.0 |
| 7 | Reduced-motion view swap is instant (spec says instant; the craft standard would keep an 80ms fade). | post-16.0 |
| 8 | `::view-transition` feel checked for correctness only, not judged as motion. | post-16.0 |
| 9 | A physical touch device is still the honest last check for the 220ms hold. | manual QA |
| 10 | 28 legacy modals and 80 unique inline `<svg>` blocks remain (plan non-goal / per-screen work). | later screens |
| 11 | `meta-description` missing; SEO 80, outside 16.0. | owner decision |

---

## 6. Risks for M6

- **The release DoD is not met by M5.** `check_i18n.py` is still at 309 legacy
  lines and `cyrillic_html` at 162; the plan's §0 wants 0 before release.
  Closing M5 must not be read as "16.0 is done".
- **The restore has a 3s fallback.** If a filter hides the restored row, the
  selection is applied after the list load without the row check. If that path
  ever selects a missing image, the failure is `selectImage`'s, not the
  observer's; the new e2e covers the normal path only.
- **The 11px change is 1px wider in the toolbar** at 1920 RU (1158→1159) and
  adds a glyph-size change to every badge. Any pixel gate written against the
  old toolbar width must use the M5 set as "before".
- **Lighthouse is blind to gradients.** The 2.02:1 primary was not a Lighthouse
  failure; the token contrast test is the guard. Do not remove it as
  "redundant with a11y 100".
- **`src="data:,"` must stay.** Reverting to `src=""` reintroduces a request to
  the page URL and the broken-image audit.
- **Performance numbers need their cadence.** Quote the idle row beside the
  result; 16.7ms is a display budget, not a code constant.
- **`test_icon_contract.py` resolves symbol ids statically.** Adding a `<use>`
  for a runtime-injected symbol fails it; add the symbol to the sprite.

---

## 7. Decisions

1. **M5 is closed against its own scope, not against W4.** The plan's M5 row is
   "remaining screens, W7 icons, polish"; the remaining screens were W2b's
   (closed) and the 28 modals are a documented non-goal. W4 batch 2 belongs to
   the i18n workstream and stays the M6 blocker, named in the plan row.
2. **The restore waits for the row, not for a timer.** The row only exists after
   `loadImages()` replaced `allImages`, which is exactly when `selectImage()` can
   read `original_*`. A fixed delay would race the network; the row is the state
   that matters.
3. **The pipeline gradient is deleted, not darkened.** A "readable" gradient
   still puts the label on two different backgrounds and contradicts DESIGN §3;
   the kit already has a primary tier with a measured fill.
4. **The trash action slot stays reserved.** Collapsing it would give the title
   158px at rest but reflow it to 108px on hover; a reading surface that shifts
   under the pointer is worse than a name that stays truncated behind a tooltip.
5. **`raw_hex_css` is not baselined up for a comment.** The success hex moved
   from code to prose; the fix was to stop quoting it.

---

## 8. Audit follow-up (2026-11-23, earlier pass)

Independent M5 audit: **PASS with remarks, no P0.** The four P1 findings and
what closed them:

| Finding | Cause | Fix | Evidence |
|---|---|---|---|
| P1-1 report claimed a matrix the folder did not contain | the first pass captured main 1920 light but not dark, and EN only at 1440 | `tests/e2e/capture-m5.mjs` adds the missing cells; §3 lists only cells that exist | 14 PNG in `2026-11-23-m5/` |
| P1-2 changelog lines were RU-only | `renderVersions()` always read `v.changes` | V16.0.0 entry gets `changesEn`; `changesFor(entry, lang)` picks the locale and falls back to RU for legacy entries | `tests/js/changelog.test.mjs`; browser probe |
| P1-3 play/pause tooltip stayed one verb behind | `setMediaIcon()` wrote the icon and aria-label but not `data-tooltip`/`data-i18n-tooltip` | one `applyLabel()` writes name + tooltip + both i18n keys in the same call | `tests/js/icons.test.mjs` |
| P1-4 touch scenario could hang the run | `send()` had no deadline | 20s per-CDP-call deadline, 10s fetch timeout | `E2E_CALL_TIMEOUT_MS=1` fails all with the method name |

The audit's closing remark was that M5 stayed open on W4; this pass separates
the two scopes explicitly instead of leaving the milestone in limbo.

---

## 9. What is deliberately not done

| Item | Why | Owner |
|---|---|---|
| 28 legacy modals (tracks, video, logs, guide, versions, webhooks, users, profile, …) | Plan non-goal: "Rewriting all 38 modals. Migrate the top 10." Two were touched only for their dialog name. | later |
| Long tail of unique inline `<svg>` blocks (80 distinct) | Per-screen migration work, not a sprite pass. | screen migrations |
| W4 batch 2 — `cyrillic_html` 162, `main.js` 309 Russian lines, changelog categories | Separate workstream and the M6 release blocker. | W4 |
| Toast keyframes, reduced-motion view-swap fade, `::view-transition` feel | motion-spec mandates the current reduced-motion behaviour; toasts do not stack yet. | post-16.0 |
| Physical touch device | Protocol-level `Input.dispatchTouchEvent` passes; palm rejection needs hardware. | manual QA |
| `meta-description` | Outside 16.0, no workstream owns the shell. | owner decision |
| Version bump, changelog block, README, tag | M6 release checklist. | M6 |
