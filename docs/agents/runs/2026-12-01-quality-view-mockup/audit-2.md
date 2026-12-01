# Audit — quality view clickable mockup (round 2, delta)

Auditor: code audit, single deliverable, no product file touched.
Brief: `docs/agents/runs/2026-12-01-quality-view-mockup/brief.md`.
Previous round: `docs/agents/runs/2026-12-01-quality-view-mockup/audit-1.md`.
Deliverable: `docs/design/mockups/quality-view.html` — 2 845 lines (157 blank), 143 029 B.
Inputs read: `AGENTS.md` (§2, §4, §9, §11), `style.css` (`:root`, `html[data-theme="dark"]`
and the motion tokens), the brief, `audit-1.md`, both implementer reports (rounds 1–4),
`journal.md`.
Browser: Chrome, `file:///C:/…/docs/design/mockups/quality-view.html`, CDP at 1280×900 and
1920×1080. No server was started, stopped or contacted.

## Verdict

PASS WITH NOTES

0 × P0, 0 × P1, 0 × P2, 2 × P3 (both new, both cosmetic). All nine audit-1 findings are
closed; P3-6 stays correctly rejected. The two new P3s are consequences of the round-3
rewrite: one invalid end tag in the queue row template (the browser repairs it, the DOM is
correct) and the loss of pointer text-selection inside a row because of the row-wide
`::after` overlay. Neither changes a number, a contract or a decision the owner makes.

## Tree-SHA256

`sha256:8cc681485ed59e491b231e7801dcf6e06668b5f02dd4b9856b01dd8a730dbc86`

Recomputed twice with `python scripts/agent_tree_hash.py --exclude docs/agents/runs` — and
once more with `--exclude …/brief.md` added; all three runs print the **same** line, and it
is identical to the hash the orchestrator recorded after round 4. The audited tree is the
tree the implementer left.

Scope at audit time (`git status --porcelain -uall`):

```
?? docs/agents/runs/2026-12-01-quality-view-mockup/audit-1.md
?? docs/agents/runs/2026-12-01-quality-view-mockup/brief.md
?? docs/agents/runs/2026-12-01-quality-view-mockup/implement-frontend.md
?? docs/agents/runs/2026-12-01-quality-view-mockup/journal.md
?? docs/design/mockups/quality-view.html
```

`git diff --stat` is empty; only `docs/agents/runs/` and `docs/design/mockups/` are
untracked; `Select-String 'quality-view'` over `index.html`, `style.css`, `i18n.js` and
`js/**` → 0 matches. Nothing outside the brief's single file.

## Acceptance re-check

Ten bullets, re-driven today. Evidence is what I saw in this session, not what the reports
claim.

1. **Only new file, `file://`, zero console errors, zero network.** PASS.
   One file in `docs/design/mockups/` (143 029 B). After a full click-through of all seven
   tabs, all eight dialogs, the pilot flow and both verdict states: `list_console_messages`
   → `<no console messages found>`; `list_network_requests` → `1-1 of 1 … GET file:///…/quality-view.html [200]`
   — the document itself. Source scans: `https?://|//cdn` 0, `url(` 0, `<script src` 0,
   `<link|img` 0; the only `href` values are sprite ids.
2. **Sidebar, header, verdict and seven tabs render; tabs switch.** PASS.
   Header «Качество», meta «1 видео · 2 400 кадров · модель yolov8s-pig-v3.pt (18.11.2026)»;
   nav «Кадры 2 400 / Качество 312 / Модели 3 / Экспорт / Настройки»; verdict card with the
   exact headline, sub-line, three chips, badge and «Пилот». Each of the seven tabs selects
   itself and reveals exactly one `.q-panel` with real content (843 / 977 / 957 / 638 / 572 /
   993 / 908 characters).
3. **Confidence slider updates the readout live.** PASS. 19 stops driven through the real
   `input` event; `kept + below = 100,0` at every one, monotone, `0,45 → 93,8% / 6,2%`,
   counts `24 499 из 26 118 · 1 619`.
4. **Queue chips filter; «Показать» jumps with the matching chip.** PASS.
   Rows per chip: all 15 / nobox 4 / dup 4 / lowconf 6 / jump 4 / **id 3** / behavior 3;
   exactly one `aria-pressed="true"` at a time. All five «Где болит» buttons land on
   `tab-queue` with the matching chip active, the right row count and focus on that chip.
