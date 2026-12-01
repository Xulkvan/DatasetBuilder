# Audit — quality view clickable mockup (round 1)

Auditor: code audit, single deliverable, no product code touched.
Brief: `docs/agents/runs/2026-12-01-quality-view-mockup/brief.md`.
Deliverable: `docs/design/mockups/quality-view.html` (new, 2 683 lines / 135 699 B).
Inputs read: `AGENTS.md` (§4, §11), `docs/design/DESIGN.md`, `docs/design/motion-spec.md`,
`style.css` (`:root`, `html[data-theme="dark"]`), both implementer reports.

## Verdict

PASS WITH NOTES

0 × P0, 0 × P1, 4 × P2, 5 × P3. All ten acceptance bullets pass. The P2s are demo-data
and convenience-affordance defects that do not change what the owner decides; the P3s are
cosmetic. One P2 (clickable `<tr>`) is a literal violation of AGENTS §4.2 — graded P2, not
P1, and the reasoning is stated in the finding so the owner can overrule.

## Tree-SHA256

`sha256:f46cc37228e5d15e7311c7fb054a03defde33e05496f5993cbcefe31e79f3bef`

Recomputed by me with `python scripts/agent_tree_hash.py --exclude docs/agents/runs` before
this report existed. It is **identical** to the hash the orchestrator recorded before the
audit, so the audited tree is the tree the implementer left. The report itself lands under
`docs/agents/runs/`, which the hash excludes, so the hash does not move.

Untracked additions in the worktree (`git status --porcelain -uall`):

```
?? docs/agents/runs/2026-12-01-quality-view-mockup/brief.md
?? docs/agents/runs/2026-12-01-quality-view-mockup/implement-frontend.md
?? docs/agents/runs/2026-12-01-quality-view-mockup/journal.md
?? docs/design/mockups/quality-view.html
```

`git diff --stat` is empty and no product file is referenced by the mockup or vice versa
(`Select-String` over `index.html`, `style.css`, `i18n.js`, `js/**` for `quality-view` →
no matches). Scope holds.

## Acceptance re-check

1. **Only new file, opens from `file://`, zero console errors, zero network.** PASS.
   One file in `docs/design/mockups/`; `git status` shows only that dir plus `docs/agents/runs/`.
   Chrome loaded it directly from `file://…/quality-view.html`:
   `list_console_messages` → `<no console messages found>`;
   `list_network_requests` → `1-1 of 1 … GET file:///…/quality-view.html [200]` — the document
   itself, nothing else. Grep: `https?://|//cdn` → 0, `url(` → 0, `<script src` → 0,
   `<link|img` → 0. Only `href` values are sprite ids (`#i-*`).
2. **Sidebar, header, verdict, seven tabs render; tabs switch and each shows its content.** PASS.
   Drove all seven tabs: each selected itself, exactly one `.q-panel` visible, each has real
   content (830/784/916/631/568/969/904 characters of text). Sidebar nav «Кадры/Качество
   (active)/Модели/Экспорт/Настройки», project «Загон-2 · камера 3», header
   «1 видео · 2 400 кадров · модель yolov8s-pig-v3.pt (18.11.2026)», verdict card with the
   exact headline/sub-line/chips/badge, «Пилот» button.
   Screenshots (this audit), directory
   `C:\Users\shsak\AppData\Local\Temp\opencode\audit-quality-2026-12-01\`:
   `1280-light-overview.png`, `1280-light-boxes.png`, `1280-light-skeleton.png`,
   `1280-light-behavior.png`, `1280-light-tracking.png`, `1280-light-queue.png`,
   `1280-light-gold.png`, `1280-light-timeline.png`, `1280-light-modal-recalc.png`,
   `1280-light-focus-ring.png`, `1280-dark-overview.png`, `1920-light-overview.png`,
   `1920-dark-overview.png`.
3. **Confidence slider updates the readout live.** PASS.
   Drove all 19 stops; at 0,45 the readout reads
   `при пороге 0,45 останется 93,8% рамок · 6,2% ниже порога` and
   `24 499 из 26 118 рамок · 1 619 ниже порога`. Every pair sums to 100 and the sequence is
   monotone (`100/0 … 38,4/61,6`). Slider details in P3-1.
4. **Queue chips filter; «Показать» jumps to «Очередь» with the matching chip active.** PASS.
   Chips: all 15 rows → nobox 4, dup 4, lowconf 6, jump 4, id 2, behavior 3; `aria-pressed`
   tracks the active chip. Clicking «Показать» on «Низкая уверенность» switches to
   «Очередь 312», activates «Низкий conf 121», renders 6 rows, scrolls to top and moves focus
   to the active chip. The five `data-pain` keys (`nobox, dup, lowconf, jump, behavior`) all
   map to a real chip.
5. **All modals open/close; Esc and backdrop close; focus returns; one at a time.** PASS
   (with the row-click exception in P2-3). For all seven brief modals: `role="dialog"`,
   `aria-modal="true"`, `aria-labelledby` resolving to the visible title, focus inside on open,
   Esc closes, only one visible at a time. Backdrop click closes; click inside does not;
   `pilot → «Откатить пилот»` swaps modals rather than stacking. Focus return verified for
   every button opener (theme, recalc, pilot, compare, verdict chip, worst-row button,
   evaluate, freeze) and for the backdrop/Esc paths. Plus an eighth modal
   «Заморозить эталон», required by the button but missing from the brief's list of seven.
6. **Theme toggle; both themes finished; readable badges/chips/axes/timeline.** PASS.
   `data-theme` flips light↔dark, `aria-label`/tooltip follow (`Тёмная тема` ↔ `Светлая тема`),
   body `#000`, card `#1c1c1e`, text `#f5f5f7`. Dark screenshots at 1280 and 1920 show every
   surface, chart, badge, chip, matrix cell and the timeline strip with dark values.
   `…\1280-dark-overview.png`, `…\1920-dark-overview.png` (full directory above).
