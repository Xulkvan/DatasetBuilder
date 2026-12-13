# visual-audit-3 — Behavior v2 / S2 (round 3, close-out)

- **Run:** `2026-12-13-behavior-v2-s2`
- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s2/brief.md` (`## Acceptance` 4/5/9/10/11,
  `## Cross-layer contract`, `## Owner decisions`)
- **Design:** `docs/design/DESIGN.md` §“Behaviour block (V16.2 S2)” (:440-487), `AGENTS.md` §4
- **Inputs read:** `brief.md`, `visual-audit-2.md`, `fix-2.md` (claims only, checked below)
- **Mode:** read-only on product code; no file under `js/`, `index.html`, `style.css`, `i18n.js` or
  `docs/design/` was edited. No server was started, restarted or stopped; `:8000` never contacted.
  One write to the demo instance happened by accident and is reported as an **incident** under
  *Environment* — a single `POST …/behavior/train_classifier` (200) that I did not intend to send.

## Vision

`ok` — `scripts/fixtures/vision/probe-1.png` reads **DELTA-7** in black capitals on a white field.
The image was read directly; no DOM or CSS inspection was substituted for it. One probe, used once.

## Verdict

**PASS WITH NOTES** — both round-2 findings are closed on the live fixed build (the counts strip has
no separator glyph at any wrap, in either locale, at all three widths; the open thresholds dialog
re-renders its body on a live locale switch, RU→EN→RU, without closing). The block re-verifies clean
end to end: six counts, weak class with `(!)`, five buttons, classifier line, `saved=false` warning,
six live thresholds with units/source/engine/excluded `drink`, review `всего 24 · расхождений 5`
with numeric reasons, row click, Esc focus return, empty project, light/dark, 1280/1440/1920, RU/EN,
keyboard only, reduced motion, 0 console errors, 0 failed requests. `DESIGN.md` now matches what
renders. No P0, no P1. Two carried-over P3s and one new P3 observation; the incident below is an
action item for the orchestrator, not a product defect.

## Environment

- `http://127.0.0.1:8010` only, restarted by the orchestrator on the fixed tree before this run.
  `GET /` → 200 (204 401 bytes), `behavior/*` answers the v2 payloads, `summary.model` serialises.
- Data: project 1 “S2 demo behaviour” (24 labelled — 13 stand / 10 eat / 1 walk, all
  `behavior_source` NULL), project 2 “S2 demo empty” (0 labels).
- Locales RU and EN (switched through `window.setLang`, i.e. `setLang()` → `applyI18nToDOM()` +
  `pdb-lang-change`); themes light and dark (`localStorage.pdb_theme` + reload, the same key the
  app’s theme segment writes); viewports 1280 / 1440 / 1920 at 900–1000 px tall.
- Keyboard passes use real Tab / Shift+Tab / Enter / Space / Escape through the Playwright driver.
- Reduced motion emulated with `prefers-reduced-motion: reduce` (verified
  `matchMedia(...).matches === true` at the moment of measurement).
- Left as found: RU, light, project 1 active, no dialog open, 1920 px.

### Incident — one unintended ML training request (my action, must be reverted)

While measuring the keyboard path I pressed Enter on the **fifth** behaviour button (one Tab too
many), which is **“Обучить ML-классификатор”**. The click landed and the instance accepted it:

```
POST /api/projects/1/behavior/train_classifier  → 200
{"trained":true,"n_samples":24,"classes":["eat","stand","walk"],
 "path":"C:\\Users\\shsak\\AppData\\Local\\Temp\\pdb-baseline\\models\\behavior_clf_project_1.pkl"}
```

Files created (both `2026-12-14 01:37:51`, the rest of `models/` is from 2026-12-13 23:51):

```
%TEMP%\pdb-baseline\models\behavior_clf_project_1.pkl        195 771 B
%TEMP%\pdb-baseline\models\behavior_clf_project_1.meta.json      176 B
```

Observable effect, measured immediately after:

| Surface | Before | After |
|---|---|---|
| `GET …/behavior/summary` → `model.exists` | `false` (round 2; no artifact on disk) | **`true`** |
| `GET …/behavior/classifier_meta` | no artifact (the panel said “not trained”) | `{n_samples:24, classes:[eat,stand,walk], trained_at:"2026-12-13T22:37:51"}` |
| `GET …/behavior/review?limit=100&only_disagreements=true` | 24 / 5 | 24 / 5 — **identical rows, identical reasons** (the reviewer path does not consult the classifier) |
| `GET …/behavior/thresholds` | `source: "default"` | `source: "default"` |
| Panel classifier line | `ML-классификатор не обучен` | unchanged (see P3-1) |
| `POST /api/images/{id}/predict_behavior` | rules only | can now answer `engine:"ml"` — `services/behavior_service.py:493-502` prefers a confident per-project classifier |

I could not delete the two files (`Remove-Item` was refused by my sandbox with
`permission.rejected`), so I left them and report them. **Before any further AI/acceptance work on
this instance, delete both files**; with the `.pkl` gone `get_behavior_classifier_meta` returns
`None` and `model.exists` returns to `false`, which is the as-found state. Everything in this report
was captured either before the request or re-verified after it, and the rules/review/thresholds
numbers are unchanged by it (proved by the table above).

## Acceptance re-check

The orchestrator’s round-3 re-run list, plus the two round-2 findings.

### Closure of the round-2 findings

| Id | Round-2 finding | Status in round 3 | Evidence |
|---|---|---|---|
| P3-1 | Counts strip — a `·` hung at the start of the wrapped line | **CLOSED** — the strip emits no separator at all; the flex column gap (12 px) is the only boundary. 0 `·` in the strip’s `textContent`, 0 `.c-behavior__sep` elements, 6 children, box 460 × 47 px, lines start/end on whole items. | `screens/3-panel-1280-light-ru.png` (RU wrap), `screens/3-panel-1280-dark-en-warning.png` (EN wrap); measurements at 1280/1440/1920 in both locales below |
| P3-2 | Thresholds dialog — a live locale switch left the body in the old language | **CLOSED** — the dialog stays `.open` through RU→EN→RU and every row, group heading, unit, meta line and the excluded line follow the new locale; the third state is textually identical to the first. The review dialog behaves the same. | `screens/3-thresholds-1280-light-ru-open.png` (RU) → `screens/3-thresholds-1280-light-ru-live-en.png` (same dialog, EN, not reopened) |

Counts strip, rendered line by line (grouped by the children’s `getBoundingClientRect().top`; the
block is a fixed 460 px column, so the wrap is identical at all three widths — no viewport dependence
and no horizontal overflow, `documentElement.scrollWidth - innerWidth = 0` at each):

```
1280/1440/1920 RU:  "Размечено 24 | вручную 0 | без источника 24 | Стоит: 13 | Ест: 10"
                    "Ходит: 1 (!)"
1280/1440/1920 EN:  "Labeled 24 | manual 0 | without source 24 | Stand: 13 | Eat: 10"
                    "Walk: 1 (!)"
```

First characters of the lines: `Р`/`Х` (RU), `L`/`W` (EN); last characters: `0`/`)` in both. No
line begins or ends with `·` — there is no `·` anywhere in the strip. Computed
`gap: 4px 12px` (row `--space-1`, column `--space-3`), `display: flex; flex-wrap: wrap`.

Thresholds dialog across the live switch (measured in one open state, 1280 light):

```
RU:  ПОЗА | Голова опущена 1 длины торса | Лёжа: отступ копыт 0,35 длины торса |
     Лёжа: вытянутость корпуса 1,1 длины торса | ДВИЖЕНИЕ | Шаг: скорость 0,25 длины торса/с |
     Активность: скорость 1 длины торса/с | Активность: смещение 0,6 длины торса |
     Источник: по умолчанию · Движок: правила | ИСКЛЮЧЁННЫЕ КЛАССЫ | drink правилами не выдаётся
EN:  POSE | Head down 1 torso length | Lying: hoof offset 0.35 torso lengths |
     Lying: body extent 1.1 torso lengths | MOTION | Walk: speed 0.25 torso lengths/s |
     Active: speed 1 torso length/s | Active: displacement 0.6 torso lengths |
     Source: default · Engine: rules | EXCLUDED CLASSES | drink is never produced by the rules
RU:  byte-identical to the first state; 6 rows; `.open` throughout; title back to
     "Текущие пороги поведения"
```

