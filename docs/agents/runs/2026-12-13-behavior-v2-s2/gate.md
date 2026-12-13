# Final gate — 2026-12-13-behavior-v2-s2

Run by the orchestrator in the foreground on the audited tree, before the commit.
Interpreter: `py -3.13` (3.13.1). Plain `python` on PATH is 3.15 without packages, so every
`python scripts/…` line was run as `py -3.13 scripts/…` (same script, same output).

Tree-SHA256 before the round-3 audits:
`sha256:3c0145891c620466c306650c9c8bee9e0ce94e5ca68287c7b5ad389d2fed866a`
Recomputed by me after all three round-3 audits: **identical**. Command:

```
py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
```

The plan path is excluded so the progress-row write-back cannot move the hash;
`docs/agents/runs` is excluded so the reports and screenshots cannot either.

## Commands

```
> py -3.13 -m pytest -q -m "not slow and not ml"
1 failed, 1214 passed, 4 skipped in 110.38s (0:01:50)
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:925: symlinks are not available here (WinError 1314)
FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
EXIT=1
```

The one failure is **pre-existing and an artefact of the Windows checkout**, not of this
change. Proof run by me, not taken from a report:

```
disk sha256       : dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e
normalised sha256 : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
HEAD blob sha256  : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
pinned in test    : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
git diff --stat HEAD -- docs/design/apple-pro-shell/action-manifest.json tests/test_shell_release_contract.py  → empty
```

The committed blob and the pin are the same bytes; only the working-copy line endings
differ (`core.autocrlf`). Neither file is touched by this run. The owner decided on
2026-12-13 (S1 gate, option 1) to record it and commit; it is not ours.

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
patch_tags             264       267      -3
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11784     12306    -522
OK: no UI debt regression.
EXIT=0
```

Every counter is at or below the preflight (`285/64/265/48/0/513/11803`);
`main_js_lines` **fell by 19** (11803 → 11784). `--write-baseline` was not used.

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
> py -3.13 -m pytest -q tests/test_behavior_rules.py tests/test_behavior_calibration.py \
      tests/test_behavior_rules_project31.py tests/test_behavior_review.py \
      tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py
99 passed in 5.69s
```

```
> py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py \
      tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py \
      tests/test_i18n_contract.py tests/test_idor.py
168 passed in 13.78s
```

`tests/test_shell_contract.py` is in that set and green **without being edited**:
`index.html` keeps 537 ids and 153 unique `data-action` values (179 occurrences).

## Stage-specific evidence

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine rules
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, eat 11, lie 1, stand 11
agreement 18/23 = 0.783
motion used for 0/24 samples | bbox passed for 24/24
confusion (human -> predicted):
  eat   : eat 9, stand 1
  stand : <none> 1, eat 2, lie 1, stand 9
  walk  : stand 1
other motion path (predict): agreement 13/23 = 0.565
EXIT=0
```

This is the owner-approved contract (decisions 1 and 9): 18/23 = 0.783 ≥ 0.78, five
disagreements (2 stand→eat, 1 stand→lie, 1 eat→stand, 1 walk→stand) plus one frame without a
nose. The plan's "disagreements = 4" is superseded by the owner's answer of 2026-12-13.

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, drink 14, eat 4, stand 5
agreement 4/23 = 0.174
...
EXIT=0
```

Byte-identical to the S1 gate: the legacy path was not touched.

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
grouped CV: 5 folds | 23 samples | 5 groups
excluded from the metric: walk
  effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
  defaults : macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
EXIT=0
```

Calibration on project 31 therefore refuses (`saved=false`, gain 0.0 < 0.02) and writes
nothing — measured by the security and code auditors against the live read-only DB, and
pinned by `tests/test_behavior_calibration.py`.

Live `:8010` (restarted on the final tree, seeded demo data):

```
GET /api/projects/1/behavior/summary   → 200, labeled 24, manual 0, without_source 24,
                                          anchors_ok 23, weak walk 1, min_per_class 5,
                                          calibration.source "default", model.exists false
