# Milestone W2b — screens 4–10

**Status:** complete (2026-11-23). Part A (screens 4–6) and Part B (trash,
command palette, training/metrics, W2a tails) are closed.
**Scope:** `docs/16.0.0-plan.md` §3b screens 4–10. W3/W4/W5/W6/W7 untouched.
**Branch:** `V16-Beta`.

---

## 1. What shipped

| Screen | Result |
|---|---|
| Settings | Owner decision 2026-11-23: every dialog is centred. `#settingsModal` is a `c-modal` (520) built with `createModal`; fixed header, scrolling body, always-visible footer. Theme / language / UI mode use `createSegmented`; five toggles use `createSwitch`; the trash TTL input uses `createField`; the four model selects use `createSelect` (native). |
| Login | Rebuilt with `createField`: real `<label for>`, `id`, `name`, inside `form#loginForm`. Enter submits once. Profile, change-password and setup dialogs gained labels and form boundaries; the new-user row is a labelled form. |
| Export | `createModal` + `createField` (radio and checkbox variants). Fieldset legends, preserved `export_naming` / `export_split` values and `#exportIncludeMeta`. |
| Import | Import-source and full-backup dialogs adopt `createModal`; the file input is a `createField` with a real label. |
| Menus | All five `.sort-menu` popovers (sort, filter, export, bulk tag, file ops) are `c-popover`; ids and content nodes are preserved for `main.js`. Export and filter still open their original dialogs. |
| Toasts | `createToaster` is mounted once (`role="status"`); `#status` is untouched. No message is written to both regions, so nothing is announced twice. |
| Trash | Rows carry the `c-row` contract (`c-row__actions` / `c-row__action`), project and trash actions are real buttons, the plain-text empty state is `c-empty-state` (compact, trash icon), and the shared `showConfirm` stack owns the permanent-delete dialog. Selection restore from W2a is intact. |
| Command palette | Result list uses the `c-popover` block in its inline variant; every render is decorated into `role=group` sections; one roving tab stop follows the active option, Tab enters the list, arrows/Home/End move, Enter runs, Escape closes from either the field or the list. |
| Training | `c-segmented` for detect/pose, `c-select` for family/pretrain/size, `c-field` for name/epochs/imgsz/freeze/lr; ids preserved for `setTrainTask`, `_updateTrainSelects`, `startTraining`. Progress is the 4px DESIGN §6 track. |
| Metrics | Run comparison selects use the native `c-select` skin with names `metrics.compare.left/right`; chart images declare an aspect ratio so lazy loading no longer warns. |
| W2a tails | `img-action`, `proj-settings`, `proj-del` and trash actions are real `<button>`s; project actions reveal on `:focus-within`; trash rows are `role=option` inside the listbox. |
| `main.js` | one import line; `upgradeSelect()` skips `.c-select`; the legacy theme/lang/ui-mode click/arrow installers were removed because the kit owns those controls. Net **−20 lines** (12460 → 12440). |

Feature code is split by screen under `js/features/w2b/`; `w2b.js` is wiring
only:

| Module | Job |
|---|---|
| `w2b.js` | boot order, no globals |
| `w2b/legacy.js` | typed bridge (`t`, store, setters, close actions) |
| `w2b/dialog-shell.js` | mount a kit shell through the legacy modal stack |
| `w2b/settings-modal.js` | centred modal + segmented/switch/field/select |
| `w2b/auth-forms.js` | login fields, form submission |
| `w2b/export-import.js` | export content and import pickers |
| `w2b/menus.js` | `.sort-menu` → `c-popover` |
| `w2b/trash-view.js` | `c-empty-state` and the trash row contract |
| `w2b/command-palette.js` | inline popover list + roving tab stop |
| `w2b/training-view.js` | training fields, task segment, 4px progress |
| `w2b/toaster.js` | the single toast host |

---

## 2. Defects closed

