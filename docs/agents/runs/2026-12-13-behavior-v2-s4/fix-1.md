# Fix 1 — 2026-12-13-behavior-v2-s4

Closes the blocked hunk of the `server` half: `README.md` and `AGENTS.md` were not in that
agent's edit allow-list. The two items were taken from
`docs/agents/runs/2026-12-13-behavior-v2-s4/implement-backend.md`, `## Open questions`, items 2
and 3, and applied as written, except for one claim that the shipped code does not support
(`## Findings closed`, item 3).

## Status

done

## Hunks applied

### `AGENTS.md` — item 2, two spots

1. Header block (was lines 9-10):

```
-**Current work:** V16.1.0 — COCO/YOLO-pose dataset import with skeletons; plan:
-`docs/import-pose-datasets-plan.md`. 16.0 release notes stay as history:
+**Current work:** V16.2.0 — behaviour engine v2: torso-length measurements, rules,
+calibrated thresholds, gated ML; plan: `docs/behavior-v2-plan.md`. 16.0 release notes stay as
+history:
 `docs/release-notes-16.0.0.md`. …
```

2. §8 (was line 239):

```
-- Version source of truth: `version.py` (`APP_VERSION = "V16.1.0"`).
+- Version source of truth: `version.py` (`APP_VERSION = "V16.2.0"`).
```

Nothing else in `AGENTS.md` moved; §2 golden contracts are byte-identical.

### `README.md` — items (a)-(i)

- (a) `:9` — `version-16.1.0-0071e3` → `version-16.2.0-0071e3`.
- (b) `:28` — feature list line 4: "эвристика по геометрии или ML-классификатор (RandomForest),
  обученный на ваших данных" → "правила по геометрии скелета в длинах торса, калибровка
  порогов по вашим меткам и ML-классификатор (RandomForest), который включается только после
  проверки на отложенных животных".
- (c) `:139` — the whole `### 🧠 Поведение животного` body replaced with the 11-bullet block
  (rules in torso lengths, `drink` not producible, calibration guard 0.02, ML gate 0.05,
  artifact `models/behavior/behavior_clf_project_{id}_v2.pkl` + `.meta.json`, engine
  `auto|rules|ml`, motion from torso anchors, manual hotkeys 1..6 / `behavior_source=manual`,
  recompute `empty|all`, expert validation).
- (d) `:160` — MLOps line: metrics on held-out animals, `+0.05` OOF macro-F1 gate, `_v2`
  artifact paths in backticks.
- (e) `:435` — `routers/ml.py` comment → "авторазметка, SAM, валидация поведения"; new row
  `│   ├── behavior.py     # поведение: предсказание, калибровка, модель, пересчёт`.
- (f) `:446` — one `behavior_service.py` row became four: `behavior_service.py`,
  `behavior_geometry.py`, `behavior_rules.py`, `behavior_model.py` (same 22-column alignment).
- (g) `:504` — `models/` comment → `.pt-модели + behavior/behavior_clf_project_*_v2.pkl`.
- (h) `:566` — `### Поведение: Эвристика vs ML` → `### Поведение: правила vs ML`, body replaced
  with the three-bullet block (torso normalisation, calibration ≥ 0.02, grouped ML gate `+0.05`).
- (i) `:644` — ML limits: ≥20 labels, ≥3 groups (animal / video / frame), ≥5 per class, refusal
  names the missing classes, `_v2` artifact path.

The two mypy-baseline mentions (`README.md:722` "89 ошибок", `:844` "89 известных ошибок")
were not touched (the pre-edit numbers were 679 and 801);
`tests/test_shell_release_contract.py::test_readme_mypy_baseline_matches_the_file` stays green.

## Findings closed

`P1` — `README.md:139-145` — the behaviour section promised `drink` from the rules, a
bbox-relative heuristic, "Grid Search", a `>60 %` confidence veto and
`models/behavior_clf_project_{id}.pkl` — none of which ships. Replaced with the rules-v2 text.
Verified against `services/behavior_rules.py:57-83,141-191` (six torso-length thresholds, order
active→walk→lie→eat→stand, `PRODUCIBLE_CLASSES` without `drink`), `config.py:142-176`.
`pytest tests/test_ui_rules.py tests/test_i18n_contract.py tests/test_design_tokens.py` green;
`npm run test:js` 267/267.

`P1` — `README.md:9` — the badge said `16.1.0` while `package.json` says `16.2.0`;
`tests/js/release-contract.test.mjs:36` was red. Badge now `version-16.2.0-0071e3`; the
`release-contract` tests pass (267/267).

`P1` — `AGENTS.md:9-13,239` — the contract file named `V16.1.0` as the current release and as
`version.py`'s literal. Both spots now `V16.2.0`; §2 untouched.

`P1` — `README.md:139-145`, claim corrected — the report's (c) block said the ML gate needs
"≥ 3 животных". The code checks 3 **g**roups, and a group is `animal:` when tracking exists,
else `video:` / `image:` (`services/behavior_service.py:653-663`,
`services/behavior_model.py:495-505` — `n_groups < BEHAVIOR_ML_MIN_GROUPS`, payload keys
`n_groups` / `min_groups`). The same delivery's item (i) already said "≥3 групп (животное /
видео / кадр)". Smallest true edit: the (c) line now says "≥ 3 групп (животное / видео /
кадр)" — no other word changed. This is the only place where I did not paste the text verbatim.

