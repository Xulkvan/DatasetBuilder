# Journal — 2026-12-13-behavior-v2-s3

- **Task:** stage `S3` of `docs/behavior-v2-plan.md` — ML v2 (artifact, grouped CV, promotion gate,
  feature-schema version), recompute, engine selection and model status.
- **Class:** planned. **Split:** sequential (backend → frontend). **Audit plan:**
  code+visual+security.
- **Base commit:** `42dd376` (behavior-v2: S2 — rules and calibration v2, review mode). Tree clean at
  intake (`git status --short` → 0 lines).
- **ADR:** number **0026** reserved by the orchestrator; S4 writes the file (decision 1 in the brief).

## Preflight (measured by the orchestrator, 2026-12-14)

```
python scripts/check_ui_rules.py
emoji 0 | inline_css 283 | important_css 64 | patch_tags 264
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11784 (hard maximum 12306)
OK: no UI debt regression.

python scripts/check_i18n.py                  → OK, baseline 0
python scripts/check_agent_roster.py          → clean (8 agents, 7 subagents)
scripts/demo_instance.ps1 -Status             → demo :8010 healthy (%TEMP%\pdb-baseline)
```

Environment facts recorded in the brief: sklearn 1.8.0 / numpy 2.2.5 with `GroupKFold` and
`SimpleImputer` importable under `py -3.13` (the stage's Stop condition about a missing estimator is not
triggered).

## Steps

| # | Step | Agent | Session | Status |
| --- | --- | --- | --- | --- |
| 1 | Brief + preflight | orchestrator | — | done |
| 2 | Backend half (contract) | backend-implementer | `ses_d8e591a73ffefPtcdcp57gcnlI` | done (2 rounds) |
| 3 | Frontend half (consumes the contract) | frontend-implementer | `ses_d8e3ec301ffehxyXDwxm83HVLU` | done |
| 4 | Restart `:8010` on the implemented tree | orchestrator | — | done |
| 5 | Audit r1: code + visual + security | code-auditor / visual-auditor / security-auditor | `ses_d8e308c39ffezSnM3q0GVUXVMp` / `ses_d8e308c32ffe0inONBh7Zs0OgH` / `ses_d8e308c30ffetFAWQi1UJx7xka` | done: PASS WITH NOTES / FAIL / FAIL |
| 6 | Fix loop round 1 (2 P1, 2 P2, 4 P3) | fixer | `ses_d8e20f356ffeLf5SkoUxMVjZCs` | done: 8 closed, 1 deferred |
| 6b | Audit r2: code + visual + security | code-auditor / visual-auditor / security-auditor | `ses_d8e171807ffevop8iMAzlb29pY` / `ses_d8e171806ffek3bNTI1TLzKDUt` / `ses_d8e171803ffe6woknktm6VpUkW` | code pending; visual PASS WITH NOTES; security PASS WITH NOTES |
| 7 | Final gate | orchestrator | — | in progress |
| 8 | Tree hash re-check | orchestrator | — | pending |
| 9 | Commit + plan write-back | orchestrator | — | pending |

## Instance log

- 2026-12-14 — `demo_instance.ps1 -Status` → healthy (no start needed at preflight).
- 2026-12-14 — demo data: seeded project **3** "S3 recompute scratch" in the demo database
  (`%TEMP%\pdb-baseline\data\dataset.db`) with `docs/agents/runs/2026-12-13-behavior-v2-s3/demo-seed.py`:
  3 frames copied from project 1 (ids 25–27), frame 25 mixed (1 `stand` label + 1 empty box), frames 26/27
  empty. Reason: acceptance 8 needs "Recompute behaviour" to fill empty frames without touching project 1's
  24 labelled frames (the S2/S4 eval baseline). Data only — no repository write, no upload copy.
- 2026-12-14 — demo data: seeded project **4** "S3 ML demo" with `demo-seed-ml.py` (36 boxes, 21 eat /
  15 stand, 3 animal groups, `nose_drop` boundary 0.8 vs the rule's 1.0) and trained it through the new
  endpoint: `trained=true, promoted=true`, OOF 1.0 vs rules 0.8333. Reason: the fixture's `walk: 1`
  refuses training by design, so the promoted/inactive UI state and `engine=ml` had no live state
  otherwise. RandomForest on demo data is allowed by the owner (plan §4).
- 2026-12-14 — the first `demo-seed.py` run copied only one keypoint per box (a cursor reused inside its
  own iteration in my seeder), so the first recompute applied 0. Fixed the seeder (`fetchall()` before
  inserting), dropped and re-seeded project 3; the recompute then applied 3, skipped 1. Recorded because
  the first live numbers in the gate would otherwise be wrong.
- 2026-12-14 — `:8010` restart: `-Restart` with the script's default interpreter failed
  (`ModuleNotFoundError: No module named 'fastapi'`; `python` on PATH is 3.15). Started with
  `-Start -Python "C:\Program Files\Python313\python.exe"`. Environment finding, not this stage's code;
  the script's `-Python` default is now wrong on this machine (owner decision).

## Notes

- Run folder name follows the plan §0.1 series (`2026-12-13-behavior-v2-s<N>`); the run itself is executed
  on 2026-12-14, which the brief's `Date` records.
