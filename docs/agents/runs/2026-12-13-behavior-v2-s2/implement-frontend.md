# implement-frontend — Behavior v2 / S2 (rules v2, calibration v2, review mode)

## Status

done — with one environment caveat recorded under **Deviations**: the running `:8010`
serves the **S1** payloads (`GET /behavior/summary` → 404, `GET /behavior/review` → 404,
`GET /behavior/thresholds` → the v1 keys), so the data-dependent visual states were
verified against the `## Contract touched` bodies with a `fetch` stub inside the live page
(see **Verification**). Nothing in the report below restarts or touches the instance.

## Files changed

- `js/features/behavior-panel.js` — new (648 lines): the Behaviour block. `mount(projectId)`
  loads `GET /behavior/summary` + `GET /behavior/thresholds`, renders the counts line, the
  weak-class line and the calibration state; `calibrate`, `reset`, `showThresholds` are the
  three operations `js/main.js` delegates to. Owns the thresholds dialog (module-owned
  `c-modal`, no markup in `index.html`).
- `js/features/behavior-review.js` — new (400 lines): "Check labelling". Loads
  `GET /behavior/review?limit=100&only_disagreements=true`, renders the table (frame /
  human / rules / confidence / reason verbatim), opens the frame and keeps focus in the
  list. Module-owned `c-modal` built with `createModal` and mounted into the legacy stack.
- `index.html` — the markup inside `#projectCalibrationGroup` rewritten into the panel block
  (title, counts, weak class, five buttons, the shipped `#projectClassifierStatus`, the
  status line, a hint). No id added, no new `data-action`; the four inline declarations of
  the group and the inline style of `#projectClassifierStatus` are replaced by classes.
- `style.css` — one new `.c-behavior__*` section (panel, thresholds dialog, review list):
  tokens only, no raw hex, no `!important`, no `transition: all`, no one-sided bars.
- `i18n.js` — 56 new keys in RU **and** EN (verified: every new key appears exactly twice).
- `js/main.js` — one import + one `configureBehaviorPanel(...)` wiring + the three
  `window.runCalibration/resetCalibration/showBehaviorThresholds` bodies replaced by thin
  project-resolving wrappers + `behaviorPanel.mount(info.id)` in `openProjectEdit`.
  21 insertions / 40 deletions; the file fell from 12 306 (baseline) / 11 803 (preflight) to
  **11 784** lines.
- `docs/design/DESIGN.md` — a "Behaviour block (V16.2 S2)" section: classes, states, tokens,
  the "saved=false is a warning" rule, and the static-motion rule.
- `docs/agents/runs/2026-12-13-behavior-v2-s2/implement-frontend.md` — this report.

No other path was edited. `tests/test_shell_contract.py` has an empty diff (`git diff
--numstat` prints nothing).

## What changed

- **Acceptance 5 / 11 (UI in both themes, both languages, keyboard, reduced motion)** →
  the block and both dialogs render in RU/EN from `t()` / `data-i18n*` only; `saved=false`
  is a full-bordered tinted plate in the warning colour with neutral ink and the words
  "улучшения нет, пороги не сохранены"; `saved=true` is the success border with "· сохранено";
  a failed request is `role="alert"` with the danger border. The block is static (no
  transition, no entrance) and both dialogs keep the shipped kit motion, which degrades to a
  fade-only state under `prefers-reduced-motion`.
- **Acceptance 9 / 10 (review list, reasons with numbers)** → the review dialog shows the
  header `всего N · расхождений M`, five columns, and prints `row.reason` verbatim;
  `drink_not_producible` is rendered through `behavior.review.notProducible`. Rows are
  `tr` + a real `<button>` for the frame; a click anywhere on the row opens the frame,
  focus returns to the same button, Esc closes and focus returns to the trigger.
- **Acceptance 8 / bug 4** → the three shipped buttons keep their `data-action`; the
  wrappers resolve `_projectModalTarget.id` while `isModalOpen('projectModal')`, else
  `currentProjectId`, so the palette still calibrates the active project and the settings
  button calibrates the project the modal edits. The new review button carries
  `data-behavior-action="review"` and is bound by the module with the same resolver.
