# Phase 2 evidence — toolbar composition and More overflow

- **Change:** `feat(shell): add toolbar More menu and overflow`
- **Branch / parent:** `V16-Beta`, parent `da1ecc5` (`Audit phase 1`).
- **Scope:** `index.html`, `css/shell.css`, `js/features/toolbar-overflow.js`,
  `js/main.js` (import on an existing line, no growth), `i18n.js`,
  `tests/test_shell_contract.py`, this README.
- **Frozen files untouched:** `js/features/view-transition.js`,
  `drag-trash.js`, `drag-geometry.js`, `w2a/save-indicator.js`, `attr-bar.js`,
  `sidebar-rows.js`, `list-keyboard.js`, `w2b/trash-view.js`, `style.css`,
  `css/components.css`. `#trashToggleBtn`, `#saveIndicator`, `#attrBar`,
  `#tagChipsBar` are byte-identical.
- **Phase 1 audit:** `evidence/2026-11-25-phase1-audit/AUDIT.md` → P0 0, P1 0,
  verdict PASS WITH FINDINGS, “Phase 2 may start”. Phase 2 closes F-06
  (toolbar overlap ≤1180) and F-08 (contract coverage for zones/containers).

## Environment

- Windows 11, Python `C:\Program Files\Python313\python.exe` 3.13.1, Chrome
  via `chrome-devtools` MCP, DPR 1.
- Isolated instance: `127.0.0.1:8012`, `DATA_ROOT=%TEMP%\pdb-phase2`,
  `DB_PATH=%TEMP%\pdb-phase2\data\phase2.db`, `DB_ENGINE=sqlite`.
  The user server on `:8000` and `data/dataset.db` were not touched.
- Viewports measured with `Emulation.setDeviceMetricsOverride`
  (`WxHx1`), so `window.innerWidth` equals the requested width. Emulation
  applies asynchronously and Chrome throttles `requestAnimationFrame` while the
  automated window is occluded, so every measurement waited until the overflow
  state matched the width (poll, up to 6 s) before reading. This is a harness
  property, not product behaviour: in a focused window the `ResizeObserver`
  frame runs at display rate.

## Commands (actual output)

```
pytest -q -m "not slow and not ml"        -> 510 passed, 3 skipped in 68.18s
pytest -q tests/test_shell_contract.py    -> 24 passed in 1.16s
pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                          -> 18 passed in 6.23s
ruff check .                              -> All checks passed!
scripts/check_ui_rules.py                 -> OK: no UI debt regression
   emoji 0/0, inline_css 300/300, important_css 78/78, patch_tags 267/267,
   raw_hex_css 79/79, cyrillic_html 0/0, window_globals 516/517 (-1),
   main_js_lines 12383/12421 (-38)
scripts/check_i18n.py                     -> OK (legacy baseline: 0)
npm run typecheck:features                -> exit 0
```

`js/main.js` line count is unchanged: the module import was appended to the
existing `w2b`/`m4` side-effect line.

## Browser matrix

One row, `52px` toolbar, no page scroll, no zone `scrollWidth > clientWidth`,
no centre/trailing overlap, centre offset `0px`, 19 `data-action` nodes at
every width.

| Width | Centre items | SAM / freeze / hard | Notes |
|---:|---:|---|---|
| 1920 | 7 | toolbar | offset 0 |
| 1440 | 7 | toolbar | offset 0 |
| 1280 | 7 | toolbar | primary + More trailing |
| 1182 | 7 | toolbar | last width above the threshold |
| **1180** | **4** | **More** | threshold (`<= 1180`) |
| 1179 | 4 | More | boundary, no flicker |
| 1100 | 4 | More | |
| 1024 | 4 | More | tour steps 4/5/7 target the visible nodes |
| 980 | 4 | More | permanent centre items stay |
| 979 | 4 | More | boundary |
| 860 | 4 | More | More + trailing not clipped |
| 859 | 4 | More | boundary |

Centre after overflow: `Авторазметка`, save (with dot), divider, `Скелет`.
`#autolabelBtn`, the save group and `#skeletonModeBtn` carry
`data-toolbar="permanent"` and never move (D19).

## More menu behaviour

Verified in the browser at 1280 and 1100:

- open: `aria-expanded="true"`, `hidden` removed, focus on the first row;
  `ArrowDown/ArrowUp`, `Home`, `End` move through the visible rows;
- `Escape` closes and returns focus to `#toolbarMoreBtn`; `hidden` and
  `aria-expanded="false"` stay in sync;
- outside click closes; one menu at a time (opening More closes export/bulk/file
  and custom selects; clicking export closes More);
- clicking a row runs the command through the existing `data-action`
  delegation and closes the menu; focus returns to the trigger only when no
  modal opened (checked with `runAsyncAutolabel`, which returns focus; `Tracks`
  and the other modal commands keep the modal focus);
- resize while open: the menu is repositioned inside the viewport and the
  reflow is deferred — at 1100 with the menu open, SAM stayed in the centre
  until the menu closed, then moved to More. Verified.
- locale switch with the menu open updates every label through
  `applyI18nToDOM`.
- the menu is inside `header.c-toolbar` (`.toolbar`), so the global box
  deselect in `js/main.js` ignores clicks on its rows.