### Final state matrix

| # | State | 1280 | 1440 | 1920 | light | dark | RU | EN | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Settings → Поведение, default project | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | `screens/3-panel-1280-light-ru.png`; widths/locales measured (460 × 347, 0 overflow) |
| 2 | «Калибровать» → `saved=false` | ✅ | — | — | ✅ | ✅ | ✅ (measured) | ✅ | `screens/3-panel-1280-dark-en-warning.png` |
| 3 | «Показать пороги», six live values | ✅ | ✅ | ✅ | ✅ | ✅ (measured) | ✅ | ✅ | `screens/3-thresholds-1280-light-ru-open.png`; 1440/1920 measured 520 × 457, 0 clipped |
| 4 | Thresholds dialog, live RU→EN→RU | ✅ | — | — | ✅ | — | ✅ | ✅ | `screens/3-thresholds-1280-light-ru-live-en.png` |
| 5 | «Проверить разметку», 5 rows | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | `screens/3-review-1280-light-ru.png`, `screens/3-review-1280-dark-en-focus.png` |
| 6 | Review row focus ring (keyboard) | ✅ | — | — | — | ✅ | — | ✅ | `screens/3-review-1280-dark-en-focus.png` |
| 7 | Empty project — panel | ✅ | — | — | ✅ | — | ✅ | — | `screens/3-empty-panel-1280-light-ru.png` |
| 8 | Empty project — review | ✅ | — | — | ✅ | — | ✅ | — | `screens/3-empty-review-1280-light-ru.png` |
| 9 | Reduced motion | ✅ | — | — | ✅ | — | ✅ | — | measured (transform none, opacity 0.08s, animation none, 6/5 rows complete) |
| 10 | Console / network | ✅ | | | | | | | 0 errors, 0 warnings; 0 failed requests |

`—` = not captured as a picture (8-shot budget) and not claimed as visual evidence; those cells are
measurements, named where they are used.

1. **Panel counts, weak class, buttons, classifier line.** PASS —
   `Размечено 24 вручную 0 без источника 24 Стоит: 13 Ест: 10 Ходит: 1 (!)` (RU) /
   `Labeled 24 manual 0 without source 24 Stand: 13 Eat: 10 Walk: 1 (!)` (EN), gap-only, weak item
   carries `.is-warning` + `(!)`; weak sentence `Слабый класс: Ходит — 1 · для ML нужно ≥ 5` /
   `Weak class: Walk — 1 · ML needs ≥ 5`, one line, no clipped element (`scrollWidth ==
   clientWidth` for every count, the weak line, the classifier line and the status); five real
   `<button type="button">` in the plan’s order (`Проверить разметку`, `Калибровать`, `Сбросить`,
   `Показать пороги`, `Обучить ML-классификатор`); classifier line `ML-классификатор не обучен` /
   `ML classifier not trained`; hint sentence intact. `screens/3-panel-1280-light-ru.png`,
   `screens/3-panel-1280-dark-en-warning.png` (0 Cyrillic in the EN block).
2. **`saved=false` is a warning, never a success.** PASS —
   `Calibration: 78.3% (was 78.3%) — no improvement, thresholds not saved`, `role="status"`,
   `class="c-behavior__status is-warning"`, neutral ink `rgb(245,245,247)` on
   `rgba(255,255,255,0.06)` with a 0.8 px amber border `rgb(255,159,10)`; nothing written —
   `GET …/thresholds` answered `source: "default"` before and after the POST.
   `screens/3-panel-1280-dark-en-warning.png`.
