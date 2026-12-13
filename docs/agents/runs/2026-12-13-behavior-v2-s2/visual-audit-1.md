# visual-audit-1 — Behavior v2 / S2 (rules v2, calibration v2, «Проверить разметку»)

- **Run:** `2026-12-13-behavior-v2-s2`
- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s2/brief.md` (§S2 UI sketch, `## Acceptance` 4/5/9/10/11, `## Owner decisions`)
- **Design:** `docs/design/DESIGN.md` §“Behaviour block (V16.2 S2)”, `AGENTS.md` §4
- **Mode:** read-only. No product file was edited. No server was started, restarted or stopped.
  The only write side effects are the demo-data ones the brief allows: two “Калибровать”
  clicks on project 1 (both refused, nothing written) and one on project 2 (`notEnough`,
  nothing written).

## Vision

`ok` — `scripts/fixtures/vision/probe-1.png` shows **DELTA-7** in black capitals on a white
field. The image was read directly, not inferred from the DOM.

## Verdict

**PASS WITH NOTES** — every acceptance bullet this auditor can reach is met on the live
`:8010` build; two P2 defects (a class collision and a misleading empty-state sentence) and
three P3 polish items are recorded below. No P0, no P1.

## Environment

- `http://127.0.0.1:8010` (the only instance; `:8000` never contacted). Local auth, no login.
  `GET /` → 200; the running build answers the **v2** payloads
  (`/behavior/summary` → `labeled 24`, `/behavior/thresholds` → six keys + `source`/
  `engine`/`excluded_classes`, `/behavior/review` → `total 24, disagreements 5`), so the
  frontend implementer’s “instance still serves S1” caveat no longer applies.
- Data: project 1 “S2 demo behaviour” (24 labelled: 13 stand / 10 eat / 1 walk, all
  `behavior_source` NULL), project 2 “S2 demo empty” (0 labels).
- Locales RU and EN, themes light and dark, viewports 1280 / 1440 / 1920, plus
  `prefers-reduced-motion: reduce`. Keyboard-only passes done with real Tab/Shift+Tab/
  Enter/Space/Esc.
- The app was left as found: RU, light, project 1, no dialog open.

### State matrix (width × theme × locale × state)

| # | State | 1280 | 1440 | 1920 | light | dark | RU | EN | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Settings → Поведение, default | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | `screens/1-panel-1280-light-ru.png`, `screens/5-panel-1440-dark-en.png`, `screens/6-panel-1920-dark-en.png`; the 6 remaining width/theme combos measured (no overflow) |
| 2 | «Калибровать» → `saved=false` | ✅ | — | — | ✅ | — | ✅ | — | `screens/2-calibrate-warning-1280-light-ru.png` (+ EN text read live, `is-warning`) |
| 3 | «Показать пороги» | ✅ | — | — | ✅ | ✅ | ✅ | ✅ | `screens/3-thresholds-1280-light-ru.png`; EN dark read live (`cyr: false`) |
| 4 | «Проверить разметку» (5 rows) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | `screens/4-review-1280-light-ru.png`, `screens/7-review-1280-dark-en-focus.png`; table `scrollWidth == clientWidth` at all three widths |
| 5 | Empty project, panel + review empty | ✅ | — | — | — | ✅ | — | ✅ | `screens/8-empty-1280-dark-en.png`; RU wording read live |
| 6 | Reduced motion | ✅ | — | — | — | ✅ | — | ✅ | computed styles: dialog `transition-property: opacity; 0.08s`, `transform: none`; block has no transition |
| 7 | Console / network | ✅ | | | | | | | 0 errors, 0 warnings, 0 failed requests |

`—` = not captured as a picture in this run (8-screenshot budget). Those cells were checked
by reading the live DOM/computed styles, and are named as such below.

## Acceptance re-check

1. **Counts line.** PASS — `Размечено 24 · вручную 0 · без источника 24 · Стоит: 13 ·
   Ест: 10 · Ходит: 1 (!)`; per-class values present, the weak class carries both
   `is-warning` and an `aria-hidden` `(!)`.
   `screens/1-panel-1280-light-ru.png` shows the line, the bold `Ходит: 1 (!)`, the weak
   sentence and the five buttons in the plan’s order.
2. **Weak-class sentence.** PASS — `Слабый класс: Ходит — 1 · для ML нужно ≥ 5`
   (RU) / `Weak class: Walk — 1 · ML needs ≥ 5` (EN), hidden on a project with no labels.
   `screens/1-panel-1280-light-ru.png`, `screens/5-panel-1440-dark-en.png`.
