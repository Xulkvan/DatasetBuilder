# Implement (frontend) — quality view clickable mockup

- **run:** 2026-12-01-quality-view-mockup
- **brief:** `docs/agents/runs/2026-12-01-quality-view-mockup/brief.md`
- **split:** ui (single-file visual deliverable)
- **date:** 2026-12-01

## Status

done

## Files changed

- `docs/design/mockups/quality-view.html` — new; the whole deliverable (2565 lines, 128 791 bytes): tokens + CSS + markup + inline SVG sprite + an inline IIFE. No build step, no external asset.
- `docs/agents/runs/2026-12-01-quality-view-mockup/implement-frontend.md` — this report.

`git status --short` shows `?? docs/design/mockups/` and `?? docs/agents/runs/` and nothing else. No product file was touched.

## What changed

Acceptance bullet → change (one file, so "change" = the built artefact).

- **1. One file, `file://`, no network.** A single HTML document; the only request in DevTools is `GET file:///…/quality-view.html [200]`. No `@font-face`, no `<img>`, no `<link>`, no `src=` anywhere. Charts are inline SVG built in JS; icons are one inline `<symbol>` sprite.
- **2. Shell + 7 tabs.** 272px sidebar (brand, project card, nav with Кадры 2 400 / Качество 312 active / Модели 3 / Экспорт / Настройки, model footer), 52-style header (crumb «Загон-2 · камера 3», h1 «Качество», meta «1 видео · 2 400 кадров · модель yolov8s-pig-v3.pt (18.11.2026)»), verdict card, tab strip, seven `role="tabpanel"` panels with the specified content. Tabs use roving tabindex + Arrow/Home/End; a 120ms opacity+2px panel enter (opacity only under reduced motion).
- **3. Confidence slider.** `input[type=range]` 5…95 step 1 (default 45) → a fixed 19-entry lookup table → live `при пороге 0,45 останется 92% рамок, 6,2% ниже порога` plus the absolute count `24 029 из 26 118 рамок` and `aria-valuetext`.
- **4. Queue chips + «Где болит».** Six chips + «Все» repaint the 15-row list; «Показать» on any «Где болит» row activates the Очередь tab, sets the matching chip, scrolls to top and moves focus to the active chip. Mapping: Кадры без рамок→Без рамок, Дубли→Дубли, Низкая уверенность→Низкий conf, Скачки→Скачки, Поведение→Поведение.
- **5. Modals.** Eight dialogs (seven from the brief + «Заморозить эталон», which the gold-tab button needs): open, close, Esc, backdrop `mousedown`+`click`, focus moves to the panel (`tabindex="-1"`), focus returns to the opener, Tab/Shift+Tab trapped, only one open (opening another closes the first silently).
- **6. Theme.** Header icon button swaps `html[data-theme]`, sun/moon symbols come from the sprite, `aria-label` and tooltip follow the action, `localStorage` (try/catch) remembers it, `color-scheme` per theme.
- **7. Forbidden patterns.** 0 `style="`, 0 `!important`, 0 raw hex outside the two token blocks (34 hex-bearing lines, all ≤ line 142; the dark block ends at 151), 0 emoji (only `· – — × « » → ≈ № … § −`), 0 `window.`, 0 `transition: all`.
- **8. Widths.** `#qScroll` is 978/978 at 1280 (no inner overflow), document 1265 < 1280; at 1920 the column measures exactly 1440 and stays centred.
- **9. Reduced motion.** `@media (prefers-reduced-motion: reduce)`: modal `transform: none` + opacity 80ms (measured `matrix(1,0,0,1,0,0)`, `transition-property: opacity`), panel animation becomes `q-panel-fade 0.08s`, tooltips lose the 2px rise.
- **10. Fixture.** Every printed number traced to `DATA` in one place; the six cards, «Где болит», the timeline, the queue, the gold table and all modals read from it (see Acceptance for the audit).

What each dialog does:

1. **Пересчитать метрики** — list of what is recomputed, SVG progress 0→100 in 2s with a stage label (уверенность → треки → поведение), ends on `Готово · 2 400 кадров, 26 118 рамок`; starts again on every open.
2. **Пилот: 40 кадров** — radio 20/40/100 (40 checked), two checkboxes (both checked), the rollback note, primary «Запустить пилот» → progress `Идёт пилот: N из 40 кадров · 2,1 с/кадр` → result `Пилот готов` + `40 кадров, +482 рамки, 96% кадров с объектами` + four facts (2,1 с/кадр · 22% · 19–27% · ≈ 1,4 ч) + footer «Откатить пилот» / «Разобрать выборку». Choosing 20 or 100 rewrites the result line proportionally.
3. **Откатить пилот** — destructive confirm (`Будет удалено: 482 рамки прогона. Кадры не удаляются.`), «Отмена» / «Откатить» → in-place done state (`Пилот откачен`, `482 рамки удалены, 2 400 кадров на месте`) with focus moved to the new «Закрыть».
4. **Сравнение моделей** (720) — A/B table with the better value accented per row and `<span class="sr-only">лучше</span>`, summary line, «Сделать активной» replaces the footer with an **inline** confirm (no second dialog, so one modal at a time holds); confirming flips the two column badges (активная/предыдущая), disables both buttons and says `в макете только здесь`.
5. **Почему такой вердикт** — three numbered reasons with the break-down (13/4/3/2), the recall reading, the 214-frame history, and `Откуда взято: пилот 40 кадров, эталон 40 кадров, история правок`.
6. **Кадр N** — title and filename rewritten from the clicked row (`data-frame`/`data-file`), four facts, the three boxes with conf + flags, the skeleton note, disabled «Открыть в редакторе» with the visible hint `в макете недоступно` wired through `aria-describedby`.
7. **Оценить прогон** — select with the two runs, «Оценить» → done line + the six эталон metrics; reset on every open.
8. **Заморозить эталон** — confirm (what is frozen, what is replaced) → done state `Эталон заморожен · 40 кадров, снимок 01.12.2026`.

