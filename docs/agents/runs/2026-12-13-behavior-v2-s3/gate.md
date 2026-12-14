# Final gate — 2026-12-13-behavior-v2-s3

Run by the orchestrator in the foreground on the audited tree, before the commit.
Interpreter: `py -3.13` (3.13.1). Plain `python` on PATH is 3.15 without the packages, so every
`python scripts/…` line that needs the app was run as `py -3.13 scripts/…` (same script, same output);
`check_ui_rules.py` / `check_i18n.py` / `check_agent_roster.py` have no third-party imports and ran under
both.

Tree-SHA256 before the round-1 audits (orchestrator):
`sha256:91a9116bf4abbc867f1825c4891ba0a8c5395818223dc07c8ca0a7975eddda20`

```
py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
```

The plan path is excluded so the progress-row write-back cannot move the hash; `docs/agents/runs` is
excluded so the reports and screenshots cannot either. Recomputed after the audits: see the end.

## Instance

```
powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Start -Python "C:\Program Files\Python313\python.exe"
→ demo :8010 started (DATA_ROOT=C:\Users\shsak\AppData\Local\Temp\pdb-baseline)
```

**Environment finding (not this stage's code):** the script's default `-Python 'python'` now resolves to
`C:\Python315\python.exe`, which has no `fastapi`; `-Restart` with the default failed with
`ModuleNotFoundError: No module named 'fastapi'` and exit 1. The demo instance was started with the
explicit 3.13 interpreter. The script is product code and out of this stage's scope; the owner should
decide whether its default changes. Logged in `journal.md`.

Demo data prepared by the orchestrator (data only, `%TEMP%\pdb-baseline`; scripts under the run folder):

- project **1** "S2 demo behaviour" — untouched: 24 labelled frames, `behavior_source` NULL.
- project **3** "S3 recompute scratch" (`demo-seed.py`) — 3 frames, frame 25 mixed (1 `stand` + 1 empty),
  26/27 empty; after my verification recompute pass the three filled boxes were reset to empty so the
  visual flow has work to do (left: 1 labelled + 3 empty).
- project **4** "S3 ML demo" (`demo-seed-ml.py`) — 36 labelled boxes (21 eat / 15 stand), 3 animal groups,
  a **promoted** v2 model. This is the only way to see the promoted UI state: the fixture's `walk: 1`
  refuses training by design.

## Live contract checks (orchestrator, `:8010` on the implemented tree)

```
GET  /api/projects/1/behavior/summary
→ labeled 24, manual 0, without_source 24, per_class {eat 10, stand 13, walk 1}, anchors_ok 23,
  min_per_class 5, weak_classes {walk: 1}, calibration {"source":"default","stale":false},
  engine {"configured":"auto","effective":"rules"},
  model {exists:false, stale:false, outdated:false, promoted:false, version:null, reason:null, metrics:null}

POST /api/projects/1/behavior/train_classifier
→ 400 {"detail":{"key":"error.mlNotEnoughClassSamples","fallback":"Every class needs enough labelled
  frames to be learned","missing":{"walk":1},"min_per_class":5}}
  (acceptance 1; nothing written — `models/` still holds only checksums.json and pig.pt)

POST /api/projects/1/behavior/engine {"engine":"ml"}   → 409 {"key":"error.mlUnavailable"}
POST /api/projects/1/behavior/engine {"engine":"rules"} → 200 {"project_id":1,"engine":"rules"}
POST /api/projects/1/behavior/engine {"engine":"auto"}  → 200 {"project_id":1,"engine":"auto"}
POST /api/projects/1/behavior/engine {"engine":"bogus"} → 400 {"key":"error.badEngine"}

GET  /api/projects/1/behavior/classifier_meta → {"exists":false}
GET  /api/projects/1/behavior/thresholds      → six live keys, source "default", engine "rules",
                                                excluded_classes ["drink"]

POST /api/projects/3/behavior/recompute {"mode":"empty"}
→ 200 {"status":"started","mode":"empty"}
GET  /api/projects/3/pipeline/status
→ status done, stage_enabled {autolabel:false, pose:false, track:false, behavior:true},
  stage_results {autolabel:"disabled", pose:"disabled", track:"disabled", behavior:"done"},
  log: "Behavior завершён: установлено 3, пропущено 1"  (acceptance 4/7)
DB: project 3 boxes 26/27/28 → behavior_source "heuristic"; box 25's existing label untouched (source NULL)

POST /api/projects/4/behavior/train_classifier
→ 200 {"trained":true,"promoted":true,"n_samples":36,"classes":["eat","stand"],"manual_only":true,
   "metrics":{"oof_macro_f1":1.0,"oof_accuracy":1.0,"rules_macro_f1":0.8333,"rules_accuracy":0.8333,
   "per_class":{...},"confusion":[["eat","eat",21],["stand","stand",15]]}}   (acceptance 2)
GET  /api/projects/4/behavior/classifier_meta
→ exists true, stale false, outdated false, version 2, promoted true, model_version 2,
  feature_schema_version 1, feature_names (15, == behavior_geometry.feature_names()), n_groups 3,
  sklearn_version "1.8.0"
GET  /api/projects/4/behavior/summary → engine {"configured":"auto","effective":"ml"}, model.promoted true
POST /api/projects/4/behavior/engine {"engine":"ml"} → 200 {"project_id":4,"engine":"ml"}
POST /api/projects/4/behavior/engine {"engine":"auto"} → 200
GET  /api/projects/4/behavior/thresholds → engine "ml"
GET  /api/projects/4/behavior/review?limit=2 → total 36, disagreements 0 (the promoted model matches the
  labels it learned; rows carry `classifier proba=…`)
POST /api/projects/4/behavior/recompute {"mode":"all"} → started; DB: all 36 annotations
  behavior_source "classifier"; project 1 still 24 × NULL  (acceptance 3/6/7)
```

Unreachable on the demo fixture, verified by tests and the code audit instead:

- the **inactive** model state ("правила точнее") and the **stale/outdated** states: the fixture cannot
  produce them without hand-editing artifacts in the demo data root, which would fake a state rather than
  observe one. `tests/test_behavior_model.py` covers promotion=false, `feature_schema_mismatch`,
  `model_version_mismatch`, `legacy_artifact`, `meta_missing`, `unreadable`.
- `scripts/behavior_eval.py --engine ml` — out of scope (brief decision 9); the message says "not
  available in this stage (S3)" and is a deferred item for S4.

## Commands (orchestrator)

```
> py -3.13 -m pytest -q -m "not slow and not ml"
1 failed, 1253 passed, 4 skipped in 168.60s (0:02:48)
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:925: symlinks are not available here (WinError 1314)
FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
EXIT=1
```

The one failure is **pre-existing and a Windows-checkout artefact**, the same one the S1/S2 gates record.
Measured by me on this tree:

```
disk        dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e   (99 CRLF pairs)
normalised  84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
HEAD blob   84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
pin in test 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
git status --porcelain -- docs/design/apple-pro-shell/action-manifest.json  → empty
```

The committed blob and the pin are the same bytes; only the working-copy line endings differ
(`core.autocrlf`). Neither the manifest nor `tests/test_shell_release_contract.py` is touched by this run.
The owner decided on 2026-12-13 (S1 gate, option 1) to record it and commit; it is not ours.

```
> py -3.13 -m ruff check .
All checks passed!
EXIT=0
```

```
> npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(no output, EXIT=0)
```

```
> python scripts/check_ui_rules.py
rule                   now  baseline   delta
emoji                    0         0       0
inline_css             283       300     -17
important_css           64        64       0
patch_tags             262       267      -5
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         512       516      -4
main_js_lines        11756     12306    -550
OK: no UI debt regression.
EXIT=0
```

Every counter is at or below the preflight (`285/64/264/48/0/513/11784`);
`main_js_lines` **fell by 28** (11784 → 11756), `window_globals` by 1, `patch_tags` by 2.
`--write-baseline` was not used.

```
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
EXIT=0
```

```
> python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)
EXIT=0
```

```
> py -3.13 -m pytest -q tests/test_shell_contract.py tests/test_ui_rules.py \
      tests/test_design_tokens.py tests/test_i18n_contract.py
135 passed in 6.30s
```

`tests/test_shell_contract.py` is green **without being edited**: `index.html` keeps 537 ids and 153
unique `data-action` values.

## Acceptance

| # | Verdict | Evidence |
|---|---|---|
| 1 | pass | live `POST /api/projects/1/behavior/train_classifier` → 400 `missing {"walk":1}`, `min_per_class 5`, `models/` unchanged; `test_train_refuses_without_min_per_class` |
| 2 | pass | live project 4: 200 `trained/promoted true`, OOF 1.0 vs rules 0.8333, `_v2.meta.json` with `feature_schema_version 1`, `model_version 2`, 15 `feature_names`, `n_groups 3`, `sklearn_version 1.8.0`; `test_train_succeeds_on_synthetic` |
| 3 | pass | `test_old_artifact_is_stale` (legacy `.pkl` → `stale/legacy_artifact`, prediction rules) and the unreachable live state recorded above |
| 4 | pass | `test_schema_or_version_mismatch_is_stale[999 / 1]`, `test_missing_meta_is_stale`, `test_unreadable_artifact_is_a_report_not_an_error` (HTTP 200, never 500) |
| 5 | pass | `test_grouped_cv_has_no_leakage` spies the real split; the code audit's `GroupKFold→KFold` mutation fails it |
| 6 | pass | live `engine=ml` on project 4 → thresholds `engine "ml"`, `summary.engine.effective "ml"`; 409 without a model and the stored word unchanged on project 1; `test_promoted_model_is_used_and_rules_engine_ignores_it`, `test_low_confidence_falls_back_to_rules` |
| 7 | pass | live project 3 recompute `empty`: `stage_enabled {autolabel/pose/track false, behavior true}`, `stage_results` disabled×3, "установлено 3, пропущено 1", DB `heuristic` on the filled boxes, project 1 untouched; project 4 `all` → 36 × `classifier`; `test_recompute_sets_source`, `test_recompute_starts_only_behavior_stage`, `test_a_running_pipeline_is_a_conflict` |
| 8 | pass | visual-audit-2: P1/P2/P3 closed (engine switch returns `Авто`/`Правила` after refusal and reload; margins 0/8/4 px; итог localised with counts, 44 ms), no regression, both themes, 1280/1440/1920, RU/EN, keyboard, reduced motion, console clean apart from the two intentional refusals |
| 9 | pass | counters row above (11756 ≤ 11784, 512 ≤ 513, 283/64/262/48/0), 537/153 unchanged, `check_i18n` 0, typecheck clean, roster clean |
| 10 | pass | `route_permissions` rows `pipeline.run` / `project.manage`; security-1's 401/403/CSRF probes; `tests/test_behavior_recompute.py` permission tests |
| 11 | pass | frozen paths empty (code audit + `git diff`); no dependency, no migration, no ALTER; letterbox untouched |
| 12 | pass | the two rewritten tests keep their meaning (code audit round 1); nothing deleted or skipped |

## Audit verdicts

| Auditor | Round | Verdict | P0 | P1 | P2 | P3 |
|---|---|---|---|---|---|---|
| code | 1 | PASS WITH NOTES | 0 | 0 | 0 | 4 |
| visual | 1 | FAIL | 0 | 1 | 1 | 3 |
| security | 1 | FAIL | 0 | 1 | 1 | 2 |
| code | 2 | **PASS WITH NOTES** | 0 | 0 | 0 | 3 |
| visual | 2 | **PASS WITH NOTES** | 0 | 0 | 0 | 1 |
| security | 2 | **PASS WITH NOTES** | 0 | 0 | 0 | 3 |

All three round-2 auditors recomputed the tree hash and matched. The run passes: every launched auditor's
final verdict is PASS WITH NOTES with no P0/P1.

## Findings and how they were closed

- **P1 security (round 1) — a recreated project inherited the deleted project's ML artifact and engine
  word.** Closed in the fix round: `_purge_projects` deletes the `behavior_engine_<id>` setting, removes the
  v2 pair and the legacy artifact after the commit (DB first, disk second, best-effort) and drops the model
  cache; the regression test deletes → recreates → asserts `auto`/`rules` and `model.exists false`. The
  round-2 security auditor reproduced the original exploit end to end and then, in a scratch copy with only
  the two removals reverted, reproduced the exploit again — the closure is not vacuous.
- **P1 visual (round 1) — the engine switch kept a stale visible value.** Closed: the panel pushes a
  programmatic write into the `.custom-select` wrapper through the wrapper's own `change` listener behind a
  `syncingEngine` guard (no bare dispatch, no re-POST loop, `custom-select.js` untouched). Verified in the
  browser in both locales, after re-open and after a reload.
- **P2 security (round 1) — training held a worker for ~3 minutes at the ceiling.** Closed: the OOF loop
  predicts each test fold in one call and training takes a per-project lock. Measured at 9 999 labels:
  **6.82 s** (security, HTTP) and **6.11 s** (code, service), down from 127–171 s.
- **P2 visual (round 1) — the block's rhythm was 28 px.** Closed with a block-scoped `margin: 0`; all five
  paragraphs now compute 0, block gap 8 px, model lines 4 px, `.form-hint` unchanged.
- **P3 security (round 1) — a `.pkl`/meta class mismatch could publish a mixed pair.** Closed by the
  per-project lock and a `classes_`-vs-`meta["classes"]` gate (`unreadable`), both proven by tests.
- **P3 security (round 1) — the ceiling was checked after the measurement pass.** Closed with a count-first
  refusal (0.004 s, `_labelled_samples` called zero times).
- **P3 visual (round 1) — the итог mixed locales.** Closed: the panel renders `Пересчёт завершён ·
  Установлено: N · пропущено: M` / `Recompute finished · Applied: N · skipped: M` from the stage's own
  numbers, with the verbatim pipeline line as the fallback (proven on a project where nothing was applied).
  Brief decision 7 is partially superseded (decision 13).
- **P3 visual (round 1) — `DESIGN.md` missed `__classifier`.** Closed, one line, and the model host is
  described correctly.
- **P3 visual (round 1) — the итог lagged a poll.** Closed: poll immediately after `POST`, then on the
  interval; the итог lands at 44 ms.

## Deferred P2/P3 (no blocker)

- **P3 security — `summary`/`review`/`thresholds` re-measure every label per call** (5 000 rows = 0.463 s;
  linear, no ceiling). Also deferred by S2 and by brief decision 13; caching is later work.
- **P3 security — the train lock keeps one entry per project** (unbounded in theory, one dict entry per
  project in practice) **and waits without a timeout while holding a pooled session** (suspicion, not
  reproduced at HTTP).
- **P3 security — the count-first guard bounds trainable labels, not the machine-labelled measurement pass.**
- **P3 code — the purge regression does not pin the cache half**: removing `invalidate_engine_cache` from
  `invalidate_thresholds_cache` leaves the test green (the code is correct today). The report names the
  mutation that would pin it.
- **P3 code — the ceiling refusal reports the counted upper bound as `n_samples`**, which can overstate a
  fit's measurable input by the frame-without-keypoint share; the sentence stays truthful, the field name
  is S4/ADR-0026 work.
- **P3 code — `summary.engine.effective` says `rules` for a configured-`ml` project whose artifact was
  hand-deleted**, while every prediction answers `ml_unavailable`. Unreachable through the API (409) and a
  wording bug inherited from the brief; the smallest fix is named in `audit-1.md`.
- **P3 code — a misleading comment in `tests/test_behavior_recompute.py`** ("the recompute is stubbed")
  describes a stub the test does not install; and `test_old_artifact_is_stale` proves "never unpickled"
  indirectly. Both are test-robustness notes, not behaviour.
- **P3 visual — the transient "running" line appends the frozen Russian pipeline message** for ~1.5 s in
  the EN UI (`pipeline_service.py:312` is frozen by the brief). The итог itself is localised.
- **Pre-existing, not this diff — `tests/test_shell_release_contract.py` manifest pin** (CRLF working
  copy). Recorded with the numbers above; the owner decided on 2026-12-13.
- **Pre-existing/deferred — `scripts/behavior_eval.py --engine ml`** still answers "not available in this
  stage (S3)" (decision 9; S4), **a single-class project is not refused** (decision 12; S4/ADR-0026), and
  **README/changelog/version** still describe the retired `.pkl` and the `>60 %` veto (S4).
- **Backend note — the model trains on the annotation's bbox and is asked with the request's bbox**: a
  caller that predicts without `bbox` feeds the model different `cx/cy/w/h/aspect` features. Rules are
  unaffected; documented in the backend report.
- **Environment, not code — `scripts/demo_instance.ps1`'s default `-Python 'python'`** resolves to Python
  3.15 without `fastapi` on this machine; the instance must be started with
  `-Python "C:\Program Files\Python313\python.exe"`. The owner should decide whether the default changes.

## Evidence notes

- **Round-1 screenshots are missing.** `visual-audit-1.md` cites `screens/…png`, but that folder is empty in
  the tree (the round-2 auditor wrote its own evidence to `screens-r2/`). The round-1 defects are described
  textually in the report, and every closure is proven by a **round-2** screenshot (`screens-r2/`), so no
  acceptance claim rests on a missing image. Recorded rather than reconstructed: a hand-made screenshot
  of a closed state is not evidence of the defect.
- The demo-data scripts (`demo-seed*.py`, `demo-inspect.py`, `demo-reset-scratch.py`) are run evidence for
  the demo database only. They are not imported by the app and touch nothing inside the repository.

## Pre-commit check

`git status --short` shows only the brief's paths, the run folder and (after write-back) the plan's progress
row. Nothing outside `## Ownership` moved: the frozen paths (`services/behavior_geometry.py`,
`services/behavior_rules.py`, `services/motion_service.py`, `services/pipeline_service.py`,
`services/settings_service.py`, `models.py`, `schemas.py`, `app.py`, `scripts/behavior_eval.py`,
`js/components/**`, `js/features/behavior-review.js`, `js/command_palette.js`, `tests/test_shell_contract.py`
and the other behaviour tests) have an empty diff.

Tree hash re-checked immediately before staging: identical to the pre-audit value
(`sha256:6a8f484e9633d45e97a564ad22fff164da25864593997e6a090a8b2d92d00357`).
