# Milestone M1 — W1 design foundation

**Status:** gate passed (W1 closed, acceptance completed).
**Date:** 2026-11-22. **Workstream:** `docs/16.0.0-plan.md` §2, gate §9 / M1.
**Branch:** `V16-Beta`. No commit made.

This pass closes the five acceptance gaps left after the W1 implementation:
screenshot coverage, a typography audit against the 13 / 15 / 17 scale, the
font cache decision, a token-vs-spec audit of motion, and the evidence bundle.

---

## 1. What this pass added

| Item | Result |
|---|---|
| Surface screenshots (task 1) | 8 surfaces × 2 themes × 2 widths, measured-rect crops; plus full-page light/dark/EN |
| Typography audit (task 2) | Before/after table for 15 components plus the body base; document surfaces promoted 13→15px |
| Font caching (task 3) | Option (a): `/fonts` → `Cache-Control: public, max-age=86400` |
| Motion tokens (task 4) | Token table verified; 2 code deviations fixed; spec table normalised to token names |
| Verification (task 5) | Gates re-run, browser checks repeated, this report |

Code changes in this pass (`style.css`, `app.py`, `docs/design/*`):

1. Modal enter: `--dur-slow` (320 ms) → `--dur-normal` (180 ms), scale 0.94 +
   translate → scale 0.98, no translate (motion-spec §2).
2. Tooltip enter: `translateY(-4px) scale(.96)` → `translateY(2px)`; close is now
   instant (0 ms) per spec; the dark theme no longer overrides the tooltip
   shadow with a literal value — it uses `--elev-2` like light.
3. Document text: `.guide-step p` and `.version-changes` → `var(--font-15)`
   (screenshots below).
4. Fonts served by a dedicated `CachedStaticFiles` mount.
5. Post-audit radius completion: `.attr-input`, `.attr-btn`, `.beh-btn` and
   `.sort-menu button` → `var(--radius-sm)` (6px); `.attr-bar` →
   `var(--radius-lg)` (14px). Regression tests:
   `test_w1_surface_controls_use_compact_radius` and
   `test_w1_attribute_bar_card_uses_sheet_radius`.

---

## 2. Screenshot matrix

Method: Chrome DevTools MCP, viewport set **only** with
`emulate({viewport: "1280x1024x1" | "1920x1080x1"})`. Each state was captured as a
viewport PNG, every surface rect was measured in the same state with
`getBoundingClientRect`, and `%TEMP%\pdb-m1\crop_m1.py` cropped the exact rect
(the M0 method). The cropper rejects out-of-bounds and visually uniform crops.
All files are in `docs/design/baseline/2026-11-22-w1/` (directory is git-ignored,
as in M0).

| Surface | Selector | 1280 | 1920 | Notes |
|---|---|---|---|---|
| sidebar | `.sidebar` | 340×1024 | 340×1080 | third row hovered: tint + row actions visible |
| toolbar | `.toolbar` | 876×104 | 1205×62 | wraps at 1280, one row at 1920 |
| attribute bar | `#attrBar` | 876×161 | 900×161 | wrapper rect (same selector as M0); visible card 560 |
| sort menu | `#sortMenu` | 240×430 | 240×430 | crop + 24 px margin → 288×478, shows `--elev-2` shadow |
| tooltip | `#global-tooltip` | 89×32 | 89×32 | crop + 28 px margin → 145×88, shows `--elev-2` shadow |
| settings modal | `#settingsModal .modal` | 520×922 | 520×972 | both themes |
| segmented | `#settingsModal .segmented` | 223×32 | 223×32 | active thumb on `--elev-1`; theme segment in sync |
| project modal | `#projectModal .modal` | 520×394 | 520×394 | both themes |
| full page (RU) | viewport | 1280×1024 | 1920×1080 | `full-<theme>-<width>.png` |
| full page (EN) | viewport | 1280×1024 | — | `full-<theme>-1280-en.png` |
| guide (document) | `#guideModal .modal` | 640×922 | — | extra evidence for task 2 |
| version history | `#versionsModal .modal` | 549×903 | — | extra evidence for task 2 |
| focus ring | viewport | 1280×1024 | — | `focus-light-1280.png` |

