# Code audit — 2026-12-13-behavior-v2-s2, round 2

- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s2/brief.md`
- **Round-1 audit:** `docs/agents/runs/2026-12-13-behavior-v2-s2/audit-1.md`
- **Fixer report audited as a claim list:** `docs/agents/runs/2026-12-13-behavior-v2-s2/fix-1.md`
- **Scope:** closure of the round-1 findings plus the two owner-approved additions
  (`behavior_calibrations`, `/validate` access check), and a regression sweep of my area.
  Product code was read only; every command below was run by me on this working tree.
- **Interpreters:** `py -3.13` (3.13.1) for pytest/scripts; `python` (3.15) only for the
  repo scripts that do not import the app, as the brief mandates.

## Verdict

**PASS WITH NOTES** — every round-1 finding is closed, nothing regressed, and the two
owner-approved additions hold under my own probes (401/403/403-grant/200 on `/validate`;
a 637-character payload stored in `behavior_calibrations`, read back byte-identically,
`Setting.value` still `VARCHAR(255)`, `DELETE /calibrate` clears the row). The notes are
non-blocking: one new `P2` lifecycle gap (a hard project delete does not purge the new
row, while SQLite recycles ids) and two `P3`s (a silently swallowed missing-table error;
the two round-1 `P3` text claims the orchestrator deferred). No `P0`, no `P1`.

## Tree-SHA256

```
sha256:5a4142649f6cd2fb0a200d024e4f78a81563518eceec1d49b1f15f2f28537938
```

`py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
→ the line above, exit 0. **Matches** the orchestrator's pre-round value byte for byte.

## Finding-by-finding closure

Legend: **closed** = I reproduced the fix myself; **open** = still true; **regressed** =
the fix broke something. Evidence is what I saw, not what `fix-1.md` says.

| # | Round-1 finding | Verdict | Evidence I produced |
|---|---|---|---|
| P1-1 | A saved v2 calibration cannot fit `Setting.value varchar(255)` on PostgreSQL/MySQL | **closed** | New table `models.py:97-110` (`behavior_calibrations`: `project_id` PK, `payload` TEXT, `created_at`); read `behavior_service.py:109-145`, write `:148-172`, save `:809`, reset `:842-866`, no `set_setting`/`get_setting` left in the module (`grep` → 0). My own TestClient probe on a temp sqlite DB: `calibrate → 200 saved=True n_pairs=24`, `payload len: 637`, `settings rows: []`, `json re-dump byte identical: True`, `GET source: calibrated`, `effective == stored: True`, `Setting.value type: VARCHAR(255)`. |
| P2-2 | A refused recalibration reported the defaults while a stored calibration still governed | **closed** | `behavior_service.py:815-822` reads the stored row and `rules.resolve_thresholds()` it. Independent probe on a project seeded with `head_down=1.35, lie_hoof=0.42` + 30 noise samples: `calibrate → 200 saved=False reason=no_improvement`, response `thresholds == seeded: True` (raw: `1.35/0.42/1.1/0.25/1.0/0.6`), `GET after refusal: calibrated`, `effective == seeded: True`, `payload unchanged: True`. Pinned by `tests/test_behavior_calibration.py:273-294`. |
| P2-3 | The two new GETs had no 401/403/IDOR test | **closed** | `tests/test_idor.py:105-140` (parametrised over `/behavior/summary` and `/behavior/review`). I ran the file (`8 passed`) **and** my own team-mode probe (no repo helpers): anon `/validate`, `/behavior/summary`, `/behavior/review`, `/behavior/thresholds` → 401; annotator without access → 403; after a `UserProjectAccess` grant → 200 on the granted project and 403 on the other. |
| P3-4 | The "distance tie-break" claim in `implement-backend.md` does not match the code | **open (deferred by orchestrator, as recorded in `fix-1.md`)** | `behavior_service.py:660-671` still iterates `for candidate in grid` and keeps a strictly better score, so a tie still lands on the lowest grid value. The code is unchanged and correct; only the report text is wrong. Nothing to fix in product code. |
| P3-5 | The empty review dialog claimed agreement when there is no labelling | **closed** | `js/features/behavior-review.js:240-250` branches on `data.total === 0` → `behavior.review.emptyNoLabels`, else `behavior.review.empty`. Both keys exist in RU (`i18n.js:2078`) and EN (`i18n.js:4290`). |
| P3-6 | "56 new keys" is 53 | **open (deferred by orchestrator)** | Report text, not code. Current parity is healthy: 64 distinct `behavior.*` keys, each exactly twice (RU+EN), no key with a count ≠ 2. |
| P3-7a | Six dead `config` imports in `behavior_service` | **closed** | The six names (`BEHAVIOR_HEAD_DOWN`, `BEHAVIOR_LIE_HOOF`, `BEHAVIOR_LIE_EXTENT`, `BEHAVIOR_WALK_SPEED`, `BEHAVIOR_ACTIVE_SPEED`, `BEHAVIOR_ACTIVE_DISPLACEMENT`) occur **0** times in the file; every name that remains in the `from config import (...)` block is used ≥2 times (import + use). `ruff --isolated --select F401` on the two modules reports only `services/behavior_service.py:1088 import pickle`, which also exists at `HEAD` (`git show HEAD:services/behavior_service.py` → line 497/538) — pre-existing, not introduced here. |
| P3-7b | Two dead i18n keys (`behavior.thresholds.drink`, `.activeDelta`) | **closed** | Repo-wide grep finds them only in the round-1/fix reports; `i18n.js` has neither. The unit keys are now a plural family (`units.torso_one/_other`, `units.torsoPerSec_one/_other` in both locales) resolved by `plural()` (`js/i18n-format.js:65-75`, `_suffix` then `_other` fallback), and `THRESHOLD_FIELDS` uses them only as prefixes (`behavior-panel.js:83-93, 515`). |