3. **Five buttons, plan order.** PASS — `Проверить разметку`, `Калибровать`, `Сбросить`,
   `Показать пороги`, `Обучить ML-классификатор`; all real `<button type="button">`, the
   four shipped `data-action` values unchanged, the new one on `data-behavior-action`
   (so `tests/test_shell_contract.py`’s counters are untouched). Visible in
   `screens/1-panel-1280-light-ru.png`.
4. **Shipped classifier line + hint.** PASS — `ML-классификатор не обучен` /
   `ML classifier not trained`, and the hint “Правила читают позу относительно торса…”.
   `screens/1-panel-1280-light-ru.png`.
5. **`saved=false` is a warning, never success.** PASS — the plate is neutral ink on
   `--fill-1` with a 1 px amber border and reads
   `Калибровка: 78,3 % (было 78,3 %) — улучшения нет, пороги не сохранены`; the toolbar
   status is `class="visible"` only (no `success`, no green). Nothing was written:
   `GET /thresholds` still answers `source: "default"` after both attempts.
   `screens/2-calibrate-warning-1280-light-ru.png`.
6. **`saved=true` reachability.** NOT REACHABLE — project 1 has a single usable
   measurement cluster (CV gain 0) and refuses by design; project 2 has no labels and
   answers `notEnough` (also captured: `is-error`, `role="alert"`,
   `Not enough data (need ≥ 10 labeled behaviors)`). Producing `saved=true` would need
   labels that do not exist in the demo instance; the success plate, the stale plate and the
   `source: "calibrated"` line were therefore not observed as pixels.
7. **Thresholds dialog: two groups, six live values, units, source, engine, drink.**
   PASS — `Поза`: `Голова опущена 1`, `Лёжа: отступ копыт 0,35`, `Лёжа: вытянутость
   корпуса 1,1` (длины торса); `Движение`: `Шаг: скорость 0,25`, `Активность: скорость 1`
   (длины торса/с), `Активность: смещение 0,6` (длины торса); `Источник: по умолчанию ·
   Движок: правила`; `Исключённые классы → drink правилами не выдаётся`.
   `screens/3-thresholds-1280-light-ru.png` shows all of it; EN dark reads
   `Source: default · Engine: rules` with `cyr: false`.
8. **No retired threshold keys anywhere.** PASS — `drink_thr`, `active_delta`,
   `active_per_frame`, `active_bbox_ratio` appear zero times in `document.body.innerText`
   and zero times in `document.body.innerHTML` while the dialog is open.
9. **Review header and five rows.** PASS — `всего 24 · расхождений 5` /
   `total 24 · disagreements 5`, five rows, columns `Кадр / Вручную / Правила /
   Уверенность / Причина`. `screens/4-review-1280-light-ru.png`,
   `screens/7-review-1280-dark-en-focus.png`.
10. **Every reason carries numbers.** PASS — `nose_drop=1.15 >= 1.00`,
    `nose_drop=1.68 >= 1.00`, `body_extent=0.07 < 1.10`,
    `hoof_offset=0.64 >= 0.35, nose_drop=0.04 < 1.00`,
    `hoof_offset=0.77 >= 0.35, nose_drop=0.79 < 1.00`. Visible in both review screenshots.
11. **`drink_not_producible` as words.** NOT VERIFIED VISUALLY — project 1 has no `drink`
    labels (`per_class` has none), so no row can carry the marker. The key exists in both
    languages (`behavior.review.notProducible`: “drink правилами не выдаётся — метка не
    воспроизводима” / “drink is never produced by the rules — the label cannot be
    reproduced”); its rendering is unproven.
12. **Row click opens the frame, focus stays in the list.** PASS — clicking the visible
    filename of row 1 left `document.activeElement` on that row’s button inside the dialog;
    clicking the *Human cell* (`td`) of row 2 selected `frame_018.jpg` in the image list and
    moved focus to that row’s button. Frame ids matched the API (`frame_017.jpg` = image 18).
13. **Esc closes, focus returns to the trigger.** PASS — Esc on the review dialog closed it
    and put focus on `button.c-behavior__review` (“Проверить разметку”); the settings modal
    underneath stayed open. The header `X` does the same. Esc on the thresholds dialog
    returned focus to `button[data-action="showBehaviorThresholds"]`.
