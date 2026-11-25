# Phase 2 audit — 2026-11-25

- **Phase 2 commit:** `6544068` — `feat(shell): add toolbar More menu and overflow`
  (parent `da1ecc5` `Audit phase 1`; the commit is a single commit, no follow-ups).
- **Phase 1 commit:** `9344ef8` — `feat(shell): add window frame and toolbar zones`.
- **Branch:** `V16-Beta`.
- **git status:** clean tree (no staged/modified tracked files). 17 untracked PNGs
  under `docs/design/apple-pro-shell/evidence/2026-11-25-phase2/`; the audit
  folder itself is untracked. Nothing staged, nothing deleted.
- **Environment:** Windows 11, `C:\Program Files\Python313\python.exe` 3.13,
  Chrome via `chrome-devtools` MCP, DPR 1. Isolated instance
  `127.0.0.1:8012`, `DATA_ROOT=%TEMP%\pdb-audit2`, DB **copied** from
  `data/dataset.db` (`data/dataset.db` mtime unchanged: 06.11.2026 19:03:14).
  One image and one annotation created inside the copy for selection tests.
  The user's server on `:8000` was not touched.
- **Verdict:** **PASS WITH FINDINGS**
- **Phase 3 readiness:** **No** — fix P1-01 and P1-02 first (two small, local
  fixes); after that Phase 3 is unblocked.
- **Fix pass:** `3c76a31` `fix(shell): address phase 2 audit findings`.
  P1-01 and P1-02 are **FIXED** (§10). P2 items stay **DEFERRED** — the owner
  did not ask for "fix now". Phase 3 readiness after the fix pass: **yes**,
  pending a re-audit.

---

## 1. Severity summary

**P0 — 0.** No command lost, duplicated or rewritten; overflow is lossless at
every tested width; the tour, trash and the 640×640 / normalised-coordinate
contract are intact.

**P1 — 2** (must be fixed before Phase 3):

- **P1-01** More does not close the Export popover → two menus open at once.
- **P1-02** Toggle state inside More is written to `aria-checked` and gets
  stuck; on restore the real button shows a **false pressed state** (visible
  accent on `#hardBtn` while the image is not hard).

**P2 — 5** (debt, owner decision):

- **P2-01** Active tint for More rows never applies (CSS specificity).
- **P2-02** `tests/test_shell_contract.py` contains mojibake (UTF-8 → CP1251).
- **P2-03** Phase 2 evidence README contains two claims contradicted by the
  browser.
- **P2-04** Dynamic positioning writes inline `inset` on `#toolbarMoreMenu`
  (HTML itself is clean).
- **P2-05** Contract test has no assertion for state-attribute preservation /
  runtime toggle mapping (this is why P1-02 passed CI).

---

## 2. Findings