### The two owner-approved additions

| Item | Verdict | Evidence |
|---|---|---|
| `behavior_calibrations(project_id PK, payload TEXT, created_at)`; `Base.metadata.create_all` at `app.py:218` | **pass** | Simulated a database that predates the table (dropped it under the running app): `_read_calibration` → `None`, `_get_thresholds_cached` → defaults, session still usable (`SELECT COUNT(*) FROM projects` → 1); then `Base.metadata.create_all(bind=engine)` → `has_table=True`, columns `['project_id','payload','created_at']`, and a write+read round-trips. The block is wrapped in `db.begin_nested()` so the failed SELECT does not poison the caller's session. |
| No ALTER, `Setting.value` unchanged, no new dependency | **pass** | `models.py` diff is +14 lines and nothing else; `Setting.value` reports `VARCHAR(255)` at runtime; `git diff` on `requirements.txt`/`requirements.lock` is empty; `_MIGRATIONS`/`_POST_CREATE_MIGRATIONS` in `app.py` are untouched (`git diff app.py` = two hunks, both inside `validate_project`). |
| `GET /api/projects/{id}/validate` gains session + project access | **pass** | `git diff --numstat app.py` → `9 2`, two hunks, both in `validate_project` (`app.py:2955-2965`); `check_project_access` was already imported at `app.py:54`. Team-mode probe: anon 401, annotator-no-access 403 (both projects), granted 200, other project 403, manager 200, missing project 404. Old behaviour kept for the single-user install (local mode → 200). |
| Matching team-mode test | **pass** | `tests/test_idor.py:73-102` asserts 401 / 403/403 / 200+403 / 200-for-manager and revokes the grant in `finally` so the shared fixture is not polluted; `py -3.13 -m pytest -q tests/test_idor.py` → `8 passed`. |

### Acceptance bullets I re-checked this round

