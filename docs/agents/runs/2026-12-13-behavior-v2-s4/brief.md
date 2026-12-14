# behavior-v2-s4

- **Id:** 2026-12-13-behavior-v2-s4
- **Date:** 2026-12-14
- **Source:** plan `docs/behavior-v2-plan.md` §`S4`
- **Class:** planned
- **Split:** parallel
- **Audit plan:** code+visual
- **ADR:** required, number `0026` (this stage writes it)
- **Base commit:** `0aee488`

## Goal

Release V16.2.0 is closed as documentation: `docs/adr/0026-behavior-engine-v2.md` records the
behaviour engine v2 as one decided architecture (measurements, rule order, units, grouped-CV
calibration, ML gate, feature-schema version, `drink` policy); `README.md` stops promising
what the shipped code does not do; `js/changelog.js` gains a bilingual V16.2.0 entry and loses
the `current` flag on V16.1.0; `version.py`, `package.json`, the README badge, `AGENTS.md` and
the release pin in `tests/test_shell_release_contract.py` all name `V16.2.0` / `16.2.0`; and
`docs/agents/runs/2026-12-13-behavior-v2-s4/final-eval.md` carries the project-31 numbers for
legacy / rules / calibrated / ML, each with the command that produced it.

No product code changes. S1–S3 shipped the behaviour; S4 only writes it down and renames the
release.

## Non-goals

- No change to `services/**`, `routers/**`, `app.py`, `models.py`, `schemas.py`, `config.py`,
  `js/features/**`, `js/main.js`, `index.html`, `style.css`, `i18n.js`. If the documentation
  cannot be written truthfully from the shipped code, **stop and report** instead of editing
  code.
- No new i18n keys. The behaviour UI text shipped in S2/S3; the changelog is bilingual
  content, not dictionary keys.
- No new sprite symbols in `index.html`: a changelog category heading may only reuse an icon
  id that already exists (`id="i-…"`).
- Do not edit `docs/behavior-v2-plan.md` (the orchestrator writes the progress row after the
  audit), `docs/agents/runs/**/brief.md`, `journal.md`, `gate.md`, or any audit report.
- Do not edit `docs/design/**`, `docs/release-notes-16.0.0.md`, `docs/import-pose-datasets-plan.md`.
- Do not touch a golden contract (`AGENTS.md` §2), a migration, a dependency or a security
  setting. `requirements.txt` and `requirements.lock` stay untouched.
- Do not fix `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`.
  It fails on this Windows checkout because of `core.autocrlf` line endings; the owner decided
  on 2026-12-13 to record it and commit (recorded in the S1/S2/S3 gates). It is not ours.
- No model inference, no training, no model download, no YOLO.

## Ownership

`ui` is `index.html`, `style.css`, `i18n.js`, `js/**`, `docs/design/**`; `server` is
everything else.

- `server` — `docs/adr/0026-behavior-engine-v2.md` — new ADR, number assigned by the
  orchestrator (highest committed is `0025`).
- `server` — `docs/adr/README.md` — one new table row after `0025`.
- `server` — `README.md` — behaviour sections, version badge, repo map rows, ML limits.
- `server` — `version.py` — `APP_VERSION = "V16.2.0"`.
- `server` — `package.json` — `"version": "16.2.0"`.
- `server` — `AGENTS.md` — two release-bookkeeping lines only, text quoted in this brief
  (the V16.1.0 release commit `8d6e981` did exactly the same).
- `server` — `tests/test_shell_release_contract.py` — one pinned literal in
  `test_version_py_and_package_json_are_in_sync` (`"V16.1.0"` → `"V16.2.0"`); nothing else in
  that file.
- `server` — `docs/agents/runs/2026-12-13-behavior-v2-s4/final-eval.md` — new evidence doc.
- `ui` — `js/changelog.js` — V16.2.0 entry (RU + EN), `current: true`, previous entry's
  `current` removed.

Nothing else is in scope. An edit outside these paths is a finding.

## Why the two extra server paths are in scope

The plan's stage file list does not name them, but acceptance 4 ("Версии синхронны") and
acceptance 5 ("Полный быстрый прогон зелёный") cannot both hold without them:

1. `tests/test_shell_release_contract.py:289` pins `assert app_version == "V16.1.0"`. Bumping
   `version.py` fails that test until the pin moves; the pin is release bookkeeping, not a
   weakened assertion (the same line was moved by the V16.1.0 release).
