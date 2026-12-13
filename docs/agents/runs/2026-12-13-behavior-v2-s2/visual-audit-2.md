# visual-audit-2 — Behavior v2 / S2 (round 2, after the fix round)

- **Run:** `2026-12-13-behavior-v2-s2`
- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s2/brief.md` (`## Acceptance` 4/5/9/10/11,
  `## Cross-layer contract`, `## Owner decisions`)
- **Design:** `docs/design/DESIGN.md` §“Behaviour block (V16.2 S2)”, `AGENTS.md` §4
- **Inputs read:** `brief.md`, `visual-audit-1.md`, `fix-1.md` (claims only, checked below)
- **Mode:** read-only on product code. No file under `js/`, `index.html`, `style.css`, `i18n.js`
  or `docs/design/` was edited. No server was started, restarted or stopped; `:8000` was never
  contacted. The only writes to the demo data were one “Калибровать” click on project 1, which
  the backend refused by design (nothing was written — `GET /thresholds` still answers
  `source: "default"` afterwards).

## Vision

`ok` — `scripts/fixtures/vision/probe-3.png` reads **ROMEO-9** in black capitals on a white
field. The image was read directly, not inferred from the DOM. Probes were used once.

## Verdict

**PASS WITH NOTES** — both P2 findings of round 1 are closed on the live fixed build, all three
P3s are closed or explained, and the full matrix re-runs clean: RU/EN, light/dark,
1280/1440/1920, keyboard only, reduced motion, 0 console errors, 0 failed requests. No P0, no
P1. One residual P3 (a separator now hangs at the *start* of the wrapped counts line) and three
P3 observations are recorded below.

## Environment

- `http://127.0.0.1:8010` only (the orchestrator restarted it on the fixed tree before this run;
  the build answers the v2 payloads and `POST …/behavior/calibrate` no longer 500s, so the
  `behavior_calibrations` table is present). Local auth, no login.
- Data: project 1 “S2 demo behaviour” (24 labelled — 13 stand / 10 eat / 1 walk, all
  `behavior_source` NULL), project 2 “S2 demo empty” (0 labels).
- Locales RU and EN (switched through the app’s own `window.setLang`, i.e. `setLang()` →
  `applyI18nToDOM()` + `pdb-lang-change`); themes light and dark; viewports 1280 / 1440 / 1920
  (900 px tall for the width measurements).
- Keyboard passes use real Tab / Shift+Tab / Enter / Space / Escape.
- The app was left as found: RU, light, project 1 active, no dialog open, viewport 1920.

### State matrix (width × theme × locale × state)

| # | State | 1280 | 1440 | 1920 | light | dark | RU | EN | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Settings → Поведение, default | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | `screens/2-panel-1280-light-ru.png` (all detail); 1440/1920 and dark/EN measured (group 460 px, no overflow) |
| 2 | «Калибровать» → `saved=false` | ✅ | — | — | ✅ | — | ✅ | measured | `screens/2-calibrate-warning-1280-light-ru.png` |
| 3 | «Показать пороги» (no calibration) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | `screens/2-thresholds-1280-light-ru.png`, `screens/2-thresholds-1280-dark-en.png` |
| 4 | «Проверить разметку» (5 rows) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | `screens/2-review-1280-light-ru.png`, `screens/2-review-1280-dark-en.png`; no clipped cell at any width |
| 5 | Review row focus ring | ✅ | — | — | — | ✅ | — | ✅ | `screens/2-review-1280-dark-en-focus.png` |
| 6 | Empty project, panel + review | ✅ | — | — | — | ✅ | ✅ (text) | ✅ | `screens/2-empty-review-1280-dark-en.png` |
| 7 | Reduced motion | ✅ | — | — | ✅ | — | ✅ | — | measured: dialog `transform: none`, `transition: opacity 0.08s`, no animation, 6 thresholds / 5 rows present |
| 8 | Console / network | ✅ | | | | | | | 0 errors, 0 warnings; 0 failed requests |