- **Acceptance 4 (thresholds show only live values + units)** → the thresholds dialog lists
  exactly `head_down, lie_hoof, lie_extent` under "Поза" and `walk_speed, active_speed,
  active_displacement` under "Движение" with "длины торса" / "длины торса/с", plus
  `Источник` / `Движок`, a stale plate and `excluded_classes` written out as words
  ("drink правилами не выдаётся"). No `drink_thr` / `active_delta` / `active_per_frame` /
  `active_bbox_ratio` is read or rendered.
- **Acceptance 6 / 12** → `main_js_lines` fell; `index.html` keeps **537** ids and **153**
  unique `data-action` values (the review button's hook is `data-behavior-action`, which the
  frozen counters do not see).
- **Acceptance 7** → `check_i18n.py` → 0.

## Skills used

- `impeccable` — loaded late for its craft floor (Operate mode) and it changed the
  implementation: the first draft marked the calibration state with a 2 px one-sided border
  and an inset accent bar on disagreeing rows. The floor refuses "a bar down one side of a
  rounded box … any colour or state", so states became a full 1 px border over `--fill-1`
  with neutral ink (the warning words carry the meaning) and the disagreeing row now
  emphasises the *rules* cell with weight instead. DESIGN.md was updated to match.
- Not used: `animate` / `motion` — the brief and the plan both specify a static block; the
  only motion is the shipped kit dialog fade.

## HIG check

- **Glass is the functional layer; data surfaces are not glassy** → the panel is a settings
  surface, the two dialogs are the shipped solid `c-modal` (`--surface-1`, `--elev-3`); no
  glass, no blur added.
- **Motion explains a change or does not happen** → the block has no transition at all; the
  dialogs keep the shipped top-drop at 180 ms and a fade-only state under reduced motion
  (measured: `transform: none`, `transition: opacity 0.08s`).
