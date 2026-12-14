# Journal — 2026-12-13-behavior-v2-s4

- **Task:** plan stage `S4` of `docs/behavior-v2-plan.md` — ADR-0026, README, changelog,
  version bump to V16.2.0, final evaluation on project 31, plan write-back.
- **Class:** planned · **Split:** parallel (server + ui) · **Audit plan:** code + visual
  (`js/changelog.js` is a `js/**` path, so the deterministic audit table adds the visual
  auditor on top of the plan's `code`).
- **Base commit:** `0aee488` (`behavior-v2: S3 - ML v2, engine selection, recompute`)
- **Branch:** `V16.2-Beta`
- **Tree at start:** clean (`git status --short` empty).
- **ADR number assigned:** `0026` (highest committed is `0025-keypoint-canonical.md`; the plan
  journal reserves `0026` for S4).
- **Interpreter:** `py -3.13` (3.13.1). Plain `python` is 3.15 without packages, so every
  Python command below is run as `py -3.13`. `scripts/check_ui_rules.py`, `check_i18n.py` and
  `check_agent_roster.py` have no third-party imports and run under either.

## Preflight (orchestrator, before any child)

```
> py -3.13 scripts/check_ui_rules.py
emoji                    0         0       0
inline_css             283       300     -17
important_css           64        64       0
patch_tags             262       267      -5
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         512       516      -4
main_js_lines        11756     12306    -550
OK: no UI debt regression.

> py -3.13 scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

> py -3.13 scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)

> npm run test:js
ℹ tests 267 | pass 267 | fail 0

> powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Status
demo :8010 healthy (DATA_ROOT=C:\Users\shsak\AppData\Local\Temp\pdb-baseline)
```

Hard maximum for `main_js_lines` is 12306; S4 touches no `js/main.js` line, so the preflight
value 11756 is the number to stay at.

## Notes on the environment (read before trusting the eval commands)

- The repository `.env` pins `DB_ENGINE=mysql`, so **the application database on this machine
  is a local MySQL `pig_dataset`, not a SQLite file`**. `scripts/behavior_eval.py` therefore
  reads the live project-31 rows read-only, which `docs/behavior-v2-plan.md` §0.4 authorises
  explicitly ("Чтение базы приложения скриптом `scripts/behavior_eval.py` — только `SELECT`,
  без записи"). Every eval command prints a `DB_PASSWORD` warning line from `database.py`
  before its report; that line is expected, not a failure.
- `:8010` is the isolated demo instance (`DATA_ROOT=%TEMP%\pdb-baseline`, sqlite). It is up
  and healthy before the run; it serves the S1–S3 demo data (projects 1–4) and does not depend
  on project 31.
- Incident recorded for honesty: a scratch seed helper was written to reproduce project 31 in
  a temp data root, but `.env` pins `DB_PATH`/MySQL as well, so the helper resolved to the live
  MySQL database, ran `create_all` (no-op) and stopped at "project 31 already exists". Row
  counts and schema were checked afterwards: 20 tables, newest `create_time`
  `2026-12-14 02:12:41` (predates this step, from the S3 run), `behavior_calibrations` has 0
  rows, nothing was written. The helper was deleted; the eval reads the live database
  read-only from here on.

## Baseline numbers produced by the orchestrator (same commands the gate re-runs)

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, drink 14, eat 4, stand 5
agreement 4/23 = 0.174

> py -3.13 scripts/behavior_eval.py --project 31 --engine rules
predicted: <none> 1, eat 11, lie 1, stand 11
agreement 18/23 = 0.783

> py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
grouped CV: 5 folds | 23 samples | 5 groups
excluded from the metric: walk
  effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
  defaults : macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
```

Byte-identical to the S2 gate (`docs/agents/runs/2026-12-13-behavior-v2-s2/gate.md`), so the
live database still holds the project-31 record set the S2 contract was signed on.

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Preflight, brief, split | orchestrator | — | done |
| 2 | Server half: ADR-0026, ADR index, versions, release pin, final-eval | backend-implementer | `ses_d8df90001ffeZnPnCPhlCFwJUC` | done, `README.md`/`AGENTS.md` blocked by its permission list |
| 3 | UI half: changelog entry V16.2.0 RU/EN | frontend-implementer | `ses_d8df882c5ffe64p0ZwFGTrHCVk` | done |
| 4 | Blocked hunks applied (`README.md`, `AGENTS.md`) | fixer | `ses_d8de7e784ffeAVHSwPH5Bf4sYi` | done |
| 5 | Code audit | code-auditor | `ses_d8ddfe93dffeE0sjiwPUi07ovM` | running |
| 6 | Visual audit (changelog modal, version string) | visual-auditor | `ses_d8ddfb9c4ffeBsv4ysyjr0fzAH` | running |

## `:8010` starts (orchestrator)

- 2026-12-14 ~03:5x — `-Status`: healthy, serving the S1–S3 tree (reported `V16.1.0`).
- 2026-12-14 — `-Restart` (default `-Python python`): failed. `run.py` died with
  `ModuleNotFoundError: No module named 'fastapi'` because the default interpreter on `PATH` is
  3.15 without packages (`demo-8010.log.err`).
- 2026-12-14 — `-Start -Python "C:\Program Files\Python313\python.exe"`: started, `/api/health`
  → 200 `version "V16.2.0"`, `/api/version` → `{"version":"V16.2.0","author":"Xulkvan"}`. This is
  the instance the visual auditor used; nobody else restarted it.

| 7 | Fix round (only if P0/P1) | fixer | | |
| 8 | Re-audit | auditor(s) | | |
| 9 | Final gate + tree hash | orchestrator | — | |
| 10 | Plan write-back + commit | orchestrator | — | |

## Permission incident (step 4) and how the owner resolved it

`backend-implementer` owns the release docs but its frontmatter allow-list has no entry for
`README.md` or `AGENTS.md`, so both `edit` calls were rejected (`permission.rejected`) and the
child reported `blocked` instead of bypassing the guard through its allowed shell — the correct
call. The orchestrator is denied the same two files, and is denied `.opencode/agents/**` as
well, so it could not widen the allow-list either (one attempt, rejected; no shell workaround
was attempted).

The owner was asked who lands the two hunks. First answer: widen `backend-implementer`'s
allow-list. The orchestrator cannot edit `.opencode/agents/**` and asked the owner to paste the
four YAML lines. Second answer (2026-12-14): route the two files through `fixer`, which already
has edit rights.

Outcome recorded: the permission change was **not** made — `.opencode/agents/backend-implementer.md`
is untouched, the allow-list gap stays a tooling follow-up for the owner, and `fixer` applies the
exact hunks the blocked implementer wrote into `implement-backend.md` §`## Open questions`
items 2–3. The gap is deferred, not silently patched.
