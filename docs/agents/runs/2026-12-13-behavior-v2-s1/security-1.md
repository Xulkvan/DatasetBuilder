# security-1 — behavior-v2-s1

- **Mode:** diff, base `568e0c9`, tree = `git diff HEAD` + all untracked files
- **Tree-SHA256 (recomputed):** `sha256:1442141f423b285c7a50d1ba0309c03eb03e7b1810254b31f85fd64094efb97f`
  — identical to the orchestrator's recorded value, so this audit is valid.

## Mode

diff

## Verdict

`PASS WITH NOTES`

## Scope covered

| In-scope area (`SECURITY.md`) | Method |
|---|---|
| Authentication / session / CSRF bypass | Read `app.py::_global_auth_middleware` (829-933) and `security.py:95-129`; live probes on every moved write (headerless POST/DELETE → 403 `CSRF check failed`; anonymous → 401) |
| RBAC bypass / privilege escalation | Diffed each of the seven handlers against its old body; `match_permission` for all seven pairs; team-mode probe as an unprivileged `annotator` (all seven → 403) and as `admin` (all seven → 200) |
| IDOR (project / image / annotation) | Read `check_image_access` / `check_project_access` call sites; probe: annotator with no membership → 403 on `predict_behavior`, `behavior_audit`, `calibrate` POST+DELETE, `thresholds`, `train_classifier`, `classifier_meta`; non-existent image → 404 |
| SSRF (import, webhooks, stream URLs) | Not touched: no new outbound HTTP call, no URL parameter. The only new I/O is `SELECT` on the local DB |
| Path traversal / zip-slip / zip-bomb | Not touched. Checked the two new path uses: `MODEL_DIR/behavior_clf_project_{int}.pkl` (path param is `int`) and `scripts/behavior_eval.py --dump-fixture PATH` (operator-supplied absolute path, local shell only) |
| Stored XSS | All moved responses are JSON: numbers, vocab-constrained `behavior`, and `visible_names` (echo of client-supplied strings, shipped before this diff). No HTML sink added |
| API v2 data leakage with `API_KEY` | No `/api/v2/*` path touched; moved endpoints stay under `/api/` and still require a session. `/api/v2/` remains the only middleware-exempt prefix |
| Secret leakage via logs / exports / backups | Read every new log/print site (`routers/behavior.py`, `scripts/behavior_eval.py`); `unhandled_exception_handler` returns a support code when `DEBUG=0`; the committed fixture carries coordinates and integer ids only — no filenames, paths, usernames or tokens |
| Reliability: races, unbounded work, blocking calls, leaks, error paths | Diffed `save_annotations` derivation order and its transaction; read `_collect` / `train_behavior_classifier` / `_frame_dt_sec` for cost and ceilings; probed malformed bodies; checked `finally: rollback()/close()` in the script and per-request sessions |

Out of scope and not re-opened: in-memory rate limiter (ADR-0008), `/api/docs` in production, host/administrator compromise.

## Findings

none

## Reliability findings

```
P3 — routers/behavior.py:51-53 — non-numeric `visibility` answers 500, not 422
Exploit: authenticated POST /api/images/{id}/predict_behavior with {"keypoints":[{"name":"nose","x":0.4,"y":0.8,"visibility":"abc"}]}
Impact: uncaught ValueError inside the endpoint; 500 + full traceback in the error log. No data leak (the prod body is a support code) and no state change. The identical line lived in app.py:1773 before the move — carried, not introduced.
Evidence: TestClient probe with raise_server_exceptions=False → 500 {"detail":"Внутренняя ошибка. Код для поддержки: 0c7233e6"}; log "ValueError: could not convert string to float: 'abc'" at routers/behavior.py:53. Malformed `bbox` (lists/dicts/null/"nan"/w=h=0) and 2000 keypoints all answered 200 — only `visibility` raises.
Fix: type `visibility`/`x`/`y` in schemas.PredictBehaviorIn, or use the guarded `_validate_kps`-style conversion, so the request is 422 before the endpoint runs.
```

