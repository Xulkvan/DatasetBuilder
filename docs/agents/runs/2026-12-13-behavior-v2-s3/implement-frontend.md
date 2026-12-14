# implement-frontend — 2026-12-13-behavior-v2-s3 (Behavior v2, S3 UI half)

## Status

done

## Files changed

`js/features/behavior-panel.js` — the model line (four honest states), the engine `<select>`, `train()`, the recompute pair + one-timer pipeline polling, and the S3 state/copy; header doc updated.
`js/main.js` — removed the legacy `_refreshClassifierMeta`/`trainBehaviorClassifier` bodies (and their `window.*` writers), added the one-line `window.trainBehaviorClassifier` wrapper, rewrote the inspector's behaviour button into "only empty / overwrite N" and split the silent pose call into `_autoDetectBehaviorQuiet`.
`index.html` — inside `#projectCalibrationGroup` only: the model host moved before the actions (`#projectClassifierStatus` gained `data-behavior-part="model"` + `role="status"`), plus the engine `<select>`, the two recompute buttons and the progress line. No new id, no new `data-action`.
`style.css` — `.c-behavior__model*`, `.c-behavior__engine*`, `.c-behavior__recompute`, `.c-behavior__progress` (tokens only, static, no motion).
`i18n.js` — RU and EN: the S3 model/engine/recompute/inspector keys and the six error keys; `behavior.thresholds.engine.ml`; `behavior.review.columns.predicted` retitled engine-neutral ("Определено / Detected"); the six keys the retired `main.js` code owned deleted from both locales.
`docs/design/DESIGN.md` — the Behaviour block section now documents the new classes, the four model states, the engine switch and the recompute/progress behaviour.

## What changed (file by file)

### `index.html`

Markup now, in reading order inside the shipped group:

1. title, `data-behavior-part="counts"`, `data-behavior-part="weak"` (unchanged);
2. `.c-behavior__model` = label (`behavior.model.title`) + `#projectClassifierStatus` with `data-behavior-part="model"`, `role="status"`, `aria-live="polite"`. The element id is the shipped one; only its position (before the actions, as the brief asks) and attributes changed;
3. `.c-behavior__actions` — the five shipped buttons, untouched (`data-action` set unchanged);
4. `.c-behavior__engine` — a visible `<span>` label + native `<select data-behavior-part="engine" data-i18n-aria-label="behavior.engine.label">` with three `<option>`s (`auto|rules|ml`), each retranslated through `data-i18n`. No id (so no `for=`), no `data-action`, no inline handler;
5. `.c-behavior__recompute` — two real `<button>`s with `data-behavior-action="recompute-empty"` / `"recompute-all"`;
6. `p.c-behavior__progress[data-behavior-part="progress"]` `role="status"`, then the shipped `[data-behavior-part="status"]` line and the hint.

Counters: ids 537 → 537, unique `data-action` 153 → 153 (pinned test green), `inline_css` unchanged (no new `style=`).

### `js/features/behavior-panel.js`