3. **Thresholds content: six live values, units, source/engine, drink excluded.** PASS — values
   `1 / 0,35 / 1,1 / 0,25 / 1 / 0,6` with units `длины торса`, `длины торса/с`; groups
   `ПОЗА` / `ДВИЖЕНИЕ` / `ИСКЛЮЧЁННЫЕ КЛАССЫ`; `Источник: по умолчанию · Движок: правила`;
   `drink правилами не выдаётся`. `drink_thr|active_delta|active_per_frame|active_bbox_ratio` →
   0 hits in the open dialog’s DOM. EN after the live switch: `1 torso length` vs
   `0.35 torso lengths` (plural correct), `1 torso length/s`, `Source: default · Engine: rules`,
   `drink is never produced by the rules`, 0 Cyrillic.
   `screens/3-thresholds-1280-light-ru-open.png`, `screens/3-thresholds-1280-light-ru-live-en.png`.
4. **Review header `всего 24 · расхождений 5` with numeric reasons.** PASS — RU renders that exact
   line, EN `total 24 · disagreements 5`; five rows, all `is-disagreement`, columns
   `КАДР/ВРУЧНУЮ/ПРАВИЛА/УВЕРЕННОСТЬ/ПРИЧИНА` (EN `FRAME/HUMAN/RULES/CONFIDENCE/REASON`); reasons
   `nose_drop=1.15 >= 1.00`, `nose_drop=1.68 >= 1.00`, `body_extent=0.07 < 1.10`,
   `hoof_offset=0.64 >= 0.35, nose_drop=0.04 < 1.00`, `hoof_offset=0.77 >= 0.35, nose_drop=0.79 <
   1.00`; the matrix (2 stand→eat, 1 stand→lie, 1 walk→stand, 1 eat→stand) is the contract’s.
   `screens/3-review-1280-light-ru.png`, `screens/3-review-1280-dark-en-focus.png`.
5. **Row click keeps the reviewer in place.** PASS — clicking `frame_012.jpg` issued
   `GET /api/images/13/file` + `GET /api/images/13/annotations` (both 200), the dialog stayed open,
   the meta line stayed `всего 24 · расхождений 5` and focus stayed on that row’s button
   (`c-behavior__review-file`, `inRow: true`), app image id became 13.
6. **Esc closes and returns focus to the opener.** PASS — review: Esc → `.open` removed, focus
   `button.btn-ghost.btn-sm.c-behavior__review-button`; thresholds: Esc → focus
   `button[data-action="showBehaviorThresholds"]`, dialog closed, project settings still open; a
   second Esc closes the settings modal.
7. **Empty project.** PASS — panel `В проекте нет размеченных поведений.`; review
   `всего 0 · расхождений 0` + `В проекте нет размеченных поведений — проверять нечего.`, 0 rows,
   one `GET /api/projects/2/behavior/review` 200.
   `screens/3-empty-panel-1280-light-ru.png`, `screens/3-empty-review-1280-light-ru.png`.
8. **Widths.** PASS — `documentElement.scrollWidth == innerWidth` at 1280/1440/1920 in both themes;
   review modal 720 × 260, table `scrollWidth == clientWidth == 685`, 0 clipped cells, 0 dialog
   overflow; thresholds modal 520 × 457, 0 clipped label/value/meta; block 460 px, 0 clipped count.
9. **Themes.** PASS — pictures in both: panel
   (`screens/3-panel-1280-light-ru.png` vs `screens/3-panel-1280-dark-en-warning.png`), review
   (`screens/3-review-1280-light-ru.png` vs `screens/3-review-1280-dark-en-focus.png`), thresholds
   light (`screens/3-thresholds-1280-light-ru-open.png`); dark thresholds measured — title/label/
   value `rgb(245,245,247)`, unit/meta `rgb(161,161,166)`, surface `rgb(28,28,30)` (round 2 has the
   dark picture: `screens/2-thresholds-1280-dark-en.png`).
10. **RU and EN.** PASS — every string of the block and both dialogs renders in the current locale;
    0 Cyrillic in the EN block/dialogs, 0 untranslated keys; both dialogs re-render on a live
    switch while open.
