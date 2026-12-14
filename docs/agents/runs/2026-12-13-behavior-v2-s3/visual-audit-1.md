# Visual audit 1 — Behavior v2, S3 (ML v2, engine, recompute, model status)

- **Run:** `2026-12-13-behavior-v2-s3`
- **Instance:** `http://127.0.0.1:8010` (isolated demo, `DATA_ROOT=%TEMP%\pdb-baseline`), health
  `{"status":"ok",...,"version":"V16.1.0"}` at the start of the run; never restarted by this auditor.
- **Date:** 2026-12-14
- **Scope:** brief `docs/agents/runs/2026-12-13-behavior-v2-s3/brief.md` `## Acceptance` items 8 and 9,
  `## Cross-layer contract` §"Frontend contract", `## Environment`; design docs `DESIGN.md`,
  `motion-spec.md`, `i18n-contract.md`.
- **Tree-SHA256:** `91a9116bf4abbc867f1825c4891ba0a8c5395818223dc07c8ca0a7975eddda20`
  (`py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`,
  computed on this tree before writing this report; screenshots and this file are excluded from it).

## Vision

`ok` — probe `scripts/fixtures/vision/probe-1.png` reads **DELTA-7**.

## Verdict

`FAIL` — one `P1` (the engine switch keeps a stale visible value and does not return to `auto` as the
acceptance bullet requires), two `P2`/`P3` polish items. Nothing is lost, no golden contract is touched,
every other state of the brief behaves as specified.

## Environment

- Instance `:8010`, build `V16.1.0` on the implemented tree (base `42dd376` + the stage diff);
  the orchestrator restarted it before the run, this auditor never started/stopped it.
- Viewports 1280 / 1440 / 1920 (CSS px), themes light and dark (`setThemeMode`), locales RU and EN
  (`setLang`), Chromium through `playwright`; console and network read through the same session.
- Demo data used: project 1 "S2 demo behaviour" (24 labelled frames, `walk: 1`, no model),
  project 3 "S3 recompute scratch" (3 frames; frame 25 restored to mixed — one box `stand`, one empty),
  project 4 "S3 ML demo" (36 labelled boxes, promoted v2 model, OOF macro-F1 1.0 vs rules 0.8333).
- Demo-data mutations made by this run (allowed by the brief, project 1 labels untouched):
  project 3 went from 1 to 4 labelled annotations through "Пересчитать пустые", then frame 25's second
  box was cleared again to restore the mixed state (project 3 now reports `labeled: 3`);
  project 3's engine was switched `auto → rules → auto` and project 4's `auto → rules → ml → auto`;
  both end at `auto` (verified by API after the run).

## Acceptance re-check

State table (screenshot = the file under `docs/agents/runs/2026-12-13-behavior-v2-s3/screens/`):

| # | State | Result |
|---|---|---|
| 1 | P1 panel: counts, weak class, model "не обучена", engine `auto`; RU+EN, both themes | pass (see P2 spacing) |
| 2 | P1 training refusal lists `walk: 1`, not success-looking | pass |
| 3 | P1 engine → `ml`: 409, control back to `auto`, stored value unchanged | **fail (P1)** — stored value is correct, the visible control is not |
| 4 | P4 model active with OOF + rules baseline; `auto→rules→auto` saves and persists; `ml` accepted | pass |
| 5 | P3 recompute: `role="status"` progress, итог from the pipeline, counts 1 → 4 | pass |
| 6 | P3 recompute all: confirmation names the labelled count | pass |
| 7 | Inspector behaviour: mixed frame offers "Только пустые / Перезаписать 1 / Отмена"; overwrite applies and reports numbers; cancel changes nothing; P4 all-filled offers the choice | pass |
| 8 | Widths 1280/1440/1920, light+dark, RU+EN, keyboard-only, focus ring, no clipping, console | pass (one P1 above, no clipping) |
| 9 | Reduced motion: no travel/spring, dialogs still open and close | pass |

### 1 — Project 1 panel (RU light)