`—` = not captured as a picture (8-screenshot budget); those cells were checked by reading the
live DOM and computed styles and are named as measurements below.

## Acceptance re-check

The orchestrator’s re-run list, plus the brief’s UI bullets it maps onto.

1. **Project settings panel, default.** PASS — `Размечено 24 · вручную 0 · без источника 24 ·
   Стоит: 13 / Ест: 10 · Ходит: 1 (!)`; weak sentence `Слабый класс: Ходит — 1 · для ML нужно
   ≥ 5`; five buttons in the plan’s order (`Проверить разметку`, `Калибровать`, `Сбросить`,
   `Показать пороги`, `Обучить ML-классификатор`), all `type="button"`; the shipped
   `ML-классификатор не обучен` line and the hint below it are intact.
   `screens/2-panel-1280-light-ru.png`.
2. **`saved=false` is a warning, never a success.** PASS — plate
   `Калибровка: 78,3 % (было 78,3 %) — улучшения нет, пороги не сохранены`,
   `class="c-behavior__status is-warning"`, `role="status"`, ink `rgb(29,29,31)` (neutral) on
   `rgba(0,0,0,0.04)` with a 0.8 px amber (`rgb(255,149,0)`) border; nothing written
   (`GET /thresholds` → `source: "default"` before and after).
   `screens/2-calibrate-warning-1280-light-ru.png`.
3. **`saved=true` reachability.** STILL NOT REACHABLE — the fix round added the
   `behavior_calibrations` table and the save path, but project 1 refuses with CV gain 0 and
   project 2 has no labels. `screens/2-calibrate-warning-1280-light-ru.png` is the refusal; the
   success plate, the “· сохранено” line, `source: "calibrated"` and the stale plate remain
   unobserved as pixels.
4. **Thresholds dialog with no calibration: six live values, units, source, engine, drink
   excluded.** PASS — `Поза`: `Голова опущена 1 длины торса`, `Лёжа: отступ копыт 0,35 длины
   торса`, `Лёжа: вытянутость корпуса 1,1 длины торса`; `Движение`: `Шаг: скорость 0,25
   длины торса/с`, `Активность: скорость 1 длины торса/с`, `Активность: смещение 0,6 длины
   торса`; `Источник: по умолчанию · Движок: правила`; `Исключённые классы → drink правилами
   не выдаётся`. `drink_thr|active_delta|active_per_frame|active_bbox_ratio` → 0 hits in
   `innerText` and `innerHTML` of the open dialog.
   `screens/2-thresholds-1280-light-ru.png`. EN/dark: `Head down 1 torso length`, `Lying: hoof
   offset 0.35 torso lengths`, `… 1.1 torso lengths`, `… 0.25 torso lengths/s`, `Active: speed
   1 torso length/s`, `… 0.6 torso lengths`, `Source: default · Engine: rules`, `drink is never
   produced by the rules`, `[А-Яа-я]`: no match. `screens/2-thresholds-1280-dark-en.png`.
5. **Review header `всего 24 · расхождений 5`.** PASS — RU renders that exact line, EN renders
   `total 24 · disagreements 5`; five rows, columns `Кадр / Вручную / Правила / Уверенность /
   Причина` (EN `Frame / Human / Rules / Confidence / Reason`).
   `screens/2-review-1280-light-ru.png`, `screens/2-review-1280-dark-en.png`.
6. **Every reason carries numbers.** PASS — `nose_drop=1.15 >= 1.00`, `nose_drop=1.68 >= 1.00`,
   `body_extent=0.07 < 1.10`, `hoof_offset=0.64 >= 0.35, nose_drop=0.04 < 1.00`,
   `hoof_offset=0.77 >= 0.35, nose_drop=0.79 < 1.00`. The disagreement cell is emphasised
   (weight) in both themes. Same two screenshots.
