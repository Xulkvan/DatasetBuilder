# Fix round 2 — behavior-v2-s2

- **Run:** `2026-12-13-behavior-v2-s2`, fix round 2
- **Inputs:** `security-2.md` (FAIL, 0 P0 / 1 P1), `visual-audit-2.md` (PASS WITH NOTES, 2 P3),
  `audit-2.md` (PASS WITH NOTES, the same storage-lifecycle finding as a P2), `fix-1.md`
- **Interpreter:** `py -3.13` (3.13.1) for pytest, scripts and ruff; `python` (3.15) only for the
  repo guard scripts (`check_ui_rules.py`, `check_i18n.py`) that do not import the app, as the
  brief mandates.
- **Scope:** only the three findings the orchestrator assigned. The deferred items in the brief
  (reset/save 500 on a pre-table database, O(N) re-measure, synchronous fit, RU decimal dots,
  project-row `aria-label`s, the two report-accuracy items) were not touched.

## Status

done — three findings closed, none rejected. One residual documentation line is outside this
round's file list and is named under **New risk**.

## Findings closed

`P1` — `services/project_service.py:59-61`, `:94-98` (+ imports `:7`, `:10`) and
`tests/test_behavior_calibration.py:456-501` — **the `behavior_calibrations` row is now deleted in
the same transaction as every other project-scoped row of a hard delete, and the 60 s thresholds
cache entry is dropped after the commit.**

- `_purge_projects` deletes `BehaviorCalibration` for the purged ids right after
  `ProjectKeypointSchema`, i.e. before the `Project` delete and the single `db.commit()`
  (`services/project_service.py:55-61`). Plain `in_(project_ids)` — the form every other
  project-scoped delete in that function uses, and the same list, so no chunking is needed
  (`project_ids` is the purge batch, not an image list).
- After `db.commit()` the helper calls `invalidate_thresholds_cache(pid)` for each purged id
  (`services/project_service.py:94-98`), so a request that takes the recycled id cannot be
  answered from the TTL cache. `_purge_projects` is the only hard-delete path
  (`routers/projects.py:122`, `:266`, `services/trash_service.py:150` all call it), so the
  trash-TTL purge with no actor is covered by the same two hunks.
- No foreign key, no table change, no `models.py` touch (the finding explicitly asked for the
  delete-side fix).
- Test `test_purge_projects_removes_the_calibration_and_its_cache_entry`
  (`tests/test_behavior_calibration.py:456`): seeds a v2 payload (`head_down 1.55`, metrics
  `cv_macro_f1 0.9`), primes the cache through `_get_thresholds_cached`, purges through the real
  `_purge_projects(db, [id])` helper (same helper the shipped purge tests use, `SessionLocal` from
  `app`), then asserts three things on a **fresh session and without calling
  `invalidate_thresholds_cache` in the test**: the project row is gone, `BehaviorCalibration`
  count for the id is `0`, and `_get_thresholds_cached` / `get_behavior_thresholds` for the same
  id answer `rules.DEFAULT_THRESHOLDS` and `source="default"` with `metrics is None`. Reading the
  same id after the purge is the deterministic equivalent of the id reuse the audit exploited
  (the leak is a lookup keyed by `project_id`, not a join), and it works on every backend.
- **Proof it fails on the old code path (two independent probes, both reverted afterwards):**
  - delete hunk removed, cache invalidation kept →
    `assert 1 == 0` at `tests/test_behavior_calibration.py:485`
    (`db.query(BehaviorCalibration).filter(project_id == 1).count()` → 1: the row survives the purge).
  - delete hunk kept, cache invalidation removed →
    `assert {'head_down': 1.55, 'lie_hoof': 0.4, 'lie_extent': 1.2, 'walk_speed': 0.3,
    'active_speed': 1.1, 'active_displacement': 0.7} == {'head_down': 1.0, 'lie_hoof': 0.35,
    'lie_extent': 1.1, 'walk_speed': 0.25, 'active_speed': 1.0, 'active_displacement': 0.6}` at
    `:495` (the deleted project's thresholds are still served from the cache).
  So both halves of the fix are exercised, not just the row delete.
- Verified at the service level, which is the layer the audit's P1 lived in (the exploit needed the
  HTTP endpoints only to reach it). The HTTP path is the same call: no router-level change.