7. **No emoji, `!important`, `style=`, raw hex outside the token blocks, external assets.** PASS.
   Counts: `style="` 0, `!important` 0, `https?://|//cdn` 0, `window.` 0, `transition: all` 0,
   hex outside the two token blocks 0 (script-stripped scan), `gradient` 0. Non-ASCII beyond
   Cyrillic is only `→ № ≈ −` (typography, not emoji).
8. **No horizontal overflow at 1280; layout holds at 1920.** PASS.
   1280: `documentElement.scrollWidth === clientWidth === 1280`, `#qScroll` 993/993,
   column 992,8. 1920: scrollWidth 1920, column exactly 1440 and centred (left 368, header
   1440). `…\1920-light-overview.png`.
9. **`prefers-reduced-motion: reduce` removes travel.** PASS.
   Emulated: open modal `transform: matrix(1,0,0,1,0,0)`, `translate: none`, transition
   `opacity / 0.08s`; backdrop `opacity / 0.08s`; active tab panel `animation-name:
   q-panel-fade / 0.08s`; after settling panel `opacity: 1` and still shown. States complete,
   no travel.
10. **Numbers match the fixture table everywhere.** PASS for every fixture value; the
    cross-tab arithmetic holds (details below). Deviations that are not fixture values are
    logged as P2-4 and P3-2…P3-5.

### Fixture → rendered, item by item

| Fixture | Rendered | Verdict |
|---|---|---|
| 1 видео · 2 400 кадров · 26 118 рамок | header, every card hint, matrix, queue, slider counts | ok |
| active `yolov8s-pig-v3.pt`, 18.11.2026 | header meta, sidebar footer, compare table, gold table hint | ok |
| run 29.11.2026 14:12, conf 0.45, IoU 0.5, TTA off | «Оценить прогон» select option | ok |
| 214 без рамок → 96 после фильтра, 88 дублей, 6,2% ниже порога | queue caption `214 в прогоне, 96 после фильтра`, chip 96/88, card 6,2% | ok |
| pilot 40 / +482 / 96% / 2,1 с / 22% (13·4·3·2) / 19–27% / 1,4 ч | pilot modal setup, result state, facts, reason 1 | ok |
| эталон 40 · 0,91 / 0,48 / 0,63 / 0,52 / 0,78 / 4,2% | «Рамки» metric list, «Эталон» table, «Оценить прогон» result | ok |
| треки 187 / 21 / 34% / 41 / 14 / 87% | overview card, tracking card, tables, progress bar | ok |
| скелеты 61% / 3,1% / 7,8% | coverage cards (15 932 = 61% of 26 118) | ok |
| поведение 46/27/12/9/6 | bars 46/27/12/9/6 %, matrix rows summing 12 014/7 052/3 134/2 351/1 567 = 26 118 | ok |
| kappa 0,62 / 0,71, flip 9,4% | kappa card, flip card | ok |
| queue 312 = 96+88+121+34+14+27 (overlaps) | chips + explicit caption «Сумма чипов больше объединения — пересечения допустимы» | ok |
| 214 исправленных кадров | verdict chip 3, reason 3 (except the demo B state, P2-4) | ok |
| models 0,48/0,57 · 0,91/0,89 · 0,78/0,79 · 22%/17% | compare table + caption (+0,09 / −5 п. п. / −0,02 all correct) | ok |