7. **Row click opens the frame and keeps the reviewer in place.** PASS — clicking the third row
   (`frame_012.jpg`) issued `GET /api/images/13/annotations` + `/api/images/13/file` (the
   frames are 1:1 with the list offset the panel shows) while the dialog stayed open and focus
   remained on that row’s button (`c-behavior__review-file`, `inRow: true`).
   `screens/2-review-1280-light-ru.png` shows the rows that are clickable.
8. **Esc closes and returns focus to the trigger.** PASS — Esc on the review dialog closes it and
   leaves focus on `button.c-behavior__review-button`; Esc on the thresholds dialog leaves focus
   on `button[data-action="showBehaviorThresholds"]`. Keyboard-only, verified twice.
9. **Empty project: panel and review.** PASS — panel `В проекте нет размеченных поведений.` /
   `No labeled behaviors in this project.`; review `всего 0 · расхождений 0` +
   `В проекте нет размеченных поведений — проверять нечего.` /
   `total 0 · disagreements 0` + `No labeled behaviors in this project yet — nothing to check.`
   `screens/2-empty-review-1280-dark-en.png`.
10. **Widths.** PASS — `documentElement.scrollWidth == innerWidth` at 1280/1440/1920 in both
    themes; block 460 × 47, no child overflow, no clipped count or weak-class line; review
    dialog 720 × 260 and table 685 px at every width, `scrollWidth == clientWidth`, 0 clipped
    cells, 0 px of dialog overflow.
11. **Themes.** PASS — every surface the brief touches is checked in both: panel
    (`screens/2-panel-1280-light-ru.png` vs measured dark: counts/weak ink `rgb(161,161,166)` on
    `rgb(28,28,30)`), thresholds (`screens/2-thresholds-1280-light-ru.png` /
    `screens/2-thresholds-1280-dark-en.png`), review (`screens/2-review-1280-light-ru.png` /
    `screens/2-review-1280-dark-en.png`).
12. **RU and EN.** PASS — every string of the block and both dialogs renders in the current
    locale; 0 Cyrillic characters inside the EN dialogs and 0 untranslated keys; the review
    dialog re-renders fully on a live locale switch.
13. **Keyboard only.** PASS — forward order through the block is `Проверить разметку →
    Калибровать → Сбросить → Показать пороги → Обучить ML-классификатор`, each with
    `:focus-visible` (`outline: solid 1.6px`, accent `rgba(10,132,255,0.8)` — the ring scaled by
    the app zoom); Enter on the trigger opens the review dialog with focus inside it; Space on
    “Показать пороги” opens the 6-row thresholds dialog; Tab cycles 5 row buttons + close inside
    the review dialog and never leaves it; Esc returns focus as in bullet 8.
    `screens/2-review-1280-dark-en-focus.png` shows the ring on a row link.
14. **Reduced motion.** PASS — with `prefers-reduced-motion: reduce` both dialogs open with
    `transform: none`, `transition-property: opacity; 0.08s`, `animation-name: none`, and the
    final state is complete (6 thresholds rows, 5 review rows, `всего 24 · расхождений 5`); the
    block itself declares `transition-duration: 0s`. No travel, no spring.
15. **Motion values.** PASS — no `transition: all` on anything the block owns (the `all/0s` seen
    on `.c-behavior__counts` is the initial value of an undeclared transition, not a rule);
    dialog motion is `opacity` only, from the shipped kit; nothing animates on data.
16. **Console and network.** PASS — 1 console message in the whole session (`[LOG]
    [video/capabilities]`, shipped), 0 errors, 0 warnings; 244 requests in the retained window
    (222 × 200, 22 × 304 not-modified thumbs), 0 failed, 0 4xx/5xx.
17. **Nothing regressed after the storage change.** PASS for every path a browser can reach: the
    settings panel loads (`summary`, `thresholds`, `classifier_meta` all 200), the refusal path
    answers 200 with `saved=false` and writes nothing, review answers 200 for both projects. The
    *save* path is still unreachable on this data (see bullet 3), so “a saved calibration still
    reads back” is not verifiable from the UI.