5. **All modals open/close; Esc, backdrop, focus return; one at a time.** PASS.
   All eight backdrops are `role="dialog" aria-modal="true"` with an `aria-labelledby` that
   resolves to the visible title; focus enters the panel on open; Esc from the keyboard, the
   footer ×/«Закрыть» and a scrim click each close it and restore focus to the opener
   (verified for recalc, pilot, compare, verdict, frame, evaluate, freeze, rollback). A click
   that starts inside the panel does **not** close. `pilot → «Откатить пилот»` swaps rather
   than stacks (open-count stays 1).
6. **Theme toggle; both themes finished.** PASS. `data-theme` flips light↔dark, body
   `rgb(245,245,247)` ↔ `rgb(0,0,0)`, `aria-label`/`data-tip` swap «Тёмная тема» ↔
   «Светлая тема». Every shared token equals `style.css` (see the token check below); all
   11 mockup-local tokens have both a light and a dark value.
7. **No emoji, `!important`, inline `style=`, stray raw hex, external assets.** PASS.
   `!important` 0, `style=` 0, hex outside the two token blocks **0** (42 hex literals total,
   all inside `:root` 15–103 and `html[data-theme="dark"]` 104–151), `gradient` 0,
   `transition: all` 0.
8. **No horizontal overflow at 1280; holds at 1920.** PASS. 1280 → `scrollWidth 1280`
   `clientWidth 1280`, `#qScroll` 993/993, column 993. 1920 → 1920/1920, column exactly
   1440, left 368 (centred), `#qScroll` 1633/1633.
9. **`prefers-reduced-motion` removes travel.** PASS (CDP emulation): modal
   `transform: matrix(1,0,0,1,0,0)`, transition `opacity 0.08s`; backdrop `opacity 0.08s`;
   panel `q-panel-fade 0.08s`; the state settles complete.
10. **Numbers match the fixture everywhere.** PASS, and the derived captions now come from
    the drawn arrays (see P3-2/P3-3/P3-4 below). Fixture values re-read this round: 2 400 /
    26 118 / 19–27% / 1,4 ч / 22% (13·4·3·2) / 40 пилот / +482 / 96% / 2,1 с / эталон
    0,91·0,48·0,63·0,52·0,78·4,2% / 187·21·34%·41·14·87% / 61%·3,1%·7,8% /
    46·27·12·9·6 / 0,62·0,71·9,4% / 312 = 96+88+121+34+14+27 / 214 исправлено.
    Matrix rows 12 014 / 7 052 / 3 134 / 2 351 / 1 567 = 26 118, diagonal 22 042 = 84,4%.

### Finding by finding (audit-1 → now)

