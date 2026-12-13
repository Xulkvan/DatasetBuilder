# Code audit — 2026-12-13-behavior-v2-s2, round 1

- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s2/brief.md`
- **Plan:** `docs/behavior-v2-plan.md` §S2, §3.2–§3.7, §4, §5
- **Base commit:** `d96ea7a` (working tree dirty by design: 16 modified + 7 new files + this run dir)
- **Scope of this report:** adaptive over product code; every command below was run by me on the
  working tree, interpreter `py -3.13` (3.13.1), `python` = 3.15 wrapper for the scripts.
- **Tree hashed:** `sha256:c487c5ed882340fc32b8e33b46469f204123d1e8f6668bbf4db895b2451dff8c`
  (matches the orchestrator's pre-launch value byte for byte).

## Verdict

**FAIL** — one `P1`. Acceptance bullets 1–16 all pass on the platform of record (SQLite); the
`P1` is a persistence defect in `POST /behavior/calibrate` that only fires on the documented
Team Edition backends (PostgreSQL / MySQL), where a saved calibration cannot fit
`Setting.value VARCHAR(255)`. Everything else I checked holds; the findings below are ordered by
severity.

## Tree-SHA256

```
sha256:c487c5ed882340fc32b8e33b46469f204123d1e8f6668bbf4db895b2451dff8c
```

Command: `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
→ the line above, exit 0. No mismatch with the orchestrator.

## Acceptance re-check

Legend: **pass** = I ran the command or read the exact code path myself; **n/v** = not verifiable by
a code audit; the owner is named.