| ID | Sev | Area | Finding | Expected | Evidence | Fix sketch | Status |
|---|---|---|---|---|---|---|---|
| P1-01 | P1 | More / menus | With `#exportMenu` open, clicking `#toolbarMoreBtn` opens More and leaves Export open. Two popovers visible; Export (z 1200) covers More (z 50). | shell-spec §3.3/§8 and audit D2: one menu at a time. | 1280 light, browser: `#exportMenu display:block`, `#exportBtn aria-expanded="true"`, then click More → `more aria-expanded="true"`, `#exportMenu display:block` **still**. Screenshot `1280x800-light-two-menus-open.png`. `js/features/toolbar-overflow.js:138-161` only closes `.sort-menu.open` / `.custom-select.open` / `.color-picker-menu.open` / `.class-search.open`; `#exportMenu` is `class="c-popover c-popover--menu"` (`index.html:710`, driven by `js/components/popover.js`), never gets `.open`, so the `el.id === 'exportMenu'` branch at `:141-144` is dead. | Close the popover through its component API (or dispatch its close) and reset `#exportBtn aria-expanded`; replace the hand-written list with one popover registry that closes any open popover/menu. | FIXED |
| P1-02 | P1 | More / state | Toggle rows in More expose state with `aria-checked` while the real owner (`js/main.js`, `js/theme.js`) keeps writing `aria-pressed`. `setMenuRole()` then (a) treats a stale `aria-checked="true"` as truth and (b) on restore writes `aria-pressed` **from** the stale `aria-checked`. | Audit B (moved nodes keep `aria-pressed`), D9, F3. | At 1100 (`#hardBtn` in More, image selected): toggle ON then OFF → reopen: `role=menuitemcheckbox, aria-checked="true"`, `class active=false`. Resize to 1280 → `#hardBtn` back in centre with `aria-pressed="true"`, `class active=false`, computed `color: rgb(0,113,227)` (accent) while `is_hard=false`. Screenshot `1280x800-light-hard-stale-pressed.png`. Same for `#focusModeBtn`: after ON→OFF, `data-focus-mode="0"` but `aria-checked="true"`. `#focusModeBtn` also lost its markup `aria-pressed` (the **only** start-tag attribute changed in the whole `index.html` diff). Root cause: `js/features/toolbar-overflow.js:331-336` (`pressed = aria-pressed \|\| classList.active \|\| aria-checked`), `:313-317` (restore derives `aria-pressed` from `aria-checked`), `js/theme.js:57` still writes `aria-pressed`. | Keep `aria-pressed` as the single source of truth and never remove it: on open set `aria-checked` from `aria-pressed`/`.active` and mirror later owner writes (MutationObserver on `aria-pressed`/`class`); on restore remove only `role`/`aria-checked` and leave `aria-pressed` untouched. Re-add `aria-pressed` to `#focusModeBtn` in the markup. | FIXED |
| P2-01 | P2 | More / CSS | `aria-checked`/`aria-pressed`/`.active` tint in the menu is dead. | A toggled row should read as active. | `#hardBtn` with `aria-checked="true"` → `color: rgb(29,29,31)`; `css/shell.css:176` (`.c-toolbar__more-item[aria-checked="true"] { color: var(--accent) }`, specificity 0,2,0) loses to `css/shell.css:200` (`.c-toolbar .c-toolbar__more-group .c-toolbar__more-item { color: var(--text-primary) }`, 0,3,0). | Put the state colour inside the group selector, or raise the state rule to 0,3,0 and place it after `:200`. Fix together with P1-02. | DEFERRED |
| P2-02 | P2 | Tests | `tests/test_shell_contract.py:26` `inventory В§7`, `:221` `Phase 2 вЂ”`. | ASCII or valid UTF-8 text. | `Select-String` output shows `inventory �7` / `Phase 2 �?"`; pytest does not read the comments. | Rewrite as `inventory §7` / `Phase 2 —` in a UTF-8 editor. | DEFERRED |
| P2-03 | P2 | Evidence | Phase 2 README states “one menu at a time (opening More closes export/bulk/file…)” and “Verified round trip” for `aria-pressed`↔`aria-checked`. Both are contradicted above. | Evidence documents must match the browser. | `docs/design/apple-pro-shell/evidence/2026-11-25-phase2/README.md:84-87` and `:98-104`. | Correct after P1-01/P1-02 land. | DEFERRED (claims now hold after the P1 fixes; no README edit) |
| P2-04 | P2 | More / CSS | `positionMenu()` writes `menu.style.left/top/right/bottom`; browser serialises `style="inset: 46px auto auto 1028px;"`. | Shell-spec §11 / audit D6 say no inline styles. | Computed runtime: `inlineStyle: "inset: 46px auto auto 1028px;"`. `index.html` has none. | Use CSS custom properties (`--menu-x/--menu-y`) set on the element, or an anchor-positioned popover. | DEFERRED |
| P2-05 | P2 | Tests | Contract tests assert DOM structure but not that a moved node keeps the state the owner writes. | A test that toggles SAM/hard and re-reads the attribute after a move. | `tests/test_shell_contract.py:223-388` (new Phase 2 block) has no state test; CI green while P1-02 is live. | Add a DOM/JS contract test (or a Playwright/browser check) for `aria-pressed` survival across More→toolbar. | DEFERRED (partial coverage added) |

---

## 3. Checks A–G

