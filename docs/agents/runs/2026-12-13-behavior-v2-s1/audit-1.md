# audit-1 — 2026-12-13-behavior-v2-s1

**Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s1/brief.md`
**Implementer report:** `docs/agents/runs/2026-12-13-behavior-v2-s1/implement-backend.md`
**Base commit:** `568e0c9` · **Audited tree:** uncommitted working tree (`git diff HEAD` + every untracked file)
**Interpreter:** `py -3.13` (3.13.1)

## Verdict
**PASS WITH NOTES**

## Tree-SHA256
`sha256:1442141f423b285c7a50d1ba0309c03eb03e7b1810254b31f85fd64094efb97f`

Recomputed with `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`; it matches the orchestrator's recorded value exactly, so the tree did not move before or during the audit.

## Acceptance re-check

1. **All S1 tests green (new and existing `test_behavior*`, `test_keypoint_canonical`, `test_idor`) — pass.** `py -3.13 -m pytest -q tests/test_behavior_geometry.py tests/test_motion_time.py` → `20 passed`; `... tests/test_behavior_api.py tests/test_behavior_source.py` → `20 passed`; `... tests/test_behavior.py tests/test_behavior_bbox.py tests/test_behavior_aliases.py tests/test_keypoint_canonical.py tests/test_idor.py tests/test_behavior_audit_thresholds.py tests/test_pipeline_no_video.py` → `117 passed`. The full fast suite has one red test, `test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`, which is pre-existing and unrelated (see check 13 and P3-3).
2. **`behavior_eval.py --project 31 --engine legacy` prints agreement in 0.15–0.20 — pass.** Actual output: `images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1`, `labels: eat 10, stand 13, walk 1`, `agreement 4/23 = 0.174`, `other motion path (predict): agreement 1/23 = 0.043`. The denominator is `evaluated` = labelled frames for which the engine produced a class (24 labelled, 1 `need_nose` → 23); the 24-wide fraction over the same run is `4/24 = 0.167`. Both are printed. Caveat: the default `--motion audit` path omits motion, while the brief's binding clarification defines `--engine legacy` with motion as `predict_behavior` takes it; with motion the number is `1/23 = 0.043` (outside the band). The script prints both; the definition conflict is P2-1, for the owner.
3. **Fixture: 24 records, 23 with `nose` + a spine point — pass.** My own count (no reliance on the report): 24 records, unique annotation ids; filtering each record's own points at `visibility >= 0.5`, 23 have a nose and at least one of `withers/mid_spine/hip/tail_base`. The 24th (`annotation_id 17779`, `stand`) has a nose row at `visibility 0.0`; a raw-name count therefore says 24/24, while the plan's "23 кадра с пригодными точками" (§0.2) matches the usable count. A fresh `--dump-fixture` from the live DB is byte-identical in content to the committed fixture (`a == b` → `True`).
4. **Predictions unchanged; `git diff services/behavior_service.py` only `canonical_by_name` — pass.** The diff is two hunks: the two signatures, two added docstring paragraphs, and the two forwarded calls (`_kp_lookup(keypoints, canonical_by_name)`, `_behavior_features(keypoints, bbox, canonical_by_name)`). No threshold, rule, ordering or constant changed; `predict_behavior_from_keypoints`' body is not in the diff.
5. **`grep -c "def predict_behavior" app.py` → 0; `app.py` shorter — pass.** `Select-String` count `0`; `app.py` is 3447 lines vs 3475 at `HEAD` (28 fewer; one added `include_router` line).
6. **`grep -c "behavior/calibrate" routers/ml.py` → 0 — pass.** Count `0`; `routers/ml.py` 462 → 390 lines, `routers/projects.py` 1280 → 1252.
7. **bbox test green (bug 1) — pass.** `tests/test_behavior_bbox.py` is part of the `117 passed` run; the two new HTTP assertions (`diag.bbox_provided is True` / `deprecated` absent, and the no-bbox mirror) pass, which is only possible now that `schemas.PredictBehaviorIn.bbox` reaches the predictor.
8. **`behavior_source` = `manual` on a human change (bug 5) — pass.** All five brief cases are covered by `tests/test_behavior_source.py` (changed label no field → `manual`; changed label with `manual` → `manual`; unchanged label → stored source kept; create with label → `manual`; `behavior=None` → stored source preserved). Code walk of `routers/images.py:588-602,715-728,743-749` confirms no path can write `NULL` over a stored source: `new_behavior is None or new_behavior == previous_behavior` returns `previous_source`, and a changed label falls back to `requested_source or "manual"`. `schemas.py:61-66` still coerces anything outside `heuristic|manual|classifier` to `None` (verified by `test_invalid_source_is_not_stored`).
9. **`_try_classifier` sees canonical names (bug 6) — pass, function-level.** `_behavior_features`/`_try_classifier` accept and forward `canonical_by_name`; `test_try_classifier_reads_the_map` (real substituted loader, `{"p1":"nose"}`) returns `source="classifier"` and a nose slot that is not the `-1.0` filler. The live wrapper still calls `_try_classifier(project_id, keypoints, bbox)` without the map (`services/behavior_service.py:330`) — see P2-2; wiring it would require changing `predict_behavior_from_keypoints`, which acceptance 4 forbids.
10. **All routes on their old paths; no OpenAPI duplicates — pass.** I dumped `app.openapi()["paths"]` at `HEAD` (extracted with `git archive` to a temp dir, imported with a sqlite env) and at the working tree: 209 paths / 231 `(method, path)` operations in both; `added = []`, `removed = []`. All seven moved `(method, path)` pairs are present in both and each is registered exactly once (the route-pair count test passes).
11. **`scripts/check_agent_roster.py` green — pass.** `agent roster: clean (8 agents, 7 subagents)`.

**Stage task list 1–24:** all implemented and traceable — 1–9 `tests/test_behavior_geometry.py`; 10–11 `tests/test_motion_time.py`; 12 `scripts/behavior_eval.py`; 13 `tests/fixtures/behavior_project31.json`; 14 regression; 15 `routers/behavior.py` + `app.py` shrink; 16–19 `tests/test_behavior_api.py`; 20–21 `tests/test_behavior_source.py`; 22 access test; 23 `TestRbacTable` + unchanged `services/route_permissions.py`; 24 regression. No later-stage work was started: no `behavior_rules.py`, no calibration/engine/ML-artifact v2, no new `--engine` choices, no UI/JS/CSS change.

## Findings

**P2 — `scripts/behavior_eval.py:23-31,266-268` — the default legacy path omits motion, while the brief's binding clarification defines it with motion.** Why it matters: the acceptance command passes only because the default is `--motion audit`; with the brief-defined motion the number is `1/23 = 0.043`, outside 0.15–0.20. The plan's own §0.2 "before" number (`4/23 = 17.4 %`) is also the no-motion path, so the brief is internally contradictory. The implementer did not hide this: both paths are printed, nothing was tuned, and the conflict is in `## Open questions`. Correct fix: an owner decision before the gate — either confirm 4/23 (no motion) as the S1 baseline or make `--motion predict` the legacy default and record 1/23; do not change thresholds, rules or the engine. Evidence: command output above; `behavior_eval.py:169,266-268`; `implement-backend.md` Open question 1.

