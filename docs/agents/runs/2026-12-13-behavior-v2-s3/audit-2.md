# Audit 2 — 2026-12-13-behavior-v2-s3 (Behavior v2, S3), code audit after the round-1 fix

- **Auditor:** code-auditor (subagent), round 2
- **Audited change:** the working tree on base `42dd376` (13 modified paths + `services/behavior_model.py`,
  `tests/test_behavior_model.py`, `tests/test_behavior_recompute.py` untracked) — i.e. the round-1 tree plus the
  fix described in `fix-1.md`
- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s3/brief.md`, incl. `## Decisions I made` 13 and 14 and the
  widened `## Ownership` (`services/project_service.py` is now in scope)
- **Inputs treated as claims and independently re-verified:** `fix-1.md`, `implement-backend.md`,
  `implement-frontend.md`, `security-1.md`, `visual-audit-1.md`, my own `audit-1.md`
- **Interpreter:** `py -3.13` (3.13.1) for pytest/ruff/the app and for the benchmarks; `python` only for the three
  dependency-free guardrail scripts

## Verdict

`PASS WITH NOTES`

No `P0`, no `P1`, no `P2`. All eight fix-round items are closed on the tree and each of the five new regression
tests can fail (proven by six mutations in a scratch copy). Three `P3` notes: one test-strength gap on the purge's
cache half, one refusal-number semantics note that decision 13 authorised, and the known pre-existing
`tests/test_shell_release_contract.py` CRLF failure that is unchanged and still not this stage's.

## Tree-SHA256

`sha256:6a8f484e9633d45e97a564ad22fff164da25864593997e6a090a8b2d92d00357`

Recomputed by me with `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude
docs/behavior-v2-plan.md` before this file was written; it equals the orchestrator's pre-audit value and the fixer's
value. `docs/agents/runs/**` is excluded, so this report does not move the hash.

## Acceptance re-check

**Round-1 findings closure (mine, security's, visual's).** Codes: `closed` = defect gone and pinned by evidence I
saw; `deferred` = explicitly deferred by brief decision 13, unchanged; `pre-existing` = not caused by this stage.

