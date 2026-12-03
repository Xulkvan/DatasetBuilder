# Brief — Quality view clickable mockup

- **id:** 2026-12-01-quality-view-mockup
- **date:** 2026-12-01
- **source:** chat (owner approved design B/C/A; pilot = 40 frames)
- **class:** normal (single-file visual deliverable, no product code)
- **split:** ui
- **audit:** code (visual verification by orchestrator + owner)

## Goal

Produce **one self-contained HTML file** the owner can open directly from disk
(`file://`) in Chrome, showing the planned "Качество" (Quality) screen of
DatasetBuilder with **working tabs, working buttons and working modals**, so the
owner can judge the layout and the interaction model **before** implementation
and before a plan is written.

This is a **mockup, not product code**. It is not wired to the backend, not
imported by the app, and must not be referenced from `index.html`,
`js/**`, `style.css` or `i18n.js`.

## Non-goals

- No backend, no API calls, no fetch, no localStorage required (in-memory state
  is enough; `localStorage` for the theme toggle is allowed but optional).
- No changes to `index.html`, `style.css`, `i18n.js`, `js/**`, `style.css`,
  `routers/**`, `services/**`, `models.py`, `config.py`, tests, or any config.
- No chart library, no icon library, no web fonts, no external CSS/JS/images.
- No new design-system document, no ADR.
- Not a production component; do not add TypeScript types or tests.

## Files in scope (exactly one file)

- `docs/design/mockups/quality-view.html` (new)

Create the directory. Nothing else may be created or modified.

## Ownership

- `ui` — `docs/design/mockups/quality-view.html`

No `server` half. No other path belongs to this run.

## Environment

- Standalone file opened via `file://` in Chrome. Must render with no server.
- Windows 11, Chrome. Test at 1280 and 1920 CSS px.
- Dark and light themes both must be finished and switchable **in the mockup**.

## What the screen must contain

Mimic the real app shell closely enough to judge density: a narrow project
sidebar on the left (project name, nav items «Кадры», «Качество» (active),
«Модели», «Экспорт», «Настройки»), and the quality area on the right.
Density target: professional Apple-style app (Xcode/Final Cut), 13px base,
control heights 28/32/36, 4px spacing grid, glass only in chrome.

### Header

- Title «Качество», project «Загон-2 · камера 3», meta line
  «1 видео · 2 400 кадров · модель yolov8s-pig-v3.pt (18.11.2026)».
- Buttons: «Сравнить модели» (secondary), «Пересчитать» (primary),
  theme toggle (icon button with `aria-label`, sun/moon inline SVG).

### Verdict card (always visible above the tabs)

- Headline: «Правок ожидается 19–27% рамок» with sub-line
  «≈ 1,4 ч на 2 400 кадров · оценка по пилоту, 40 кадров».
- Three reason chips, each clickable → modal «Почему такой вердикт»:
  «22% рамок тронуто в пилоте», «Recall на эталоне 48% (40 кадров)»,
  «214 исправленных кадров новее модели».
- Status badge: «Дообучение оправдано» (warning tone) — and a second state must
  exist in the markup (commented out or toggled by a dev switch): «Данных мало».
- Right side: small «Пилот» button opening the pilot modal.

### Tabs (all switch, each with real content)

`Обзор | Рамки | Скелеты | Поведение | Трекинг | Очередь (312) | Эталон (40)`

**Обзор** — six metric cards, each a small inline-SVG chart with a one-line
reading, plus a «Где болит» list and a video quality timeline:

1. «Уверенность» — histogram of 20 bins 0.05…0.95 with a vertical marker at
   0.45; caption «6,2% ниже порога 0,45».
2. «Рамок на кадр» — histogram; caption «медиана 11 · p10 3 · p90 19».
3. «Размеры» — log-scale histogram of box side in letterbox px; caption
   «8,4% мельче 32 px».
4. «Длины треков» — bar chart of buckets 1, 2–4, 5–9, 10–29, 30–99, 100+;
   caption «34% короче 5 кадров».
5. «Скачки и разрывы» — small sparkline/bar per 100 frames; caption
   «14 смен ID · 41 разрыв».
6. «Поведение × источник» — stacked horizontal bars per class
   (lie/stand/walk/eat/drink) with three segments
   (ручное / эвристика / классификатор) and a legend.
- «Где болит»: five rows with count + «Показать» button that switches to
  «Очередь» with the matching filter chip active:
  «Кадры без рамок — 96», «Дубли рамок — 88», «Низкая уверенность — 121»,
  «Скачки треков — 34», «Расхождение поведения — 27».
- **Timeline strip**: one horizontal row of 2 400 frames as colored segments
  (green ok / amber weak / red problem), tick labels 0, 600, 1200, 1800, 2400,
  hover shows a tooltip «кадр 1 137 · 3 рамки · низкая уверенность». Clicking a
  segment opens the frame-detail modal.