## Skills used

- `impeccable` → loaded late, after the build, and used as a check rather than a method: the **Operate** mode framing (scanability, native expectations, precision over expression) and its *verify by looking at the rendered result at the sizes it ships at* rule. That rule is what caught the four real defects: clipped timeline tooltips, the default fieldset border, `hidden` being overridden by `display: flex` on `.c-modal__body`/`.q-result`, and the inline `<svg>` baseline clipping the 4px progress bar. I did **not** run `impeccable context`: it targets the product surface, and this run may write exactly one file — a launcher that could touch PRODUCT.md/DESIGN.md sidecars is out of scope.
- No motion skill: the only motion here is the kit's own (180ms top-drop, 120ms tint), and `docs/design/motion-spec.md` already fixes the values.

## HIG check

Rules from `docs/apple-hig-digest.md` / `AGENTS.md` §4 → what I did.

| Rule | What I did |
|---|---|
| Glass is the functional layer, never on data | Shell (sidebar, header, cards) is solid `surface-1`/`surface-2` + hairlines. `backdrop-filter: blur(20px) saturate(180%)` appears only on the two transient tooltips (timeline + icon buttons). Scrim is dim + 2px blur, as W6.1. |
| Motion explains a change or does not happen | Tabs fade + 2px; modal is the kit top-drop; hover is a tint; no motion on rows, bars, chips, the timeline or the theme switch. Nothing animates on a frequent interaction except the 120ms panel fade. |
| Nothing waits for an animation | The pilot/recalc progress is determinate and short (1.6s / 2.0s); closing never waits. |
| Direction is realistic | Modal drops from above, panels rise 2px, tooltips rise 2px from the anchor. |
| Reduced motion = complete static state | Measured: modal transform identity, opacity-only 80ms, panel animation is a fade, tooltip rise removed. |
| Contrast checked, not eyeballed | Badge inks are `--warning-ink #b25000` (light, DESIGN §3) and `#ffb340` (dark) on a 14–18% wash; `--success-ink #248a3d`; danger stays `--danger-fill` for fills, `--danger` for ink. `style.css` ships `--warning #ff9500` / `--success #34c759`, which are 2.2–2.4:1 on white — fine as chart/dot fills, not as badge text, hence the local `*-ink` tokens inside the token blocks. |
| Never colour alone | Every chip/tag/badge carries its word and a dot; the timeline has a legend and per-segment `aria-label`; the queue score is a number plus a dot; the confusion matrix prints counts. |
| Nothing auto-dismisses | No toast, no timer, no autoplay. The header status line stays until replaced. |
| Every gesture has a keyboard path | Tabs (arrows/Home/End), timeline (one tab stop, arrows, Enter opens the frame), chips, modals (Esc, trap, focus return), slider (native), selects, radios, checkboxes. |
| Precision is a feature | 4px grid, 28/32/36 controls, tabular numbers everywhere (`font-variant-numeric`), 13px base, 11px floor. |
| Loading finishes before it is noticed | Not applicable to a mockup; the two progress bars are determinate with a stage label. |
| One modal, explicit close, focus returns | Implemented and verified for all eight. |

## Verification

```text
Get-ChildItem docs/design/mockups
  quality-view.html   128791   (only file)

Select-String -Pattern 'https?://|//cdn|!important' -AllMatches
  0 matches

Select-String -Pattern 'style="' -AllMatches
  0 matches

Select-String -Pattern 'transition:\s*all'
  0 matches

Select-String -Pattern 'window\.'
  0 matches

python scripts/check_ui_rules.py
  rule                   now  baseline   delta
  emoji                    0         0       0
  inline_css             286       300     -14
  important_css           64        64       0
  patch_tags             266       267      -1
  raw_hex_css             48        79     -31
  cyrillic_html            0         0       0
  window_globals         513       516      -3
  main_js_lines        11933     12306    -373
  OK: no UI debt regression.        EXIT=0

python scripts/check_i18n.py
  OK: no new untranslated strings (legacy baseline: 0).   EXIT=0

git status --short
  ?? docs/agents/runs/
  ?? docs/design/mockups/
```

Every counter is identical to the orchestrator's preflight (`main_js_lines 11933/12306`,
`inline_css 286/300`, `important_css 64/64`, `raw_hex_css 48/79`, `window_globals 513/516`,
`emoji 0`). `docs/` is not scanned, and nothing outside it changed.

Browser checks (Chrome, chrome-devtools MCP, page opened from `file://`):

