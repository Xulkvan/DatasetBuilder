# Fix round 1 — behavior-v2-s2

- **Run:** `2026-12-13-behavior-v2-s2`, fix round 1
- **Inputs:** `audit-1.md` (0 P0 / 1 P1 / 2 P2 / 4 P3), `visual-audit-1.md` (0 / 0 / 2 / 4),
  `security-1.md` (0 / 2 P1 / 2 P2+P3)
- **Owner authorisations used:** calibration storage as an additive table
  (`behavior_calibrations`); the pre-existing `GET /projects/{id}/validate` IDOR fixed in this
  run. Both are recorded as owner decisions 8 and 9 in `brief.md`.
- **Interpreter:** `py -3.13` (3.13.1) for pytest and scripts; `python` (3.15) only for the
  repo scripts that do not import the app, as the brief mandates.

## Status

**done** — every finding assigned to this round is closed; nothing was rejected; the items the
orchestrator deferred are listed here as `deferred-by-orchestrator` and untouched.

## Findings closed

| Id | Verdict | Severity | Change (file:line) | Evidence |
|---|---|---|---|---|
| Storage defect: v2 calibration JSON cannot fit `Setting.value varchar(255)` (code `P1` 1, security `P1` 2 — one root) | closed | P1 | `models.py:97-110` new `BehaviorCalibration` (`behavior_calibrations`: `project_id` PK, `payload` TEXT, `created_at`); `services/behavior_service.py:109-146` `_read_calibration` reads the row; `:148-172` `_write_calibration` upserts (`merge` + one retry on `IntegrityError`); `:809` save writes the row; `:842-866` reset deletes the row **and** the three legacy settings keys | sqlite round-trip of the real payload: `payload len: 637`, `byte-identical on re-dump: True`, `settings rows for behavior_calibration_*: 0`, `thresholds equal to response: True`, `metrics equal to response: True` (scratch run, quoted in Verification). Test `tests/test_behavior_calibration.py:211-247::test_calibration_payload_round_trips_through_its_own_table`. `grep set_setting\|get_setting services/behavior_service.py` → no hits. |
| `GET /projects/{id}/validate` IDOR (security `P1` 1, pre-existing, owner-approved fix) | closed | P1 | `app.py:2955-2965` `user: dict = Depends(get_current_user)` + `check_project_access(db, project_id, user)`; nothing else in `app.py` | `tests/test_idor.py:73-102::test_validate_requires_a_session_and_project_access` — 401 without a session, 403 for an annotator without access (both projects), 200 after a `UserProjectAccess` grant, 403 on the other project, 200 for the manager |
| Refused recalibration reports the defaults while a stored calibration still governs (code `P2` 2) | closed | P2 | `services/behavior_service.py:815-822` — on `saved=false`, `effective = rules.resolve_thresholds(stored thresholds)`, i.e. the stored set when one exists, the defaults otherwise; `reason="no_improvement"` still means "this run wrote nothing" | `tests/test_behavior_calibration.py:273-296::test_refused_calibration_reports_the_thresholds_still_in_force` seeds `head_down=1.35, lie_hoof=0.42`, gets `saved=False`, asserts the response `thresholds` == the stored set and `GET /thresholds` still answers `source="calibrated"` with the same numbers |
| The two new GETs have no 401/403/IDOR test (code `P2` 3, security `P2`) | closed | P2 | `tests/test_idor.py:105-140::test_behavior_reads_require_a_session_and_project_access` (parametrised over `/behavior/summary` and `/behavior/review`) — the plan's `test_review_limit_and_permission` | 401 with no session, 403 for the annotator without access, 200 after the grant, 403 on another project; placed in `test_idor.py` because the team-mode `team_ctx` fixture lives there and reloads `app` (the review test module binds `app`/`SessionLocal` at import time) |
| The review trigger reuses `c-behavior__review`, the list-root class (visual `P2` 1) | closed | P2 | `index.html:1050` → `c-behavior__review-button`; `docs/design/DESIGN.md:448-455` names the new class and keeps `__review` for the list root | live `:8010`, project settings: `btnClass: "btn btn-ghost btn-sm c-behavior__review-button"`, computed `display: flex; flex-direction: row; gap: 6px` (was `column; 8px`) |
| Empty review dialog claims agreement when there is no labelling (visual `P2` 2, code `P3` 5) | closed | P2 | `js/features/behavior-review.js:240-252` branches on `data.total === 0` → `behavior.review.emptyNoLabels`; new key RU `i18n.js:2078`, EN `i18n.js:4290`; `behavior.review.empty` kept for `total > 0 && rows == []` | live `:8010`, empty project 2: `total 0 · disagreements 0` + `No labeled behaviors in this project yet — nothing to check.`; RU: `В проекте нет размеченных поведений — проверять нечего.` |
| Six dead config imports (code `P3` 7, imports part) | closed | P3 | `services/behavior_service.py:31-41` — `BEHAVIOR_ACTIVE_DISPLACEMENT`, `BEHAVIOR_ACTIVE_SPEED`, `BEHAVIOR_HEAD_DOWN`, `BEHAVIOR_LIE_EXTENT`, `BEHAVIOR_LIE_HOOF`, `BEHAVIOR_WALK_SPEED` removed; the legacy-heuristic constants stay with their comment | `ruff --isolated --select F401 services/behavior_service.py routers/behavior.py` → only `services\behavior_service.py:1088:12: F401 'pickle' imported but unused` remains, which is the pre-existing local `import pickle` in `_try_classifier` that the audit did not name (see New risk) |
| Two dead i18n keys (code `P3` 7, keys part) | closed | P3 | `behavior.thresholds.drink` and `behavior.thresholds.activeDelta` removed from RU and EN (`i18n.js`) | `grep 'thresholds.drink\|thresholds.activeDelta'` outside the run directory → no hits anywhere in `js/`, `index.html`, tests |
| EN "1 torso lengths" (visual `P3` 1) | closed | P3 | units are a plural family: `i18n.js:2060-2063` (RU keeps the genitive form for every category), `i18n.js:4272-4275` (EN `_one`/`_other`); `js/features/behavior-panel.js:79-92, 500-520, 542-552` resolves the unit with `plural(prefix, value)` from `js/i18n-format.js` (`Intl.PluralRules`) | live `:8010`, EN thresholds dialog: `Head down 1 torso length`, `Active: speed 1 torso length/s`, and `0.35 torso lengths`, `1.1 torso lengths`, `0.25 torso lengths/s`, `0.6 torso lengths`; RU unchanged (`длины торса`) |
| Counts line wraps with a dangling `·` (visual `P3` 2) | closed | P3 | `js/features/behavior-panel.js:213-226` — the separator is inserted as the **first child of the item it introduces**, never as a standalone flex item; `style.css:3839-3842` gives it its inner spacing | live `:8010`: every item after the first has `firstChild.className === "c-behavior__sep"` (`·вручную 0`, `·Стоит: 13`, `·Ходит: 1 (!)`) in RU and EN, so a wrapped line starts with `·`, never ends with it |
| `services/behavior_service.py:620-633` distance tie-break claim in `implement-backend.md` (code `P3` 4) | deferred-by-orchestrator | P3 | — (report text; the orchestrator records it in the gate, implementer reports are not edited) | — |
| "56 vs 53 keys" count in `implement-frontend.md` (code `P3` 6) | deferred-by-orchestrator | P3 | — | — |
| `summary`/`review`/`thresholds` re-measure the project per call, O(N) (security `P2` 1) | deferred-by-orchestrator | P2 | — (caching is S3+) | — |
| Synchronous bounded calibration fit (security `P2` 2) | deferred-by-orchestrator | P2 | — (plan §4 allows the bounded synchronous fit) | — |
| Concurrent-calibration race (security `P3`) | deferred-by-orchestrator | P3 | — note: the new store's `merge` + retry removes the `IntegrityError` 500 the old `set_setting` path could raise; no other change | — |
| RU `reason` dots vs comma decimals (visual `P3` 3) | deferred-by-orchestrator | P3 | — (backend contract, printed verbatim) | — |
| Pre-existing project-row `aria-label`s stay Russian until a reload (visual `P3` 4) | deferred-by-orchestrator | P3 | — (outside this diff) | — |

