# Milestone M1 — W1 design foundation

**Status:** closed — M1 gate passed (2026-11-22).
**Workstream:** `docs/16.0.0-plan.md` §2, milestone §9 / M1.
**Branch:** `V16-Beta`. **Commits:** `057ef43` (foundation), `ec39edc`
(radius pass), `a30e09e` (typography evidence), `6ce9981` (press duration),
plus the close-out commit that carries this report.

M1 is W1: tokens, self-hosted type, removal of the global hover bounce, calm
elevation, the radius pass and a first `!important` cut. The gate in
`docs/16.0.0-plan.md` §9 is `test_design_tokens` plus a screenshot review.
Both ran in this pass; the wider AGENTS.md §7 gates were run as well and are
recorded below, including the one that is red for a pre-existing reason.

---

## 1. What M1 delivered

| W1 task | Result | Evidence |
|---|---|---|
| 1. Token layer (`:root` + dark) | 3 surface levels, 3 text levels, separator, 2 fill levels, `--space-1…10`, `--control-sm/md/lg`, `--toolbar`, `--statusbar`, `--radius-xs/md/lg/xl`, `--elev-1/2/3`, `--font-11…28`; legacy names alias the new ones | `style.css`, `tests/test_design_tokens.py` |
| 2. Typography | `fonts/InterVariable.woff2` self-hosted, `font-display: swap`, preload; chrome base 13px; document surfaces 15px | §5, `test_inter_is_self_hosted_and_preloaded` |
| 3. Global hover bounce removed | No global `button:hover` transform; per-tier states (primary / secondary / ghost / icon / row / card) | `style.css`, screenshots §3 |
| 4. Calm elevation | Six legacy shadow names alias `--elev-1/2/3`; no component declares a new shadow | token test, `table[--elev-*]` |
| 5. Radius pass | 16→14 cards/sheets/modals; 8→6 rows, inputs and attribute controls | `test_w1_surface_controls_use_compact_radius`, `test_w1_attribute_bar_card_uses_sheet_radius` |
| 6. Kill `!important` | 110 → 78 declarations (−32); one inline style removed from `index.html` (328 → 327) | ratchet §4 |

Code changes beyond the token block: `CachedStaticFiles` mounts `/fonts` with
`Cache-Control: public, max-age=86400`; the pipeline button lost its inline
gradient (same computed gradient now comes from CSS); the attribute-bar card,
inputs and buttons took `--radius-lg` / `--radius-sm`.

---

## 2. Gates — commands and output

Environment: `C:\Program Files\Python313\python.exe` (the project dependencies
live there; the global `python` is 3.15 and has none). Run from the repo root.

```
$ python -m pytest -q tests/test_design_tokens.py tests/test_ui_rules.py tests/test_i18n_contract.py tests/test_reduced_motion.py -p no:cacheprovider
..............                                                           [100%]
14 passed in 5.98s
```

```
$ python -m pytest -q -m "not slow and not ml" -p no:cacheprovider
... (430 passed, 3 skipped)
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
430 passed, 3 skipped in 62.66s (0:01:02)
```

The M0 baseline recorded 426 passed / 3 skipped; the +4 are the W1 token and
radius tests. The same three environment skips as M0.

```
$ python -m ruff check .
All checks passed!
ruff exit=0
```

`ruff` is a `requirements-dev.txt` dependency; it was missing from this
interpreter and was installed from that declaration (no new dependency).

```
$ npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
tsc exit=0
```

```
$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                  510       510       0
inline_css             327       327       0
important_css           78        78       0
patch_tags             267       267       0
raw_hex_css             81        81       0
cyrillic_html          310       310       0
window_globals         517       517       0
main_js_lines        12473     12473       0

OK: no UI debt regression.
```

```
$ python scripts/check_i18n.py
Found 46 untranslated Russian line(s) outside the baseline:
  ... (46 lines)
Legacy baseline: 275 line(s).
i18n exit=1
```

