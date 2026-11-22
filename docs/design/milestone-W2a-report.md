# Milestone W2a — primitives, sidebar rows, toolbar, attribute bar

**Status:** closed after review follow-ups (2026-11-23).
**Scope:** `docs/16.0.0-plan.md` §3a — kit, screens 1–3, and the defects that
ship with them. W2b (screens 4–10) has not started.
**Branch:** `V16-Beta`.

---

## 1. What shipped

| Task | Result |
|---|---|
| 1. `js/components/*` | 12 factories + `_shared.js` + `index.js`; strict types, explicit `deps`, no globals; focus trap and tooltip rendering delegate to `js/ui.js` |
| 2. `css/components.css` | one `.c-*` block per component, tokens only, no `!important`; linked after `style.css`, served from `/css`, bundled by `build.spec` |
| 3. Screens 1–3 | sidebar rows, toolbar, attribute bar migrated to the kit; emoji replaced with sprite icons; attribute bar pinned in the viewport |
| 4. Icon-only buttons | `aria-label` + `data-tooltip` on every icon-only control; no `title` fallbacks |
| 5. `main.js` | one side-effect import; net **−13 lines** (12473 → 12460) |

Feature code is split by responsibility so W2b cannot grow it into a second
monolith (each file is one job):

| Module | Job |
|---|---|
| `js/features/w2a.js` | wiring only (imports + boot), ≤ 45 lines |
| `js/features/w2a/legacy.js` | typed read-only bridge (`t`, `State`, `selectImage`) |
| `js/features/w2a/save-indicator.js` | live region, owns label + hidden text, re-renders on locale switch |
| `js/features/w2a/accessible-names.js` | version badge name, pluralised trash name |
| `js/features/w2a/sidebar-rows.js` | `c-row` contract on rendered rows |
| `js/features/w2a/list-keyboard.js` | roving tab stop for both lists |
| `js/features/w2a/selection-restore.js` | trash round-trip (#9) |
| `js/features/w2a/keyboard-guard.js` | Enter/Space reach focused controls |
| `js/features/w2a/attr-bar.js` | blur-button label ownership |
| `js/features/request-dedupe.js` | fetch-level de-duplication (#15) |

Files changed: the above, `index.html`, `style.css`, `js/main.js` (wiring +
two lines removed from `updateSaveIndicator`), `app.py` (mount `/css` + warning),
`build.spec` (bundle `css/`), `i18n.js` (5 keys), `js/changelog.js`,
`scripts/ui_rules_baseline.json`, `docs/*`, and tests:
`tests/test_components_contract.py`, `tests/test_static_assets.py`,
`tests/js/request-dedupe.test.mjs`.

---

## 2. Defects closed

| # | Fix | Evidence |
|---|---|---|
| 2 | `#saveIndicator` is `role="status" aria-live="polite"` with a hidden text node; the feature owns label + text and re-renders them on state change **and** locale switch; the Russian strings left `main.js` | Lighthouse light/dark **100**; runtime: clean/dirty × RU/EN all four combinations verified, hidden text mirrors the label |
| 3 | version badge = `"V15.8.0 — История версий"`; trash badge is `aria-hidden` and the button name is pluralised (`trash.aria_one/few/many` via `Intl.PluralRules`) | `label-content-name-mismatch` **0**; RU `"Корзина, 4 объекта"`, EN `"Trash, 4 items"`; 1000+ goes through the same plural key |
| 7 | `.main` is a flex column with `overflow: hidden`; toolbar + attribute bar fixed, `#canvasHost` scrolls (ADR-0019) | 1280×900: attr bar top 683, bottom **840 ≤ 900**, `.main` `scrollTop 0`, `scrollHeight 900`; 1280×1024 → 964; 1920×1080 → 1020 |
| 8 | no scroll owner except `#canvasHost`; `scrollbar-gutter: stable` on both scrollers | toolbar **882…882** at 1280 and **1158…1158** at 1920 with/without a selection |
| 9 | id snapshotted in the capture phase, restored on `aria-pressed="false"`, original id type kept | round-trip: `310 → null → 310`, attr bar visible, row `.active` |
| 15 | allow-listed GET coalescing: in-flight sharing, 5 s cache, mutation reset with a generation guard, `signal` and `cache: 'no-store'` opt-outs (ADR-0018) | network list: auth/status ×1, models ×1, projects/trash ×1, projects/12/trash ×1; 10 `node --test` cases |
| 1 (carried) | selected names use label ink, counts primary ink, author opacity removed, bulk bar / tag chip on a solid surface | `color-contrast` **0** light and dark |
| — | 16px checkbox and 0-width actions failed `target-size` once rows rendered | 24px hit area (16px drawn box), actions 24px on hover/focus, header icon buttons 28px → `target-size` **0** |
| — | Enter/Space on a focused button swallowed by canvas shortcuts | Enter opens Export, Esc closes and restores focus; Space on Save does not arm pan |
| — | rows were not keyboard reachable; invisible 0-width actions were tab stops | roving tab stop, arrows/Home/End, Enter/Space; actions become tabbable only while the row has focus |

---

## 3. Component API

All factories take `(options, deps = {})` where `deps` is
`{ t?, document?, focusTrap? }`. Text keys set `data-i18n`; tooltips set
`data-i18n-tooltip`/`data-tooltip`; icon-only controls require a name.

| Module | Factory | Returns | Key options |
|---|---|---|---|
| `button.js` | `createButton` | `HTMLButtonElement` | `label/labelKey`, `icon`, `variant`, `size`, `kbd`, `pressed`, `block`, `hasPopup`, `onClick`; `setPressed`, `setBusy` |
| `icon-button.js` | `createIconButton` | `HTMLButtonElement` | `icon`, `ariaLabel(+Key)` **required**, `tooltip(+Key)`, `size`; `setIconButtonCount` |
| `field.js` | `createField` | `{ root, input }` | `label(+Key)`, `type`, `hint(+Key)`, `error(+Key)`, `inline`, `width`, `onInput/onChange` |
| `select.js` | `createSelect` | `{ root, select }` | `options[]`, `value`, `label(+Key)`, `inline`, `onChange` |
| `segmented.js` | `createSegmented` | `{ root, setValue, getValue }` | `items[]`, `value`, `size`, `onChange`; radiogroup + thumb |
| `switch.js` | `createSwitch` | `{ root, input }` | `label(+Key)`, `description(+Key)`, `checked`, `onChange` |
| `popover.js` | `createPopover` | `{ root, open, close, toggle, isOpen }` | `anchor`, `content`, `role`, `placement`, `onOpen/onClose` |
| `tooltip.js` | `attachTooltip`, `removeTooltip`, `ensureName` | — | declaration only; rendering stays in `js/ui.js` |
| `modal.js` | `createModal` / `createDialogShell` | `{ root, panel, open, close }` | `title(+Key)`, `content`, `footer`, `dismissible`, **`focusTrap` injected** |
| `sheet.js` | `createSheet` | same shell | side panel 400/560 |
| `toast.js` | `createToaster` | `{ root, show }` | `container`, `limit`; `show({message, tone, duration, action})` |
| `empty-state.js` | `createEmptyState` | `HTMLDivElement` | `icon`, `title(+Key)`, `description`, `action`, `compact` |

Runtime smoke test (live page, `import('/js/components/index.js')`): button
renders icon + label + kbd, icon button is 32×32 with a name and no `title`,
field gets label + `aria-describedby`, select is a native `SELECT`, segmented
selects with a thumb, switch is `role="switch"`, modal traps through the
injected function, toaster has `role="status"`, popover is a menu.

**Unused components:** `segmented` and `switch` have no consumer on screens 1–3
by design (task 1 is "create"); they are consumed by the settings sheet in W2b.
Rule going forward: a kit component without a real consumer for more than one
sprint is removed.

---

## 4. Gates

Environment: `C:\Program Files\Python313\python.exe` (the global `python` is
3.15 without dependencies); Node 24 for `test:js`.

```
$ npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(exit 0)

$ npm run test:js
ℹ tests 10   ℹ pass 10   ℹ fail 0

$ python -m pytest -q -m "not slow and not ml" -p no:cacheprovider
441 passed, 3 skipped in 72.70s (0:01:12)

$ python -m pytest -q tests/test_components_contract.py tests/test_static_assets.py \
    tests/test_design_tokens.py tests/test_ui_rules.py \
    tests/test_i18n_contract.py tests/test_reduced_motion.py
25 passed in 6.36s

$ python -m ruff check .
All checks passed!

$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
emoji                  491       491       0
inline_css             316       316       0
important_css           78        78       0
patch_tags             267       267       0
raw_hex_css             81        81       0
cyrillic_html          280       280       0
window_globals         517       517       0
main_js_lines        12460     12460       0
OK: no UI debt regression.

$ python scripts/check_i18n.py
Found 46 untranslated Russian line(s) outside the baseline: ...   # unchanged, W4
Legacy baseline: 275 line(s).
```

`mypy` is not installed in this interpreter; the gate could not run (same
environment as M1). `ruff style.css` remains invalid (ruff parses CSS as Python).

**axe / Lighthouse (snapshot, desktop, 1280×1024, image 310 selected):**

| Theme | Accessibility | Failing audits |
|---|---|---|
| light | **100** | `meta-description` only (outside 16.0, baseline #4) |
| dark | **100** | `meta-description` only |

**Keyboard-only pass:** Tab/Shift+Tab through the three screens; project and
image rows are tab stops; arrows/Home/End move inside a list; Enter/Space
activate; Esc closes the export menu and the behavior select, focus returns;
Space on a toolbar button does not arm canvas pan.

**Reduced motion:** menus and the kit land their end state with
`transition-duration` ≈ 0; select open/Esc, export open/Esc and focus return all
work.

### Correcting the earlier "21 passed / 5 files"

The five files were `test_components_contract.py`, `test_design_tokens.py`,
`test_ui_rules.py`, `test_i18n_contract.py`, **`test_reduced_motion.py`**; a
four-file run without the reduced-motion contract gives 20. The set later grew
(`test_static_assets.py`, and two tests inside the component contract), so the
current six-file run is **25 passed**.

---

## 5. Screenshots

Method identical to M0/W1: chrome-devtools `emulate({viewport: "WxHx1"})`,
theme via `window.setThemeMode`, image **310**, `.main`, `.sidebar-body` and
`#canvasHost` at `scrollTop 0`. Surfaces are cropped from the viewport PNG using
measured rects; the cropper rejects out-of-bounds and uniform crops.

`docs/design/baseline/2026-11-23-w2a/` (git-ignored, local):

| Path | Contents |
|---|---|
| `before/…` | 4 viewports + 12 crops of the pre-W2a build |
| `viewport-<theme>-<width>.png`, `<theme>-<width>/` | 4 viewports + 12 crops after |
| `viewport-light-1280x900.png` | defect #7 proof |
| `lighthouse-light/`, `lighthouse-dark/` | report.json + report.html |

Measured after W2a:

| Surface | 1280 | 1920 |
|---|---|---|
| sidebar | 340×1024 | 340×1080 |
| toolbar | 882×94 (2 rows) | 1158×54 (1 row) |
| attribute bar | 882×157 (row 3 wraps) | 1100×126 |

**Decision (owner, 2026-11-23):** the two-row toolbar at 1280 is accepted;
revision only after 16.0 closes. No code changes are expected here.

**Row density decision:** rows stay **36px** (`ROW_H`) until the density
freeze; the 32px target moves in W4 together with `ROW_H`, a 500-row scroll
trace and a baseline refresh. Recorded in DESIGN.md §8.4.

**Button hierarchy (live measurement):** 53 `c-button`s — toolbar 19
(1 primary = full pipeline, 1 secondary = autolabel, 17 ghost, 16 `lg` + 3
compact icon buttons), attribute bar 20 (all ghost/`sm`, 2 icon-only), sidebar
brand 8 + header 4 + project action 2 (ghost, `sm`/`md`). **No `lg` outside the
toolbar**; exactly one primary action per view. The async-autolabel button was
the only `sm` in the toolbar row and was normalised to `lg` (36px).

---

## 6. Review follow-ups (P0/P1) — closed

| Item | Result |
|---|---|
| Baseline | `scripts/ui_rules_baseline.json` lowered to measured values: 491 / 316 / 78 / 267 / 81 / 280 / 517 / 12460. The 327 / 310 / 12462 in the review were a stale snapshot: `inline_css` and `cyrillic_html` had already dropped with the markup rewrite, and `main.js` lost two more lines once the save indicator became feature-owned |
| Changelog | `V16.0.0` entry added with `current: false`, no emoji; `V15.8.0` stays `current: true`; `version.py` / `package.json` untouched |
| Plan | §3 split into **3a (done)** and **3b (next)**; milestone M2 row updated |
| `#saveIndicator` | hidden `.sr-only` text node + label mirrored, RU strings removed from `main.js`, five i18n keys added |
| Report discrepancy | corrected in §4 above |
| `w2a.js` split | wiring + 8 single-purpose modules (`legacy`, `save-indicator`, `accessible-names`, `sidebar-rows`, `list-keyboard`, `selection-restore`, `keyboard-guard`, `attr-bar`) |
| Dedupe tests | `tests/js/request-dedupe.test.mjs`, `npm run test:js`: 10 cases (in-flight share, TTL, clone, mutation reset, in-flight invalidation, signal, `no-store`, allow-list, per-project keys) |
| Asset test | `tests/test_static_assets.py`: every local `<link href>` / `<script src>` exists; `/css/components.css` is served and bundled |
| DESIGN | §8.4 density freeze, §8.11 solid-surface contrast rule |
| Mount warning | `app.py` logs a warning when `css/` is missing instead of silently 404ing |
| Row actions | hidden at rest via `visibility` + `opacity`, shown on hover, `:focus-within`, and always under `@media (hover: none)` |
| Button hierarchy | measured and normalised (see §5) |

---

## 7. Left for W2b

- Screens 4–10: settings sheet, login, export/import, dialogs/toasts, command
  palette, trash view, training, metrics.
- Replace `upgradeSelect()` with `c-select` + `c-popover`; `.sort-menu` →
  `c-popover`; mount `createToaster` and retire `#status` after W3 motion.
- Modals onto `createModal`/`createSheet` with `focusTrap` from `js/ui.js`;
  `Esc` closes settings (defect #6).
- `img-action` / `proj-settings` / `proj-del` spans → real `<button>`s.
- Textarea/checkbox/radio variants for `field.js` (login and settings forms).

## 8. Open questions

1. **`img-action` elements are still `span[role=button]`** (legacy markup). They
   are keyboard-reachable now, but W2b should make them real buttons when the
   row template is touched.
2. **`#status` vs the kit toast.** Until W3 lands toast motion, two channels
   exist; the kit host is not mounted to avoid double announcements.
3. **`meta-description`** is still missing (SEO 80). It is explicitly outside
   16.0 in the baseline report; no workstream owns it.