| # | Audit-1 claim | Status | Evidence I saw |
|---|---|---|---|
| P2-1 | worst list has no filename column | **closed** | thead is `Кадр · Файл · Мин. conf · Рамок · Проблемы · [Открыть]`; the file is a `<th scope="row">` button `.q-file.q-fname` with `title`, `max-width:168px`, `text-overflow:ellipsis`, `white-space:nowrap`; row height 44 px, `#qScroll` 993/993 at 1280. |
| P2-2 | frame dialog body was static | **closed** | 2 044 → «Рамок 0», `—` facts, no box table, note «модель не нашла объекты в этом кадре»; 1 760 → 11 boxes, 3 listed, «Показаны первые 3 из 11»; 1 137 → the documented three boxes (0,31 / 0,74 / 0,88, «смена ID» on №2) and the 12,4% note; a worst-list row (871) and queue-only rows (1 256, 93) each describe themselves. |
| P2-3 | clickable `<tr>`, no role, focus lost to `<body>` | **closed** | the `<tr>` carries only `class="is-rowtarget"` (no `data-*`, no role, no tabindex, no handler). A real click on the chips text (CDP click at the tag's centre) opened «Кадр 1 137»; Esc put focus on `BUTTON.q-cellbtn.q-file.q-fname.q-rowbtn[data-frame=1137]`, not body. Keyboard: focus → Enter → dialog → Esc → same button. |
| P2-4 | state B contradicts 214 on the same screen | **closed** | with B active, `/214/` appears nowhere in the card or its dialog (0 hits); B reads «140 исправленных кадров — меньше порога 200» in chip, reason and sources; A shows 214 in chip + reason. A→B→A re-renders to the same strings. Residual (not a contradiction): 140 is an invented number and only the sidebar «Демо» control marks B as hypothetical — see notes. |
| P3-1 | slider snaps to 5, input step 1, integer at 85 | **closed** | `step="5"`; `fmtPct()` prints one decimal at all 19 stops (100,0/0,0 … 58,0/42,0 … 38,4/61,6); thumb text, readout and `aria-valuetext` always agree. |
| P3-2 | per-frame histogram did not imply the caption | **closed** | 24 bins sum 100,0; independent recomputation from the array gives median 11 (cum 51,2% at bin 11), p10 3 (10,4%), p90 19 (92,2%) — the caption prints exactly that, from `quantileBin(DATA.perFrame, q)`. The bars in `#chartPerFrame` are drawn from the same array (heights match the values to ±0,02). |
| P3-3 | 8 of 20 amber vs marker at 0,45 | **closed** | re-binned to 18 × 0,05; drawn chart has 18 bars, **8 amber**, the amber run ends at 44,18% of the axis and the marker centre is at 44,44% — same bin edge; `CONF_BELOW` = sum of the first 8 = 6,2 feeds both the card caption and `BELOW[45]`. |
| P3-4 | «<32 px» band 3 of 15 bars vs 32 px at ~33% | **closed** | 15 log bins; `sizeCut = round((log2 32 − log2 8)/(log2 512 − log2 8) × 15) = 5`; drawn chart has **5 amber of 15** = 33,0% of the axis, first five sum 8,4 — the caption's number. |
| P3-5 | 1 137 not tagged «Смена ID» | **closed** | `DATA.queue[0]` and `DATA.worst[0]` both carry `id`; the chip returns 3 rows (1137, 1395, 1830) and 1137's dialog flags box №2 «смена ID». |
| P3-6 | 17 keypoint rows where the brief said 16 | **rejected, correctly** | the brief now says «a 17-row per-keypoint table» (line 113); the mockup renders 17 rows with the exact `config.py` names; no visible text claims 16 keypoints (the only prose «16» is «Скелет: 16, 15 и 14 точек из 17» — three per-box counts). |

### The claims that are easy to fake

- **P2-2, three different rows.** Opened 2 044, 1 760 and 1 137 from the queue, plus 871
  from the worst list and two queue-only rows. Each title, filename, tag set, four facts,
  box list and note describe that row; the empty-state row hides the box table entirely.
- **P2-3, focus.** Tab to a row → Enter → Esc: `document.activeElement` is the row's
  filename `<button>` (`data-frame="1137"`), not `<body>`. Mouse path: the hit target at the
  index, score and chips cells is that same button (`elementFromPoint`), the dialog opens,
  Esc returns focus to it.
- **P3-2/P3-3/P3-4.** Recomputed from the arrays *and* from the drawn SVG: bar counts
  (18/24/15), amber counts (8/–/5), marker position, and that every bar height equals
  `max(1, v/max × (H−6))` for the source array. The captions are derived, not typed.

### Numeral discipline (`214`)

Every visible `214`, by walking the text nodes of the verdict card and the visible panel on
both verdict states:

| Place | State A | State B | Allowed? |
|---|---|---|---|
| verdict chip 3 «214 исправленных кадров новее модели» | visible | absent (140) | yes — A verdict reason |
| «Почему такой вердикт» reason 3 | 1 hit | 0 hits | yes — A verdict dialog |
| «Поведение» matrix cell (row «идёт», row total 3 134) | visible | visible | yes |
| «Трекинг» frame range «1 211–1 214» | visible | visible | yes |
| «Очередь» caption | gone — now «96 кадров без рамок из 2 400 …» | same | — |

Anything else? Nothing. Source occurrences and their line numbers: 1067, 1685, 2286, 2291
(A chip + A reason, static and rendered), 1854 (matrix cell), 1376 (frame range).

### Counters, recomputed by me

```
rule                   now  baseline   preflight   match
emoji                    0         0         0/0    yes
inline_css             286       300       286/300  yes
important_css           64        64        64/64   yes
patch_tags             266       267       266/267  yes
raw_hex_css             48        79        48/79   yes
cyrillic_html            0         0         0/0    yes
window_globals         513       516       513/516  yes
main_js_lines        11933     12306     11933/12306 yes
python scripts/check_ui_rules.py → OK: no UI debt regression.
python scripts/check_i18n.py     → OK: no new untranslated strings (legacy baseline: 0).
```

No counter above preflight, `main.js` did not grow, no baseline file was written (the
script only reads; `git status` is unchanged).

### What I could not verify

- Rendering taste, density and cross-browser rendering — `visual-auditor` and the owner own
  those; I did not screenshot the whole screen set.
- Real screen-reader output (NVDA/VoiceOver). I checked roles, names and the a11y tree only;
  the row's `th[scope=row]` announcement is unverified.
- `prefers-reduced-motion` as a real OS setting (CDP emulation used; equivalent).
- `npm run typecheck:features`, `ruff`, `pytest`, `check_agent_roster.py`: not run — no JS
  module, Python file, test or agent file is touched by this deliverable.
- Whether a drag-select *actually* starts in the filename element (inferred from
  `document.caretRangeFromPoint`, which returns the filename text node over the chips cell).
  I did not drive a physical mouse drag; see P3-2.

## Findings

Only new findings. Severity order.

### P3-1 — `docs/design/mockups/quality-view.html:2097` — the queue row template closes a `<th>` with `</td>`

`<th scope="row"><button class="q-cellbtn q-file q-fname q-rowbtn" …>${r.file}</button></td>`
— the opening tag is `th`, the closing tag is `td`. The worst-frames template right above it
(`:2075`) closes the same construct with `</th>`. Why it matters: invalid HTML in the source
of the row that the whole queue tab is built from; any later copy of this template repeats
it, and an XML-based consumer or a stricter sanitizer would drop or re-nest the cell. The
HTML parser recovers silently today — I measured each queue row as 5 cells, `TD, TH(scope=row),
TD, TD, TD`, so nothing is visually broken and `scope="row"` survives. Evidence:
`cellTags: ["TD","TH","TD","TD","TD"]`, `thScope: "TH scope=row"`, `rowCellCount: 5`.
A correct fix: change that one `</td>` to `</th>`. Not P1: no user-visible effect, no
contract touched.

### P3-2 — `docs/design/mockups/quality-view.html:617-622` — the row-wide `::after` overlay makes the row's other cells unselectable with the mouse

`.q-rowbtn::after { content:""; position:absolute; inset:0; cursor:pointer }` inside
`tr.is-rowtarget`, so the filename button owns the *entire* row as a hit area. `elementFromPoint`
at the centre of the index, score and chips cells all return that button (correct for the
brief's "row click"), but `document.caretRangeFromPoint` at the same points returns the
**filename's** text node. A pointer drag over the score or the chips therefore anchors the
selection in `cam3_0001137.jpg`; the row's numbers and chips can no longer be selected and
copied. Why it matters: this is exactly the cost of the overlay — it is a small usability
regression in a screen the brief says professionals use for hours (copying a score or a
filename out of a table). It does not affect clicking, keyboard use, hover (row `:hover`
fires, filename turns accent, background `rgba(0,0,0,0.04)`), or the action cell, which is
lifted by `td:last-child { position:relative; z-index:1 }` and still receives its own click.
Evidence: `probes… hit BUTTON.q-cellbtn … caretNode "cam3_0001137.jpg"` for four of five
cells; `.q-table tbody tr.is-rowtarget { position: relative }`, overlay `inset: 0px 0px 0px
0px`, z-index auto. Not P2: the brief mandates a clickable row, the trade-off is documented
in the CSS comment, and the data is still readable. A correct fix, if selection is wanted:
keep the handler on the `<tr>` and give it `tabindex="0"` + Enter/Space with focus moved to
the row's button on close (the pattern audit-1 P2-3 rejected as more complex), or restrict
the overlay to the two leading cells instead of the whole row.

## Checks I ran

```
git status --short                                  → ?? docs/agents/runs/  ?? docs/design/mockups/
git status --porcelain -uall                        → 4 run files + quality-view.html
git diff --stat                                     → (empty)
Select-String quality-view over index.html,style.css,i18n.js,js/** → 0 matches
python scripts/agent_tree_hash.py --exclude docs/agents/runs
                                                    → sha256:8cc681485ed59e491b231e7801dcf6e06668b5f02dd4b9856b01dd8a730dbc86
                                                      (×2, plus one run also excluding brief.md — same line)
python scripts/check_ui_rules.py                    → OK: no UI debt regression (table above)
python scripts/check_i18n.py                        → OK: no new untranslated strings (legacy baseline: 0)
file size / lines                                   → 143 029 B; 2 845 lines (157 blank)
'style="' / '!important' / 'transition: all'         → 0 / 0 / 0
'https?://' / '//cdn' / 'url(' / '<script src' / '<link|img' → 0 / 0 / 0 / 0 / 0
hex literals: 42 total, 0 outside :root(15–103) + dark(104–151)
token diff vs style.css (python)                    → 0 value diffs in :root and in the dark
                                                      block; 11 mockup-local tokens, each with
                                                      a light and a dark value; every token
                                                      without a dark override is spacing/type/
                                                      radius/motion, not colour
Chrome file:// (CDP)                                → console: none; network: 1 (the document, 200)
tabs (7)                                            → each selects itself, exactly 1 panel visible
slider (19 stops, real input events)                → kept+below=100,0 everywhere, monotone,
                                                      0,45 → 93,8/6,2, counts 24 499+1 619=26 118
queue chips                                         → 15/4/4/6/4/3/3, one aria-pressed at a time
«Показать» ×5                                       → tab-queue, matching chip, focus on the chip
dialogs (8)                                         → role/aria-modal/labelledby ok, focus enters,
                                                      Esc + scrim + close button close, focus back
                                                      on the opener, never body; open-count 1
pilot flow                                          → 20/40*/100, both boxes checked, progress →
                                                      «Пилот готов / 40 кадров, +482 рамки, 96%»
pilot → «Откатить пилот»                            → swap, done state, opener «Пилот» refocused
«Разобрать выборку»                                 → tab-gold + «… 0 из 40 проверено»
frame dialog: 2 044 / 1 760 / 1 137 / 1 256 / 93 / 871 → each describes its own row
row click on the chips text (real CDP click)        → «Кадр 1 137», Esc → BUTTON[data-frame=1137]
row hit test                                        → index/filename/score/chips → the row button;
                                                      action cell → its own «Открыть»
row hover                                           → tr :hover fill + accent filename
focus ring (Tab)                                    → 1,6px solid accent, 1,6px offset on panel,
                                                      chips, row button, «Открыть» (page at 80% zoom)
theme toggle                                        → light↔dark, labels swap, #f5f5f7 ↔ #000
verdict A/B/A                                       → card + dialog repaint; 0 × 214 in B; 3 × 140
214 scan (text nodes, both states, all 7 tabs)      → only chip/reason, matrix cell, frame range
reduced motion (CDP)                                → transform identity, opacity 0.08s, panel fade
layout                                              → 1280: 1280/1280, #qScroll 993/993, col 993;
                                                      1920: 1920/1920, col 1440 at left 368
duplicate ids                                       → none
keypoints                                           → 17 rows, hint «17 точек · средняя 76%»
```

## Notes for the owner

1. B's «140 исправленных кадров» is still an invented number (the brief gives no figure for
   the second state); nothing contradicts it any more, and the sidebar «Демо» switch is the
   only signal that the state is hypothetical. Worth a one-line caption if B ships.
2. The round-4 edit removed the pre-filter count from the queue: it now reads «96 кадров без
   рамок из 2 400 — после фильтра…». Consistent, but the 214 → 96 funnel is no longer shown
   anywhere; «Рамки» would be the natural home for it later.
3. «Рамок на кадр» prints the derived median twice: the caption is computed, the axis label
   «медиана 11» (line 1105) is still a literal. They agree today; they can drift.
4. Each queue/worst row has two tab stops that open the same dialog (the filename button and
   «Открыть»). Pre-existing, unchanged by the fixes; fine for a mockup.
5. `closeModal`'s fallback checks the opener is in the document, not that it is visible; every
   nested case I could reach passes a visible opener, so I found no reachable path where focus
   lands on a hidden control.