## Claims checked and confirmed (no edit)

- Rules emit five classes, never `drink`: `services/behavior_rules.py:69-73`.
- Threshold units: `head_down` / `lie_hoof` / `lie_extent` are ratios to `body_len`,
  `walk_speed` / `active_speed` are torso lengths per second, `active_displacement` torso
  lengths: `services/behavior_geometry.py:99-116,198-308`; `config.py:146-151`.
- Calibration saves only on ≥ 0.02 OOF macro-F1 over the baseline, grouped folds:
  `services/behavior_service.py:88,799-802,859-960`; the "улучшения нет" wording is the shipped
  UI string `behavior.calibrate.noGain` (`i18n.js:2039`).
- ML promotion gate `+0.05`, abstain at 0.55, refusals at 20 samples / 3 groups / 5 per class,
  `_v2` artifact, legacy file reported stale and never loaded:
  `services/behavior_model.py:20-26,63-65,182-233,495-516,569-573`.
- Engine `auto|rules|ml`, `auto` = model only when loadable **and** promoted, one source per
  project: `services/behavior_service.py:433-434,493-528`; `routers/behavior.py:179-227`.
- Motion uses torso anchors only, head excluded: `services/motion_service.py:11-22,81-111`.
  `speed`/`displacement` in torso lengths and torso lengths/second:
  `services/behavior_geometry.py:274-284`.
- Manual hotkeys 1..6 (`js/keyboard.js:225`), manual edit → `behavior_source=manual`
  (`routers/images.py:588-604`), recompute `empty` is the default and `all` overwrites, progress
  is the shipped pipeline status (`routers/behavior.py:199-227`,
  `js/features/behavior-panel.js:953-976`).
- `routers/ml.py` does carry the behaviour validation endpoints (`:302`, `:351`), so the repo-map
  comment "валидация поведения" is true; `services/behavior_geometry.py`,
  `behavior_rules.py`, `behavior_model.py` all exist.
- Kept the (d) tail "при смене класса проекта показывается предупреждение": the stale
  "(если обучен на другой)" parenthetical is gone, and the generic statement is true — a project
  with a trained classifier has annotations, and a class change is then blocked with the visible
  `projectModal.classLocked.pre/post` warning (`routers/projects.py:150-152`,
  `js/main.js:1565-1566`, `i18n.js:717-718`).
- Kept "«✅ валидация»" as pre-existing README text; the real control is
  `#attrValidateBehBtn` with `#i-check-circle` + `attr.validate.label` "валидация"
  (`index.html:765`, `i18n.js:417`). Not new emoji; `check_ui_rules` emoji counter stays 0.

## Findings rejected

none. No test, contract or baseline was touched; `README.md` and `AGENTS.md` are the only files
this run edited.

## Files changed

`README.md` — items (a)-(i), one wording correction in (c).
`AGENTS.md` — header block and the §8 version line only.
`docs/agents/runs/2026-12-13-behavior-v2-s4/fix-1.md` — this report.

## Scope check

`## Scope check` — files touched by this run: `README.md`, `AGENTS.md`, and this report file.
No `.opencode/agents/**`, `docs/**` (other than the report), `tests/**`, `version.py`,
`package.json`, `js/**`, `services/**`, `routers/**`, `config.py`, `scripts/**` edit was made.
`git status --short` shows the other modified paths (`docs/adr/README.md`, `js/changelog.js`,
`package.json`, `tests/test_shell_release_contract.py`, `version.py`,
`docs/adr/0026-behavior-engine-v2.md`) as the already-landed server and UI halves, untouched by
this run.

## Verification

```
> npm run test:js
ℹ tests 267
ℹ pass 267
ℹ fail 0
(exit 0)

> py -3.13 -m pytest -q tests/test_shell_release_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py
F.......................................................                 [100%]
1 failed, 55 passed in 5.95s
  FAILED test_manifest_is_unchanged_without_an_owner_decision  (pre-existing CRLF digest failure, owner decision 2026-12-13; action-manifest.json is unmodified in git status)
  test_version_py_and_package_json_are_in_sync, test_readme_mypy_baseline_matches_the_file: PASSED

> python scripts/check_ui_rules.py
rule                   now  baseline   delta
emoji                    0         0       0
inline_css             283       300     -17
important_css           64        64       0
patch_tags             262       267      -5
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         512       516      -4
main_js_lines        11756     12306    -550
OK: no UI debt regression.

> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

> git diff --stat
 AGENTS.md                            |  7 ++--
 README.md                            | 77 ++++++++++++++++++++++++++++--------
 docs/adr/README.md                   |  1 +
 js/changelog.js                      | 35 +++++++++++++++-
 package.json                         |  2 +-
 tests/test_shell_release_contract.py |  2 +-
 version.py                           |  2 +-
 7 files changed, 102 insertions(+), 24 deletions(-)
```

`main_js_lines` is 11756, identical to the preflight — it did not grow. `ruff` was not re-run:
no Python moved in this run.

## New risk introduced

none. The behaviour section now describes the shipped engine; the only open item is narrative —
the Pipeline stage list (`README.md`, "Полный Pipeline", item 4) and the `js/changelog.js` V13-era
history entries still use the word "эвристика", which is history, not a promise about V16.2.0.
