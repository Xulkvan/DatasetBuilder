# Visual audit 2 — Behavior v2, S3 (re-audit after the round-1 fix)

- **Run:** `2026-12-13-behavior-v2-s3`
- **Round:** 2 (re-audit of `visual-audit-1.md` FAIL against `fix-1.md`)
- **Instance:** `http://127.0.0.1:8010` (isolated demo, `DATA_ROOT=%TEMP%\pdb-baseline`), restarted by the
  orchestrator on the fixed tree; health `{"status":"ok","db":true,"disk":true,"ffmpeg":true,"model":true,
  "version":"V16.1.0"}` at the start of the run. This auditor never started, restarted or stopped it and
  never touched `:8000`.
- **Date:** 2026-12-14
- **Tree-SHA256:** `sha256:6a8f484e9633d45e97a564ad22fff164da25864593997e6a090a8b2d92d00357`
  (`py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`,
  computed on this tree: **equals the hash `fix-1.md` claims**).
- **Scope:** brief `## Acceptance` 8 and 9, `## Cross-layer contract` §"Frontend contract", decisions 13/14;
  `DESIGN.md`, `motion-spec.md`, `i18n-contract.md`. Evidence in `…/screens-r2/` (round-1 `screens/` untouched).

## Vision

`ok` — `scripts/fixtures/vision/probe-1.png` reads **DELTA-7**.

## Verdict

`PASS WITH NOTES` — the round-1 P1 is closed with measurements and a picture, the P2 rhythm is closed by
computed values, all three round-1 P3s are closed (the mixed-locale итог, the design-doc gap and the poll
latency), and every behaviour round 1 passed still passes. No P0 or P1 finding. One new **P3**: the
transient *running* line still appends the pipeline's frozen Russian stage message, so an EN UI reads
`Recomputing: 0% · Определение поведения…` for the ~1.5 s the stage runs (the итог itself is now clean).

## Environment

- Build `V16.1.0`, `main` working tree on base `42dd376` + the S3 diff; tree hash above.
- Viewports 1280 / 1440 / 1920 CSS px; themes light and dark (`setThemeMode`); locales RU and EN
  (`setLang`); Chromium via `playwright`. Console and network read in the same session.
- Demo data: project 1 "S2 demo behaviour" (24 labelled, `stand 13 / eat 10 / walk 1`, no artifact),
  project 2 "S2 demo empty" (0 frames), project 3 "S3 recompute scratch" (frames 25/26/27, frame 25 mixed
  — one `stand`, one empty; frames 26/27 empty; `labeled: 1`), project 4 "S3 ML demo" (36 boxes,
  promoted v2 model, OOF F1 1.0 vs rules 0.8333, `outdated: true`, engine `auto`).
- Demo-data mutations this run (project 1 annotations untouched, no artifact written there):
  project 3 was recomputed twice (1 → 4 → 1 labelled; the three machine labels were cleared again between
  the RU and EN runs, so the фикстура ends exactly as it started at `labeled: 1`); project 4's engine was
  set `auto → rules → auto`; project 1's engine `auto → ml (409) → rules → auto`. Final stored words:
  project 1 `auto`, project 3 `auto`, project 4 `auto` (`effective: ml`), project 2 `auto`.
  `GET /api/projects/1/behavior/summary` → `labeled 24`, `model.exists false`;
  `GET /api/projects/1/behavior/classifier_meta` → `{"exists": false}`.

## Acceptance re-check

### Closure of the round-1 findings

