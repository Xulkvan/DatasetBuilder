# implement-backend — 2026-12-13-behavior-v2-s1

**Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s1/brief.md`
**Plan:** `docs/behavior-v2-plan.md` §S1 (tasks 1–24), §3.2, §3.3, §3.7, §5
**Base commit:** `568e0c9` · **Interpreter:** `py -3.13` (3.13.1)

## Status

done

One acceptance number needed a judgement call and is flagged in
`## Open questions` (legacy agreement with motion versus without), plus two
notes: the fast suite has one **pre-existing** red test unrelated to this stage,
and I edited one test file that is outside the brief's file list but neither
read-only nor owned by anyone else (details in `## Deviations from the brief`).
Everything the brief names as checkable is green and measured below.

## Files changed

- `services/behavior_geometry.py` — **created**: the one deterministic
  `measure()` of `(keypoints, bbox, motion)` into torso-length units, plus
  `feature_names()` / `feature_vector()` and the re-exported
  `FEATURE_SCHEMA_VERSION` (tasks 1–9).
- `services/motion_service.py` — added `torso_center()` (head excluded) and
  `_frame_dt_sec()`; `_check_motion` now returns `dt_sec` and centres on the
  torso, keeping `delta/from/to/frame_gap/center_source/bbox_moved_ratio`
  (task 10–11); `_check_motion_batch` untouched.
- `services/behavior_service.py` — `canonical_by_name` added to
  `_behavior_features` and `_try_classifier`; nothing else (task 21, bug 6).
- `config.py` — the seven `BEHAVIOR_*` constants from the stage, next to the
  existing behaviour block.
- `routers/behavior.py` — **created**: all seven behaviour endpoints at their
  byte-identical paths (task 15), with `get_current_user` +
  `check_image_access` on `predict_behavior`.
- `app.py` — deleted the local `PredictBehaviorIn` duplicate and the
  `predict_behavior` handler, mounted `behavior.router`; 3475 → 3447 lines.
- `routers/ml.py` — deleted `behavior_audit`, `calibrate` POST/DELETE,
  `thresholds`; 462 → 390 lines.
- `routers/projects.py` — deleted `train_classifier`, `classifier_meta`;
  1280 → 1252 lines.
- `routers/images.py` — `_behavior_source_for_save()` and its use in both
  `save_annotations` branches (task 20, bug 5).
- `scripts/behavior_eval.py` — **created**: read-only offline evaluation,
  `--json`, `--dump-fixture` (task 12).
- `tests/test_behavior_geometry.py` — **created**: tasks 1–9 + fixture shape.
- `tests/test_motion_time.py` — **created**: tasks 10–11.
- `tests/test_behavior_api.py` — **created**: tasks 16–19, 22, 23.
- `tests/test_behavior_source.py` — **created**: tasks 20–21.
- `tests/fixtures/behavior_project31.json` — **created** by
  `--dump-fixture` from the live database (task 13), 24 records.
- `tests/test_behavior_audit_thresholds.py` — three lines: the spy target moved
  from `routers.ml` to `routers.behavior` (see `## Deviations from the brief`).
- `services/route_permissions.py` — **verified only, unchanged**: every moved
  path is already registered (lines 47, 48, 49, 182, 191, 192, 245, 246, 311).
- `docs/agents/runs/2026-12-13-behavior-v2-s1/implement-backend.md` — this
  report.

## What changed

**A. Measurement and time**

1. **Scale** → `measure()` divides every pose number by `body_len`
   (withers→hip, else `0.6·hypot(bbox.w, bbox.h)`); `test_scale_does_not_change_pose_ratios`
   compares a rig with itself ×0.5 at `abs=1e-9`.
2. **Shift** → same test pattern with all `x,y` and the bbox moved by −0.1
   (`test_shift_does_not_change_pose_ratios`).
3. **Lost `withers`** → `missing` lists it, `body_len` falls back to the bbox,
   `nose_drop` still measured from `hip`, `spine_tilt` becomes `None`
   (`test_lost_withers_falls_back_to_the_bbox`).
4. **Empty input** → `measure([], None, None)` gives all-`None`, `quality == 0.0`,
   an all-`nan` `feature_vector`.