**This failure is pre-existing and not owned by M1.** `js/main.js` and
`scripts/i18n_baseline.json` are unchanged since `bcf19e0`
(`git diff --stat bcf19e0 HEAD -- js/main.js scripts/i18n_baseline.json`
is empty), so the check produced the same result before W1 started. Running
`--write-baseline` would raise legacy debt from 275 to 321 and is forbidden by
AGENTS.md §9. W4 (M3) owns it; it is listed as an open item, not as an M1 gate.

`ruff check style.css` is still not a valid gate: ruff parses every path as
Python. CSS is covered by `test_design_tokens.py` and the ratchet.

---

## 3. Screenshots — before (M0) / after (W1)

Method. Chrome DevTools MCP, viewport set **only** with
`emulate({viewport: "1280x1024x1" | "1920x1080x1"})`; `resize_page` would have
produced dpr 1.25. Each state was captured as a viewport PNG, every surface
rect measured in the same state with `getBoundingClientRect`, and
`%TEMP%\pdb-m1\crop_m1.py` cropped the exact rect (M0 method). The cropper
rejects out-of-bounds and visually uniform crops.

**41 PNG** in `docs/design/baseline/2026-11-22-w1/` (git-ignored, local):
8 surfaces × 2 themes × 2 widths, four full-page PNGs, RU + EN full pages,
guide, version history, focus. `radius-fix/` keeps 4 post-audit PNGs.

New in this close-out pass: `verify/` holds two fresh 1280 PNGs of the current
build, `verify/diff/` the 20 M0↔W1 diffs, and `verify/lh-light/` a Lighthouse
snapshot. The numbers below come from `%TEMP%\opencode\m1_compare.py`
(perceptual diff, threshold 8/255) and PIL region diffs.

### 3.1 Metric table

`Changed >8` is the share of pixels whose channel delta exceeds 8/255.
Where sizes differ, both images were cropped to the common top-left region.

| Pair | M0 size → W1 size | changed >8 | Peak delta |
|---|---|---:|---:|
| sidebar light 1280 / 1920 | 340×1024 / 340×1080, unchanged | 27.3% / 26.8% | 226 |
| sidebar dark 1280 / 1920 | unchanged | 28.1% / 27.6% | 245 |
| toolbar light 1280 | 866×107 → 876×104 | 12.2% | 225 |
| toolbar light 1920 | 1250×63 → 1205×62 | 14.4% | 225 |
| toolbar dark 1280 / 1920 | as above | 17.3% / 19.6% | 230 |
| attribute bar light 1280 | 866×166 → 876×161 | 18.4% | 226 |
| attribute bar light 1920 | 900×166 → 900×161 | 16.5% | 226 |
| attribute bar dark 1280 / 1920 | as above | 20.0% / 18.2% | 222 |
| settings modal light 1280 / 1920 | 520×922 / 520×972, unchanged | 24.3% / 24.5% | 226 |
| settings modal dark 1280 / 1920 | 520×921 → 520×922 / 520×972 | 23.9% / 25.7% | 227 |
| full page light 1280 / 1920 | 1280×1024 / 1920×1080 | 17.1% / 10.8% | 226 |
| full page dark 1280 / 1920 | same | 15.6% / 9.5% | 245 |

### 3.2 Discrepancies, surface by surface

1. **Sidebar — 27–28% is capture state, not design.** The M0 crop was taken
   with `.sidebar-body` scrolled ~56 px: the `ПРОЕКТЫ` header is out of view
   and 12 image rows are visible. The W1 crop is at `scrollTop 0` (header
   visible at y=140) with row 3 hovered, so 11 rows are visible. Row
   typography, thumbnail size, radius and hover treatment are then identical;
   the residual is text anti-aliasing. `verify/zoom-rows-{m0,w1}.png` shows
   the two row stacks side by side.