| # | Bullet | Result | Evidence I saw |
|---|---|---|---|
| 1 | `behavior_eval --engine rules` → 18/23 = 0.783; `--engine legacy` → 4/23 = 0.174 | **pass** | `py -3.13 scripts/behavior_eval.py --project 31 --engine rules` → `agreement 18/23 = 0.783`; `--engine legacy` → `agreement 4/23 = 0.174`; both exit 0, matrices as pinned (see Checks). |
| 2 | Calibration `saved=true\|false` justified by metrics; stored set = `GET /thresholds`; on refusal nothing written and `GET /thresholds` stays `default` | **pass** (SQLite) | Read-only service run on project 31: `baseline f1/acc (0.8198758, 0.7826)`, `cv f1/acc 0.8198758 0.7826`, fitted `head_down 1.2`, `saved would be False`; live `GET /thresholds` → `"source":"default","metrics":null`. Save path pinned by `tests/test_behavior_calibration.py::test_calibration_saves_when_better` (stored JSON == `GET` payload) and `::test_calibration_refuses_on_noise`. The persistence step itself is `P1` below on MySQL/PostgreSQL. |
| 3 | A pre-existing `behavior_thresholds_31` has no effect | **pass** | `_read_calibration` reads only `behavior_calibration_<id>` with `version == 2` (`services/behavior_service.py:106-134`); `grep` shows the two v1 keys are touched only by `reset_behavior_calibration` (`:807-809`); `test_legacy_key_is_ignored` passes. |
| 4 | `GET /thresholds` only live values + `source`,`stale`,`engine`,`excluded_classes`; no `drink_thr`/`active_*` | **pass** | Live `:8010`: `{"effective":{"head_down":1.0,"lie_hoof":0.35,"lie_extent":1.1,"walk_speed":0.25,"active_speed":1.0,"active_displacement":0.6},"source":"default","metrics":null,"stale":false,"engine":"rules","excluded_classes":["drink"]}`; grep over `js/**` + `index.html` finds no v1 name (only historical changelog lines). |
| 5 | Browser: 1280/1440/1920, light/dark, keyboard, reduced motion, clean console, RU/EN, no clipping | **n/v** | **`visual-auditor` owns this.** The frontend report's evidence was gathered with an in-page `fetch` stub because `:8010` then served S1; the instance now serves the S2 code (my live GETs answer 200 with the new shapes), so the visual pass must be re-run against it. |
| 6 | `check_ui_rules`: no counter above preflight, `main_js_lines` falls | **pass** | `python scripts/check_ui_rules.py` → `emoji 0 / inline_css 283 / important_css 64 / patch_tags 264 / raw_hex_css 48 / cyrillic_html 0 / window_globals 513 / main_js_lines 11784` vs preflight `0/285/64/265/48/0/513/11803`; exit 0. |
| 7 | `check_i18n.py` → 0 | **pass** | `OK: no new untranslated strings (legacy baseline: 0).` exit 0. |
| 8 | Palette calibrates the active project; settings button calibrates the modal's project (bug 4) | **pass** by code | `js/main.js:8904-8917`: `_behaviorProjectId = () => (isModalOpen('projectModal') && _projectModalTarget ? _projectModalTarget.id : currentProjectId)` and the three wrappers delegate with it; `js/command_palette.js:227` calls `window.runCalibration()`; `js/events.js:24-27` calls the wrapper with no args. The click itself is visual. |
| 9 | Project 31: `total = 24`, `disagreements = 5`, same matrix as eval; equal to `18/23` adjusted for the drink rule | **pass** | Live `:8010` review → `total 24 disagreements 5`; direct service call → same; independent fixture re-derivation → `records 24 evaluated 23 agree 18`, disagreements `17765 walk→stand`, `17777 stand→lie`, `17782 stand→eat`, `17783 stand→eat`, `17785 eat→stand`, `None: 17779`. |
| 10 | Every review `reason` carries the measured number and threshold, or `drink_not_producible` | **pass** | Live rows: `nose_drop=1.15 >= 1.00`, `nose_drop=1.68 >= 1.00`, `body_extent=0.07 < 1.10`, `hoof_offset=0.64 >= 0.35, nose_drop=0.04 < 1.00`, `hoof_offset=0.77 >= 0.35, nose_drop=0.79 < 1.00`; `drink` rows are pinned to `drink_not_producible` (`behavior_service.py:918-921`, test `test_review_marks_drink_as_not_producible`). |
| 11 | Review modal: RU/EN, both themes, keyboard, reduced motion, focus returns to trigger on Esc | **partly n/v** | Focus path is code-evident: `openModal` captures `document.activeElement` (`js/ui.js:48`), `closeModal` restores it after 60 ms (`:97-116`), the settings modal stays open so the trigger is visible; `js/keyboard.js:170-194` routes Esc to `closeModal(top)`. Themes/motion/clipping: `visual-auditor`. |
| 12 | `tests/test_shell_contract.py` unchanged; 537 ids, 153 unique `data-action` | **pass** | `git diff` on the test empty; `py -3.13 -m pytest -q tests/test_shell_contract.py -v` → `114 passed`; `id="` occurrences 537 (537 unique); unique `data-action` values 153 (179 occurrences); one `data-behavior-action`. |
| 13 | `check_agent_roster.py` green | **pass** | `agent roster: clean (8 agents, 7 subagents)`. |
| 14 | No golden contract touched; empty diff on geometry/motion/app/schemas | **pass** | `git diff --stat` on `tests/test_shell_contract.py js/command_palette.js js/components services/motion_service.py services/behavior_geometry.py app.py routers/images.py schemas.py models.py requirements.txt requirements.lock tests/test_behavior_geometry.py tests/test_motion_time.py tests/test_behavior_audit_thresholds.py` → empty; `config.py` diff is additions only (grids + two constants), `FIXED_SIZE`/`LETTERBOX_FILL` untouched; no migration, no dependency. |
| 15 | The one frozen v1-threshold assertion rewritten to v2, same meaning, nothing deleted/skipped | **pass** | `git diff tests/test_behavior_api.py` is exactly the one test body (`17+/2-`); the name is kept; no `skip`/`xfail` added anywhere in the diff; the file's other assertions are byte-identical. |
| 16 | A rules prediction stores `behavior_source="heuristic"`; `"rules"` never reaches the column | **pass** | `services/pipeline_service.py:27-28` `_DB_BEHAVIOR_SOURCE = {"rules": "heuristic", "ml": "classifier"}`, applied at `:357`; `test_rules_prediction_is_stored_as_heuristic` asserts `("eat","heuristic")` and `query(... == "rules").count() == 0`; tests green. |