| # | Bullet | Result | Evidence |
|---|---|---|---|
| 1 | `--engine rules` = 18/23 = 0.783, `--engine legacy` = 4/23 = 0.174 | **pass** | Ran both; outputs quoted under Checks. `--folds` unchanged (`macro_f1 0.8199 / accuracy 0.7826`, both identical for effective and defaults). |
| 2 | Refusal writes nothing and reports what is in force | **pass** | Probe C above + `tests/test_behavior_calibration.py::test_refused_calibration_reports_the_thresholds_still_in_force`. |
| 3 | A legacy `behavior_thresholds_31` has no effect | **pass** | Probe D: with `behavior_thresholds_<id>` and `behavior_thresholds_global` both written, `GET /thresholds` → `source=default`, `effective == DEFAULT_THRESHOLDS`; also `test_legacy_key_is_ignored`. |
| 9 | Review `total = 24`, `disagreements = 5` with the pinned matrix | **pass** | Independent fixture re-derivation (not the eval script, not the tests): `records 24 evaluated 23 agree 18 = 0.7826`; disagreements `17765 walk→stand, 17777 stand→lie, 17782 stand→eat, 17783 stand→eat, 17785 eat→stand`; `no nose: 17779 stand None`. Identical to round 1 and to the owner decision. |
| 12 | `test_shell_contract.py` untouched; 537 ids / 153 unique `data-action` | **pass** | `git diff` on the test empty (file mtime 03.12, older than the run); my own count on `index.html`: `id=` 537 (537 unique), `data-action` 179 occurrences / 153 unique, 1 `data-behavior-action`; `py -3.13 -m pytest -q tests/test_shell_contract.py` → `114 passed`. The `c-behavior__review-button` class change did not move either counter. |
| 13 | `check_agent_roster.py` green | **pass** | `agent roster: clean (8 agents, 7 subagents)`. |
| 14 | No golden contract touched; frozen files empty-diff | **pass** | `git diff --stat` over `tests/test_shell_contract.py js/command_palette.js js/components services/motion_service.py services/behavior_geometry.py routers/images.py schemas.py services/settings_service.py tests/test_behavior_geometry.py tests/test_motion_time.py tests/test_behavior_audit_thresholds.py requirements.txt requirements.lock` → empty. `app.py`/`models.py`/`tests/test_idor.py` are inside the brief's `## Ownership` (fix-round rows). |
| 17 | 600+ char payload round-trips in its own table; `DELETE` clears the row | **pass** | Probe A/B: `payload len 637`, byte-identical re-dump, `settings rows []`; `DELETE /calibrate` → `{'status': 'reset'}`, row `None`, `GET source=default`, `effective == DEFAULT_THRESHOLDS`. Test `tests/test_behavior_calibration.py:211-247` asserts `len(row.payload) > 600`; `:409-450` asserts the row, the pre-fix key and the two v1 keys are all gone. |
| 18 | `/validate` 401 / 403 / 200 | **pass** | Team-mode probe quoted above. |
| 5, 11 | Browser: layouts, themes, keyboard, reduced motion, focus return | **not verifiable by code audit** | **`visual-auditor` owns these.** I only verified the code side: the block is static (`style.css` adds no transition/animation to `.c-behavior*`), the review dialog is the shipped `createModal` stack, and no new id/`data-action` was added. |

## New findings

### `P2`

**1. `services/project_service.py:15-84` (`_purge_projects`) — a hard project delete leaves the
`behavior_calibrations` row behind, and SQLite hands its id to the next project**

- **What is wrong.** `_purge_projects` explicitly deletes every project-scoped row that is not
  covered by a cascade (`BehaviorValidation`, `Webhook`, `DatasetVersion`, `Stream`,
  `ProjectKeypointSchema`, `UserProjectAccess`, `ImageLock`, annotations, keypoints, images,
  videos, tags). `BehaviorCalibration` (`models.py:97-110`) is not in that list and has no FK to
  `projects`, so `DELETE /api/projects/{id}/permanent` leaves the row.
- **Why it matters.** The same module documents the hazard: "SQLite hands a new project the id of
  the deleted one" (`:92-98`, the §7.5 schema-backup cleanup). A new project that receives the
  recycled id then answers `GET /behavior/thresholds` with `source="calibrated"` and the deleted
  project's six thresholds; the rules run on foreign numbers until someone recalibrates, and the
  `stale` flag will normally say "labels changed — recalibrate" but cannot be relied on if the
  new labels happen to repeat the old fingerprint. No data is lost and nothing leaks (numbers
  only), which is why this is `P2` and not `P1`.
