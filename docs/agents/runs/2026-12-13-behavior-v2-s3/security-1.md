# Security audit — behavior-v2 S3 (ML v2: artifact, CV, gate, recompute, model status), round 1

**Mode:** diff (`42dd376` → working tree, untracked new files included)
**Note:** `docs/agents/runs/2026-12-13-behavior-v2-s3/` is excluded from the tree hash; this file is the only thing this audit added to the tree.

```
Tree-SHA256: sha256:91a9116bf4abbc867f1825c4891ba0a8c5395818223dc07c8ca0a7975eddda20
recomputed by: py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
expected:      sha256:91a9116bf4abbc867f1825c4891ba0a8c5395818223dc07c8ca0a7975eddda20  (match)
```

## Mode

diff

## Verdict

`FAIL` — one P1. The two new write endpoints themselves are correctly authenticated, CSRF-guarded, RBAC-registered and project-scoped; the P1 is the lifecycle of the state S3 introduces: the per-project ML artifact and the `behavior_engine_<id>` setting outlive the project and are inherited by the next project that receives the same id.

## Scope covered

Threat model of the new surface, and what was examined in each area.

**New surface.** Two `POST` endpoints (`/api/projects/{id}/behavior/recompute` → `pipeline.run`,
`/api/projects/{id}/behavior/engine` → `project.manage`); a new service that builds paths under
`config.MODEL_DIR/behavior/` from an integer project id and **unpickles** the file there; a training
endpoint that reads the project's labels and writes `.pkl` + `.meta.json`; a `settings` row
`behavior_engine_<id>`; a panel that polls `GET /api/projects/{id}/pipeline/status` and renders server
strings. Trust boundary: the project id is server-resolved (route `int` → `check_project_access`), the
artifact directory is host-owned, the engine word is a closed vocabulary, the panel only receives JSON.

**Authentication / session.** `get_current_user` on every route + `_global_auth_middleware` (401 before the
router in team mode). Probed both new writes without a session cookie but with a valid CSRF pair → 401
(the suite's 401 assertion passes for the same reason: `tests/conftest.py` injects `X-Requested-With` and
sets `CSRF_STRICT=0`). Local mode is the documented single-owner bypass; nothing new there.

**CSRF.** `SecurityMiddleware` runs for every non-safe method. Probed on both new writes: no
`X-Requested-With` → 403; header but no `X-CSRF-Token` in strict mode → 403; header + matching cookie →
200. The panel goes through `js/api.js::api()`, which sets both.

**RBAC / fail-closed registration.** Both `(method, path)` pairs are in `_RULES`
(`services/route_permissions.py:197-198`); an unregistered sibling (`/behavior/nonexistent`) and
`/behavior/engine/../../recompute` → 403 `Route not registered in RBAC`. Annotator without the permission
→ 403 (suite). Path-encoded traversal in the id segment → 403 before routing.

**IDOR / project scoping.** Every handler calls `check_project_access` first. `pipeline/status`,
`summary`, `classifier_meta`, `thresholds`, `review` are project-scoped; models are keyed by project id.
The one cross-project path found is the id-reuse P1 below.

**Pickle / path traversal.** `artifact_path`/`meta_path`/`legacy_artifact_path` all do `int(project_id)`
inside a fixed directory; the id never comes from a body or query. Probe: `/api/projects/0|999999|-1/
behavior/classifier_meta` → 404, `/api/projects/..%2F..%2Fx/...` → 403. Symlink planting and a planted
`.pkl` require host/`model.manage` write access, which is out of scope; S3 does not widen it (unpickling a
file from `MODEL_DIR` existed before this diff) and it narrows it (versioned subdirectory, schema gate,
legacy path never loaded).

**Corrupt-artifact reload loop.** 5 × `GET /classifier_meta` on a corrupt `.pkl` with a valid meta →
`reason: "unreadable"`, exactly **1** `_unpickle` call; the negative result is cached by
`(path, mtime)`.

**Stored XSS.** The panel writes every server value through `textContent`/`createElement`
(`modelLine`, `setProgress`, `behaviorStageLine`); the diff **removes** two `innerHTML` writes from
`js/main.js`. `deps.t('behavior.model.reason.' + reason)` and the label names end in `textContent`.
No new `innerHTML`/`insertAdjacentHTML` in the diff.

**Data leakage in errors / responses.** Refusals carry `key`/`fallback` + counts only; a CV failure is a
generic 500 with a type-only log line. The 200 training body carries an absolute `path` — required by the
contract (see Notes).

## Findings