- **Console:** `list_console_messages` → `<no console messages found>` after load and after the full click-through.
- **Network:** `list_network_requests` → `1-1 of 1`, `GET file:///…quality-view.html [200]`. Nothing else.
- **A11y spot check:** 0 buttons without an accessible name, 0 unlabelled inputs, 0 `<img>`.
- **Overflow:** 1280 → `#qScroll` 978/978, document 1265; 1920 (CDP viewport override) → `.q-column` exactly 1440, `#qScroll` 1618/1618, document 1905.
- **Reduced motion** (`Emulation.setEmulatedMedia prefers-reduced-motion: reduce`): `.c-modal` computed `transform: matrix(1,0,0,1,0,0)`, `transition-property: opacity`, duration 80ms; `#panel-boxes` `animation-name: q-panel-fade`, 80ms.
- **Modals:** opened and Esc-closed one by one (recalc, compare, verdict, pilot, evaluate, freeze, frame) — every one reported `opened: true, focusIn: true, closed: true, returned: true`; the backdrop click test reported `closed: true`. (evaluate/freeze first read `returned: false` because the test opened them from a hidden tab panel — a test artefact; re-run with the Эталон tab active they pass.)
- **Interactions:** pain «Низкая уверенность» → `tab-queue` active, chip `lowconf` active, 6 rows, every row tagged «Низкий conf»; chip «Дубли» → 4 rows, «Все» → 15; slider at 60 → `при пороге 0,60 останется 85,4% рамок, 12,6% ниже порога`, back at 45 → `92% / 6,2%`; theme button → `data-theme=dark`, label «Светлая тема».
- **Timeline tooltip:** hovered segment 5 → `кадр 119 · 8 рамок · низкая уверенность`, glass surface, fully inside the card after the edge-anchor fix; the frame at 1137 is segment 57 and reads `кадр 1 137 · 3 рамки · низкая уверенность` (verified in the a11y names of all 120 segments).

Screenshots taken and inspected (1280×900 unless stated, `file://`):

1. **1280 / light / Обзор** — sidebar, header, verdict card with the amber badge and three chips, tabs, 3×2 metric cards, «Где болит», timeline strip + ticks. Charts, axis labels and the threshold marker read correctly.
2. **1280 / light / Рамки** — six metric rows with bars (Recall amber, «Сдвиг центра» value-only with «меньше — лучше»), threshold card with the big 0,45, slider, readout and count; worst-frames table with 1 137, min conf 0,31, chips.
3. **1280 / light / Скелеты** — coverage cards 61% / 7,8%, 17-row keypoint table, «Что это значит».
4. **1280 / light / Поведение** — 5×5 matrix with a dark diagonal, kappa 0,62 / 0,71, flip 9,4%.
5. **1280 / light / Трекинг** — 87% coverage bar, 187-track histogram, ID-switch and gap tables.
6. **1280 / light / Очередь** — header line, the 214→96 note, seven chips, 15 rows with scores and tags.
7. **1280 / light / Эталон** — 40 numbered tiles (tinted placeholder, no images), evaluation table.
8. **1280 / dark / Обзор** and **1920 / dark / Обзор** — black canvas, `#1c1c1e` cards, amber badge, blue bars, no unreadable text.
9. **1920 / light / Обзор** — column capped at 1440 with symmetric gutters.
10. **Dark / Пилот (setup)** — the second look is why `hidden` overrides were found; after the fix only the setup renders.
11. Modals: recalc (done state), pilot (result), rollback (confirm + done), compare (table + inline confirm), verdict, frame, evaluate (result), freeze (done), each on the scrim.

## Acceptance

1. **One new file, opens from `file://`, zero console errors, zero network.** PASS — only `docs/design/mockups/quality-view.html` in the folder; 1 network entry (the file itself), 0 console messages, no `http(s)://`, no `//cdn`, no `src=`.
2. **Shell, header, verdict and all seven tabs with their own content.** PASS — screenshots 1–7; each panel is a separate `role="tabpanel"` with the specified cards, tables and lists.
3. **Slider updates the «останется X%» text live.** PASS — `input` handler; 60 → 85,4% / 12,6%, 45 → 92% / 6,2%.
4. **Chips filter; «Показать» jumps with the chip active.** PASS — низкий conf → 6 rows all tagged; дубли → 4; все → 15; tab becomes `tab-queue` and focus lands on the active chip.
5. **All modals open/close, Esc + backdrop, focus returns, one at a time.** PASS — see the modal line in Verification; the rollback dialog replaces the pilot dialog rather than stacking.
6. **Theme toggle; both themes finished; readable badges/chips/axes/timeline.** PASS — screenshots 8–10; badge inks measured against their washeses, axis labels are `--text-tertiary` on `surface-1`, the strip has a legend and a 3-colour scale.
7. **No emoji, `!important`, inline `style=`, raw hex outside tokens, external assets.** PASS — script counts: 0 / 0 / 0 / 34 hex lines all inside lines 15–151 / 0.
8. **No horizontal overflow at 1280; holds at 1920.** PASS — 978/978 and 1265 at 1280; 1440 column, 1618/1618 at 1920.
9. **Reduced motion removes travel.** PASS — computed styles quoted above.
10. **Numbers match the fixture everywhere.** PASS — audited line by line: 2 400 / 26 118 / 1 видео; 214 → 96 and the filter name; 88 dupes; 6,2%; pilot 40, +482, 96%, 2,1 с/кадр, 22% = 13+4+3+2, 19–27%, ≈1,4 ч; эталон 0,91 / 0,48 / 0,63 / 0,52 / 0,78 / 4,2%; tracks 187, 21, 34%, 41, 14, 87%; skeleton 61%, 3,1%, 7,8%; behaviour 46/27/12/9/6, kappa 0,62/0,71, flip 9,4%; queue 312 = 96+88+121+34+14+27.