### Closure table for the round-1 findings

| Id | Round-1 finding | Status in round 2 | Evidence |
|---|---|---|---|
| P2-1 | Review trigger shared the list-root class `c-behavior__review` | **CLOSED** | `button.c-behavior__review-button`, computed `display: flex; flex-direction: row; gap: 6px` (identical to `Калибровать`). Exactly one `.c-behavior__review` exists (the list root inside the dialog) and it still computes `display: flex; flex-direction: column; gap: 8px`, as before. `DESIGN.md:448-455` names both classes. `screens/2-panel-1280-light-ru.png` (button) and `screens/2-review-1280-light-ru.png` (list). |
| P2-2 | Empty review dialog claimed the rules agree when nothing is labelled | **CLOSED** | `total 0 · disagreements 0` + `No labeled behaviors in this project yet — nothing to check.` / `В проекте нет размеченных поведений — проверять нечего.`; the sentence is chosen on `data.total === 0`, and `behavior.review.empty` is kept for `total > 0 && rows == []`. `screens/2-empty-review-1280-dark-en.png`. |
| P3-1 | EN “1 torso lengths” | **CLOSED** | `1 torso length`, `1 torso length/s`; `0.35 torso lengths`, `1.1 torso lengths`, `0.25 torso lengths/s`, `0.6 torso lengths`. RU unchanged (`длины торса`). `screens/2-thresholds-1280-dark-en.png`, `screens/2-thresholds-1280-light-ru.png`. |
| P3-2 | Counts line wrapped with a trailing `·` | **PARTIALLY CLOSED** — no line ends with `·` any more, but the wrapped line now *begins* with one: `… · Стоит: 13` / `· Ест: 10 · Ходит: 1 (!)` (RU) and `… · Eat: 10` / `· Walk: 1 (!)` (EN). Reported again as P3-1 below. | `screens/2-panel-1280-light-ru.png`; measured line grouping at 1280/1440/1920. |

## Findings

**P3-1 — Behaviour panel, counts line — the separator hangs at the start of the wrapped line.**
State: settings → Поведение, default project with labels; 1280 light RU (`· Ест: 10 · Ходит:
1 (!)` on line 2), measured identically at 1440/1920 and in EN (`· Walk: 1 (!)`); the block is a
fixed 460 px column, so the break is permanent, not width-dependent. The separator is now the
first child of the item it introduces (`·Ест: 10`), which guarantees a line never *ends* with
`·` but makes every continuation line *start* with it — the same dangling-separator read, moved.
Why it matters: it is the last cosmetic defect of a line the brief prints in the UI sketch, and
a line-initial `·` reads like a list bullet. A correct fix: the separator must disappear when
the item opens a line, which CSS cannot select, so group the line deliberately — e.g. keep
`Размечено / вручную / без источника` on the first line and render the per-class counts as their
own separator-free line, or use `gap` spacing with no `·` at all.
Screenshot: `screens/2-panel-1280-light-ru.png`.

**P3-2 — Thresholds dialog — a live locale switch leaves the dialog body in the old
language.** State: thresholds dialog open, then RU→EN switched in-app; the dialog title and the
close button follow (`Current behavior thresholds`, `Close`) while every row and the meta line
stay RU (`ПОЗА`, `Голова опущена`, `1 длины торса`, `Источник: по умолчанию · Движок: правила`),
and it stays that way until the dialog is closed and re-opened. The review dialog does re-render
on the same event, so the two dialogs of this stage behave differently. Measured as DOM text
before/after the switch (no screenshot of the mixed state — the 8-shot budget was spent on the
acceptance states); the correct behaviour is visible in
`screens/2-thresholds-1280-dark-en.png` (re-opened after the switch). Why it matters: a user who
switches language while reading the thresholds sees a half-translated dialog. A correct fix:
`js/features/behavior-panel.js` re-renders the open thresholds dialog on `pdb-lang-change` the
way `behavior-review.js` already does (`render(last)`).

