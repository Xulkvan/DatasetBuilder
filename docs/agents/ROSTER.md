# Agent roster

The delivery pipeline is `orchestrator` (primary) plus the subagents below.
`scripts/check_agent_roster.py` fails when a subagent here is missing from the
orchestrator's allow-list, when the allow-list names an agent that does not
exist, and when a row is missing from this table. When you add an agent, add
the row and run the check.

| Agent | Use when | Inputs | Returns |
| --- | --- | --- | --- |
| `implementer` | a brief defines a concrete code, test or doc change | brief path, preflight numbers, environment rules | `implement.md` + a ten-line summary |
| `code-auditor` | every change, before any commit | brief, implementer report as claims, preflight numbers | `audit-<n>.md` + PASS/FAIL verdict |
| `visual-auditor` | the change is visible in the running UI | brief, acceptance bullets, vision probe path | `visual-audit-<n>.md` + verdict |
| `fixer` | an audit lists P0 or P1 findings | audit report verbatim, brief | `fix-<n>.md` + closed/rejected list |
| `explore` | the area is unknown and the task spans more than 2-3 modules | one precise question | paths and line references |

## Adding a subagent

1. Create `.opencode/agents/<id>.md` with `mode: subagent`, a `description`
   that starts with "Use when …" (at most 240 characters — it is the same text
   the orchestrator sees when choosing), and the narrowest permissions that do
   the job. Read-only roles get `edit: deny` plus a narrow allow for
   `docs/agents/runs/**` so they can write their own report.
2. Add `{ action: subagent, resource: "<id>", effect: allow }` to
   `orchestrator.md`. A subagent may never allow `subagent: "*"` — the
   orchestrator is the only delegator.
3. Add a row to the table above and a routing line to the orchestrator's roster
   section.
4. Run `python scripts/check_agent_roster.py` and
   `pytest -q tests/test_agent_roster.py`.

An agent is justified by one of: different permissions, a different model,
isolation of a heavy context, or work that runs in parallel. If none applies,
it is a skill, not an agent.