- **Correct fix.** One line in `_purge_projects`, next to the other explicit purges:
  `db.query(BehaviorCalibration).filter(BehaviorCalibration.project_id.in_(project_ids)).delete(synchronize_session=False)`
  (plus the import), or declare `ForeignKey("projects.id", ondelete="CASCADE")` on
  `project_id` and rely on the existing cascade note. Add it to `tests/` next to the other purge
  assertions. The file is outside this stage's ownership, so it is the orchestrator's call.
- **Evidence.** `services/project_service.py:36-56` (the explicit purge list, which the new table
  is not in), `:92-98` (the id-reuse comment), `models.py:107` (`project_id` PK without FK),
  `routers/projects.py:116-124` (`permanent_delete_project` → `_purge_projects`).
- **Not a regression of the round-1 fix**: the retired v1 settings keys were never purged either,
  so the new store inherits the existing (documented) hygiene gap rather than creating a new class
  of bug.

### `P3`

**2. `services/behavior_service.py:117-131` — a missing table is swallowed at `log.debug`**

The savepoint guard is correct and I proved it degrades safely (defaults, session usable), but the
only trace is `log.debug("calibration lookup failed…")`. On a database that predates the deploy an
operator sees `source="default"` in the UI and nothing in the log; the saving path does 500 loudly,
so it is discoverable, but a one-time `log.warning` would make the cause obvious. Cosmetic.

**3. Two round-1 `P3`s remain open by orchestrator decision** (`P3-4` report text vs. code,
`P3-6` "56 vs 53" in `implement-frontend.md`). Product code is unaffected; only the implementer
reports are stale. Listed so the gate does not silently drop them.

## Checks I ran

All in `C:\Users\shsak\PycharmProjects\PythonProject\pig_dataset_builder`, 2026-12-14.

- `git status --short` → the 19 modified + 8 untracked product files of the stage, plus
  `docs/agents/runs/2026-12-13-behavior-v2-s2/`. Every path is inside the brief's
  `## Ownership`, including the three fix-round additions (`models.py`, `app.py`,
  `tests/test_idor.py`). Nothing outside it.
- `git diff --stat` → `19 files changed, 1636 insertions(+), 331 deletions(-)`; the fix round adds
  to the round-1 set: `app.py 9/2`, `models.py 14/0`, `tests/test_idor.py 89/0`.
- `git diff --numstat app.py models.py tests/test_idor.py` → `9 2`, `14 0`, `89 0`.
- `git diff -U0 app.py | Select-String "^@@"` → two hunks, both inside `validate_project`
  (`@@ -2955 +2955,3 @@`, `@@ -2958 +2960,6 @@`). **No other line of `app.py` changed.**
- `git diff --stat -- tests/test_shell_contract.py js/command_palette.js js/components services/motion_service.py services/behavior_geometry.py routers/images.py schemas.py services/settings_service.py tests/test_behavior_geometry.py tests/test_motion_time.py tests/test_behavior_audit_thresholds.py requirements.txt requirements.lock`
  → **(empty)**.
