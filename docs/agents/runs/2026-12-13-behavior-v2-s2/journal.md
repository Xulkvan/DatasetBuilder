# Run journal — 2026-12-13-behavior-v2-s2

- **Task:** plan stage `S2` of `docs/behavior-v2-plan.md` — rules v2 on torso-relative
  measurements, calibration v2 with grouped CV and a +2 pp guard, the project settings
  behaviour panel and the "check labelling" review mode.
- **Class:** planned
- **Split:** sequential (`backend-implementer` → `frontend-implementer`)
- **Audit plan:** code+visual+security (the plan says code+visual; `route_permissions.py`
  is in the diff, which makes the security audit mandatory).
- **Base commit:** `d96ea7a` (S1 closed)
- **Session:** orchestrator

## Preflight numbers (at `d96ea7a`, clean tree)

```
emoji 0 | inline_css 285 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (hard maximum 12306)
check_i18n.py 0
index.html ids 537 | unique data-actions 153 (pinned by tests/test_shell_contract.py)
```

`git status --short` clean (only the graphify advisory note). `:8010` down.

## Preflight facts

- `py -3.13` = 3.13.1 with sklearn 1.8.0, numpy 2.2.5, sqlalchemy 2.1.4, fastapi 0.143.0.
  Plain `python` is 3.15 without the packages; every python command is `py -3.13`.
- `GroupKFold` and `f1_score` import under that interpreter.
- The plan's own formulas on `tests/fixtures/behavior_project31.json` give
  **18/23 = 0.783** and **5** disagreements (2 stand→eat, 1 stand→lie, 1 eat→stand,
  1 walk→stand) + 1 frame without a nose. The plan's acceptance 9 said 4; the owner
  answered on 2026-12-13 that the formulas win and the matrix is pinned as measured.
- The demo data root `%TEMP%\pdb-baseline` was absent, so `demo_instance.ps1 -Start` would
  exit 3. The owner authorised the orchestrator to seed it itself on 2026-12-13.
- `tests/test_shell_contract.py` pins 537 ids and 153 unique `data-action` values in
  `index.html` and is **not** in the stage's file list; the brief's UI design keeps both
  counts identical instead of editing the pin.

## Demo instance

- `powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Start -Python
  "C:\Program Files\Python313\python.exe"` on 2026-12-13 → `demo :8010 started`
  (`DATA_ROOT=%TEMP%\pdb-baseline`, sqlite, log `...\logs\demo-8010.log`). Default
  `-Python python` would pick 3.15 without packages, hence the explicit interpreter.
- Seeded by the orchestrator (owner-authorised) with `tests/fixtures/behavior_project31.json`:
  project 1 "S2 demo behaviour" — 24 images, 24 labelled annotations, keypoints, all
  `behavior_source` NULL (13 stand / 10 eat / 1 walk, groups animal:1..6); project 2
  "S2 demo empty" — no images, for the review/panel empty state. Images are generated
  640×640 JPEGs under `uploads/s2demo/`, one rectangle per annotation bbox.