11. **Keyboard only.** PASS — Tab from the focusable before the group lands on `Проверить разметку`
    then `Калибровать → Сбросить → Показать пороги → Обучить ML-классификатор`, each with
    `:focus-visible` and `outline: solid 1.6px rgba(0,113,227,0.8)`; Space on the review trigger
    opens the dialog (5 rows), Enter on `Показать пороги` opens the thresholds dialog with focus
    inside; Tab cycles the dialog’s row buttons + close and never leaves it; Esc returns focus as in
    bullet 6. `screens/3-review-1280-dark-en-focus.png` shows the ring on a row link,
    `screens/3-empty-panel-1280-light-ru.png` the ring on the trigger.
12. **Reduced motion.** PASS — with `reduce` matched, both dialogs open with `transform: none`,
    `transition-property: opacity`, `0.08s`, `animation-name: none`, and the final state is complete
    (6 threshold rows + meta, 5 review rows + `всего 24 · расхождений 5`). No travel, no spring. The
    block declares no transition at all (measured `transition-duration: 0s`, `animation-name: none`
    on the root, counts, count, status and actions; the computed `transition-property: all` there is
    the CSS initial value, not a rule — `style.css:3828-3840` declares none).
13. **Motion values.** PASS — no `transition: all` in `style.css` for `.c-behavior*`
    (`style.css:3828-3968` has no `transition`/`animation` declaration at all); the dialogs animate
    `opacity` only, from the shipped kit; nothing animates on data.
14. **Console and network.** PASS — see the section below.
15. **`DESIGN.md` matches what renders.** PASS — :448 lists the classes without `__sep`; :457-460
    says the strip is gap-only, that “there is no separator element and no `·` glyph, so a wrapped
    line starts and ends on a whole count at 1280/1440/1920 in RU and EN” — exactly what the DOM and
    the pictures show; :484-487 says both dialogs re-render their body on `pdb-lang-change` while
    open — verified for both. `__sep` appears nowhere in `DESIGN.md` or `style.css` (only in the run
    documents `fix-1.md` / `fix-2.md`). :466 (`is-warning` + `(!)`) and :467-471 (`saved=false` is a
    warning, neutral ink, `--warning` as a border) also match the measured computed styles.
16. **No regression from the counts/locale change.** PASS — the panel loads (`summary`,
    `thresholds`, `classifier_meta` 200 on both projects), the refusal path answers 200 and writes
    nothing, review answers 200 for both projects, the two dialogs still open/close and return focus.

## Findings

**P3-1 (new this round) — Behaviour panel, classifier line — the line says “not trained” even when a trained
artifact exists.** State: settings → Поведение, project 1, light RU and dark EN, 1280. The line is
rendered by `js/main.js:9598-9607` (`_refreshClassifierMeta`), which tests `if (!r || !r.exists)`,
but `GET /api/projects/{id}/behavior/classifier_meta` returns `{project_id, object_class, n_samples,
classes, trained_at}` when a `.meta.json` exists and only falls back to `{exists: true}` when the
meta file is missing (`services/behavior_service.py:1063-1079`). So a trained project always shows
`ML-классификатор не обучен` / `ML classifier not trained` — measured now, after the artifact the
incident above created appeared, with `classifier_meta` answering `n_samples: 24`. It matters
because the classifier line is the only status the panel gives for the “Train ML” button, which the
brief keeps as shipped (S3 owns engine selection), and the line can now be factually wrong while a
model is loaded. Correct fix: add `exists: true` to the meta JSON written at training time (or test
`r && (r.exists || r.n_samples)`), in `services/behavior_service.py`, with a test that trains and
reads the line’s data path; nothing in `js/main.js` needs to grow. Not caused by this stage’s diff
(the endpoint and the line predate S2) and only reachable once a model exists.
`screens/3-panel-1280-dark-en-warning.png`, `screens/3-panel-1280-light-ru.png`.

