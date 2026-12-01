# Agent roster

The delivery pipeline is `orchestrator` (primary) plus the subagents below.
`scripts/check_agent_roster.py` fails when a subagent here is missing from the
orchestrator's allow-list, when the allow-list names an agent that does not
exist, and when a row is missing from this table. When you add an agent, add
the row and run the check.

| Agent | Use when | Inputs | Returns |
| --- | --- | --- | --- |
| `frontend-implementer` | the brief's `ui` half: `index.html`, `style.css`, `js/**`, `i18n.js`, design tokens | brief, ownership, preflight numbers, environment rules | `implement-frontend.md` + ten-line summary |
| `backend-implementer` | the brief's `server` half, and every non-UI change: Python, tests, scripts, config, docs | brief, ownership, preflight numbers, environment rules | `implement-backend.md` + ten-line summary |
| `researcher` | an external fact decides the work: library behaviour, a version, a standard, a CVE | one precise question | `research-<n>.md` + cited findings |
| `code-auditor` | every change, before any commit | brief, implementer reports as claims, preflight numbers | `audit-<n>.md` + PASS/FAIL verdict |
| `visual-auditor` | the change is visible in the running UI | brief, acceptance bullets, vision probe path | `visual-audit-<n>.md` + verdict |
| `security-auditor` | the change touches auth, permissions, upload, import, backup or export; or a baseline sweep is asked for | brief, diff range, mode | `security-<n>.md` + verdict |
| `fixer` | an audit lists P0 or P1 findings | every failing audit verbatim, brief | `fix-<n>.md` + closed/rejected list |
| `explore` | the area is unknown and the task spans more than 2-3 modules | one precise question | paths and line references |

## Parallel runs

`frontend-implementer` and `backend-implementer` may run at the same time, and
only under all three of these:

1. every path in the brief is assigned to exactly one half;
2. no file needs an edit from both halves;
3. every cross-layer contract — endpoint, request/response shape, error code,
   shared constant, i18n key — is already written in the brief.

Otherwise the run is sequential: backend first (it defines the contract), then
frontend (it consumes it). The orchestrator records the choice in the brief as
`split: ui | server | parallel | sequential`.

## Adding a subagent

1. Create `.opencode/agents/<id>.md` with `mode: subagent`, a `description`
   that starts with "Use when …" (at most 300 characters — it is the same text
   the orchestrator sees when choosing), and the narrowest permissions that do
   the job. Read-only roles get `edit: deny` plus a narrow allow for
   `docs/agents/runs/**` so they can write their own report.
2. End the description with what the agent is **not** for. With two similar
   implementers, the exclusion carries more routing signal than the trigger.
3. Add `{ action: subagent, resource: "<id>", effect: allow }` to
   `orchestrator.md`. A subagent may never allow `subagent: "*"` — the
   orchestrator is the only delegator.
4. Add a row to the table above and a routing line to the orchestrator's roster
   section.
5. Run `python scripts/check_agent_roster.py` and
   `pytest -q tests/test_agent_roster.py`.

An agent is justified by one of: different permissions, a different model,
isolation of a heavy context, or work that runs in parallel. If none applies, it
is a skill, not an agent.

## Language

Every agent writes its report in English. The orchestrator speaks Russian to the
owner and English to every child; the owner's five-line summary is the only
Russian artefact in a run.
