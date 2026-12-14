# Implement (server half) — 2026-12-13-behavior-v2-s4

## Status

blocked

Reason: two paths in the brief's `## Ownership` — `README.md` and `AGENTS.md` — are **not in this
agent's edit allow-list** (`.opencode/agents/backend-implementer.md` permits `version.py`,
`package.json`, `tests/**`, `scripts/**`, `docs/**` and denies `*`). Both edits were attempted
twice and the tool refused with `permission.rejected: Permission denied: edit`. I did not route
around the guard with a shell write.

Everything else in the server half is implemented and verified. Because `version.py` /
`package.json` are bumped and the UI half already landed the `V16.2.0` changelog entry, the tree
is **not green in one place**: `tests/js/release-contract.test.mjs` → "the README badge names the
same version" fails (`README badge says 16.1.0, package.json says 16.2.0`). Reverting the bump
would only move the failure to "changelog marks V16.2.0 current, version.py says V16.1.0", so the
bump is kept and the one missing line is spelled out under `## Open questions`.

## Files changed

- `docs/adr/0026-behavior-engine-v2.md` — new ADR: measurements and units, rule order with
  per-branch confidence, threshold units, grouped-CV calibration with the save guard, the ML
  promotion gate, feature-schema version, `drink` policy, engine selection, HTTP rights.
- `docs/adr/README.md` — one row after `0025` → `0026-behavior-engine-v2.md`,
  status `Accepted (V16.2.0)`.
- `version.py` — `APP_VERSION = "V16.2.0"`.
- `package.json` — `"version": "16.2.0"`.
- `tests/test_shell_release_contract.py` — one pinned literal
  `assert app_version == "V16.2.0"` (line 289); nothing else in the file.
- `docs/agents/runs/2026-12-13-behavior-v2-s4/final-eval.md` — project-31 evidence with the four
  rows and the exact command per row, database named, read-only provenance.
- **Not changed (blocked):** `README.md`, `AGENTS.md`.

## What changed

1. **ADR acceptance bullet** → `docs/adr/0026-behavior-engine-v2.md` (217 lines). Facts it pins,
   each read out of the tree today:
   - §1 measurements: `body_len` = fraction of the frame (`hypot(withers, hip)`, else
     `0.6 * hypot(bbox.w, bbox.h)`); every pose number divided by `body_len` → torso lengths;
     `spine_tilt` in radians; `speed` in torso lengths/second, `displacement` in torso lengths;
     missing evidence is `None`, never `0.0`; `quality` = share of the three mandatory anchors
     (`services/behavior_geometry.py:99-116`, `198-308`).
   - §2 rule order with confidence per branch: `active` 0.75 → `walk` 0.72 → `lie` 0.78 →
     `eat` 0.80 → `stand` 0.60, plus the two `None` branches `no_visible_keypoints` /
     `need_nose_and_spine` (`services/behavior_rules.py:57-83`, `141-191`).
   - §2 threshold units table: `head_down 1.0`, `lie_hoof 0.35`, `lie_extent 1.10` in torso
     lengths; `walk_speed 0.25`, `active_speed 1.00` in torso lengths/second;
     `active_displacement 0.60` in torso lengths (`config.py:146-151`).
   - §3 calibration: min 10 usable labels, `manual_only` at 10 manual labels,
     `GroupKFold(min(5, groups))` with `animal:`/`video:`/`image:` groups, target classes with
     support ≥ 3, coordinate descent 2 passes over the `BEHAVIOR_CALIB_GRID_*` grids,
     save only when OOF macro-F1 ≥ baseline + `BEHAVIOR_CALIB_MIN_GAIN = 0.02`, store in the
     `behavior_calibrations` table (`payload` TEXT, version 2), cache invalidation, fingerprint
     for `stale` (`services/behavior_service.py:74-92`, `653-960`; `models.py:97-109`).
   - §4 ML gate: refusal order and exact keys (`error.mlTooManySamples` at 10 000,
     `error.mlNotEnoughSamples` at 20 samples / 3 groups, `error.mlNotEnoughClassSamples` at 5 per
     class), pipeline `SimpleImputer(median)` + `RandomForestClassifier(200, balanced,
     min_samples_leaf=2, random_state=42)`, grouped CV, `promoted = oof_macro_f1 >=
     rules_macro_f1 + BEHAVIOR_ML_PROMOTE_GAIN (0.05)`, abstain below
     `BEHAVIOR_ML_MIN_PROBA = 0.55`, loader refusals and `stale` reasons, the `_v2` artifact paths
     (`services/behavior_model.py:1-40`, `224-320`, `449-626`).
   - §5 feature-schema version: `BEHAVIOR_FEATURE_SCHEMA_VERSION = 1`, 15 feature names, `nan` for
     a missing value, `BEHAVIOR_ML_MODEL_VERSION = 2` (`config.py:142`, `175`;
     `services/behavior_geometry.py:69-135`).
   - §6 `drink`: never produced by rules (`PRODUCIBLE_CLASSES`, `EXCLUDED_CLASSES`), stays in the
     dictionary/export/manual, `excluded_classes: ["drink"]` on the thresholds response, review
     rows carry `drink_not_producible`; ML only, or a drinking zone that this release does not add.
   - §7 engine word `auto|rules|ml`, 400 `error.badEngine`, 409 `error.mlUnavailable`,
     `auto` = model only when loadable **and** promoted, `ml` never falls back; DB vocabulary
     `heuristic|manual|classifier`, manual edit → `manual`; recompute `empty`/`all` in the
     background with 409 while a pipeline runs; the rights from
     `services/route_permissions.py:47-48`, `182`, `190-198`, `250-254`.