| # | Round-1 finding | Verdict now | Measurement | Screenshot |
|---|---|---|---|---|
| 1 | **P1** engine switch keeps a stale visible value after the refusal / re-open / reload | **closed** | project 1 after choosing `Модель`: trigger text `Авто`, `select.value = "auto"`, listbox `aria-selected` = auto true / rules false / ml false, alert `role="alert"` `c-behavior__status is-error` = `Нет обученной модели`; API still `{"configured":"auto","effective":"rules"}`. Close + reopen → `Авто`/`auto`; full reload → `Авто`/`auto`. project 4 stored `rules` + reload → trigger `Правила` (round-1's stale repro); EN reload → `Rules`; API `{"configured":"rules"}` | `2-p1-engine-ml-refused-closed-ru-light-1440.png` (combobox `Авто` directly above the red `Нет обученной модели` plate — the contradiction round 1 photographed is gone); `2-p1-engine-ml-refused-ru-light-1440.png` (open listbox, ✓ on `Авто`, `Модель` unchecked); `2-p4-engine-rules-reload-en-dark-1440.png` (EN/dark, trigger `Rules` after a reload) |
| 2 | **P2** block rhythm 28 px instead of the 8 px gap | **closed** | Computed inside the modal: `.c-behavior__counts`, `__weak`, `__model-line`, `__progress`, `__status` all `margin-bottom: 0px`, `margin-top: 0px`; block `gap: 8px`; the two model lines are 22 px tall and 4 px apart (1829 → 1833); counts bottom 467 → model top 475 = **8 px**; итог bar 22 px, progress bottom 710 → hint top 719 = 9 px; `.form-hint` keeps `margin-bottom: 20px` | `2-p1-panel-ru-light-1440.png`, `2-p3-recompute-done-ru-light-1440.png` |
| 3 | **P3** the итог line mixes locales | **closed** | RU: `Пересчёт завершён · Установлено: 3 · пропущено: 1`; EN: `Recompute finished · Applied: 3 · skipped: 1`; 0 Cyrillic characters in the block's `innerText` at итог time in EN; counts refresh `Размечено 1 → 4`. Fallback proven: on the empty project 2 the stage is `skipped`, no counts can be parsed, and the итог is the pipeline's own line **verbatim**: `Recompute finished · Stage 4/4: behavior → skipped` | `2-p3-recompute-done-ru-light-1440.png`, `2-p3-recompute-done-en-light-1440.png` |
| 4 | **P3** итог delayed up to ~7.5 s after the stage finished | **closed** | project 3 (RU): first poll at **t = 65 ms** wrote the running line, terminal read at **t = 1622 ms** (the 1.5 s interval) → итог; project 2 (stage already terminal after the POST): итог at **t = 44 ms**, i.e. the first poll. No idle grace anywhere; network shows 2 / 2 / 1 `GET pipeline/status` per run and none after the terminal status | measurements above (no picture: timing, not a visual state) |
| 5 | **P3** `DESIGN.md` gap (`__classifier` unnamed, wrong model-host sentence) | **closed** | `docs/design/DESIGN.md:449` lists `__classifier`; `:459-461` now says `#projectClassifierStatus` is the `__classifier` element inside `.c-behavior__model`, with one writer. DOM confirms: `#projectClassifierStatus` has class `c-behavior__classifier`, parent class `c-behavior__model`, `role="status"` | docs + DOM measurement |
| 6 | **P3** the "running" progress variant was never visible | **observed this round** | RU: `Пересчёт: 0 % · Определение поведения…` at t = 65 ms; EN: `Recomputing: 0% · Определение поведения…` at t = 62 ms. The percentage branch renders | measurements above |

### State table

| # | State | Result |
|---|---|---|
| 1 | P1 panel: counts, weak class, `Модель не обучена` + missing-class sentence, engine | pass — tight rhythm (P2 closed) |
| 2 | P1 training refusal lists `walk: 1` (keyboard `Space` on the button) | pass — `2-p1-train-refusal-1280-ru-light.png` |
| 3 | P1 engine → `ml`: 409, combobox back to `auto`, listbox marks `auto`, alert stays; re-open and reload | pass — screens 2 and 3 |
| 4 | P4 model active + outdated, `auto→rules→auto` saved; reload shows the stored word in both locales | pass — screen 4 |
| 5 | P3 recompute: running line, localized итог with counts, counts refresh, no timer leak | pass — screens 5 and 6 |
| 6 | P3 recompute all: confirm names the labelled count, cancel sends no POST | pass — measured: `Пересчитать поведение во всех кадрах? · Уже размеченные поведения будут перезаписаны: 1.`, focus on `OK`, `Escape` cancels, `labeled` unchanged, no `recompute` request |
| 7 | Inspector on P3 frame 25 (mixed) and P4 (all filled) | pass — screen 7 shows `В рамках уже задано поведение: 1.` / `[Только пустые] [Перезаписать 1] [Отмена]`; P4 frame `s3-ml-00` offers `В рамках уже задано поведение: 3.` / `Перезаписать 3` |
| 8 | 1280 / 1440 / 1920 × light/dark × RU/EN, keyboard-only, focus ring, reduced motion, console | pass — see below |
| 9 | `DESIGN.md` names the new classes and the model host correctly | pass — row 5 above |

### 7 — Keyboard, widths, themes, reduced motion (measured)

- **Keyboard-only.** From `Проверить разметку`, `Tab` → `Обучить ML-классификатор` (1.6 px solid accent
  outline) → engine combobox (`role="combobox"`, 3 px `rgba(0,113,227,.08)` ring) → `Пересчитать пустые`
  → `Пересчитать все` → `Очистить всю разметку (24)`. `Enter` on the combobox opens the listbox
  (`aria-expanded="true"`, `aria-activedescendant` set), `ArrowDown` + `Enter` commits: **exactly one**
  `POST /behavior/engine` 200, trigger follows (`Rules`), success plate `Engine saved: Rules`. `Space` on
  `Обучить ML` fires the refusal. The inspector dialog opens on `Enter`, focus lands on the primary
  `Только пустые`, and `Escape` returns focus to `#attrPredictBehBtn` (asserted `document.activeElement`).
- **Widths.** 1280 / 1440 / 1920 in RU and EN: `document.documentElement.scrollWidth == clientWidth`
  (1280/1280, 1440/1440, 1920/1920), block 458–460 px, **zero** descendants with
  `scrollWidth > clientWidth` and a non-visible overflow. At 1280 EN the counts strip is one 22 px line
  (`Labeled 36 manual 0 without source 0 Eat: 21 Stand: 15`), no clipped label.
- **Themes.** Dark (`setThemeMode('dark')`, body `rgb(0,0,0)`): block ink `rgb(161,161,166)`, counts,
  weak sentence and model lines readable; the error plate keeps its 1 px danger border. Screen 4 is the
  EN/dark state.
- **Reduced motion.** With `prefers-reduced-motion: reduce` emulated (`matchMedia … .matches === true`):
  `animation-name: none` on every element of the block; the only transitions are the shipped `.btn` tint
  (`background-color, color, border-color, opacity`, 120 ms) and the select trigger — design-system hover,
  not stage motion; no `transition: all` with a duration. The confirm dialog still opens
  (`modalFadeIn 0.08s`, opacity only, no travel) and closes; the block is static by construction (no
  spinner, no travel), so the final state is complete.

### 8 — Console clean apart from the two intentional refusals

Controlled snapshots (fresh page load each): project 1 panel + one `ml` selection → **1 POST 409, 1 console
error, 0 warnings, no JS exception**; re-open the modal and select `ml` again → **1 more POST, 1 more
error**; the training button → **1 POST 400, 1 console error**. Nothing else failed in the stage's paths.

## Findings

### P3 — settings → Поведение → recompute → the running line still mixes locales in EN

- **Screen/control.** `.c-behavior__progress` while the behaviour stage runs.
- **What is wrong.** The panel writes `t('behavior.recompute.running', {progress})` and then appends the
  pipeline's `message` verbatim: in an EN UI the line reads
  `Recomputing: 0% · Определение поведения…`. The string is hard-coded in
  `services/pipeline_service.py:312` (`_set_stage("behavior", 4, "Определение поведения…")`), a file the
  brief freezes, so the panel cannot translate it. The **итог** is now fully localized (see closure row
  3); this is only the transient `status == "running"` line and only for the ~1.5 s the stage lasts.
- **Why it matters.** `AGENTS.md` §4.6 and the round-1 report's own reasoning ("a RU-only sentence in EN
  contradicts the i18n contract") apply to this line too. It is transient and server-owned (round-1
  decision 7), which is why it is a note, not a blocker.