- `/api/health` 200 and `/api/projects` lists both projects. No repo file was created for
  the seed; it ran through stdin under `DATA_ROOT`/`DB_ENGINE=sqlite`.

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Brief written from plan §S2 verbatim | orchestrator | — | done |
| 2 | Seed `%TEMP%\pdb-baseline` and start `:8010` (owner-authorised) | orchestrator | — | done |
| 3 | Implement the server half | backend-implementer | ses_d8ed31911ffefHNWuThgOUdLU6 | round 1 blocked → round 2 done |
| 4 | Implement the ui half with the backend's contract pasted | frontend-implementer | ses_d8ebc129fffeIYWKSklhpvr7VF | done — 2 new modules + 5 edits; `main_js_lines` 11803→11784; 537/153 held |
| 5 | Code audit | code-auditor | ses_d8ea45beaffeFK9HLujAaxVUqy | round 1: **FAIL** — 0 P0, 1 P1 (storage), 2 P2, 4 P3 |
| 6 | Visual audit on `:8010` (restarted first) | visual-auditor | ses_d8ea45be8ffeMBNa6YnpgpassS | round 1: **PASS WITH NOTES** — 0 P0/P1, 2 P2, 4 P3; probe DELTA-7 |
| 7 | Security audit (diff mode) | security-auditor | ses_d8ea45be3ffe7kKm0gaeJua0zc | round 1: **FAIL** — 0 P0, 2 P1 (storage; pre-existing `/validate` IDOR), 1 P2, 3 P3 |
| 8 | Fix round 1 | fixer | ses_d8e951d42ffejLyAGMapzIuvMr | done — 10 closed, 0 rejected, 8 deferred by me |
| 9 | Code audit round 2 | code-auditor | ses_d8e872011ffe0QUFtAZNpv0X9W | **PASS WITH NOTES** — 0 P0/P1; one new P2 (orphan calibration row on hard project delete) |
| 10 | Visual audit round 2 | visual-auditor | ses_d8e872004ffekbZi9c20jBx6Ed | **PASS WITH NOTES** — 0 P0/P1; 2 P3 left (leading separator, stale-language dialog) |
| 11 | Security audit round 2 | security-auditor | ses_d8e872002ffey9FO7dIO5MpHx1 | **FAIL** — 0 P0, 1 P1 (orphan calibration row, escalated from the code P2) |
| 12 | Fix round 2 | fixer | ses_d8e7df501ffeXkP0po1SXbyq01 | done — P1 purge + 2 visual P3s + DESIGN.md residual |
| 13 | Code audit round 3 | code-auditor | ses_d8e7585e8ffeBnApsZlgAO8m51 | **PASS** — 0 P0/P1, 3 P3 |
| 14 | Security audit round 3 | security-auditor | ses_d8e7585e7ffePTzzr1zjSh1dcV | **PASS WITH NOTES** — 0 P0/P1; 1 P2, 1 P3 |
| 15 | Visual audit round 3 | visual-auditor | ses_d8e7585e1ffeD5XLssp478D4Ax | **PASS WITH NOTES** — 0 P0/P1; 3 P3 (one pre-existing) |
| 16 | Incident: visual auditor's stray Enter on "Обучить ML" | orchestrator | — | contained: 2 demo files removed, `model.exists` false again |
| 17 | Final gate + plan write-back + one commit | orchestrator | — | done |
| 13 | Code + security audit round 3 | code-auditor / security-auditor | | queued |
| 9 | Final gate in the foreground | orchestrator | — | |
| 10 | Plan write-back + one commit | orchestrator | — | |

## Server half — what I verified myself

- `py -3.13 scripts/behavior_eval.py --project 31 --engine rules` → `18/23 = 0.783`,
  confusion `eat: eat 9, stand 1 | stand: <none> 1, eat 2, lie 1, stand 9 | walk: stand 1`,
  predicted `eat 11, lie 1, stand 11`, `motion used 0/24`, `bbox passed 24/24`.
- `--engine legacy` → `4/23 = 0.174`, identical to the S1 gate.
- `py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py` →
  `25 passed`.
- `git diff` empty for `tests/test_shell_contract.py`, `services/behavior_geometry.py`,
  `services/motion_service.py`, `app.py`, `schemas.py`, `index.html`, `style.css`,
  `i18n.js`, `js/`, `models.py`, `routers/images.py`.
- Round 2: `tests/test_behavior_api.py` (one v2 key-set assertion), `services/pipeline_service.py`
  (`_DB_BEHAVIOR_SOURCE = {"rules": "heuristic", "ml": "classifier"}` plus `.get(_src, _src)`),
  `tests/test_behavior_source.py` (`TestDatabaseVocabulary`, 4 tests).

## Audit round 1 — verdicts and how they were handled

| Auditor | Verdict | P0 | P1 | P2 | P3 |
|---|---|---|---|---|---|
| code | FAIL | 0 | 1 | 2 | 4 |
| visual | PASS WITH NOTES | 0 | 0 | 2 | 4 |
| security | FAIL | 0 | 2 | 1 | 3 |

- **P1 (code + security, same root) — closed by the additive `behavior_calibrations`
  table** (owner decision 8). Both auditors measured a 637–657 character payload against
  `Setting.value varchar(255)`; the code auditor confirmed the live MySQL column type. This
  is the only P1 inside the diff.
- **P1 (security) — pre-existing `GET /projects/{id}/validate` IDOR**: fixed in this run by
  owner decision 9 (one access check + team-mode test); `app.py` grows by those lines only.