- `git diff --check` → exit 0 (only the LF→CRLF advisories for pre-existing files).
- `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
  → `sha256:5a4142649f6cd2fb0a200d024e4f78a81563518eceec1d49b1f15f2f28537938` (exit 0), matches
  the orchestrator.
- `python scripts/check_ui_rules.py` → exit 0:
  ```
  rule                   now  baseline   delta
  emoji                    0         0       0
  inline_css             283       300     -17
  important_css           64        64       0
  patch_tags             264       267      -3
  raw_hex_css             48        79     -31
  cyrillic_html            0         0       0
  window_globals         513       516      -3
  main_js_lines        11784     12306    -522

  OK: no UI debt regression.
  ```
  vs. preflight `0 / 285 / 64 / 265 / 48 / 0 / 513 / 11803`: no counter above preflight,
  `main_js_lines` still 11 784 (exactly what the round asks for, i.e. the fix did not touch
  `js/main.js` — its mtime is 00:28, before the fix window). No `--write-baseline`.
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0).` exit 0.
- `python scripts/check_agent_roster.py` → `agent roster: clean (8 agents, 7 subagents)` exit 0.
- `npm run typecheck:features` → `tsc --noEmit -p tsconfig.features.json`, exit 0.
- `py -3.13 -m ruff check .` → `All checks passed!` exit 0.
- `py -3.13 -m ruff check --isolated --select F401 --output-format concise services/behavior_service.py routers/behavior.py`
  → `services\behavior_service.py:1088:12: F401 'pickle' imported but unused` only, and that line
  exists at `HEAD` too (`git show HEAD:services/behavior_service.py` → `497: import pickle`).
- Stage tests: `py -3.13 -m pytest -q tests/test_behavior_rules.py tests/test_behavior_calibration.py tests/test_behavior_rules_project31.py tests/test_behavior_review.py tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py tests/test_idor.py`
  → `106 passed in 9.57s`, exit 0.
- `py -3.13 -m pytest -q tests/test_idor.py -v` → `8 passed in 7.57s`.
- `py -3.13 -m pytest -q tests/test_shell_contract.py` → `114 passed in 2.46s`.
- Full fast suite `py -3.13 -m pytest -q -m "not slow and not ml"` →
  `1 failed, 1213 passed, 4 skipped in 121.30s`, the failure being the known
  `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`
  (`assert 'dc311281dd3a…5e6e' == '84d2a5178349…024f'`). **Proved not caused by this diff**, same
  as round 1, with the raw bytes this time:
  `blob sha256 84d2a517…024f` (the pinned value), `worktree sha256 dc311281…5e6e`,
  `worktree bytes == blob with LF->CRLF: True`; `git status --short` on that path is empty.
  It is a CRLF checkout artifact of the platform, not a change.
- `py -3.13 scripts/behavior_eval.py --project 31 --engine rules` → `evaluated 23 | agreement 18/23 = 0.783`,
  confusion `eat: eat 9, stand 1 | stand: <none> 1, eat 2, lie 1, stand 9 | walk: stand 1`, exit 0.
- `… --engine legacy` → `predicted: <none> 1, drink 14, eat 4, stand 5`, `agreement 4/23 = 0.174`, exit 0.
- `… --engine rules --folds` → `grouped CV: 5 folds | 23 samples | 5 groups`, `excluded: walk`,
  `effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00`, identical for
  `defaults`, exit 0.
- **Independent fixture re-derivation** (my own script over `tests/fixtures/behavior_project31.json`
  through `measure()` + `rules.predict`, not the eval script, not the tests): `records 24 evaluated 23
  agree 18 = 0.7826`; disagreements `[(17765,'walk','stand'), (17777,'stand','lie'),
  (17782,'stand','eat'), (17783,'stand','eat'), (17785,'eat','stand')]`; `no nose [(17779,'stand',None)]`;
  `DEFAULT_THRESHOLDS = {head_down 1.0, lie_hoof 0.35, lie_extent 1.1, walk_speed 0.25,
  active_speed 1.0, active_displacement 0.6}` — unchanged from the owner-approved contract.
- **No rule/threshold/test-meaning drift**: `services/behavior_rules.py` (mtime 23:53),
  `config.py` (23:56), `routers/behavior.py` (23:56), `scripts/behavior_eval.py` (00:02),
  `tests/test_behavior_rules*.py`, `tests/test_behavior_review.py`, `js/main.js` (00:28) all
  predate the fix window (01:03–01:07) and were not written by it; `predict()` still runs
  active → walk → lie → eat → stand (`behavior_rules.py:141-191`) and the defaults are the same
  six numbers. In the test diffs there is not one added `skip`/`xfail` line
  (`git diff -U0 | Select-String "^\+.*pytest\.mark\.(skip|xfail)"` → empty; no such marker in the
  new test files).