- **Model line** `renderModel(summary)` reads `summary.model` only and always overwrites the host (`replaceChildren`): `exists=false` → `behavior.model.none` (+ `behavior.model.notEnough`, built from `weak_classes` + `min_per_class`); `exists && stale` → `behavior.model.stale` with `behavior.model.reason.<reason>`; `exists && promoted` → `behavior.model.active` (OOF F1 vs the rules baseline, both `Intl` percentages); `exists && !promoted` → `behavior.model.inactive`; `outdated` appends a second warning line. Every state is a sentence; `is-active`/`is-warning` only change ink weight, never carry the state alone.
- **Engine switch** `renderEngine(summary)` mirrors `engine.configured`; `saveEngine()` POSTs the word, restores the previous value on any failure and renders the server's translated `detail` as `role="alert"`; success re-reads the summary once (counts, model line, switch).
- **Trainer** `train()` POSTs once, renders `behavior.model.trained {n, f1, rules}` (success when the response's `promoted` is true, warning + `behavior.model.notPromoted` otherwise). A 400 is an honest refusal: the sentence is `err.detail` (already translated by `js/api.js`) and the exact missing classes are appended from a fresh `GET /behavior/summary` (`weak_classes` + `min_per_class`) — the structured body is never read off the error object.
- **Recompute** `recompute('empty'|'all')`: `all` asks through `deps.confirm` with `summary.labeled` first; then `POST /behavior/recompute` with `{mode}`. `startPolling()` polls `GET /pipeline/status` on one `setTimeout` chain: running → `behavior.recompute.running {progress}` + the server `message`; terminal → the last `log` entry that mentions the behaviour stage (matched case-insensitively on `behavior`, so the server's own "Behavior завершён: …" line wins) or the final `message`, appended to `behavior.recompute.done`, printed verbatim, timer stopped, summary re-read. A terminal snapshot is only believed after 5 ticks if the worker was never seen running (the worker flips state a moment after the POST).
- **Timer discipline**: one timer, a generation token `pollToken`; `stopPolling()` on every `mount()` (locale switch re-mounts), on a terminal status, on the settings modal closing (each tick checks `group().closest('.modal-backdrop.open')` and clears itself), and on a failed status request beyond 5 tries. A stale tick returns before touching the DOM.
- `mount()` also renders the engine value and resumes exactly one poll if a recompute was in flight when the block re-mounted; the loading/error path clears the model host instead of leaving another project's state on screen.
- No new id, no new `data-action`, no `window.*`, no `main.js` import; the module still resolves its project from the injected `getProjectId`.

### `js/main.js`

- `_autoDetectBehavior()` (the inspector's `#attrPredictBehBtn` and `window._autoDetectBehavior`) now counts the boxes that already carry a behaviour and, when ≥1, asks with the shipped `showChoice`: "Только пустые" (primary, autofocus) / "Перезаписать N" (ghost) / cancel (`value: null`). Cancel returns silently; the chosen set is applied and the shipped result line (`attr.predictBehavior.appliedAll {n, s}`) is kept. If the chosen set is empty, the shipped `attr.predictBehavior.allSet` message is still the answer.
- `_autoDetectBehaviorQuiet()` is the pose-stage path (`_autoSkeletonPose` → it): fills empty boxes only and never opens a dialog, i.e. exactly today's behaviour.
- `_detectBehaviorForBoxes(overwrite)` holds the request loop (unchanged payload, reasons, `applied/skipped`).
- `_refreshClassifierMeta`, `window._refreshClassifierMeta`, the body of `trainBehaviorClassifier` and `window.trainBehaviorClassifier = trainBehaviorClassifier` are gone; `openProjectModal` no longer calls the legacy refresh (`behaviorPanel.mount` is the single writer of `#projectClassifierStatus`). `window.trainBehaviorClassifier = () => behaviorPanel.train(_behaviorProjectId());` sits beside the S2 wrappers, so `data-action="trainBehaviorClassifier"` keeps working.

### `style.css`

`.c-behavior__model` (column, `--space-1`), `__model-title` (11px uppercase label, `--text-secondary`), `__classifier` (column; `:empty` hidden), `__model-line` (`--font-12`, tabular figures; `.is-active` = `--text-primary` + 600, `.is-warning` = `--text-primary`), `__engine` (wrapping row, `--space-2`), `__engine-label`, `__engine-select` (`min-height: var(--control-sm)`, 12px), `__recompute` (wrapping `--space-2`), `__progress` (`--font-12`, secondary, tabular; `:empty` hidden). Tokens only, no raw hex, no `!important`, no transition/animation (nothing for `prefers-reduced-motion` to disable).

### `i18n.js`

Added in RU **and** EN: `behavior.model.title`, `.none`, `.active {f1, rules}`, `.inactive {f1, rules}`, `.stale {reason}`, `.outdated`, `.notEnough {missing, min}`, `.trained {n, f1, rules}`, `.notPromoted`, `.trainFailed`, `.reason.{feature_schema_mismatch|model_version_mismatch|legacy_artifact|meta_missing|unreadable}`; `behavior.engine.label/.auto/.rules/.ml/.saved/.failed`; `behavior.recompute.empty/all/confirmTitle/confirmText {n}/started/busy/running {progress}/done/failed`; `behavior.inspector.choiceTitle/choiceText {n}/onlyEmpty/overwrite {n}`; `error.mlNotEnoughClassSamples`, `error.mlNotEnoughSamples`, `error.mlTooManySamples`, `error.mlUnavailable`, `error.badEngine`; plus `behavior.thresholds.engine.ml` (the thresholds dialog can now say "модель / model"). `behavior.review.columns.predicted` value changed to "Определено / Detected" (no module change needed). Deleted from both locales, now unreachable: `classifier.not_trained`, `classifier.trained`, `classifier.wrong_class`, `train.classifier.done`, `train.classifier.need_data`, `train.classifier.error`. Reused: `train.classifier.train` (markup), `train.classifier.running`, `dialog.cancelText`, the shipped `attr.predictBehavior.*`, `behavior.panel.*`, `behavior.calibrate.*`.

## Contract consumed

Backend payloads, field by field, and what each state renders (no shape was re-derived from code; the `## Contract touched` block is the source):

- `GET /behavior/summary` → `labeled`, `manual`, `without_source`, `per_class`, `min_per_class`, `weak_classes` drive the shipped counts/weak lines (unchanged) and the "not enough to train" sentence; `model.{exists,stale,outdated,promoted,reason,metrics}` drive the four model states; `model.metrics.{oof_macro_f1,rules_macro_f1}` are the two percentages; `engine.configured` drives the switch value; `engine.effective` is not rendered (the model line already says which engine is effective in words). Defensive defaults (`engine` absent → `auto`, `model` absent → not trained) let the block stay truthful against a not-yet-restarted instance instead of throwing.
- `POST /behavior/train_classifier` 200 → `promoted` chooses success vs warning; `n_samples`, `metrics.oof_macro_f1`, `metrics.rules_macro_f1` are the sentence. 400 → `{"detail": {key, fallback, missing, …}}`: `api()` throws an `Error` whose `.detail` is the translated `key` (or `fallback`), so the panel prints `err.detail` and appends the class list from the summary it re-fetches. Nothing reads `missing` off the error object.
- `POST /behavior/engine` 200 → the switch stays at the sent word and the line names it; 409 (`error.mlUnavailable`) / 400 (`error.badEngine`) → the switch snaps back to `engine.configured` and the translated reason is announced through the `role="alert"` status plate.
- `POST /behavior/recompute` 200 `{status:"started", mode}` → `behavior.recompute.started` then polling; 409 (`behavior.recompute.busy`) → alert, nothing polls.
- `GET /pipeline/status` → `status` (`running|stopping` = alive), `progress` (0..100 float → `Intl` percent), `message` (printed while running), `log` (reverse-scanned for the behaviour line), `stage_results` (not needed).
- `GET /behavior/thresholds` → `engine` may now be `ml`; the existing dialog label resolves through `behavior.thresholds.engine.ml`.

## Evidence

Commands run from the repo root, on this tree (server half already implemented and dirty, as the orchestrator left it):

```
python scripts/check_ui_rules.py
  emoji 0 | inline_css 283 (baseline 300) | important_css 64 (=) | patch_tags 262 (267)
  raw_hex_css 48 (79) | cyrillic_html 0 | window_globals 512 (516) | main_js_lines 11756 (12306)
  OK: no UI debt regression.

python scripts/check_i18n.py
  OK: no new untranslated strings (legacy baseline: 0).

python scripts/check_agent_roster.py
  agent roster: clean (8 agents, 7 subagents)

npm run typecheck:features
  tsc --noEmit -p tsconfig.features.json → clean (no output)

py -3.13 -m pytest -q tests/test_shell_contract.py tests/test_ui_rules.py \
    tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_behavior_api.py
  145 passed in 7.57s

py -3.13 -m pytest -q tests/test_behavior_review.py tests/test_behavior_source.py
  29 passed in 1.91s
```

`main_js_lines` 11756 ≤ 11784 (preflight), `window_globals` 512 ≤ 513, ids 537 / unique actions 153 unchanged (pinned test green), `cyrillic_html` 0, `raw_hex_css` fell.

Not run by me, by instruction: the full suite, `pytest` of the whole `test_behavior*` set, the visual/e2e checks, `scripts/behavior_eval.py`, and anything on `:8010` beyond a read-only `GET /api/projects/1/behavior/summary` used to confirm the instance predates the backend half (it still answers the S2 body: no `engine`, `model` with only `exists`).

## Acceptance

1. Project-31 refusal — server-owned; my half renders it: `err.detail` (translated `error.mlNotEnoughClassSamples`) + `walk: 1 (нужно ≥ 5 на класс)` read from the summary. **pass (UI side)** / server assert is the backend report's.
2. Synthetic success — server-owned; my half renders `n`, OOF F1 and the rules baseline and switches success ↔ warning on `promoted`. **pass (UI side)**.
3. Legacy `.pkl` never predicts — server-owned; the panel shows the `legacy_artifact` reason in words when `model.stale` is true. **pass (UI side)**.
4. Recompute runs only the behaviour stage — server-owned; my half sends `{mode}` only and polls the shipped status endpoint. **pass (UI side)**.
5. Panel shows model status, engine choice, recompute button, progress, RU/EN, both themes, keyboard — **implemented**: four model states, native `<select>` (auto/rules/ml), two buttons, `role="status"` progress line, states in words, tokens only, real buttons + native select (Tab/Enter/Space), `:focus-visible` from the shipped ring. Dark theme uses only semantic tokens that already have dark values. Browser proof is acceptance 8 (orchestrator).
6. Inspector button no longer answers silently — **implemented**: `showChoice` with "Только пустые" / "Перезаписать N" / cancel when ≥1 box already has a behaviour, then the shipped applied/skipped result; the pose-stage call never asks.
7. Counters/i18n — **pass**: see Evidence.
8. Browser check on `:8010` (both themes, 1280/1440/1920, RU/EN, keyboard, reduced motion, console) — **not run by me** (brief: the orchestrator owns it; children do not start/restart `:8010` or run visual checks).
9. No golden contract touched, no new dependency: only the six UI paths changed; `git status` shows no edit under `services/**` by me, `models.py`/`schemas.py`/`app.py` untouched.
10. Design system documented in the same change — `docs/design/DESIGN.md` §Behaviour block updated.

## Skills used

`impeccable` — took the Operate-mode discipline for a settings surface: restraint over expression, a known pattern (native select) over a bespoke one, states carried by words with colour as a secondary marker only, and density at the existing 11–13px/token scale. I did not run the skill's `context` launcher or its screenshot step: this lane is forbidden to run visual checks and the visual world is already pinned by `docs/design/DESIGN.md`, so nothing new was invented.

## HIG check

- Glass is the functional layer → the block stays on `--surface-1`/`--fill-1`/`--separator`; no glass, no card-in-card, no gradient.
- Motion explains a change or does not happen → zero transitions/animations added; the progress line is text, so `prefers-reduced-motion` needs no branch and gets the same complete state.
- Contrast checked, not eyeballed → only `--text-primary` / `--text-secondary` ink (both AA on the settings surface in light and dark); `--warning`/`--success`/`--danger` are borders on the existing status plate, never the ink of a sentence.
- Never colour alone → "Модель не обучена" / "Активна: OOF F1 …" / "Не активна: правила точнее" / "Устарела: <reason>" / "Разметка изменилась после обучения" are the state; the classes only shift ink weight.
- Nothing auto-dismisses on a timer → the recompute итог and the model line are persistent text; no new toast, no spinner, no autoplay.
- Every gesture has an on-screen and a keyboard equivalent → the recompute choice is a dialog with real buttons (Escape = cancel), the recompute actions are buttons, the engine is a native control.
- Loading finishes before it is noticed → the counts line keeps its shipped "Загрузка…" and the model host hides while empty (`:empty`), so no skeleton lies about contents; progress is the server's own percentage.
- One modal at a time, never nested, explicit close, focus returns to the opener → the `showChoice` and `showConfirm` dialogs are the shipped single-stack ones; the settings modal stays the only surface, and the recompute poll never opens anything.
- Precision → the итог is the server's own sentence, verbatim; no number is recomputed or invented in JS.

## Deviations from the brief

1. **`_autoDetectBehavior` kept its exact zero-argument header.** `tests/test_shell_contract.py` (frozen for this stage) locates the guard by the literal string `function _autoDetectBehavior()`; a parameter broke it. So "does it ask?" lives in `_autoDetectBehavior()` and the silent pose path is a second named entry point, `_autoDetectBehaviorQuiet()`, which `_autoSkeletonPose` calls. Same behaviour as the brief describes, one extra private function in `main.js`.
2. **A dedicated `[data-behavior-part="progress"]` line** instead of reusing the shipped `[data-behavior-part="status"]`. The brief says "show progress/message in the status line"; reusing the one status line would make a running recompute overwrite the calibration/result line and would double-announce with the model line. Both are `role="status"`.
3. **`POLL_IDLE_GRACE`/`POLL_ERROR_LIMIT`** exist so an idle snapshot is not believed before the worker starts and a dead status endpoint stops the timer instead of polling forever. Not named in the brief; no contract change.
4. **`object_class` mismatch warning retired**: the legacy `_refreshClassifierMeta` printed it from `classifier_meta.object_class`; the S3 frontend contract builds the model line from `summary.model`, which carries no `object_class`. Recorded under Deferred rather than re-deriving a shape.

## Contract consumed — open edges (for the record)

- `summary.engine.effective` and `model.version` are read but not rendered: the model line already says which engine answers and `promoted`/`stale` carry more than the version number. Nothing depends on them.
- `train_classifier`'s `classes`, `manual_only`, `path` are ignored by the UI (the labelled counts above already say how much data went in).

## Deferred

- **No new UI regression test in this change**: `tests/**` is frozen for the UI half by the brief ("must show an empty `git diff`") and the stage's test files are the server's. The behaviours a test should pin, for whoever owns the next test change: "the inspector's behaviour button asks when a box already has a behaviour", "the pose-stage call never asks", "the model line renders four distinct sentences", "the recompute poll stops on a closed settings modal".
- **Object-class mismatch**: the model line cannot warn that the artifact was trained on a different project class, because `summary.model` has no `object_class`. If S4 wants it back, `summary.model` (or `classifier_meta` fetched by the panel) must carry it — recorded, not invented.
- **`scripts/behavior_eval.py --engine ml`** still says "not available in this stage (S3)" (out of scope by the brief; deferred item for S4).
- **Terminal recompute итог is the pipeline log line**, as decided by the orchestrator (#7); there is no per-stage updated/skipped counter in `/pipeline/status` and none was added on the client.

## Blocked on the other half

none — the panel consumes exactly the documented payloads. Two behaviours are `not verifiable` from my lane and need the orchestrator's restart of `:8010` on the implemented tree: (a) the live `engine`/`model` keys of the summary, (b) the recompute progress/log text. The current `:8010` still answers the S2 summary body, which the panel renders as "model not trained, engine auto" without throwing.

## Open questions

none blocking. One for the orchestrator: whether acceptance 8's visual pass should also capture the model line in its `stale` and `outdated` states — the demo `models/behavior_clf_project_31.pkl` in the repo is the natural `legacy_artifact` control, but it is gitignored and the demo instance's `DATA_ROOT` is `%TEMP%`, so it needs seeding deliberately.

## Next-step risk

The recompute poll trusts a terminal snapshot after 5 idle ticks; if the pipeline worker were slow to flip its state on a heavily loaded host, the block could print the previous run's итог — the timestamp-free `/pipeline/status` payload gives no better signal without touching `pipeline_service.py`, which is frozen.
