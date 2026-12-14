# Audit 1 — behavior-v2-s4 (documentation, ADR-0026, release V16.2.0)

- **Round:** 1
- **Date:** 2026-12-14
- **Branch:** `V16.2-Beta`, base `0aee488`, working tree uncommitted
- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s4/brief.md`
- **Scope audited:** `git status --porcelain -uall` = 7 modified files + the new
  `docs/adr/0026-behavior-engine-v2.md` + `docs/agents/runs/2026-12-13-behavior-v2-s4/**.`
  No product code, no migration, no dependency, no `.opencode/agents/**` moved.

## Verdict

`PASS WITH NOTES`

P0: 0 · P1: 0 · P2: 0 · P3: 2. Both P3s are documentation-precision wording; neither is false
and neither blocks the stage.

## Tree-SHA256

Recomputed by me:

```
sha256:2206ce2dba9553a76f3670d88cd1af72717143cd34174ee15ae52d4ef797d608
```

Orchestrator's stated value: `sha256:2206ce2dba9553a76f3670d88cd1af72717143cd34174ee15ae52d4ef797d608` — **identical.**

## Acceptance re-check

| # | Bullet | Verdict | Evidence I personally saw |
|---|---|---|---|
| 1 | ADR exists, template, seven required facts | **pass** | `docs/adr/0026-behavior-engine-v2.md:1` `# ADR-0026: …`, `:3` `## Статус`, `:5` `Accepted (V16.2.0)`, `:11` `## Контекст`, `:25` `## Решение`, `:225` `## Последствия`, `:247` `## Альтернативы`. §1 measurements/units table `:36-58` matches `services/behavior_geometry.py:99-116,198-308`. §2 rule order + confidence `:68-76` = `rules.CONFIDENCE` active 0.75 / walk 0.72 / lie 0.78 / eat 0.80 / stand 0.60 (`services/behavior_rules.py:77-83,141-191`). §2 threshold units `:80-87` = `config.py:146-151`. §3 grouped CV + `BEHAVIOR_CALIB_MIN_GAIN 0.02` guard `:99-137` = `services/behavior_service.py:86-92,798-805,901-902`. §4 ML gate + `+0.05` `:139-176` = `services/behavior_model.py:373-375,451-516,570-571`. §5 feature-schema `1`, model version `2` `:178-186` = `config.py:142,175`. §6 `drink` `:188-195` = `behavior_rules.py:69-73`, `behavior_service.py:1020,1117-1118`. |
| 2 | ADR index: one row, `Accepted (V16.2.0)` | **pass** | `docs/adr/README.md:32` `| [0026](0026-behavior-engine-v2.md) | … | Accepted (V16.2.0) |`; `git diff` is exactly `+1` line after `0025`. |
| 3 | README no stale promises; states drink/units/guard/gate/recompute/manual | **pass** | Badge `README.md:9` `version-16.2.0-0071e3`; new behaviour section `:139-171` (5 classes + drink not produced, torso-length units, `BEHAVIOR_CALIB_MIN_GAIN 0.02`, `BEHAVIOR_ML_PROMOTE_GAIN 0.05`, `_v2` artifact, engine `auto|rules|ml`, motion from torso anchors, hotkeys 1..6 / `behavior_source=manual`, recompute empty/all); MLOps line `:187`; `Поведение: правила vs ML` `:597-609`; ML limits `:685-688`. `Select-String` over `README.md` for `Grid`, `60%`, `>60`, `behavior_clf_project_{id}.pkl` → 0 matches; `behavior_clf_project_` only in the `_v2` form (5 hits). (P3 nit at `:595`, see Findings.) |
| 4 | Versions in sync; both release tests green | **pass** | `version.py:2` `APP_VERSION = "V16.2.0"`; `package.json` `"version": "16.2.0"`; `README.md:9` badge `16.2.0`; changelog `V16.2.0` `current: true` (`js/changelog.js:19`); `AGENTS.md:240` §8 literal `V16.2.0`, header `AGENTS.md:9` names V16.2.0. `npm run test:js` → 267/267. `test_version_py_and_package_json_are_in_sync` PASSED. |
| 5 | Changelog: index 0, `current`, RU/EN equal, no emoji, sprite ids, V16.1.0 unset | **pass** | `js/changelog.js:19` `{ version: 'V16.2.0', current: true, changes: [`; V16.1.0 `:52` has no `current` (`git diff` shows `-…current: true,` removed); RU 12 strings + 3 category objects = 15, EN 12 + 3 = 15 (lines `:20-34` vs `:36-50`); icons `target`, `sparkles`, `bug` exist at `index.html:91,94,126`; `check_ui_rules` emoji 0; `node --test` changelog suite inside the 267/267 pass. |
| 6 | `final-eval.md`: four project-31 rows, exact commands/numbers, DB named read-only | **pass** | `final-eval.md:19-38` legacy `4/23 = 0.174`; `:40-68` rules `18/23 = 0.783`; `:70-91` calibrated `macro_f1 0.8199`, `accuracy 0.7826`, walk excluded, effective == defaults; `:93-120` ML refusal (`walk 1 < 5`, `missing {"walk": 1}`). DB named MySQL `pig_dataset`, read-only, `:6-11`. I re-ran all four commands and every printed number matches (see Checks). |
| 7 | Full fast run green except the named line-ending failure | **pass** | `pytest -q -m "not slow and not ml"` → **1 failed, 1253 passed, 4 skipped**; the single failure is `test_manifest_is_unchanged_without_an_owner_decision`, and no other. Confirmed CRLF-only: tracked blob LF sha256 = the pinned `84d2a517…`, working-copy 198-CRLF sha256 = `dc311281…`, `git diff` empty for the file. |
| 8 | Counters ≤ preflight; i18n 0; test:js 0 fails; typecheck clean; ruff clean | **pass** | `check_ui_rules.py` → `emoji 0, inline_css 283, important_css 64, patch_tags 262, raw_hex_css 48, cyrillic_html 0, window_globals 512, main_js_lines 11756` (identical to preflight, main.js did not grow). `check_i18n.py` → 0. `npm run test:js` → tests 267 / pass 267 / fail 0. `npm run typecheck:features` → clean. `ruff check .` → All checks passed. |

## Findings

### P3 — `README.md:595` — pipeline stage list still calls the engine "эвристика или ML-классификатор" — softens the v2 vocabulary two lines above the corrected section — a correct fix says "правила или ML-классификатор по выбранному движку проекта" — evidence: `README.md:595` `4. **Behavior** — анализирует скелет и движение (эвристика или ML-классификатор).`; the shipped word is `rules` (`services/behavior_service.py:433 ENGINE_CHOICES = ("auto","rules","ml")`). Not false (the rules are a heuristic) and not in the brief's forbidden list, so non-blocking.

### P3 — `docs/adr/0026-behavior-engine-v2.md:38` — the `body_len` formula names only the bbox fallback — the code also falls back to the spread of visible points when no bbox is supplied — a correct fix reads `hypot(withers, hip)`, else `0.6 * hypot(w, h)` where `w/h` come from the bbox or the visible points — evidence: `services/behavior_geometry.py:237-238` (`body_len = 0.6 * math.hypot(width, height)`), `:164-171` (`_bbox_geometry` builds `w/h` from points when `bbox` is `None`). The shipped request path always passes a bbox, so the statement is true in practice; the function signature admits `bbox=None`.

## Checks I ran

```
py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
  -> sha256:2206ce2dba9553a76f3670d88cd1af72717143cd34174ee15ae52d4ef797d608   (matches orchestrator)

git status --porcelain -uall
  -> 7 modified (AGENTS.md, README.md, docs/adr/README.md, js/changelog.js, package.json,
     tests/test_shell_release_contract.py, version.py) + docs/adr/0026 + run dir. Nothing else.
git status --porcelain -- .opencode          -> empty (untouched)
git status --porcelain -- requirements.txt requirements.lock -> empty
git status --porcelain -- services routers models.py schemas.py config.py app.py js/features js/main.js index.html style.css i18n.js -> empty
git status --porcelain -- docs/behavior-v2-plan.md -> empty (orchestrator write-back not present)

py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
  -> agreement 4/23 = 0.174 ; predicted: <none> 1, drink 14, eat 4, stand 5
py -3.13 scripts/behavior_eval.py --project 31 --engine rules
  -> agreement 18/23 = 0.783 ; predicted: <none> 1, eat 11, lie 1, stand 11
py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
  -> grouped CV: 5 folds | 23 samples | 5 groups ; excluded from the metric: walk
     effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
     defaults : macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
py -3.13 scripts/behavior_eval.py --project 31 --engine rules --json
  -> "agree": 18, "evaluated": 23, "agreement": 0.782608695652174,
     thresholds {head_down 1.0, lie_hoof 0.35, lie_extent 1.1, walk_speed 0.25,
                 active_speed 1.0, active_displacement 0.6}
     (each run prints the expected DB_PASSWORD warning on stderr first)

py -3.13 -m pytest -q -m "not slow and not ml"
  -> 1 failed, 1253 passed, 4 skipped in 161.34s
     FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
py -3.13 -m pytest -q tests/test_shell_release_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py
  -> 1 failed, 55 passed ; only the same manifest failure
  manifest proof: LF blob sha256 = 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f (== pin),
                  working file (198 CRLF) sha256 = dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e,
                  git diff for the file empty -> line endings only, owner decision 2026-12-13

py -3.13 -m ruff check .                 -> All checks passed!
python scripts/check_ui_rules.py         -> all counters == preflight; main_js_lines 11756; OK: no UI debt regression.
python scripts/check_i18n.py             -> OK: no new untranslated strings (legacy baseline: 0).
python scripts/check_agent_roster.py     -> agent roster: clean (8 agents, 7 subagents)
npm run typecheck:features               -> tsc --noEmit -p tsconfig.features.json (clean, no output)
npm run test:js                          -> tests 267 / pass 267 / fail 0
py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports
  -> Found 88 errors in 14 files (checked 73 source files); mypy-baseline.txt has 89 lines (preflight 88) -> no growth
```

## Notes for the owner

- P3s above are the only gaps; both are wording, neither is a false current-path claim.
- Pre-existing, not introduced here: `routers/behavior.py:9-12` says the engine switch needs `model.manage`, while the enforcing table `services/route_permissions.py:198` and ADR-0026 §7 correctly say `project.manage`. Worth a later one-line docstring fix.
- ADR §3 guard compares OOF fitted macro-F1 against the *in-sample* defaults macro-F1 (`behavior_service.py:894-902`); the ADR wording ("macro-F1 умолчаний") is accurate as written.
- The `AGENTS.md` header/§8 and `tests/test_shell_release_contract.py:289` edits are minimal release bookkeeping, identical in kind to the V16.1.0 release; no assertion logic was weakened.
- `final-eval.md` cites S2/S3 gate lines that exist and say what it quotes; its script/test line numbers (`behavior_eval.py:388-404`, `behavior_model.py:507-516`, `test_behavior_model.py:183-195`) are correct.