Arithmetic I recomputed and it holds: 26 118 × 6,2% → 1 619 below / 24 499 kept (93,8%);
2 400 × 2,1 с = 5 040 с = 1,4 ч; pilot 100 кадров hint ≈ 3,5 мин; tracks 21+43+38+46+28+11 =
187 and (21+43)/187 = 34,2%; skeleton 61% of 26 118 = 15 932; behaviour totals = 26 118 and
46/27/12/9/6 % exactly; matrix row sums = class totals, diagonal 22 042 = 84,4%;
per-frame histogram sums to 100,0; confidence histogram sums to 100,0 with the first 8 bins =
6,2; size histogram sums to 100,0 with the first 3 bins = 8,4; jumps sum 55 = 14 ID + 41 gaps;
queue chip sum 380 > union 312, disclosed as intended.

### Not verifiable by code audit

- Rendering taste, density and whether it "feels like the app" at a glance — orchestrator and
  owner own that judgement; `visual-auditor` owns cross-browser rendering if it is run.
- True screen-reader announcements (NVDA/VoiceOver) — only the a11y tree, roles and names were
  checked here.
- `prefers-reduced-motion` as a real OS setting (emulated via CDP, which is equivalent).
- `npm run typecheck:features`, `ruff`, `pytest`, `scripts/check_agent_roster.py`: not run —
  no JS module, Python file, test or agent file changed by this deliverable.

## Findings

### P2-1 — `docs/design/mockups/quality-view.html:1220` / `:2004-2011` — the worst-frames list has no filename column

The brief specifies the list as "10 rows: filename, min conf, box count, problem chips". The
table's first column is headed «Кадр» and renders the frame index (`nf.format(r.frame)` →
`1 137`), not `cam3_0001137.jpg`. Why it matters: it is a literal gap in the «Рамки» spec, and
the neighbouring «Очередь» tab does show filenames, so the two lists of the same frames look
inconsistent. Evidence: `1280-light-boxes.png` (column of bare numbers), row DOM
`innerText` = `1 137 0,31 3 Низкий conf Скачки`. A correct fix: put the file name under the
number in the first cell (`.q-file`, 11px) or make the first column the filename, keeping the
index in the header. Not graded P1: the row is unambiguous, and the filename is shown in the
queue and in the frame dialog.

### P2-2 — `docs/design/mockups/quality-view.html:1689-1705` + `setFrame` `:2404-2409` — the frame dialog body is static, so any frame except 1 137 shows 1 137's content

`setFrame()` rewrites only the title and the filename; the facts table and the three boxes are
hard-coded. Opening the queue/worst row for frame 2 044 — tagged «Без рамок», 0 boxes, min conf
`—` — shows «Кадр 2 044», `cam3_0002044.jpg`, then «Рамок 3», «Мин. уверенность 0,31»,
«Скелет 14 из 17» and three boxes on tracks 42/91. Why it matters: the brief's headline
requirement is that numbers never contradict each other; this is the one place where they
visibly do, and the owner will click exactly that row after reading "без рамок". Evidence:
`secondRowTitle: "Кадр 2 044"`, `secondRowBoxes: "МИН. УВЕРЕННОСТЬ 0,31 РАМОК 3 …"`.
A correct fix: give the fixture rows a minimal per-frame record (box count, min conf, flags)
and render the dialog from it, or hide the row-click affordance on rows that are not frame
1 137. Graded P2 and not P0: the required «Кадр 1 137» modal is correct, and no fixture number
is contradicted.

### P2-3 — `docs/design/mockups/quality-view.html:2006`, `:2027` — clickable `<tr class="q-rowlink">` with no role/tabindex, and a row click loses focus on close