**Рамки** — metric list (precision/recall/F1/mAP@0.5/median IoU/center shift as
rows with values), a **working confidence slider** 0.05…0.95 that live-updates
«при пороге 0,45 останется 93,8% рамок, 6,2% ниже порога» from a small fixed
lookup table (monotone, plausible), and the worst-frames list (10 rows:
filename, min conf, box count, problem chips). Row click → frame modal.
Kept share must satisfy `kept + below = 100` at every step: at 0,45 that is
93,8% kept and 6,2% below, both printed from one table row.

**Скелеты** — coverage cards («61% рамок со скелетом», «7,8% кадров с прыжком
>10% диагонали»), a 17-row per-keypoint table (name RU, visibility mean bar,
jitter %), and a short «Что это значит» note. `config.py:56-74` defines 17
points; use exactly these names: нос, макушка, ухо Л, ухо П, шея, холка, спина,
таз, хвост, колено ПЛ, копыто ПЛ, колено ПП, копыто ПП, скак. ЗЛ, копыто ЗЛ,
скак. ЗП, копыто ЗП.

**Поведение** — 5×5 confusion-matrix heatmap (ручное × эвристика) with axis
labels and cell counts, kappa values («эвристика × классификатор 0,62»,
«эвристика × ручное 0,71»), and a flip-rate card («поведение меняется 9,4%
кадров внутри трека»).

**Трекинг** — track-length histogram, table of 5 suspected ID switches
(«трек 42 → 91, кадры 1 137–1 141, IoU 0,71»), list of 5 largest gaps, and
coverage line «видео покрыто треками на 87%».

**Очередь** — filter chips (Все 312 / Без рамок 96 / Дубли 88 / Низкий conf 121 /
Скачки 34 / Смена ID 14 / Поведение 27), chips actually filter the list.
List of ~15 rows: index, filename, score 0–100, chips, «Открыть» button →
frame modal. Include a header line «Отсортировано по индексу сомнительности».

**Эталон** — 40 frame thumbnails as numbered tiles (no images: use a tinted
placeholder with the frame number), buttons «Заморозить эталон» and
«Оценить прогон» (both open modals), and an evaluation table:
precision 0,91 · recall 0,48 · F1 0,63 · mAP@0.5 0,52 · медианный IoU 0,78 ·
сдвиг центра 4,2% — with a note «сравнивается с замороженным снимком».

### Modals (all must open, close, and be usable)

1. **«Пересчитать метрики»** — what will be recomputed (list), a fake progress
   bar that animates to 100% in ~2s, then «Готово» state; footer «Закрыть».
2. **«Пилот: 40 кадров»** — radio 20/40/100 (default 40), two checkboxes
   («стратифицировать по видео», «по плотности кадров» — default checked),
   text «Пилотные рамки помечаются и откатываются одной кнопкой», primary
   «Запустить пилот» → progress → result state «Пилот готов: 40 кадров,
   +482 рамки, 96% кадров с объектами» with buttons «Разобрать выборку»
   (primary) and «Откатить пилот» (destructive).
3. **«Откатить пилот»** — destructive confirm: what will be deleted
   («482 рамки прогона, кадры не удаляются»), buttons «Отмена» / «Откатить».
   Confirm switches to a done state.
4. **«Сравнение моделей»** — table A/B on the эталон: `yolov8s-pig-v3.pt`
   (активная) vs `yolov8s-pig-v4-rc.pt`: recall 0,48 / 0,57, precision 0,91 /
   0,89, медианный IoU 0,78 / 0,79, правок 22% / 17%. Winner row highlighted,
   button «Сделать активной» on the candidate (opens a confirm).
5. **«Почему такой вердикт»** — three numbered reasons with the numbers and a
   line «Откуда взято: пилот 40 кадров, эталон 40 кадров, история правок».
6. **«Кадр 1 137»** — frame detail: filename, min conf, 3 boxes listed with
   confidence and flags, keypoints present, behavior, buttons «Открыть в
   редакторе» (disabled with tooltip «в макете недоступно») and «Закрыть».
7. **«Оценить прогон»** — pick a run from a select (2 runs), «Оценить» →
   result block with the same metrics as the эталон table.

Modal behaviour: backdrop click and Esc close; focus moves into the modal and
returns to the opener; only one modal at a time; `role="dialog"`,
`aria-modal="true"`, labelled by its title.

## Visual contract

- **Read `style.css` and copy the real token values** from `:root` and
  `html[data-theme="dark"]` (colour, spacing, radius, elevation, type, motion).
  The mockup must look like the app, not like a generic dashboard.
- Tokens only in the mockup CSS; no raw hex outside the token blocks; no
  `!important`; no inline `style="…"` attributes — classes only.
