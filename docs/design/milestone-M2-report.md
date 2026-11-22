# Milestone M2 — primitives and the top 10 screens

**Status:** closed — M2 gate passed (2026-11-23).
**Workstreams:** `docs/16.0.0-plan.md` §3a (W2a, screens 1–3), §3b (W2b,
screens 4–10), milestone §9 / M2.
**Branch:** `V16-Beta`. **Commits:** `fcf1e0c` (kit), `4062604` (screens 1–3),
`6889a1c` (cold-load reads), `272009c` + `b32da07` (screens 4–10), `4f272cf`
(segmented thumb), `05efb53` (changelog), plus the close-out commits that carry
this report.

M2 is the component kit and the ten screens assembled from it. W2a and W2b were
recorded as closed on their own evidence; this pass is the first that runs the
**milestone gate as one set** on one build, captures the whole surface matrix
from that build, and fixes what the gate found. Three defects were found and
closed here (palette scroll, palette highlight, danger-button contrast), plus a
browser form-audit regression and one motion-spec deviation.

---

## 1. What M2 delivered

| Part | Result | Evidence |
|---|---|---|
| Kit (`js/components/*`) | 12 factories + `_shared.js` + `index.js`; explicit `deps`, no globals, focus trap delegated to `js/ui.js` | `test_components_contract.py` (12 tests) |
| Kit CSS (`css/components.css`) | one `.c-*` block per component, tokens only, no `!important`, no layout-property transitions | contract test, ratchet |
| Screens 1–3 | sidebar rows (`c-row`, roving tab stop), toolbar (kit buttons, sprite icons, `role=status` save indicator), attribute bar (pinned, kit field/select/button) | §7 screenshots |
| Screens 4–10 | settings, login, export, import, menus, toaster, trash, command palette, training, metrics | §6 Lighthouse, §5.6 keyboard |
| Feature modules | one module group per screen under `js/features/w2a/*`, `w2b/*`; `w2a.js`/`w2b.js` wiring only | contract test |
| `js/main.js` | did not grow: 12 473 → **12 440** lines (−33) | ratchet |

### 1.1 Closed in this close-out