2. **ADR index** → one row, `Accepted (V16.2.0)`, right after `0025`.
3. **README** → blocked (see `## Open questions` for the exact text). Nothing in `README.md`
   changed, so no claim was touched.
4. **Version synchronism** → `version.py` `V16.2.0`; `package.json` `16.2.0`; changelog read and
   verified (see below); `AGENTS.md` §8 + header **blocked**; README badge **blocked**.
   `tests/test_shell_release_contract.py::test_version_py_and_package_json_are_in_sync` green with
   the moved pin.
5. **Changelog cross-check** (read-only, other half's file): `js/changelog.js:19`
   `{ version: 'V16.2.0', current: true, changes: [`; `:52` `{ version: 'V16.1.0', changes: [`
   (`current` removed, not set to `false`); RU 12 text lines + 3 category objects, EN 12 + 3 —
   equal length; category icons `target`, `sparkles`, `bug` all exist as `#i-target`,
   `#i-sparkles`, `#i-bug` in `index.html:91,94,126`; no emoji in the entry.
6. **`final-eval.md`** → four rows produced by four runs of my own on 2026-12-14 against the local
   MySQL `pig_dataset`, read-only. Numbers: legacy `4/23 = 0.174`; rules `18/23 = 0.783`;
   calibrated = rules with `macro_f1 0.8199` for both effective and default thresholds (no stored
   calibration, guard not cleared); ML = the script's exit-2 refusal plus the platform answer
   `walk 1 < BEHAVIOR_ML_MIN_PER_CLASS = 5`, pinned by `tests/test_behavior_model.py:183-195` and
   the S3 gate (`docs/agents/runs/2026-12-13-behavior-v2-s3/gate.md:51-54`, `:184`).

## Contract touched

`none`. The only shared string is the release name: **`V16.2.0`** (`version.py`, changelog entry)
and **`16.2.0`** (`package.json`, README badge). No endpoint, request/response field, error code,
status code, DB column, migration or i18n key changed.

## Threat surface

`none`. No auth, permission, IDOR, SSRF, traversal, XSS, key-scoping or secret-handling code
changed. The ADR documents the existing rights table (`model.inference` / `model.manage` /
`pipeline.run` / `project.manage` / `annotation.write`) and the IDOR guards
(`check_project_access` / `check_image_access`) as they ship; `docs/**` and `tests/**` edits only.

## Skills used

`none`. The area was named by the brief, so no `graphify query` was needed; no library behaviour
was in question, so no `context7`; no bug hunt, no performance measurement.

## Verification

Run from the repository root, `py -3.13` = 3.13.1.

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
project 31 - engine legacy (audit motion path)
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, drink 14, eat 4, stand 5
agreement 4/23 = 0.174
other motion path (predict): agreement 1/23 = 0.043

> py -3.13 scripts/behavior_eval.py --project 31 --engine rules
predicted: <none> 1, eat 11, lie 1, stand 11
agreement 18/23 = 0.783
other motion path (predict): agreement 13/23 = 0.565

> py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
grouped CV: 5 folds | 23 samples | 5 groups
excluded from the metric: walk
  effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
  defaults : macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00

> py -3.13 scripts/behavior_eval.py --project 31 --engine rules --json
"agree": 18, "evaluated": 23, "agreement": 0.782608695652174,
"thresholds": {"head_down": 1.0, "lie_hoof": 0.35, "lie_extent": 1.1,
               "walk_speed": 0.25, "active_speed": 1.0, "active_displacement": 0.6}

> py -3.13 scripts/behavior_eval.py --project 31 --engine ml
engine ml is not available in this stage (S3); use --engine rules
exit=2
```

All five printed the expected `DB_PASSWORD` warning on stderr first (PowerShell surfaces it as a
native-command error record; the numbers follow it). The three read-only modes agree with the
journal baseline (`4/23 = 0.174`, `18/23 = 0.783`, `macro_f1 0.8199`) — no number moved.

```
> py -3.13 -m pytest -q tests/test_shell_release_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py
1 failed, 55 passed in 5.50s
  FAILED test_manifest_is_unchanged_without_an_owner_decision   (pre-existing CRLF failure, owner decision 2026-12-13)
  test_version_py_and_package_json_are_in_sync                   PASSED with the moved pin

> py -3.13 -m pytest -q -m "not slow and not ml"
1 failed, 1253 passed, 4 skipped in 144.01s
  FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
  (same pre-existing line-ending failure; 4 skips: 2 × prometheus instrumentator absent, 2 × symlinks unsupported on Windows)

> py -3.13 -m ruff check .
All checks passed!

> py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports
Found 88 errors in 14 files (checked 73 source files)
  (mypy-baseline.txt has 89 lines; preflight reported 88 — nothing new)

> py -3.13 scripts/check_ui_rules.py
emoji 0 | inline_css 283 | important_css 64 | patch_tags 262 | raw_hex_css 48 |
cyrillic_html 0 | window_globals 512 | main_js_lines 11756
OK: no UI debt regression.   (identical to the preflight block)

> py -3.13 scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

> py -3.13 scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)