Opened `S2 demo behaviour` settings. Counts strip reads `Размечено 24 · вручную 0 · без источника 24 ·
Стоит: 13 · Ест: 10 · Ходит: 1 (!)`; weak line `Слабый класс: Ходит — 1 · для ML нужно ≥ 5`; model host
renders two `.c-behavior__model-line` paragraphs, `Модель не обучена` and
`для обучения не хватает: Ходит: 1 (нужно ≥ 5 на класс)`; the switch's hidden `<select>` is `auto`
and the visible combobox text is `Авто`. No raw enum and no raw i18n key anywhere.
EN/dark re-check at 1920: `Labeled 24 · manual 0 · without source 24 · Stand: 13 · Eat: 10 · Walk: 1 (!)`,
`Weak class: Walk — 1 · ML needs ≥ 5`, `Model not trained`,
`not enough to train: Walk: 1 (needs ≥ 5 per class)`.
Screens: `1-p1-panel-ru-light-1440.png` (block in RU, light), `8-p1-1920-en-dark.png` (same block in EN,
dark, 1920; the engine combobox keeps the focus ring from the keyboard pass).
**pass** (spacing deviation is P2, see Findings).

### 2 — Training refusal on project 1

Pressed `Обучить ML-классификатор`. `POST /api/projects/1/behavior/train_classifier` → **400**; the
shared status line becomes `role="alert"`, class `c-behavior__status is-error`, and reads
`Каждому классу нужно больше размеченных кадров, чтобы модель его выучила · для обучения не хватает:
Ходит: 1 (нужно ≥ 5 на класс)`. No success colour, no "trained" wording; the model line still says
`Модель не обучена`; `GET /behavior/summary` still reports `model.exists: false` (no artifact written).
Screen: `2-p1-train-refusal-ru-light.png` — a bordered error plate under the buttons, the missing class
named with its count and the `≥ 5` minimum.
**pass**.

### 3 — Engine switch `ml` on project 1 (refusal)

Opened the switch and chose `Модель`. `POST /api/projects/1/behavior/engine` → **409**; the alert says
`Нет обученной модели`; the hidden `<select>.value` is back to `auto` and the server still stores
`auto` (`GET /behavior/summary` → `{"configured":"auto","effective":"rules"}`, also confirmed after
reopening the panel and after a full page reload). **But the visible control still reads "Модель"**:
the shipped `.custom-select` wrapper only refreshes its trigger text on a `change` event or an option
text mutation, and the panel restores the value with a silent `select.value = …`. The mismatch survives
closing and reopening the settings modal. A second repro: with project 4 stored as `rules`, a page
reload shows the switch on `Авто` while `select.value` is `rules` and the API answers `rules`.
Screen: `3-p1-engine-ml-refused-ru-light.png` — the switch shows **Модель** directly above the red alert
**"Нет обученной модели"**, i.e. the picture itself is self-contradictory.
**fail (P1)** — the persistence half of the bullet passes, the "control returns to `auto`" half does not.

### 4 — Project 4 model and engine saves

Panel: `Размечено 36 · вручную 0 · без источника 0 · Ест: 21 · Стоит: 15`; model line
`Активна: OOF F1 100 %, правила 83,3 %` (`is-active`) plus the warning line
`Разметка изменилась после обучения — стоит переобучить` (`is-warning`, `outdated: true`).
`auto → rules → auto` produced three `200`s, each with `Движок сохранён: <word>` as a success plate, and
a reload kept the stored word (`configured: rules` was read back from `/behavior/summary` after a page
reload, then set back to `auto`). `ml` on this project is **accepted** (200, `configured: ml`,
`effective: ml`) because a promoted model exists, and was reverted to `auto`. No raw enum in RU or EN:
`Active: OOF F1 100%, rules 83.3%`, `Labels changed after training — retrain to catch up`.
Screens: `4-p4-model-active-en-dark-1440.png` (EN, dark, active + outdated lines, counts, switch on
`Rules`).
**pass** — with the caveat from P1 (on this project a reload renders the stale trigger label when the
stored word is not `auto`).

### 5 — Recompute on project 3