- **A correct fix looks like.** The S4/ADR-0026 stage-label table both round-1 P3s pointed at: the pipeline
  emits a stage key (or the panel maps `stage` → `t('pipeline.stage.behavior')`), or the panel drops the
  server `message` when it is not in the UI language and shows `progress` alone. Both need
  `pipeline_service` or a frozen-list decision, so not this round.
- **Screenshot.** None — a timing-dependent transient; the exact strings are quoted from two runs
  (`Пересчёт: 0 % · Определение поведения…` / `Recomputing: 0% · Определение поведения…`).

Nothing else. No P0, no P1, no P2.

## Console and network

- Console, whole session: **0 warnings, 0 uncaught exceptions, 0 unhandled rejections.** Every error is a
  "Failed to load resource" for an intentional refusal (`train_classifier` 400, `behavior/engine` 409) or
  a resource of the same two; no 5xx anywhere.
- Project 1: `GET behavior/summary` + `GET behavior/thresholds` 200 on each mount; `POST engine` 409 ×1 per
  `ml` selection (two controlled selections → two 409s), `POST engine` 200 ×2 (`rules`, `auto` via the
  keyboard path), `POST train_classifier` 400 ×1.
- Project 4: `POST engine` 200 ×2 (`rules`, then `auto` at the end) + a summary re-read after each save.
- Project 3 recompute: `POST behavior/recompute` 200 ×2 (RU `empty`, EN `empty`); `GET pipeline/status`
  200 ×2 per run (first tick + one interval) and **none** after the terminal status; `GET behavior/summary`
  200 on each counts refresh. Project 2: 1 `POST` + **1** `GET pipeline/status`, then the summary refresh.