## Deviations from the brief

- **Keypoint table is 17 rows, not 16.** The brief says "16-row" and then lists 17 names; `config.py::KEYPOINT_SCHEMA` has 17, and the fixture's `джиттер 3,1%` is exactly the mean of the 17 jitter values I used (52,6 / 17 = 3,09). The names come from `config.py` verbatim, including «Скак. ЗЛ» / «Скак. ЗП» with a capital С.
- **An eighth dialog.** «Заморозить эталон» must open a modal, but the seven named dialogs have no freeze target, so it gets a 460px confirm + done state, built from the same kit shell.
- **The A/B confirm is inline, not a nested dialog.** "One modal at a time, never nested" and "«Сделать активной» opens a confirm" cannot both hold with a second dialog; the confirm replaces the footer inside the compare dialog and moves focus to «Отмена».
- **Badge ink tokens.** `--warning-ink` / `--success-ink` / `--success-wash` are declared in the two token blocks and use DESIGN §3's text values (`#b25000`, `#248a3d`) instead of `style.css`'s `#ff9500` / `#34c759`, which are 2.2–2.4:1 on white and fail as 11px badge text. Chart marks use `--warning-ink` for the same reason.
- **`92%` и `6,2%` do not sum to 100.** The fixture fixes both numbers at threshold 0,45; the readout states exactly the briefed sentence and adds the absolute count, without inventing the missing 1,8% band. Flagged as an open question.
- **«Разобрать выборку» goes to «Эталон»**, on the strength of the owner's "the golden set grows out of the pilot". It could equally mean «Очередь» with the pilot filter.
- **A demo switch in the sidebar footer** toggles the second verdict badge («Данных мало»); the brief allowed "a dev switch". It swaps the badge only — no alternative headline is invented.
- **`q-header__actions` is reused** as a generic button row inside the gold card and the compare confirm. Cosmetic naming only; a real implementation would add `.q-actions`.

## Blocked on the other half

none

Advisory, not blocking: a real build of this screen needs an aggregate endpoint (per-project quality summary + per-frame suspicion index + timeline buckets) and the pilot freeze/rollback service methods. None of that is required by the mockup.

## Open questions

1. **Keypoints:** is the per-keypoint table 16 or 17 rows? Resolved to 17 here (config + the 3,1% mean); confirm before implementation.
2. **The 92% / 6,2% pair at threshold 0,45:** what absorbs the other 1,8%? Options: a ±0,05 boundary band, duplicates removed by the threshold pass, or "останется 92%" counts frames rather than boxes.
3. **«Разобрать выборку»** — Эталон (chosen) or Очередь with a pilot filter?
4. **The second verdict state** («Данных мало») currently swaps only the badge. Should it also change the headline and the reasoning chips? That is a product decision about the rule, not a mockup decision.
5. **Threshold semantics:** the slider is a *display* threshold (what would remain), while autolabel already ran at 0,45. Should moving it mark the run stale (a "пересчитать" prompt)?

## Next-step risk

The screen is 2 565 lines of one-off CSS and inline JS with fixture data; the class names below are the intended contract, but the CSS must be re-expressed in `css/components.css` + `style.css` tokens rather than copied, or the design system forks.

---

## Contract touched (hooks a later implementer reuses)

**Layout**
`.q-window`, `.q-sidebar`, `.q-brand`/`__mark`/`__name`, `.q-project`/`__name`/`__meta`,
`.q-nav`/`__item`/`__label`/`__count` (+ `.is-active`), `.q-sidebar__foot`, `.q-model`/`__name`,
`.q-main`, `.q-header`/`__inner`/`__text`/`__actions`, `.q-crumb`, `.q-title`, `.q-meta`/`.q-mono`,
`.q-status` (role="status", collapses when empty), `.q-scroll`, `.q-column` (max 1440).

**Verdict / tabs**
`.q-verdict`/`__main`/`__top`/`__headline`/`__sub`/`__reasons`/`__side`, `[data-verdict]`,
`.q-tabs[role=tablist]`, `.q-tab`/`.q-tab__count` + `.is-active`, `.q-panel` + `.is-entering`, `[hidden]`.

**Cards / charts**
`.q-grid3`, `.q-split` (`--even`), `.q-card`/`__head`/`__title`/`__hint`/`__caption` (`--inset`),
`.q-chart`/`--sm`, `.q-chart__axis` (`--6`, `--thr`), `.q-bar` (`--warn`, `--muted`, `--soft`),
`.q-thr` (threshold marker), `.q-legend`/`__item`, `.q-swatch` (`--1/2/3`, `--ok/weak/problem`),
`.q-beh`/`__row`/`__label`/`__bar`/`__value`.