| From | Finding | Status | Evidence I saw |
|---|---|---|---|
| audit-1 | P3 `_engine_decision` says `effective:"rules"` for a stored `ml` whose artifact vanished (brief wording) | **deferred** | decision 13 defers the code-audit P3s; `services/behavior_service.py:513-528` still returns `("ml","rules",None)`; no test covers the pair. Unchanged, no regression |
| audit-1 | P3 misleading comment in `tests/test_behavior_recompute.py:241-242` ("recompute is stubbed") | **deferred** | Comment still there at 241-242; the admin branch still posts only `/behavior/engine` |
| audit-1 | P3 `test_old_artifact_is_stale` writes `b"stub"`, proves "never unpickled" indirectly | **deferred** | `tests/test_behavior_model.py:469-495` unchanged; the load-bearing assert is still `reason == "legacy_artifact"` |
| audit-1 | P3 pre-existing `test_shell_release_contract` manifest-vs-pin failure | **pre-existing** | Full fast suite red only there (see Checks); file unmodified (`git status` clean for it); failure reproduces at `42dd376` |
| security-1 | P1 recreated project inherits the deleted project's engine word and ML artifact | **closed** | `services/project_service.py:63-69` deletes `behavior_engine_<id>` before `db.commit()` (line 100); `:108-127` removes `…_v2.pkl`, `…_v2.meta.json`, legacy `.pkl` + `.meta.json` after the commit via `_remove_file_safe`, and drops `behavior_model.invalidate_model_cache`; `invalidate_thresholds_cache` now drops the engine cache (`behavior_service.py:211`). Regression test `tests/test_behavior_model.py:697` (delete → recreate → `auto`/`rules`, `model.exists false`). My mutations: removing the `Setting` delete fails it (`1 = count()`); removing `_remove_file_safe(_path)` fails it (`behavior_clf_project_1_v2.pkl` exists). See P3-1 for the one half the test does not pin |
| security-1 | P2 one training request holds a worker ~3 min at the 10 000-sample ceiling | **closed** | Fold-batch OOF at `behavior_model.py:533-544`; count-first refusal at `:483-486`; my own benchmark (`py -3.13`, 9 999 labels / 3 classes / 5 groups, throwaway DATA_ROOT): **TRAIN 6.11 s**, `trained=True n=9999 oof_f1=1.0 rules_f1=1.0`, `count_trainable_labels = 9999` — seconds, matching the fixer's 6.2 s. `BEHAVIOR_ML_MAX_SAMPLES` stays 10 000. Mutation: deleting the count-first block fails `test_ceiling_is_refused_before_any_measurement` (`assert [1] == []`) |
| security-1 | P3 two concurrent fits can publish a `.pkl` and `.meta.json` of different fits | **closed** | `train()` wraps read→fit→save in `_project_training_lock` (`behavior_model.py:473`); `_inspect_files` rejects `model.classes_ != meta["classes"]` (`:269-276`, sorted, string-normalised). Mutations: removing the lock wrapper fails `test_train_holds_the_project_lock_while_fitting` (`all([False…])`); removing the classes gate fails `test_artifact_whose_classes_disagree_with_its_meta_is_unreadable` (`ModelHandle … is None`). Live: project 4's real pair still loads under the new gate (`stale:false, promoted:true`) |
| security-1 | P3 ceiling checked after the whole label set is read; read models O(all labels) | **half closed / deferred** | The ceiling half is closed (above). The O(all labels) read-model cost is deferred by decision 13; untouched |
| visual-1 | P1 engine switch keeps a stale visible value after a refusal and after a re-open | **closed in code; render owned by the visual round** | `syncEngineSelect` (`js/features/behavior-panel.js:470-479`) sets `select.value`, then dispatches a **non-bubbling** `change` with `syncingEngine` set; the shipped wrapper listens on the select (`js/components/custom-select.js:291 select.addEventListener('change', updateTriggerLabel)`) and repaints the trigger/`aria-selected`; the panel's own listener returns while the flag is set (`:1004`), so no re-POST. Called from `renderEngine` (`:494`) and the 409 restore (`:921`). `js/components/custom-select.js` is untouched (empty frozen diff). The four browser steps in `fix-1.md` are still `not verifiable by code audit` — `visual-auditor` owns them |
| visual-1 | P2 block rhythm is 28 px, not the 8 px gap | **closed in CSS; computed value owned by the visual round** | `style.css:3829-3838`: `.modal .c-behavior .c-behavior__{counts,weak,model-line,progress,status} { margin: 0 }` = (0,3,0), which out-specifies `.modal p { margin: 0 0 20px }` = (0,1,1); `.form-hint` not listed. No `!important`, no raw hex (`important_css 64`, `raw_hex_css 48` unchanged) |
| visual-1 | P3 the итог line mixes locales | **closed in code; render owned by the visual round** | `stageCounts` (`:606-627`) parses the frozen server line; I verified the frozen string contains `установлено`/`пропущено` (`services/pipeline_service.py:380`, matched codepoint-wise) and both regexes match its `%d`s. Rendering goes through the new keys `behavior.recompute.stageDone`/`stageApplied`, RU **and** EN present; unparsable → `behaviorStageLine` verbatim (`:638-647`), never a fabricated number |
| visual-1 | P3 `DESIGN.md` documents the new classes with one gap | **closed** | `docs/design/DESIGN.md:460` now names `#projectClassifierStatus` as the `__classifier` element inside `.c-behavior__model` with one writer; `__classifier` was already listed at `:449` (the finding's first clause was already false); `:476-483` documents the localised итог + verbatim fallback and the immediate first poll. Markup matches (`index.html:1049-1052`) |
| visual-1 | P3 "running" progress variant never visible / итог delayed up to ~7.5 s | **closed in code; latency owned by the visual round** | `startPolling` calls `tick()` immediately (`js/features/behavior-panel.js:718`) and the `POLL_IDLE_GRACE` branch/constant are gone (no reference anywhere). Freshly verified in the frozen service: `start_pipeline` publishes `status="running"` and clears `log` under `PIPELINE_LOCK` **before** returning (`services/pipeline_service.py:470-477`), so a terminal status read after the POST belongs to this run. The percentage text stays `not verifiable` on this demo data |

**Per-bullet acceptance on this tree** (operative precision of the brief's `## Acceptance`):

| # | Bullet | Verdict | Evidence I saw |
|---|---|---|---|
| 1 | Project 31: 400, `missing == {"walk":1}`, `min_per_class == 5`, nothing written | **pass** | Live on `:8010` (project 1 = the 24-frame fixture): `curl -X POST /api/projects/1/behavior/train_classifier` → `HTTP 400 {"detail":{"key":"error.mlNotEnoughClassSamples","fallback":"Every example…"…"missing":{"walk":1},"min_per_class":5}}`; `%TEMP%\pdb-baseline\models\behavior` still holds only project 4's pair, no `.part` file. `test_train_refuses_without_min_per_class` passes. The new count-first pre-check does not change this answer (24 ≤ ceiling) |
| 2 | Synthetic success: 200, `_v2.pkl` + `_v2.meta.json`, `feature_schema_version 1`, `model_version 2`, `feature_names == feature_names()`, metrics, `promoted` == gate | **pass** | `test_train_succeeds_on_synthetic`, both `test_promotion_gate_*` pass; live `GET /api/projects/4/behavior/classifier_meta` shows the 14 plan §3.6 keys, `model_version 2`, `feature_schema_version 1`, the 15 `feature_names` == `behavior_geometry.feature_names()`, `metrics` incl. `confusion`/`per_class`, `promoted:true` with `oof 1.0` vs `rules 0.8333` (gate: 1.0 ≥ 0.8333+0.05) |
| 3 | Legacy `.pkl` never predicts: `exists/stale/legacy_artifact`, prediction rules under `auto` | **pass** | `test_old_artifact_is_stale` passes; `_inspect_files` returns `("stale","legacy_artifact")` before any `open()` of the legacy path (`behavior_model.py:231-234`), `_unpickle` only for the `_v2` path. Frozen (`services/behavior_service.py` has no `_clf_path`/pickle loader any more) |
| 4 | Schema/version gate: `999` / `model_version 1` not loaded, matching reason, prediction rules | **pass** | `test_schema_or_version_mismatch_is_stale[…feature_schema_version-999-…]` and `[…model_version-1-…]`, `test_missing_meta_is_stale`, `test_unreadable_artifact_is_a_report_not_an_error` pass; the new `classes_` check sits behind the same gates |
| 5 | Grouped CV has no leakage, proven by intercepting the split | **pass** | `test_grouped_cv_has_no_leakage` passes; `_grouped_split` untouched by the fix (round-1 mutation `GroupKFold → KFold` failed it) |
| 6 | Engine selection exclusive; `ml` without a model → 409, stored word unchanged | **pass** | `test_promoted_model_is_used_and_rules_engine_ignores_it`, `test_engine_ml_without_a_model_answers_ml_unavailable`, `test_low_confidence_falls_back_to_rules`, `test_engine_switch_is_stored_and_validated` pass. Live: `POST /behavior/engine {"engine":"ml"}` → `HTTP 409 {"key":"error.mlUnavailable"}`; `{"engine":"loud"}` → `HTTP 400 {"key":"error.badEngine"}`; `GET summary` afterwards still `{"configured":"auto","effective":"rules"}, model.exists false`. Project 4 (`auto` + promoted) reports `effective:"ml"` |
| 7 | Recompute runs only the behaviour stage; `add`/`replace`; 409 busy; `behavior_source` written | **pass** | `tests/test_behavior_recompute.py` unchanged and green: `test_recompute_starts_only_behavior_stage` pins `{"autolabel":False,"pose":False,"track":False,"behavior":True}` with `add`/`replace`, `test_unknown_mode_clamps_to_empty`, `test_a_running_pipeline_is_a_conflict`, `test_recompute_sets_source` (stored source ∈ {heuristic, classifier}). Router body read again (`routers/behavior.py:190-215`). I did not start a live pipeline (demo data belongs to the visual round) |
| 8 | Browser check on `:8010`: panel states, engine save, recompute choice/progress/итог, inspector choice, themes/widths/locales/keyboard/reduced motion | **not verifiable by code audit** | Rendering and interaction are `visual-auditor`'s. Code side re-read on this tree: four model sentences, native `<select>` with `data-i18n-aria-label`, two real buttons, `role="status"` progress/итог, `role="alert"` failures, zero transitions/animations added, numbers via shared `Intl`. Round-2 visual still owes the rendered half of V-P1/V-P2/V-P3 |
| 9 | Counters at/below preflight, `main_js_lines` does not grow, 537/153, i18n 0, typecheck, roster | **pass** | `check_ui_rules.py`: `emoji 0, inline_css 283, important_css 64, patch_tags 262, raw_hex_css 48, cyrillic_html 0, window_globals 512, main_js_lines 11756` (preflight 0/283/64/264/48/0/513/11784) — nothing above preflight, no baseline written. `index.html`: 537 ids (all unique) / 153 unique `data-action`s; `tests/test_shell_contract.py` green and unedited. `check_i18n.py` OK. `npm run typecheck:features` exit 0. `check_agent_roster.py` clean |
| 10 | `POST /behavior/recompute` → `pipeline.run`, `POST /behavior/engine` → `project.manage`, 401/403 tested | **pass** | `services/route_permissions.py:193-198` adds exactly the two rows; `test_new_write_paths_are_registered` and `test_both_writes_require_a_session_and_project_access` pass. No existing right loosened (diff adds rows only) |
| 11 | No golden contract touched: frozen paths empty diff, no dependency, no migration, letterbox untouched | **pass** | Scripted `git diff --stat 42dd376` over every frozen path in `## Ownership` plus `docs/adr/**`, `tests/fixtures/**`, `js/components/**`, `requirements*.txt` → empty. No `docs/adr/**` file exists. `requirements*` untouched. `app.py`/`models.py`/`schemas.py` untouched. Untracked files are only the stage's own three + the run folder |
| 12 | Tests rewritten, never weakened; `TestClassifierReadsCanonicalNames` keeps its meaning | **pass** | Re-read both diffs: the class still proves "a mapped dataset reaches the model as canonical evidence" (missing nose → `nan`, mapped == canonical vector, mapped → `source:"classifier", engine:"ml"`, unmapped → rules). `tests/test_behavior_review.py` keeps its meaning with a dated decision-11 comment. No `skip`/`xfail` in the four behaviour test files; the five fix-round tests are additions to an untracked file, nothing deleted |

Stop conditions checked explicitly: every frozen path empty; no `docs/adr/**`; no new dependency; no migration;
`main_js_lines` 11756 (preflight 11784, unchanged by the fix); ids/actions 537/153; no test weakened; no path
outside the widened `## Ownership` edited.

## Findings

`P3` — `tests/test_behavior_model.py:697-749` (the purge regression) — the **cache half** of the security P1 is not
pinned: the test writes and reads through paths that already invalidated `_ENGINE_CACHE`/`_LOAD_CACHE`, so deleting
the artifact removal would still be caught (verified) but deleting the two cache drops is not. I removed
`invalidate_engine_cache(project_id)` from `services/behavior_service.py:211` and ran the purge/engine/summary
selection: `4 passed`. Why it matters: the caches are the third of the three id-keyed pieces the security finding
named; the code is correct today, but a future regression there would ship silently as up to 60 s of a deleted
project's engine word (and a cached handle until the file mtime changes). What a correct fix looks like: call
`behavior_service._get_engine(project_id, db=db)` and `behavior_model.load_model(project_id)` **before**
`_purge_projects`, then assert the recreated id answers `auto`/`rules` and `load_model(...) is None`; optionally drop
`behavior_model.invalidate_model_cache(_pid)` from `services/project_service.py:118` in a scratch copy and watch that
test fail. Evidence: the two mutation runs above; `services/behavior_service.py:195-212`, `project_service.py:108-127`.

`P3` — `services/behavior_model.py:483-486` with `services/behavior_service.py:1181-1204` — the count-first ceiling
refusal reports the counted **upper bound** as `n_samples`, not `len(trainable)`. A project with > 10 000
labelled-but-not-all-measurable frames is refused with `n_samples` equal to the label count, and is refused even when
its measurable training set would fit under the ceiling. Why it matters: the contract's 400 body says `n_samples` is
the sample count, and decision 13 authorised "count the trainable labels first"; the sentence
("Too many labelled frames…") stays truthful to what was counted, but the number can overstate the fit's input by
the frame-without-keypoint share. Not reachable on this run's data (project 1: 24, the synthetic fixtures: 30);
documented in the docstring. What a correct fix looks like: keep the cheap count, but for the refusal body either
name the field `n_labelled` or add the cheap measurable filter; S4/ADR-0026 territory. Evidence: docstring at
`count_trainable_labels`, ceiling block at `_train_locked`, my mutation `test_ceiling_is_refused_before_any_measurement`
(`n_samples == 30` on a fully measurable fixture) shows the number is the bound.

`P3` — `tests/test_shell_release_contract.py:84` — **pre-existing at the base commit, not this diff**: the committed
`docs/design/apple-pro-shell/action-manifest.json` hashes to `dc311281…`, the pin is `84d2a517…`, so
`py -3.13 -m pytest -q -m "not slow and not ml"` is `1 failed, 1253 passed, 4 skipped`. Reported again only because
the orchestrator's gate cannot be green until it is reconciled; it needs an owner decision (manifest vs pin), never a
pin edit to make a test pass. Evidence: the failing assertion output below; the file is unmodified in `git status`.

## Checks I ran

```
py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
  -> sha256:6a8f484e9633d45e97a564ad22fff164da25864593997e6a090a8b2d92d00357   (twice, identical)
py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
  -> 39 passed in 40.21s            (34 at round 1; +5 fix-round tests)
py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py tests/test_behavior.py \
    tests/test_behavior_bbox.py tests/test_behavior_rules.py tests/test_behavior_calibration.py \
    tests/test_behavior_review.py tests/test_behavior_rules_project31.py tests/test_keypoint_canonical.py \
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
  -> 259 passed in 17.05s
py -3.13 -m pytest -q -m "not slow and not ml"
  -> 1 failed, 1253 passed, 4 skipped in 165.18s
     FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
            (dc311281… != 84d2a517…; pre-existing, see P3-3)
py -3.13 -m ruff check .
  -> All checks passed!
npm run typecheck:features
  -> tsc --noEmit -p tsconfig.features.json ; exit 0
python scripts/check_ui_rules.py
  -> emoji 0 | inline_css 283 | important_css 64 | patch_tags 262 | raw_hex_css 48 | cyrillic_html 0
     window_globals 512 | main_js_lines 11756 (hard max 12306)  -> OK: no UI debt regression.
python scripts/check_i18n.py
  -> OK: no new untranslated strings (legacy baseline: 0).
python scripts/check_agent_roster.py
  -> agent roster: clean (8 agents, 7 subagents)
py -3.13 scripts/behavior_eval.py --project 31 --engine rules
  -> exit 0 ; "other motion path (predict): agreement 13/23 = 0.565" (unchanged)
git diff --stat 42dd376 -- <every frozen path of ## Ownership, docs/adr, tests/fixtures, js/components,
    requirements*.txt>  -> empty
index.html scan: ids_total 537 (unique 537) | unique_data_actions 153 | data-behavior-* hooks 9
```

Independent cost measurement (my own script, scratch tree, `py -3.13`, throwaway `DATA_ROOT`, SQLite, 9 999 labels
in 3 classes / 5 animal groups through `behavior_model.train` directly):

```
fixture built in 0.7s: 9999 labels, 49995 keypoints
count_trainable_labels = 9999
TRAIN 6.11s trained=True promoted=False n=9999 oof_f1=1.0 rules_f1=1.0
```

Mutation probes for the five new tests (scratch copy at `%TEMP%\opencode\audit2-mut`, file restored after each; the
repo tree was never edited, hash unchanged):

```
remove the Setting delete from _purge_projects        -> purge test FAILS   (assert 1 == 0 on behavior_engine_1)
remove _remove_file_safe(_path) from the purge        -> purge test FAILS   (…_v2.pkl survived)
drop the last row of each fold's predict batch        -> fold-batch test FAILS (confusion differs)
remove the count-first ceiling block                  -> ceiling test FAILS  (assert [1] == [])
remove the _project_training_lock wrapper from train  -> lock test FAILS     (all([False x6]))
remove the classes_ != meta["classes"] gate           -> mixed-pair test FAILS (ModelHandle is not None)
remove invalidate_engine_cache from invalidate_thresholds_cache
                                                      -> purge/engine/summary tests ALL PASS  (see P3-1)
```

Live `:8010` (read-only plus the two refusals that write nothing; never started/stopped by me; `:8000` untouched):
`GET /api/health` → 200 `V16.1.0`; `GET /api/projects/1/behavior/summary` → 24 labelled, per_class `{eat 10, stand
13, walk 1}`, `weak_classes {"walk":1}`, `engine {"configured":"auto","effective":"rules"}`, seven-key `model` with
`exists:false`; `GET /classifier_meta` → `{"exists":false}`; `GET /thresholds` → `engine:"rules"`, six keys,
`excluded_classes:["drink"]`; `POST /train_classifier` → 400 `missing {"walk":1}`, `min_per_class 5`; `POST
/behavior/engine {"engine":"ml"}` → 409 `error.mlUnavailable`, `{"engine":"loud"}` → 400 `error.badEngine`, summary
still `auto`/`rules`; `GET /api/projects/4/behavior/{classifier_meta,summary}` → the promoted v2 pair still loads
under the new `classes_` gate, `stale:false`, `outdated:true`, `effective:"ml"`; `models/behavior/` holds only
project 4's files after the refusal.

Cross-reads, not only diffs: `behavior_model.py` in full (loader, gates, `_train_locked`, save order),
`behavior_service.py` (`count_trainable_labels` vs `_labelled_samples` filters, `_engine_decision`,
`invalidate_thresholds_cache`), `project_service.py::_purge_projects` end to end (`_remove_file_safe` refuses paths
outside `DATA_ROOT`; `MODEL_DIR` is `<DATA_ROOT>\models`), `pipeline_service.start_pipeline`/`_stage_behavior`/
`_log` (frozen; the string the panel parses and the state reset that makes the first poll safe),
`custom-select.js:291` (the wrapper's own `change` listener), `behavior-panel.js` (sync/guard, polling, итог,
`bindControls` bound once at creation, `stageCounts`), `main.js::_autoDetectBehavior`/`_autoDetectBehaviorQuiet`
(dialog only on the button path).

## Notes for the owner

1. The three deferred code-audit P3s (round 1) and the security P3 read-model cost are open by decision 13; nothing
   regressed. The single-class-training deferral (decision 12) is unchanged.
2. `_TRAIN_LOCKS` keeps one idle lock per project that has trained in this process, like `_LOAD_CACHE`; bounded by
   project count, same class of note as before.
3. The localised итог parses a **frozen** server string (`Behavior завершён: установлено N, пропущено M`); if S4
   localises the pipeline message, keep the verbatim fallback — it is the reason no number can be fabricated.
4. The 400 above the ceiling reports the counted label upper bound as `n_samples` (P3-2); decide the field's meaning
   for ADR-0026 before anyone relies on it.
5. Round-2 visual audit still owes the rendered half: engine trigger after a refused `ml` and after a reload on
   `rules`, computed 0 px paragraph margins / 8 px block gap, итог in RU and EN (+ the skipped case verbatim), and the
   first-poll latency.