```
P3 — scripts/behavior_eval.py:112-134, 179-201, 279-283 — no row ceiling, and the project is walked three times
Exploit (suspicion): operator runs `py -3.13 scripts/behavior_eval.py --project <large-id> --motion predict` against the live MySQL while the app is serving
Impact: `_collect` materialises every annotation and all of its keypoints with no LIMIT, and `main` calls `evaluate` twice plus `_fixture_records`; `--motion predict` adds 3-4 queries per annotation (`_check_motion` plus the new `_frame_dt_sec` Video lookup). On a large project that is a memory peak and a query storm against the production DB. Project 31 (24 rows) is instant.
Evidence: code reading only — not reproduced at scale. Read-only claim does hold: `_collect`, `_get_thresholds_cached`, `canonical_overrides_cached` and `_check_motion` are SELECT-only; `finally: db.rollback(); db.close()` is present.
Fix: page the project (`yield_per`/`--limit`), reuse one `evaluate` result for the fixture, batch the motion lookup. Confirm with a `--project` carrying >50k boxes on a non-production copy.
```

```
P3 — routers/images.py:589-604 — provenance is client-assertable when the label changes
Exploit: any user with `annotation.write` on the project sends POST /api/images/{id}/annotations with {"id":7,...,"behavior":"eat","behavior_source":"classifier"}
Impact: a human edit can be recorded as a machine label (and a machine label as `manual`). `Annotation.behavior_source` is the field the S3 gate and the manual/heuristic statistics read, so a client can bias them. Requires the label to change; unchanged rows keep the stored value.
Evidence: tests/test_behavior_source.py::test_changed_behavior_honours_a_named_source asserts ("eat","classifier") after that exact request; project scoping of `annotation.write` confirmed by the team-mode probe. Explicitly required by the brief ("a request names a valid source, for import/pipeline/API v2"), hence P3 and not a defect.
Fix: if provenance must stay trustworthy, derive it server-side per caller (pipeline/import endpoints know they are machine sources) instead of accepting it on the generic save path.
```

```
P3 — services/behavior_service.py:545-568 via routers/behavior.py:134-147 — training runs synchronously in the request path with no row ceiling
Exploit (suspicion): a `model.manage` user POSTs /api/projects/{id}/behavior/train_classifier on a project with tens of thousands of labelled boxes
Impact: the handler fits RandomForestClassifier(n_estimators=200, n_jobs=-1) inside the request, after loading every annotation and one Keypoint query per annotation (N+1). Plan §4 allows sync training only up to 10k rows and requires a refusal above it; nothing enforces that ceiling, so one request can block a worker for minutes with no timeout.
Evidence: code reading of `train_behavior_classifier` (no LIMIT, N+1 keypoint query, `clf.fit` before the response); the 400 path I exercised was only the "<20 samples" branch.
Fix: cap the sample query and return the documented refusal above the cap; confirm by timing a 50k-box project through the endpoint.
```

## Checks I ran