### Stage tasks (§S2 technical decisions), same basis

| Task | Result | Evidence |
|---|---|---|
| Rules order + thresholds + confidences + reasons | **pass** | `services/behavior_rules.py:141-191`: active → walk → lie → eat → stand; `DEFAULT_THRESHOLDS` built from `config.py:146-151` plus the six new grid constants; `CONFIDENCE` 0.75/0.72/0.78/0.80/0.60 per §3.4; `drink` absent from `PRODUCIBLE_CLASSES`; `nose_drop is None` → `need_nose_and_spine`, no visible → `no_visible_keypoints`; every reason formats the number and the threshold. |
| `_get_thresholds_cached` reads only v2 | **pass** | `:137-166` → `_read_calibration` (`:106-134`), 60 s TTL kept, `behavior_thresholds_*` never read. |
| Calibration: grouped CV, support ≥3, coordinate descent, +2 pp guard, fingerprint, staleness, reset | **pass** | `:696-796` (manual-first ≥10, `GroupKFold(min(5,groups))`, `_CALIB_MIN_CLASS_SUPPORT = 3`, two passes over the `config` grids, `cv_macro_f1 >= baseline + BEHAVIOR_CALIB_MIN_GAIN`, payload with `data_fingerprint`); `:799-816` reset deletes all three keys + cache; `:819-848` `stale` compares the stored fingerprint with the current labels. |
| `thresholds` payload | **pass** | `:819-848` + live GET above. |
| `summary` | **pass** | `:859-890`; live body matches the brief field for field (`model.exists` is `false` on project 1, `true` in the implementer's probe where a legacy `.pkl` exists — the field is disk truth). |
| `review`: sorting, counting, drink, limit | **pass** | `:893-948`: `(0 if disagreement else 1, -confidence, annotation_id)`; `total`/`disagreements` over the whole set; `drink` always a disagreement with `drink_not_producible`; clamp 1..500. Live: `limit=0` → 1 row, `limit=100000` → 24, `limit=abc` → 422. |
| Eval script `rules\|legacy\|auto\|ml`, `--folds` | **pass** | `scripts/behavior_eval.py:105,359-429`; `auto` prints `engine auto -> rules (no model in S2)`; `ml` exits 2 with the honest message; `--folds` prints `effective`/`defaults` macro-F1 0.8199, acc 0.7826, 5 folds each. |
| Route permissions | **pass** | Two additive rows in `services/route_permissions.py:247-248` → `annotation.write`; `GET /thresholds` additionally gained `check_project_access` (tightening, not loosening). |
| DB vocabulary map | **pass** | Mapping above; `test_api_engine_names_map_to_the_database_vocabulary` covers `classifier→classifier`, `ml→classifier`, `heuristic→heuristic`; unknown passes through. |

### Tests rewired — meaning preserved?

Read every hunk. `tests/test_behavior.py`: `TestDrink`→`TestHeadDown` (`nose_at_bottom`→eat,
`nose_just_below_threshold`→still not-drink), `TestEat` (tilt→nose-below-spine, both directions),
`TestLieStand` (same two poses re-expressed in torso lengths, reasons asserted),
`TestMotion` (delta→torso/s; `drink_beats_active`/`drink_beats_walk` → `test_motion_outranks_a_low_head`,
which is the §3.4 order, with the reason the old test was inverted), `TestResponseShape` kept and
extended. `_THRESHOLDS_CACHE` invalidation tests untouched. `tests/test_behavior_bbox.py`:
`TestDrink`→`TestHeadDown`, `TestCheckMotionBboxRatio` untouched. One change outside the brief's
named test list, caused by the new contract and not weakening:
`tests/test_keypoint_canonical.py::test_put_invalidates_the_cached_override` now expects
`need_nose_and_spine` and adds `before["behavior"] == "lie"` (a stronger assertion). Nothing was
deleted, skipped or loosened to pass.

## Findings

### `P1`

**1. `services/behavior_service.py:771` (with `models.py:95`, `services/settings_service.py:12-18`) — a saved v2 calibration cannot fit the `settings.value` column on PostgreSQL / MySQL**

- **What is wrong.** `set_setting` writes the whole v2 payload as one string into
  `Setting.value = Column(String(255))`. On project 31 the payload I built through the real
  code path is **657 characters** (`2026-12-13` values: six thresholds, the metrics object with
  `per_class`, `producible_classes`, a 64-char fingerprint, `created_at`). Even a two-class fit
  is ~600. The shipped DDL comes from the model (`Base.metadata.create_all`, `app.py:218`); no
  widening exists in `_MIGRATIONS` (`app.py:268-313`) or `_POST_CREATE_MIGRATIONS`
  (`app.py:317-356`).
- **Why it matters.** README advertises `SQLite | MySQL | PostgreSQL` and names PostgreSQL/MySQL
  for the production ("Team Edition") deployment; `requirements.txt` ships `PyMySQL` and
  `psycopg2-binary`. On PostgreSQL the `COMMIT` in `set_setting` raises
  `StringDataRightTruncation` after the full cross-validation: `POST /behavior/calibrate`
  answers 500, nothing is saved, the panel shows "Калибровка не удалась" — calibration can never
  persist. On MySQL non-strict the value is truncated and `_read_calibration` rejects the broken
  JSON, so the panel is told `saved=true` while `GET /thresholds` keeps answering
  `source="default"`. On SQLite (this instance, the whole test suite) the length is not enforced,
  which is why every command above is green.
- **Correct fix.** Persist the payload where it fits: a new nullable `TEXT` column or a
  `behavior_calibrations` table in an additive migration (the repo already does exactly this for
  JSON — `project_keypoint_schemas.schema_json TEXT`, `app.py:321-342`), or split the fields
  across keys. Pin a round-trip test that fails if the stored string is ever truncated. This is a
  schema decision the brief closes for S2 (no migration in the file list), so it needs the owner.
- **Evidence.** `models.py:95`; `app.py:218, 268-313, 317-356`; `README.md:12,22,226`; my measured
  payload (`len 657`) with the real `_per_class_metrics`/`_data_fingerprint`; the security audit
  (`security-1.md:51-56`) independently measured 634 and reproduced the truncation consequence on
  SQLite by prefixing the payload. Not executed against a real PG/MySQL server (none configured
  here).

### `P2`

**2. `services/behavior_service.py:779` — a refused recalibration reports the defaults even when a stored calibration still governs the rules**

- **What is wrong.** On `saved=false` the response is forced to
  `thresholds = dict(rules.DEFAULT_THRESHOLDS)`. If the project already has a v2 calibration,
  nothing is overwritten, so the rules keep using the stored set (`_get_thresholds_cached` →
  `_read_calibration`), while the response claims the defaults are in force. The contract in the
  brief says "`thresholds` is always what the rules use **after** this call".
- **Why it matters.** Recalibrating an already-calibrated project whose labels no longer support a
  gain (the normal "labels changed — recalibrate" state) makes the API and any future consumer
  report numbers the engine is not using; today the panel does not render `thresholds`, so the
  impact is limited to API clients and to whoever reads the response.
- **Correct fix.** On refusal, return the effective stored thresholds (or `source`) instead of the
  constants; assert it in `test_calibration_refuses_on_noise` after seeding a calibration.
- **Evidence.** `:778-796` (`else: effective = dict(rules.DEFAULT_THRESHOLDS)`), `:819-848`
  (`GET` still answers `calibrated`); no test covers calibrate-refuse-after-save.

**3. `tests/test_behavior_review.py:297-304` — the two new GETs have no HTTP authorization test**

- **What is wrong.** The plan's test 7 asks for `test_review_limit_and_permission`; what shipped
  is a limit test plus a `match_permission(...) == "annotation.write"` table assertion. Nothing
  exercises 401/403/404 or a cross-project request on `/behavior/summary` and `/behavior/review`,
  and `tests/test_idor.py` does not mention `behavior`.
- **Why it matters.** The behaviour is correct today (RBAC row + `check_project_access` in both
  handlers, confirmed by the security auditor's team-mode probe: 401 without a session, 403
  without project access, 200 after a grant), but a future edit that drops `check_project_access`
  would ship green while leaking filenames and human labels project-wide.
- **Correct fix.** Add a team-mode test for both paths (no session → 401, annotator without access
  → 403, with access → 200), as the plan named it.
- **Evidence.** `routers/behavior.py:118-146` (handlers), test file lines quoted; the security
  audit records the same gap (`security-1.md:59-64`).

### `P3`

**4. `implement-backend.md:495-501` / `services/behavior_service.py:620-633` — the documented deviation does not match the code**

The report says the descent "iterate[s] candidates by distance from the current value … so the fit
moves the minimum distance from the defaults instead of jumping to the extreme of the acceptable
band (grid order would have picked 0.6 where 0.8 explains the data)". The code iterates `for
candidate in grid` in grid order and keeps a strictly better score, so on a tie the **lowest** grid
value wins — exactly the 0.6 behaviour the report says was avoided. `test_calibration_saves_when_better`
asserts only `0.35 < head_down <= 0.85`, so it cannot tell the two algorithms apart (grid order
stores 0.6, a distance tie-break would store 0.8). Consequence: on a tied fit the thresholds land at
the low extreme, which for `head_down` means more frames calibrated to `eat`. The code docstring is
accurate; the report is not. Fix: correct the report, or implement a distance-to-current tie-break
and pin it.

**5. `js/features/behavior-review.js:240-247` — the empty state claims agreement when there is no labelling**

The dialog renders `behavior.review.empty` ("Расхождений нет — правила согласны с разметкой. / No
disagreements — the rules agree with the labels.") whenever `rows` is empty, including a project
with `total = 0` (the frontend report observed exactly this on its empty project). With no labels
nothing agreed. Fix: branch on `data.total === 0` and reuse `behavior.panel.empty`.

**6. `implement-frontend.md:28,127` — "56 new keys" is 53**

`git diff -U0 -- i18n.js` adds 106 `behavior.*` lines; every key appears exactly twice, so **53**
new keys in RU+EN, not 56. Parity itself is correct (RU == EN == 53; `check_i18n` 0;
`test_i18n_contract.py::test_data_i18n_keys_exist_in_both_locales` green). Fix: the count in the
report.

**7. `services/behavior_service.py:31-44`, `i18n.js:2031-2032,4242-4243` — dead code added/kept under a legacy exemption**

Six new imports in `behavior_service` are never referenced (`BEHAVIOR_HEAD_DOWN`,
`BEHAVIOR_LIE_HOOF`, `BEHAVIOR_LIE_EXTENT`, `BEHAVIOR_WALK_SPEED`, `BEHAVIOR_ACTIVE_SPEED`,
`BEHAVIOR_ACTIVE_DISPLACEMENT`; each occurs once, on the import line). `ruff check .` is green only
because `pyproject.toml:53` ignores `F401` for this file; `ruff --select F401` on the file also
passes only for that reason. The two retired i18n keys `behavior.thresholds.drink`/`.activeDelta`
stay in both locales although nothing reads them any more (the UI reads only the six live
thresholds). Fix: drop the imports (the module already uses `rules.DEFAULT_THRESHOLDS`) and the two
keys, or keep them deliberately with a comment.

## Checks I ran

All commands in `C:\Users\shsak\PycharmProjects\PythonProject\pig_dataset_builder`, 2026-12-13.

- `git status --short` → 16 modified + 7 untracked product files + `docs/agents/runs/2026-12-13-behavior-v2-s2/`;
  every path is inside the brief's `## Ownership` (round-2 additions included); nothing else touched.
- `git diff --stat` → `16 files changed, 1462 insertions(+), 325 deletions(-)`; `docs/design/*` only
  `DESIGN.md`.
- `git diff --stat -- tests/test_shell_contract.py js/command_palette.js js/components services/motion_service.py services/behavior_geometry.py app.py routers/images.py schemas.py models.py requirements.txt requirements.lock tests/test_behavior_geometry.py tests/test_motion_time.py tests/test_behavior_audit_thresholds.py`
  → **(empty)**.
- `git diff --check` → exit 0.
- `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
  → `sha256:c487c5ed882340fc32b8e33b46469f204123d1e8f6668bbf4db895b2451dff8c` (exit 0).
- `python scripts/check_ui_rules.py` → exit 0:
  ```
  emoji 0 | inline_css 283 | important_css 64 | patch_tags 264
  raw_hex_css 48 | cyrillic_html 0 | window_globals 513
  main_js_lines 11784 (baseline 12306, hard maximum 12306)
  OK: no UI debt regression.
  ```
  (preflight: 0 / 285 / 64 / 265 / 48 / 0 / 513 / 11803 — no counter rose, `main.js` fell by 19;
  baseline file untouched, no `--write-baseline`).
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0).` exit 0.
- `python scripts/check_agent_roster.py` → `agent roster: clean (8 agents, 7 subagents)` exit 0.
- `npm run typecheck:features` → `tsc --noEmit -p tsconfig.features.json`, exit 0 (include is
  `js/features/**` + `js/components/**`, so both new modules are strictly checked).
- `py -3.13 -m ruff check .` → `All checks passed!` exit 0.
- `py -3.13 -m ruff check services/behavior_service.py --select F401` → `All checks passed!` *because*
  the file is in the per-file ignore list (see `P3` 7).
- Stage pytest:
  `py -3.13 -m pytest -q tests/test_behavior_rules.py tests/test_behavior_calibration.py tests/test_behavior_rules_project31.py tests/test_behavior_review.py tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py`
  → `96 passed in 6.07s` exit 0.
- Round-2 pytest:
  `py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_idor.py`
  → `165 passed in 14.89s` exit 0.
- Full fast suite: `py -3.13 -m pytest -q -m "not slow and not ml"` →
  `1 failed, 1208 passed, 4 skipped in 129.56s`, the failure being
  `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`
  (`assert 'dc311281dd3a...2a645c14d5e6e' == '84d2a5178349...27228c286024f'`).
  **Proved not caused by this diff:** the test hashes raw bytes of
  `docs/design/apple-pro-shell/action-manifest.json`; `git diff`/`git status` on that path are
  empty, the committed blob hashes to the pinned `84d2a517…024f`, and the working-tree copy is
  exactly that blob with LF→CRLF (`sha256(b.replace(b'\n', b'\r\n'))` = `dc311281…5e6e` =
  the value the test computed). The 4 skips are the recorded prometheus/symlink ones.
- `py -3.13 -m pytest -q tests/test_shell_contract.py -v` → `114 passed in 2.93s`.
- `py -3.13 scripts/behavior_eval.py --project 31 --engine rules` → `agreement 18/23 = 0.783`,
  confusion `eat: eat 9, stand 1 | stand: <none> 1, eat 2, lie 1, stand 9 | walk: stand 1`,
  `other motion path (predict): 13/23 = 0.565`, exit 0.
- `… --engine legacy` → `predicted: <none> 1, drink 14, eat 4, stand 5`, `agreement 4/23 = 0.174`,
  confusion `eat: drink 10 | stand: <none> 1, drink 4, eat 4, stand 4 | walk: stand 1`, exit 0.
- `… --engine rules --folds` → `grouped CV: 5 folds | 23 samples | 5 groups`, `excluded: walk`,
  `effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00`, identical for
  `defaults`, exit 0.
- `… --engine ml` → `engine ml is not available in this stage (S3); use --engine rules`, **exit 2**.
- `… --engine auto` → `engine auto -> rules (no model in S2)` then the rules report, exit 0.
- **Independent fixture re-derivation** (not the pinned test):
  `records 24 evaluated 23 agree 18`; disagreements `[[17765,'walk','stand'], [17777,'stand','lie'],
  [17782,'stand','eat'], [17783,'stand','eat'], [17785,'eat','stand']]`; `none [[17779,'stand',None]]`.
  Confirms the owner-approved matrix and the 5.
- **Independent calibration derivation** (read-only, `rollback()`):
  `n 23 support {'stand': 12, 'walk': 1, 'eat': 10} target ['stand','eat'] excluded ['walk']`;
  `baseline f1/acc (0.8198758, 0.7826087)`; `cv f1/acc 0.8198758 0.7826087 folds 5`;
  `fitted {'head_down': 1.2, rest default}`; `saved would be False`.
- **Payload size**: the real payload builder on project 31 → `len 657` characters (see `P1`).
- Live `:8010` (GET only; no writes, no server touched):
  - `/api/projects/1/behavior/review?limit=100&only_disagreements=true` → 200, `total 24`,
    `disagreements 5`, five rows with numeric reasons.
  - `…?limit=500&only_disagreements=false` → 200, `total=24 disagreements=5 rows=24`, the
    `predicted:null` row is `15 stand | need_nose_and_spine | disagreement=False`.
  - `…?limit=0&only_disagreements=false` → 200 `rows=1`; `limit=100000` → 200 `rows=24`;
    `limit=abc` → **422**.
  - `/behavior/thresholds` → the v2 body quoted in acceptance 4; `/behavior/summary` → the brief's
    body with `"model":{"exists":false}`.
- Code reads: `services/behavior_rules.py` (whole), `services/behavior_service.py` (whole),
  `routers/behavior.py`, `scripts/behavior_eval.py`, `js/features/behavior-panel.js` (whole),
  `js/features/behavior-review.js` (whole), `js/components/modal.js`, `js/ui.js:1-153`,
  `js/events.js`, `js/keyboard.js` Escape chain, `js/i18n-format.js:82-95`, `css/components.css`
  legacy-stack + reduced-motion blocks, all rewritten tests.
- `git diff -U0` scans: no `skip`/`xfail` added; no hex/`!important`/`transition: all`/`animation:`
  in the added CSS; no `innerHTML` and no `window.* =` in the two new modules; one retained
  inline `style="display:none;"` on the shipped group (documented deviation; `inline_css` fell 2).
- i18n parity: 106 added `behavior.*` lines → 53 keys × RU+EN, every key exactly twice; all keys the
  modules reference (`behavior.none`, `toast.pickProject`, `common.loading`, `common.close`,
  `behavior.<class>`, `msg_f2f720`, …) resolve in both locales.
- `id="` 537 / 537 unique; `data-action` 179 occurrences / 153 unique; `data-behavior-action` 1.

Not run: browser/CDP/e2e (visual-auditor owns; `:8010` visual states), a real PostgreSQL/MySQL
instance (none configured), mypy (not in the brief's command list; the implementer's 88 errors are
pre-existing in untouched files), model inference/training (out of scope by the brief).

## Notes for the owner

- The `P1` is the same defect the security audit reported (`security-1.md:51-56`); its two
  performance `P2`s (per-request O(N) re-measure on every settings GET; the synchronous fit in the
  request path) are not duplicated here.
- `manual_only: false` (the fit used machine labels) is returned but never surfaced; plan §3.5 asked
  for a warning on that path, and the panel shows none.
- A review row opens the frame behind the still-open settings/review dialogs (matches the plan's
  "focus returns to the modal" literally); confirm the workflow, it is open question 1 in the
  frontend report.
- The frontend's browser evidence was gathered with a page-level `fetch` stub because `:8010` then
  ran S1; the instance now serves S2, so the visual pass needs a re-run on real responses.
- `--engine auto` now prints a note line on stdout before the report; anything parsing the first
  line should parse from the second or use `--json`.
