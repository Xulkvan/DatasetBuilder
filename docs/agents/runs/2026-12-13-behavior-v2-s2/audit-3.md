# Code audit — 2026-12-13-behavior-v2-s2, round 3 (close-out)

- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s2/brief.md`
- **Round-2 code audit:** `docs/agents/runs/2026-12-13-behavior-v2-s2/audit-2.md`
- **Round-2 security audit:** `security-2.md` (FAIL, 1 `P1`) · **visual:** `visual-audit-2.md`
  (PASS WITH NOTES, 2 `P3`)
- **Fixer report audited as a claim list, then verified independently:** `fix-2.md`
- **Mode:** read-only over product code. Every command below was run by me on this working
  tree; every claim I attribute to the fixer is marked "claim" and only counts if I
  reproduced it. No server was started, restarted or stopped; `:8000` was never contacted;
  nothing was written outside `docs/agents/runs/**` (scratch probes live in
  `%TEMP%\opencode\mut`, outside the repository).
- **Interpreters:** `py -3.13` (3.13.1) for pytest/scripts/ruff; `python` (3.15) only for the
  two repo guard scripts that do not import the app, as the brief mandates.

## Verdict

**PASS** — the round-2 `P1` is genuinely closed on the real delete path, and I proved it
three ways: the new test fails when either half of the fix is removed (mutation probes, tree
untouched), the exact round-2 exploit now answers `source="default"` / `metrics=None` on a
reused id, and a negative control with both halves removed still reproduces the original
leak, so the probe is not vacuous. Both `P3`s are closed in product code, the design doc
matches the shipped markup, nothing else moved, no counter regressed, `main_js_lines` is
11 784, and the whole fast suite is green except the known pre-existing CRLF
release-contract red. No `P0`, no `P1`.

## Tree-SHA256

```
sha256:3c0145891c620466c306650c9c8bee9e0ce94e5ca68287c7b5ad389d2fed866a
```

`py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
→ the line above, exit 0, byte-identical to the orchestrator's pre-round value. Recomputed
after this report was written: same line, so nothing moved during the round and this file is
the only new one in the evidence folder.

## Acceptance re-check

Round 2 verified the whole list; this round re-ran every bullet it can re-run and re-read the
code of the rest. Only the five files the fix round touched changed since round 2 (mtime
evidence below), so "unchanged" bullets rest on an unchanged file plus a passing test, and I
say so.

| # | Bullet | Result | Evidence I produced this round |
|---|---|---|---|
| 1 | `--engine rules` = `18/23 = 0.783`; `--engine legacy` = `4/23 = 0.174` | **pass** | Ran both: `agreement 18/23 = 0.783`, confusion `eat: eat 9, stand 1 / stand: <none> 1, eat 2, lie 1, stand 9 / walk: stand 1`; `--engine legacy` → `drink 14, eat 4, stand 5` + `agreement 4/23 = 0.174` |
| 2 | Calibration `saved=true|false` justified, stored set is what `/thresholds` returns | **pass** | `tests/test_behavior_calibration.py` (16 passed) incl. `test_calibration_saves_when_better`, `test_calibration_refuses_on_noise`, `test_refused_calibration_reports_the_thresholds_still_in_force`, `test_calibration_payload_round_trips_through_its_own_table`; `services/behavior_service.py` untouched since round 2 (mtime 01:03) |
| 3 | A legacy `behavior_thresholds_31` has no effect | **pass** | `test_legacy_key_is_ignored` passes; `_read_calibration` reads only the table (round-2 probe unchanged) |
| 4 | `/thresholds` returns only live values + units | **pass** | `tests/test_behavior_api.py:217-240` asserts the exact v2 key set, `source`/`metrics`/`stale`/`engine`/`excluded_classes`; `THRESHOLD_FIELDS` in `behavior-panel.js` lists the same six |
| 5 | Browser at 1280/1440/1920, both themes, keyboard, reduced motion, RU/EN | **not verifiable by code audit** | **`visual-auditor` owns this** (round-2 report covers the state matrix; the counts strip and the thresholds dialog changed after it) |
| 6 | `check_ui_rules.py`: no counter above preflight; `main_js_lines` does not grow | **pass** | `emoji 0 · inline_css 283 · important_css 64 · patch_tags 264 · raw_hex_css 48 · cyrillic_html 0 · window_globals 513 · main_js_lines 11784` vs preflight `0/285/64/265/48/0/513/11803`; `OK: no UI debt regression.` |
| 7 | `check_i18n.py` → 0 | **pass** | `OK: no new untranslated strings (legacy baseline: 0).` |
| 8 | Palette still calibrates the active project; settings button the modal project | **pass (code)** | `git diff js/main.js` shows the three wrappers delegating with `_behaviorProjectId()`; file mtime 00:28, untouched by this fix round; the visual round 1 verified the palette path |
| 9 | Review: `total = 24`, `disagreements = 5`, owner-approved matrix | **pass** | `tests/test_behavior_rules_project31.py::test_disagreements_are_the_owner_approved_five` pins the set and passes; `services/behavior_service.py` unchanged since round 2's independent fixture re-derivation |
| 10 | Every review reason carries numbers (or `drink_not_producible`) | **pass (code)** | reasons built in `services/behavior_service.py` (unchanged); visual round 2 observed the five number-bearing reasons |
| 11 | Review modal: RU/EN, themes, keyboard, reduced motion, focus return | **not verifiable by code audit** | **`visual-auditor` owns this.** The language-switch half of bullet 11's sibling dialog *is* code-verified below |
| 12 | `test_shell_contract.py` unchanged; 537 ids / 153 unique `data-action` | **pass** | `git diff` on the test empty; my own count: `id=` 537 (537 unique), `data-action` 179 occurrences / 153 unique; `pytest tests/test_shell_contract.py` inside a 157-passed batch |
| 13 | `check_agent_roster.py` green | **pass** | `agent roster: clean (8 agents, 7 subagents)` |
| 14 | No golden contract touched; frozen files empty-diff | **pass** | `git diff --stat` over `tests/test_shell_contract.py js/command_palette.js js/components services/motion_service.py services/behavior_geometry.py routers/images.py schemas.py services/settings_service.py tests/test_behavior_geometry.py tests/test_motion_time.py tests/test_behavior_audit_thresholds.py requirements.txt requirements.lock` → empty; `app.py` diff is still the two `validate_project` hunks (`@@ -2955…`, `@@ -2958…`) |
| 15 | The frozen v1 thresholds assertion is rewritten to v2, same meaning, not deleted | **pass** | `tests/test_behavior_api.py:217` `test_thresholds_keep_the_shipped_default_keys` with a docstring naming the owner decision and the new key set; no `skip`/`xfail` anywhere (`git diff -U0 -- tests/` → no added marker) |
| 16 | The DB stores `behavior_source="heuristic"`, the API says `source="rules"` | **pass** | `tests/test_behavior_source.py` in the 124-passed batch; `services/pipeline_service.py` untouched this round |
| 17 | 600+ char payload in `behavior_calibrations`; `DELETE /calibrate` clears row + three keys | **pass** | `test_calibration_payload_round_trips_through_its_own_table`, `test_reset_deletes_v2_and_legacy` (asserts row 0, three setting keys gone, `source` back to `default` in the same request); round-2 probe still valid (637-char payload, `Setting.value VARCHAR(255)`) |
| 18 | `GET /validate` 401/403/200 | **pass** | `tests/test_idor.py` inside the 157-passed batch; `app.py` diff unchanged this round |

## Findings

### Fully closed from round 2 (evidence below, not the fixer's word)

| Id | Round-2 finding | Status | How I proved it |
|---|---|---|---|
| `P1` | A purged project's `behavior_calibrations` row survived and SQLite id reuse served another project's thresholds (`security-2.md`, `audit-2.md` P2-1) | **closed** | 1) `services/project_service.py:55-61` deletes `BehaviorCalibration` for the purge batch **before** the `Project` delete and the single `db.commit()` at `:92`; `:94-98` calls `invalidate_thresholds_cache(pid)` per id **after** the commit, before any file removal. 2) `services/project_service.py` is the only hard-delete path and all three callers use it (`routers/projects.py:122`, `:266`, `services/trash_service.py:150`), so `DELETE /permanent`, `empty trash` and the TTL purge are all covered. 3) **Mutation probes** (scratch pytest plugin, tree untouched): baseline `1 passed`; with `invalidate_thresholds_cache` no-opped → `FAILED … Differing items: {'head_down': 1.55} != {'head_down': 1.0} …` (the deleted project's set served from the cache); with the delete pointed at another table → `assert 1 == 0` on the row count. Both halves are load-bearing. 4) **End-to-end exploit replay** over TestClient on a throwaway sqlite DB, same shape as the security audit: victim `source=calibrated head_down 1.55 metrics True` → `DELETE /permanent` 200 → `calibration rows left: 0` → new project gets `id 1` (`reused: True`) → `GET /thresholds` = `{"effective": {…1.0/0.35/1.1/0.25/1.0/0.6}, "metrics": null, "source": "default", "stale": false}` and `summary.calibration = {"source": "default", "stale": false}`. 5) **Negative control** — the same probe with both halves monkeypatched away returns `source: calibrated, head_down 1.55, metrics: True`, i.e. the original leak; so the green result above is not a vacuous pass. |
| `P3` (visual 2-1) | The counts strip wrapped with a `·` at the start of the continued line | **closed** | `js/features/behavior-panel.js:220-222` `fillParts` only appends the parts; there is no separator element anywhere (`grep c-behavior__sep` → 0 hits in `style.css`, `index.html`, `js/**`; the matches are report text only). No count template contains the glyph: `behavior.panel.counts/manual/withoutSource/perClass` are `Размечено {n}` / `вручную {n}` / `без источника {n}` / `{cls}: {n}` in RU and `Labeled {n}` / `manual {n}` / `without source {n}` / `{cls}: {n}` in EN, and `part()` adds only `' (!)'` for the weak class. The strip is glyph-free **by construction** at every width; `.c-behavior__counts` separates with `gap: var(--space-1) var(--space-3)` and the block has no `::before/::after` `content`. |
| `P3` (visual 2-2) | An open thresholds dialog stayed in the old language after a live locale switch | **closed** | `behavior-panel.js:632-643`: the `pdb-lang-change` listener re-runs `renderThresholds(lastThresholds)` when `thresholdsShell.root.classList.contains('open')`. The guard is real: `deps.openModal(THRESHOLDS_DIALOG_ID)` is `js/ui.js:21-51`, which does `el.classList.add('open')` on the element carrying that id, and `ensureThresholdsDialog` sets `thresholdsShell.root.id = THRESHOLDS_DIALOG_ID` (`behavior-panel.js:484`). `renderThresholds` rebuilds every row from the raw `payload.effective` through `deps.t()` and `formatNumber`/`plural`, both of which read the current locale at call time (`js/i18n-format.js:65-95`), so nothing cached is reused. Same shape as `behavior-review.js:183-184`. |
| `P3` (fix-2 residual) | `docs/design/DESIGN.md` still listed `__sep` | **closed** | `DESIGN.md:457-460` now says the strip is "a gap-only flex row … The column gap (`--space-3`, row gap `--space-1`) **is** the separator. There is no separator element and no `·` glyph"; `DESIGN.md:484-486` documents the live locale re-render of both dialogs. No `sep` class name survives in the doc; every class it names exists in `style.css`/`index.html`/`js/features/**`. |

### New findings

`P3` — `js/features/behavior-panel.js:560` — the engine name is translated through an open-ended key.

- **What is wrong.** `deps.t(`behavior.thresholds.engine.${payload.engine}`)` has entries for
  `default`/`calibrated` sources and for `rules`, but `behavior.thresholds.engine.ml` does not
  exist in `i18n.js` (0 occurrences in either locale). `t()` falls back to the key itself
  (`i18n.js:4455`), so an engine other than `rules` prints `behavior.thresholds.engine.ml` in
  the dialog.
- **Why it matters.** S2 always answers `engine: "rules"`, so nothing is broken today; S3 adds
  the ML engine and would surface a raw key in a released dialog unless whoever wires it
  remembers this line. Same class of bug the earlier rounds removed from the v1 dialog.
- **Correct fix.** Add `behavior.thresholds.engine.ml` (RU/EN) with S3, or whitelist the known
  engines in the panel and fall back to the raw engine id (never a key) for an unknown one.
- **Evidence.** Key counts over `i18n.js`: `…engine.rules` 2, `…engine.ml` 0; `t()` fallback at
  `i18n.js:4450-4464`.

`P3` — `services/project_service.py:59-61` — the new delete makes a hard delete fail on a database that lacks the table.

- **What is wrong.** `_purge_projects` now issues `DELETE FROM behavior_calibrations` with no
  savepoint guard. On a database where the table does not exist the whole purge raises
  before it reaches the `Project` delete.
- **Why it matters.** Verified by probe (`DROP TABLE behavior_calibrations` then
  `_purge_projects(db, [pid])` → `OperationalError: no such table: behavior_calibrations`):
  `DELETE /projects/{id}/permanent`, `empty trash` and the TTL purge would answer 500 instead
  of deleting. The window is narrow — `Base.metadata.create_all` runs at start-up
  (`app.py:218`), so any process running this code has created the table, and a purge that
  hits the error does not commit, so it deletes nothing rather than half a project. Declared
  by `fix-2.md`, and it is the
  same deferred decision the security audit recorded for the save/reset path.
- **Correct fix.** The same `begin_nested()` guard `_read_calibration` uses, or catch
  `OperationalError` around the calibration delete and continue (the row cannot exist without
  the table).
- **Evidence.** Probe output above; `services/project_service.py:59-61`, no `try` around the
  delete, the other deletes in the function are equally unguarded but their tables predate
  every deploy.

Not findings, recorded so the gate does not re-open them: `docs/design/DESIGN.md` is in the
brief's `## Ownership` (`ui`), so the fixer's residual-risk note in `fix-2.md` is stale in the
wrong direction (the tree is correct, the report says it was not edited; `DESIGN.md` mtime
01:33 is after the fix window). `services/project_service.py` is **not** in the brief's
`## Ownership` list; it is justified by two things I checked: `fix-2.md` names the path and
the finding it closes, and the orchestrator dispatched this round on that finding
(`security-2.md`'s prescribed fix names the same file and the same two hunks). The brief's
ownership rule is satisfied by the owner-level decision, not by the plan.

## Checks I ran

All in `C:\Users\shsak\PycharmProjects\PythonProject\pig_dataset_builder`, 2026-12-14.

- `git status --short` → 20 modified + 8 untracked product files + `docs/agents/runs/2026-12-13-behavior-v2-s2/`.
  The 20th modified file vs round 2 is `services/project_service.py`, i.e. exactly this fix.
  Nothing outside the brief's ownership plus the orchestrator-authorised `project_service.py`.
- `git diff --stat` → `20 files changed, 1658 insertions(+), 332 deletions(-)`;
  `git diff --numstat services/project_service.py` → `15 1` (import line replaced + delete +
  invalidate + comments).
- `git diff services/project_service.py` → read in full: `BehaviorCalibration` imported at
  `:7`, `invalidate_thresholds_cache` at `:10`, delete at `:59-61` before the `Project` delete
  and the single `db.commit()`, per-id invalidation at `:97-98` after the commit and before
  the file removal.
- `git diff --check` → exit 0 (only the LF→CRLF advisories for pre-existing files).
- **mtime evidence that nothing else moved** (fix window 01:26–01:28):
  `test_behavior_calibration.py 01:26:37`, `project_service.py 01:27:05`,
  `behavior-panel.js 01:27:54`, `style.css 01:27:58`, `DESIGN.md 01:33:00`; everything else
  older — `js/main.js 00:28`, `models.py/app.py/behavior_service.py 01:03`,
  `behavior-review.js/i18n.js/index.html 01:05`, `test_idor.py 01:07`,
  `test_shell_contract.py 03.12 22:39`, `behavior_rules.py 23:53`, `config.py 23:56`,
  `routers/behavior.py 23:56`, `behavior_eval.py 00:02`.
- `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md`
  → `sha256:3c0145891c620466c306650c9c8bee9e0ce94e5ca68287c7b5ad389d2fed866a` (exit 0), matches
  the orchestrator; identical before and after this report.
- `python scripts/check_ui_rules.py` → exit 0:
  ```
  emoji 0 | inline_css 283 | important_css 64 | patch_tags 264 | raw_hex_css 48 |
  cyrillic_html 0 | window_globals 513 | main_js_lines 11784 (baseline 12306)
  OK: no UI debt regression.
  ```
  No counter above preflight (`0/285/64/265/48/0/513/11803`), `main_js_lines` 11 784 ≤ 11 803,
  identical to round 2. No `--write-baseline`.
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0).` exit 0.
- `python scripts/check_agent_roster.py` → `agent roster: clean (8 agents, 7 subagents)` exit 0.
- `npm run typecheck:features` → `tsc --noEmit -p tsconfig.features.json`, exit 0.
- `py -3.13 -m ruff check .` → `All checks passed!` exit 0.
- `py -3.13 -m pytest -q -m "not slow and not ml"` →
  `1 failed, 1214 passed, 4 skipped in 115.85s`. The single failure is the known
  `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`;
  1214 = round 2's 1213 + the new purge test. **Proved it is the CRLF checkout artifact, not
  this diff**: `git status` on `docs/design/apple-pro-shell/action-manifest.json` is empty;
  the worktree bytes with `\r\n`→`\n` hash to `84d2a517…6024f` (the pinned value), the raw
  worktree bytes to `dc311281…5e6e` (the assertion's actual).
- `py -3.13 -m pytest -q tests/test_behavior_calibration.py tests/test_shell_contract.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_idor.py`
  → `157 passed in 19.63s`.
- `py -3.13 -m pytest -q tests/test_purge_projects.py tests/test_purge_full.py tests/test_backend_integrity.py tests/test_orphan_keypoints.py tests/test_route_permissions_16.py tests/test_validator_extensions.py`
  → `29 passed in 9.39s` (the purge helper's shipped callers).
- `py -3.13 -m pytest -q tests/test_behavior_rules.py tests/test_behavior_calibration.py tests/test_behavior_rules_project31.py tests/test_behavior_review.py tests/test_behavior.py tests/test_behavior_bbox.py tests/test_keypoint_canonical.py tests/test_behavior_api.py tests/test_behavior_source.py`
  → `124 passed in 7.59s`.
- `py -3.13 scripts/behavior_eval.py --project 31 --engine rules` → `evaluated 23 | unmeasurable 1 |
  agreement 18/23 = 0.783`, confusion `eat: eat 9, stand 1 | stand: <none> 1, eat 2, lie 1, stand 9 |
  walk: stand 1`, exit 0.
- `… --engine legacy` → `predicted: <none> 1, drink 14, eat 4, stand 5`, `agreement 4/23 = 0.174`, exit 0.
- **Mutation probes** (scratch pytest plugin in `%TEMP%\opencode\mut`, loaded with
  `-p mutplugin`, tree never edited):
  → baseline `1 passed in 1.37s`;
  → `invalidate_thresholds_cache` no-opped: `FAILED … {'head_down': 1.55} != {'head_down': 1.0}`;
  → delete retargeted at another table: `assert 1 == 0` at the row-count assertion.
- **HTTP exploit replay** (in-process TestClient, throwaway sqlite, `CSRF_STRICT=0`,
  `AUTH_MODE=local`): `victim source: calibrated head_down: 1.55 metrics: True` →
  `permanent delete: 200` → `calibration rows left: 0` → `victim id: 1 new id: 1 reused: True` →
  `new project thresholds: {… "metrics": null, "source": "default", "stale": false}`,
  `summary.calibration: {'source': 'default', 'stale': False}`.
- **Negative control** (same probe with `invalidate_thresholds_cache` no-opped **and** the
  delete retargeted): `CONTROL new project source: calibrated head_down: 1.55 metrics: True`
  — the round-2 `P1`, reproduced, so the probe above is sensitive.
- **Missing-table probe**: `DROP TABLE behavior_calibrations` →
  `PURGE RAISED: OperationalError … no such table: behavior_calibrations` (the `P3` above).
- `index.html`: `id=` 537 (537 unique), `data-action` 179 occurrences / 153 unique,
  `style="` 283, `data-behavior-action` 1.
- `grep __sep` over `docs/design/DESIGN.md style.css js/features/ index.html i18n.js` → 0 in
  product sources (5 hits in `fix-1.md`/`fix-2.md` report text only).
- `style.css` behaviour block (`:3828-3968`): 0 `!important`, 0 raw hex, 0 `transition`,
  0 `rgba()/white/black/color-mix`; state colour is only ever `border-color: var(--warning|success|danger)`.
  Every token the `DESIGN.md` paragraph names (`--surface-1 --separator --fill-1 --text-primary
  --text-secondary --accent --warning --success --danger --font-11/12/13 --space-1/2/3 --radius-sm`)
  is defined in `style.css`.
- i18n parity by my own scan: the 36 static keys used by `js/features/behavior-panel.js` and
  `behavior-review.js` each occur exactly twice in `i18n.js`; dynamic keys
  `behavior.thresholds.source.default/calibrated`, `engine.rules`, `behavior.<class>`,
  `units.torso_one/_other`, `units.torsoPerSec_one/_other`, `behavior.panel.empty/loadError`,
  `behavior.review.empty/emptyNoLabels`, `behavior.drink.excluded` all present twice;
  `engine.ml` absent (the `P3` above).
- `py -3.13 -c "import services.project_service"` → `project_service import ok: services.behavior_service`;
  `import routers.projects` → ok. No import cycle from the new service dependency
  (`behavior_service` does not import `project_service`).
- `git diff -U0 -- tests/ | Select-String "^\+.*(skip|xfail)"` → empty: no test was skipped,
  deleted or weakened this round.
- Code read this round: `services/project_service.py:1-120` (whole function),
  `services/behavior_service.py:175-220` (`_get_thresholds_cached`, `invalidate_thresholds_cache`),
  `tests/test_behavior_calibration.py` (helpers, reset test, purge test),
  `tests/test_behavior_api.py:215-240`, `js/features/behavior-panel.js:150-303, 430-644`,
  `js/components/modal.js:95-148`, `js/ui.js:21-90`, `js/i18n-format.js:30-110`,
  `js/i18n.js:4450-4464`, `services/trash_service.py:130-152`, `routers/projects.py:84-125`,
  `docs/design/DESIGN.md:440-490`, `style.css:3822-3972`.

Not run: browser/CDP/e2e (`:8010` belongs to the orchestrator and to `visual-auditor`), a real
PostgreSQL/MySQL server (none configured here — SQLite reuses ids, which is the strict case),
model inference/training (out of scope by the brief, and not needed for any bullet above).

## Notes for the owner

- The round-2 `P1` fix is two hunks in `services/project_service.py`; both are load-bearing and
  pinned by one test. If a future refactor moves the purge into a repository layer, keep the
  pair together — deleting the row without dropping the 60 s cache still serves the old set.
- `_THRESHOLDS_CACHE` is per process; with more than one uvicorn worker another worker can
  serve a purged project's thresholds to a recycled id for up to 60 s. `run.py` starts a single
  worker today, and the DB row is gone, so the window closes itself.
- `visual-audit-2.md`'s counts-line finding was closed by removing the separator entirely; the
  visual round should confirm the gap-only strip reads as one line at 1280/1440/1920 in RU and EN.
- `fix-2.md` says `docs/design/DESIGN.md` was not edited and lists the stale `__sep` line as
  residual risk; the tree is correct (`DESIGN.md:457-460`, mtime 01:33). Only the report is stale.
- The deferred `P3`s from rounds 1–2 (reset/save 500 on a pre-table DB, O(N) re-measure,
  synchronous fit, RU decimal dots, the two report-accuracy items) are unchanged and still open.