> npm run test:js
1 failing test: tests/js/release-contract.test.mjs:36 "the README badge names the same version"
  README badge says 16.1.0, package.json says 16.2.0
(the other 266 tests pass; this is the blocked README line, not a code defect)
```

Not run, by rule: model inference, training, anything writing the application database,
`npm run typecheck:features` (UI half), browser/`:8010` checks (no UI state is mine).

## Acceptance

| # | Verdict | Evidence |
|---|---|---|
| 1 | **pass** | `docs/adr/0026-behavior-engine-v2.md`: `# ADR-0026: …`, `## Статус` = `Accepted (V16.2.0)`, `## Контекст`/`## Решение`/`## Последствия`/`## Альтернативы`; §1 measurements+units, §2 rule order with confidence 0.75/0.72/0.78/0.80/0.60 and threshold units, §3 grouped CV + `BEHAVIOR_CALIB_MIN_GAIN 0.02` guard, §4 ML gate (`+0.05`, `MIN_PER_CLASS 5`), §5 feature-schema version 1, §6 `drink` policy. |
| 2 | **pass** | `docs/adr/README.md:32` — one row, `0026-behavior-engine-v2.md`, `Accepted (V16.2.0)`. |
| 3 | **fail (blocked)** | `README.md` is denied to this agent; its stale claims are intact (`:141` bbox-relative + Grid Search, `:142` ">60 % перебивает", `:567-568` bbox-relative and `models/behavior_clf_project_{id}.pkl`, `:644-645` old path). Exact replacement text is in `## Open questions`. |
| 4 | **partial** | `version.py` V16.2.0, `package.json` 16.2.0, changelog `current` V16.2.0, `test_shell_release_contract` green. README badge and `AGENTS.md` §8/header blocked → `release-contract.test.mjs` red on the badge. |
| 5 | **pass (other half)** | Read-only check of `js/changelog.js`: `:19` V16.2.0 `current: true`, `:52` V16.1.0 without `current`, RU/EN equal (12+3), icons exist, no emoji. |
| 6 | **pass** | `final-eval.md` with four rows from my own runs, commands quoted, MySQL `pig_dataset` named as read-only. |
| 7 | **pass** | `pytest -q -m "not slow and not ml"` → 1253 passed, 4 skipped, 1 failed = the named pre-existing line-ending failure only. |
| 8 | **pass (server part)** | `check_ui_rules` identical to preflight (11756 / 283 / 64 / 262 / 48 / 512 / 0), `check_i18n` 0, `ruff` clean, `npm run test:js` 266 pass + the blocked badge test. |