| # | Fix | Evidence |
|---|---|---|
| 5 | Login uses real labels/names inside a `<form>`; profile / password / setup / new-user fields are labelled and inside forms; colour-picker hex inputs gained a `name`. | Fresh page: **0** `No label…`, **0** `form field should have id or name`, **0** autocomplete issues. DOM check: `loginUsername.labels[0] = "Логин"`, `loginPassword.name = "password"`, `closest('form') = loginForm`. Enter with focus in the username field calls `submitLogin` exactly once. |
| 6 | Escape closes the top dialog even when focus is inside an input (`keyboard.js` no longer returns early), focus is returned by `js/ui.js`. | Settings: focus `hideHintsToggle`, `Escape` → `open=false`, `activeElement=settingsBtn`, `MODAL_STACK=[]`. Export: focus a radio, `Escape` → closed, focus `exportBtn`. Login: focus password, `Escape` → closed, focus back to the trigger. |
| 11 (structural) | The settings dialog is a centred modal with a real header / body / footer; the body is the only scroll owner. | At open: header bottom `76.8`, first group top `84.8`, body `scrollTop 0`; no content under the header. Long-path wrapping stays W4. |
| 1 | Contrast: `--accent-fill` / `--accent-fill-hover` for primary fills, `--control-border` for input boundaries, `--segmented-track` keeps unselected segment text ≥4.5:1, placeholder uses `--text-secondary`, import badges use `--accent-fill`. | Before: dark primary white on `#0a84ff` **3.64:1** (3 nodes), light unselected segment **4.45:1** (4 nodes), import badge **3.64:1** (1 light / 3 dark). After: Lighthouse Accessibility **100** in light and dark on all four screens; `color-contrast` 0. |

Additional findings fixed while auditing the migrated screens:

| Finding | Fix | Evidence |
|---|---|---|
| Settings model rows had an unlabelled nested radio and 16px targets | the visual indicator is now a decorative `span`; the row keeps `role=radio`, `aria-checked`, one tab stop | Lighthouse `label` / `target-size` 0 |
| Model “⋮” buttons had no accessible name | `aria-label="settings.models.actions"` + `aria-haspopup` | Lighthouse `button-name` 0 |
| Native `.c-select` was reset by the legacy `select:not(.custom-select > select)` skin (no chevron, 12px padding) | the legacy selector excludes `.c-select__control`; the kit skin (32px, 24px right padding, chevron) applies | computed `background-image` present, `padding-right 24px`, height 32 |
| Dialog X used the title as its name and the internal `close()` bypassed the legacy stack | the X is named `common.close`; `onDismiss` lets the host close through `js/ui.js` | X closes settings/export/import and returns focus |
| `img-action`, `proj-settings`, `proj-del` were `span[role=button]` | real `<button type="button">` with the same classes/labels; project actions reveal on `:focus-within`; no duplicate Enter handlers | keyboard Enter/Space activates once; focus ring visible; Lighthouse `nested-interactive`/`button-name` 0 |
| Trash rows had no kit contract; the empty state was a plain `<div>` | `c-row` + `c-row__actions` / `c-row__action`; compact `c-empty-state` with `i-trash`; rows are `role=option` | 4 rows carry the classes; simulated empty state renders `c-empty-state--compact`; selection round-trip still `310` |
| Command palette options were not reachable by Tab | inline `c-popover` list + shared roving tab stop; one tab stop follows `.active`; Escape works from the list | 113 options, exactly 1 `tabindex=0`; Tab → `role=option`; ArrowDown moves; Enter runs and closes |
| Training form was legacy rows and an 8px progress bar | `c-segmented` task, `c-select` family/pretrain/size, `c-field` for five parameters; progress 4px `--accent-fill` | 2 segments, 3 selects, 5 fields; `getTrainTask()` flips on ArrowRight; track height 4px |
| Metrics run selectors were inline-styled native selects | `c-select__control`, `metrics.compare.left/right` names | 2 selects, width 346, chevron skin |
| Metrics run images were lazy with no dimensions | `.metrics-image` declares `aspect-ratio: 4 / 3` + `object-fit: contain` | Chrome “lazy-loaded images” issue 0 |
| `.img-days` on the red project-trash row was 4.38:1 | solid `--surface-2` chip | trash Lighthouse light **100** |