5. **Visibility** → the matcher's 0.5 floor is the only rule; a 0.4 point is
   reported in `missing` (`test_invisible_point_is_ignored`).
6. **Canonical names** → `p1/p2/p3` + `{"p1":"nose",…}` measure identically to
   `nose/withers/hip`; unresolvable names stay out of `visible`.
7. **Time** → `speed = displacement / dt_sec` with `dt_sec` from
   `motion["dt_sec"]`, else `frame_gap / motion["fps"]`, else `frame_gap`
   (0.25 vs 0.5 in the two documented cases).
8. **Degenerate bbox** → `w == h == 0` yields `body_len is None`, `aspect is
   None`, no division (`test_degenerate_bbox_does_not_divide_by_zero`).
9. **Feature order** → `feature_names()` is one frozen tuple of 15 fields;
   `feature_vector()` maps `None` to `nan` (not `0.0`, so S3 can impute honestly).
10. **`dt_sec`** → `abs(cur.timestamp_sec − prev.timestamp_sec)` when both are
    set and the gap is positive, else `frame_gap / video.fps`, else
    `frame_gap`; `bbox_moved_ratio` untouched. Measured in `tests/test_motion_time.py`
    for 0.0/3.0 s → 3.0, fps 2.0 + gap 2 → 1.0, no fps + gap 2 → 2.0.
11. **Headless centre** → `torso_center()` averages only
    `withers/mid_spine/hip/tail_base`; a frame where only the nose moves gives
    `delta == 0.0` and `speed == 0.0`, while `_get_stable_center` (kept for
    `_check_motion_batch`) still moves 0.3 — the defect, pinned.
12. **`scripts/behavior_eval.py`** → `--project N --engine legacy` prints image /
    annotation / labelled / evaluated counts, per-class labels, predicted
    classes, `agreement`, the confusion matrix and the other motion path's
    agreement; `--json` is the same report machine-readably; `--dump-fixture`
    writes `{annotation_id, image_id, group, behavior, bbox, points[]}`. One
    session, `SELECT` only, `rollback()` + `close()` in `finally`, keypoints
    fetched in chunks of 500.
13. **Fixture** → `tests/fixtures/behavior_project31.json`, 24 records, 55 442
    bytes, generated from project 31 and committed as data.
14. **Regression** → the four named suites are green (see `## Verification`).

**B. Router, bugs, label source**

15. **Move** → `routers/behavior.py` holds all seven endpoints with identical
    method, path and response body. `predict_behavior` now takes
    `user: dict = Depends(get_current_user)` and calls
    `check_image_access(db, image_id, user)`; the project id still comes from
    `img.project_id`. The local `PredictBehaviorIn` shadow is gone, so the
    schema's `bbox` reaches the predictor.
16. **No duplicates** → each moved `(method, path)` is registered exactly once
    (flat walk over FastAPI's `_IncludedRouter` wrappers) and present in
    `app.openapi()["paths"]`; every moved endpoint answers (200/200/200/200/200/400/200).
17. **bbox reaches** → `diag.bbox_provided is True`, `deprecated` absent.
18. **No bbox** → `deprecated is True`, `diag.bbox_provided is False`.
19. **Project from the image** → a monkeypatched `_get_thresholds_cached` only
    ever sees the image's own project id (`set(seen) == {A}`, `B not in seen`).
20. **`behavior_source`** → unchanged label keeps the stored source; changed
    label without a request value → `manual`; changed label with a valid value →
    that value; new annotation with a label → `manual`; `behavior=None` → the
    stored source is never nulled; junk source → `manual`.
21. **Canonical names in the classifier** → `_behavior_features` and
    `_try_classifier` accept and forward `canonical_by_name`; with
    `{"p1":"nose"}` and a substituted loader the call returns
    `source="classifier"` and the nose slot is real evidence, not `-1.0`.
22. **Access** → in team mode: no session → 401, annotator without the project →
    403, admin → 200.
23. **Rights** → `match_permission` returns the §3.7 permission for all seven
    paths (`model.inference` ×3, `annotation.write` ×2, `model.manage`); no path
    string was added, renamed or removed.
24. **Regression** → all previous behaviour tests and `tests/test_idor.py` are
    green.

## Contract touched

`none` — every moved endpoint keeps its method, path and response keys; no new
`/api/` path, no field added or removed, no status code changed, no DB column or
migration. Three additive behaviours are worth naming because a client can see
them:

- `predict_behavior` now returns 401/403 for a caller without a session or
  without access to the image's project (previously only the RBAC role check
  applied; local mode is unchanged);