**P2 — `services/behavior_service.py:330` — bug 6 is plumbed but not wired end-to-end.** `_try_classifier(project_id, keypoints, bbox)` is the only caller (`grep` over the tree) and never receives `canonical_by_name`, so `/predict_behavior` and `/behavior_audit` still feed the shipped classifier raw dataset names; a mapped project remains noise for the model. Why it matters: acceptance 9 passes only at function level, and an owner reading "bug 6 closed" would be misled. Correct fix: S2/S3 pass the resolved `canonical_overrides_cached(db, project_id)` map into `_try_classifier` from the wrapper (the wrapper is frozen in S1). Evidence: `grep "_try_classifier("` → one production call without the parameter; `implement-backend.md` deviation 5.

**P3 — `routers/ml.py:14,17` — dead imports left by the move.** `PredictBehaviorIn` and `predict_behavior_from_keypoints` are imported but no longer referenced in the file; `pyproject.toml` per-file-ignores F401 for `routers/ml.py`, so ruff cannot catch it. Correct fix: delete the two names. Evidence: `Select-String` shows only the import lines.

**P3 — `services/behavior_geometry.py:277-284` — `motion={"delta": None}` silently becomes `displacement = 0.0`, `speed = 0.0`.** This contradicts the module's own contract ("missing evidence is `None`, never `0.0`"). It is not reachable from today's callers (`_check_motion` always returns a float delta), but S2 rules will distinguish `0.0` from "no motion". Correct fix: return `None` when `delta` is absent/non-numeric. Evidence: probe `measure(points, None, {"delta": None, ...})` → `speed=0.0, displacement=0.0`.