Files: `<surface>-<theme>-<width>.png` (32), `full-{light,dark}-{1280,1920}.png`,
`full-{light,dark}-1280-en.png`, `guide-modal-light-1280.png`,
`version-history-light-1280.png`, `focus-light-1280.png` — **41 PNG**.
Post-audit radius evidence is kept separately in `radius-fix/`
(`attribute-bar-{light,dark}-1280-after.png`,
`sort-menu-{light,dark}-1280-after.png`) so the dated 41-file matrix above stays
reproducible.

No surface is pixel-identical between 1280 and 1920 (verified with a PIL
difference on all 8 pairs), so every surface was captured at both widths; the
"fixed width → one shot" shortcut was not used.

What the crops show, by eye:

- sidebar hover row: fill tint only, no lift, no shadow growth; row actions
  appear without shifting the neighbouring rows.
- toolbar: buttons are tint-only (computed `transform: none`, no shadow on
  hover); the primary keeps its accent→success identity and answers hover with a
  slightly brighter gradient, no travel.
- sort menu and tooltip: soft `--elev-2` shadow, visible in both themes; the dark
  tooltip is the inverse light surface with the same elevation token.
- segmented: the selected thumb reads as a raised surface on `--elev-1`.
- modals: 14 px radius, 6 px fields, 36 px action buttons, no clipped text at
  1280 in RU.

---

## 3. Typography audit (task 2)

Measured with `getComputedStyle` in the live app, 1280×1024, RU.
**Before** = `git show HEAD:style.css` declarations × root 16 px (`HEAD` has no
`html { font-size }` rule, so the root is the browser default 16 px; `body` was
`1.0625rem` = 17 px). **After** = current computed value.

| Element | Selector | Before | After | Change |
|---|---|---:|---:|---|
| Body base | `body` | 17.00 | **13.00** | base 17→13 |
| Sidebar row | `.img-row` | 14.00 | **14.00** | unchanged |
| Sidebar filename | `.img-name` | 14.00 | **14.00** | inherits row |
| Toolbar label | `.toolbar .btn` | 14.00 | **14.00** | unchanged |
| Attribute bar label | `.attr-label` | 11.00 | **11.00** | 11 px floor holds |
| Attribute input | `.attr-input` | 13.00 | **13.00** | unchanged |
| Settings body | `#settingsModal .form-row` | 14.00 | **14.00** | unchanged |
| Settings hint | `#settingsModal .form-hint` | 14.00 | **14.00** | inherits `.modal p` (14) |
| Project body | `#projectModal .form-hint` | 14.00 | **14.00** | inherits `.modal p` (14) |
| Project input | `#projectModal .modal-input` | 15.00 | **15.00** | unchanged |
| Modal title | `.modal h2` | 17.00 | **17.00** | `--font-17` kept |
| Guide body | `.guide-step p` | 13.00 | **15.00** | document +2 |
| Version history body | `.version-changes` | 13.00 | **15.00** | document +2 |
| Toast / status | `#status` | 13.00 | **13.00** | unchanged |
| Tooltip | `#global-tooltip` | 12.00 | **12.00** | DESIGN §6 tooltip = 12 |
| Segmented button | `.segmented button` | 13.00 | **13.00** | unchanged |

Conclusion: the W1 base change is `body` 17→13. The only component rows that
moved are the two document surfaces (guide, version history), 13→15. The
explicitly sized chrome rows were already 14/11/13/15/17/12 before W1 and did not
change; the earlier draft multiplied rem declarations by the old body size
(17 px) instead of the root (16 px), inflating every row by 6.25%. Modal titles
stay 17; no surface moved 15→13. `.icon-btn .badge` also moved 9→11 (the 11 px
floor), outside this table. Guide and version-history screenshots are included as
evidence; both fit without clipping at 1280.

Bodies at 15 px sit at ~65–70 characters in the 640 / 549 px modals; hint text
inside decision modals stays 14 px (`.modal p` specificity beats `.form-hint`),
which is consistent with the 13/15 scale but means `.form-hint`'s 12 px is not
reached inside `.modal p` — noted for W2 field primitives.

---

## 4. Font caching decision (task 3)

Chosen: **(a) a separate mount with a one-day public cache**, no CSP change.

```
GET /fonts/InterVariable.woff2
200 · font/woff2 · Cache-Control: public, max-age=86400 · 352240 B
GET /style.css
200 · no-cache
```

Why it is safe: `security.py` CSP is `font-src 'self' data:` — caching headers
do not interact with CSP, so no security file was touched. The font URL is
stable; a future face update must rename the file or add `?v=`. Styles and JS
stay `no-cache`, so behaviour changes are visible immediately; only the 352 KB
binary is cached.