2. **Toolbar — density, not restyling.** Height 107→104 at 1280 and 63→62 at
   1920 (`.btn` min-height 40→36, padding 10/20→8/18, icon buttons 40→36).
   At 1920 the crop is 45 px narrower (1250→1205) for the same reason.
   Buttons lose hover lift and shadow growth; the primary keeps the same
   accent→success gradient (moved from an inline style to CSS). The 1280 crop
   grows 866→876, but this is **capture state, not a fix**: with an image
   selected the current build still measures `.main` `clientWidth 930` vs
   `offsetWidth 940` and a toolbar of 865.6 px, i.e. the 10 px scrollbar shift
   (M0 defect #8) is still present. The W1 crop was taken in a state where the
   scrollbar did not reserve width. W2 owns the fix (`scrollbar-gutter:
   stable`).
3. **Attribute bar — 5 px shorter and 6 px radii.** 166→161 tall; inputs,
   `.attr-btn`, `.beh-btn`, `.sort-menu button` and the card itself moved to
   6 px / 14 px. Content is 3 px higher (card top 841→838). Emoji icons and
   mixed RU/EN labels (`blur mode`, `snapshot`) are untouched — W7/W4 own them,
   so this surface is not visually finished by M1.
4. **Settings modal — not comparable 1:1.** The M0 crop is scrolled to the
   FFmpeg block; the W1 crop is at the top of the sheet. That scroll offset,
   not a design change, accounts for most of the 24–26%. What is comparable:
   520 px width, 14 px radius, 36 px actions in both; W1 shows the segmented
   track at 6 px with an `--elev-1` thumb, and section rhythm from the new
   type base. The M0 "first line clipped under the header" (defect #11) is
   visible only because that crop is scrolled; it is not re-tested here.
5. **Full page — the sum of the above.** Toolbar and attribute bar deltas plus
   the sidebar capture state. The canvas itself is unchanged: 0.65% of its
   pixels differ, i.e. anti-aliasing only.
6. **New W1 surfaces have no M0 pair.** Sort menu, tooltip, segmented,
   project modal, guide, version history and focus were captured for the first
   time in W1. They are evidence that `--elev-2`, `--elev-1` and the 12 px
   tooltip render in both themes, but they are not a before/after comparison.
7. **Not re-captured, no claim.** Export modal and trash view exist only in
   M0. W1 did not restyle them beyond inherited tokens, so no delta is
   asserted.
8. **Current build matches the stored evidence.** Two fresh 1280 PNGs of HEAD
   (light and dark, image selected, row 3 hovered, `scrollTop 0`) differ from
   the W1 evidence by **1.57% (light) / 1.63% (dark)**; by region: canvas
   0.65%, toolbar 1.7%, attribute bar 1.6%, sidebar 3.3%. The residual is text
   anti-aliasing in the sidebar after the reload, not layout. Artifact:
   `verify/full-*-1280-evidence-diff.png`.

No surface is pixel-identical across 1280 and 1920, so every surface was
captured at both widths; the "fixed width → one shot" shortcut was not used.

### 3.3 Typography audit

Measured with `getComputedStyle` in the live app, 1280×1024, RU. **Before** =
`git show bcf19e0:style.css` declarations × root 16 px (`body` was
`1.0625rem` = 17 px). **After** = current computed value.

| Element | Selector | Before | After |
|---|---|---:|---:|
| Body base | `body` | 17.00 | **13.00** |
| Sidebar row | `.img-row` | 14.00 | 14.00 |
| Toolbar label | `.toolbar .btn` | 14.00 | 14.00 |
| Attribute label | `.attr-label` | 11.00 | 11.00 |
| Attribute input | `.attr-input` | 13.00 | 13.00 |
| Settings body | `#settingsModal .form-row` | 14.00 | 14.00 |
| Project input | `#projectModal .modal-input` | 15.00 | 15.00 |
| Modal title | `.modal h2` | 17.00 | 17.00 |
| Guide body | `.guide-step p` | 13.00 | **15.00** |
| Version history | `.version-changes` | 13.00 | **15.00** |
| Toast / status | `#status` | 13.00 | 13.00 |
| Tooltip | `#global-tooltip` | 12.00 | 12.00 |
| Segmented | `.segmented button` | 13.00 | 13.00 |

The only component rows that moved are the two document surfaces (13→15).
Another measured element: `.section-label` is 12 px uppercase (above the 11 px
floor), and `.brand p` is 12 px.

---

## 4. Build verification (browser, HEAD)

After a cache-busting reload at 1280×1024, dpr 1:

| Check | Result |
|---|---|
| Inter loaded | `document.fonts.status = loaded`, `check('13px "Inter Variable"') = true` |
| Root / body | `html 16px`, `body 13px`, family resolves to `"Inter Variable"` |
| Icons / fields | `.icon-btn` 32×32 radius 6; `.img-action` 26 radius 6; `.segmented` 32 radius 6, thumb `--elev-1`; modal 520 wide, radius 14, `--elev-3` |
| Motion tokens | `--dur-instant 80ms`, `--dur-fast 120ms`, `--dur-normal 180ms`, `--dur-lift 240ms`, `--dur-slow 320ms` |
| Selection / layout | `.main` `clientWidth 930` vs `offsetWidth 940` with an image selected; toolbar 865.6 px → the 10 px scrollbar shift (M0 #8) is **still open** |
| Section header | `ПРОЕКТЫ` visible at `scrollTop 0` |
| Reduced motion | `matchMedia(...).matches = true`; modal `modalFadeIn` 120 ms, `transform: none`, final `opacity 1`, `display: flex` |
| Focus ring | solid 2 px accent ring, 2 px offset; dark colour `.7` alpha; screenshot `focus-light-1280.png` (re-captured after the ring fix) |
| Console | 4 messages, all M0 baseline (13 form-label issues, 10 password-in-form notices, 2 id/name issues, 1 app log); **0 JS errors, 0 CSP violations** |
| Lighthouse snapshot (light) | Accessibility **94**; `color-contrast` **4 nodes**, `aria-prohibited-attr` 1, `label-content-name-mismatch` 2 — unchanged M0 defects, see §7 |

Focus-ring values are reported as `1.6px` by `getComputedStyle` in this Chrome
profile because the MCP window renders at an 0.8 page-zoom factor; the CSS
rule is `2px`/`2px`, and the relative change (3→2) was verified after reload.

---

## 5. Motion tokens vs spec

| Token | Spec | Code | Verdict |
|---|---|---|---|
| `--dur-instant` | 80 ms | 80 ms | match |
| `--dur-fast` | 120 ms | 120 ms | match |
| `--dur-normal` | 180 ms | 180 ms | match |
| `--dur-lift` | 240 ms | 240 ms | match |
| `--dur-slow` | 320 ms | 320 ms | match |
| `--dur-story` | 480 ms | 480 ms | match, reserved for W3 |
| `--ease-out/in/standard/emphasized/spring` | spec curves | identical | match |

Two code deviations were fixed during W1 and stay fixed:

| Where | Was | Now |
|---|---|---|
| `.modal-backdrop.open .modal` | `--dur-slow`, scale .94 + 6 px translate | `--dur-normal`, scale .98, no translate |
| `#global-tooltip` | −4 px + `scale(.96)`, 120 ms out | 2 px rise, no scale, 120 ms in, 0 ms out |

The tooltip's dark shadow now uses `--elev-2` like light instead of a literal
value. Documented in `motion-spec.md` §1–§2.

---

## 6. Font caching

Chosen: a separate mount with a one-day public cache, no CSP change.

```
GET /fonts/InterVariable.woff2 → 200 · font/woff2 · Cache-Control: public, max-age=86400 · 352240 B
GET /style.css                 → 200 · no-cache
```

`security.py` CSP is `font-src 'self' data:`, so cache headers do not interact
with it. Styles and JS stay `no-cache`; only the binary is cached. A face
update must rename the file or add `?v=`.

---

## 7. Docs, debt and the baseline

Updated in this close-out pass, by fact:

| File | Change |
|---|---|
| `docs/design/DESIGN.md` | §5 sidebar is 340 px (300 ≤1100, 260 ≤880, single column ≤720), not 320/1440/1200/900; toolbar wraps to 62 px at 1920 and 104 px at 1280 and `--toolbar` is the one-row height; §6 row 32 px is a target, legacy is 36 px and must move with `ROW_H`; intro states that un-reached targets say so |
| `docs/design/motion-spec.md` | §1 use column corrected (tooltip is `--dur-fast`, modal `--dur-normal`, `--dur-lift` is sheet/drag/save, `--dur-slow` is theme/progress); §2 focus is an instant ring (outline offset is not reliably animatable); unbuilt Toast/reflow/row-delete rows are marked for token mapping; segmented/switch marked W2 |
| `AGENTS.md` §9 | debt table corrected to the measured values: inline styles 327, `!important` 78 |
| `style.css` | standard focus ring 3 px → **2 px** (offset stays 2 px), matching AGENTS.md §4.3 and DESIGN.md §7; radio rule aligned too |

Debt does not increase; the ratchet is green at 0 delta. The baseline JSON
was already lowered in `ec39edc` (`important_css` 110→78, `inline_css`
328→327), so **no baseline rewrite was needed in this pass**. If a future
pass removes more debt, regenerate with `--write-baseline` in the same commit.

---

## 8. P2 leftovers (not M1 blockers)

1. **Contrast is still red.** Lighthouse light: 4 `color-contrast` nodes
   (`create by Xulkvan` 3.07, `.proj-name` 4.06, `.proj-count` 4.00,
   selected `.img-name` 4.06). The baseline report assigned this to W1, but W1
   delivered tokens, not consumer colours. **Decision needed before M2:** the
   acceptance in `baseline-report-2026-11-22.md` is unmet; the natural owner is
   W2 (sidebar/toolbar migration). Treat it as an open P1 for M2 planning.
2. Literal durations outside tokens: `.img-action` 0.2 s (also a layout
   animation on hover), tour `transition: all 400ms` (two rules),
   `.vp-controls` opacity 0.2 s, `.temp-pw` filter 0.2 s. W3 owns the
   `transition: all` pass.
3. `#status` is the legacy status pill, not the spec Toast; its 120/240 ms
   pair stays until `toast.js` exists (W2).
4. `--dur-story` is declared and unused until W3.
5. Inter ships unsubsetted (352 KB, one file). Acceptable for a self-hosted
   desktop app with a one-day cache.
6. Inside `.modal p`, `.form-hint` resolves to 14 px because `.modal p` wins by
   specificity. The W2 field primitive must set 12 px hints explicitly.
7. The attribute-bar crop is the full-width `#attrBar` wrapper (same selector
   as M0); the visible card is 560 px, so the crop contains whitespace.
8. `check_i18n.py` is red with 46 pre-existing lines outside its baseline
   (§2). It must not be "fixed" by regenerating the baseline; W4 translates
   the lines and lowers the baseline.
9. `aria-prohibited-attr` (`#saveIndicator` span) and both
   `label-content-name-mismatch` nodes remain; W2 owns the toolbar/version
   badge.
10. The legacy segmented control swaps state in place and the switch only
    tints its track; matched-geometry and the thumb are W2 components.
11. M0 defect #8 (10 px scrollbar shift on selection) is still present:
    `.main` `clientWidth 930` vs `offsetWidth 940`, toolbar 865.6 px. W2 owns
    it. It is visible in the M0↔W1 toolbar width only because those crops were
    taken in different scrollbar states.

---

## 9. Risks for M2 (primitives and screens)

- **Row height.** `.img-row` is 36 px; DESIGN's 32 px is a target. `ROW_H`
  lives in `js/main.js`; a CSS-only change breaks virtual-scroll hit-testing.
- **Screenshot environment.** The MCP window is OS-scaled at 125%; verify
  `outerWidth ≥` emulated width before capture, and never mix `resize_page`
  with `emulate`.
- **Modal growth.** Settings height is viewport-dependent (922 px at 1024 tall,
  972 px at 1080) and its content scroll position changes between captures.
  Record the state or the diff measures content, not design.
- **Attribute bar below the fold at 900 px.** Still M0 defect #7; W1 did not
  change the vertical stack. W2's attribute-bar migration owns it.
- **Type scale consumers.** `--font-*`, `--space-*`, `--control-*` are declared
  and test-guarded, but legacy components still use rem/px. W2 must migrate,
  not duplicate.
- **Contrast ownership.** See P2 #1; settle the owner before the W2 gate so a
  red Lighthouse is not carried silently into M2.
- **Spec drift.** New components must use token names, not hand-written
  milliseconds.

---

## 10. Deviations (explicit)

1. **`resize_page` was used once in the implementation pass**, to repair a
   collapsed MCP window (160×28 CSS). All viewport sizing was done with
   `emulate({viewport: …x1})`; no screenshot is taken at a `resize_page` size.
2. **`ruff … style.css` is invalid.** Ruff parses CSS as Python. Supported
   gate: `ruff check .` (exit 0), plus the token test and the ratchet.
3. **Motion spec was edited** because the interaction table contradicted its
   own token table (90/150 ms vs 80/180 ms); token names replaced the numbers.
4. **No 1920 shortcuts.** All surfaces were captured at both widths; a PIL
   diff proves none are pixel-identical across widths.
5. **Settings shots were re-taken with `window.setThemeMode()`** so the theme
   segment matches the captured theme.
6. **Sidebar and settings M0 crops carry scroll state** (§3.2 items 1 and 4).
   The pixel percentages for those two surfaces are therefore not a pure
   design delta; the listed visual deltas are read from the pairs, not from the
   percentage alone.
7. **The focus-ring width was corrected in this pass** (3→2 px). The stored
   `focus-light-1280.png` was re-captured, so the evidence matches HEAD.
8. **`check_i18n.py` is red in the repository baseline** and was not touched;
   see §2 and P2 #8.

---

## 11. Close-out table

| Item | Gate | Evidence | Remaining |
|---|---|---|---|
| Tokens, light + dark | `test_design_tokens.py` (5 tests) | 14 passed total; ratchet 0 delta | consumers still use rem/px (W2) |
| Type: Inter, 13 px base | `test_inter_is_self_hosted_and_preloaded` | `fonts.status=loaded`, body 13 px | 352 KB unsubsetted (P2) |
| Hover / tiers / elevation | screenshot review | M0↔W1 toolbar, sidebar, attr-bar pairs; computed `transform: none` | `.img-action` layout hover (W3) |
| Radius pass | 2 radius tests + screenshots | attr bar 161 px tall, 6/14 px radii | legacy screens not migrated |
| `!important` cut | ratchet | 110 → 78, delta 0 | 78 remain (target 0) |
| Focus ring | AGENTS §4.3 | 2 px/2 px in CSS, re-captured screenshot | none |
| Scrollbar shift (M0 #8) | browser measurement | `.main` 930/940, toolbar 865.6 px | W2 (`scrollbar-gutter: stable`) |
| Full fast suite | `pytest -q -m "not slow and not ml"` | 430 passed, 3 skipped | none |
| Lint / types | `ruff check .`, `typecheck:features` | exit 0 / exit 0 | none |
| i18n | `check_i18n.py` | exit 1, 46 pre-existing lines | W4 (M3) |
| Contrast | Lighthouse snapshot | 94, 4 contrast nodes | W2 owner decision (§8) |

## 12. Evidence index

| Artifact | Path |
|---|---|
| Surface matrix (41 PNG) | `docs/design/baseline/2026-11-22-w1/` (git-ignored) |
| Post-audit radius PNG (4) | `docs/design/baseline/2026-11-22-w1/radius-fix/` |
| M0↔W1 diffs (20) | `docs/design/baseline/2026-11-22-w1/diff/` |
| Current-build proof + diffs | `docs/design/baseline/2026-11-22-w1/verify/` |
| Lighthouse snapshot (light) | `docs/design/baseline/2026-11-22-w1/verify/lh-light/report.{json,html}` |
| M0 evidence | `docs/design/baseline/2026-11-22/` |
| Diff tool | `%TEMP%\opencode\m1_compare.py` |