**Rows / tables / badges**
`.q-listrow`/`__label`/`__value`/`__action`, `.q-rows`, `.q-table`, `.is-num`, `.is-center`,
`.q-rowlink`, `.q-cellbtn`, `.q-file`, `.q-score`, `.q-dot` (`--high/mid/low`),
`.q-badge` (`--warning/success/danger/neutral`), `.q-chip` + `.is-active`, `.q-chip__count`,
`.q-tag` (`--danger/warning/neutral`), `.q-metriclist`/`.q-metricrow`/`__label`/`__bar`/`__value`/`__note`,
`.q-mini`/`.q-mini__track`/`__fill` (`--warn`).

**Control surfaces**
`.q-thr__value`/`__range`/`__scale`/`__readout`/`__counts`,
`.q-matrix` + `td[data-level="0…5"]`, `.q-matrix__axis`, `.q-kpi`/`__label`/`__value`/`__hint`,
`.q-tiles`/`.q-tile`/`__n`/`__meta`, `.q-progress`/`__bar`/`__track`/`__fill`/`__pct`/`__label`,
`.q-choice`/`__row`/`__text`/`__hint`, `.q-field`/`__label`, `.q-select`,
`.q-facts`/`.q-fact`/`__label`/`__value`, `.q-result`, `.q-done`, `.q-reason`/`__n`/`__body`/`__title`/`__text`,
`.q-timeline`/`__seg` + `.is-ok|.is-weak|.is-problem` + `[data-edge]` + `[data-tip]`, `.q-ticks`,
`.q-cmp`, `.is-best`, `.q-cmp-confirm`/`__title`, `.q-footspacer`, `.q-note`, `[data-tip]` (global tooltip).

**Modal ids** `#modalRecalc`, `#modalPilot`, `#modalRollback`, `#modalCompare`, `#modalVerdict`,
`#modalFrame`, `#modalEvaluate`, `#modalFreeze`; kit classes `.c-modal-backdrop`, `.c-modal`
(`--lg`, `--confirm`), `.c-modal__header`/`__title`/`__body`/`__footer`, `.is-open`, `[hidden]`.

**Data attributes**
`data-modal="recalc|pilot|rollback|compare|verdict|frame|evaluate|freeze"`,
`data-close`, `data-frame`, `data-file`, `data-filter="all|nobox|dup|lowconf|jump|id|behavior"`,
`data-pain`, `data-nav`, `data-tip`, `data-tip edge` on timeline segments,
`data-verdict="retrain|sparse"` on the verdict card, `html[data-theme="light|dark"]`.

**JS seams** (in the mockup IIFE, one per real module)
`DATA` (fixture), `drawChart`/`barsSvg`, `renderQueue`/`setQueueFilter`, `renderThreshold`,
`activateTab`/`tabById`, `openModal`/`closeModal`/`onModalOpen`, `runProgress`, `setFrame`, `setTheme`.

---

# Round 2 — owner review, 2026-12-01

Same file, same scope: `docs/design/mockups/quality-view.html` only (now 2 683 lines,
135 699 bytes). Nothing outside `docs/` changed; no product file, no config, no test.

## Status

done

## What changed

**1. Keypoints: 17 rows, and the copy says 17.** No row was touched. Added the mean as a
derived value instead of a hand-written number: the table renderer now computes
`count = DATA.keypoints.length` and `mean = round(sum(visibility) / count)`, writes `17 точек ·
средняя видимость 76%` into `#kpHint`, `76%` into `#kpMean` and `17` into `#kpCount`. The
coverage card now reads «Из 26 118 рамок скелет есть у 15 932. Средняя видимость точки — 76%
по 17 точкам.»; the frame modal says «Скелет: 16, 15 и 14 точек из 17» (per-box counts, now
unambiguous). No caption in the file contains «16 точек» — checked by grepping every `16`.

**2. Threshold arithmetic.** The lookup table now stores **one** number per row — the share
below the threshold (`BELOW`) — and `thrRow(step)` returns `{ kept: 100 - below, below }`.
The pair cannot disagree because `kept` is not stored. Checked at every step by driving the
range input and parsing the rendered readout:

```text
steps 5…95 (19 rows) · monotone kept: true · kept+below==100 at every step: true
  0,05 → 100 + 0      0,45 → 93,8 + 6,2      0,95 → 38,4 + 61,6
```

The reading is now `при пороге 0,45 останется 93,8% рамок · 6,2% ниже порога`, the count line
`24 499 из 26 118 рамок · 1 619 ниже порога` (`keptCount = boxes − belowCount`, so it sums to
26 118), and `aria-valuetext` repeats both. The «Уверенность» caption is rendered from
`thrRow(45).below`, so the card and the slider read the same row by construction.

> Deliberate deviation: the readout prints **93,8%**, not the briefed «94%». 94 + 6,2 = 100,2
> and the item asks for a pair that always sums to 100. If the headline rounding is wanted,
> it is `Math.round(row.kept)` in one place.

**3. «Разобрать выборку» → «Эталон».** The handler already switched to `tab-gold`; the panel
now opens with the quiet strip
`Разбор пилота: кадр помечается эталоном после проверки — 0 из 40 проверено`
(`.q-pilot-note`, surface-2, 1px hairline, 12px text, check icon 12px). «Откатить пилот»
stays in the pilot result footer next to it. No review screen was invented. Verified end to
end: pilot → «Запустить пилот» → result → «Разобрать выборку» → `tab-gold` active, dialog
closed, note visible.