2. `AGENTS.md` line 239 states `version.py`'s literal value and the header names the current
   release. Leaving them would make the repository's contract file contradict the tree. Only
   those two spots move; §1–§12 rules and §2 golden contracts are untouched.

Both are recorded as orchestrator decisions in `gate.md`.

## Cross-layer contract

The two halves share exactly one string and nothing else:

- version name: `V16.2.0` (`version.py`, changelog entry) and `16.2.0` (`package.json`, README
  badge) — one release, four spellings-of-the-same-fact as `tests/js/release-contract.test.mjs`
  enforces;
- `js/changelog.js` entry object: `{ version: 'V16.2.0', current: true, changes: [...],
  changesEn: [...] }`, and the V16.1.0 entry must lose `current: true` (the type is
  `current?: boolean`, so the flag is removed, not set to `false`);
- no endpoint, no request/response shape, no error code, no i18n key changes.

## Verified facts

`none`. Nothing here depends on an external library behaviour or version.

## Plan stage, cut verbatim (`docs/behavior-v2-plan.md` §S4)

### S4 — ADR, документация, версия, финальная приёмка

**Класс:** planned · **Split:** parallel (server + ui, пути не пересекаются) ·
**Audit:** code · **ADR:** — этот этап его и пишет

#### Файлы

- Create: `docs/adr/NNNN-behavior-engine-v2.md` (номер выдаёт оркестратор)
- Modify: `docs/adr/README.md` (строка в таблице)
- Modify: `README.md` (раздел «Поведение»: убрать обещания, которых нет,
  описать единицы порогов, отказ ML, пересчёт)
- Modify: `js/changelog.js` (RU/EN, `current: true`, снять предыдущий)
- Modify: `version.py` (`V16.2.0`), `package.json` (`16.2.0`)
- Create: `docs/agents/runs/2026-12-13-behavior-v2-s4/final-eval.md`
  (числа: legacy / rules / calibrated / ML на проекте 31)

#### Acceptance

1. ADR описывает: измерения, порядок правил, единицы, калибровку с
   группированной CV, гейт ML, версию схемы признаков, политику
   `drink`.
2. README не обещает `drink` от правил и «автоматическое использование
   ML вместо эвристики» без гейта.
3. Changelog: RU и EN, без emoji, один `current: true`.
4. Версии синхронны.
5. Полный быстрый прогон зелёный.

#### Verification

```
pytest -q -m "not slow and not ml"
pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
python scripts/check_ui_rules.py
python scripts/check_i18n.py
python scripts/check_agent_roster.py
npm run typecheck:features
ruff check .
mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
python scripts/behavior_eval.py --project 31 --engine rules --json
```

## Acceptance (numbered, checkable)

1. `docs/adr/0026-behavior-engine-v2.md` exists, follows the `docs/adr/README.md` template
   (`# ADR-0026: …`, `## Статус` = `Accepted (V16.2.0)`, `## Контекст`, `## Решение`,
   `## Последствия`, `## Альтернативы`), and states all seven required things: measurements
   and their units, rule order with the confidence per branch, units of each threshold,
   calibration with grouped CV and the save guard, the ML gate, the feature-schema version,
   the `drink` policy.
2. `docs/adr/README.md` gains exactly one row pointing at `0026-behavior-engine-v2.md` with
   status `Accepted (V16.2.0)`.
3. README states, in the behaviour sections, that rules never produce `drink` (ML or a
   drinking zone only, and no zone exists in this release), that thresholds are in torso
   lengths / torso lengths per second, that calibration saves only on improvement, that a
   model is used only when promoted (`+0.05` OOF macro-F1 over the rules), that "recompute
   behaviour" exists with empty/all modes, and that manual edits set `behavior_source=manual`.
   No line still claims a bbox-relative heuristic, "Grid Search", "если классификатор уверен
   (>60%), он перебивает эвристику", or `models/behavior_clf_project_{id}.pkl` as the current
   artifact path.
4. README badge, `version.py`, `package.json`, the changelog `current` entry and `AGENTS.md`
   §8 all name V16.2.0 / 16.2.0; `tests/js/release-contract.test.mjs` and
   `tests/test_shell_release_contract.py` are green.
5. `js/changelog.js`: V16.2.0 is `VERSION_HISTORY[0]`, `current: true`, RU and EN arrays of
   equal length, no emoji, every category heading uses an existing sprite id, V16.1.0 no
   longer carries `current`.
6. `final-eval.md` carries the four project-31 rows (legacy, rules, calibrated, ML) with the
   exact command and the exact printed numbers for each, and names the database it read
   (read-only) — numbers must be produced by the implementer's own run, not copied from this
   brief.