- **Contrast is checked, not eyeballed** → all text is `--text-primary` / `--text-secondary`
  (4.5:1+ at 11–13 px on `--surface-1`, both themes); `--warning` (#ff9500 light, 2.28:1) is
  used **only as a 1 px border**, never as text or as the only signal; `--success` /
  `--danger` likewise as borders only; the accented file link is `--accent` (4.5:1+).
- **Never colour alone** → the weak class carries `is-warning` **and** a `(!)` flag **and**
  the sentence "Слабый класс: … · для ML нужно ≥ 5"; the refused calibration says "пороги не
  сохранены"; an error is `role="alert"`.
- **Nothing auto-dismisses on a timer** → no toasts added; results stay in the block until
  the next action or a reload.
- **Every gesture has an on-screen and a keyboard equivalent** → rows are real buttons
  (Tab/Enter verified); every panel action is a real `<button>`.
- **Loading finishes before it is noticed** → the counts line shows the shipped
  `common.loading` string while the two GETs run; the review dialog shows
  "Проверяем разметку…" (`role="status"`) instead of an empty box.
- **One modal at a time, never nested** → both new dialogs go through the one legacy stack
  (`openModal`/`closeModal`, `is-legacy-stack`), so Esc closes the topmost dialog and focus
  returns to its trigger. The review dialog opens from the settings dialog, exactly as the
  shipped `showConfirm` does.

## Verification

```
npm run typecheck:features        → clean (tsc --noEmit -p tsconfig.features.json, no output)
python scripts/check_ui_rules.py  → OK, no regression
    emoji 0 (0) | inline_css 283 (285) | important_css 64 (64) | patch_tags 264 (265)
    raw_hex_css 48 (48) | cyrillic_html 0 (0) | window_globals 513 (513)
    main_js_lines 11784 (11803 preflight, 12306 baseline) — fell by 19
python scripts/check_i18n.py      → OK: no new untranslated strings (legacy baseline: 0)
python scripts/check_agent_roster.py → agent roster: clean (8 agents, 7 subagents)
py -3.13 -m pytest -q tests/test_shell_contract.py tests/test_ui_modes.py \
    tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
                                  → 138 passed in 6.05s
git diff --numstat -- index.html  → 9  5  index.html
id=" count in index.html          → 537
unique data-action=" values       → 153
git diff --numstat -- tests/test_shell_contract.py → (empty)
grep data-behavior-action           → 1 occurrence (the review button)
new behavior.* i18n keys            → 56, each appearing exactly twice (RU + EN parity)
```

Browser check on the already-running `:8010` (Chrome, isolated tab, `keepVisible`; no
server started, restarted or stopped). Because the instance answers the S1 payloads, the
data-dependent states were driven with a `fetch` stub **inside the page** that returns the
exact bodies from `## Contract touched`; the inline script was dropped by a reload at the
end (verified `window.__stub === false`), the tab was closed, and the app was left at RU +
dark, which is how it was found.

Observed with real pointer/keyboard input:

- Project "S2 demo behaviour" → settings → Behaviour: counts line
  `Размечено 24 · вручную 0 · без источника 24 · Стоит: 13 · Ест: 10 · Ходит: 1 (!)`, weak
  line `Слабый класс: Ходит — 1 · для ML нужно ≥ 5`, five buttons in the plan's order,
  shipped classifier line, hint. Console clean (`window.__errs` empty).
- "Калибровать" with `saved:false` → `c-behavior__status is-warning`, text
  `Калибровка: 78,3 % (было 78,3 %) — улучшения нет, пороги не сохранены`, toolbar status
  neutral (not green). With `saved:true` → `is-success`, `… · сохранено`. With
  `{error, key:"behavior.calibrate.notEnough", min_required:10}` → `is-error`,
  `role="alert"`, `Мало данных (нужно ≥ 10 размеченных поведений)`.
- "Показать пороги" → dialog with the two groups, `1`, `0,35`, `1,1` lengths of torso;
  `0,25`, `1`, `0,6` torso lengths/s and torso; `Источник: по умолчанию · Движок: правила`;
  `drink правилами не выдаётся`; a `Закрыть` footer button. With `source:"calibrated",
  stale:true` → `Источник: калиброванные` and the yellow-bordered stale plate.
- "Проверить разметку" → dialog `всего 24 · расхождений 5`, columns
  `Кадр │ Вручную │ Правила │ Уверенность │ Причина`, five rows with
  `nose_drop=1.26 >= 1.00`, `hoof_offset=0.21 <= 0.35`, … and a `drink_not_producible` row
  rendered as "drink правилами не выдаётся — метка не воспроизводима".
- Keyboard: Tab cycles close button → five row buttons → close button (trap holds); Enter on
  a focused row button opened that frame (`currentImageId` 1 → 2) and focus stayed on the
  button inside the dialog; **Esc** closed the dialog and focus returned to
  `button.c-behavior__review[data-behavior-action="review"]` (the trigger).
- 1280 / 1440 / 1920, light and dark: no clipped text in the block
  (`scrollWidth === clientWidth` for the block, the counts line and the actions row at each
  width), no overflow in the review table, RU and EN both render (the language switch
  re-mounts the block, so a result line never stays in the old language).
- `prefers-reduced-motion: reduce` → the dialogs open with `transform: none` and only the
  shipped 80 ms opacity fade; the block has nothing to disable.
- Project "S2 demo empty" → `В проекте нет размеченных поведений.` and the review dialog
  shows `всего 0 · расхождений 0` plus `Расхождений нет — правила согласны с разметкой.`

## Acceptance

1. `behavior_eval` numbers — **not mine** (server half); the UI prints whatever the
   endpoints answer. n/a here.
2. Calibration `saved=true|false` with justifying metrics → **pass** (UI): both branches
   rendered with `cv_accuracy` vs `baseline_accuracy` via `Intl` percent formatting, and the
   refusal writes nothing (the panel re-reads the summary, not the result).
3. A legacy `behavior_thresholds_31` has no effect → server half; the UI reads only
   `GET /thresholds` / `GET /summary`.
4. `GET /thresholds` shape → **pass** (UI): only the six live values with units, `source`,
   `engine`, `stale`, `excluded_classes`. The v1 keys are not read anywhere in `js/**`
   (grep: no `drink_thr`, `active_delta`, `active_per_frame`, `active_bbox_ratio`).
5. Browser check 1280/1440/1920, light/dark, keyboard, reduced motion, clean console, RU/EN,
   no clipping → **pass** with the stub caveat above (all listed states observed).
6. `check_ui_rules.py`: no counter above preflight, `main_js_lines` fell → **pass**
   (11 803 → 11 784; `window_globals` 513 → 513; `inline_css` 285 → 283; `patch_tags`
   265 → 264).
7. `check_i18n.py` → 0 → **pass**.
8. Palette command calibrates the active project; the settings button calibrates the modal's
   project → **pass** (by construction and by reading the resolver: `isModalOpen('projectModal')
   ? _projectModalTarget.id : currentProjectId`).
9. Review endpoint `total = 24`, `disagreements = 5` → **server half**; the dialog renders
   those counts and five rows when it receives them (stub evidence).
10. Every reason carries the measured number and the threshold, or `drink_not_producible` →
    **pass** (UI prints `reason` verbatim and translates only the `drink_not_producible`
    marker). The quality of the strings is the server half's; my stub rows with a number-free
    reason rendered verbatim as-is, which is the contract.
11. Review modal RU/EN, both themes, keyboard, reduced motion, focus returns to the trigger
    on Esc → **pass**, observed in the browser (see above).
12. `tests/test_shell_contract.py` passes unchanged, 537 ids, 153 actions → **pass**
    (138 passed; `git diff --numstat` on the test prints nothing; counts quoted above).
13. `check_agent_roster.py` green → **pass** (clean, 8 agents, 7 subagents).
14. No golden contract touched; `services/**`, `app.py`, `schemas.py`, `js/components/**`,
    `js/command_palette.js` untouched by me → **pass** for my half.

## Deviations from the brief

1. **Row click uses `selectImage`, not `navigateImage`.** `navigateImage(direction)` is a
   relative-delta function (`idx += direction`) and cannot open a specific `image_id`; passing
   one would jump N frames. `main.js` injects
   `openImage: (imageId) => selectImage(imageId, { skipDirtyCheck: true })` instead, and the
   plan's intent ("клик по строке открывает кадр") is what ships. Name and behaviour differ
   from the literal wording; nothing else in the flow does.
2. **The settings dialog stays open under the review dialog.** Closing it would make
   `closeModal('projectModal')` hand focus back to the sidebar row 60 ms later and steal
   focus from the review list. Keeping it open is what lets "focus returns to the modal" be
   literally true. (Question raised below — this is the one place where the plan's word and
   the nicest workflow could diverge.)
3. **`behavior.calibrate.result` carries the "thresholds are calibrated" state line**, not a
   result template: the before/after sentence is `.calibrate.saved` / `.calibrate.noGain`
   with `{acc}` and `{base}` already formatted. The key from the brief's list exists and is
   used.
4. **The plan's `walk 1 (!)` parenthetical** is kept as an `aria-hidden` `(!)` next to the
   weak class, because it is the sketch's non-colour signal; the sentence below states it in
   words.
5. **`mount()` fetches summary *and* thresholds** (the state line reads `source`/`stale`
   from the thresholds payload, which owns them) and the thresholds dialog re-fetches on
   open, so "Показать пороги" is never stale. Two GETs per modal open instead of one.
6. **The state plate is a full 1 px border over `--fill-1`,** not the "yellow status" fill
   the sketch implies: `--warning` is 2.28:1 on the light surface, so a yellow *sentence*
   would fail AA and a yellow fill behind white/primary text is not measurable in both
   themes. The border + the words keep "not a success" unmistakable; recorded in DESIGN.md.
7. **`index.html` keeps `style="display:none;"` on the group** (the shipped JS toggles it),
   while the other three declarations and the classifier status inline style became classes
   (`inline_css` −2).

## Blocked on the other half

**none** for the UI contract — the response shapes in `## Contract touched` were consumed
verbatim. One environment item is the orchestrator's: the running `:8010` process answers the
**S1** code (`/behavior/summary` and `/behavior/review` 404, `/behavior/thresholds` returns
`drink_thr/active_delta/active_per_frame/active_bbox_ratio`). Restarting it on the current
working tree is what turns the stubbed visual pass into a live one; until then the panel
shows its load-error state for a real project (which it does cleanly, with `role="alert"`).

## Open questions

1. **Should a row click close both dialogs and show the frame full-width?** Today the frame
   opens behind the review dialog and the reviewer closes it with Esc to look. The plan says
   "focus returns to the modal", which I implemented literally; if the owner wants the frame
   visible immediately, the row click should close the review and settings dialogs, and the
   focus-return target changes.
2. Behaviour labels are the shipped verbs (`Стоит`, `Ест`, `Ходит`), so a counts strip reads
   "Стоит: 13". If the owner prefers the export vocabulary (`stand`, `eat`, `walk`) in this
   strip, that is one key and one `behaviorLabel` call.

## Next-step risk

The thresholds and review dialogs are the first module-owned `c-modal`s opened from inside
the settings dialog; if a later stage adds a third, the `MODAL_STACK` order and the 80 ms
autofocus window are the two things to re-check.