| Check | Verdict | Evidence |
|---|---|---|
| **A1** Commit scope, `main.js` not grown | PASS | `git show --name-only 6544068` → 7 files (`css/shell.css`, evidence README, `i18n.js`, `index.html`, `js/features/toolbar-overflow.js`, `js/main.js`, `tests/test_shell_contract.py`). `js/main.js` = 11 675 lines before and after (`git show 9344ef8:js/main.js`), diff is the import on the existing line. `check_ui_rules`: `main_js_lines 12383 / 12421 (-38)`. |
| **A2** No Phase 3 | PASS | Diff adds only `#toolbarMore*` CSS/DOM/JS. No `.c-rail`, no `.c-inspector`, no tags move, no status bar, no new data animation. |
| **A3** No deps / version / changelog | PASS | `git diff 9344ef8 6544068 -- version.py package.json js/changelog.js requirements.txt requirements.lock css/components.css style.css js/theme.js` → empty. |
| **A4** Untracked evidence not staged | PASS (note) | `git status --short` → no staged files; 17 PNGs under `evidence/2026-11-25-phase2/` are `??` (never committed); audit folder `??`. |
| **B1** 19 commands in the planned zones | PASS | Runtime: 19 `[data-action]` nodes in `header.c-toolbar`, 19 unique. Manifest: 3 permanent (`autolabelBtn`, save group, `skeletonModeBtn`), 3 optional (`samBtn`, `freezeBtn`, `hardBtn`), 8 in `#toolbarMoreGroup`, trailing `exportBtn`, `pipelineBtn`, 3 contextual (`bulkTagBtn`, `fileOpsBtn`, `cancelOpBtn`). |
| **B2** No command both in toolbar and More | PASS | `placement` at 1280 = all `center`; at 1100 = all `more`; never both. Runtime action counts 19/19 unique, 0 duplicates. |
| **B3** More is not a command | PASS | `#toolbarMoreBtn`: `data-action=null`, `aria-haspopup="menu"`, `aria-controls="toolbarMoreMenu"`, `aria-expanded="false"`, `aria-label="Ещё"`, `data-tooltip="Ещё команды"`. |
| **B4** Single primary, More after it | PASS | `#pipelineBtn` has `c-button--primary`; it is the only primary in the header; `index.html:180` before `:183`. |
| **B5** Menu inside the toolbar, role=menu, group inside | PASS | `#toolbarMoreMenu` is a child of `header.c-toolbar.toolbar`, `role="menu"`, `hidden`; `#toolbarMoreGroup` is its child. Runtime `menuInside: true`. |
| **B6** No kbd chips in the dense toolbar | PASS | No `c-button__kbd` inside the header; shortcuts live in `data-tooltip`/`data-i18n-tooltip` (`toolbar.autolabel.title`, `toolbar.skeleton.title`, `toolbar.sam.title`, …) and as `kbd` in the menu rows (`C`, `⌘\`); the shortcut sheet is untouched (`js/main.js` diff = 1 import line). |
| **C1** ResizeObserver: no loop warning, no clones | PASS | Console on load: 1 log (`[video/capabilities]`), no errors/warnings. Expando written on `#samBtn` before the move survived the move (`samMark: 1`) → same node. |
| **C2** 1280/1440/1920: optional in centre, one row, centre ±2px, all visible | PASS | 1280: centre offset `0.0`, 6 controls + divider, toolbar `52px`; 1440 and 1920: offset `0.0`; `docSW == docCW`; More/Export/Pipeline right edges 1268/1428/1908 ≤ viewport. |
| **C3** 1180/1179/1100: optional in More, centre = permanent | PASS | 1182 → `center`; 1180, 1179, 1100 → `sam:more,freeze:more,hard:more`; centre = `autolabelBtn`, save, `skeletonModeBtn`; toolbar 52px, no second row, zone `scrollWidth == clientWidth`. |
| **C4** 1024: permanent visible, tour steps 4/5/7 highlight them | PASS | 1024: permanent visible. Tour: step 4 spotlight `x=409 w=129` over `#autolabelBtn` `x=415 w=117`; step 5 `x=575 w=40` over `#skeletonModeBtn` `x=581 w=28`; step 7 `x=530 w=40` over save `x=536 w=28` (spotlight = target + 6px). Screenshot `1024x768-reduced-tour-step4.png`. |
| **C5** 980/979: permanent visible, no second row, subtitle N/A | PASS | Both widths: placement `more`, centre = 3 permanent, offset `0.0`, one row. No subtitle element exists in the toolbar (`index.html:138` is a single `#toolbarTitle`), so the ≤980 subtitle rule is N/A. |
| **C6** 860/859: permanent visible, More/Export/Pipeline not clipped, everything reachable | PASS | 860: `moreRight 848`, `pipelineRight 816`, export `right 650`, all < 860; centre 3; menu 11 rows; 859 identical minus 1px. All 19 actions exist; 5 contextual are hidden by their own display logic. |
| **C7** No page h-scroll, no overlaps, no clipping | PASS | `docSW == docCW` at all 11 widths; overlap scan (excluding ancestor/descendant) at 1280 and the width sweep → `[]`; zones `sw == cw`. |
| **C8** Resize while More open: no move, no focus loss; reflow after close | PASS | 1100 open (focus `toggleSamMode`) → resize 1280: placement stays `more`, menu repositions to `x=1026 right=1268` (in viewport), focus still `toggleSamMode`. Escape → placement `center`, `rows 8`, focus `toolbarMoreBtn`, `hidden=true`. |
| **C9** Placeholder restore order | PASS | Centre order before `[autolabelBtn, save-wrap, toolbar-divider, skeletonModeBtn, samBtn, freezeBtn, hardBtn]`; at 1100 `[autolabelBtn, save-wrap, toolbar-divider, skeletonModeBtn]`; after widen → identical to before. Group order `samBtn, freezeBtn, hardBtn, runAsyncAutolabel, clearBoxes, streamsBtn, tracksBtn, videoPlayerBtn, trackMgmtBtn, webhooksBtn, focusModeBtn`. |
| **D1** Click opens/closes; `aria-expanded` and `hidden` in sync | PASS | `false/true` → click → `true/false` (`is-open`) → click → `false/true`, at 1280, 1100, 1024, 860. |
| **D2** One menu at a time | **FAIL** | More→Export works (export click closes More via the outside handler), Export→More does not: `#exportMenu` stays `display:block`, `aria-expanded="true"`. See P1-01. |
| **D3** Escape and outside click close, focus returns to the trigger | PASS | Escape: `expanded=false`, `hidden=true`, `activeElement=toolbarMoreBtn`. Outside click: same. Real `press_key("Escape")` confirms. |
| **D4** ArrowUp/Down, Home/End; focus visible | PASS | Synthetic + real keys: `ArrowDown` → `clearBoxes`, `End` → `toggleFocusMode`, `Home` → `runAsyncAutolabel`, `ArrowUp` from first → `toggleFocusMode`. Focus outline `solid 1.6px rgb(0,113,227)` offset `1.6px` (the app's standard ring). Disabled `#freezeBtn` is skipped by navigation. |
| **D5** Menu position at 1280/1024/860 | PASS | 1280: `x=1028 y=46 right=1268 bottom=280`; 1024: `right=1012 bottom=368`; 860: `x=608 right=848 bottom=368`; all inside the viewport; `max-height: 520px`, `overflow-y: auto`. |
| **D6** Rows 26–28px, label left, shortcut right, solid, z 50, no inline styles | PASS (note) | Rows `28px`; icon `x=1040.8`, label `x=1064.8`, kbd `right=1255.2` = row right − 8; `background rgb(255,255,255)` (light) / `rgb(28,28,30)` (dark), `backdrop-filter: none`, `z-index: 50`, `border-radius: 10px`. HTML has no inline style; runtime `inset` → P2-04. |
| **D7** Clicking a menu row does not clear the box selection | PASS | With `#boxes .box` selected (`class="box selected"`): pointerdown on `openTracksModal` row → still `box selected`, menu stays open. Control: same pointerdown on `.c-content` → `class="box"`. `js/main.js:10638` ignores `.toolbar` and the menu is a descendant. |
| **D8** Every row runs its own action | PASS (one env-limited) | `openStreamMgmtModal`→`streamMgmtModal`; `openTracksModal`→`tracksModal`; `openTrackMgmtModal`→`trackMgmtModal`; `openWebhooksModal`→`webhooksModal`; `clearBoxes`→boxes 1→0; `toggleFocusMode`→`data-focus-mode`; `toggleHardCurrent`→`is_hard`; `runAsyncAutolabel`→`POST /api/v2/projects/1/autolabel` (503: no ML service in the audit instance). `openVideoPlayerFromCurrent` fired but produced no modal (no video in the dataset). Destructive clicks were on the DB copy. |
| **D9** disabled / aria-pressed / data-expert-only survive the move | **FAIL** | `disabled=true`, `data-expert-only="true"` survive on `#freezeBtn` in More; `aria-pressed` does not survive correctly — see P1-02. |
| **D10** Simple mode hides expert-only rows, menu still works | PASS | `data-ui-mode=simple`: hidden `samBtn`, `freezeBtn`, `runAsyncAutolabel`, `streamsBtn`, `trackMgmtBtn`, `webhooksBtn`; visible `hardBtn`, `clearBoxes`, `tracksBtn`, `videoPlayerBtn`, `focusModeBtn`; menu opens, `ArrowDown` → `clearBoxes` (hidden rows skipped). |
| **E1** Trash: view/back, badge, drag, lid, undo | PASS (partial) | 1 `#trashToggleBtn`, 1 `#trashBadge`, 1 `#i-trash-lid`, 1 `.c-trash-target`, button in `.sidebar-trash` in the Projects header; click → `viewMode=trash`, title “Содержимое корзины”, `aria-pressed=true`; click again → “Изображения”, `aria-pressed=false`. Pointer drag/undo **not** exercised (see §6); frozen modules unchanged. |
| **E2** Save indicator clean/dirty/saved, 420ms pulse | PASS (partial) | `class="save-indicator clean"`, `#saveIndicatorText="Все изменения сохранены"`, `aria-label` same. The 420 ms pulse timing was not measured. |
| **E3** Attr bar / tags unchanged | PASS | `#attrBar` 1, `#tagChipsBar` 1, `#attrBar` still in `.main` (Phase 4), `display none → flex` on image select, 9 `data-action` controls inside; no diff in `attr-bar.js`, `tagChips` code. |
| **E4** Focus mode, canvas, letterbox, coordinates | PASS | `data-focus-mode` toggles; `#canvasHost`/`#canvasViewport` present; uploaded image stored as `640×640` with `original_width=1280`, `original_height=800`; box rendered at `left 192 / top 192 / 128×128` for `x=0.3 y=0.3 w=0.2 h=0.2` (0.3·640, 0.2·640). No file in the golden-contract path changed. |
| **E5** Modals/menus/tooltips, console, network | PASS | Modals open from the More rows; `#global-tooltip` shows “Ещё команды” on the More trigger; console on reload = 1 log, 0 errors; network on reload = 84 requests, all 200/304, 0 failures. |
| **F1** RU/EN, no clipping | PASS | RU and EN menu labels render; `labelClipped=false` for all 11 rows at 1024 EN and all 8 at 1280 EN; centre/trailing `scrollWidth <= clientWidth`. |
| **F2** No hardcode; i18n gates | PASS | All 30 `data-i18n*` keys in the header exist in both dictionaries; `check_i18n.py` → OK (0); `test_i18n_contract` green; new keys added to RU and EN. |
| **F3** Names and tooltips | PASS | Trigger `aria-label="Ещё"` + tooltip; menu `aria-label="Дополнительные команды"`; every row has a text label. (`aria-checked` state is wrong — P1-02.) |
| **F4** Focus ring, tab order, return, no trap | PASS | Ring `solid 1.6px accent` offset `1.6px`; real `Tab` closes the menu and focus lands on the next control (`openVersions`) — no trap; Escape returns to the trigger. |
| **F5** Contrast light/dark, reduced motion | PASS | Light 16.83:1, dark `rgb(245,245,247)` on `rgb(28,28,30)`; reduced motion: `transform: none`, `transition-property: opacity`, duration `1e-06s` (instant, full state). |
| **G1** shell.css tokens, no raw hex/`!important`/`transition: all` | PASS | Added block uses `var(--…)` only; no hex, no `!important`, no `transition: all`; `--control-sm 28px`, `--radius-sm 6px`, `--dur-fast 120ms`. |
| **G2** Contract test catches move/dup/loss | PASS (gap) | `test_every_toolbar_action_is_unique`, `test_more_commands_left_the_center_and_trailing_zones`, `test_more_group_holds_manifest_more_commands`, `test_toolbar_center_marks_permanent_and_optional_nodes` would fail on a loss, a duplicate or a zone leak. No runtime/state test → P2-05. |
| **G3** All gates | PASS | See §6. |
| **G4** `main.js` lines / globals / UI debt | PASS | `main_js_lines 12383/12421 (-38)`; `window_globals 516/517 (-1)`; `inline_css 300/300`, `important_css 78/78`, `raw_hex 79/79`, `patch_tags 267/267`, `emoji 0/0`, `cyrillic_html 0/0`. |
| **G5** Evidence README exists, PNG untracked | PASS (note) | README exists and is committed (`6544068`), but two statements are false (P2-03). 17 PNGs are untracked — never committed. |

---

## 4. Measurements by width / theme

Isolated instance, RU, expert, light unless stated. `innerWidth` reported by the
browser; DPR 1. Menu rows: 28px.

| Requested | innerWidth | Toolbar h | Centre controls | SAM/freeze/hard | Centre offset | docSW/CW | Zone overflow | More/Export/Pipeline right |
|---:|---:|---:|---|---|---:|---|---|---|
| 1920 | 1920 | 52px | 6 + divider | centre | 0.0 | 1920/1920 | none | 1908 / 1710 / 1876 |
| 1440 | 1440 | 52px | 6 + divider | centre | 0.0 | 1440/1440 | none | 1428 / 1230 / 1396 |
| 1280 | 1280 | 52px | 6 + divider | centre | 0.0 | 1280/1280 | none | 1268 / 1108 / 1236 |
| 1181 | 1182 | 52px | 6 + divider | centre | −0.2 | 1182/1182 | none | 1170 / 972 / 1138 |
| 1180 | 1180 | 52px | 3 + divider | **More** | 0.0 | 1180/1180 | none | 1168 / 970 / 1136 |
| 1179 | 1179 | 52px | 3 + divider | **More** | 0.1 | 1179/1179 | none | 1167 / 970 / 1135 |
| 1100 | 1100 | 52px | 3 + divider | **More** | 0.0 | 1100/1100 | none | 1088 / 890 / 1056 |
| 1024 | 1024 | 52px | 3 + divider | **More** | 0.0 | 1024/1024 | none | 1012 / 814 / 980 |
| 980 | 980 | 52px | 3 + divider | **More** | 0.0 | 980/980 | none | 968 / 770 / 936 |
| 979 | 979 | 52px | 3 + divider | **More** | 0.1 | 979/979 | none | 967 / 770 / 935 |
| 860 | 860 | 52px | 3 + divider | **More** | 0.0 | 860/860 | none | 848 / 650 / 816 |
| 859 | 859 | 52px | 3 + divider | **More** | 0.1 | 859/859 | none | 847 / 650 / 815 |

Menu geometry (open): 1280 `1028×46, 240×233.6`, right 1268; 1024 `right 1012,
bottom 368`; 860 `right 848, bottom 368` (11 rows, `max-height 520px`).
Themes: light `#fff`, dark `rgb(28,28,30)`, both `backdrop-filter: none`.
Reduced motion: `transform: none`, `transition-property: opacity`,
duration `1e-06s`. Contrast 16.83:1 (light).

---

## 5. Screenshots

All in `docs/design/apple-pro-shell/evidence/2026-11-25-phase2-audit/`:

| File | What it shows |
|---|---|
| `1280x800-light-closed.png` | 1280 light, one row, 6 centre controls, trailing Export/Pipeline/More |
| `1280x800-light-more.png` | 1280 light, More open (8 rows) |
| `1280x800-light-more-en.png` | 1280 EN, More open |
| `1280x800-dark-more.png` | 1280 dark, More open |
| `1280x800-light-two-menus-open.png` | **P1-01**: Export popover open **and** More open; Export covers More |
| `1280x800-light-hard-stale-pressed.png` | **P1-02**: `#hardBtn` accent-blue in the toolbar while the image is not hard |
| `1100x800-light-more.png` | 1100: SAM/freeze/hard above the row divider; freeze disabled; focus ring on SAM |
| `1024x768-light-more.png` | 1024: 11 rows, menu inside the viewport |
| `860x800-light-more.png` | 860: menu clamped, trailing group intact |
| `860x800-dark-more.png` | 860 dark |
| `1024x768-reduced-tour-step4.png` | 1024, reduced motion, tour step 4 spotlight on `#autolabelBtn` |

---

## 6. Commands (actual output)

```
pytest -q -m "not slow and not ml"                -> 510 passed, 3 skipped in 65.96s
pytest -q tests/test_shell_contract.py            -> 24 passed in 1.13s
pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                                  -> 18 passed in 6.92s
ruff check .                                      -> All checks passed!   (exit 0)
scripts/check_ui_rules.py                         -> OK: no UI debt regression (exit 0)
     emoji 0/0, inline_css 300/300, important_css 78/78, patch_tags 267/267,
     raw_hex_css 79/79, cyrillic_html 0/0, window_globals 516/517 (-1),
     main_js_lines 12383/12421 (-38)
scripts/check_i18n.py                             -> OK: no new untranslated strings (baseline 0) (exit 0)
npm run typecheck:features                        -> tsc --noEmit ... (exit 0)
```

ID / action diff `9344ef8 → 6544068` (parsed `index.html`):

```
REMOVED_IDS      []
ADDED_IDS        ['i-ellipsis', 'toolbarMoreBtn', 'toolbarMoreGroup', 'toolbarMoreMenu']
REMOVED_ACTIONS  []
ADDED_ACTIONS    []
start-tag changes for ids present in both:
  focusModeBtn: aria-pressed 'false' -> None
```

Duplicate ids: none before, none after.

---

## 7. Not verified, and why

1. **Drag an image row to the trash (pointer drag, 6px threshold, ghost, lid,
   toast/undo)** — not exercised. `drag-trash.js` / `drag-geometry.js` are
   byte-identical to Phase 1, but the behaviour was not reproduced in this run.
2. **Save indicator 420ms pulse and save round-trip** — only the static
   `clean` state was read; the pulse timing was not measured.
3. **`bulkTagBtn` / `fileOpsBtn` / `cancelOpBtn` visible states** — the audit
   instance has one image and no running operation, so their show-conditions
   were not reachable (same as the Phase 2 report).
4. **Lighthouse / a11y-tree audit** — not run; the report's 92 score was not
   reproduced.
5. **`prefers-reduced-transparency`, `forced-colors`, `prefers-contrast`** —
   not emulated in this pass.
6. **500-row performance / frame budget** — the audit instance has one image.
7. **`openVideoPlayerFromCurrent` and `toggleSamMode` real effect** — no video
   and no SAM model in the isolated instance (`SAM` toggle did not change
   `aria-pressed`, i.e. mode never turned on).
8. **Keyboard-only pass in a screen reader** — not run; only focus movement and
   the focus ring were checked in Chrome.
9. **1920/1440 dark and 980/979 screenshots** — measured in the DOM, not
   captured.
10. **`html[lang]` after an EN boot** — `html lang="ru"` while the UI is English;
    `i18n.js` and its boot path were not changed by Phase 2, so this is
    pre-existing, but it was not reproduced against `9344ef8`. Out of Phase 2
    scope; recorded as a note.

---

## 8. Debts that do not block Phase 3

- P2-01 (state tint), P2-02 (mojibake), P2-03 (README claims), P2-04 (inline
  `inset`), P2-05 (state test gap).
- Phase 1 carry-overs still open: `#sidebarToggleBtn` is a disabled placeholder
  (`index.html:132-137`, Phase 3), `header[role=toolbar]` has no group names
  (`aria-label` on the bar only), the legacy inline `display:none` on
  `#bulkTagBtn` / `#fileOpsBtn` / `#cancelOpBtn`.
- Pre-existing, not Phase 2: `html[lang]` not updated on boot in EN;
  `#exportBtn`'s legacy `.sort-menu` closer (the c-popover close path itself
  syncs `aria-expanded`, verified).

---

## 9. Recommendation

Phase 2 is structurally sound: the 19-command set is intact and unique, the
overflow is lossless and restores in order, the tour and the box-selection
guard work, and every gate is green. It is **not** ready to hand to Phase 3
unchanged, because Phase 3 extends exactly the two invariants that fail here:

1. **Fix P1-01** — replace the hand-written `closeOtherPopovers()` list with a
   single close path for every popover/menu, so “one at a time” holds when the
   rail panels arrive. Verify Export→More **and** More→Export, plus
   bulk/file/palette.
2. **Fix P1-02 (with P2-01)** — one state attribute per toggle, mirrored only
   in the open direction; restore must not overwrite the owner's value. Re-add
   `aria-pressed` to `#focusModeBtn`. Verify a full ON→OFF→resize cycle for
   SAM, hard and focus mode at 1100→1280.
3. Add the state/round-trip assertion from P2-05 so this cannot regress.

After those two fixes and a re-run of the gates, Phase 3 can start; nothing in
this audit touches rail, inspector, tags or the golden contracts.

---

## 10. Fix pass — 2026-11-25

Commit `3c76a31` `fix(shell): address phase 2 audit findings` — 4 files, +91/−13:
`index.html`, `js/features/toolbar-overflow.js`, `js/features/w2b/menus.js`,
`tests/test_shell_contract.py`. `AUDIT.md` and PNGs were not committed.
No frozen file, no `main.js` line, no Phase 3 surface, no new command, no new
`data-action`, no `!important`/raw hex/emoji/`window.*`.

### P1-01 — FIXED

**Reproduction (before):** clean state at 1280 light; real click Export →
`#exportMenu display:block`; focus `#toolbarMoreBtn` + **real Enter** → More
opens and `#exportMenu` stays `display:block` (`aria-expanded="true"`).
A mouse click on More closed Export (the popover closes on `pointerdown`), so
the failing path is keyboard activation, which fires `click` only. The audit's
D2 row had only exercised the mouse path for the reverse direction; the fix
pass found that the migrated anchors call `stopImmediatePropagation`, so the
More bubble listener never saw Sort/Export clicks at all.

**Fix:** `js/features/w2b/menus.js` keeps the five migrated popovers in
`menuPopovers` and exports `closeMenuPopovers()`; `openMenu()` reaches it
through `closeOtherPopovers()`. The More outside-click listener moved to the
capture phase so it runs before the anchor stops propagation, and it skips
`restoreFocus` when the click landed on another control.

**After (real input, 1280):**

| Sequence | Export | More | Focus |
|---|---|---|---|
| mouse More → mouse Export | open (`block`) | closed | `exportBtn` |
| mouse Export → mouse More | closed (`none`) | open | menu row |
| keyboard More → keyboard Export | open | closed | `exportBtn` |
| keyboard Export → keyboard More | closed | open | menu row |
| plain outside click | closed | closed | `toolbarMoreBtn` (D3 kept) |

Sort is a migrated popover too: keyboard Sort then keyboard More → Sort
`display:none`, More open.

**Screenshot:** `after-1280x800-light-export-only.png`.

**Test:** `test_more_closes_the_migrated_popovers` (menu owner exposes the
close path, `toolbar-overflow.js` imports and calls it).

### P1-02 — FIXED

**Reproduction (before):** 1100, image selected. Keyboard open More, keyboard
toggle `#hardBtn` ON, open again (`aria-checked="true"`), toggle OFF →
`aria-checked` stays `"true"` with `class active=false`; re-open keeps `"true"`.
Escape then resize to 1280 → `#hardBtn` back in the centre with
`aria-pressed="true"`, `class active=false`, computed `color: rgb(0,113,227)`
(accent) while `is_hard=false`. `#focusModeBtn` ON→OFF left
`aria-checked="true"` with `data-focus-mode="0"`.

**Fix:** `setMenuRole()` now computes the mirror from `aria-pressed` / `.active`
only, never from `aria-checked`, and never removes `aria-pressed`. Restore drops
only `role` and `aria-checked`. `#focusModeBtn` gets `aria-pressed="false"` back
in the markup. Net −2 lines of state juggling.

**After (real keyboard, 1100 → 1280):**

| Step | `#hardBtn` in More | |
|---|---|---|
| ON, menu closed | `active=true`, `role=menuitem` (mirror not yet applied) | transient, hidden |
| ON, re-opened | `role=menuitemcheckbox`, `aria-checked="true"` | correct |
| OFF, menu closed | `active=false`, `aria-checked` still `"true"` | transient, hidden |
| OFF, re-opened | `aria-checked="false"` | correct |
| resize 1280 | `pressed=null`, `checked=null`, `role=null`, `active=false`, `color: rgb(29,29,31)` | correct |
| focus ON → OFF | `pressed=false`, `checked=false`, `data-focus-mode="0"` | correct |
| SAM move 1280→1100→1280 | `aria-pressed="false"` at every step; mirror only in the menu | correct |

The transient line is the async `toggle_hard` response: the 0 ms mirror runs
before the class changes, but the row is hidden and every open re-syncs from
the live class.

**Screenshot:** `after-1280x800-light-hard-restored.png`.

**Tests:** `test_focus_mode_keeps_its_owner_state_attribute`,
`test_more_menu_mirrors_state_instead_of_owning_it`.

### P2 — DEFERRED

P2-01 (state tint specificity), P2-02 (mojibake; also present in the
`toolbar-overflow.js` header), P2-03 (Phase 2 README claims — both are true
again after the P1 fixes, so no edit was needed), P2-04 (runtime inline
`inset`), P2-05 (runtime state test). No owner "fix now"; untouched.
P2-05 gained the two static guards above but still lacks a runtime toggle test.

### Gates after the fix

```
pytest -q -m "not slow and not ml"        -> 513 passed, 3 skipped in 65.02s
pytest -q tests/test_shell_contract.py    -> 27 passed in 1.05s
pytest -q test_ui_rules + design_tokens + i18n_contract
                                          -> 18 passed in 5.95s
ruff check .                              -> All checks passed!
check_ui_rules.py                         -> OK, no debt regression
   emoji 0/0, inline_css 300/300, important_css 78/78, patch_tags 267/267,
   raw_hex_css 79/79, cyrillic_html 0/0, window_globals 516/517,
   main_js_lines 12383/12421
check_i18n.py                             -> OK (baseline 0)
npm run typecheck:features                -> exit 0
```

### Browser matrix after the fix

1440 / 1920 / 1182 / 1180 / 1179 / 1100 / 1024 / 980 / 979 / 860 / 859 →
toolbar `52px`, one row, `docSW == docCW`, no zone overflow, no overlaps,
centre offset ≤ 0.2 px; optional in the centre above 1180 and in More at
≤1180, back in the original order after widening. Dark menu
`rgb(28,28,30)`, no backdrop, z 50, rows 28 px. EN labels not clipped
(8 rows at 1280, 11 at 1024). Simple mode hides expert rows, menu and keyboard
nav still work. Reduced motion: `transform:none`, opacity only. Resize while
open: nodes stay put, menu repositions, focus kept, reflow on close. Tour
1280/1024: spotlights on the visible permanent nodes. Box selection survives a
menu row activation. Trash view/back, save indicator, attr bar and tags
unchanged; console 1 log, 0 errors; network 0 failed requests.

### Risks / notes

- The `#hardBtn` mirror stays one async tick behind while the menu is closed;
  hidden, and re-synced on every open. A MutationObserver would remove it if
  the owner wants it gone (P2 class, not blocking).
- P2-01 means a toggled row still has no accent tint inside More at ≤1180.
- `js/changelog.js` was not updated: the instruction scoped the commit to code,
  tests, i18n and CSS, and Phase 2 did not add an entry either.
- Ready for re-audit: **yes** — both P1s are fixed on the real input paths and
  the gates are green.


---