## Findings rejected

None. No finding was wrong; nothing was skipped. The rows marked
`deferred-by-orchestrator` above are the items the orchestrator explicitly kept out of this
round, and they were left untouched.

## Files changed

- `models.py` — additive `BehaviorCalibration` table (`behavior_calibrations`), owner-approved.
- `app.py` — `validate_project` gains `get_current_user` + `check_project_access`; no other edit.
- `services/behavior_service.py` — calibration read/write/reset moved to the table; refusal
  reports the thresholds in force; six dead config imports removed; docstrings updated.
- `tests/test_idor.py` — validate IDOR test and the two-GET 401/403/200 test, with grant
  cleanup so the shared team fixture keeps working.
- `tests/test_behavior_calibration.py` — `_stored`/`_seed_calibration` read/write the table,
  round-trip test, refusal-keeps-stored test, reset test covers the row and the legacy keys.
- `index.html` — the review trigger's own class (`c-behavior__review-button`).
- `style.css` — `.c-behavior__sep` inner margin (separator now belongs to the item).
- `js/features/behavior-panel.js` — separator placement, plural unit resolution.
- `js/features/behavior-review.js` — empty state distinguishes "no labels" from "no disagreements".
- `i18n.js` — RU+EN: `behavior.review.emptyNoLabels`, plural unit families; two dead keys removed.
- `docs/design/DESIGN.md` — class list documents `__review-button` vs `__review`.

Not touched: `tests/test_shell_contract.py` (`git diff` empty), `js/main.js` (`main_js_lines`
still 11 784), `routers/behavior.py`, `services/settings_service.py`, `config.py`,
`js/components/**`, `services/behavior_geometry.py`.

## Verification