## Deviations from the brief

- **Stopped instead of editing `README.md` / `AGENTS.md`.** Not a choice: the agent permission
  list denies both. Reported rather than bypassed.
- **`--engine ml` was run**, although the brief only names the three read-only modes. It exits
  before opening a session (`scripts/behavior_eval.py:380-386`), so it reads nothing and writes
  nothing; the output is the documented refusal, needed for the ML row.
- **No `POST /calibrate` was issued** to obtain the calibrated row: it is a write endpoint, and
  the brief forbids writing. The row rests on `--folds` (effective thresholds == defaults) plus
  the S2 gate's read-only measurement of the refusal.
- Nothing else: no `services/**`, `routers/**`, `config.py`, `models.py`, `schemas.py`,
  `scripts/**`, `js/**`, design doc, plan, journal, gate or audit report was touched.

## Blocked on the other half

`none` for the UI half. `js/changelog.js` landed correctly (V16.2.0 current, V16.1.0 unset, RU/EN
equal, existing sprite ids `target`/`sparkles`/`bug`).

## Open questions

1. **Permission for `README.md` and `AGENTS.md`.** Add to `.opencode/agents/backend-implementer.md`
   `permissions`:
   ```yaml
     - action: edit
       resource: "README.md"
       effect: allow
     - action: edit
       resource: "AGENTS.md"
       effect: allow
   ```
   and re-run the server half, or apply the edits below yourself (primary agent has the rights).
   Until then `npm run test:js` stays red on exactly one assertion.

2. **`AGENTS.md`, two spots, exact text.** Line 9-13:

   old →
   ```
   **Current work:** V16.1.0 — COCO/YOLO-pose dataset import with skeletons; plan:
   `docs/import-pose-datasets-plan.md`. 16.0 release notes stay as history:
   ```
   new →
   ```
   **Current work:** V16.2.0 — behaviour engine v2: torso-length measurements, rules,
   calibrated thresholds, gated ML; plan: `docs/behavior-v2-plan.md`. 16.0 release notes stay as
   history:
   ```

   Line 239: `- Version source of truth: \`version.py\` (\`APP_VERSION = "V16.1.0"\`).` →
   `- Version source of truth: \`version.py\` (\`APP_VERSION = "V16.2.0"\`).`