`P3` — `js/features/behavior-panel.js:211-222` + `style.css:3829-3838` — **the counts strip wraps
with no separator glyph at all; the flex column gap is the separator.**
`fillParts` no longer inserts a `·` span (the `.c-behavior__sep` rule and class are gone); the
items are plain flex children and `.c-behavior__counts` uses `gap: var(--space-1) var(--space-3)`
(row 4 px, column 12 px) so the boundary between two counts is spacing, never a character. A line
break is therefore whitespace between two whole items at every width and in both locales, which is
exactly the auditor's "gap spacing with no `·` at all" option. Same six counts, same sort, same
`(!)` flag on the weak class, same i18n keys, no new string, `index.html` untouched (the `p` host
is unchanged).

Live `:8010`, project 1 (24 labels), measured per rendered line by grouping the children's
`getBoundingClientRect().top`:

```
1280 RU: "Размечено 24 вручную 0 без источника 24 Стоит: 13 Ест: 10"
         "Ходит: 1 (!)"
     EN: "Labeled 24 manual 0 without source 24 Stand: 13 Eat: 10"
         "Walk: 1 (!)"
1440 RU: "Размечено 24 вручную 0 без источника 24 Стоит: 13 Ест: 10"
         "Ходит: 1 (!)"
     EN: "Labeled 24 manual 0 without source 24 Stand: 13 Eat: 10"
         "Walk: 1 (!)"
1920 RU: "Размечено 24 вручную 0 без источника 24 Стоит: 13 Ест: 10"
         "Ходит: 1 (!)"
     EN: "Labeled 24 manual 0 without source 24 Stand: 13 Eat: 10"
         "Walk: 1 (!)"
```

First characters of the lines: `Р`/`Х` (RU), `L`/`W` (EN); last characters: `0`/`)` in both. `·`
count in the strip's `textContent`: **0** at all three widths and both locales; `.c-behavior__sep`
elements: **0**; 6 children, last one `c-behavior__count is-warning`. Box 460 × 47 px, no growth.

`P3` — `js/features/behavior-panel.js:169`, `:524-526`, `:635-643` — **an open thresholds dialog
re-renders in the new language on a live locale switch.**
`renderThresholds` keeps the payload it rendered (`lastThresholds`), and the existing
`pdb-lang-change` listener now re-renders that payload when the dialog root carries `.open` —
the same shape `js/features/behavior-review.js:183-185` uses for the review list
(`applyI18nToDOM` has already retitled the shell, so only the body was stale). No refetch, no new
event, no new id, no `index.html` change.

Live `:8010`, thresholds dialog left **open** across two switches (RU→EN→RU), 1280 light:

```
before (RU): ПОЗА | Голова опущена | 1 длины торса | Лёжа: отступ копыт | 0,35 длины торса |
             Лёжа: вытянутость корпуса | 1,1 длины торса | ДВИЖЕНИЕ | Шаг: скорость |
             0,25 длины торса/с | Активность: скорость | 1 длины торса/с |
             Активность: смещение | 0,6 длины торса |
             Источник: по умолчанию · Движок: правила |
             ИСКЛЮЧЁННЫЕ КЛАССЫ | drink правилами не выдаётся
after EN:    POSE | Head down | 1 torso length | Lying: hoof offset | 0.35 torso lengths |
             Lying: body extent | 1.1 torso lengths | MOTION | Walk: speed |
             0.25 torso lengths/s | Active: speed | 1 torso length/s |
             Active: displacement | 0.6 torso lengths | Source: default · Engine: rules |
             EXCLUDED CLASSES | drink is never produced by the rules
after RU:    identical to "before", 6 rows, dialog still .open, title back to
             "Текущие пороги поведения"
```

Title, close button, group headings, every row, the plural units (`1 torso length` vs
`0.35 torso lengths`) and the meta line all follow; 6 rows before and after. 0 console errors,
0 warnings and no failed request in the session (see Verification).

## Findings rejected

None. Nothing was skipped; every finding assigned to this round is closed.

## Files changed

- `services/project_service.py` — `BehaviorCalibration` delete inside `_purge_projects`'s
  transaction (before the `Project` delete and the single commit) and per-id
  `invalidate_thresholds_cache` after the commit; imports `BehaviorCalibration` and
  `invalidate_thresholds_cache`.
- `tests/test_behavior_calibration.py` — one new test,
  `test_purge_projects_removes_the_calibration_and_its_cache_entry` (seeded row, real
  `_purge_projects`, no row, no cached set, `source="default"`).
- `js/features/behavior-panel.js` — `fillParts` no longer emits a separator span (gap-only strip);
  `lastThresholds` + the `.open` guard in the `pdb-lang-change` listener re-render the open
  thresholds dialog.