```
P1 — services/project_service.py:16 (`_purge_projects`), services/behavior_service.py:396 (`_engine_key`), services/behavior_model.py:149 — a recreated project inherits the deleted project's engine word and ML artifact
Exploit: project A (id 1) with 20 manual labels → POST /api/projects/1/behavior/train_classifier (200) → POST /api/projects/1/behavior/engine {"engine":"ml"} (200) → DELETE /api/projects/1/permanent (200) → POST /api/projects ("B") returns id 1 again → GET /api/projects/1/behavior/summary answers engine {"configured":"ml","effective":"ml"}, model {exists:true,promoted:true}, and POST /api/images/<B frame>/predict_behavior answers {"behavior":"stand","source":"classifier","engine":"ml","reason":"classifier proba=1.00"}
Impact: the new project's frames are labelled by a model trained on the deleted project's images and those labels are written to its annotations (predict_behavior, recompute); its settings panel and classifier_meta show the deleted project's aggregate label distribution and fit numbers (per_class.support, n_samples, n_groups, classes, trained_at) with "labels changed since training" as the only hint that the model is foreign; if only the engine word survives, every frame of the new project answers ml_unavailable
Evidence: throwaway DATA_ROOT/DB, team mode, HTTP as admin (see "Checks I ran") → A id 1, train 200 (n=20, promoted), engine=ml 200, permanent delete 200, B id 1, B predict source=classifier engine=ml proba=1.00, B classifier_meta classes ["eat","stand"] (A's fit), B model.outdated=true; Settings row behavior_engine_1 still present, models/behavior/behavior_clf_project_1_v2.{pkl,meta.json} still on disk
Fix: in `_purge_projects`, after `db.commit()` (DB first, disk second): delete the `Setting` row `behavior_engine_<id>`, best-effort remove `models/behavior/behavior_clf_project_<id>_v2.pkl/.meta.json`, and call `behavior_model.invalidate_model_cache(pid)`; add a regression test: delete → recreate → summary is `{"configured":"auto","effective":"rules"}` and `model.exists` false
```

## Reliability findings

```
P2 — services/behavior_model.py:483-498 (OOF loop) with routers/behavior.py:151 — one training request holds a worker for ~3 minutes at the allowed 10 000-sample ceiling
Exploit: a project with 9 999 labelled frames (permitted: the ceiling refuses only >10 000) → POST /api/projects/{id}/behavior/train_classifier → 200 after 171.5 s on one request
Impact: the request path does ~3 minutes of CPU work per call with no per-project lock and no timeout; 40 parallel clicks (anyio's default thread pool) make the API unresponsive, including health and annotation writes; the plan's premise "≤10 000 rows, seconds, never minutes" is false at the ceiling (requires model.manage)
Evidence: timed POST on a synthetic 9 999-label project, temp DATA_ROOT, SQLite: 171.5 s, 200, artifact written; isolated `_new_pipeline().fit` at n=10 000 = 7.85 s → 6 fits ≈ 47 s, the remaining ≈125 s is the per-row `fold.predict([matrix[index]])` loop (9 999 × ≈15 ms measured)
Fix: predict each test fold in one call (`fold.predict([matrix[i] for i in test_index])`), then either lower BEHAVIOR_ML_MAX_SAMPLES to what a request may actually spend or move `train()` onto the existing job/thread infrastructure, and take a per-project lock so two fits cannot overlap
```

```
P3 — services/behavior_model.py:547-559 — concurrent trainings of one project can publish a `.pkl` and `.meta.json` from two different fits — suspicion
Exploit: not reproduced; requires two overlapping POSTs for the same project with different label sets (the 171 s window above makes overlap easy, but the two os.replace calls are milliseconds apart)
Impact: classifier_report can show one fit's metrics/`promoted` while another fit's model answers; `_inspect_files` never compares `meta["classes"]` with `model.classes_`, so the mismatch is invisible
Evidence: code path only (no deterministic repro)
Fix: serialize fit+save per project, and reject in `_inspect_files` when `list(model.classes_) != meta["classes"]`
```

```
P3 — services/behavior_service.py:666 (`_labelled_samples`) / :1136 (`_label_fingerprint`) — the sample ceiling is checked after the whole label set is read, and the panel's read models are O(all labels) per call
Exploit: a 12 000-label project → POST /behavior/train_classifier loads and measures every label (2.04 s) before refusing with mlTooManySamples; any user with annotation.write can repeat GET /behavior/summary (1.24 s at 9 999 labels, now two passes over the labels) without a rate limit
Impact: per-call cost grows with the dataset and has no ceiling; low-privilege callers pay it on a GET (the limiter is out of scope by ADR-0008)
Evidence: `ml_training_set` on 12 000 labels = 1.97 s, refusal at 2.04 s; `GET summary` on 9 999 labels = 1.24 s
Fix: count first (`SELECT count(*)` + distinct groups) and refuse before the measurement pass, and keep the summary's fingerprint to a cheap aggregate query
```

## Checks I ran

