# Security audit — behavior-v2 S3 (ML v2), round 2

**Mode:** diff (`42dd376` → working tree, untracked new files included), re-audit after `fix-1.md`.

```
Tree-SHA256: sha256:6a8f484e9633d45e97a564ad22fff164da25864593997e6a090a8b2d92d00357
recomputed by: py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
expected:      sha256:6a8f484e9633d45e97a564ad22fff164da25864593997e6a090a8b2d92d00357  (match)
```

## Mode

diff

## Verdict

`PASS WITH NOTES` — the round-1 P1 (id reuse) is closed and I proved it is not vacuous: with exactly the two new purge removals reverted in a scratch copy the old exploit works again. The round-1 P2 (training cost) is closed at the ceiling (6.82 s measured, down from 127–171 s), the count-first refusal is real (0.004 s, zero label reads), and the per-project lock serialises two fits without deadlocking. The classes-vs-meta gate refuses a mixed pair in both directions. No new P0/P1/P2. Three P3 residuals remain (lock-table growth, no-timeout wait under a burst, and the `ml_training_set` measurement cost deferred by decision 13); all are non-blocking.

## Scope covered

- **Id-reuse lifecycle (round-1 P1).** End-to-end over HTTP with a throwaway `DATA_ROOT` + SQLite DB: train (20 labels, promoted) → `engine=ml` → permanent delete → create B on the freed id → read `summary`, `classifier_meta`, `predict_behavior`; plus the `settings` row and all four artifact paths (v2 `.pkl`/`.meta.json`, legacy `.pkl`/`.meta.json`). Negative control: a scratch copy (`services/project_service.py` only) with the `Setting` delete and the artifact-removal block removed, same script.
- **`_purge_projects` scoping** (`services/project_service.py:63-127`): files built only from `int(project_id)`, `_remove_file_safe` root check, cross-project isolation, DB-first/disk-second ordering.
- **Training cost / ceiling** (`services/behavior_model.py:449-492`, `:531-544`, `services/behavior_service.py:1181-1203`): 9 999-label fit timed; >ceiling refusal timed with a spy on `_labelled_samples`.
- **Per-project lock** (`services/behavior_model.py:78-90`, `:462-475`): two same-project threads, two different-project threads, a synthetic fit crash, `_TRAIN_LOCKS` size.
- **Artifact gate** (`_inspect_files`, `:224-277`): `.pkl`/meta class disagreement both directions and a reordered-class control; corrupt pickle (5 reads, unpickle count).
- **Corrupt-artifact behaviour:** garbage `.pkl` beside a valid meta → `unreadable`, no 500, cached by `(path, mtime)`.
- **Endpoints/RBAC/CSRF/session/scoping (unchanged surface, re-checked):** `routers/behavior.py` handlers all carry `Depends(get_current_user)` and call `check_project_access`; `POST /behavior/recompute` → `pipeline.run`, `POST /behavior/engine` → `project.manage`, `POST /behavior/train_classifier` → `model.manage` in `services/route_permissions.py`; `security.py`/`app.py`/`models.py`/`schemas.py` show an empty diff.
- **Panel engine sync** (`js/features/behavior-panel.js:454-495`, `:996-1012`): programmatic `change` dispatch is guarded by `syncingEngine` and non-bubbling; the shipped `.custom-select` listener (`js/components/custom-select.js:176-184,291`) only repaints text/aria and never re-dispatches. No double POST path.
- **XSS on the touched panel:** `git diff 42dd376 -- js/features/behavior-panel.js` adds no `innerHTML`/`insertAdjacentHTML`/`eval` sink.

## Findings

### Closure table (round-1 findings)