14. **Dialog traps.** PASS — in the review dialog Tab cycles close → 5 row buttons → close
    (6 stops, never leaves the dialog); in the thresholds dialog Tab stays inside; focus ring
    is the accent outline on every stop.
15. **Keyboard-only over the block.** PASS — Tab reaches `Проверить разметку → Калибровать →
    Сбросить → Показать пороги → Обучить ML-классификатор` in that order with a visible ring;
    Enter opened the review dialog, Space opened the thresholds dialog.
16. **The settings button calibrates the project open in the modal.** PASS — with “S2 demo
    empty” open in settings, «Калибровать» POSTed
    `/api/projects/2/behavior/calibrate` (200) and the panel showed the project-2
    `notEnough` error; the palette command “Behaviour calibration” (Ctrl+K, Enter, no modal
    open) POSTed `/api/projects/1/behavior/calibrate`. The busy-4 promise is visibly true.
17. **Empty project.** PASS with a copy note — panel: `No labeled behaviors in this
    project.` / `В проекте нет размеченных поведений.`; review dialog:
    `total 0 · disagreements 0` plus `No disagreements — the rules agree with the labels.`
    `screens/8-empty-1280-dark-en.png`. The second sentence is misleading (see P2-2).
18. **Widths.** PASS — `documentElement.scrollWidth == innerWidth` at 1280/1440/1920; the
    block is `clientWidth == scrollWidth == 460` in both themes; no child of the block
    overflows it; the review table is 685 px inside a 720 px dialog at every width
    (`scrollWidth == clientWidth`). No clipped RU or EN label.
19. **Themes.** PASS — light and dark at every tested width; the block’s tokens are
    `--text-primary`/`--text-secondary` on `--surface-1`, the state border is
    `--warning`/`--success`/`--danger` only.
20. **Reduced motion.** PASS — with `prefers-reduced-motion: reduce` the review dialog opens
    with `transform: none` and `transition-property: opacity; 0.08s` (final state complete,
    no travel); the block itself declares no transition (`transition-duration: 0s`,
    `transform: none` on `.c-behavior`, `.c-behavior__counts`).
21. **Tokens / no `!important` / no raw hex.** PASS — the whole `.c-behavior__*` section
    (style.css:3828-3967) is tokens only, no `!important`, no raw hex, no `transition: all`,
    no `!` bar, states carry words.
22. **RU and EN.** PASS for the block and both dialogs — switching to EN re-mounted the block
    and every string, including the review columns and the thresholds dialog, came out in EN
    with no Cyrillic left; switching back to RU restored RU.

## Findings

**P2-1 — Behaviour block — the trigger button and the review list root share the class
`c-behavior__review`.** The shipped button is
`class="btn btn-ghost btn-sm c-behavior__review"`, while `DESIGN.md` defines `__review` as the
review-list root and `style.css:3911` applies `display: flex; flex-direction: column; gap:
var(--space-2)` to it. The button therefore computes `display: flex; flex-direction: column;
gap: 8px` instead of the `.btn` `inline-flex`/row layout its sibling uses (`Калибровать` is
`display: flex; flex-direction: row; gap: 6px`). Text stays centred because `.btn`’s
`align-items: center` still wins, so nothing is broken **today** at 1280/1440/1920 in either
theme — but any future rule on the list root (a border, a background, a larger gap, a
`flex-direction` change) will silently reshape the trigger. Why it matters: it breaks the
“one component = one clearly named block” rule and turns a shipped button into a list
container. Correct fix: give the trigger its own class (e.g. `c-behavior__open-review`) in
`index.html` and `behavior-panel.js`, keep `c-behavior__review` for the list root.
Screenshot: `screens/1-panel-1280-light-ru.png` (the button renders fine; the defect is in
the computed box, quoted above from the live DOM).

**P2-2 — «Проверить разметку» on a project with no labels — the empty sentence asserts
something false.** With `total = 0` and `disagreements = 0` the dialog reads
“No disagreements — the rules agree with the labels.” / “Расхождений нет — правила согласны
с разметкой.” although there is no labelling at all (the panel right above says “No labeled
behaviors in this project.”). Why it matters: the brief names this empty state; a reviewer is
told the rules agree with labels that do not exist, which reads as “this project is checked”
and hides that nothing was checked. Correct fix: a separate key for `total === 0`
(`behavior.review.emptyNoLabels` — “No labelled behaviours in this project yet — nothing to
check.”) selected when `row.total === 0`; keep the current sentence for `total > 0` with no
disagreements. Screenshot: `screens/8-empty-1280-dark-en.png` (header `total 0 ·
disagreements 0`, sentence below it).

