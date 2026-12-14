# Final gate — 2026-12-13-behavior-v2-s4

Run by the orchestrator in the foreground on the audited tree, before the commit.
Interpreter: `py -3.13` (3.13.1). Plain `python` on `PATH` is 3.15 without packages, so every
Python command below was run as `py -3.13`; the three guardrail scripts run under either.

Tree-SHA256 before the audits (recorded by me, matched by both auditors):
`sha256:2206ce2dba9553a76f3670d88cd1af72717143cd34174ee15ae52d4ef797d608`
Recomputed by me after both audits: **identical** (see the last command block). Command:

```
py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
```

The plan path is excluded so the progress-row write-back cannot move the hash; `docs/agents/runs`
is excluded so the reports and screenshots cannot either.

## Commands

```
> py -3.13 -m pytest -q -m "not slow and not ml"
1 failed, 1253 passed, 4 skipped in 144.15s (0:02:24)
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:925: symlinks are not available here: [WinError 1314]
FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
EXIT=1
```

The one failure is **pre-existing and an artefact of the Windows checkout**, measured by me on
this tree, not taken from a report:

```
disk sha256       : dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e   (99 CRLF pairs)
normalised sha256 : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
HEAD blob sha256  : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
pin in test       : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
git diff --stat HEAD -- docs/design/apple-pro-shell/action-manifest.json  → empty
```

The committed blob and the pin are the same bytes; only the working-copy line endings differ
(`core.autocrlf`). Neither the manifest nor that assertion is touched by this run: the only diff
in `tests/test_shell_release_contract.py` is the one-line `APP_VERSION` pin (1 insertion, 1
deletion). The owner decided on 2026-12-13 (S1 gate, option 1) to record it and commit; it is not
ours.

```
> py -3.13 -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py \
      tests/test_i18n_contract.py tests/test_shell_release_contract.py
1 failed, 55 passed in 5.05s      (the same pre-existing manifest failure, nothing else)

> py -3.13 -m ruff check .
All checks passed!

> py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports
Found 88 errors in 14 files (checked 73 source files)
```

`mypy-baseline` is not installed on this machine (`No module named mypy_baseline`), so the plan's
`| mypy-baseline filter` step cannot run. `mypy-baseline.txt` holds 89 lines and the preflight run
before any child reported the same 88 errors, so the filtered result would be empty: **no new
mypy error**. `version.py`, the only Python file this stage moved, is not in the checked set and
adds no error.

```
> npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(no output, EXIT=0)

> npm run test:js
ℹ tests 267 | pass 267 | fail 0 | skipped 0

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

> python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)
```

Every counter equals the preflight exactly (`283/64/262/48/0/512/11756`); `--write-baseline` was
not used and no counter moved. `main_js_lines` stays 11756 against the hard maximum 12306.

## Stage-specific evidence

The four project-31 commands produce the numbers `final-eval.md` claims — run by the implementer,
by the code auditor and by me, three times, identical each time:

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine rules --json
{"project_id": 31, "engine": "rules", "images_total": 24, "annotations_total": 61,
 "labelled": 24, "evaluated": 23, "unmeasurable": 1, "agree": 18,
 "agreement": 0.782608695652174}
thresholds: {"head_down": 1.0, "lie_hoof": 0.35, "lie_extent": 1.1,
             "walk_speed": 0.25, "active_speed": 1.0, "active_displacement": 0.6}
predicted: {"<none>": 1, "eat": 11, "lie": 1, "stand": 11}
confusion: {"eat": {"eat": 9, "stand": 1},
            "stand": {"<none>": 1, "eat": 2, "lie": 1, "stand": 9},
            "walk": {"stand": 1}}

> py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
predicted: <none> 1, drink 14, eat 4, stand 5
agreement 4/23 = 0.174

> py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
grouped CV: 5 folds | 23 samples | 5 groups
excluded from the metric: walk
  effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
  defaults : macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
