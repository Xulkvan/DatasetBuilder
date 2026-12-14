# Fix round 1 — behavior-v2 S3 (ML v2: artifact, CV, gate, recompute, model status)

- **Run:** `2026-12-13-behavior-v2-s3`
- **Round:** 1 (after `security-1.md` FAIL and `visual-audit-1.md` FAIL)
- **Scope:** brief `## Decisions I made` 13 + 14 (widen `## Ownership` to
  `services/project_service.py`, `js/features/behavior-panel.js`, `style.css`, `i18n.js`,
  `docs/design/DESIGN.md`, `tests/test_behavior_model.py`).
- **Date:** 2026-12-14
- **Tree-SHA256:** `sha256:6a8f484e9633d45e97a564ad22fff164da25864593997e6a090a8b2d92d00357`
  (`py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`,
  computed on this tree before this file was written; `docs/agents/runs/**` is excluded, so this file
  does not move the hash).

## Status

**done** — 8 findings closed, 1 deferred (the brief's decision 13 deferral), 0 rejected. One finding
was right about the defect and wrong about one of its two evidence clauses (see the DESIGN.md row).

## Findings

| # | Finding | Status | Where |
|---|---|---|---|
| S-P1 | recreated project inherits the deleted project's engine word and ML artifact | **closed** | `services/project_service.py:60-127` |
| S-P2 | one training request holds a worker ~3 min at the 10 000-sample ceiling | **closed** | `services/behavior_model.py` (`_train_locked`), `services/behavior_service.py::count_trainable_labels` |
| S-P3 | concurrent trainings can publish a `.pkl` and `.meta.json` of two fits | **closed** | `services/behavior_model.py` (`_project_training_lock`, `_inspect_files`) |
| S-P3 | sample ceiling checked after the whole label set is read; read models are O(all labels) | **deferred** | brief decision 13 |
| V-P1 | engine switch keeps a stale visible value after a refusal and after a re-open | **closed** | `js/features/behavior-panel.js` |
| V-P2 | block rhythm is 28 px, not the 8 px gap | **closed** | `style.css:3829-3838` |
| V-P3 | итог line mixes locales | **closed** | `js/features/behavior-panel.js`, `i18n.js` |
| V-P3 | `DESIGN.md` documents the new classes with one gap | **closed** | `docs/design/DESIGN.md:459-460`, `476-483` |
| V-P3 | the "running" progress variant was never visible / итог delayed up to 7.5 s | **closed** | `js/features/behavior-panel.js::startPolling` |

### S-P1 — closed

`_purge_projects` now deletes the `settings` row `behavior_engine_<id>` in the same transaction as the
`BehaviorCalibration` row (DB first), and after the commit, best effort, drops the in-process handle
(`behavior_model.invalidate_model_cache(pid)`) and removes
`models/behavior/behavior_clf_project_<id>_v2.pkl`, `…_v2.meta.json`, the legacy
`models/behavior_clf_project_<id>.pkl` and its `.meta.json`. The engine cache is already dropped by
`invalidate_thresholds_cache(pid)` (it calls `invalidate_engine_cache`), which the purge already ran.
Deletion uses `_remove_file_safe`, the house helper that refuses paths outside `DATA_ROOT`
(`MODEL_DIR` is `<DATA_ROOT>/models`, so the artifacts are inside it).

Regression: `tests/test_behavior_model.py::test_purge_projects_removes_the_engine_word_and_the_artifact`
— train (promoted) → `engine=ml` → purge → the `settings` row is gone, both files are gone,
`load_model` is `None`; a project recreated on the freed id (explicit id, so the test does not depend
on SQLite's rowid reuse order) answers `engine {"configured":"auto","effective":"rules"}` and
`model.exists is False`. Verified by the test run below.

### S-P2 — closed (with the measured numbers the brief asks for)

Three changes:

1. OOF prediction is per fold, not per row: `fold.predict([matrix[index] for index in test_index])`
   instead of 9 999 single-row calls (`services/behavior_model.py`, the loop in `_train_locked`).
2. The ceiling is refused **before** the measurement pass: `behavior_service.count_trainable_labels`
   is a `COUNT(*)` over `behavior IS NOT NULL AND behavior_source IN (NULL,'manual')` and
   `_train_locked` refuses `> BEHAVIOR_ML_MAX_SAMPLES` on it. It is an upper bound (the "has a visible
   keypoint" filter needs the rows), so a project is only refused early when even the bound is over
   the ceiling; the exact `len(trainable)` check stays in front of the fit.
3. `train()` runs the whole read → fit → save under one per-project `threading.Lock`.

`BEHAVIOR_ML_MAX_SAMPLES` is **not** lowered (decision 13: 10 000 is the plan's number).

Measured at the ceiling (synthetic 9 999-label / 5-group project, throwaway `DATA_ROOT`, SQLite,
`behavior_model.train` directly, `py -3.13`, this host):

| Tree | Wall time |
|---|---|
| before (per-row `fold.predict([row])`, as audited) | **127.4 s** |
| after (fold batch + count-first + lock) | **6.2 s** (measured twice) |

The audit measured 171.5 s through HTTP on its host for the same shape; the difference to 127.4 s here
is the host. After the fix the fit is 6 fits + one final fit ≈ 6 s, i.e. the plan's "seconds, never
minutes" premise now holds at the ceiling.

Regression: `test_ceiling_is_refused_before_any_measurement` (ceiling 5 on a 30-label project →
400 `mlTooManySamples` with `n_samples: 30` **and** `_labelled_samples` never called) and
`test_fold_batch_oof_equals_the_per_row_loop` (the fold-batch OOF labels produce the meta's `confusion`
and `oof_accuracy` exactly and its `oof_macro_f1` to the 4-decimal rounding).

### S-P3 (concurrent publish) — closed

`_project_training_lock(project_id)` serialises read → fit → save per project, so the two
`os.replace` calls cannot interleave with another fit of the same project. `_inspect_files` is the
second half: after unpickling it compares the model's `classes_` with `meta["classes"]`
(order-insensitive, string-normalised) and reports `("stale", "unreadable", …)` on a mismatch — a pair
from two different fits cannot answer, and `classifier_report` says why.

Regressions: `test_train_holds_the_project_lock_while_fitting` (the lock is per project and every
`fit` runs with it held — proven structurally, not by a flaky thread race) and
`test_artifact_whose_classes_disagree_with_its_meta_is_unreadable` (a real `["eat","stand","lie"]`
pipeline beside a meta rewritten to `["eat","stand"]` → `stale`, `reason: "unreadable"`,
`promoted: false`, prediction `source: "rules"`).

### S-P3 (O(all labels) read models) — deferred

Deferred by the brief's decision 13 ("the code audit passed the stage and none of them is a P0/P1";
the read-model cost is the same class of item). Not touched. The ceiling half of the same finding is
closed above.

### V-P1 — closed

`renderEngine` and the 409 restore now write through `syncEngineSelect(select, word)`: it sets
`select.value`, then dispatches a non-bubbling `change` with a `syncingEngine` re-entrancy guard set,
so the shipped `.custom-select` wrapper's own `change` listener refreshes its trigger text and the
`aria-selected` option, while this module's `change` listener returns instead of re-POSTing the word
(decision 13: the wrapper uses its own listener, never a bare dispatch). `js/components/custom-select.js`
is **not** modified. `renderEngine` always syncs (not only when the value differs), so a reload of a
project stored on `rules` also repaints the trigger.

No DOM test exists for this module, so the proof is code + the manual check the re-audit must run:

1. Settings → Поведение, project 1 (no model): the combobox reads "Авто".
2. Choose "Модель": the alert "Нет обученной модели" appears and the combobox must read **"Авто"**
   (not "Модель"); `document.querySelector('[data-behavior-part="engine"]').value === "auto"`;
   `GET /behavior/summary` → `{"configured":"auto","effective":"rules"}`; the listbox marks `auto`
   `aria-selected="true"`.
3. Project with a promoted model: set "Правила", reload the page — the combobox must read **"Правила"**
   (the stale-trigger repro from the audit), and it must stay "Правила" after closing and reopening
   the settings modal.
4. Keyboard: Enter on the combobox, ArrowDown, Enter on another word — trigger text follows, exactly
   one `POST /behavior/engine`.

### V-P2 — closed

`style.css` after `.c-behavior { gap: var(--space-2) }` (the block's paragraphs are `.c-behavior__counts`,
`__weak`, `__model-line`, `__progress`, `__status`):

```css
.modal .c-behavior .c-behavior__counts,
.modal .c-behavior .c-behavior__weak,
.modal .c-behavior .c-behavior__model-line,
.modal .c-behavior .c-behavior__progress,
.modal .c-behavior .c-behavior__status { margin: 0; }
```

`.modal p` is (0,1,1); each selector above is (0,3,0), so the component's `margin: 0` wins and the
block returns to the 8 px gap / 4 px `--space-1` between model lines. `.form-hint` is not listed and
keeps its shipped margin. No `!important`, no raw hex, no new id.

### V-P3 (mixed-locale итог) — closed

`stageCounts(snapshot)` scans the pipeline log for the behaviour stage's own counts and
`behaviorResultLine` renders them through `t()`: `behavior.recompute.stageDone {applied, skipped}`
(RU `Установлено: N · пропущено: M` / EN `Applied: N · skipped: M`) and `stageApplied {applied}` when
the line carries only the applied count. When no count can be read (skipped stage, stopped run, error)
the pipeline's line is printed verbatim — never a fabricated number (decision 13 supersedes decision 7
partially). The words are matched with `\u` escapes because `scripts/check_i18n.py` fails any Cyrillic
literal in `js/**` that is not inside `t()`; the parser is documented as a parser for the server string.

New keys, RU and EN together (`i18n.js`): `behavior.recompute.stageDone`,
`behavior.recompute.stageApplied`. `tests/test_i18n_contract.py` is green.

**Re-audit must verify in the browser:** a recompute on a project with frames now reads
`Пересчёт завершён · Установлено: N · пропущено: M` in RU and `Recompute finished · Applied: N · skipped: M`
in EN (no "Stage 4/4: behavior → done"); the empty-project case still prints the verbatim
`Stage 4/4: behavior → skipped`.

### V-P3 (DESIGN.md gap) — closed, with one evidence note

The defect the finding names is real and fixed: `docs/design/DESIGN.md:459-460` called
`#projectClassifierStatus` "the `__model` host"; it is the `__classifier` child inside
`.c-behavior__model`, and the design doc now says exactly that. The recompute bullet (476-483) was
also updated to the localised итог + verbatim fallback and the "first poll immediately after POST".

Evidence note, not a rejection: the finding's first clause ("It does not name `.c-behavior__classifier`")
was already false on this tree — the class is listed at `docs/design/DESIGN.md:449`
(`__actions`, `__classifier`, `__status`). No code change was needed for that half.

### V-P3 (poll latency / running variant) — closed

`startPolling` already polled once immediately after the POST (`tick()` at the end of
`startPolling`), but the `POLL_IDLE_GRACE` branch then waited up to 5 × 1.5 s before believing a
terminal status, which is the ~4.5 s delay the audit measured. `services.pipeline_service.start_pipeline`
publishes `status="running"` under `PIPELINE_LOCK` **before** the endpoint returns 200, so a terminal
status read after the POST belongs to this run. The grace and its constant are removed; the first tick
writes the итог as soon as the stage is done. The "running" variant itself is not fakeable on
3-frame/36-frame demo data (the stage finishes between polls) — `not verifiable` remains for the
percentage text, as before.

## Rejected

None.

## Files changed (this round)

| Path | Change |
|---|---|
| `services/project_service.py` | purge deletes `behavior_engine_<id>`, drops the model cache, removes the v2 + legacy artifact after the commit |
| `services/behavior_service.py` | new `count_trainable_labels` (ceiling check before the measurement pass) |
| `services/behavior_model.py` | fold-batch OOF, per-project training lock, count-first refusal, `classes_` vs `meta["classes"]` gate |
| `js/features/behavior-panel.js` | `syncEngineSelect` + `syncingEngine` guard, parse + localised итог, idle grace removed |
| `style.css` | block-scoped `margin: 0` for the paragraphs of `.c-behavior` |
| `i18n.js` | `behavior.recompute.stageDone`, `behavior.recompute.stageApplied` (RU + EN) |
| `docs/design/DESIGN.md` | `__classifier` host sentence, recompute итог and first-poll description |
| `tests/test_behavior_model.py` | 5 new regression tests (see below) |

No frozen path was edited: `js/components/custom-select.js`, `js/api.js`, `services/pipeline_service.py`,
`models.py`, `schemas.py`, `app.py`, `docs/adr/**` and `tests/test_shell_contract.py` are untouched
(`git status` shows only the stage's own files plus the ones above).

## Verification

```
py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
  → 39 passed in 31.31s            (34 before this round; +5 new tests)

py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py \
    tests/test_behavior_api.py tests/test_behavior_source.py tests/test_behavior_calibration.py \
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py \
    tests/test_i18n_contract.py
  → 213 passed in 35.13s

py -3.13 -m pytest -q tests/test_purge_projects.py tests/test_purge_full.py \
    tests/test_orphan_keypoints.py tests/test_backend_integrity.py \
    tests/test_keypoint_schema_history.py tests/test_behavior_review.py tests/test_behavior.py \
    tests/test_behavior_bbox.py tests/test_behavior_rules.py tests/test_behavior_rules_project31.py \
    tests/test_keypoint_canonical.py
  → 132 passed, 1 skipped in 13.34s   (skip: symlink unavailable on Windows, pre-existing)

py -3.13 -m ruff check .
  → All checks passed!

python scripts/check_ui_rules.py
  → OK: no UI debt regression.
    emoji 0 | inline_css 283 | important_css 64 | patch_tags 262 | raw_hex_css 48 |
    cyrillic_html 0 | window_globals 512 | main_js_lines 11756 (hard max 12306)
    (no counter moved up; `main_js_lines` unchanged at 11756, `js/main.js` was not edited this round)

python scripts/check_i18n.py
  → OK: no new untranslated strings (legacy baseline: 0).

npm run typecheck:features
  → tsc --noEmit -p tsconfig.features.json — no output, exit 0

py -3.13 "…\Temp\opencode\s3_ceiling_time.py"   (9999 labels, 5 groups, throwaway DATA_ROOT)
  before → train: 127.4s trained=True n=9999 promoted=False oof_f1=1.0 rules_f1=1.0
  after  → train: 6.2s  trained=True n=9999 promoted=False oof_f1=1.0 rules_f1=1.0

py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
  → sha256:6a8f484e9633d45e97a564ad22fff164da25864593997e6a090a8b2d92d00357
```

`scripts/check_ui_rules.py --write-baseline` was **not** run. No server on `:8010` or `:8000` was
started, restarted, stopped or probed. No commit, stash, rebase or reset was made.

## New tests added (`tests/test_behavior_model.py`)

- `test_purge_projects_removes_the_engine_word_and_the_artifact` — delete → reuse → auto/rules,
  `model.exists false`, artifact gone, settings row gone (S-P1).
- `test_fold_batch_oof_equals_the_per_row_loop` — vectorised OOF == per-row loop (S-P2).
- `test_ceiling_is_refused_before_any_measurement` — 400 on the count, `_labelled_samples` untouched (S-P2).
- `test_train_holds_the_project_lock_while_fitting` — every fit runs under the per-project lock (S-P3).
- `test_artifact_whose_classes_disagree_with_its_meta_is_unreadable` — mixed pair is `stale`/`unreadable`,
  prediction falls to the rules (S-P3).

## What the re-audit must look at

1. **Engine switch (V-P1), browser, `:8010`:** the four steps in the V-P1 section above, both themes,
   RU + EN, keyboard path, screenshot of the refused `ml` (trigger must read "Авто" above the alert)
   and of a reload on a `rules` project (trigger "Правила").
2. **Rhythm (V-P2):** computed `margin-bottom` of `__counts`, `__weak`, `__model-line`, `__progress`,
   `__status` is `0px`; block-to-block gap 8 px; model lines 4 px apart; `.form-hint` unchanged.
3. **Итог (V-P3):** RU and EN lines after `empty` and `all` recomputes; the skipped case verbatim; the
   counts equal the frames the stage actually changed.
4. **Poll (V-P3):** the итог appears on the first status read after the POST (no 7.5 s wait on a
   3-frame project), one timer, no tick after close/locale switch.
5. **Purge over HTTP (S-P1):** delete → recreate on the same id → `summary` auto/rules,
   `model.exists false`, `classifier_meta` `{"exists": false}`, no artifact on disk, no settings row.
6. **Mixed pair (S-P3):** a `.pkl` beside a meta with a different `classes` list → `classifier_meta`
   `stale: true, reason: "unreadable"`, prediction rules.
7. **Cost (S-P2):** the ceiling fit is seconds, not minutes; a refusal above the ceiling returns
   without reading labels (count first).

## Known residuals / new risk introduced

- The ceiling pre-check is an **upper bound** (counted labels, not measured visible samples): a project
  with more than 10 000 trainable/unsourced labels but ≤ 10 000 measurable ones would be refused on the
  bound. Documented in `count_trainable_labels`; the exact check still runs first in front of the fit,
  and no project of this run can reach that state.
- The per-project lock makes a second training of the *same* project wait instead of failing fast; it
  does not cap work across different projects (still bounded by the ceiling and the 6 s fit).
- Multi-process deployments keep the old caveat (the lock and the caches are per process); ADR-0008
  already treats multiworker as out of scope.
- `_TRAIN_LOCKS` retains one idle lock per project that has trained in the process (bounded by the
  project count; same class of note as `_LOAD_CACHE`).