Rows carry a click handler (`data-frame`/`data-file`) and `cursor: pointer` but no
`role`/`tabindex`/key handling, which is the pattern AGENTS §4.2 forbids ("A `<div>` with a
click handler needs `role`, `tabindex`, and key handling"). Because the opener is then a
non-focusable `<tr>`, closing the dialog calls `opener.focus()` on an element that cannot take
focus: measured `document.activeElement` after Esc = `BODY`. Why it matters: acceptance #5 says
focus returns to the opener; on this path it does not, and the row is unreachable by keyboard
(the inner «Открыть»/filename buttons are the keyboard path and work). Evidence: 
`frameFocusReturnedToButton: true` vs `rowFocusAfterClose: "BODY."`. A correct fix: drop the
`tr` click handler and let the real buttons open the dialog (or add `tabindex="0"` + Enter/Space
to the row and suppress the duplicate). **Grading note:** a strict reading of "a project rule
is violated" would put this at P1; I grade P2 because the interactive control inside each row
is a real button, the keyboard path is correct, and the only loss is focus continuity for
mouse users. The owner may overrule.

### P2-4 — `docs/design/mockups/quality-view.html:2239` — verdict state B contradicts the 214 on the same screen

With the demo switch (`.q-dev`, marked `data-mock`, dashed border) flipped to B, chip 3 reads
«Только 40 исправленных кадров — меньше порога 200», the reason repeats 40 and the interval
becomes 24–31% / 1,8 ч, while reason 3's text, the queue caption and the rest of the page still
describe 214 corrected frames. Why it matters: it is the only self-contradiction an owner can
produce with one click, and B's numbers (24%, 24–31%, 1,8 ч, threshold 200) are invented — the
brief asks for the second badge state «Данных мало» but gives no numbers for it. Evidence:
`B.chips = […, "Только 40 исправленных кадров — меньше порога 200"]`, `Bsources = "… порог 200
исправленных кадров …"`. A correct fix: caption the switch as a hypothetical («если правок
меньше 200») or derive B from the same 214 by re-running the rule, so only one number set
exists per state. A → B → A round-trips identically, which is correct.

### P3-1 — `docs/design/mockups/quality-view.html:1204` vs `:2170` — slider snaps to 5-point steps while the input's step is 1

`#thrRange` is `min=5 max=95 step=1`, but `renderThreshold()` rounds to multiples of 5. Five
ArrowRight presses move the thumb (value 45 → 50) while the readout stays at `0,45` for the
first four; a keyboard user sees the thumb move and the number not change. At step 85 the
readout also drops to integer formatting («58% · 42%») while every other stop shows one decimal
(«93,8%»). Fix: `step="5"` on the input and a single one-decimal formatter for kept/below.
Cosmetic; the readout is still live and correct.

### P3-2 — `docs/design/mockups/quality-view.html:1800` vs `:1087` — the "Рамок на кадр" histogram does not imply the caption's median/p10

Bars labelled 1…24 sum to 100,0; the 50th percentile crosses inside bucket 12 (49,3% at
bucket 11) and the 10th percentile inside bucket 5 (7,3% at bucket 4). The caption says
«медиана 11 · p10 3». Cosmetic: no bucket is numbered on the chart, so a viewer cannot read the
median off it, but the shape is one bucket right of the caption.

### P3-3 — `docs/design/mockups/quality-view.html:1896` — confidence histogram colours 8 of 20 bins amber (40% of the axis) while the marker sits at 0,45 (44,4%)

`threshold: 8` paints bars 1–8 amber, whose shares sum to exactly 6,2% (correct), but the bar
covering 0,40–0,45 — below the threshold — stays blue and the threshold line lands inside it.
Cosmetic; visible in `1280-light-overview.png` as a small gap between the amber run and the
marker. Fix: cut at `i < 9` or offset the marker to the bin edge.

### P3-4 — `docs/design/mockups/quality-view.html:1898` vs `:1096` — the "<32 px" amber band is 3 of 15 log bins (20%) while 32 px on a log 8→512 axis is at ~33%

The 8,4% matches the first three bars exactly, but a reader who maps the «8 px … 64 … 512 px»
axis sees the 32 px cut about five bins in. Cosmetic; either relabel the band or make it five
bins and re-cut the values.

### P3-5 — `docs/design/mockups/quality-view.html:1831` / `:1701` — queue row 1 137 is not tagged «Смена ID» although its dialog shows an ID-switch box

The tracking table lists «42 → 91, кадры 1 137–1 141», and the frame dialog flags box 2 as
«смена ID», but the queue row's chips are only lowconf + jump, so «Смена ID» filtering hides
the frame the ID table points at. Demo-data nit; one tag source per frame would fix it.

### P3-6 — `docs/design/mockups/quality-view.html:1238` — 17 keypoint rows where the brief says "16-row"

The brief says "a 16-row per-keypoint table" but then lists 17 names; the mockup renders 17
rows whose names match the list exactly (Нос, Макушка, Ухо Л/П, Шея, Холка, Спина, Таз, Хвост,
Колено ПЛ/ПП, Копыто ПЛ/ПП, Скак. ЗЛ/ЗП, Копыто ЗЛ/ЗП). No action on the mockup — the brief's
"16" is the typo. Recorded so the count is not "corrected" later.

## Checks I ran

```
git status --short                    → ?? docs/agents/runs/  ?? docs/design/mockups/
git status --porcelain -uall          → brief.md, implement-frontend.md, journal.md, quality-view.html
git diff --stat                       → (empty)
Select-String index.html,style.css,i18n.js,js/** 'quality-view' → no matches
python scripts/check_ui_rules.py      → OK: no UI debt regression (table below)
python scripts/check_i18n.py          → OK: no new untranslated strings (legacy baseline: 0)
python scripts/agent_tree_hash.py --exclude docs/agents/runs
                                      → sha256:f46cc37228e5d15e7311c7fb054a03defde33e05496f5993cbcefe31e79f3bef
Select-String 'style="'               → 0
Select-String '!important'            → 0
Select-String 'https?://|//cdn'       → 0
Select-String 'window\.'              → 0
Select-String 'transition:\s*all'     → 0
script-stripped hex scan outside :root/dark → 0 occurrences
'gradient' / 'url(' / '<script src' / '<link|img' → 0 / 0 / 0 / 0
token diff vs style.css (python)      → every shared token identical; 11 mockup-local
                                        tokens, each with a light and a dark value
Chrome file:// load                   → console: none; network: 1 (the document, 200)
tabs (7)                              → each selects itself, 1 panel visible
slider (19 stops)                     → kept+below=100, monotone, 0,45 → 93,8 + 6,2
queue chips (7)                       → 15/4/4/6/4/2/3 rows, aria-pressed correct
«Показать» ×5 keys                    → tab Очередь, chip active, focus on chip
modals (7 + freeze + rollback)        → role/aria-modal/labelledby ok, Esc, backdrop,
                                        inside-click, one-at-a-time, focus return ok
row-click path                        → focus after close = BODY  (P2-3)
pilot flow                            → default 40, both boxes checked, progress → result
                                        «Пилот готов / 40 кадров, +482 рамки, 96% …»
«Разобрать выборку»                   → lands on «Эталон», note «0 из 40 проверено»
compare flow                          → confirm → badges «предыдущая»/«активная»
evaluate / rollback / freeze flows     → done states render
slider keyboard (5 × ArrowRight)      → value 45→50, readout stays 0,45 for 4 presses
tab keyboard                          → ArrowRight moves Рамки → Скелеты, aria-selected moves
focus ring                            → solid 2px accent (1.6px at the browser's 80% zoom), 2px offset
theme toggle                          → light↔dark, label/tooltip swap, dark tokens applied
reduced motion (CDP)                  → transform identity, opacity-only 80ms, panel fade
layout 1280 / 1920                    → scrollWidth 1280/1920, column 992,8 / 1440
```

### Preflight recomputation (mine vs orchestrator)

```
rule              mine now / baseline   orchestrator    match
emoji                   0 / 0                 0/0       yes
inline_css            286 / 300           286/300       yes
important_css          64 / 64             64/64        yes
patch_tags            266 / 267           266/267       yes
raw_hex_css            48 / 79             48/79        yes
cyrillic_html           0 / 0               0/0         yes
window_globals        513 / 516           513/516       yes
main_js_lines       11933 / 12306       11933/12306     yes
```

No counter above preflight, `main.js` did not grow, no baseline was rewritten.

## Notes for the owner

1. The static fallback values in `#thrReadout`/`#thrCounts` (92% / 24 029) are self-contradictory
   and are overwritten by `renderThreshold()` on load; only visible if the script is blocked.
2. Contrast from the app's own tokens, not the mockup's choice: `--text-tertiary` is 3,26:1 on
   white (11px axes/hints), `--success-ink` on its wash is 3,86:1; the timeline encodes state by
   colour alone. Worth a look when the screen is real.
3. «Длины треков» correctly appears twice (Обзор and Трекинг) — same histogram and counts, not drift.
4. The second verdict state is excluded from the fixture by design; if B ships, its numbers need
   their own derivation (see P2-4).
5. The mockup adds an eighth modal, «Заморозить эталон» — needed by the button, absent from the
   brief's modal list; justified in a source comment at `:1746`.