---

## 5. Motion tokens vs spec (task 4)

`docs/design/motion-spec.md` §1 defines the values; the code now matches.

| Token | Spec | Code | Where it is used | Verdict |
|---|---|---|---|---|
| `--dur-instant` | 80 ms | 80 ms | primary press (`transition-duration`), 80 ms colour switch | match |
| `--dur-fast` | 120 ms | 120 ms | hover tints, icon press, tooltip open, focus colours (103 uses) | match |
| `--dur-normal` | 180 ms | 180 ms | menus, modal enter/exit, backdrop, bulk bar, dropdowns (21 uses) | match |
| `--dur-lift` | 240 ms | 240 ms | save indicator, status pill, box settle (3 uses) | match |
| `--dur-slow` | 320 ms | 320 ms | theme cross-fade, progress fills, box enter (6 uses) | match |
| `--dur-story` | 480 ms | 480 ms | reserved for first-run (W3) | match, unused |
| `--ease-out` | `cubic-bezier(0,0,.2,1)` | same | entries | match |
| `--ease-in` | `cubic-bezier(.4,0,1,1)` | same | exits | match |
| `--ease-standard` | `cubic-bezier(.25,.1,.25,1)` | same | colour/small state | match |
| `--ease-emphasized` | `cubic-bezier(.2,0,0,1)` | same | sheets/modals | match |
| `--ease-spring` | `cubic-bezier(.34,1.56,.64,1)` | same | drag/lid (W3) | match |

Deviations found and fixed in code:

| Where | Was | Now | Why |
|---|---|---|---|
| `.modal-backdrop.open .modal` | `--dur-slow` (320 ms), scale 0.94 + 6 px translate | `--dur-normal` (180 ms), scale 0.98, no translate | spec §2: modal = scale .98→1 + fade, 180 ms |
| `#global-tooltip` | `-4px` + `scale(.96)` in, 120 ms out | `2px` rise, no scale, entry 120 ms, close 0 ms | spec §2: "fade + 2 px rise, 0 ms close" |
| dark tooltip shadow | literal double shadow | `var(--elev-2)` | elevation must come from tokens in both themes |

Spec fix (explicit, diff): the interaction table contradicted the spec's own
token table (`90 ms` press, `150 ms` popover). It now names the tokens:

```diff
-| Press | `scale(.98)` | 90ms out, release 120ms |
+| Press | `scale(.98)` | 80ms out (`--dur-instant`), release 120ms (`--dur-fast`) |
-| Popover / menu | fade + `scale(.98→1)` from origin | 150ms out |
+| Popover / menu | fade + `scale(.98→1)` from origin | 180ms out (`--dur-normal`) |
-| Modal | scrim fade + `scale(.98→1)` | 180ms emphasized |
+| Modal | scrim fade + `scale(.98→1)` | 180ms emphasized (`--dur-normal`) |
```

---

## 6. Gates

Environment: project venv, Python 3.13.1 (the global `python` 3.15 has no
project dependencies). Run from the repository root.

```
$ python -m pytest -q tests/test_design_tokens.py tests/test_ui_rules.py tests/test_reduced_motion.py -p no:cacheprovider
.........                                                                [100%]
9 passed in 7.15s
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
$ ruff check app.py tests/ --quiet
ruff exit=0
```

`ruff check … style.css` is not a valid gate: ruff parses every path as Python
and fails on the first CSS rule. CSS is covered by `test_design_tokens.py` and
the ratchet. See deviations.

`js/main.js` is unchanged (12 473 lines); no file was added to `js/`.

---

## 7. Browser verification (task 5)

After a cache-busting reload at 1280×1024, dpr 1:

| Check | Result |
|---|---|
| Inter loaded | `document.fonts.status = loaded`, `check('13px "Inter Variable"') = true`, one `@font-face` loaded |
| Root / body type | `html 16px`, `body 13px`, family resolves to `"Inter Variable"` |
| Console | 4 messages, all from the M0 baseline (2 form `issue` groups, 1 DOM notice, 1 app log); **0 JS errors, 0 CSP violations** |
| CLS (first paint, PerformanceObserver, `hadRecentInput` filtered) | **0.008** (3 shifts, threshold 0.1) |
| Reduced motion | media matches; modal `animation: modalFadeIn` (opacity), `transform: none`, `transition-duration: 1e-06s`; final state complete |
| Focus ring | `Tab` → `rgba(10,132,255,.5) solid` ring with offset on an icon button; screenshot `focus-light-1280.png` |
| Font network | `200`, `font/woff2`, `public, max-age=86400` |