`Пересчитать пустые`: the progress element (`role="status"`, `aria-live="polite"`) first reads
`Пересчёт запущен`, then `Пересчёт завершён · Stage 4/4: behavior → done` — the pipeline's own final
behaviour log line, verbatim, not a fabricated counter. Counts refresh from `Размечено 1 … Стоит: 1 (!)`
to `Размечено 4 … Стоит: 4 (!)`. Polling `GET /api/projects/3/pipeline/status` stopped at the terminal
status: 6 GETs during the run, still 6 after 6 s and again after 12 s — one timer, no leak.
`Пересчитать все`: the shared confirm reads `Пересчитать поведение во всех кадрах? · Уже размеченные
поведения будут перезаписаны: 3.` (the live labelled count), cancelling sent **no** `recompute` POST
(1 POST total for the session) and changed nothing; accepting ran the stage and wrote the итог again.
A skipped stage is reported honestly, not as success: on the empty project 2 the line is
`Recompute finished · Stage 4/4: behavior → skipped`.
Screens: `5-p3-recompute-done-ru-light.png` — counts `Размечено 4 … Стоит: 4 (!)`, the итог line under
the two recompute buttons.
**pass** (mixed-locale итог recorded as P3, sanctioned by the brief's decision #7).

### 6 — Inspector behaviour button

Frame 25 of project 3 in the mixed state (one `stand`, one empty): `#attrPredictBehBtn` opens the shared
choice dialog `Определить поведение · В рамках уже задано поведение: 1. · [Только пустые]
[Перезаписать 1] [Отмена]` (primary = "Только пустые"). Choosing `Перезаписать 1` applies to both boxes
and writes the shipped result line `Поведение определено: 2 (пропущено: 0)`; the edit is an unsaved
canvas change as before. Re-opening the dialog and choosing `Отмена` changes nothing (both behaviours
unchanged, no new status line).
Frame 28 of project 4 with all three boxes filled: the same dialog, `В рамках уже задано поведение: 3`,
`Перезаписать 3` — the button no longer answers a silent "all set".
The automatic post-pose path was **not** executed (no pose inference, per the brief). From the UI flow
and the source it is confirmed that the button owns the dialog: `#attrPredictBehBtn` is bound to
`_autoDetectBehavior` (`js/main.js:4655`) while the pose path calls `_autoDetectBehaviorQuiet`
(`js/main.js:3614`, `_detectBehaviorForBoxes(false)`), which never opens `showChoice`.
Screens: `6-inspector-choice-mixed-ru-light.png` — the three-choice dialog over frame 25 of
`S3 recompute scratch`.
**pass**.

### 7 — Widths, themes, locales, keyboard

- 1280 / 1440 / 1920: `#projectCalibrationGroup` keeps a 460 px column inside the 520 px modal;
  `scrollWidth == clientWidth` for the block and every descendant, `document.documentElement` has no
  horizontal overflow, and no element reports `scrollWidth > clientWidth` with a non-visible overflow
  (no clipped RU or EN label). At 1280 the six-item RU counts strip wraps to two lines on whole items
  (`Ходит: 1 (!)` starts the second line) — the design intent of the gap-only separator holds.
- Light and dark: text, weak badge, model lines, switch and the error plate all readable; the error plate
  is a 1 px danger border with neutral ink in both themes.
- Keyboard only: from `Обучить ML-классификатор`, `Tab` reaches the engine combobox (role `combobox`,
  accessible name "Движок предсказания"), then `Пересчитать пустые`, then `Пересчитать все`. `Enter` on
  the combobox opens the listbox (`aria-expanded=true`, `aria-activedescendant` set), `ArrowDown` moves
  the active option, `Enter` commits (`engine saved: Правила`, 200). `Space` on `Пересчитать все` opens
  the confirm, focus lands on `OK`, `Tab` moves to `Отмена`, `Enter` cancels, `Escape` closes, and focus
  returns to the opener (`Пересчитать все`). The focus ring is visible: 2 px-ish accent outline on the
  buttons, a 3 px `rgba(0,113,227,.08)` ring on the combobox trigger.
Screens: `7-p1-1280-ru-light-keyboard-focus.png` (1280, RU, light, focus ring on the engine combobox),
`8-p1-1920-en-dark.png` (1920, EN, dark).
**pass**.

### 8 — Reduced motion

`prefers-reduced-motion: reduce` emulated: the block has no animation (`animation-name: none` on every
descendant) and no transition with a non-zero duration of its own; there is no `transition: all` with a
duration anywhere in the block (31 elements compute `transition-property: all` with
`transition-duration: 0s`, inert in both motion modes — measured with the emulation off as well).
The remaining transitions are the shipped `.btn` tint
(`background-color, color, border-color, opacity` 120 ms — the design system's "hover is a tint change",
not stage code) and `.custom-select-chevron` `transform .18s`. Dialogs still open and close under
reduced motion; the shared `.modal` runs its 80 ms `modalFadeIn` with `transform: none`, so the final
state is complete with no travel and no spring. Recompute progress is text only (no spinner), as the
design says.
**pass**.

### Answers to the brief's questions

- **Does the model line ever show a raw enum or a raw i18n key?** No. Every observed state renders a
  sentence in the active language (`Модель не обучена` / `Model not trained`,
  `Активна: OOF F1 100 %, правила 83,3 %` / `Active: OOF F1 100%, rules 83.3%`,
  `Разметка изменилась после обучения — стоит переобучить` / `Labels changed after training — retrain to
  catch up`). The metric is an `Intl` percentage, not a raw fraction, and the rules baseline sits beside it.
- **Does the engine select show a stale value after a refusal?** Yes — see the P1 finding; the stored word
  and the hidden `<select>` are correct, the visible combobox is not, and it stays wrong across a
  re-open and across a reload of a project stored on `rules`/`ml`.
- **Is the recompute timer ever left running after the modal closes or after a locale switch?** No.
  After closing the settings modal the poll count froze (2 → 2 over 6 s). A language switch mid-run
  produced one extra immediate poll (5 vs 4 in 4 s — the re-mount's first tick), not a doubled stream;
  a terminal status stopped polling in both cases (12 → 12 over 6 s) and the stale-timer token guard is
  what prevents a late tick from writing.
- **Does the итог look like success when the pipeline errored?** Not provable end to end (see Not
  verified), but a stage that did *not* run says so: `Stage 4/4: behavior → skipped` on the empty project.
  The prefix `Пересчёт завершён` is unconditional in the module, so a hard `error` status would read
  "finished · <error line>" — the truth travels in the pipeline's own line.

## Findings

### P1 — settings → "Поведение" → engine switch — the visible value is stale after a refusal and after a re-open

- **What is wrong.** The panel restores the saved engine with a silent `select.value = previous`
  (`js/features/behavior-panel.js` `saveEngine`/`renderEngine`). The shipped `.custom-select` wrapper
  (`js/components/custom-select.js`) refreshes its trigger text only on a `change` event or on option
  text mutations, so the visible combobox keeps the last committed word. After the `ml` refusal on
  project 1 the switch shows **Модель** while the stored word is `auto`; the mismatch survives closing
  and reopening the settings modal, and a page reload of a project whose stored engine is `rules`
  renders the switch on **Авто** while `select.value` is `rules`.
- **Measured.** `select.value === "auto"`, `GET /api/projects/1/behavior/summary` →
  `{"configured":"auto","effective":"rules"}`, trigger text `"Модель"`, listbox still marks `ml` as
  `aria-selected="true"`. Screenshot `3-p1-engine-ml-refused-ru-light.png` shows "Модель" over the
  alert "Нет обученной модели".
- **Why it matters.** Acceptance bullet 3 requires the control to return to `auto`; a user reading the
  screen concludes the project predicts with a model that does not exist, and a screen reader announces
  the same wrong value. The prediction path itself is correct, so the defect is invisible in data and
  maximally visible in the UI.
- **What a correct fix looks like.** Keep the single source of truth in the `<select>` but push the
  restored value into the wrapper: export a `syncSelect(select)` (or a `select:value-changed` event)
  from `components/custom-select.js` that calls its `updateTriggerLabel()`/menu `aria-selected` refresh,
  and call it from `renderEngine` and from the 409 branch — do **not** dispatch `change`, the panel
  listens to it and would re-POST the refused word. Alternatively let the wrapper observe the `value`
  property (it cannot via `MutationObserver`; a `select` shadow with a value setter or a documented
  module API is needed).
- **Severity.** P1 — an acceptance bullet fails on the stage's own new control.

### P2 — settings → "Поведение" — vertical rhythm is 28 px, not the 8 px block gap

- **What is wrong.** `.modal p { margin: 0 0 20px }` (`style.css:1270`) out-specifies the block's own
  `margin: 0` on `.c-behavior__counts`, `.c-behavior__weak`, `.c-behavior__model-line`,
  `.c-behavior__progress`, `.c-behavior__status`. Measured: block `gap: 8px`, each of those `<p>`s
  computes `margin-bottom: 20px`, so every block-to-block gap is 28 px and the model lines sit 24 px
  apart instead of the intended 4 px `--space-1`.
- **Why it matters.** It is the most visible thing in the block (large irregular gaps between the
  counts, the weak sentence, `МОДЕЛЬ` and the model lines), and it contradicts `DESIGN.md`'s 4 px grid
  and its "counts strip … gap is the separator" description; it does not break a behaviour.
- **Fix.** Let the component's margin win inside the block: `.modal .c-behavior p { margin: 0 }` (or
  `.settings-group .c-behavior__counts:where(p) { margin: 0 }`), leaving `.form-hint` alone.
- **Screens.** `1-p1-panel-ru-light-1440.png`, `5-p3-recompute-done-ru-light.png`,
  `8-p1-1920-en-dark.png` — the gap between `МОДЕЛЬ` and its line, and between the lines and the
  buttons, is visibly twice the intended rhythm.

### P3 — the итог line mixes locales (recorded, not blocking)

`Пересчёт завершён · Stage 4/4: behavior → done` — RU prefix, English pipeline log. The brief's
orchestrator decision #7 mandates printing the pipeline's own line verbatim ("server-owned string"),
and the skipped case (`→ skipped`) proves the line is honest, so this is a note for S4/ADR-0026 (a
stage label table, or the pipeline emitting localized messages), not a defect of this stage.

### P3 — `DESIGN.md` documents the new classes with one gap

`docs/design/DESIGN.md` lists `__model`, `__model-title`, `__model-line` (`is-active`/`is-warning`),
`__engine`, `__engine-label`, `__engine-select`, `__recompute`, `__progress` — all present in
`style.css`. It does not name `.c-behavior__classifier`, and it calls `#projectClassifierStatus` "the
`__model` host" while that element is the `__classifier` child inside `.c-behavior__model`. One line in
the design doc closes the gap; no code change.

### P3 — the "running" progress variant was never visible

On 3-frame and 36-frame projects the behaviour stage finishes before the first 1.5 s poll, so the
progress line goes `Пересчёт запущен` → `Пересчёт завершён …` and the `behavior.recompute.running`
branch is only proven by code. A side effect: when the stage has finished before the first poll, the
итог is delayed by up to `POLL_IDLE_GRACE × POLL_INTERVAL_MS` ≈ 7.5 s (measured ~4.5 s on project 4)
while the line still says `Пересчёт запущен`. Acceptable, worth a line in the design doc.

## Console and network

- Console, whole session: **11 messages, 3 errors, 0 warnings**. The three errors are
  "Failed to load resource" for `train_classifier` **400**, `behavior/engine` **409** — the two
  intentional refusals the brief allows — and one **403** on `POST /api/images/25/annotations` produced
  by *this auditor's* direct `fetch` without the CSRF header while restoring the mixed frame (the app's
  own `window.api` path to the same endpoint answered 200; the CSRF guard working as designed). No JS
  exception, no uncaught promise rejection in any scenario.
