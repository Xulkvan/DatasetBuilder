# Audit 1 — 2026-12-13-behavior-v2-s3 (Behavior v2, S3), code audit

- **Auditor:** code-auditor (subagent)
- **Round:** 1
- **Base commit:** `42dd376`; the audited change is the working tree (12 modified paths + 3 new modules/tests + the run folder)
- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s3/brief.md`
- **Inputs treated as claims and re-verified:** `implement-backend.md` (incl. `## Round 2`, `## Contract touched`), `implement-frontend.md`
- **Interpreter:** `py -3.13` (3.13.1) for pytest/ruff/the app; `python` only for the three dependency-free guardrail scripts

## Verdict

`PASS WITH NOTES`

No `P0`, no `P1`, no `P2`. Three `P3` observations about the diff and one `P3` about a **pre-existing** red test
that the orchestrator's full-suite gate will hit (verified red at the base commit, not caused by this diff).

## Tree-SHA256

`sha256:91a9116bf4abbc867f1825c4891ba0a8c5395818223dc07c8ca0a7975eddda20`

Recomputed twice, before and after every check below:
`py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
— identical both times and identical to the orchestrator's pre-audit value.

## Acceptance re-check

| # | Bullet | Verdict | Evidence I saw |
|---|---|---|---|
| 1 | Project 31 refusal: 400, `missing == {"walk": 1}`, `min_per_class == 5`, nothing written | **pass** | Live on `:8010` (project 1 = the 24-frame fixture): `POST /api/projects/1/behavior/train_classifier` → `HTTP 400 {"detail":{"key":"error.mlNotEnoughClassSamples","fallback":"Every class needs enough labelled frames to be learned","missing":{"walk":1},"min_per_class":5}}`; `ls "$env:TEMP\pdb-baseline\models\behavior"` has no `behavior_clf_project_1_*` before or after. Same pinned by `test_train_refuses_without_min_per_class` (passes). |
| 2 | Synthetic success: 200, `_v2.pkl` + `_v2.meta.json`, `feature_schema_version == 1`, `model_version == 2`, `feature_names == feature_names()`, metrics present, `promoted` == gate | **pass** | `test_train_succeeds_on_synthetic` + `test_promotion_gate_*` (both outcomes) pass; `test_classifier_meta_reports_the_usable_artifact` pins `promoted == oof >= rules + gain`. Live: `GET /api/projects/4/behavior/classifier_meta` shows `model_version:2, feature_schema_version:1, feature_names:[15 names == behavior_geometry.feature_names()], promoted:true`, `oof_macro_f1 1.0` vs `rules_macro_f1 0.8333`. Meta key set is asserted exactly (14 plan §3.6 keys). |
| 3 | Legacy `.pkl` never predicts: `exists true, stale true, reason legacy_artifact`, prediction rules | **pass** | `test_old_artifact_is_stale` passes (`exists/stale/reason/promoted/version/metrics` asserted; `predict_behavior_from_keypoints(..., project_id=id)` → `source=="rules"`, `engine=="rules"`). `_inspect_files` returns `("stale","legacy_artifact")` before any `open()` of the legacy path; `_unpickle` is only reached for the `_v2` path. See P3-3 for the test's blind spot. |
| 4 | Schema/version gate: `999` / `model_version 1` not loaded, matching reason, prediction rules | **pass** | `test_schema_or_version_mismatch_is_stale[feature_schema_version-999-…]` and `[…model_version-1-…]` pass; `test_missing_meta_is_stale`, `test_unreadable_artifact_is_a_report_not_an_error` (also over HTTP: 200, not 500) pass. |
| 5 | Grouped CV no leakage, proven by intercepting the split | **pass** | `test_grouped_cv_has_no_leakage` spies on the real `_grouped_split`: 5 folds, every index tested once, every group wholly inside one fold. My mutation (swap `GroupKFold` → `KFold`) fails this test: `group animal:3 is in 2 test folds`. |
| 6 | Engine exclusive: auto+promoted → classifier/ml; rules → rules with artifact present; ml w/o model → `ml_unavailable`; below floor under auto → rules; engine ml refused 409, word unchanged | **pass** | `test_promoted_model_is_used_and_rules_engine_ignores_it`, `test_engine_ml_without_a_model_answers_ml_unavailable`, `test_low_confidence_falls_back_to_rules`, `test_engine_switch_is_stored_and_validated` all pass. Live: `POST /api/projects/1/behavior/engine {"engine":"ml"}` → `HTTP 409 {"key":"error.mlUnavailable","fallback":"No trained model"}` and the next summary still says `configured:"auto"`; `{"engine":"loud"}` → `HTTP 400 {"key":"error.badEngine"}`. |
| 7 | Recompute only the behaviour stage: exact `enabled_stages`, `add`/`replace`, 409 busy, `behavior_source` written, `add` only empty, `replace` both | **pass** | `test_recompute_starts_only_behavior_stage` (both modes) asserts `{"autolabel":False,"pose":False,"track":False,"behavior":True}` and `add`/`replace`; `test_unknown_mode_clamps_to_empty`; `test_a_running_pipeline_is_a_conflict`; `test_recompute_sets_source` (`add` fills the empty frame, leaves the `manual` label; `replace` rewrites both; stored source ∈ {heuristic, classifier}, never `rules`). All pass. My mutation (`"behavior": False`) fails both parametrisations. Live pipeline run is the orchestrator's (gate.md); I did not start one. |
| 8 | Browser check on `:8010`: panel states, engine save, recompute choice/progress/итог, inspector "только пустые / перезаписать N", both themes, 1280/1440/1920, RU/EN, keyboard, reduced motion, console | **not verifiable by code audit** | Rendering and interaction belong to `visual-auditor`; `:8010` was up and serving the implemented tree (I used it read-only), but I did not drive a browser. Code side is present: four model sentences, native `<select>`, two `<button>`s, `role="status"` progress/итог, `role="alert"` failures, `showChoice` with a `value:null` cancel, zero transitions. |
| 9 | Counters at/below preflight, `main_js_lines` does not grow, 537 ids / 153 actions, i18n 0, typecheck, roster | **pass** | `check_ui_rules.py`: `emoji 0, inline_css 283, important_css 64, patch_tags 262, raw_hex_css 48, cyrillic_html 0, window_globals 512, main_js_lines 11756` (preflight 0/283/64/264/48/0/513/11784). `check_i18n.py` OK. `npm run typecheck:features` exit 0. `check_agent_roster.py` clean (8/7). `tests/test_shell_contract.py` green and unedited. |
| 10 | `POST /behavior/recompute` → `pipeline.run`, `POST /behavior/engine` → `project.manage`, both 401/403 in team mode | **pass** | `test_new_write_paths_are_registered` passes for both rows (`match_permission` → `pipeline.run` / `project.manage`); `test_both_writes_require_a_session_and_project_access` passes (401 logged out, 403 annotator, 200 admin). Removing the engine row fails the test (`'__deny__' == 'project.manage'`). No existing right loosened (diff adds two rows only). |
| 11 | No golden contract touched: frozen paths empty diff, no new dependency, no migration, letterbox untouched | **pass** | `git diff --stat 42dd376` is exactly `config.py, docs/design/DESIGN.md, i18n.js, index.html, js/features/behavior-panel.js, js/main.js, routers/behavior.py, services/behavior_service.py, services/route_permissions.py, style.css, tests/test_behavior_review.py, tests/test_behavior_source.py`; untracked only `services/behavior_model.py`, the two new tests and the run folder. A scripted per-file diff over the brief's 31 frozen paths + `docs/adr/**`, `tests/fixtures/**`, `js/components/**`, `requirements*.txt` printed nothing. `docs/adr/**` untouched. No dependency added (sklearn/numpy already pinned). |
| 12 | Tests rewritten, never weakened: `TestClassifierReadsCanonicalNames` keeps its meaning, nothing deleted/skipped | **pass** | Read both diffs. The class still proves "a mapped dataset reaches the model as canonical evidence": unknown name → `nan` (not `-1.0`), mapped == canonical vector, model answers `eat` with the map and falls back to rules without it. `test_behavior_review.py` changes two summary assertions to this contract's key sets with a dated decision-11 comment; no `skip`/`xfail` in any of the four behaviour test files; no test removed (`git diff` is +/− lines in place). |

Stop conditions checked explicitly: every frozen path empty; no `docs/adr/**` file; no new dependency; no migration;
`main_js_lines` fell 11784 → 11756; ids/actions unchanged and `tests/test_shell_contract.py` unedited.

## Findings

`P3` — `services/behavior_service.py:513-528` (`_engine_decision`) — for a project whose stored word is `ml` but whose
artifact is missing, `summary.engine.effective` and `thresholds.engine` report `"rules"` (`return configured, ("ml" if
handle is not None else "rules"), handle`, line 526), while `_answer_from_engine` (line 531, branch at 551) answers
`behavior: null, reason: "ml_unavailable"` for every frame. Why it matters: the panel says "engine: model, model not
trained" and the thresholds dialog says "engine: rules" while every prediction is empty; the state is unreachable
through the API (the 409 blocks storing `ml` with no model) but reachable when an artifact is deleted or `DATA_ROOT`
changes after the switch. This mirrors the brief's own definition (`rules` otherwise), so it is a brief wording bug the
implementation copied faithfully, not a deviation. Repro: train a model, `POST /behavior/engine {"engine":"ml"}`, delete
`models/behavior/behavior_clf_project_<id>_v2.*`, then `GET /behavior/summary` (`effective:"rules"`) and
`predict_behavior_from_keypoints(..., db=<session>)` (`behavior: None, reason:"ml_unavailable"`). Smallest fix: either
document it, or return `("ml", "ml", None)` for a configured `ml` so the read models name the engine the predictor picks.
Evidence: lines 513-528 and 531-552; no test covers the configured-ml-with-missing-artifact pair.

`P3` — `tests/test_behavior_recompute.py:241-242` — the comment says "the recompute is stubbed so this test never starts
a pipeline thread", but no stub exists: the admin branch only calls `/behavior/engine`, and the recompute 401/403 calls
never reach `start_pipeline` (middleware rejects first). Why it matters: the next editor may trust the comment and add a
recompute admin call that *does* start a thread in the test suite. Smallest fix: reword the comment (or actually
`monkeypatch.setattr(pipeline_service, "start_pipeline", ...)` before the admin branch). Evidence: read the whole test;
only `/behavior/engine` is posted as admin.

`P3` — `tests/test_behavior_model.py:469-495` (`test_old_artifact_is_stale`) — the legacy file is written as
`b"stub"`, so a regression that tried to unpickle the legacy path and swallowed the exception would still satisfy
`source == "rules"`; the load-bearing assertion is `reason == "legacy_artifact"`, which the old code path cannot produce.
Why it matters: "never unpickled" is proven indirectly. Smallest fix: monkeypatch `behavior_model._unpickle` to fail the
test (e.g. `pytest.fail`) when it is called with `legacy_artifact_path(id)`, making "never loaded" direct. Evidence: line
474 writes the stub; `_inspect_files` returns the legacy state before any `open()` of the legacy path.

`P3` — `tests/test_shell_release_contract.py:84` — **pre-existing at the base commit, not this diff**: the committed
`docs/design/apple-pro-shell/action-manifest.json` hashes to `dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e`,
while the pin is `84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f`. Why it matters:
`py -3.13 -m pytest -q -m "not slow and not ml"` is `1 failed, 1248 passed, 4 skipped`, so the orchestrator's full-suite
gate cannot be green until this is reconciled. Smallest fix (outside S3's file list, needs an owner decision): decide
whether the manifest or the pin is authoritative and update the other — never just the pin to make the test pass.
Evidence: `git status --porcelain -- docs/design/apple-pro-shell/action-manifest.json` is empty;
`git cat-file -p HEAD:docs/design/apple-pro-shell/action-manifest.json` hashes to `dc311281…` (99 CRLF) too, i.e. the
failure reproduces at `42dd376` without this change.

## Checks I ran

```
py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
  -> sha256:91a9116bf4abbc867f1825c4891ba0a8c5395818223dc07c8ca0a7975eddda20   (twice, identical)
py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
  -> 34 passed in 26.18s
py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py tests/test_behavior.py \
    tests/test_behavior_bbox.py tests/test_behavior_rules.py tests/test_behavior_calibration.py \
    tests/test_behavior_review.py tests/test_behavior_rules_project31.py tests/test_keypoint_canonical.py \
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
  -> 259 passed in 14.09s
py -3.13 -m pytest -q -m "not slow and not ml"
  -> 1 failed, 1248 passed, 4 skipped in 149.09s
     FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
     (pre-existing at 42dd376 — see P3-4; the manifest file is unmodified and its base blob already
      hashes to dc311281…)
py -3.13 -m ruff check .
  -> All checks passed!
py -3.13 -m ruff check services/behavior_model.py services/behavior_service.py routers/behavior.py config.py
  -> All checks passed!
npm run typecheck:features
  -> tsc --noEmit -p tsconfig.features.json ; exit 0
python scripts/check_ui_rules.py
  -> emoji 0 | inline_css 283 | important_css 64 | patch_tags 262 | raw_hex_css 48 | cyrillic_html 0
     window_globals 512 | main_js_lines 11756  -> OK: no UI debt regression.
python scripts/check_i18n.py
  -> OK: no new untranslated strings (legacy baseline: 0).
python scripts/check_agent_roster.py
  -> agent roster: clean (8 agents, 7 subagents)
py -3.13 scripts/behavior_eval.py --project 31 --engine rules
  -> exit 0 ; "other motion path (predict): agreement 13/23 = 0.565" (unchanged)
```

Live `:8010` (read-only plus the refusal probes that write nothing):
`GET /api/projects/1/behavior/summary` → 24 labelled, per_class `{eat 10, stand 13, walk 1}`, `weak_classes {"walk":1}`,
`engine {"configured":"auto","effective":"rules"}`, seven-key `model` with `exists:false`;
`POST /train_classifier` → 400 with `missing {"walk":1}` and no artifact; `POST /behavior/engine {"engine":"ml"}` → 409
`error.mlUnavailable` (word stays `auto`), `{"engine":"loud"}` → 400 `error.badEngine`;
`GET /classifier_meta` → `{"exists":false}`; `GET /thresholds` → `engine:"rules"`, six keys, `excluded_classes:["drink"]`;
`GET /api/projects/4/behavior/{summary,classifier_meta}` → promoted v2 artifact, `feature_schema_version 1`,
`feature_names` == the 15 geometry names, `outdated:true` after labels changed (the designed retrain hint).

Mutation probes (scratch copy at `%TEMP%\opencode\audit-mut`, restored after each; the repo tree was never edited, hash
unchanged):

```
promoted = True                                    -> gate-refusal test FAILS (assert True is False)          caught
BEHAVIOR_ML_PROMOTE_GAIN = 0.99                    -> promote test FAILS (assert False is True)                caught
BEHAVIOR_ML_MIN_PROBA = 0.0                        -> low-confidence test FAILS (0.5012 returned)              caught
GroupKFold -> KFold in _grouped_split              -> leakage test FAILS ("group animal:3 is in 2 folds")      caught
remove the engine route-permission row             -> permission test FAILS ("'__deny__' != 'project.manage'")  caught
legacy branch returns "absent"                     -> legacy test FAILS ("assert False is True")               caught
drop the feature_schema_version gate               -> schema test FAILS (load_model returned a handle)         caught
"behavior": False in recompute enabled_stages      -> recompute test FAILS (both modes)                        caught
```

Cross-checks read, not only diffed: `_labelled_samples`/`_fold_group` (group prefix, `manual`+`NULL` trainable rule),
`_macro_f1`, `pipeline_service._stage_behavior` and `_DB_BEHAVIOR_SOURCE` (frozen; classifier still maps through the
`or` fallback), `routers/behavior.py` audit path passes `db`, `js/api.js` throws the translated `detail` string,
`i18n.js` applies `data-i18n-aria-label` to the `<select>`, `main.js::openProjectEdit` is the single `behaviorPanel.mount`
caller, and `_autoDetectBehavior`/`_autoDetectBehaviorQuiet` split (the pose path never opens the dialog).

## Notes for the owner

1. The full fast suite is red only at `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`
   (manifest pin vs committed file); verified pre-existing at `42dd376`, unmodified by S3 — decide manifest vs pin before the gate.
2. `effective: "rules"` for a configured-`ml` project whose artifact disappeared (P3-1) is the brief's wording, not the
   implementer's invention; every prediction in that state is `behavior: null` until the engine is switched.
3. Deferred items are correctly recorded and out of this diff: single-class training (decision 12), bbox-geometry caveat,
   `behavior_eval --engine ml` text, README/changelog/version — all S4.
4. No automated UI regression test exists for the panel (tests were frozen for the UI half); acceptance 8 rests on the
   visual audit — the code side of every state it must show is present.