```
py -3.13 -m pytest -q tests/test_behavior_calibration.py tests/test_behavior_review.py \
    tests/test_behavior_rules.py tests/test_behavior_rules_project31.py \
    tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py \
    tests/test_behavior_api.py tests/test_behavior_source.py tests/test_idor.py
→ 131 passed in 11.16s

py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py \
    tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py \
    tests/test_i18n_contract.py tests/test_idor.py
→ 168 passed in 14.82s

py -3.13 -m pytest -q tests/test_validator_extensions.py tests/test_permissions.py \
    tests/test_route_permissions_16.py tests/test_behavior_aliases.py \
    tests/test_keypoint_canonical_map.py tests/test_motion_time.py \
    tests/test_behavior_geometry.py tests/test_behavior_audit_thresholds.py \
    tests/test_setup_wizard.py tests/test_rbac_complete.py
→ 107 passed in 8.27s

py -3.13 scripts/behavior_eval.py --project 31 --engine rules
→ agreement 18/23 = 0.783 ; eat: eat 9, stand 1 | stand: <none> 1, eat 2, lie 1, stand 9 | walk: stand 1 ; exit 0

py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
→ agreement 4/23 = 0.174 ; predicted: <none> 1, drink 14, eat 4, stand 5 ; exit 0

python scripts/check_ui_rules.py
→ emoji 0 | inline_css 283 | important_css 64 | patch_tags 264 | raw_hex_css 48 |
  cyrillic_html 0 | window_globals 513 | main_js_lines 11784 (baseline 12306)
  OK: no UI debt regression. (no --write-baseline; no counter rose; main_js_lines 11784 <= 11803)

python scripts/check_i18n.py
→ OK: no new untranslated strings (legacy baseline: 0).

python scripts/check_agent_roster.py
→ agent roster: clean (8 agents, 7 subagents)

npm run typecheck:features
→ tsc --noEmit -p tsconfig.features.json, exit 0

py -3.13 -m ruff check .
→ All checks passed!

py -3.13 -m ruff check --isolated --select F401 --output-format concise \
    services/behavior_service.py routers/behavior.py
→ services\behavior_service.py:1088:12: F401 'pickle' imported but unused   (pre-existing, not
  named by the audit; the six named config constants are gone)

Storage proof, sqlite, real payload through the real code path
  py -3.13 <scratch that imports tests.test_behavior_calibration helpers on a temp sqlite DB>
→ behaviour calibration saved for project 1: cv_f1=1.0 baseline_f1=0.3333 n=24
  saved: True n_pairs: 24
  payload len: 637 | byte-identical on re-dump: True
  settings rows for behavior_calibration_*: 0
  thresholds equal to response: True
  metrics equal to response: True

Previous VARCHAR(255) path is gone
  Select-String services/behavior_service.py -Pattern "set_setting|get_setting" → (none)
  (the only `Setting` use left is the legacy-key DELETE in reset_behavior_calibration)

Degradation on a database that predates the table (the running :8010 MySQL)
  probe on the live MySQL DB:
→ missing-table path: ProgrammingError (1146, "Table 'pig_dataset.behavior_calibrations' doesn't ex…)
  projects visible after the failure: 8      (savepoint guard: no poisoned session)

Live :8010, browser (RU and EN, light; read-only clicks, no calibrate)
→ review trigger  class "btn btn-ghost btn-sm c-behavior__review-button", display:flex,
  flex-direction: row, gap: 6px
→ counts (RU)     Размечено 24 ·вручную 0 ·без источника 24 ·Стоит: 13 ·Ест: 10 ·Ходит: 1 (!),
  every item after the first owns its `.c-behavior__sep` as first child
→ thresholds (EN) Head down 1 torso length | Lying: hoof offset 0.35 torso lengths |
  Lying: body extent 1.1 torso lengths | Walk: speed 0.25 torso lengths/s |
  Active: speed 1 torso length/s | Active: displacement 0.6 torso lengths
→ review, empty project 2: "всего 0 · расхождений 0" + "No labeled behaviors in this project
  yet — nothing to check." (EN) / "В проекте нет размеченных поведений — проверять нечего." (RU)
→ the app was restored to RU / project 1 / no dialog open (the auditor's starting state)
```

Contracts: no API response shape changed (`calibrate` still returns
`saved/accuracy/baseline_accuracy/n_pairs/thresholds/metrics/manual_only` + `reason` on refusal;
`thresholds`, `summary`, `review` untouched). No threshold value, rule or test meaning changed.
`tests/test_shell_contract.py` unchanged, `index.html` still 537 ids / 153 unique
`data-action`s. No dependency, no non-additive migration, no `!important`/raw hex/inline
style/new `window.*`, no hardcoded UI string. `:8010` was never started, restarted or stopped;
`:8000` never contacted.

## New risk introduced

The `behavior_calibrations` table is created by `Base.metadata.create_all` at app start, so the
already-running `:8010` process (started before this change) has no table yet: reads are
savepoint-guarded and answer `source="default"` (proven above), and a *saving* calibrate on that
stale process would 500 until the orchestrator restarts `:8010` — the restart creates the table
and needs no other step.