---

## 3. Gates

Environment: `C:\Program Files\Python313\python.exe`, Node 24, Chrome via
`chrome-devtools` MCP, viewport emulation `1280x1024x1` / `1920x1080x1`.

```
$ npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(exit 0)

$ npm run test:js
ℹ tests 10   ℹ pass 10   ℹ fail 0

$ python -m pytest -q -m "not slow and not ml" -p no:cacheprovider
441 passed, 3 skipped in 83.40s

$ python -m pytest -q tests/test_components_contract.py tests/test_static_assets.py \
    tests/test_design_tokens.py tests/test_ui_rules.py tests/test_i18n_contract.py \
    tests/test_reduced_motion.py
25 passed

$ python -m ruff check .
All checks passed!

$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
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

`check_i18n.py` still reports the same 46 legacy lines as W2a (W4 owns them);
the new keys are present in RU and EN and `test_i18n_contract` is green.

**Lighthouse (snapshot, desktop, 1280×1024):**

| Screen | light | dark | Failing audits |
|---|---|---|---|
| Settings | **100** | **100** | `meta-description` only |
| Login | **100** | **100** | `meta-description` only |
| Export | **100** | **100** | `meta-description` only |
| Import source | **100** | **100** | `meta-description` only |
| Trash | **100** | **100** | `meta-description` only |
| Command palette | **100** | **100** | `meta-description` only |
| Training | **100** | **100** | `meta-description` only |
| Metrics | **100** | **100** | `meta-description` only |

`meta-description` is baseline defect #4, explicitly outside 16.0.

**Console (fresh page and after opening settings, login, export, import source,
full import, profile, change password, trash, palette, training and metrics):**
0 JS errors, 0 warnings, 0 CSP violations, 0 form issues, 0 lazy-image warnings.
The only entries are two `404`s for `confusion_matrix.png` / `val_batch0_pred.jpg`
from the existing partial run `train_20261108_222247`; the run has no validation
plots, the images hide themselves via `onerror`, and the errors predate W2b.
They are not JS errors; a run-artifact listing is a later ops/i18n follow-up.

**Keyboard-only pass:**

- Settings: `Tab`/`Shift+Tab` stay inside the modal; `Shift+Tab` on the header
  X wraps to **Save**; `Escape` closes from a switch/field and returns to the
  settings button; `Space` toggles the switch; arrows move the theme
  radiogroup and change the applied theme.
- Login: `Enter` in a field submits once; `Escape` closes and returns focus.
- Export: radios/checkbox are native; `Escape` closes and returns to Export.
- Popovers: anchor click opens, `Escape` closes and focuses the anchor, outside
  click closes, filter checkboxes keep the menu open, action buttons close it.
- Reduced motion: modal/sheet/popover `transition-duration` ≈ 0, training
  progress too; open/Escape still produce the end state.

**Toasts / announcements:** `#status` remains `role=status` and empty until a
legacy message arrives. The toaster is the second `role=status` region and is
empty; no text is written to both. The only status region carrying text after
load is `#saveIndicator`.

---

## 4. Screenshots

`docs/design/baseline/2026-11-23-w2b/` (git-ignored, local). Every shot is at
`scrollTop 0` with image **310** selected in main mode, light/dark × 1280/1920
plus EN at 1280. Trash clears the selection by design, so its shots have no
selected image; the command palette, training and metrics are shown after a
fresh EN open so dynamic copy is rendered in the active locale.