**4. Both verdict states.** A mockup-only segmented control in the sidebar footer
(`.q-dev` + `data-mock`, with a `MOCKUP ONLY` comment above it): «Демо [A][B]», 20px pills,
`role="group"`, `aria-pressed` per state and a full `aria-label` per state. One record
(`VERDICTS`) drives both surfaces, so the card and the dialog cannot drift:

| | A | B |
|---|---|---|
| badge | «Дообучение оправдано» · warning | «Данных мало» · neutral |
| headline | «Правок ожидается 19–27% рамок» | «Правок ожидается 24–31% рамок» |
| sub-line | «≈ 1,4 ч на 2 400 кадров · оценка по пилоту, 40 кадров» | «≈ 1,8 ч на 2 400 кадров · …» |
| chips | 22% · Recall 48% · 214 кадров новее модели | 24% · Recall 48% · Только 40 исправленных кадров — меньше порога 200 |
| `data-verdict` | `retrain` | `sparse` |

The «Почему такой вердикт» dialog renders `#verdictModalReasons` and `#verdictSources` from
the same record: in B the three reasons are «24% рамок тронуто в пилоте» (13% сдвиг, 5%
размер, 3% удалено, 3% добавлено — sums to 24), the recall reason, and «Только 40
исправленных кадров — меньше порога 200», sourced as «пилот 40 кадров, порог 200
исправленных кадров, история правок». A→B→A round-trips to identical DOM text (verified).

**Fixed while verifying (round-1 defect, not in the four items).** The inline `<svg>` sprite
sat in normal flow: its line box pushed `.q-window` 15px down, made the document scroll 4px
and clipped the sidebar footer — which is exactly where the new toggle lives, so it showed up.
`.q-sprite { position: absolute; width: 0; height: 0; overflow: hidden; }` removes it from
flow; `scrollY` is 0 and the footer ends 12px above the viewport edge at 732px.

## Verification

```text
Get-ChildItem docs/design/mockups
  quality-view.html   135699   (only file)

Select-String 'https?://|//cdn|!important'   → 0
Select-String 'style="'                      → 0
Select-String 'window\.'                     → 0
hex outside the two token blocks             → 0 (34 lines, all ≤ 151)

python scripts/check_ui_rules.py
  rule                   now  baseline   delta
  emoji                    0         0       0
  inline_css             286       300     -14
  important_css           64        64       0
  patch_tags             266       267      -1
  raw_hex_css             48        79     -31
  cyrillic_html            0         0       0
  window_globals         513       516      -3
  main_js_lines        11933     12306    -373
  OK: no UI debt regression.        EXIT=0

python scripts/check_i18n.py
  OK: no new untranslated strings (legacy baseline: 0).   EXIT=0

git status --short
  ?? docs/agents/runs/
  ?? docs/design/mockups/
```

Browser (Chrome, `file://`, chrome-devtools MCP):

- console: `<no console messages found>` after the full click-through; network: 1 request (the file).
- 1280 → `#qScroll` 993/993, document 1280 (the sprite fix also removed the stray scrollbar);
  1920 → `.q-column` 1440, `#qScroll` 1633/1633, document 1920.
- all eight dialogs re-tested: `opened / focusIn / closed / returned` all true.
- reduced motion re-measured: `.c-modal` `transform: none`, `opacity 0.08s`; panel `q-panel-fade 0.08s`.
- threshold table: 19 rows, monotone, sums 100 (numbers above).
- verdict: A → B → A card + dialog, and the B dialog screenshot.

What each item looks like now (one line each):

1. **Keypoints** — 17 rows, header `17 точек · средняя видимость 76%`, coverage line names the
   mean and the count; the frame dialog says «из 17».
2. **Threshold** — «при пороге 0,45 останется 93,8% рамок · 6,2% ниже порога», counts
   `24 499 из 26 118 · 1 619 ниже`, every step summing to 100.
3. **Pilot review** — a quiet strip above the 40 tiles: «Разбор пилота: кадр помечается
   эталоном после проверки — 0 из 40 проверено».
4. **Verdict** — «Демо [A][B]» under the model name; B repaints the card in neutral grey with
   the 24–31% wording and swaps the dialog's three reasons.

## Contract additions (round 2)

`.q-dev__seg`, `.q-dev__segbtn` (+ `.is-active`) — mockup-only, `data-mock` on the wrapper;
`.q-pilot-note` (+ `.q-icon`); `[data-verdict-state="A|B"]`; `#verdictBadge` (class + text are
owned by the renderer), `#verdictHeadline`, `#verdictSub`, `#verdictReasons`,
`#verdictModalReasons`, `#verdictSources`; `#confCaption`, `#kpHint`, `#kpMean`, `#kpCount`.
JS: `BELOW` (one number per row), `thrRow(step)`, `VERDICTS`, `renderVerdict(state)`.

## Open questions (round 2)

1. **93,8% vs 94%** in the readout — kept 93,8 so the pair sums to 100; say the word and it
   rounds to 94 (the table and the `aria-valuetext` would still be exact).
2. **B's break-down** (13% сдвиг / 5% размер / 3% удалено / 3% добавлено) was derived so the
   parts sum to the new 24%; the owner may have a real split.
