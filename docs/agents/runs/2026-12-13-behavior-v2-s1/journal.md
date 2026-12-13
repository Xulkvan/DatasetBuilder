# Run journal — 2026-12-13-behavior-v2-s1

- **Task:** plan stage `S1` of `docs/behavior-v2-plan.md` — measurement layer, one behaviour router, three bugs (bbox, foreign-project calibration target, `behavior_source`), offline eval script + project-31 fixture.
- **Class:** planned
- **Split:** server
- **Audit plan:** code+security
- **Base commit:** `568e0c9` (V16.2-Beta: behavior engine v2 plan)
- **Session:** orchestrator

## Preflight numbers (at `568e0c9`)

```
emoji 0 | inline_css 285 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (hard maximum 12306) | i18n 0
check_agent_roster.py: clean (8 agents, 7 subagents)
app.py 3475 | js/main.js 11803 | config.py 344 | routers/ml.py 462
routers/images.py 1067 | routers/projects.py 1280 | schemas.py 196
services/behavior_service.py 589 | services/motion_service.py 132
```

`git status --short` clean at start (only the graphify note).

## Preflight facts

- `py -3.13` = 3.13.1 with sqlalchemy 2.1.4, fastapi, sklearn, pytest 9.2.0,
  ruff 0.17.6. Plain `python` = 3.15 without packages → the brief pins `py -3.13`.
- Application DB is MySQL (`DB_ENGINE=mysql`, `pig_dataset`), reachable
  read-only. Project 31 «Свиньи_практика»: 24 images, 13 stand / 10 eat / 1 walk,
  24/24 `behavior_source IS NULL` — matches the plan's §1 dataset.
- `tests/conftest.py` pins sqlite + temp `DB_PATH`, so pytest never touches MySQL.
- `:8010` not needed: no visual acceptance bullet in this stage.

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Brief written from plan §S1 verbatim | orchestrator | — | done |
| 2 | Implement the server half | backend-implementer | ses_d8f091eb4ffeIUQVDQ4h957BBe | done — 8 modified + 9 new files, app.py 3475→3447, ml.py 462→390, projects.py 1280→1252 |
| 3 | Code audit | code-auditor | ses_d8ef4687cffeoaueAApbALWZ8O | done — PASS WITH NOTES (0 P0, 0 P1, 2 P2, 5 P3) |
| 4 | Security audit | security-auditor | ses_d8ef4687affeDvHibvj9dWD9g4 | done — PASS WITH NOTES (0 P0, 0 P1, 3 P3) |
| 5 | Final gate in the foreground | orchestrator | — | done — 1155 passed / 4 skipped / 1 pre-existing CRLF failure; ruff clean; counters unmoved; hash unchanged |
| 6 | Plan write-back + one commit | orchestrator | — | **blocked on one owner answer** (pre-existing red test) |

## Decisions I made

1. **`--engine legacy` default is the no-motion path (`4/23 = 0.174`).** My brief
   asked for motion "the way `predict_behavior` takes it", which the implementer
   measured as `1/23 = 0.043` — outside the accepted band. The plan decides it:
   §0.2 states `4/23 = 17.4 %` as the "before" number and acceptance 2 accepts
   0.15–0.20. A no-motion evaluation is the only reading that reproduces the
   plan's own baseline, so the implementer's default stands and
   `--motion predict` stays a documented diagnostic.
2. Implementer deviation 1 accepted: `tests/test_behavior_audit_thresholds.py`
   is outside the brief's file list but is nobody's read-only file, and the move
   forced its spy target (`routers.ml` → `routers.behavior`). The alternative was
   a router importing another router to keep a patch target alive. The auditor
   checks that no assertion was weakened.
3. Deviation 5 accepted: `_try_classifier` gained `canonical_by_name` and proves
   it at function level, while the public wrapper still does not pass the override
   map. Brief acceptance 4 forbids touching `predict_behavior_from_keypoints`, and
   the stage's task 21 asks exactly for "`_try_classifier` sees canonical names".

## Open items

- `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`
  is red at the base commit: the committed `docs/design/apple-pro-shell/action-manifest.json`
  hashes to `dc3112…` while the test pins `84d2a5…`. Proven by
  `git diff --stat HEAD -- <manifest> <test>` being empty, i.e. neither file is
  ours. Re-pinning an owner-approved digest is an owner decision → asked.

## Tree-SHA256 before the audit

`sha256:1442141f423b285c7a50d1ba0309c03eb03e7b1810254b31f85fd64094efb97f`
(`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`)