```
settings-{light,dark}-{1280,1920}.png   settings-en-1280.png
login-{light,dark}-{1280,1920}.png      login-en-1280.png
export-{light,dark}-{1280,1920}.png     export-en-1280.png
import-{light,dark}-{1280,1920}.png     import-en-1280.png
trash-{light,dark}-{1280,1920}.png      trash-en-1280.png
palette-{light,dark}-{1280,1920}.png    palette-en-1280.png
training-{light,dark}-{1280,1920}.png   training-en-1280.png
metrics-{light,dark}-{1280,1920}.png    metrics-en-1280.png
```

Lighthouse reports (JSON) sit next to them in `lighthouse-<screen>-<theme>/`.

Visual review notes:

- Settings is a centred 520×~684 modal; the body scrolls (2260px content),
  the footer never moves, and the first group starts 8px under the header.
- Login is 360px with 13px labels and 32px inputs; password/username fields now
  have a 3:1 boundary in both themes.
- Export is 520px and fits at 1280 without a scrollbar; content ends above the
  footer.
- Import is 400px; long provider subtitles wrap as before (copy is W4).
- Trash rows keep the 36px row height, project chips have a solid surface, and
  actions are hidden until hover/row focus.
- The palette list is one column, 60vh, grouped by category; active row is the
  only tab stop.
- Training is 640×500 with two-column labelled fields; progress is 4px.
- Metrics is 760px; cards/charts scroll inside the body; comparison selects are
  kit-skinned.
- EN is checked at 1280; the migrated screens have no clipped control. Dynamic
  legacy copy (training warning/hint, metrics chart axis, some palette command
  titles) remains Russian and is W4.

---

## 5. DESIGN.md updated

- §3 tokens: `--control-border`, `--segmented-track`, `--accent-fill`,
  `--accent-fill-hover` (light + dark values).
- §6 field variants: `input / textarea / checkbox / radio / file`, one-label
  choice fields.
- §6 settings modal: centred `c-modal` (520), fixed header/footer, body owns
  scroll, mounted through `.is-legacy-stack`.
- §6 legacy menus: `c-popover--menu`, filter is a dialog with native
  checkboxes.
- §8 item 12: primary fill uses `--accent-fill`; hover darkens so white text
  keeps 4.5:1.

---

## 6. Left for later workstreams

**W3 (motion):** sheet/modal/popover/toast transitions, motion tokens, retire
`#status`, wire the toaster to undo, segmented matched-geometry review.

**W4 (i18n/overflow):**
- Settings long paths still break mid-word (defect #11 copy half).
- Import source item copy is partly Russian (`По ссылке (URL)`,
  `Локальная папка`, their subtitles).
- Training warning/hint and metrics chart axis (`эп.`) are dynamic legacy copy.
- Some palette command titles are hardcoded Russian.
- Trash counters (`фото`, `дн.`, `Очистить всё`) and the mixed
  “1 image в корзине” line.
- Legacy error strings in `main.js` (login/profile/password).
- Changelog emoji and `check_i18n.py` baseline.

**W7 (icons):** emoji provider badges in the import source list, the backup
button emoji and the remaining attribute-bar/toolbar emoji.

**Ops (not W2b):** the partial run `train_20261108_222247` has no
`confusion_matrix.png` / `val_batch0_pred.jpg`, so metrics requests two files
that 404. A run-artifact list in the metrics response would avoid the requests.

---

## 7. Open questions

1. **Settings is a centred 520px modal** per the owner decision. The kit still
   keeps `createSheet` for a future right-side detail panel; no 16.0 screen
   uses it today.
2. **The toaster is mounted but idle.** It has no producer until W3/W6; it is
   an empty `role="status"` region. Keep it mounted (ready for undo) or hide it
   until the first toast? Current: mounted, empty, no announcements.
3. **`--accent-fill` changes every legacy primary button in dark.** The values
   were chosen for 4.5:1 (`#0a6fd8`, hover `#0a63c4`). The toolbar’s
   accent→success gradient is untouched; it should be reviewed in W3.
4. **Chrome’s form audit is now clean on the migrated screens**, but the
   legacy users/webhooks/assign/video dialogs were fixed with labels/forms
   only; their copy and structure are still W4/W7 material.