3. **`README.md`, exact edits** (line numbers of the pre-edit file; all claims below are true of
   the shipped code, cross-checked against `services/behavior_*.py`, `config.py:140-176`,
   `routers/behavior.py`, `services/route_permissions.py`).

   a. Line 9 badge: `version-16.1.0-0071e3` → `version-16.2.0-0071e3`.

   b. Line 28 (feature list): replace
   `4. **Поведение** — эвристика по геометрии или **ML-классификатор** (RandomForest), обученный на ваших данных.`
   with
   `4. **Поведение** — правила по геометрии скелета в длинах торса, калибровка порогов по вашим меткам и **ML-классификатор** (RandomForest), который включается только после проверки на отложенных животных.`

   c. Lines 139-145, replace the whole section body with:

   ```
   ### 🧠 Поведение животного
   - **6 классов**: eat, drink, lie, stand, walk, active. Правила выдают пять из них; `drink`
     автоматически не появляется.
   - **Правила по позе**. Пороги заданы в длинах торса (насколько нос ниже спины, насколько
     копыта ниже спины) и в длинах торса в секунду (как быстро движется животное), поэтому один
     набор работает на разных камерах и на животных разного размера. Значения — в `config.py`
     (`BEHAVIOR_HEAD_DOWN`, `BEHAVIOR_LIE_HOOF`, `BEHAVIOR_LIE_EXTENT`, `BEHAVIOR_WALK_SPEED`,
     `BEHAVIOR_ACTIVE_SPEED`, `BEHAVIOR_ACTIVE_DISPLACEMENT`).
   - **`drink` правилами не выдаётся**: на одном кадре «пьёт» и «ест» — одна поза, а зоны
     поилки нет. Класс остаётся в словаре, в экспорте и в ручной разметке; автоматически его
     может дать только обученная модель (или будущая зона поилки, которой в этой версии нет).
   - **Калибровка** подбирает те же пороги по меткам проекта и сохраняет их только при
     улучшении macro-F1 на отложенных животных минимум на 0.02
     (`BEHAVIOR_CALIB_MIN_GAIN`); иначе отвечает «улучшения нет» и оставляет прежние значения.
     Разбиение групповое: кадры одного животного не попадают одновременно в обучение и в
     проверку.
   - **ML-классификатор** (RandomForest на признаках скелета) обучается в настройках проекта и
     становится рабочим только если обыгрывает правила на отложенных животных на 0.05 macro-F1
     (`BEHAVIOR_ML_PROMOTE_GAIN`); иначе остаётся диагностикой, а отвечают правила. Обучение
     отказывается, если примеров мало, и называет классы, которых не хватает (нужно ≥ 20 меток,
     ≥ 3 животных, ≥ 5 примеров на класс). Артефакт привязан к проекту:
     `models/behavior/behavior_clf_project_{id}_v2.pkl` + `.meta.json`. Файл из прежних версий
     не загружается и показывается как устаревший.
   - **Движок проекта** — `auto` (по умолчанию), `rules` или `ml`: на проект один источник
     ответа, «модель с вето эвристики по уверенности» больше нет.
   - **Motion-aware**: `walk` и `active` возможны только когда есть предыдущий кадр — скорость
     считается в длинах торса в секунду по смещению корпуса (withers, mid_spine, hip,
     tail_base; голова в центр не входит).
   - **Ручная установка** — кнопки в панели или горячие клавиши 1..6; ручная правка сохраняется
     с `behavior_source=manual`.
   - **Пересчёт поведения** — «только пустые» (по умолчанию) заполняет кадры без метки, «все»
     перезаписывает; считается в фоне через pipeline, прогресс — в общем статусе pipeline.
   - **Валидация экспертом**: в панели атрибутов кнопка «✅ валидация» — эксперт вводит истинное
     поведение, приложение сравнивает с авто-разметкой и показывает совпадение.
   ```

   d. Line 160: replace
   `- **ML-классификатор поведения**: обучение через кнопку в настройках проекта. При смене класса проекта (если обучен на другой) — показывается предупреждение.`
   with (note the literal `+0.05` inline):
   `- **ML-классификатор поведения**: обучение через кнопку в настройках проекта; метрики считаются на отложенных животных и сравниваются с правилами, модель включается только при выигрыше +0.05 OOF macro-F1. Артефакт — models/behavior/behavior_clf_project_{id}_v2.pkl + .meta.json; при смене класса проекта показывается предупреждение.`
   (in the file, wrap the two artifact names in backticks).

   e. Line 435: `│   ├── ml.py           # авторазметка, SAM, поведение` →
   `│   ├── ml.py           # авторазметка, SAM, валидация поведения` and add after it
   `│   ├── behavior.py     # поведение: предсказание, калибровка, модель, пересчёт`.

   f. Line 446: `│   ├── behavior_service.py   # эвристики + ML-классификатор` → three rows
   `│   ├── behavior_service.py   # движок поведения: правила, калибровка, выбор движка`,
   `│   ├── behavior_geometry.py  # измерения позы в длинах торса`,
   `│   ├── behavior_rules.py     # правила v2 и их пороги`,
   `│   ├── behavior_model.py     # ML-артефакт v2: обучение, гейт, загрузка`.

   g. Line 504: `├── models/             # .pt-модели + behavior_clf_*.pkl (не в git)` →
   `├── models/             # .pt-модели + behavior/behavior_clf_project_*_v2.pkl (не в git)`.

   h. Lines 566-568, replace the section body with:

   ```
   ### Поведение: правила vs ML
   - **Правила** работают из коробки и не требуют обучения. Всё нормировано на длину торса, а
     не на рамку: 16:9 и 1:1 дают одинаковый результат, и пороги переносятся на другую камеру.
     Правила выдают eat, lie, stand и — при наличии движения — walk и active; `drink` они не
     выдают.
   - **Калибровка** подстраивает пороги под проект и сохраняет результат только при улучшении
     macro-F1 на отложенных животных (≥ 0.02), иначе оставляет значения по умолчанию.
   - **ML-классификатор** обучается на признаках скелета в настройках проекта. Метрики
     считаются на отложенных животных (группы — животное, видео, кадр) и сравниваются с
     правилами: модель становится рабочей только при выигрыше `+0.05` OOF macro-F1, иначе
     остаётся диагностикой и движок проекта её не берёт. Артефакт —
     `models/behavior/behavior_clf_project_{id}_v2.pkl` + `.meta.json`, привязан к проекту
     (классу животного).
   ```

   i. Lines 644-645: replace
   `- **ML-классификатор поведения** требует ≥20 размеченных поведений,\n  привязан к `project_id` (файл `behavior_clf_project_{id}.pkl`).`
   with
   `- **ML-классификатор поведения** требует ≥20 размеченных поведений, ≥3 групп (животное /\n  видео / кадр) и ≥5 примеров на класс; иначе обучение отказывается с точным списком чего не\n  хватает. Артефакт привязан к `project_id` (`models/behavior/behavior_clf_project_{id}_v2.pkl`\n  + `.meta.json`).`

   After (a), the two `89 ошиб` lines (`README.md:679`, `:801`) stay untouched and
   `test_readme_mypy_baseline_matches_the_file` stays green.

4. **Should `scripts/behavior_eval.py`'s `--engine ml` message be refreshed?** It still says "not
   available in this stage (S3)", which S3's gate called a deferred item (`gate.md:97-98`). The S4
   brief forbids script changes, and `final-eval.md` quotes the message as it prints today. Not a
   blocker; a one-word fix for a later stage if you want it.

5. **Shipped-code disagreement, recorded not fixed:** `routers/behavior.py:9-12` (module docstring)
   says the engine switch needs `model.manage`, while the enforcing table
   `services/route_permissions.py:198` says `project.manage`. The ADR cites the table, because
   `_global_auth_middleware` reads the table. S4 may not change code, so the docstring stays as it
   is; the code auditor will see the same pair.

## Next-step risk

Until `README.md:9` is bumped, `npm run test:js` fails on exactly one assertion, so the S4 gate
cannot go green even though every other check in both halves passes.