**P3-1 — Thresholds dialog, EN — “1 torso lengths”.** The unit string is a fixed plural; on
`head_down = 1` and `active_speed = 1` the EN copy reads “1 torso lengths” / “1 torso
lengths/s”, which is wrong grammar in the one place the dialog shows a value of exactly 1.
Correct fix: `Intl.PluralRules('en')` on the value with `_one`/`_other` unit keys (RU keeps
its genitive-singular form). Seen in the EN thresholds dialog at 1280, dark (read live; the
RU twin is `screens/3-thresholds-1280-light-ru.png`, where “1 длины торса” is correct).

**P3-2 — Counts line wraps with a dangling separator.** At every width the block is 460 px
wide and the counts line breaks after the separator: `… · Стоит: 13 ·` / `Ест: 10 ·
Ходит: 1 (!)` (RU) and `… Stand: 13 · Eat: 10 ·` / `Walk: 1 (!)` (EN). Cosmetic; the
separators are `aria-hidden`. Correct fix: hide the separator of the element that starts a
line (`:first-child` of a wrapped line cannot be expressed in CSS — simplest is to drop the
leading `·` before the weak class or to let the weak class start on its own line by design).
Screenshots: `screens/1-panel-1280-light-ru.png`, `screens/5-panel-1440-dark-en.png`.

**P3-3 — Review “Причина” column mixes decimal separators.** Confidence is `80 %` with a
comma decimal culture, while the reason prints `nose_drop=1.15 >= 1.00` with dots. This is
the contract (“the backend’s numeric justification verbatim”, brief `## Cross-layer
contract`), so it is not a defect to fix in the UI; recorded because a reader sees two number
conventions in one row. Screenshot: `screens/4-review-1280-light-ru.png`.

**P3-4 — Pre-existing, outside this diff — project-row accessible names stay in the old
language until a re-render.** Right after switching to EN in-app, `button.proj-settings`
still had `aria-label="Настройки проекта «S2 demo behaviour»"`; after a reload the same
button reads `Project settings «S2 demo behaviour»`. `index.html`/`main.js` are not this
stage’s files for that label, so it is reported, not attributed. No new string from this
stage is affected (the behaviour block and both dialogs re-render correctly).

## Console and network

| Scenario | Console | Network |
|---|---|---|
| Load + open settings 1 (RU light) | 0 errors, 0 warnings | all `/api/*` 200 |
| Calibrate (`saved=false`) ×2 | 0 errors, 0 warnings | `POST /api/projects/1/behavior/calibrate` 200; re-read `summary`/`thresholds` 200 |
| Thresholds dialog (RU, then EN) | 0 errors, 0 warnings | `GET …/thresholds` 200 |
| Review dialog (RU, EN, empty project) | 0 errors, 0 warnings | `GET …/review?limit=100&only_disagreements=true` 200 each time |
| Calibrate inside project 2 settings | 0 errors, 0 warnings | `POST /api/projects/2/behavior/calibrate` 200 |
| Palette command | 0 errors, 0 warnings | `POST /api/projects/1/behavior/calibrate` 200 |

Whole session: 2 console messages, both `[LOG] [video/capabilities]` from `js/main.js:6580`
(shipped); **0 errors, 0 warnings**; 359 recorded requests, **0** answered 4xx/5xx.

## Not verified

- **`saved=true`** (success plate, “· сохранено”, `source: "calibrated"`, the stale plate):
  unreachable — project 1 refuses by design (CV gain 0) and project 2 has no labels. Producing
  it needs data that does not exist in the demo instance.
- **`drink_not_producible`** row rendering: project 1 has no `drink` labels; the string exists
  in RU and EN but no row can show it.
- **Screen-reader actual speech** (VoiceOver/NVDA): no AT available. ARIA was checked
  structurally — `role="status"`/`aria-live="polite"` on the panel line, `role="alert"` on the
  `notEnough` error, `role="dialog" aria-modal="true" aria-labelledby` on both dialogs,
  `th scope="col"` on the review headers, `aria-label` on every close/review icon.
- **Slow-network loading state** of the block (`common.loading` while the two GETs run): the
  local instance answered before it could be observed.
- **Calibration failure path** (`behavior.calibrate.failed`, network error): not triggered —
  would need a failing endpoint.