| Round-1 id | Finding | Status | Reproduction run on this tree |
|---|---|---|---|
| S-P1 | recreated project inherits the deleted project's engine word and ML artifact | **closed** | HTTP: A id 1, train 200 (`promoted`, n=20), `engine=ml` 200, legacy pair planted, `DELETE …/permanent` 200 → settings rows `[]`; `[v2.pkl, v2.meta, legacy.pkl, legacy.meta]` = `[false,false,false,false]`; `load_model(1)=None`; B created over HTTP reuses id 1 (`id_reused=true`) → `summary.engine={"configured":"auto","effective":"rules"}`, `model.exists=false`, `classifier_meta={"exists":false}`, `predict source="rules" engine="rules"`. **Negative control** (scratch copy, removals reverted): settings `["behavior_engine_1"]`, all four files `true`, `load_model` returns a handle, B `configured="ml" effective="ml"`, `predict source="classifier" engine="ml" reason="classifier proba=1.00"` — the regression test is not vacuous. |
| S-P2 | one training request holds a worker ~3 min at the ceiling | **closed** | Service-level `behavior_model.train` on a synthetic 9 999-label / 5-group project: **6.82 s**, `trained=true`, `promoted=false`, `oof_f1=1.0` (round-1 audit: 171.5 s HTTP). Above the ceiling (10 001 labelled rows): refusal in **0.004 s**, body `error.mlTooManySamples n_samples=10001 max_samples=10000`, `_labelled_samples` called **0** times. |
| S-P3 | concurrent trainings can publish a `.pkl` and `.meta.json` from two fits | **closed** | Two same-project threads: max concurrent `_train_locked` = **1**, wall 3.48 s (thread times 1.74 s / 3.48 s → the second waited); different projects: max concurrent = **2**. Mixed pairs: `.pkl` [eat,stand,lie] + meta [eat,stand] → `load_model=None`, report `stale:true reason:"unreadable" promoted:false`, prediction `rules`; reverse direction identical; reordered classes still load. |
| S-P3 | sample ceiling checked after the whole label set is read; read models are O(all labels) | **deferred (decision 13), confirmed still present** | `count_trainable_labels` is cheap (0.0028 s → 20 on a 5 000-label project with 20 manual rows) but `ml_training_set` measured all 5 000 rows in **0.463 s** to keep 20; the ceiling guard bounds the *trainable* count, not the measurement of machine-sourced rows. This is the deferred P3, not a regression; no new signature. |

No new P0/P1/P2. New non-blocking items are under **Reliability findings** / **Notes for the owner**.

## Reliability findings

```
P3 — services/behavior_model.py:78-90 — one idle lock per project is retained forever
Exploit: py script calling behavior_model.train for N projects → len(_TRAIN_LOCKS) == N (observed 5 after 5 projects)
Impact: unbounded (by project count) in-process dict growth; ~one lock per project ever trained, never pruned
Evidence: s3_p2_perf.py on a throwaway DB → train_lock_table_size 5 after five distinct projects
Fix: prune the lock when its `acquire(blocking=False)` fails during a purge/eviction sweep, or key the locks by a bounded LRU
```

```
P3 — services/behavior_model.py:473 — a second fit waits on a plain blocking lock with no timeout, while holding its pooled DB session
Exploit: not reproduced at HTTP; two same-project threads show the second waits for the first (1.74 s at 300 samples, ~6.8 s at the 9 999 ceiling), and each waiting call already owns a `get_db` session
Impact: a `model.manage` caller firing many same-project trainings queues workers/connections; with SQLite's default 5+10 pool a burst can hold every connection while blocked (bounded per request by the fit, unbounded by queue length). Requires an authenticated `model.manage` role
Evidence: s3_p2_perf.py → same project max concurrent 1, second thread 1.74 s waited; different projects max concurrent 2; no external HTTP burst exercised
Fix: `lock.acquire(timeout=…)` → refuse 409 `busy`, or make the endpoint async/job-backed so a waiting request does not pin a DB session
```

```
P3 — tests/test_behavior_model.py:793 / corpus — the count-first guard is only a *trainable* bound, suspicion of a large measurement pass
Exploit: a project with 20 manual + 4 980 heuristic labels → count 20 (under the ceiling), then `ml_training_set` measures all 5 000 rows
Impact: a `model.manage` caller can still make one request measure a large machine-labelled corpus (the deferred O(all labels) cost); it is bounded by the project size, not the ceiling
Evidence: s3_deferred_measure.py → count 0.0028 s / ml_training_set 0.463 s for 5 000 labelled rows, 20 kept
Fix: this is decision 13's deferred item; if revisited, filter `_labelled_samples` by source before measuring
```

## Checks I ran