```

Calibration on project 31 still refuses (`saved=false`, gain 0.0 < 0.02); the calibrated row in
`final-eval.md` is the proof that effective thresholds equal the defaults. The ML row is the
honest refusal: `walk 1 < BEHAVIOR_ML_MIN_PER_CLASS = 5`, no fit was run by anyone. Each eval run
prints the expected `DB_PASSWORD` warning first (the local application database is MySQL
`pig_dataset`); the script is `SELECT`-only with `rollback()` + `close()`, which the plan §0.4
authorises.

`:8010` on the implemented tree (restarted by me before the visual audit):

```
GET /api/health  → 200 {"status":"ok", … ,"version":"V16.2.0"}
GET /api/version → 200 {"version":"V16.2.0","author":"Xulkvan"}
```

## Acceptance

| # | Verdict | Evidence |
|---|---|---|
| 1 (ADR describes measurements, order, units, grouped CV, ML gate, feature schema, `drink`) | pass | ADR-0026 §1–§7; code auditor grepped every constant and formula against `behavior_geometry.py`, `behavior_rules.py`, `behavior_model.py`, `behavior_service.py`, `config.py`, `route_permissions.py` — all match |
| 2 (README promises nothing false) | pass | code auditor found no `Grid`, no `>60 %` override, no old `.pkl` path, no `drink` from rules; the one surviving v1 word (`README.md:595`, pipeline stage list) is P3, not a false claim — see deferred |
| 3 (changelog RU + EN, no emoji, one `current`) | pass | `npm run test:js` 267/267 (`changelog.test.mjs` 7/7); visual auditor read 12 RU + 12 EN lines, one current marker, three real sprite icons |
| 4 (versions in sync) | pass | `version.py` `V16.2.0`, `package.json` `16.2.0`, README badge `16.2.0`, changelog `current` `V16.2.0`, `AGENTS.md` §8 `V16.2.0`, the moved pytest pin green |
| 5 (full fast run green) | pass | 1253 passed; the only failure is the pre-existing CRLF manifest one, proven above and not ours |
| brief 6 (`final-eval.md` four rows from own runs) | pass | rows above; the implementer's run, the code auditor's re-run and mine agree |
| brief 8 (counters, i18n, test:js, typecheck, ruff) | pass | command block above |
| plan §0.2 leg (no golden contract, no migration, no dependency) | pass | `git status --porcelain` shows only the seven in-scope files plus the new ADR and the run folder; `requirements*`, `services/**`, `routers/**`, `models.py`, `schemas.py`, `config.py`, `app.py`, `js/features`, `js/main.js`, `index.html`, `style.css`, `i18n.js`, `.opencode/**` all clean |

## Audit verdicts

| Auditor | Round | Verdict | P0 | P1 | P2 | P3 |
|---|---|---|---|---|---|---|
| code | 1 | **PASS WITH NOTES** | 0 | 0 | 0 | 2 |
| visual | 1 | **PASS WITH NOTES** | 0 | 0 | 0 | 2 |

Both auditors recomputed `Tree-SHA256` and matched mine. No fix round was needed: no P0/P1, so
the two P3s are deferred, not silently fixed after the audit (a post-audit edit would be a new
round).

## Deferred findings (P3, recorded, not fixed)

1. **`README.md:595`** — the pipeline stage list still says "эвристика или ML-классификатор";
   the corrected vocabulary is `rules` / `ml` / `auto`. Not false, two lines above the rewritten
   section. One-line fix for a later stage.
2. **`docs/adr/0026-behavior-engine-v2.md:38`** — the `body_len` formula names the bbox fallback
   only; `measure()` also derives `w/h` from visible points when `bbox=None`
   (`services/behavior_geometry.py:164-171`, `:237-238`). The shipped request path always passes a
   bbox, so the statement is true in practice.
3. **Visual (pre-existing, surface untouched by S4)** — the `текущая` / `current` badge is
   4.22:1 in the light theme and 3.85:1 in the dark theme at 11 px/700, below AA 4.5:1
   (`.version-current` in `style.css`). Not introduced here; a token decision, not release
   content.
4. **Visual (pre-existing)** — the second P3 in `visual-audit-1.md` belongs to the same untouched
   changelog surface; recorded there.

## Decisions I made (owner may overrule)

1. **Two paths outside the plan's stage list stay in the commit**: `AGENTS.md` (header + §8
   literal) and the one-line `APP_VERSION` pin in `tests/test_shell_release_contract.py`. Without
   them acceptance 4 and 5 contradict each other; the V16.1.0 release commit `8d6e981` moved
   exactly these two spots. The assertion logic was not weakened — the literal moved with
   `version.py`.
2. **Audit plan is `code+visual`, not the plan's `code`**: the stage changes `js/changelog.js`,
   which the deterministic audit table routes to a visual audit. Both ran; both pass.
3. **The two blocked hunks were applied by `fixer`**, not by widening
   `.opencode/agents/backend-implementer.md`. The owner first chose the permission route, the
   orchestrator cannot edit `.opencode/**` (one attempt, `permission.rejected`, no shell
   workaround), and the owner then routed the files to `fixer`. The allow-list gap stays a
   tooling follow-up and is deferred, not patched.
4. **`scripts/behavior_eval.py --engine ml` message** still says "not available in this stage
   (S3)". Out of scope for S4; deferred with the S3 gate items.
5. **Pre-existing docstring disagreement** — `routers/behavior.py:9-12` says the engine switch
   needs `model.manage` while `services/route_permissions.py:198` (and ADR §7) say
   `project.manage`. The ADR cites the enforcing table; the docstring is code and S4 may not
   change code. Deferred.
6. **`mypy-baseline` absent** — recorded above; the unfiltered count was compared with
   `mypy-baseline.txt` instead.

## Plan write-back

`docs/behavior-v2-plan.md` §9 gains the S4 progress row (`закрыт`, 2026-12-14, this run folder)
and one dated journal line summarising the stage. The plan is excluded from the tree hash for
that reason.

## Tree hash after the audits

```
> py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
sha256:2206ce2dba9553a76f3670d88cd1af72717143cd34174ee15ae52d4ef797d608
```

Identical to the value both auditors recorded: nothing changed after the audit.
