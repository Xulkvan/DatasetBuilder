# implement-frontend — 2026-12-13-behavior-v2-s4

## Status

done

## Files changed

- `js/changelog.js` — added the bilingual V16.2.0 entry at `VERSION_HISTORY[0]`
  with `current: true`; removed the `current` flag from the V16.1.0 entry (the
  flag is optional, so it was deleted, not set to `false`). Nothing else in the
  file moved.

## What changed

Acceptance 5 ("`js/changelog.js`: V16.2.0 is `VERSION_HISTORY[0]`, `current:
true`, RU and EN arrays of equal length, no emoji, every category heading uses an
existing sprite id, V16.1.0 no longer carries `current`") → one new entry object,
15 elements per language, three category headings at the same indexes in both
languages, all three icons present in the `index.html` sprite.

The cross-layer contract (`{ version: 'V16.2.0', current: true, changes,
changesEn }`, previous flag removed) is satisfied exactly.

### The entry, line by line

RU (`changes`):

1. `{ category: 'Поведение', icon: 'target' }`
2. В настройках проекта появился блок поведения: сколько поведений размечено, разбивка по классам, отдельный счётчик ручных меток и предупреждение о слабом классе, которому не хватает примеров для обучения.
3. Правила читают позу относительно торса, а не относительно рамки: один и тот же набор порогов работает на разных камерах и животных разного размера, а сами пороги выражаются в длинах торса и длинах торса в секунду.
4. Правила больше не выдают drink: класс остаётся в словаре, экспорте и ручной разметке, а автоматически прийти может только от обученной модели.
5. Ручная правка поведения сохраняется с пометкой «вручную», поэтому сводка показывает, сколько меток поставил человек, а сколько — автоматика.
6. Режим «Проверить разметку» перечисляет кадры, где правила расходятся с ручной меткой: причина названа числами, а нажатие на строку открывает этот кадр.
7. `{ category: 'Калибровка и модель', icon: 'sparkles' }`
8. Калибровка порогов идёт на отложенных животных: пороги сохраняются только при измеримом улучшении, иначе окно честно сообщает, что улучшения нет и пороги остались прежними. Ключи порогов из прошлых версий игнорируются.
9. Обучение модели отказывается, если примеров мало, и называет именно те классы, которых не хватает; метрики считаются на отложенных животных и сравниваются с правилами, а модель становится рабочей только при реальном выигрыше.
10. Старый файл модели больше не используется молча: сводка показывает его как непригодный с причиной, а обучение записывает артефакт в новом формате.
11. У проекта один движок предсказания — авто, правила или модель; выбранный движок виден в настройках проекта.
12. «Пересчитать пустые» и «Пересчитать все» запускают пересчёт поведения с прогрессом и итоговым счётчиком: сколько установлено и сколько пропущено.
13. `{ category: 'Исправления', icon: 'bug' }`
14. Исправлено: рамка животного снова доходит до расчёта поведения, и длина торса берётся из неё, а не из разброса точек.
15. Исправлено: калибровка из окна настроек применяется к проекту этого окна, а не к открытому проекту.

EN (`changesEn`), same indexes:

1. `{ category: 'Behaviour', icon: 'target' }`
2. Project settings gained a behaviour block: how many behaviours are labelled, a breakdown per class, a separate count of manual labels and a warning about the weakest class that has too few examples to train on.
3. The rules read the pose relative to the torso instead of the box outline: one threshold set works across cameras and animals of different sizes, and the thresholds themselves are expressed in torso lengths and torso lengths per second.
4. The rules no longer produce drink: the class stays in the dictionary, the export and manual labelling, and can only arrive automatically from a trained model.
5. A manual behaviour edit is stored as manual, so the summary shows how many labels a human set and how many the machine set.
6. The "Check labeling" mode lists the frames where the rules disagree with the human label: the reason is stated in numbers, and clicking a row opens that frame.
7. `{ category: 'Calibration and model', icon: 'sparkles' }`
8. Threshold calibration runs on held-out animals: the thresholds are saved only on a measurable improvement, otherwise the panel says honestly that nothing improved and the thresholds stay as they were. Threshold keys from older versions are ignored.
9. Training refuses when there are too few examples and names the exact classes that are missing; the metrics are scored on held-out animals against the rules, and a model becomes active only on a real gain.
10. A legacy model file is no longer used silently: the summary marks it as unusable with a reason, and training writes the artifact in the new format.
11. A project has one prediction engine — auto, rules or model — and the chosen engine is visible in project settings.
12. "Recompute empty" and "Recompute all" start the behaviour recompute with progress and a final count of what was applied and what was skipped.
13. `{ category: 'Fixes', icon: 'bug' }`
14. Fixed: the animal box reaches the behaviour predictor again, so the torso length comes from it instead of the spread of the points.
15. Fixed: calibration started from the settings dialog applies to the project in that dialog, not to the open project.

### Category / icon choice

`docs/design/icons.md` §"Changelog categories (V16.0+)" maps a category to an
existing sprite id and forbids a new pictogram per version, and the brief forbids
adding sprite symbols. All three ids already exist in `index.html`:

| Category | Icon | Why that id |
|---|---|---|
| Поведение / Behaviour | `i-target` (`id="i-target"`, present in the sprite) | the shipped annotation category icon; behaviour is read from the skeleton inside the box, and the sprite has no dedicated behaviour *category* glyph — the `i-behavior-*` symbols are the five class pictograms, one per class, which `icons.md` and `tests/js/behavior-icons.test.mjs` reserve for per-class rendering, not for a heading |
| Калибровка и модель / Calibration and model | `i-sparkles` (`id="i-sparkles"`) | `icons.md` defines it as the "AI / behaviour" affordance, which is exactly this group (calibration of the rules plus the ML fit) |
| Исправления / Fixes | `i-bug` (`id="i-bug"`) | `icons.md` line "Fixes — `i-bug` (added in V16.0)" |

Every line is supported by shipped code, checked before writing:

- settings block, counts, per-class, weak class, manual count — `i18n.js`
  `behavior.panel.*`, `js/features/behavior-panel.js` (counts, `weakClass`,
  `minForMl`).
- torso-relative rules and units — `services/behavior_rules.py` docstring and
  `services/behavior_geometry.py` "Units" section (`speed` = torso lengths/s,
  `displacement` = torso lengths); `behavior.thresholds.units.*`.
- no `drink` from rules — `behavior_rules.PRODUCIBLE_CLASSES`,
  `EXCLUDED_CLASSES`, `behavior.drink.excluded`.
- manual provenance — `routers/images.py::_behavior_source_for_save` returns
  `manual` when the behaviour changed; `behavior.panel.manual`.
- review mode — `js/features/behavior-review.js` (disagreement rows, numeric
  `reason`, `openImage` jump), `behavior.review.*`.
- calibration on held-out animals, save guard, retired keys — 
  `services/behavior_service.py::calibrate_behavior_thresholds` (grouped CV,
  `BEHAVIOR_CALIB_MIN_GAIN`, writes only when `saved`), and
  `behavior_rules.resolve_thresholds` (retired v1 keys dropped).
- ML refusal with exact classes, OOF vs rules, promotion gain, legacy artifact —
  `services/behavior_model.py` (`missing`, `oof_macro_f1`/`rules_macro_f1`,
  `BEHAVIOR_ML_PROMOTE_GAIN = 0.05`, `legacy_artifact` stale reason);
  `behavior.model.*`.
- one engine per project — `behavior-panel.ENGINE_WORDS = ['auto','rules','ml']`,
  `behavior.engine.*`, `#projectCalibrationGroup` select.
- recompute empty/all, progress, final count — `RECOMPUTE_EMPTY_HOOK`,
  `RECOMPUTE_ALL_HOOK`, `behavior.recompute.stageDone`.
- box reaches the predictor — `js/main.js:3539` sends `bbox` in the
  `predict_behavior` body, `routers/behavior.py:84` and
  `behavior_service._labelled_samples` pass the annotation box to `measure()`;
  the no-box fallback (`diag.bbox_provided`, "torso length falls back to the
  keypoint spread") is the shipped warning the line refers to.
- calibration scoped to the dialog project — `behavior-panel.calibrate(projectId)`
  with `resolve(projectId)` preferring the explicit id; module comment records
  "bug 4".

No line promises `drink` from the rules and no line promises automatic ML use
without the gate: line 4 names the model as the only automatic source, line 9
requires a real gain, line 11 names "авто" as one of three explicit choices.

## Skills used

`impeccable` (loaded for the content/UI surface: it supplies the copy and
hierarchy pass — one idea per line, no marketing verbs, no decorative icon per
row). Nothing else was needed: the change is release content, not a component,
an animation or a gesture. `docs/design/icons.md` and the existing
`js/changelog.js` entries supplied the icon and formatting rules; the two test
files supplied the mechanical contract.

## HIG check

- *Never colour alone / no emoji* → no emoji and no colour-carrying glyph was
  added; the category icon is decorative (`aria-hidden` via `setIcon`) and the
  label carries the meaning, per `icons.md`.
- *Motion explains a change* → no motion was added; my change is list content
  inside an existing dialog. The entry is 15 elements and the dialog body
  scrolls (`#versionsList` → `.modal-body` `overflow-y: auto`, verified in the
  browser), so the longer entry does not defeat the dialog.
- *Contrast is checked, not eyeballed* → text stays on existing changelog classes
  (`version-num`, `version-changes`, `version-category`); no new token or colour
  was introduced, so both themes keep their shipped ratio.
- *One modal at a time, explicit close, focus returns* → unchanged; verified Esc
  closes the dialog.
- *Dark theme is first-class* → inspected in light (EN) and dark (RU) on `:8010`.

## Verification

```
npm run test:js
  → tests 267, pass 266, fail 1
    the only failure: tests/js/release-contract.test.mjs:36
    "the README badge names the same version — README badge says 16.1.0,
    package.json says 16.2.0". README.md is the server half's file and had not
    been bumped when I ran; nothing in my file can affect it (the badge is read
    from README.md, not from the changelog). Every changelog and release-entry
    assertion passed:
      ✔ exactly one changelog entry is current and it is the shipped version
      ✔ the current changelog entry ships RU and EN with the same line count
      ✔ version.py is the single source of truth for the release name

node --test tests/js/changelog.test.mjs
  → tests 7, pass 7, fail 0
    ✔ the newest entry ships RU and EN in the same edit
    ✔ every entry ships RU and EN: the version history is bilingual end to end
    ✔ translated changelog lines are real EN, sentence by sentence
    ✔ the 16.0 entry groups its lines under categories with icons
    ✔ every category icon resolves in the index.html sprite
    ✔ categories use objects, never the legacy "# " text marker
    ✔ changesFor picks the locale and falls back to RU when an entry has no EN

npm run typecheck:features
  → tsc --noEmit -p tsconfig.features.json, no output (clean)

python scripts/check_ui_rules.py
  → emoji 0/0/0 · inline_css 283/300/-17 · important_css 64/64/0 ·
    patch_tags 262/267/-5 · raw_hex_css 48/79/-31 · cyrillic_html 0/0/0 ·
    window_globals 512/516/-4 · main_js_lines 11756/12306/-550
    "OK: no UI debt regression." Every counter equals the brief's preflight
    exactly; none moved.

python scripts/check_i18n.py
  → "OK: no new untranslated strings (legacy baseline: 0)."
```

Browser check on the isolated instance `http://127.0.0.1:8010` (read-only; I did
not start, restart or stop it, and wrote nothing to the database):

- version history opened from the shipped header badge (`data-action="openVersions"`);
  V16.2.0 renders first, marked "ТЕКУЩАЯ" (RU) / "CURRENT" (EN).
- RU in dark theme and EN in light theme both render the full entry, no clipped
  text at 1536 px; the dialog body scrolls to the oldest entry.
- the three heading icons resolve to `#i-target`, `#i-sparkles`, `#i-bug`
  (read from the rendered `<use href>`).
- Esc closes the dialog; focus falls back to `main` because the trigger used in
  my synthetic flow was a hidden settings control — that is the documented
  fallback, not a regression.
- browser state restored afterwards (language `ru`, theme `dark`); the tab I
  opened was closed.
- the header still reports `V16.1.0` at capture time because the server half had
  not yet restarted; the changelog entry itself is independent of that string.

## Acceptance

- V16.2.0 is `VERSION_HISTORY[0]` → pass (`node --test`, `changelog.test.mjs`).
- `current: true` only on V16.2.0 → pass ("exactly one changelog entry is
  current and it is the shipped version").
- RU and EN of equal length → pass (15 = 15; both structural tests).
- No emoji → pass (`emoji 0`, and the test scans the EN lines for Cyrillic too).
- Every category heading uses an existing sprite id → pass ("every category icon
  resolves in the index.html sprite"), plus the browser read of the three
  `<use href>` values.
- V16.1.0 no longer carries `current` → pass (`git diff`: the flag is gone, not
  `false`).
- No `drink` from the rules, no automatic ML without the gate → pass (content
  read against `behavior_rules.py` / `behavior_model.py`).
- Every counter at or below preflight → pass (all equal, delta 0 or negative).

## Deviations from the brief

none. One judgement call inside the brief's freedom: the "Исправления / Fixes"
group exists because the brief lists the two fixed bugs as content, and
`icons.md` already provides `i-bug` for that group.

## Blocked on the other half

none. The one failing js test at the moment of my run is the server half's
`README.md` badge (`16.1.0` → `16.2.0`), already in its file list; no interface
work depends on it.

## Open questions

none for my half. For the orchestrator: the "Поведение / Behaviour" heading reuses
`i-target` because the sprite has no behaviour *category* glyph (`i-behavior-*`
are the five per-class pictograms). If the owner wants a dedicated heading icon,
it is a new sprite symbol and a second brief, not something this stage may add.

## Next-step risk

The V16.2.0 changelog names the add-on version of behaviour v2; if S3 changes
again before the gate, `js/changelog.js` lines 21–50 must be re-read against the
code, because a changelog entry is a claim about shipped behaviour, not a plan.