```
py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
  → sha256:91a9116b…5eddda20 (matches the pre-audit hash)
py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
  → 34 passed in 30.14s
py -3.13 -m pytest -q tests/test_ssrf.py tests/test_ssrf_webhooks.py tests/test_idor.py tests/test_xss.py
    tests/test_csp.py tests/test_csrf.py tests/test_rbac_bulk_rename.py tests/test_rbac_complete.py
    tests/test_import_schema_permission.py tests/test_path_traversal.py tests/test_zip_bomb.py
    tests/test_permissions.py tests/test_permissions_api.py tests/test_download_limit.py
    tests/test_login_xff.py tests/test_safe_http_client.py tests/test_route_permissions_16.py
  → 121 passed in 38.26s
py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py tests/test_behavior.py
    tests/test_behavior_bbox.py tests/test_behavior_rules.py tests/test_behavior_calibration.py
    tests/test_behavior_review.py tests/test_behavior_rules_project31.py tests/test_keypoint_canonical.py
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_i18n_contract.py
  → 245 passed in 17.99s
py -3.13 scripts/check_ui_rules.py → OK, every counter at/under baseline (main_js_lines 11756, ids/actions unchanged)
py -3.13 scripts/check_i18n.py → OK: no new untranslated strings (baseline 0)
git diff 42dd376 --stat -- services/behavior_geometry.py services/behavior_rules.py services/motion_service.py
    services/pipeline_service.py services/settings_service.py services/keypoint_aliases.py
    services/keypoint_schema_service.py services/project_access.py models.py schemas.py app.py version.py
    requirements.txt requirements.lock js/api.js → empty (frozen surface untouched)
CSRF probe (team mode, temp DATA_ROOT, TestClient):
  POST /behavior/engine + /behavior/recompute without X-Requested-With → 403
  with X-Requested-With but no X-CSRF-Token → 403 "CSRF token mismatch"
  with both (the panel's js/api.js path) → 200
Auth probe: same two writes with a valid CSRF pair and no session → 401
ID probe: /api/projects/0|999999|-1/behavior/classifier_meta → 404; /api/projects/..%2F..%2Fx/... → 403;
  POST /api/projects/1/behavior/engine/../../recompute → 403 "Route not registered in RBAC"
Engine word probe: "AUTO"/null/1/"x"*5000 → 400 badEngine; " auto " → 200 "auto"; "ml" without a model → 409;
  settings rows written = ["behavior_engine_1"] only
Corrupt artifact probe: 5 × GET classifier_meta + 1 × GET summary on an unreadable .pkl → 200 "unreadable",
  _unpickle called exactly once (no reload loop)
Id-reuse probe (finding P1): A id 1 → train 200 → engine=ml 200 → DELETE permanent 200 → B id 1 →
  B predict {"behavior":"stand","source":"classifier","engine":"ml"}; B meta classes ["eat","stand"]
Timing probe: POST train on 9 999 labels = 171.5 s; isolated fit n=10 000 = 7.85 s; GET summary 9 999 = 1.24 s;
  ml_training_set 12 000 = 1.97 s, refusal at 2.04 s
pip-audit → not installed (no module, no executable); semgrep → not installed; neither installed by me
```

## Not verified

- Thread-pool saturation itself was not exercised — only the per-request cost that would cause it (finding P2).
- The concurrent-fit pairing (P3) is a code-path suspicion with no deterministic reproduction.
- Multi-process behaviour of `_ENGINE_CACHE` (60 s TTL per process, so a worker may answer the previous engine word for up to a minute after a switch). The deployment is single-process; ADR-0008 already treats multiworker as a known limitation. Not exercised.
- Pickle RCE via a planted `models/behavior/*.pkl` — needs `model.manage`/host write, out of scope per `SECURITY.md`; noted only that S3 keeps the pre-existing unpickling from `MODEL_DIR` and does not widen it.
- Browser-level checks on `:8010` (not this mode; the visual audit owns them); nothing was started, stopped or probed on `:8010` or `:8000`.

## Notes for the owner

- The 200 training body returns an absolute artifact path (`path`), as the cross-layer contract requires; it tells a `model.manage` caller where `DATA_ROOT` lives. Contract-required, so not a finding.
- The panel prints the pipeline's own `message`/`log` line verbatim (`behaviorStageLine`). Safe (textContent), but those strings are RU-only, so EN sees Russian text after a recompute.
- `index.html` hardcodes `aria-label="Движок предсказания"` beside `data-i18n-aria-label`; the runtime overwrites it, but it is a literal in the shell.
- `_LOAD_CACHE` keeps one fitted forest per project indefinitely (pruned only when that project's file changes); fine at current project counts, worth a cap if the instance grows.
- `tests/conftest.py` sets `CSRF_STRICT=0` for the whole suite, so the double-submit cookie layer of the two new writes is only covered by this audit's manual probe, not by a test.