- `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md` → `sha256:1442141f423b285c7a50d1ba0309c03eb03e7b1810254b31f85fd64094efb97f` (matches the recorded hash)
- `py -3.13 -m ruff check .` → `All checks passed!`
- `py -3.13 -m pytest -q tests/test_behavior_geometry.py tests/test_motion_time.py` → 20 passed
- `py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py` → 20 passed
- `py -3.13 -m pytest -q tests/test_behavior.py tests/test_behavior_bbox.py tests/test_behavior_aliases.py tests/test_keypoint_canonical.py tests/test_idor.py tests/test_behavior_audit_thresholds.py` → 116 passed
- `py -3.13 -m pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py tests/test_csp.py tests/test_csrf.py tests/test_path_traversal.py tests/test_zip_bomb.py tests/test_permissions.py tests/test_download_limit.py tests/test_login_xff.py tests/test_safe_http_client.py tests/test_route_permissions_16.py` → 97 passed
- `py -3.13 -m pytest -q -m "not slow and not ml"` → `1 failed, 1155 passed, 4 skipped`. The failure is `test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`: `docs/design/apple-pro-shell/action-manifest.json` is byte-identical to HEAD (`git diff HEAD --name-only` → empty) and its LF-normalised hash equals the pinned `84d2a5…`; the raw hash is `dc31…` only because `core.autocrlf=true` checks it out with CRLF. Pre-existing, not caused by this diff.
- `py -3.13 -m pip_audit -r requirements.txt` → **not installed** (`No module named pip_audit`); no dependency change in this diff
- `semgrep` → **not installed** (neither the console script nor `python -m semgrep`); not run
- `grep -n behavior services/route_permissions.py` → the seven `(method, path)` pairs are present with the expected rights (`model.inference` ×4, `model.manage` ×1, `annotation.write` ×2); `services/route_permissions.py` is unmodified by this diff
- Probe (TestClient, temp sqlite, `AUTH_MODE=team`): `annotator` without project membership → **403 on all seven** moved endpoints; no session → **401 on all seven**; `admin` → 200; missing project → 404. (Requested by the plan's task 22 only for `predict_behavior`; I ran it for all seven because a router move is where a guard gets dropped.)
- Probe (TestClient, `AUTH_MODE=team`, no `X-Requested-With`): POST `predict_behavior`, POST/DELETE `calibrate`, POST `train_classifier` → **403 `CSRF check failed`** — CSRF still covers the moved writes
- Probe (TestClient, local mode, `raise_server_exceptions=False`): malformed `bbox` (list/dict/null/"nan"/`w=h=0`) → 200; 2000 keypoints → 200; `visibility:"abc"` → 500 (see P3-1); missing image → 404
- Examined `tests/fixtures/behavior_project31.json`: 24 records, keys `annotation_id, image_id, group, behavior, bbox, points`; points carry `name/x/y/visibility` only. No paths, usernames, emails, tokens or model artefacts
- `git diff services/behavior_service.py` → only the two signature changes, their docstrings and the forwarding of `canonical_by_name`; no threshold, rule, order or constant moved (acceptance 4 holds)
- Examined the only modified test, `tests/test_behavior_audit_thresholds.py`: the spy moved from `routers.ml` to `routers.behavior`; assertions untouched. No test was skipped, weakened or deleted (grep for `skip`/`xfail` in the new behaviour tests finds only one pre-existing `parametrize`)

## Not verified

- `pip-audit` and `semgrep` are not installed, so dependency advisories and the CI rule set were not reproduced here.
- I did not run `scripts/behavior_eval.py` against the application database or touch `:8000`; the read-only claim is established by reading every query path, not by observing MySQL's general log.
- The strict CSRF double-submit path (`x-csrf-token` vs `pdb_csrf`) was not exercised end to end; I only confirmed that the headerless write is rejected after the move. The middleware is path-independent (`security.py:95-129`), so the move cannot have dropped it.
- Multi-worker behaviour of the new `dt_sec`/`torso_center` path (no cache involved) and load behaviour of `train_classifier` at real scale were not measured.
- The `--motion predict` mode of the eval script was not executed, so its `1/23` figure is taken from the script's docstring, not reproduced.

## Notes for the owner

1. `services/behavior_service.py:330` still calls `_try_classifier(project_id, keypoints, bbox)` without `canonical_by_name`, and `routers/behavior.py:48` passes no `db=`, so the ADR-0025 override never reaches the model on the predict path: bug 6 is wired and unit-tested but inert for users.
2. `test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision` is red from a CRLF checkout only; the pinned hash is correct for LF. Worth making that test hash-normalised.
3. `tests/test_behavior_api.py::TestAccessControl` reloads `config` and `app` mid-suite; it passes because conftest restores config per test, but module-level `app`/`client` objects in other files then point at a different instance — a test-isolation hazard, not a security one.
4. The moved `thresholds` / `reset_calibration` handlers use `check_project_access` but no `require_permission(...)` dependency and rely on the middleware (accepted by plan §3.7, noted for AGENTS.md §6).
5. The committed fixture carries live image/annotation ids from project 31 (approved by plan §0.4); worth a thought before the repository is made public.