**P3-3 — Project settings modal title (pre-existing, not this stage’s block) — a live locale
switch renames an existing project’s settings to “New project”.** State: project settings open,
RU→EN; the `h2` carries `data-i18n="projectModal.titleCreate"`, so `applyI18nToDOM()` overwrites
the `titleEdit` string that `js/main.js:1541` set on open. Re-opening the modal restores
`Project settings`. Visible behind both dialogs: `screens/2-thresholds-1280-dark-en.png` and
`screens/2-review-1280-dark-en.png` show the header `New project` on a modal that edits “S2 demo
behaviour”. Reported, not attributed: the title key and the modal belong to the legacy shell,
and no string added by S2 is affected.

**P3-4 — Review “Причина” column mixes decimal separators (carried from round 1, deferred by the
orchestrator).** State: review dialog, 1280 light RU and 1280 dark EN; the confidence cell is
`80 %` (locale-formatted) while the reason prints `nose_drop=1.15 >= 1.00` verbatim from the
backend. This is the contract (“the backend’s numeric justification verbatim”), so it is not a
defect to fix in the UI; recorded because one row shows two number conventions.
`screens/2-review-1280-light-ru.png`, `screens/2-review-1280-dark-en.png`.

## Console and network

| Scenario | Console | Network |
|---|---|---|
| Load + open settings (RU light, 1280) | 0 errors, 0 warnings | `/api/*` 200, thumbs 304 |
| Calibrate (`saved=false`) on project 1 | 0 errors, 0 warnings | `POST /api/projects/1/behavior/calibrate` 200; then `summary`/`thresholds` 200 |
| Thresholds dialog (RU light, EN dark, reduced motion) | 0 errors, 0 warnings | `GET …/thresholds` 200 each open |
| Review dialog, project 1, opened and re-opened 6× (RU/EN, light/dark, 1280/1440/1920) | 0 errors, 0 warnings | exactly one `GET …/review?limit=100&only_disagreements=true` 200 per open (verified with a request listener) |
| Review row click | 0 errors, 0 warnings | `GET /api/images/13/annotations` 200, `GET /api/images/13/file` 200 |
| Empty project (panel + review, EN dark) | 0 errors, 0 warnings | `summary`/`thresholds`/`review` for project 2 all 200 |

Whole session: **1 console message** (0 errors, 0 warnings); **244 requests** in the retained
window (222 × 200, 22 × 304), **0 failed**, **0** 4xx/5xx.

## Not verified

- **`saved=true`** — success plate, “· сохранено”, `source: "calibrated"`, the stale plate and
  the “stored calibration is still in force after a refusal” path: unreachable on this data
  (project 1 refuses by design, project 2 has no labels). The table change makes the save path
  *possible*, not *reachable* here.
- **`drink_not_producible` as a rendered row** — project 1 has no `drink` labels; the string
  exists in RU and EN but no row can show it.
- **`behavior.review.empty` (the “no disagreements” sentence, `total > 0` with 0 rows)** — not
  producible: project 1 has 5 disagreements.
- **Command-palette calibration (acceptance 8)** — not re-run in round 2; the fix round did not
  touch `js/main.js` or `js/command_palette.js`, and round 1 verified the path.
- **Screen-reader speech** — no AT available. ARIA was checked structurally: `role="status"`
  + `aria-live="polite"` on the panel status (and `role="alert"` on errors per the module),
  `role="dialog" aria-modal="true"` with `aria-labelledby` on both dialogs, `th scope="col"` on
  the review headers.
- **Slow-network loading state** of the block (the `common.loading` line) — the local instance
  answered before it could be observed.
- **Panel in dark theme as a picture** — measured only (tokens resolve, no overflow); the 8-shot
  budget went to the states the acceptance names.