- `predict_behavior` honours a supplied `bbox`, so a request that used to get
  `deprecated: true` now gets a bbox-relative answer (bug fix, backward
  compatible: the field was already in `schemas.PredictBehaviorIn`);
- `_check_motion` returns one extra key, `dt_sec` (additive; all previous keys
  keep their meaning).

## Threat surface

- **IDOR / permissions** — `POST /api/images/{id}/predict_behavior` gained
  `check_image_access`, which is the same server-side project check the other
  image endpoints use; a user with no access to the project now gets 403 instead
  of a prediction. RBAC paths are unchanged, so nothing widens.
- **Fail-closed routes** — no path string changed and no new `/api/` route
  appeared, so `match_permission` cannot start answering `__deny__` for a moved
  endpoint; verified per path in `tests/test_behavior_api.py::TestRbacTable`.
- **Secrets / PII in logs or responses** — the eval script prints only ids,
  class names and counts; no absolute path, no annotation coordinates of a
  person, no session data. Nothing new is logged by the router.
- **Read-only database access** — `scripts/behavior_eval.py` is the only new
  writer-capable handle; it never calls `commit()`, and `rollback()` + `close()`
  run in `finally`. That read is owner-approved (plan §0.4).
- **No security weakening**: no CSP/CORS/CSRF/`security.py` change, no
  permission removed, no route made public.

## Skills used

`none` — the bug causes were already pinned in the brief's verified facts, the
plan fixed the formulas, and no library behaviour was in question, so no skill
was loaded beyond reading `AGENTS.md` §2/§6 and `docs/backend-doctrine.md`.

## Verification

All commands from the repository root.