**P3 — `tests/test_behavior_audit_thresholds.py:72-82` — the only file edited outside the brief's file list.** Verified minimal: only the spy target moved from `routers.ml` to `routers.behavior`; the spy body, assertions, fixtures and docstrings are untouched, and the edit is justified in the report. It does not weaken the test (it still asserts that `project_id` and `db` are forwarded). Acceptable as reported; recorded for traceability.

**P3 — `scripts/behavior_eval.py:99-109` — fixture `group` is a prefixed string (`animal:6`/`video:3`/`image:912`), not the bare id §3.5 names.** The rationale (prevent `animal_id`/`video_id` collisions across folds) is sound and disclosed, but S2 calibration must know to parse the prefix. Correct fix: state the field contract in the module docstring (S2 reads it) or emit a structured group. Evidence: fixture groups `['animal:1'…'animal:6']`.

**P3 — `docs/agents/runs/2026-12-13-behavior-v2-s1/implement-backend.md:202-208` — the stated evidence for the pre-existing red test is wrong.** The report says `git show HEAD:docs/design/apple-pro-shell/action-manifest.json` hashes to `dc3112…`; it actually hashes to the pinned `84d2a5…`. The working copy is `dc3112…` because it is checked out with CRLF (`core.autocrlf=true`); normalising `\r\n`→`\n` reproduces `84d2a5…`. The conclusion (pre-existing, not caused by this change) is still correct, because neither the manifest nor the test is modified, but the explanation should be fixed. Evidence: digests printed below.

## Checks I ran