3. The round-1 list stands otherwise; the keypoint 16/17 item is closed.

---

# Round 3 — audit findings, 2026-12-01

Input: `docs/agents/runs/2026-12-01-quality-view-mockup/audit-1.md` (PASS WITH NOTES,
4 × P2, 6 × P3). Only the findings below were touched; P3-6 is recorded as rejected and the
17 rows stay. File: `docs/design/mockups/quality-view.html`, now 2 845 lines / 143 036 B.

## Status

done

## Finding by finding — what the code does now

### P2-1 — worst-frames list has a filename column

The «Рамки» table is now `Кадр · Файл · Мин. conf · Рамок · Проблемы · [Открыть]`. The file
is its own column, rendered through `.q-fname` (`max-width: 168px; overflow: hidden;
text-overflow: ellipsis; white-space: nowrap`) with the full name in `title` and as the button
text. The `<th scope="row">` moved to the filename, so a screen reader announces the row by
file. Measured: a 50-character name caps at 168px, the row stays 44px high (no wrap) and
`#qScroll` stays 993/993 at 1280.

### P2-2 — the frame dialog is data-driven

`setFrame()` now renders the whole body from the clicked row: title, filename, the row's chips
(`#frameTags`), four facts (min conf, boxes, behaviour, keypoints), the box list and a note.

- `FRAMES` pins frame 1 137 to the documented content: min 0,31 · 3 boxes · «лежит 2 · стоит 1»
  · 14 из 17 точек · the three boxes with the ID switch · the 12,4% skeleton note — unchanged.
- `frameRecord()` / `frameTags()` read `DATA.worst` and `DATA.queue`; a `nobox` frame gets
  count 0, `min: null` (rendered «—»), no table (`#frameBoxWrap` hidden) and the quiet line
  «модель не нашла объекты в этом кадре». Other rows derive count/min/behaviour/keypoints and
  show up to three boxes with «Показаны первые 3 из N рамок» when N > 3.

Verified: 2 044 → `Мин. уверенность —`, `Рамок 0`, no boxes, empty-state line; 1 137 → the
three documented boxes; 1 760 → 11 boxes, three listed, note says so.

### P2-3 — no handler on the row; focus returns to a real button

`<tr>` carries no `data-*` and no click handler any more. The filename is a real `<button>`
(`.q-rowbtn`) whose `::after { position: absolute; inset: 0 }` stretches the click target over
the row (`tr.is-rowtarget` is the positioned ancestor); the action cell is
`position: relative; z-index: 1` so «Открыть» stays clickable. So the row is still clickable
(brief), the click lands on a real button (AGENTS §4.2), and focus returns to it.

`closeModal()` now resolves the opener: if it is missing from the document it falls back to the
queue/worst row button, then the selected tab — never `<body>`.

Verified: `elementFromPoint` over the chips cell and the score cell returns the row button;
clicking there opens «Кадр 1 137»; Esc puts focus back on `[data-frame="1137"]` (the button).

### P2-4 — state B no longer claims 214 corrected frames

B's third chip and third reason read «140 исправленных кадров — меньше порога 200», the reason
text explains «140 из 200», and the sources line says «пилот 40 кадров, 140 исправленных
кадров, порог 200». A keeps «214 исправленных кадров новее модели». With B active,
`/214\s+исправлен/i` over the whole body is false; with A it is true; A→B→A round-trips
identically. (The queue caption «214 в прогоне» is the fixture's *frames without boxes* count —
a different quantity — and stays; see Open questions.)

### P3-1 — slider step and readout agree

`#thrRange` is `step="5"`, matching the table granularity, and `fmtPct()` prints one decimal for
both numbers at every stop (93,8 / 6,2 … 100,0 / 0,0). All 19 stops re-checked: monotone,
`kept + below = 100` each, 0,45 → 93,8 + 6,2.

### P3-2 — «Рамок на кадр» caption is derived

`perFrame` was re-cut and `quantileBin(values, q)` computes the median, p10 and p90 that are
rendered into `#perFrameCaption`. Independent recomputation from the array: sum 100, median 11,
p10 3, p90 19 — the caption prints what the bars say.

### P3-3 — marker, colour and caption share one cut

The histogram is re-binned to **18 bins of 0,05** so 0,45 is a bin edge: `confCut =
round((0,45 − 0,05) / 0,05) = 8`, the marker sits at 8/18 = 44,44%, the amber run is the first 8
bars and `CONF_BELOW` is their sum (6,2). That one value feeds the «6,2% ниже порога 0,45»
caption *and* the slider's 0,45 row (`BELOW[45]`), so the three can no longer disagree.

Why the bin count changed: at 20 bins 0,45 falls inside a bar, so either the amber run or the
6,2% had to be wrong — 8 amber bars of 20 sum to 6,2 but leave a gap at the marker, 9 bars sum
to 7,8 and contradict the caption. 18 × 0,05 is the smallest change that makes the cut exact.

### P3-4 — «<32 px» band derived from the log axis

`sizeCut = round((log2 32 − log2 8) / (log2 512 − log2 8) × 15) = 5`, the sizes array was
re-cut so its first five bins sum to 8,4, and `SIZE_BELOW` renders the caption. Five amber bars
out of 15 is 33,3% of the axis, exactly where 32 px falls between 8 and 512.