- `style.css` — `.c-behavior__counts` column gap 8 → 12 px with the reason in a comment;
  `.c-behavior__sep` rule removed.

Not touched: `models.py` (no FK, no table change), `index.html` (same host `p`, 537 ids / 153
unique `data-action`s), `i18n.js` (no key needed), `js/main.js` (`main_js_lines` still 11 784),
`tests/test_shell_contract.py` (`git diff` empty), `js/features/behavior-review.js`,
`services/behavior_service.py`, `routers/behavior.py`, `config.py`, `docs/design/DESIGN.md`.

## Verification

```
py -3.13 -m pytest -q tests/test_behavior_calibration.py tests/test_behavior_review.py \
    tests/test_behavior_rules.py tests/test_behavior_rules_project31.py \
    tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py \
    tests/test_behavior_api.py tests/test_behavior_source.py tests/test_idor.py
→ 132 passed in 10.82s          (round 1: 131 — the new purge test)

py -3.13 -m pytest -q tests/test_shell_contract.py tests/test_ui_rules.py \
    tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_keypoint_schema_history.py
→ 163 passed, 1 skipped in 12.54s   (skip: symlinks unavailable on this Windows account)

py -3.13 -m pytest -q tests/test_purge_projects.py tests/test_purge_full.py \
    tests/test_backend_integrity.py tests/test_orphan_keypoints.py tests/test_display_image.py \
    tests/test_behavior_api.py tests/test_route_permissions_16.py
→ 52 passed in 11.57s              (the purge helper's shipped callers)

py -3.13 -m pytest -q tests/test_behavior_calibration.py -k purge_projects
→ 1 passed in 1.46s (fixed tree)

Pre-fix probes (each hunk removed in turn, then restored; `git diff` re-read afterwards):
→ delete removed:  FAILED at tests\test_behavior_calibration.py:485 — `assert 1 == 0`
                   (the calibration row survived the purge)
→ invalidate removed: FAILED at tests\test_behavior_calibration.py:495 — the purged project's
                   thresholds were still served from `_THRESHOLDS_CACHE`
                   ({'head_down': 1.55, ...} != {'head_down': 1.0, ...})

py -3.13 scripts/behavior_eval.py --project 31 --engine rules
→ images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
  labels: eat 10, stand 13, walk 1
  agreement 18/23 = 0.783   (unchanged from the S2 gate)   exit 0

python scripts/check_ui_rules.py
→ emoji 0 | inline_css 283 | important_css 64 | patch_tags 264 | raw_hex_css 48 |
  cyrillic_html 0 | window_globals 513 | main_js_lines 11784 (baseline 12306)
  OK: no UI debt regression.   (no --write-baseline; no counter rose; main_js_lines 11784 <= 11803)

python scripts/check_i18n.py
→ OK: no new untranslated strings (legacy baseline: 0).

npm run typecheck:features
→ tsc --noEmit -p tsconfig.features.json, exit 0

py -3.13 -m ruff check .
→ All checks passed!

Live :8010 (playwright, headless; read-only — settings modal + thresholds dialog + `window.setLang`,
no POST/DELETE; the instance was left in RU, no dialog open)
→ counts: 0 `·` glyphs, 0 `.c-behavior__sep`, 6 items, 2 clean lines at 1280/1440/1920 in RU and EN
→ thresholds dialog: RU→EN→RU re-renders in place, 6 rows, `.open` throughout
→ console 1 message / 0 errors / 0 warnings; 149 requests, all 200 (behavior/* GETs 200)
```

Contracts: no API response shape, threshold, rule or test meaning changed; `calibrate`,
`thresholds`, `summary` and `review` payloads untouched. `tests/test_shell_contract.py` unchanged,
`index.html` still 537 ids / 153 unique `data-action`s, `main_js_lines` 11 784. No dependency, no
ALTER, no FK, no `!important`/raw hex/inline style/new `window.*`, no hardcoded UI string, no new
i18n key. `:8010` was never started, restarted or stopped; `:8000` never contacted.

## New risk introduced

Two, both small and both named rather than hidden. (1) `docs/design/DESIGN.md:448` still lists
`__sep` among the behaviour classes; the design doc is outside this round's file list, so it was
not edited — the owner should drop that one word (or authorise the edit in a follow-up round).
(2) The new `BehaviorCalibration` delete in `_purge_projects` shares the class of the deferred
security P3: on a process started before the table exists the purge would raise
`OperationalError`; `Base.metadata.create_all` runs at start-up, so every supported start path has
the table, and adding a savepoint guard is the same deferred decision as for reset/save.