| # | Defect found by the M2 gate | Cause | Fix | Evidence |
|---|---|---|---|---|
| P1 | Command palette list was a **4580px panel** clipped by `.command-palette { overflow: hidden }`; everything below the fold was unreachable | W2b gave the list `.c-popover--inline`, which resets `max-height`/`overflow`, and the 60vh rule lost the cascade | `.command-palette .command-list { overflow-y: auto; max-height: 60vh }` screen block + contract test | panel 600×**666** at 1280, list 614px tall, scrollHeight 4421, 114 options |
| P1 | Arrows inside the palette **moved focus but not the highlight**; Enter ran a row the user was not looking at | `_paletteActiveIdx` is owned by `js/command_palette.js`; the W2a roving tab stop only moves DOM focus | `focusin` listener syncs `_paletteActiveIdx` from `data-idx` | Tab → option, ArrowDown idx 1→2→focus 2, ArrowUp 2→1 |
| P1 | Confirm-dialog danger button: white on `--danger` = **3.54:1** (light, axe failure) / 3.30:1 (dark) | one token served both ink and fill | `--danger-fill` (#d70015, white 5.38:1) for `.btn-danger`, `.c-button--danger`, both badges, `.box-delete:hover`; light `--danger` ink aligned to DESIGN's `#d70015` | dialog Lighthouse **100** light + dark; token test computes the ratio |
| P2 | Chrome reported **"Password forms should have (optionally hidden) username fields"** on every load | `changePasswordForm` had three password inputs and no username field | hidden `username` input; contract test covers every password form | console: 0 form issues; all five password forms report `username: true` |
| P2 | Reduced-motion modal fade was 120ms; `motion-spec.md` §4 specifies **80ms** | reduced-motion rules used `--dur-fast` | `--dur-instant` for backdrop/modal in/out | `modalFadeIn 0.08s`, `transform: none` |
| P2 | Metrics run images requested two missing artifacts on open | pre-existing partial run `train_20261108_222247` has no validation plots | not fixed — ops follow-up (documented W2b §4) | 2×404, no JS error |

Three regression tests were added (total contract suite 26 → **29**):

- `test_password_forms_declare_a_username_field`
- `test_command_palette_list_stays_bounded_inside_the_dialog`
- `test_danger_fill_keeps_white_text_readable`

Each was verified red on `HEAD` before the fix and green after
(`changePasswordForm` offender; missing `.command-palette .command-list`; no
`--danger-fill`), not merely written and run once.

---

## 2. Gates — commands and output

Environment: `C:\Program Files\Python313\python.exe` (project deps), Node 24,
Chrome via `chrome-devtools` MCP, viewport emulation `1280x1024x1` /
`1920x1080x1`. Run from the repo root, working tree = the close-out build.

```
$ npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
tsc exit=0
```

```
$ npm run test:js
ℹ tests 10   ℹ pass 10   ℹ fail 0   ℹ cancelled 0   ℹ skipped 0
js exit=0
```

```
$ python -m pytest -q -m "not slow and not ml" -p no:cacheprovider
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
445 passed, 3 skipped in 84.19s (0:01:24)
```

W2b recorded 441 passed / 3 skipped; the +4 are the three new M2 contract tests
and the extra assertion split. The three skips are the same environment skips as
M0/M1.

```
$ python -m pytest -q tests/test_components_contract.py tests/test_static_assets.py \
    tests/test_design_tokens.py tests/test_ui_rules.py tests/test_i18n_contract.py \
    tests/test_reduced_motion.py -p no:cacheprovider
29 passed in 9.19s
```

```
$ python -m ruff check .
All checks passed!
ruff exit=0
```

```
$ python -m mypy app.py services/ routers/ --ignore-missing-imports
Found 116 errors in 20 files (checked 64 source files)
```

Compared with `mypy-baseline.txt` (116 errors / 88 unique file+message entries
after line-number normalisation): **0 new, 0 fixed**. `mypy` was absent from this
interpreter and was installed from the declared `requirements-dev.txt`
(`mypy>=1.10`) to run the gate.

```
$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                  491       491       0
inline_css             300       300       0
important_css           78        78       0
patch_tags             267       267       0
raw_hex_css             79        79       0
cyrillic_html          260       260       0
window_globals         517       517       0
main_js_lines        12440     12440       0

OK: no UI debt regression.
```

```
$ python scripts/check_i18n.py
Found 46 untranslated Russian line(s) outside the baseline:
  ...
Legacy baseline: 275 line(s).
i18n exit=1
```

`check_i18n.py` is **red and pre-existing**, unchanged since M1: `js/main.js` and
`scripts/i18n_baseline.json` are not part of M2. W4 (M3) owns the 46 lines;
`--write-baseline` would raise debt from 275 to 321 and is forbidden.

### 2.1 Debt and the baseline

No counter moved: 491 / 300 / 78 / 267 / 79 / 260 / 517 / 12 440, all delta 0.
The baseline had already been lowered on the W2a/W2b commits (M1 recorded
510 / 327 / 78 / 267 / 81 / 310 / 517 / 12 473), so
`scripts/ui_rules_baseline.json` needed **no rewrite in this pass**. The new
`--danger-fill` hex lives inside the `:root`/dark token blocks, which the raw-hex
counter excludes by design.

---

## 3. Lighthouse / axe matrix

Mode `snapshot`, desktop, 1280×1024, RU, image 310 selected. Reports in
`docs/design/baseline/2026-11-23-m2/lighthouse-<screen>-<theme>/report.{json,html}`.

| Screen | light A11y | dark A11y | Best Practices | Agentic | Failing audits |
|---|---:|---:|---:|---:|---|
| main | **100** | **100** | 100 | 100 | `meta-description` only |
| settings | **100** | **100** | 100 | 100 | `meta-description` only |
| login | **100** | **100** | 100 | 100 | `meta-description` only |
| export | **100** | **100** | 100 | 100 | `meta-description` only |
| import | **100** | **100** | 100 | 100 | `meta-description` only |
| trash | **100** | **100** | 100 | 100 | `meta-description` only |
| palette | **100** | **100** | 100 | 100 | `meta-description` only |
| training | **100** | **100** | 100 | 100 | `meta-description` only |
| metrics | **100** | **100** | 100 | 100 | `meta-description` only |
| confirm dialog | **100** | **100** | 100 | 100 | `meta-description` only |

`meta-description` is baseline defect #4 and explicitly outside 16.0. SEO is 80
(was 91 at M0 with the same missing tag; the snapshot mode scores it lower).

Before the danger-fill fix the confirm dialog scored **97** in light with one
`color-contrast` node:

```
selector="div#dialogModal > div.modal > div.modal-actions > button#dialogOk"
label="В корзину"  contrast 3.54 (foreground #ffffff, background #ff3b30)
```

That is the evidence for P1 above; the same report re-run after the fix is 100.

---

## 4. Keyboard-only pass (fresh page, real key events)

| Screen | Check | Result |
|---|---|---|
| Settings | open → focus | `hideHintsToggle` (autofocus), trap holds after 25×`Tab`, `Shift+Tab` stays inside |
| Settings | `Esc` | `display none`, focus `settingsBtn`, `MODAL_STACK 0` |
| Export | open → `Esc` | `display none`, focus `exportBtn` |
| Login | `Enter` in username | `submitLogin` clicked **once**; empty credentials → `loginError "Введите логин и пароль"`, modal stays open |
| Login | `Esc` | closed; focus returns to the element focused at open (`exportBtn` in this run — `loginBtn` is hidden while signed in) |
| Menus (sort/export) | click anchor, `Esc` | menu open → closed, focus returns to `sortBtn`/`exportBtn` |
| Menus | click a second anchor | first menu closes on `pointerdown`, only one open |
| Palette | `Tab` | focus enters the list on `role="option"`, the single tab stop |
| Palette | `ArrowDown/Up` | highlight **and** focus move together (1→2→1), option stays in view |
| Palette | `Esc` | closes, focus back to `settingsBtn` |
| Dialog | open → `Esc` | closes; `dialogOk` autofocused at open |
| Trash | entry/exit | image 310 and a visible `#attrBar` restored (defect #9) |
| Focus ring | focused `.c-button` | `outline: solid`, offset 2px; computed 1.6/1.6 because the MCP window runs at 0.8 page zoom, CSS is 2px/2px |

Note: opening login while signed in cannot use `loginBtn` as the focus-return
target because the button is `display:none`; the stack correctly returns to
whatever was focused at open.

---

## 5. Reduced motion

Emulated with `prefersReducedMotion: "reduce"`:

| Surface | Normal | Reduced (measured) |
|---|---|---|
| Settings modal | `modalMaterialize 180ms` scale .98→1 | `transition-duration 1e-06s`, `animation none`, opacity 1, `transform matrix(1,0,0,1,0,0)` |
| Confirm dialog | `modalMaterialize 180ms` | `modalFadeIn 0.08s`, `transform none` — matches motion-spec §4 |
| Palette | `commandPaletteIn 260ms` | animation duration `1e-06s`, settles to opacity 1 / transform none |
| Tooltip / buttons / rows | tokens | transitions none; state still changes |

Motion tokens unchanged and matching the spec: `--dur-instant 80`,
`--dur-fast 120`, `--dur-normal 180`, `--dur-lift 240`, `--dur-slow 320`.

---

## 6. RU/EN at 1280

`setLang('en')` on a fresh page, then every migrated screen. Checked
`scrollWidth > clientWidth` on `.c-field__label`, `.c-switch__label`,
`.c-segmented__label`, `.c-button__label`, `.toolbar .btn`, `.modal h2`,
`.attr-label`:

| Surface | Clipped labels |
|---|---|
| main / toolbar | none |
| settings | none |
| palette | none |
| training | none |

EN screenshots (crops, 1280 light) are in
`docs/design/baseline/2026-11-23-m2/*-en-1280.png`. Dynamic legacy copy remains
Russian on training/metrics/palette (W4).

---

## 7. Screenshots — before/after, surface by surface

**Method.** Chrome DevTools MCP, viewport set only with
`emulate({viewport: "1280x1024x1" | "1920x1080x1"})`; every state captured as a
viewport PNG, every surface rect measured with `getBoundingClientRect` in the
same state, and `%TEMP%\opencode\m2\crop_m2.py` cropped the exact rect. The
cropper rejects out-of-bounds and visually uniform crops.

State: image **310** selected, sidebar and `#main` at `scrollTop 0`, settings
body at `scrollTop 0`, all popovers closed. 64 PNG:
12 surfaces × 2 themes × 2 widths (48) + 8 EN + 3 EN chrome + 5 full-page.

Three before sets, compared with
`%TEMP%\opencode\m2\m2_compare.py` (perceptual diff, > 8/255):

1. **M0** `2026-11-22` — pre-16.0 build.
2. **W2a before** `2026-11-23-w2a/before` — screens 1–3 before migration.
3. **W2b evidence** `2026-11-23-w2b` — the W2b pass, i.e. before this close-out.

### 7.1 M0 (pre-16.0) → M2 HEAD

| Pair | Common size | Changed >8 | Peak |
|---|---:|---:|---:|
| sidebar light 1280 / 1920 | 340×1024 / 340×1080 | 21.2% / 21.0% | 226 |
| sidebar dark 1280 / 1920 | unchanged | 21.8% / 21.5% | 223 |
| toolbar light 1280 | 866×94 | 22.2% | 225 |
| toolbar light 1920 | 1158×54 | 28.8% | 225 |
| toolbar dark 1280 / 1920 | as above | 23.0% / 29.7% | 231 |
| attribute bar light 1280 | 866×157 | 25.2% | 226 |
| attribute bar light 1920 | 900×126 | 21.7% | 226 |
| attribute bar dark 1280 / 1920 | as above | 27.3% / 24.2% | 222 |
| settings light 1280 / 1920 | 520×922 / 520×972 | 47.3% / 45.5% | 226 |
| settings dark 1280 / 1920 | 520×921 / 520×972 | 29.5% / 29.8% | 228 |
| export light 1280 / 1920 | 520×576 | 61.4% / 56.8% | 222 |
| export dark 1280 / 1920 | unchanged | 14.1% / 14.1% | 228 |
| trash light 1280 / 1920 | 340×1024 / 340×1080 | 12.0% / 11.4% | 225 |
| trash dark 1280 / 1920 | unchanged | 12.7% / 12.1% | 231 |
| full page light 1280 / 1920 | 1280×1024 / 1920×1080 | 42.1% / 47.5% | 226 |
| full page dark 1280 / 1920 | unchanged | 43.1% / 49.1% | 255 |

### 7.2 W2a before → M2 HEAD

| Pair | Changed >8 |
|---|---:|
| sidebar light 1280 / 1920 | 18.1% / 17.9% |
| toolbar light 1280 / 1920 | 21.3% / 27.4% |
| attribute bar light 1280 / 1920 | 23.1% / 19.7% |
| sidebar dark 1280 / 1920 | 18.9% / 18.6% |
| toolbar dark 1280 / 1920 | 21.9% / 28.1% |
| attribute bar dark 1280 / 1920 | 25.9% / 22.4% |

### 7.3 W2b evidence → M2 HEAD

Everything ≤ 1.6% except the palette:

| Pair | Changed >8 |
|---|---:|
| settings / login / export / import / trash / training / metrics (all themes, both widths) | 0.0–1.6% |
| **palette light 1280 / 1920** | **28.6% / 18.4%** |
| **palette dark 1280 / 1920** | **20.4% / 13.6%** |

The palette delta is the scroll fix (4580px clipped panel → 666/700 scroll
container), the only intended visual change against W2b. The 0.6–1.6%
residuals are the `--danger` ink change on row delete icons plus text
anti-aliasing.

### 7.4 Discrepancies, surface by surface

1. **Sidebar — 21–22%.** Rows are `c-row` / 36px / `role=option` with one roving
   tab stop; 24×24 thumb, 6px radius; row actions are real `<button>`s that take
   no space at rest and become 24px targets on hover or row focus; project
   actions reveal on `:focus-within`; the trash badge paints `--danger-fill`.
   Unchanged and owned elsewhere: filenames still truncate to identical strings
   (defect #10, W4) and thumbnails are still square with baked letterbox
   (defect #14, W5).
2. **Toolbar — 22–29%.** 882×94 at 1280 (M0 866×107) and 1158×54 at 1920
   (M0 1250×63). Text buttons are the 32px tier, icon buttons 36px, all with
   `aria-label` + tooltip; the save indicator is a real `role=status`. The
   toolbar is `inline-flex`/`fit-content`, so at 1920 it no longer spans the
   content column — measured behaviour, now in DESIGN §5.
3. **Attribute bar — 22–27%.** Pinned, max-width 1100px, radius 14, controls 6;
   157px at 1280 (tag-chips row wraps) and 126px at 1920. Emoji are gone from
   this surface (sprite icons); `blur mode` and `snapshot` are still English in
   a Russian UI (W4).
4. **Settings — 29–47%.** Centred modal 520×976 (1280) / 520×1032 (1920), radius
   14: fixed header 52, body 858 with 2278px of content, footer 64, body is the
   only scroll owner. The M0 crop was scrolled to the FFmpeg block, so the
   percentage is not a pure design delta; the geometry above is the comparable
   fact. Long paths still break mid-word (W4).
5. **Export — 14–61%.** 520×576 (M0 520×754): the tall choice cards are now
   one-label rows per DESIGN §6, header/footer fixed, radio groups still have
   exactly one checked value. The light/dark percentages differ because the
   removed card borders were a light-theme contrast feature.
6. **Trash — 11–13%.** `c-row` rows, real action buttons, `c-empty-state`,
   solid `--surface-2` chips, `role=option` rows in a listbox. Round-trip
   restores image 310 and a visible attribute bar (defect #9 closed).
7. **Login — no M0 pair.** 360×251, real labels/ids/names inside `form`;
   all five password forms now declare a username field; Enter submits once.
8. **Import — no M0 pair.** 400×695; provider copy is still partly Russian (W4).
9. **Command palette — no M0 pair; the one real delta vs W2b.** 600×666 (1280)
   / 600×700 (1920), list is a 60vh (614px) scroll container with 4421px of
   content and 114 options; arrows keep highlight and focus together; Esc
   returns focus. Still legacy glass: radius 16, `--shadow-modal`,
   `blur(40px)`, and a 260ms hand-written enter (W3).
10. **Training — no M0 pair.** 640×652: segmented task, three kit selects, five
    labelled fields, 4px progress track.
11. **Metrics — no M0 pair.** 760×922 (1280) / 760×972 (1920): two kit selects,
    chart images declare `aspect-ratio: 4/3`.
12. **Dialog and toasts.** Confirm dialog 460×184, `dialogOk` autofocused;
    danger fill now 5.38:1. Toaster is mounted as one empty `role=status`
    region next to `#status`; nothing announces twice.
13. **Full page — 42–49%.** The sum of the above; the canvas itself is unchanged
    apart from the toolbar/attribute-bar geometry.

Percentages are a screening signal, not the claim: M0/W2b crops carry their own
scroll and popover state (one early M2 pass was discarded because a sort menu
was open — the differ showed a 4.9% bbox exactly at the popover rect). The
claims above are the measured geometry and the DOM facts.

---

## 8. Docs updated by fact

| File | Change |
|---|---|
| `docs/design/DESIGN.md` | §3 `--danger` ink corrected to `#d70015` with its 5.38:1 note, `--danger-fill` added (light + dark); §5 toolbar measured 94/882 at 1280 and 54/1158 at 1920, attribute bar max-width 1100 and 126/157px; §6 measured modal widths (520/400/360/460/640/760), segmented outer box 34 (28 item), inline popover owns no scroll (palette screen block does); §7 danger tier paints `--danger-fill`; §8 item 13 |
| `docs/design/motion-spec.md` | §2 segmented thumb is a `transform` slide at 180ms emphasized with width landing in one frame; the palette's legacy 260ms enter is recorded as the one hand-written duration for W3 to tokenise |
| `docs/16.0.0-plan.md` | §3 status: W2 closed, M2 evidence pointer; §9 M2 row marked closed with its gate |
| this report | M2 evidence |

---

## 9. Open P2 (not M2 blockers)

1. **Two `role=status` regions.** `#status` still exists beside the toaster. It
   is empty and nothing writes to both, but W3 retires it.
2. **Toaster is idle.** Mounted, empty, no producer until W3/W6.
3. **Palette visual polish.** radius 16 (not a token), `--shadow-modal`,
   `blur(40px)`, 260ms enter — W3.
4. **One settings field computes 14px** (`.modal-input` legacy skin wins over
   `.c-field__input` 13px). No clipping; the kit contract says 13.
5. **`commandPaletteIn` is the only literal duration left in a shipped
   component.**
6. Filenames still truncate identically (baseline #10, W4).
7. Square thumbnails with baked letterbox (baseline #14, W5).
8. Mixed RU/EN labels in the attribute bar, import list and palette command
   titles (W4).
9. 491 emoji remain outside the migrated surfaces (W7).
10. Attribute-bar height is data-dependent (126/157px); documented rather than
    frozen.
11. Metrics opens with two 404s for `train_20261108_222247` artifacts — ops,
    pre-existing.
12. The light `--danger` ink change (`#ff3b30` → `#d70015`) is cross-cutting;
    it only improves contrast, but non-migrated screens (pipeline, webhooks)
    were not re-audited in this pass.

---

## 10. Risks for the next stage

- **W3 starts on the palette.** Its 260ms enter and legacy glass are the first
  motion items; the list scroll container is new and must not be animated.
- **W4 edits the strings measured here.** Re-run the 1280 RU/EN no-clip check on
  the same four surfaces after each translation batch.
- **W5 changes thumbnails.** The sidebar/trash crop comparison must be re-cut
  against a new baseline; the current 24×24 square thumb is the "before".
- **Row height freeze.** 36px is still tied to `ROW_H`; the 32px target moves
  only with a scroll trace (DESIGN §8 item 4).
- **`--danger` is now a two-token system.** New danger surfaces must use
  `--danger-fill` behind text and `--danger` for ink; the token test enforces the
  fill ratio but not the choice of token.
- **Palette list growth.** 114 options in 4421px is fine; beyond ~300 the list
  needs virtualisation or a shorter grouping.

---

## 11. Deviations (explicit)

1. **1440 was not re-captured.** The M2 matrix is 1280/1920, the same as W2b;
   the plan's 1440 check remains an M5 item.
2. **Screens 4–10 have no M0 pair.** Their before/after is W2b evidence → HEAD;
   claiming a pre-16.0 delta for them would be invented.
3. **The M0 settings/export crops carry scroll and card state.** Their
   percentages are not a pure design delta; the listed geometry is.
4. **One capture pass was discarded** because a sort popover was open; the
   differ caught it as a 4.9% bbox at the popover rect. All stored shots were
   re-taken with popovers closed and asserted `menus: []` per capture.
5. **`mypy` was installed from `requirements-dev.txt`** (declared dev
   dependency) to run the baseline gate; `mypy-baseline` itself is not installed,
   so the comparison normalises `file:line:` to `file:0:` and diffs the sets.
6. **Lighthouse snapshot, not navigation.** The screen must stay in the state
   being audited; a navigation audit would close the dialog.
7. **Login focus-return** is reported against the element focused at open, not
   `loginBtn`, because the login button is hidden while signed in.

---

## 12. Close-out table

| Item | Gate | Evidence | Remaining |
|---|---|---|---|
| Kit + screens 1–10 | typecheck + keyboard + axe | 29 contract tests; 20 Lighthouse runs at 100 | W3 motion, W7 icons |
| `main.js` | ratchet | 12 440 lines, −33 from 16.0 entry | none |
| Palette scroll | contract test + browser | panel 600×666, list 614px, 4421px scrollable | W3 visual polish |
| Palette highlight | keyboard pass | idx/highlight/focus stay together | none |
| Danger contrast | token test + Lighthouse | white on `#d70015` 5.38:1; dialog 100 | non-migrated screens P2 #12 |
| Form audit | console | 0 issues; 5/5 password forms with username | none |
| Reduced motion | emulated media | fade 0.08s, no transform, end state reached | W3 full table |
| Full fast suite | `pytest -q -m "not slow and not ml"` | 445 passed, 3 skipped | none |
| Lint / types | `ruff check .`, `typecheck:features` | exit 0 / exit 0 | none |
| mypy | baseline filter | 116 errors, 0 new / 0 fixed | legacy debt |
| Debt ratchet | `check_ui_rules.py` | all deltas 0 | baseline already lowered |
| i18n | `check_i18n.py` | 46 pre-existing lines | W4 (M3) |
| Screenshots | 64 PNG + 20 Lighthouse dirs | `docs/design/baseline/2026-11-23-m2/` | 1440 at M5 |

---

## 13. Evidence index

| Artifact | Path |
|---|---|
| Surface matrix, 64 PNG | `docs/design/baseline/2026-11-23-m2/*.png` (git-ignored, local) |
| Lighthouse reports, 20 runs | `docs/design/baseline/2026-11-23-m2/lighthouse-<screen>-<theme>/` |
| Crop tool | `%TEMP%\opencode\m2\crop_m2.py` |
| Diff tool + diff PNG | `%TEMP%\opencode\m2\m2_compare.py`, `%TEMP%\opencode\m2\diff\` |
| Gate logs | `%TEMP%\opencode\m2\*.txt` |
| M0 evidence | `docs/design/baseline/2026-11-22/` |
| W2a before | `docs/design/baseline/2026-11-23-w2a/before/` |
| W2b evidence | `docs/design/baseline/2026-11-23-w2b/` |