7. `py -3.13 -m pytest -q -m "not slow and not ml"` is green except the pre-existing
   `test_manifest_is_unchanged_without_an_owner_decision` line-ending failure named above.
8. `python scripts/check_ui_rules.py` — every counter at or below the preflight,
   `main_js_lines` 11756; `python scripts/check_i18n.py` → 0; `npm run test:js` → 0 failures;
   `npm run typecheck:features` clean; `py -3.13 -m ruff check .` clean.

## Verification commands

Server half:

```
py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
py -3.13 scripts/behavior_eval.py --project 31 --engine rules
py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
py -3.13 scripts/behavior_eval.py --project 31 --engine rules --json
py -3.13 -m pytest -q tests/test_shell_release_contract.py tests/test_i18n_contract.py \
    tests/test_ui_rules.py tests/test_design_tokens.py
py -3.13 -m ruff check .
```

UI half:

```
npm run test:js
npm run typecheck:features
python scripts/check_ui_rules.py
python scripts/check_i18n.py
```

Both halves must also leave `py -3.13 -m pytest -q -m "not slow and not ml"` green (the
orchestrator runs the full suite in the gate).

## Preflight numbers (recorded by the orchestrator, not to be exceeded)

```
main_js_lines        11756   (hard maximum 12306)
inline_css             283   (maximum 300)
important_css           64   (maximum 64)
patch_tags             262   (maximum 267)
raw_hex_css             48   (maximum 79)
window_globals         512   (maximum 516)
emoji / cyrillic_html    0   (maximum 0)
check_i18n.py            0
```

## Environment

- `:8010` only; `:8000` is the owner's instance and is never touched. The orchestrator starts,
  restarts and stops `:8010`; a child never does.
- `:8010` is currently up and healthy (demo data root `%TEMP%\pdb-baseline`, sqlite, projects
  1–4). The changelog modal can be inspected there after the orchestrator restarts it.
- The application database on this machine is a local MySQL `pig_dataset` (the repository
  `.env` pins `DB_ENGINE=mysql`). `scripts/behavior_eval.py` is read-only by construction
  (`SELECT` only, `rollback()` + `close()`) and reading it is explicitly authorised by the
  plan §0.4. Its `DB_PASSWORD` warning line before the report is expected.
- **Never** run anything that writes to that database: no API write call, no calibration save,
  no training, no recompute, no seed script, no `create_all`. A run of `behavior_eval.py` in
  the three read-only modes above is the only database access in scope.
- No model inference, training or downloads.
- Visual states to capture (visual auditor): changelog entry V16.2.0 — light theme RU and
  dark theme EN, at 1280/1440/1920; the version string the app reports (`V16.2.0`); keyboard
  Esc closes the modal; reduced motion does not break it.

## Owner decisions already made (do not re-litigate)

- `drink` is not produced by rules; it stays in the dictionary, the export and manual
  labelling. ML or a drinking zone only, and this plan adds no zone (plan §2.1, §4).
- The project-31 label matrix is the S2 contract: rules **18/23 = 0.783**, legacy
  **4/23 = 0.174**, five disagreements (2 stand→eat, 1 stand→lie, 1 eat→stand, 1 walk→stand)
  plus one frame without a nose. The plan's "disagreements = 4" is superseded by the owner's
  answer of 2026-12-13.
- Calibration on project 31 refuses (`saved=false`, gain 0.0); the save path is proven on
  synthetic data only.
- ML training on project 31 must refuse with `missing={"walk":1}` — that is the correct,
  verifiable answer, not a defect.
- Release version is **V16.2.0** / **16.2.0**.
- The pre-existing `test_manifest_is_unchanged_without_an_owner_decision` line-ending failure
  stays unfixed and recorded (owner decision, 2026-12-13).

## Stop conditions

- The ADR would have to describe behaviour that disagrees with the shipped code — report the
  disagreement instead of choosing.
- A file outside `## Ownership` seems to need a change; ask, do not widen the diff.
- The version bump breaks anything beyond the one pinned literal named above.
- An eval number differs from the gate baseline recorded in `journal.md`
  (`4/23 = 0.174`, `18/23 = 0.783`, `macro_f1 0.8199`) — report it, do not "align" the doc.
- A changelog category would need a sprite icon that does not exist in `index.html`.
- A README claim cannot be made true without touching code.
- `:8010` cannot be started when a UI state must be checked, or vision is unavailable.
- Any write to the application database would be needed.