| Command | Result |
|---|---|
| `git status --porcelain` | 8 modified (`app.py`, `config.py`, `routers/images.py`, `routers/ml.py`, `routers/projects.py`, `services/behavior_service.py`, `services/motion_service.py`, `tests/test_behavior_audit_thresholds.py`) + 9 untracked (run dir, `routers/behavior.py`, `scripts/behavior_eval.py`, `services/behavior_geometry.py`, fixture, 4 tests) |
| `git diff --stat HEAD` | `8 files changed, 125 insertions(+), 147 deletions(-)`; no `js/**`, `index.html`, `style.css`, `i18n.js`, `docs/design/**`, `schemas.py`, `services/route_permissions.py`, `tests/test_shell_release_contract.py` |
| `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md` | `sha256:1442141f423b285c7a50d1ba0309c03eb03e7b1810254b31f85fd64094efb97f` (matches) |
| `py -3.13 scripts/check_ui_rules.py` | `emoji 0 · inline_css 285 · important_css 64 · patch_tags 265 · raw_hex_css 48 · cyrillic_html 0 · window_globals 513 · main_js_lines 11803` → `OK: no UI debt regression` (all at or below preflight) |
| `py -3.13 scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 0)` |
| `py -3.13 scripts/check_agent_roster.py` | `agent roster: clean (8 agents, 7 subagents)` |
| `py -3.13 -m pytest -q tests/test_behavior_geometry.py tests/test_motion_time.py` | `20 passed in 1.75s` |
| `py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py` | `20 passed in 11.26s` |
| `py -3.13 -m pytest -q tests/test_behavior.py tests/test_behavior_bbox.py tests/test_behavior_aliases.py tests/test_keypoint_canonical.py tests/test_idor.py tests/test_behavior_audit_thresholds.py tests/test_pipeline_no_video.py` | `117 passed in 8.40s` |
| `py -3.13 -m pytest -q -m "not slow and not ml"` | `1 failed, 1155 passed, 4 skipped in 125.29s` (the failure is the pre-existing manifest test; the 4 skips are environment: prometheus instrumentator ×2, symlink ×2) |
| `py -3.13 -m ruff check .` | `All checks passed!` |
| `py -3.13 scripts/behavior_eval.py --project 31 --engine legacy` | `images 24 · annotations 61 · labelled 24 · evaluated 23 · unmeasurable 1`; `agreement 4/23 = 0.174`; `motion used for 0/24 · bbox passed for 24/24`; other path `1/23 = 0.043` |
| `py -3.13 scripts/behavior_eval.py --project 31 --engine legacy --json` | `engine legacy, motion audit, labelled 24, evaluated 23, agree 4, agreement 0.173913…`; `agreement_other_motion.agree 1 / evaluated 23 / 0.043478…`; `rows 24` |
| `py -3.13 scripts/behavior_eval.py --project 31 --engine legacy --dump-fixture <temp>` | `fixture: 24 records`; JSON content identical to the committed fixture (`a == b` → `True`) |
| HEAD vs working OpenAPI (`git archive 568e0c9` + import, both sqlite) | 209 paths / 231 operations each; `added []`, `removed []`; all 7 moved pairs `HEAD CUR` |
| `match_permission` probe for the 7 moved paths | `model.inference` ×3, `annotation.write` ×2, `model.manage` ×1 — all `OK` |
| `Select-String -Path app.py -Pattern "def predict_behavior"` | `0`; `app.py` 3447 lines (HEAD blob 3475) |
| `Select-String -Path routers/ml.py -Pattern "behavior/calibrate"` | `0` |
| Fixture independent count | 24 records, ids unique; 23 with visible (`>=0.5`) nose **and** a visible spine point; 24 raw nose rows, `17779` is the `visibility 0.0` nose |
| Manifest digests | working `dc311281…5e6e`, HEAD blob `84d2a517…024f`, CRLF→LF `84d2a517…024f`; `core.autocrlf=true` |
| Geometry probes | empty input all-`None`/`quality 0.0`; degenerate bbox no division; withers==hip → `body_len None`, no ZeroDivisionError; `fps=0` → `frame_gap` seconds; `motion delta None` → `0.0` (P3-4) |
| `services/route_permissions.py`, `schemas.py`, `docs/design/**`, `tests/test_shell_release_contract.py` | `git diff HEAD` empty — unmodified |

## Notes for the owner

- The pre-existing red test is an environment artifact: the manifest is checked out with CRLF, so the raw-byte hash is `dc3112…` while the `HEAD` blob (and the pinned constant) is `84d2a5…`. Neither file is touched by this stage; fixing it is an owner decision.
- Decide the S1 gate denominator before recording the number: `4/23 = 0.174` (plan §0.2, no motion) vs `1/23 = 0.043` (brief's motion definition). The script prints both.
- Bug 6 is plumbed and tested at function level only; the live classifier still gets no canonical map — a deliberate S1 boundary, but "closed" should be read as "ready to wire".
- The audit-thresholds test edit is the only out-of-list change; I verified it moves only the spy target and keeps every assertion.
- No P0/P1: golden contracts, ratchet, i18n, security and the live OpenAPI route set are intact.