- Inspector: 0 `POST predict_behavior` — the dialogs were opened and cancelled in both projects, so no
  annotation was written; project 3's `labeled` did not move from the cancels.
- Demo-data maintenance (this auditor): `GET`/`POST /api/images/{25,26,27}/annotations` 200 ×6 (three
  clears, twice — the reset between the RU and EN runs and the final restore), all through the app's own
  `window.api` (CSRF-carrying), no 403 and no direct `fetch`.
- Note on a suspicion I checked: an early instrumented load showed three 409s for one visual selection; a
  controlled test (open → close → open → one selection → one more selection) produced **exactly one**
  `POST per change` and the module binds `change`/click once at creation (`bindControls()` is called by
  `createBehaviorPanel`, not per mount). The extra 409s were my own script being retried, not duplicate
  listeners.

## Not verified

- The model line's `unusable: <reason>` / stale-artifact states (`legacy_artifact`, `feature_schema_mismatch`,
  `unreadable`): no project on `:8010` carries a stale v2 artifact and seeding one is demo-data fabrication;
  `not verifiable` from the UI.
- A hard pipeline **error** итог (as opposed to `skipped`): could not be induced without breaking demo data;
  `not verifiable`. The `skipped` fallback is proven (closure row 3).
- The poll stopping on modal close and on a locale switch **mid-run**: the behaviour stage finishes in
  ~1.5 s on 3/36-frame projects, so the timer was already stopped by the terminal status; round-1 measured
  both (2 → 2 over 6 s after close; one extra tick on a locale switch). Not re-proven this round.
- `Пересчитать все` executed end to end: the confirm was opened and cancelled (count 1 named correctly);
  the run itself is the same module path as `empty` with `mode: "replace"` and was exercised by round 1.
- The pose → behaviour automatic path (no dialog) — the brief forbids pose inference; source-only, as in
  round 1.
- No 1920 screenshot this round: 1920 was verified geometrically (`scrollWidth == clientWidth`,
  no overflowing descendant, block 460 px, dark ink `rgb(161,161,166)`); round-1's `8-p1-1920-en-dark.png`
  remains the picture for that width.
- `scripts/check_ui_rules.py` / `check_i18n.py` / `typecheck:features` counters — code-audit territory.