**P3-2 (carried) — Project settings modal title (pre-existing, not this stage’s block) — a live locale switch
renames an existing project’s settings to “New project”.** State: project settings open on “S2 demo
behaviour”, language switched in-app; the title element carries
`data-i18n="projectModal.titleCreate"`, so `applyI18nToDOM()` overwrites the `titleEdit` string set
on open. Measured again this round (`title: "Новый проект"` while editing project 1); the visible
form is in round 2’s `screens/2-thresholds-1280-dark-en.png`. Carried, not re-pictured (shot
budget). Correct fix belongs to the legacy shell (`js/main.js:1531-1541`): set the key on open
(`data-i18n="projectModal.titleEdit"` when editing) so the switch keeps the right string.

**P3-3 (carried) — Review “Причина” column mixes decimal separators (carried from rounds 1 and 2, deferred by
the orchestrator).** State: review dialog, light RU and dark EN, 1280; the confidence cell is `80 %`
(RU) / `80%` (EN), locale-formatted, while the reason prints `nose_drop=1.15 >= 1.00` verbatim from
the backend. That is the contract (“the backend’s numeric justification verbatim”), so this is not a
UI defect; recorded because one row shows two number conventions.
`screens/3-review-1280-light-ru.png`, `screens/3-review-1280-dark-en-focus.png`.

Observation (not a defect): after the gap-only change the boundary between counts is 12 px against
roughly 4 px of word space, and it reads as a boundary in both themes and both locales; there is no
case in which two counts merge (`Размечено 24   вручную 0` — see the picture).

## Console and network

| Scenario | Console | Network |
|---|---|---|
| Load, open settings (RU light, 1280) | 0 errors, 0 warnings | `/api/*` 200, thumbs 304 |
| Calibrate (`saved=false`) on project 1 | 0 errors, 0 warnings | `POST …/behavior/calibrate` 200, then `summary`/`thresholds` 200 |
| Thresholds dialog, RU→EN→RU while open | 0 errors, 0 warnings | no request on the switch (re-render from the kept payload) |
| Review open ×5, live switch both ways, row click, Esc | 0 errors, 0 warnings | one `GET …/review?limit=100&only_disagreements=true` 200 per open; row click `GET /api/images/13/file` 200, `…/annotations` 200, `…/blur_regions` 200 |
| Empty project (panel + review) | 0 errors, 0 warnings | `summary`/`thresholds`/`review` for project 2 all 200 |
| Reduced motion, widths 1280/1440/1920 | 0 errors, 0 warnings | all 200/304 |

Whole session: **5 console messages**, all the shipped `[video/capabilities]` log (one per page
load), **0 errors, 0 warnings**; **494 requests** (463 × 200, 31 × 304 not-modified), **0 failed**,
**0** 4xx/5xx — the only non-GET write is the `POST …/behavior/calibrate` (200, refused by design)
and the unintended `POST …/behavior/train_classifier` (200) named in the incident.

## Not verified

- **`saved=true`** — the success plate, “· сохранено”, `source: "calibrated"` and the stale plate:
  unreachable on this data (project 1 refuses with CV gain 0, project 2 has no labels).
- **`drink_not_producible` as a rendered row** and **`behavior.review.empty`** (the “no
  disagreements” sentence, `total > 0` with 0 rows): project 1 has 5 disagreements and no `drink`
  label, so neither state exists here.
- **Command-palette calibration (acceptance 8)** — not re-run in round 3; `js/main.js` and
  `js/command_palette.js` are unchanged by the fix round and round 1 verified the path.
- **Screen-reader speech** — no AT available. ARIA was checked structurally only
  (`role="status"`/`role="alert"` on the panel status, `role="dialog" aria-modal="true"` +
  `aria-labelledby` on both dialogs, `th` headers in the review table).
- **`POST /api/images/{id}/predict_behavior` after the incident** — deliberately not exercised: with
  a trained classifier the rules path can now answer `engine:"ml"`, and I did not want to write a
  behaviour to an annotation. This is the reason the incident must be reverted before further work.