| Command | Result |
|---|---|
| `py -3.13 -m pytest -q tests/test_behavior_geometry.py tests/test_motion_time.py` | **20 passed** in 1.60 s |
| `py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py` | **20 passed** in 6.03 s |
| `py -3.13 -m pytest -q tests/test_behavior.py tests/test_behavior_bbox.py tests/test_behavior_aliases.py tests/test_keypoint_canonical.py tests/test_idor.py tests/test_behavior_audit_thresholds.py tests/test_pipeline_no_video.py` | **117 passed** in 8.98 s |
| `py -3.13 -m pytest -q -m "not slow and not ml"` | **1155 passed, 4 skipped, 1 failed** in 114.70 s — the one failure is pre-existing, see below |
| `py -3.13 scripts/behavior_eval.py --project 31 --engine legacy` | `images 24 \| annotations 61 \| labelled 24 \| evaluated 23 \| unmeasurable 1`; `agreement 4/23 = 0.174`; other path `1/23 = 0.043` |
| `py -3.13 scripts/behavior_eval.py --project 31 --engine legacy --json` | same report, `agree=4`, `evaluated=23`, `agreement=0.173913…`, `agreement_other_motion={motion: "predict", agree: 1, evaluated: 23, agreement: 0.043478…}` |
| `py -3.13 -m ruff check .` | **All checks passed** |
| `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | 88 errors in 14 files / 71 source files; compared against `mypy-baseline.txt` (89 entries) by normalised message: **0 new, 1 no longer reproduced**. `mypy-baseline` is not installed in this environment, so the filter was emulated on `file:0: message` |
| `py -3.13 scripts/check_ui_rules.py` | emoji 0 · inline_css 285 · important_css 64 · patch_tags 265 · raw_hex_css 48 · cyrillic_html 0 · window_globals 513 · main_js_lines 11803 — **no counter moved**, `OK: no UI debt regression` |
| `py -3.13 scripts/check_i18n.py` | **0**, `OK: no new untranslated strings` |
| `py -3.13 scripts/check_agent_roster.py` | `agent roster: clean (8 agents, 7 subagents)` |
| `Select-String -Path app.py -Pattern "def predict_behavior"` | **0** occurrences |
| `Select-String -Path routers/ml.py -Pattern "behavior/calibrate"` | **0** occurrences |
| `@(Get-Content app.py).Count` vs `git show HEAD:app.py` | **3447** vs 3475 — shrank by 28 |
| `routers/ml.py`, `routers/projects.py` | 462 → 390, 1280 → 1252 |
| `git diff --stat services/behavior_service.py` | 2 hunks, `canonical_by_name` only (signatures + the two forwarded calls) |
| `git diff --stat services/route_permissions.py` | empty — verify-only |
| fixture check (`json` load + `canonical_keypoints`) | 24 records; **23** with a visible `nose` (visibility ≥ 0.5) **and** a visible spine point; 13 stand / 10 eat / 1 walk; groups `animal:1…animal:6` |

`python` on PATH is 3.15 with no packages, so the brief's `python scripts/…`
commands were run as `py -3.13 scripts/…` (same scripts, same output).

**Pre-existing failure, not caused by this stage:**
`tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`
hashes `docs/design/apple-pro-shell/action-manifest.json` and compares it to a
pinned `84d2a5…`. The file is untouched (`git status` reports no modification),
and `git show HEAD:docs/design/apple-pro-shell/action-manifest.json` already
hashes to `dc3112…` — the same digest the working copy produces — so the test is
red at `568e0c9` as well. Fixing it means re-pinning an owner-approved digest,
which is explicitly not mine to do.

## Acceptance

1. **All S1 tests green (new and existing `test_behavior*`,
   `test_keypoint_canonical`, `test_idor`) — pass.** 20 + 20 + 117 passed; the
   fast suite is green apart from the pre-existing manifest test above.
2. **`scripts/behavior_eval.py --project 31 --engine legacy` prints agreement in
   0.15–0.20 — pass.** `4/23 = 0.174` (denominator `evaluated`: labelled
   annotations the engine answered; 24 labelled, 1 `need_nose` → 23). The 24-wide
   fraction over the same run is `4/24 = 0.167`. Both are printed by
   `--json`/text as separate counts, and `--motion predict` reports `1/23` — see
   `## Open questions`.
3. **Fixture: 24 records, 23 with `nose` + a spine point — pass.** 24 records;
   23 have a visible (`visibility ≥ 0.5`, canonical) nose and at least one of
   `withers/mid_spine/hip/tail_base`. The 24th (`annotation_id 17779`) carries a
   nose *row* with visibility < 0.5, which is why a raw-name count says 24/24 —
   measured evidence is the meaningful count and matches the plan's "23 frames
   with usable points".
4. **Predictions unchanged — pass.** `predict_behavior_from_keypoints` is
   untouched; `git diff services/behavior_service.py` contains only the two
   `canonical_by_name` signatures, their docstrings and the two forwarded calls.
   No threshold, rule, order or constant changed.
5. **`def predict_behavior` in `app.py` → 0; `app.py` shorter — pass.** 0
   occurrences; 3475 → 3447 lines.
6. **`behavior/calibrate` in `routers/ml.py` → 0 — pass.**
7. **bbox test green (bug 1) — pass.** `tests/test_behavior_bbox.py` green, plus
   two new HTTP tests (`bbox` → `diag.bbox_provided is True`, no `deprecated`).
8. **`behavior_source` = `manual` on a human change (bug 5) — pass.** Five cases
   in `tests/test_behavior_source.py`, including "stored source survives an
   omitted field" and "`behavior=None` never nulls it".
9. **`_try_classifier` sees canonical names (bug 6) — pass.**
   `{"p1":"nose"}` + substituted loader → `source="classifier"`, nose slot is
   normalised evidence.
10. **All routes on their old paths, no OpenAPI duplicates — pass.** Seven
    `(method, path)` pairs registered exactly once and present in
    `app.openapi()["paths"]`; every endpoint answers its documented status. Note:
    4 *unrelated* pre-existing duplicate `(GET|POST /api/videos/{video_id}/track/*)`
    pairs exist at `568e0c9` (FastAPI already warns about them at import); they
    are not part of this stage and were left alone.