- Project 1 panel: `GET summary` + `GET thresholds` 200; `POST train_classifier` 400 (1);
  `POST engine` 409 (1); `GET summary` after the refusal 200.
- Project 4: `POST engine` 200 ×4 (`auto`, `rules`, `ml`, `auto`), `GET summary` 200 after each save.
- Project 3 recompute: `POST recompute` 200 ×2 (`empty`, `all`), `GET pipeline/status` 200 ×6 during
  the `empty` run and still 6 after 12 s, 12 after the `all` run and still 12 after 5 s; `GET summary`
  200 on each counts refresh; the cancelled "all" confirm sent 0 POSTs.
- Project 3 inspector: 2 × `POST predict_behavior` 200 (one per applied box).
- Failed requests: exactly the 3 above (2 intentional + 1 auditor-induced); no 5xx anywhere.

## Not verified

- The `behavior.recompute.running` progress text with a percentage — the stage always finished between
  polls on the demo data (P3 note above); `not verifiable` without a slower pipeline.
- The model line's `unusable: <reason>` (stale artifact) and the `legacy_artifact`/
  `feature_schema_mismatch` reason rendering — no project on `:8010` carries a stale v2 artifact, and
  seeding one is demo-data preparation outside this audience's remit; `not verifiable` from the UI.
- A hard pipeline **error** (as opposed to `skipped`): the итог always prefixes `Пересчёт завершён` and
  appends the pipeline's line, so an `error` status would read "finished · <error line>", but that state
  could not be induced without breaking demo data; `not verifiable`.
- The pose → behaviour automatic path was not executed (the brief forbids running pose inference); the
  "no dialog" property is confirmed from the source only.
- `scripts/check_ui_rules.py` / `check_i18n.py` / `typecheck:features` counters (acceptance 9) — code
  audit territory, not measurable in the browser.