- **P2s closed**: refusal-after-save reported the defaults while a stored calibration still
  governed the rules; missing 401/403/IDOR tests for `summary`/`review`; the review trigger
  button collided with the list root class; zero-label empty state claimed agreement.
- **P2s deferred by me, recorded in `gate.md`**: O(N) re-measurement per `summary`/`review`/
  `thresholds` call (caching is later work), the synchronous bounded calibration fit
  (plan §4 allows it), the concurrent-calibration race.
- **Report-accuracy notes (not code)**: the backend report claims a "distance tie-break"
  that is not in the code (the grid order picks the low extreme — the plan prescribes no
  tie-break), and says "56 new i18n keys" where the real count is 53. Both are recorded in
  `gate.md`; the child reports stay as written.

## Audit round 2 — verdicts and what is left

| Auditor | Verdict | P0 | P1 | Note |
|---|---|---|---|---|
| code | PASS WITH NOTES | 0 | 0 | one new P2: a hard project delete leaves the `behavior_calibrations` row, and SQLite can recycle the id |
| visual | _pending_ | | | |
| security | _pending_ | | | |

**New P2 deferred, not fixed (recorded in `gate.md`):** `services/project_service.py::_purge_projects`
does not delete the new calibration row. On SQLite (which reuses `max(id)+1`) a new project can
inherit a deleted project's thresholds. On the production MySQL the id is not reused, so the
practical exposure is the demo/test backend. The fix is one delete in a file outside this
stage's ownership; it becomes a follow-up task, same as the S1 deferred list.

**Revision after the security round 2:** the same finding is a **P1**, not a P2. The security
auditor reproduced it end to end over HTTP: the trash-TTL purge deletes a project with no
actor, SQLite recycles the id, and the next project answers `source="calibrated"` with the
deleted project's thresholds and `metrics` (`n_samples 4242`). A cross-project data leak
cannot be a follow-up, so fix round 2 closes it in `services/project_service.py` and
`tests/test_behavior_calibration.py`, and code + security re-audit the delta. The remaining
new P3 (write path 500s on a DB that predates the table) stays deferred: the app runs
`create_all` at startup, so the table exists in every supported start path.

## Incidents

- **Visual round 3: a stray Tab+Enter pressed "Обучить ML-классификатор"** on the demo
  instance, so `POST /api/projects/1/behavior/train_classifier` ran (01:37:51) and wrote
  `%TEMP%\pdb-baseline\models\behavior_clf_project_1.pkl` + `.meta.json`. Rules forbid
  training; this was a RandomForest fit on the 24 demo labels, not YOLO, and it never left
  the demo data root. I deleted both files myself; `GET /behavior/summary` answers
  `model: {"exists": false}` again. The report's verdict was computed before the click and
  re-verified after; review/thresholds/counts were unchanged (24 / 5, `source: default`).
  The shipped "Train ML" button is S3 scope and stays clickable by design.
- **P3 carried from round 3 (pre-existing, not this diff):** `classifier_meta` returns the
  `.meta.json` body without `exists` when a model exists, so the shipped status line says
  "not trained" even with a model. Recorded as a follow-up; S3 rewrites this endpoint.

## Decisions I made

1. **Bug 4 is fixed without editing the frozen shell contract.** The three shipped
   `data-action` names stay on the three shipped buttons; `js/main.js` keeps the same three
   `window.*` handlers as thin wrappers that resolve the project as
   `_projectModalTarget.id` while the project settings modal is open, else
   `currentProjectId`. The new review button is class-bound by the module with the same
   resolver. Consequence: ids stay 537, unique actions stay 153,
   `tests/test_shell_contract.py` is untouched (acceptance 12).
2. **The review modal is module-owned** (`createModal` from the kit), not new markup in
   `index.html`, because the shell contract forbids new ids. The plan's user-visible
   result is unchanged.
3. **`summary.model` is `{exists}` only**; version/staleness/promotion belong to S3 and
   the panel does not render model status here.
4. **`BEHAVIOR_ML_MIN_PER_CLASS = 5` enters `config.py` in S2**, because the S2 UI must
   print "for ML you need ≥5" and the number is fixed by the plan's S3 constants. S3
   reuses it; a second declaration would be a finding.