- Charts are inline SVG (hand-written or built by a small script), never images.
  Axis labels, gridlines subtle, no 3D, no gradients on data.
- Icons: inline SVG, 24×24 viewBox, `currentColor`, `aria-hidden="true"`,
  stroke 1.75. No emoji anywhere.
- Focus ring always visible: 2px accent, 2px offset. Every interactive element
  is a real `<button>`/`<a>`/`<input>`.
- Motion: only `transform`/`opacity`, durations 120–220ms, and a
  `@media (prefers-reduced-motion: reduce)` block that removes travel.
- Dark theme is a first-class theme: every surface, border, chart colour and
  badge has a dark value and looks finished.
- No horizontal overflow at 1280 px; at 1920 the content column maxes out
  (~1440 px) instead of stretching.

## Data fixture (keep every number consistent across tabs)

Use exactly these numbers; the owner will notice drift.

- Project «Загон-2 · камера 3»: 1 видео, 2 400 кадров, 26 118 рамок.
- Active model `yolov8s-pig-v3.pt`, trained 18.11.2026.
- Autolabel run 29.11.2026 14:12, conf 0.45, IoU 0.5, TTA off:
  214 кадров без рамок (→ 96 после фильтра «пусто и не одиночный кадр»),
  88 дублей отброшено, 6,2% рамок ниже порога.
- Пилот: 40 кадров, +482 рамки, 96% кадров с объектами, 2,1 с/кадр,
  22% рамок тронуто (13% сдвиг, 4% размер, 3% удалено, 2% добавлено),
  интервал 19–27%, ≈1,4 ч на 2 400 кадров.
- Эталон: 40 кадров, precision 0,91, recall 0,48, F1 0,63, mAP@0.5 0,52,
  медианный IoU 0,78, сдвиг центра 4,2%.
- Треки: 187, из них 21 из одного кадра, 34% короче 5 кадров, 41 разрыв,
  14 подозрений на смену ID, покрытие 87%.
- Скелеты: 61% рамок со скелетом, джиттер 3,1% диагонали, 7,8% кадров с
  прыжком >10%.
- Поведение: lie 46%, stand 27%, walk 12%, eat 9%, drink 6%;
  kappa 0,62 (эвристика × классификатор), 0,71 (эвристика × ручное);
  flip 9,4%.
- Очередь: 312 всего = 96 без рамок + 88 дублей + 121 низкий conf +
  34 скачка + 14 смена ID + 27 поведение (пересечения допустимы, сумма
  больше объединения — так и должно быть).
- Исправлено человеком новее модели: 214 кадров.

## Acceptance

1. `docs/design/mockups/quality-view.html` exists, is the only new file, and
   opens from `file://` with zero console errors and zero network requests
   (no `http://`, `https://`, `//cdn`, no external `src`/`href` except `#`).
2. Sidebar, header, verdict card and all seven tabs render; tabs switch and
   each shows its own content as specified above.
3. The confidence slider on «Рамки» updates the «останется X% рамок» text live.
4. The queue filter chips filter the list, and «Показать» on «Где болит» jumps
   to «Очередь» with the matching chip active.
5. All seven modals open and close; Esc and backdrop close; focus returns to the
   opener; only one is open at a time.
6. Theme toggle switches light/dark; both themes look finished; no unreadable
   contrast on badges, chips, chart axes or the timeline strip.
7. No emoji, no `!important`, no inline `style=` attributes, no raw hex outside
   the two token blocks, no external assets.
8. No horizontal overflow at 1280 px; layout holds at 1920 px.
9. `prefers-reduced-motion: reduce` removes travel from modal/tab transitions.
10. Numbers match the fixture table above, everywhere.

## Verification commands

```powershell
# file exists, single file
Get-ChildItem docs/design/mockups
# no external references
Select-String -Path docs/design/mockups/quality-view.html -Pattern 'https?://|//cdn|!important' -AllMatches
# no inline style attributes and no emoji
Select-String -Path docs/design/mockups/quality-view.html -Pattern 'style="' -AllMatches
# guardrails unchanged
python scripts/check_ui_rules.py
python scripts/check_i18n.py
git status --short
```

Open the file in Chrome at 1280 and 1920, light and dark, and capture
screenshots; report what you saw.

## Owner decisions already made

- Screen model **B**: a dedicated project view, not a bigger modal.
- **C inside it**: golden set + real precision/recall/mAP/OKS as a tab.
- **A as export**: report/CSV is an export of this screen, not the product.
- Pilot size: **40 frames** (the golden set grows out of the pilot).
- Verdict logic is rule-based with visible reasons, not a score.

## Stop conditions

- Anything that would require touching a product file, a token value in
  `style.css`, or `index.html` — stop and report instead.
- A number in the fixture that contradicts another tab — stop and ask.
- The mockup cannot be opened from `file://` without a server — stop and report.