```
py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
  → sha256:6a8f484e…d92d00357 (matches the pre-audit hash; recomputed after all probes)
py -3.13 -m pytest -q tests/test_behavior_model.py tests/test_behavior_recompute.py
  → 39 passed in 39.83s
py -3.13 -m pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py tests/test_csp.py
    tests/test_csrf.py tests/test_rbac_bulk_rename.py tests/test_rbac_complete.py
    tests/test_path_traversal.py tests/test_zip_bomb.py tests/test_permissions.py
    tests/test_permissions_api.py tests/test_download_limit.py tests/test_login_xff.py
    tests/test_safe_http_client.py tests/test_route_permissions_16.py
  → 112 passed in 32.98s
py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py tests/test_behavior.py
    tests/test_behavior_bbox.py tests/test_behavior_rules.py tests/test_behavior_calibration.py
    tests/test_behavior_review.py tests/test_behavior_rules_project31.py tests/test_keypoint_canonical.py
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
  → 259 passed in 14.13s
py -3.13 -m pytest -q tests/test_purge_projects.py tests/test_purge_full.py tests/test_orphan_keypoints.py
    tests/test_backend_integrity.py tests/test_keypoint_schema_history.py tests/test_behavior_calibration.py
  → 61 passed, 1 skipped in 16.73s   (skip: symlink creation unavailable on Windows, pre-existing)
py -3.13 scripts/check_ui_rules.py → OK; every counter at/under baseline (main_js_lines 11756)
py -3.13 scripts/check_i18n.py → OK: no new untranslated strings (baseline 0)
py -3.13 "%TEMP%\opencode\s3_p1_repro.py" <repo> <tmp>  (live tree)
  → P1 CLOSED (A settings [], 4/4 files gone, B id_reused true, auto/rules, predict rules)
py -3.13 "%TEMP%\opencode\s3_p1_repro.py" <scratch: removals reverted>
  → exploit REPRODUCED (settings ["behavior_engine_1"], 4/4 files true, B ml, predict classifier proba=1.00)
py -3.13 "%TEMP%\opencode\s3_p2_perf.py" <repo> <tmp>
  → ceiling 9999 = 6.82 s; refusal >ceiling = 0.004 s, labelled reads 0; same-project max 1,
    different-project max 2; crash → lock released, retrain 1.37 s, not alive after 30 s; locks=5
py -3.13 "%TEMP%\opencode\s3_gate_paths.py" → mixed pair both directions stale/unreadable → rules;
    reordered meta loads; purge A removed / B kept; artifact_path("1/../../evil")=ValueError, inside DATA_ROOT;
    _remove_file_safe refuses a file outside DATA_ROOT
py -3.13 "%TEMP%\opencode\s3_corrupt.py" → 5 × classifier_report stale/unreadable, _unpickle calls = 1,
    load_model None
py -3.13 "%TEMP%\opencode\s3_deferred_measure.py" → count 0.0028 s/20, ml_training_set 0.463 s/5000 rows
git diff 42dd376 -- security.py app.py models.py schemas.py services/pipeline_service.py
    services/settings_service.py js/components js/api.js  → empty (frozen surface untouched)
git diff 42dd376 -- js/features/behavior-panel.js | findstr innerHTML insertAdjacentHTML eval  → no sink
pip-audit → not installed; semgrep → not installed; neither installed by me
```

## Not verified

- CSRF double-submit was not re-probed in team mode this round; `security.py` and `app.py` show an empty diff and the round-1 team-mode probe (403 without `X-Requested-With`, 403 token mismatch, 200 with both) remains the evidence for the unchanged middleware. No server on `:8010`/`:8000` was started, stopped or probed; all probes were in-process `TestClient`/service calls with a throwaway `DATA_ROOT` and DB.
- Thread-pool saturation and DB-pool exhaustion under an HTTP burst were not exercised (the lock P3 above is a mechanism, not a measured outage).
- The purge's post-commit file removal has no row-identity check (unlike `remove_schema_backups`); a project that reuses the id and finishes a fit in the commit→unlink window could in principle lose the new artifact. The window is milliseconds and a fit is seconds; not reproduced — a suspicion only.
- Multi-process/worker behaviour: the lock and all caches are per process (ADR-0008 scope), not exercised.

## Notes for the owner

- Best-effort artifact removal: if an unlink fails (host-level failure), the `settings`/project rows are already gone, so no row survives, but a promoted `.pkl` could remain and a reused id would use it under `auto`. This is the mandated DB-first/disk-second contract; recorded so it is a known residual, not a new defect.
- `_LOAD_CACHE` keeps one handle per project until that project's file changes; same class of memory note as `_TRAIN_LOCKS`, bounded by project count.
- The new `count_trainable_labels` is an upper bound (labels, not measurable keypoints): a project with >10 000 trainable rows but ≤10 000 measurable ones is refused on the bound. Documented by the fixer; acceptable.
- The 200 `train_classifier` body still returns the absolute artifact `path` (contract-required, as round 1 noted).
- `tests/conftest.py` still sets `CSRF_STRICT=0` suite-wide, so the double-submit cookie layer of the two new writes remains covered only by the manual probe, not by a committed test.