5. **Review predicts without motion** (single-frame input, same as `behavior_audit`),
   which is what reproduces the owner-approved 5.
6. **The calibrate "not enough data" response keeps the plan's Russian `error` string**
   and adds `key`/`min_required` so RU/EN rendering does not leak Russian into the EN UI.
7. **`--engine ml` is parsed but refuses honestly** ("not available in this stage", exit
   2); `--engine auto` behaves as rules and says so. S3 fills the branch.
8. **Round 2 scope, both mandated by the plan, not by a child's convenience:**
   `tests/test_behavior_api.py` — one assertion pinned the v1 thresholds key set that
   acceptance 4 retires; rewritten to the v2 payload, same meaning, nothing deleted.
   `services/pipeline_service.py` — plan §3.7 keeps `heuristic`/`classifier` in the
   database while the API says `rules`; the existing `_src = r.get("source") or
   "heuristic"` would have stored `"rules"` on the next recompute, so the map (and its
   test in `tests/test_behavior_source.py`) enters this stage.
9. **`only_disagreements` defaults to `true`** (implementer's reading, accepted): the
   endpoint exists for "check labelling", the panel sends the flag explicitly, and
   `total`/`disagreements` always count the whole set.
10. **Accepted server-half deviations**: distance tie-break in the coordinate descent,
    `_CALIB_MIN_CLASS_SUPPORT` as a module constant, calibration/review without motion,
    `data_fingerprint` over every labelled annotation, `stand` reason leading with
    `hoof_offset=` (an untouched test asserts the prefix), `_try_classifier` now receiving
    the canonical map (the S1 gate deferred it to S2), `disagreement` on review rows,
    `summary` tested inside `tests/test_behavior_review.py`.

## Open items

- The known pre-existing red test
  `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`
  (CRLF artefact of the Windows checkout) is expected again in the gate. The owner already
  decided on 2026-12-13 (S1 gate, option 1) to record it and commit; it is not ours.

## UI half — what I verified myself

- `:8010` restarted on the current tree with
  `powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Restart -Python
  "C:\Program Files\Python313\python.exe"` (the default `-Python python` is 3.15 without
  packages). Live responses: `summary` 200 with `labeled 24 / manual 0 / without_source 24 /
  anchors_ok 23 / weak walk 1`, `thresholds` 200 with the six live keys and
  `excluded_classes ["drink"]`, `review` 200 with `total=24 disagreements=5` and exactly the
  five owner-approved rows, `classifier_meta` 200 `{"exists": false}`.
- `check_ui_rules`: `inline_css 283 | important_css 64 | patch_tags 264 | raw_hex 48 |
  cyrillic 0 | window_globals 513 | main_js_lines 11784` (preflight 11803).
- `check_i18n`: 0.
- Two UI open questions of the frontend half, decided: (a) a row click opens the frame
  **without** closing the dialogs — the plan says "фокус возвращается в модалку", so focus
  stays in the list and Esc still closes; (b) the counts strip uses the translated behaviour
  verbs (`Стоит: 13`), consistent with every other surface — the plan's sketch printed raw
  class names, the product speaks the user's language.

## Tree-SHA256 before the audits

Round 1: `sha256:c487c5ed882340fc32b8e33b46469f204123d1e8f6668bbf4db895b2451dff8c`
Round 2 (after fix 1): `sha256:5a4142649f6cd2fb0a200d024e4f78a81563518eceec1d49b1f15f2f28537938`
Round 3 (after fix 2 + the DESIGN.md residual): `sha256:3c0145891c620466c306650c9c8bee9e0ce94e5ca68287c7b5ad389d2fed866a`
(`py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`)

## Fix round 1 — what I verified myself

- `:8010` restarted after the fix; `behavior_calibrations` exists in the demo sqlite (`inspect(engine).get_table_names()` → `True`), and `summary`/`thresholds`/`review` answer 200.
- `check_ui_rules`: `inline_css 283 | important_css 64 | patch_tags 264 | raw_hex 48 |
  cyrillic 0 | window_globals 513 | main_js_lines 11784`.
- `index.html`: 537 ids / 153 unique actions (recounted by me after the fix).
- `check_i18n` 0.
- Paths in the tree now include `models.py` and `app.py` (owner-approved) — the only
  server files outside the initial list.