11. **`scripts/check_agent_roster.py` green — pass.** `clean (8 agents, 7 subagents)`.

## Deviations from the brief

1. **`tests/test_behavior_audit_thresholds.py` edited (3 lines) — outside the
   brief's file list.** It spied on `routers.ml.predict_behavior_from_keypoints`;
   after the move, `behavior_audit` calls the service from `routers.behavior`, so
   the spy saw nothing (`captured == {}`) although the handler still passes
   `project_id` and `db`. I re-pointed the spy at `routers.behavior` and left
   every assertion, fixture and docstring intact. The alternative — having
   `routers/behavior.py` reach into `routers.ml` for a service function purely to
   satisfy a patch target — would be hidden coupling and was rejected. The file
   is neither in the read-only set nor in anyone else's half. Revert it if you
   prefer to accept the coupling instead.
2. **`scripts/behavior_eval.py` has a `--motion {audit,predict}` flag, default
   `audit`.** Rationale and the number both ways are in `## Open questions`;
   the docstring states what each path is and the text output always prints the
   other path's agreement, so nothing is hidden behind the default.
3. **`dt_sec` timestamp rule read as "both timestamps known and the gap is
   positive", not "both values > 0".** Stage §3.3 says "оба заданы и > 0", task 10
   requires 0.0 and 3.0 to give `dt_sec == 3.0`. A frame at `timestamp_sec == 0.0`
   is a normal first frame (`idx / extract_fps`), so requiring `> 0` would
   ignore it and silently fall back to `frame_gap / fps`. The plan's wording and
   its own test cannot both hold; I kept the test and documented the reading in
   `_frame_dt_sec`.
4. **Fixture `group` is a prefixed string** (`"animal:6"`, else `"video:3"`, else
   `"image:912"`). A bare id would merge `animal_id == 1` and `video_id == 1` into
   one CV fold — the leak §3.5 forbids. Recorded here because S2 will read the
   field.
5. **`_behavior_features` / `_try_classifier` gained the parameter but the public
   wrapper still does not pass it.** Acceptance 4 forbids touching
   `predict_behavior_from_keypoints`, so bug 6 is plumbed and proven at function
   level; wiring the override map into the classifier call is an S2/S3 decision
   (it also needs `db`, which the `/predict_behavior` handler does not currently
   pass by design — unchanged in this stage).
6. **`scripts/behavior_eval.py` accepts only `--engine legacy`.** S2 extends the
   choices to `rules|ml|auto` per its own file list; adding them now would be
   speculative.

## Blocked on the other half

none — this stage is server-only and touched no UI file.

## Open questions

1. **Which legacy agreement is the S1 gate number?** The plan §0.2 baseline
   (`4/23 = 17.4 %`) is the **no-motion** path — the same one
   `POST /behavior_audit` uses — and that is what `--engine legacy` now prints by
   default. With motion taken the way `POST /predict_behavior` takes it
   (`--motion predict`), the number on project 31 is `1/23 = 0.043`, outside the
   band, and that is true at `568e0c9` too (old centre: `2/23 = 0.087` — motion
   "rescues" one `walk` frame by accident of the head being in the centre, which
   §3.3 removes). Cause: `BEHAVIOR_WALK_DELTA = 0.06` fires on three `stand`
   frames whose torso `delta` is 0.086–0.093, so `stand → walk`; the 10
   `eat → drink` misses dominate either way. I did **not** touch the threshold,
   the rules or the eval definition. If the gate must record the predict path,
   the change is one default (`default="audit"` → `"predict"` in
   `scripts/behavior_eval.py`), and S2 should then compare rules-with-motion
   against `1/23`, not `4/23`.
2. **`tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`
   is red at HEAD** (`dc3112…` on disk vs `84d2a5…` pinned). Re-pinning is an
   owner decision; I left both the file and the constant alone.

## Next-step risk

`BEHAVIOR_WALK_DELTA` / `BEHAVIOR_ACTIVE_*` are still frame-relative while the
new measurements are torso-relative, so S2 must move the motion rules onto
`measurements.speed` and re-baseline the project-31 number, or the "before/after"
comparison will not mean the same thing.