### P3-5 — 1 137 carries «Смена ID»

`DATA.queue` and `DATA.worst` both tag frame 1 137 with `id`; the queue chip «Смена ID» now
returns 3 rows (was 2) and the row that the tracking table points at is no longer hidden by
that filter. The frame dialog already flags the ID-switch box.

### P3-6 — rejected, not a defect

17 keypoint rows stay; the brief's «16» is the typo (confirmed by the auditor and by
`config.py:56-74`).

## Verification

```text
docs/design/mockups/quality-view.html   2 845 lines / 143 036 B (only file in the folder)

python scripts/check_ui_rules.py
  rule                   now  baseline   delta
  emoji                    0         0       0
  inline_css             286       300     -14
  important_css           64        64       0
  patch_tags             266       267      -1
  raw_hex_css             48        79     -31
  cyrillic_html            0         0       0
  window_globals         513       516      -3
  main_js_lines        11933     12306    -373
  OK: no UI debt regression.        EXIT=0

python scripts/check_i18n.py
  OK: no new untranslated strings (legacy baseline: 0).   EXIT=0

Select-String 'https?://|//cdn'  → 0      'style="' → 0      '!important' → 0
Select-String 'window\.'         → 0      'q-rowlink' → 0
hex lines 34, max line 142, outside the two token blocks → 0
git status --short → ?? docs/agents/runs/   ?? docs/design/mockups/
```

Chrome (`file://`, chrome-devtools MCP), after the fixes:

- console: `<no console messages found>`; network: 1 request (the document).
- 1280 → `#qScroll` 993/993, document 1280; 1920 → column 1440, `#qScroll` 1633/1633, document 1920.
- tabs: each of the 7 selects itself and shows exactly one panel.
- queue chips: all 15 / nobox 4 / dup 4 / lowconf 6 / jump 4 / **id 3** / behavior 3.
- «Показать» (Скачки) → tab Очередь, chip `jump` active.
- dialogs: 8/8 open, focus inside, Esc closes, focus returns (evaluate/freeze re-checked with
  the Эталон tab active).
- row click via the overlay → «Кадр 1 137», focus back on the row button.
- frame dialog: 2 044 empty state; 1 137 unchanged; 1 760 derived with «первые 3 из 11».
- slider: step 5, 19 stops monotone, sums 100, 0,45 → 93,8 / 6,2.
- captions: «6,2% ниже порога 0,45» (8 amber bars of 18, marker on their edge);
  «медиана 11 · p10 3 · p90 19»; «8,4% мельче 32 px» (5 amber bars of 15).
- theme light↔dark; verdict A↔B↔A identical, B = «Данных мало» + 140.
- reduced motion: modal `transform: none`, `opacity 0.08s`; panel `q-panel-fade 0.08s`.

## Contract changes (round 3)

- `.q-rowlink` removed. New: `tr.is-rowtarget` (positioning context), `.q-rowbtn` (the filename
  button that owns the row-wide `::after`), `.q-fname` (168px ellipsis).
- `#worstBody` is now six columns; `<th scope="row">` is the filename.
- Frame dialog slots: `#frameTags`, `#frameFacts`, `#frameBoxWrap`, `#frameBoxes`, `#frameNote`.
- JS: `FRAMES`, `FLAG_BY_TAG`, `frameTags()`, `frameRecord()`, rewritten `setFrame()`;
  `CONF` / `confCut` / `confMarker` / `CONF_BELOW`, `SIZE` / `sizeCut` / `SIZE_BELOW`,
  `quantileBin()`, `PERF`, `fmtPct()`; `BELOW[45]` is now `CONF_BELOW` (no separate 6,2 literal).
  `DATA.confBelow` is gone; the 6,2 lives in the bin array and is derived everywhere.

## Open questions (round 3)

1. The queue caption still says «214 в прогоне» — the fixture's frames-without-boxes count, not
   corrected frames. If B must hide every 214 on screen, that line needs a B variant.
2. B's break-down (13 / 5 / 3 / 3) is still derived to sum to 24%.

---

# Round 4 — the shared 214 numeral, 2026-12-01

One change, one line: the «Очередь» caption no longer prints 214. It now reads
**«96 кадров без рамок из 2 400 — после фильтра «пусто и не одиночный кадр». Сумма чипов больше
объединения — пересечения допустимы.»** — same filter, same 96, the pre-filter count is simply
not stated. Nothing else in the file changed (2 845 lines / 143 029 B).

Result: on «Обзор» the only visible 214 is the A verdict chip «214 исправленных кадров новее
модели» (B shows 140). Two occurrences survive elsewhere and were left alone on the "do not
touch other tabs" rule: the «Поведение» matrix cell 214 (row «идёт» → «лежит», inside the
verified row total 3 134) and the frame range «1 211–1 214» in the «Трекинг» table. Neither is
a corrected-frames claim; changing either would edit another tab's audited data.

Checks: `check_ui_rules` table identical (`main_js_lines 11933/12306`, `inline_css 286/300`,
`important_css 64/64`, `raw_hex_css 48/79`, `window_globals 513/516`, `emoji 0`), `check_i18n`
OK, 0 `style="`, 0 `!important`, 0 external URLs, console clean.