- **Probe A (save path, temp sqlite, real endpoints):** `calibrate 200 saved=True n_pairs=24`,
  `payload len 637`, `settings rows []`, `stored thresholds == response True`,
  `json re-dump byte identical True`, `GET source=calibrated effective == stored True`,
  `Setting.value VARCHAR(255)`.
- **Probe B (`DELETE /calibrate`):** `200 {'status': 'reset'}`, row `None`, settings `[]`,
  `GET source=default`, `effective == defaults True`.
- **Probe C (refusal after a save):** seeded `head_down=1.35, lie_hoof=0.42`, 30 alternating noise
  labels → `saved=False reason=no_improvement`, response thresholds `1.35/0.42/1.1/0.25/1.0/0.6`,
  `GET after refusal: calibrated`, `effective == seeded True`, `payload unchanged True`.
- **Probe D (legacy keys):** `behavior_thresholds_<id>` + `behavior_thresholds_global` written,
  `GET source=default`, `effective == DEFAULT_THRESHOLDS True`.
- **Pre-table degradation probe:** table dropped → `_read_calibration → None`,
  thresholds → defaults, `SELECT COUNT(*) FROM projects` still answers (session not poisoned);
  `Base.metadata.create_all` → table back with `['project_id','payload','created_at']`; write+read
  then round-trips.
- **Team-mode `/validate` + behaviour GETs probe** (my own client, no repo helpers): anon 401 on
  `/validate`, `/summary`, `/review`, `/thresholds`; annotator 403; after grant 200 on `/validate`
  and `/summary` for that project, 403 for `/validate` and `/review` on the other; manager 200;
  `/projects/9999/validate` → 404.
- `index.html` counts: `id=` 537 (537 unique), `data-action` 179 occurrences / 153 unique,
  `data-behavior-action` 1.
- i18n parity: 64 distinct `behavior.*` keys, each exactly twice (RU+EN); `behavior.review.emptyNoLabels`
  present in both (`i18n.js:2078` RU, `:4290` EN); `behavior.thresholds.drink`/`.activeDelta` absent
  repo-wide outside the run reports.
- Code read this round: `models.py` diff, `app.py:2954-2990`, `services/project_access.py` (whole),
  `services/behavior_service.py:1-240, 545-1000`, `services/behavior_rules.py:100-191`,
  `routers/behavior.py:90-170`, `services/project_service.py:1-107`, `routers/projects.py:90-129`,
  `services/route_permissions.py:215-274`, `js/features/behavior-panel.js` (fields, `fillParts`,
  `thresholdRow`), `js/features/behavior-review.js:225-255`, `js/i18n-format.js:45-75`,
  `tests/test_behavior_calibration.py` (whole), `tests/test_idor.py` (whole),
  `docs/design/DESIGN.md` §"Behaviour block".

Not run: browser/CDP/e2e (visual-auditor owns the `:8010` states), a real PostgreSQL/MySQL server
(none configured here — the storage proof is sqlite plus the DDL reasoning), model
inference/training (out of scope by the brief).

## Notes for the owner

- `:8010` currently runs a process started before this change; until the orchestrator restarts it,
  the live instance answers `source="default"` and a *saving* calibrate would 500 on the missing
  table. Restart is the only step needed (`Base.metadata.create_all` adds it).
- A calibration saved by an earlier build of this run under `settings.behavior_calibration_<id>` is
  no longer read (the table is the only store); it is deleted by `DELETE /calibrate`. S2 is
  unreleased, so nothing is lost in the field.
- The `P2` purge gap above is a one-line change in `services/project_service.py`, a file this stage
  does not own — worth a follow-up rather than a round-3 fix.
- `manual_only: false` is still returned but never surfaced (round-1 note, unchanged); plan §3.5
  asked for a warning on that path.
- The release-contract red is the CRLF checkout artifact, not this diff: committed blob
  `84d2a517…024f`, worktree `dc311281…5e6e` = the same bytes with LF→CRLF.