Rows: `role="menuitem"`. Toggle rows (focus mode, and SAM/hard once they
overflow) become `role="menuitemcheckbox"` with `aria-checked`; the legacy
`aria-pressed` those commands carry is mirrored into `aria-checked` and removed
while the row is a menu item, then restored when SAM/hard return to the
toolbar. Verified round trip: at 1100 the row reads
`role=menuitemcheckbox, aria-checked=false`; back at 1280 it reads
`no role, aria-pressed=false` in the centre, in the original order.

## Accessibility / console / network

- Lighthouse snapshot: 92 at 1280 and at 1100 with the More menu open (and 92
  with it closed). Failed audits: `aria-required-children` (`#imageList`, an
  empty listbox in this data-less instance), `target-size` (author link),
  `meta-description`, `agent-accessibility-tree` (`header[role=toolbar]` —
  Phase 1 F-03). The More menu is never among them, so this change adds no
  accessibility failure. Phase 1 reported 97 because its instance had an image
  loaded, so `#imageList` had children.
- Console: one log (`[video/capabilities]`), no errors from Phase 2 code.
- Network: 83 requests, all `200`, none failed.
- Pre-existing F-05 reproduced: after the tour completes, a later window
  resize throws `Cannot read properties of undefined (reading 'el')` in
  `_tourRender`. The tour code is not in this diff (`js/main.js` changed one
  import line), and the same trace is recorded in the Phase 1 audit.
  Consequence for this phase: the console is clean except for that known,
  deferred defect.

## Reduced motion

`prefers-reduced-motion: reduce`: the menu computes
`transition-property: opacity` and `transform: none` (no travel). Normal mode:
`opacity, transform` over `--dur-fast` (`0.12s`).

## Screenshots

Untracked by request (PNG needs owner approval before commit). Viewport
captures, not full page:

| File | What it shows |
|---|---|
| `1280x800-light-closed.png` | 1280 light, full centre, More closed |
| `1280x800-light-more.png` | 1280 light, More open (8 commands) |
| `1280x800-light-more-en.png` | 1280 EN, More open |
| `1280x800-dark-closed.png` | 1280 dark, closed |
| `1280x800-dark-more.png` | 1280 dark, More open |
| `1440x900-light-closed.png` | 1440 light |
| `1920x1080-light-closed.png` | 1920 light |
| `1180x800-light-closed.png` | 1180 light, centre = autolabel/save/skeleton |
| `1180x800-light-more.png` | 1180, SAM/freeze/hard above the divider |
| `1180x800-light-more-simple.png` | 1180 simple mode: expert-only rows hidden |
| `1179x800-light-more.png` | boundary below the threshold |
| `1100x800-light-more.png` | 1100 |
| `980x800-light-more.png` | 980 |
| `1024x768-light-closed.png` | 1024 (tour width) |
| `860x800-light-closed.png` | 860 closed |
| `860x800-light-more.png` | 860, menu clamped to the viewport |
| `860x800-dark-more.png` | 860 dark, menu open |

## Deliberate decisions

- **`#hardBtn` carries the divider** between overflowed tools and static
  commands (`border-bottom` in the More group). It is the last row the manager
  inserts and the only optional tool visible in simple mode, so the divider is
  correct in both modes with no state attribute to keep in sync.
- **Clear got the existing `#i-eraser` symbol.** It was text-only in the
  toolbar; a menu row without an icon would break the icon gutter shared by the
  other rows. No new symbol, no new command.
- **Shortcut chips removed from the dense toolbar** (`A`, `C`); the strings
  live in the tooltips (`toolbar.autolabel.title`, `toolbar.clear.title`,
  `toolbar.skeleton.title`, `toolbar.sam.title`, `toolbar.freeze.title`,
  `toolbar.hard.title`, `toolbar.focus.title`), in the More rows (`C`, `⌘\`) and
  in the unchanged shortcut sheet.
- **Width decision uses `toolbar.clientWidth`**, not `window.innerWidth`: on a
  resize the two can disagree for one frame and the toolbar is what overflows.
- Left as-is: `#cancelOpBtn` keeps its legacy inline `display:none` (removing it
  is a separate cleanup and would move the `inline_css` ratchet).

## Known limitations / N/A

- **Subtitle at ≤980: N/A.** There is no subtitle element in the toolbar; none
  was added in Phase 2.
- **Open-upwards placement** is implemented (space check below the trigger) but
  could not be exercised: the toolbar sits at the top of the viewport, so the
  menu always has room below.
- **`toolbar.sam.title` overwrite:** binding the existing i18n key to the SAM
  tooltip means a language switch replaces the tooltip that `_checkSamModel`
  appends the model name to (`… · mobile_sam.pt`) until the next reload. The
  alternative was leaving a hardcoded RU tooltip in the EN UI (F-07), which
  AGENTS §4.6 forbids for a control this phase touches.
- **`#exportBtn` can keep a stale `aria-expanded="true"`** after an outside
  click: the legacy global `.sort-menu` closer in `js/main.js` removes the
  class without syncing the attribute. Pre-existing, not introduced here; the
  More trigger always syncs.
- **Contextual `bulkTagBtn` / `fileOpsBtn` / `cancelOpBtn`** stay in trailing
  with their existing display logic; their visible states were not exercised
  (no selection / no running operation), same as Phase 1.
- **Trash, save indicator, attribute bar, tags, tour:** verified only by
  unchanged files/DOM and a smoke pass; the frozen modules were not edited.

## Phase 3 readiness

Yes. One row at every tested width, all 19 commands reachable, permanent tools
stable for the tour, the More container in place for later rail/inspector work,
gates green, and no frozen file touched. Phase 3 (rail, inspector, tags, status
bar) was not started.