---

## 8. P2 leftovers (not W1)

1. Literal durations outside tokens: `.img-action` width/opacity 0.2 s (also a
   layout animation on hover), tour `transition: all 400ms` (two rules),
   `.vp-controls` opacity 0.2 s, `.temp-pw` filter 0.2 s. W3's `transition: all`
   pass owns these.
2. `#status` is the legacy status pill, not the spec Toast (W2 `toast.js`);
   its 120/240 ms pair stays until the component exists.
3. Focus ring has no 120 ms transition; browsers cannot interpolate
   `outline-offset` reliably, so the ring appears instantly. Revisit with the
   W2 focus primitive.
4. `--dur-story` is declared and unused until W3.
5. `Inter` ships unsubsetted (352 KB, one file). Acceptable for a self-hosted
   desktop app with a one-day cache; subset if cold-start weight matters.
6. Inside `.modal p`, `.form-hint` resolves to 14 px because `.modal p` wins by
   specificity. If 12 px hints are wanted, the W2 field primitive must set them
   explicitly.
7. The attribute-bar crop is the full-width `#attrBar` wrapper (same selector as
   M0); the visible card is 560 px wide, so the crop contains whitespace on the
   right. A tighter crop needs the inner card selector, which is not a named
   element yet.
8. Toast / list-reflow rows in `motion-spec.md` still name 200/150/220 ms
   because those components do not exist yet (W2 `toast.js`, W3 FLIP). Map them
   to `--dur-normal` / `--dur-fast` / `--dur-lift` when implemented.

---

## 9. Risks for M2 (primitives and screens)

- **Row height.** DESIGN says 32 px rows; the current row is 36 px and the
  virtual scroller's `ROW_H` constant lives in `js/main.js`. Changing the CSS
  height without `ROW_H` breaks hit-testing and scrolling. This must be one
  change in W2, not a CSS-only edit.
- **Screenshot environment.** The MCP browser is OS-scaled at 125%; a window
  collapsed to 160×28 CSS makes every capture tile/crop. Verify `outerWidth ≥`
  emulated width before capturing. Element screenshots and viewport screenshots
  both become unreliable otherwise.
- **Modal growth.** Settings height is viewport-dependent (922 px at 1024 tall,
  972 px at 1080). Screenshot comparisons must record the state (models loaded,
  theme segment) or they will diff on content rather than design.
- **Attribute bar below the fold at 900 px.** Still the M0 defect #7; the W1
  density pass did not change the vertical stack. W2's attribute-bar migration
  owns it.
- **Type scale consumers.** `--font-*`, `--space-*` and `--control-*` are
  declared and test-guarded but components still use rem/px. W2 must migrate,
  not duplicate.
- **Spec drift.** Motion numbers now come from tokens; any new component must use
  token names, not hand-written millisecond values.

---

## 10. Deviations (explicit)

1. **`resize_page` used once, to repair the browser window.** Before this pass
   the MCP Chrome window was 160×28 CSS (left behind by an earlier session's
   `resize_page`), so every capture tiled or cropped at the OS 1.25 scale.
   `resize_page(1600, 1200)` was called once to restore the window; **all
   viewport sizing was done with** `emulate({viewport: …x1})` as required, and
   no screenshot is taken at a `resize_page` size. Without this repair no exact
   crop is possible in this environment.
2. **`ruff … style.css` is invalid.** Ruff parses CSS as Python; the command
   fails on the first rule. The supported gate is `ruff check app.py tests/`
   (exit 0); styles are covered by the token test and the ratchet.
3. **Motion spec edited.** The interaction table's 90/150 ms numbers contradicted
   the spec's own token table; they were replaced with token names (80/180 ms).
   Diff in §5.
4. **No 1920-equivalent shortcuts.** All surfaces were captured at both widths;
   a PIL diff proves none are pixel-identical across widths.
5. **Settings screenshots re-taken with `window.setThemeMode()`** so the theme
   segment matches the captured theme (the first pass set `data-theme` directly,
   leaving the segment on the previous value).
6. **`#attrBar` crop is the wrapper** (876/900 px), matching the M0 selector; the
   visible card is 560 px.