GET /api/projects/1/behavior/thresholds→ 200, six live keys, source "default", engine "rules",
                                          excluded_classes ["drink"], no v1 keys
GET /api/projects/1/behavior/review    → 200, total 24, disagreements 5, five rows with
                                          numeric reasons
```

## Acceptance

| # | Verdict | Evidence |
|---|---|---|
| 1 | pass | eval `18/23 = 0.783`; legacy `4/23 = 0.174` |
| 2 | pass | project 31 refuses with `saved=false`, gain 0.0; save path proven on synthetic data; `GET /thresholds` stays `source="default"` |
| 3 | pass | `test_legacy_key_is_ignored`; `_get_thresholds_cached` reads only the v2 table |
| 4 | pass | thresholds body above; v1 keys gone; code audit greps `js/**` |
| 5 | pass | visual-audit-1/2/3: 1280/1440/1920, light/dark, keyboard, reduced motion, clean console, RU/EN |
| 6 | pass | `main_js_lines 11784`, every counter ≤ preflight |
| 7 | pass | `check_i18n` 0 |
| 8 | pass | palette resolves `currentProjectId`; settings button resolves `_projectModalTarget.id`; visual auditor drove both projects |
| 9 | pass | live review `total 24 / disagreements 5`; the seeded project shows the same five |
| 10 | pass | every row's `reason` carries the number and the threshold, or `drink_not_producible` |
| 11 | pass | visual-audit-3: both dialogs re-render on locale change; Esc returns focus |
| 12 | pass | 537 ids / 153 unique actions; `tests/test_shell_contract.py` empty diff and green |
| 13 | pass | roster clean |
| 14 | pass | `behavior_geometry.py`, `motion_service.py`, `schemas.py`, `routers/images.py` empty diff; no dependency; no ALTER; letterbox untouched |
| 15 | pass | one v2 key-set assertion rewritten, `test_behavior_api.py` 19 lines; no test removed or skipped |
| 16 | pass | `_DB_BEHAVIOR_SOURCE` map + `TestDatabaseVocabulary` (4 tests) |
| 17 | pass | additive `behavior_calibrations` table; 637-char round-trip test; `settings` rows 0; `DELETE` clears row + legacy keys |
| 18 | pass | `/validate` 401/403/200 team-mode test in `tests/test_idor.py`; security-3 reproduced the old exploit as closed |

## Audit verdicts

| Auditor | Round | Verdict | P0 | P1 | P2 | P3 |
|---|---|---|---|---|---|---|
| code | 1 | FAIL | 0 | 1 | 2 | 4 |
| visual | 1 | PASS WITH NOTES | 0 | 0 | 2 | 4 |
| security | 1 | FAIL | 0 | 2 | 1 | 3 |
| code | 2 | PASS WITH NOTES | 0 | 0 | 1 | 0 |
| visual | 2 | PASS WITH NOTES | 0 | 0 | 0 | 2 |
| security | 2 | FAIL | 0 | 1 | 0 | 1 |
| code | 3 | **PASS** | 0 | 0 | 0 | 3 |
| visual | 3 | **PASS WITH NOTES** | 0 | 0 | 0 | 3 |
| security | 3 | **PASS WITH NOTES** | 0 | 0 | 1 | 1 |

All three round-3 auditors recomputed the tree hash and matched. The run passes: every
launched auditor's final verdict is PASS or PASS WITH NOTES with no P0/P1.

## Findings and how they were closed

- **P1 storage (code + security round 1)** — the v2 calibration JSON is 637+ characters and
  `Setting.value` is `varchar(255)` (confirmed on the live MySQL). Closed by owner decision
  8: an additive `behavior_calibrations(project_id PK, payload TEXT, created_at)` table
  created by `Base.metadata.create_all`; `Setting.value` untouched, no ALTER.
- **P1 `/validate` IDOR (security round 1, pre-existing)** — closed by owner decision 9:
  `get_current_user` + `check_project_access` in `app.py`, with a team-mode test. The
  exploit was reproduced as closed in round 3.
- **P1 orphan calibration row (security round 2)** — `_purge_projects` now deletes the rows
  in the same transaction and invalidates every purged id's cache; the code auditor's
  mutation probes and the security auditor's end-to-end exploit both confirm closure, with
  a negative control proving the test is not vacuous.
- **P2 refusal-after-save** — a refused calibration now returns the thresholds in force.
- **P2 missing access tests** — 401/403/200/403 team-mode tests for `summary` and `review`.
- **Visual P2/P3s** — trigger class separated from the list root; zero-label empty state no
  longer claims agreement; EN singular; the counts strip is gap-only (no separator glyph at
  any wrap); the open thresholds dialog re-renders on locale change; `DESIGN.md` matches.
- **Code P3s** — dead imports and dead i18n keys removed.

## Deferred P2/P3 (no blocker)

- **P2 (security-3) — cache invalidation is not generation-checked.** A reader whose SELECT
  precedes the purge commit can re-insert the retired thresholds after
  `invalidate_thresholds_cache`, and a project that later takes the id runs its rules on
  them for up to 60 s. Reproduced only by widening the two-line window; narrow.
- **P2 — `summary`/`review`/`thresholds` re-measure the project per call** (0.30 s at
  2 000 labels; linear, no ceiling). Caching is later work.
- **P2 — the calibration fit runs synchronously** (16.6 s at 10 500 labels). Plan §4
  permits a synchronous bounded fit; a cap or a job belongs to a later stage.
- **P3 — write paths 500 on a database where `behavior_calibrations` was hand-dropped**
  (`create_all` runs at startup, so every supported start has the table).
- **P3 — `behavior.thresholds.engine.ml` key is missing**, so an S3 `engine="ml"` would
  print a raw key. S3 adds it with the engine switch.
- **P3 (pre-existing) — `classifier_meta` omits `exists` when a `.meta.json` exists**, so
  the shipped status line says "not trained" with a model present. S3 rewrites the endpoint.
- **P3 (pre-existing) — the settings title flips to "New project" on a live language
  switch**; mixed decimal separators in the review `reason` column (the reason string is the
  backend contract, printed verbatim).
- **Report-accuracy notes (children's reports, not code):** the backend report claims a
  "distance tie-break" that is not in the code (the grid order picks the low extreme; the
  plan prescribes no tie-break), and says "56 new i18n keys" where the real count is 53.
  The reports stay as written; this gate is the correction.

## Incident

A visual auditor's stray Tab+Enter pressed "Обучить ML-классификатор" on the demo instance
at 01:37:51, so `POST /api/projects/1/behavior/train_classifier` ran and wrote
`%TEMP%\pdb-baseline\models\behavior_clf_project_1.pkl` + `.meta.json`. This is a
RandomForest fit on the 24 demo labels, not YOLO, and it never touched the repository or
`:8000`. I deleted both files; `GET /behavior/summary` answers `model: {"exists": false}`
again, and the review/thresholds/counts were re-verified unchanged. The shipped "Train ML"
button is S3 scope and stays clickable by design.

## Pre-commit check

`git status --short` shows only the brief's paths, the run folder and (after write-back) the
plan's progress row. Nothing outside `## Ownership` moved: the frozen paths
(`tests/test_shell_contract.py`, `services/behavior_geometry.py`, `services/motion_service.py`,
`schemas.py`, `routers/images.py`, `js/command_palette.js`, `js/components/**`,
`requirements*.txt`) have an empty diff. Owner-approved additions beyond the original list:
`models.py` (additive table), `app.py` (one access check), `tests/test_idor.py`,
`tests/test_behavior_api.py`, `tests/test_behavior_source.py`,
`services/pipeline_service.py`, `services/project_service.py`.

Tree hash re-checked immediately before staging: identical to the pre-audit value.
