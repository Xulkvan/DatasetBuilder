# Delivery pipeline

The default agent in this repository is `orchestrator`. It does not write code:
it turns a request into a brief, delegates implementation, has the result
audited independently, and only then runs the final gate and commits.

```
owner message (Russian)
     │
     ▼
orchestrator ── triage ──► brief (English)
     │                        │
     │                        ├─ researcher        only when an external fact decides it
     │  implement ◄───────────┘
     │      │                  frontend-implementer ─┐
     │      │                  backend-implementer  ─┴─ parallel when the halves are disjoint
     │  audit (code + visual + security, parallel)
     │      │                  code-auditor / visual-auditor / security-auditor
     │  fix (max 2 rounds)              fixer
     │      │
     │  final gate (orchestrator itself)
     │      │
     └──► commit (orchestrator itself)
```

## Files

| Path | What it is |
| --- | --- |
| `.opencode/agents/orchestrator.md` | the pipeline, triage rules, split/parallel rules, stop conditions |
| `.opencode/agents/frontend-implementer.md` | writes the `ui` half and its evidence report |
| `.opencode/agents/backend-implementer.md` | writes the `server` half — Python, tests, scripts, config, docs |
| `.opencode/agents/researcher.md` | answers one external question with cited sources |
| `.opencode/agents/code-auditor.md` | independent diff and test audit, read-only |
| `.opencode/agents/visual-auditor.md` | running-UI audit with screenshots and CDP |
| `.opencode/agents/security-auditor.md` | threat model, exploitability and reliability audit, read-only |
| `.opencode/agents/fixer.md` | closes P0/P1 findings inside the brief's scope |
| `.opencode/opencode.jsonc` | `default_agent: orchestrator`, subagent depth 1 |
| `docs/agents/ROSTER.md` | who exists and when to call them |
| `docs/agents/brief-template.md` | the contract every child reads |
| `docs/apple-hig-digest.md` | the HIG rules this product applies, for the frontend half |
| `docs/backend-doctrine.md` | the engineering standard, for the server half |
| `docs/agents/runs/<date>-<slug>/` | one folder per task: brief, reports, gate |
| `scripts/check_agent_roster.py` | keeps the roster, the allow-list and the files in sync |
| `scripts/agent_tree_hash.py` | freezes the tree so the commit equals what was audited |
| `scripts/demo_instance.ps1` | starts/stops the isolated `:8010` demo instance |
| `scripts/fixtures/vision/` | probe images that prove the model can actually see |

## Triage

The orchestrator classifies every request before doing anything:

- **trivial** — one concern, at most three files, no golden contract, no
  schema, security or dependency change. No run folder; the brief is pasted
  into the implementer and auditor prompts.
- **normal** — a run folder, a brief file, code audit, a visual audit when UI is
  touched, a security audit when the change reaches the security surface.
- **planned** — the same as normal, with the stage section quoted verbatim into
  the brief and a progress row written back into the plan.

A "small addition" after the audit is a new round, never a free edit.

## Split

Before launching anyone, the orchestrator assigns every path in the brief to one
half — `ui` or `server` — and records `split:` in the brief.

| Intersection | Who runs |
| --- | --- |
| `ui` only | `frontend-implementer` |
| `server` only | `backend-implementer` |
| both, disjoint paths and every cross-layer contract already in the brief | both, in parallel |
| both, a path needed by both, or a contract still open | sequential: backend, then frontend |

Both halves always produce one commit. Two implementers are one task, not two.

## Evidence

Every non-trivial run leaves a folder:

```
docs/agents/runs/2026-11-30-button-recolor/
  brief.md              orchestrator
  journal.md            orchestrator (steps, session ids, status)
  research-1.md         researcher, when one was needed
  implement-frontend.md frontend-implementer
  implement-backend.md  backend-implementer
  audit-1.md            code-auditor
  visual-audit-1.md     visual-auditor
  security-1.md         security-auditor, when the surface was touched
  fix-1.md              fixer
  audit-2.md            code-auditor (new session, not a continuation)
  gate.md               orchestrator (exact command output)
  screens/              visual-evidence PNGs (git-ignored)
```

Only the reports for the halves and audits that actually ran appear. A
backend-only task has no visual audit and no screens folder.

The folder is committed with the change, so reverting the commit reverts the
proof too. `gate.md` records numbers, not full output. A green `gate.md` plus a
final audit without P0/P1 is the definition of "closed"; an audit PASS alone is
not.

`Tree-SHA256` is how the commit is proven to match the audit: both the auditor
and the orchestrator run `scripts/agent_tree_hash.py`. If the hash moved
between the audit and the commit, the delta is re-audited.

## Environment

- `:8000` is the owner's instance. Nothing in this pipeline may touch it.
- `:8010` belongs to the orchestrator during a run. It may start it and restart
  it so it serves the implemented tree:

  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Status    # exit 0 healthy, 1 down
  powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Start
  powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Restart
  ```

  The data root is `%TEMP%\pdb-baseline`; the script refuses to run on `:8000`
  and exits `3` when the demo data root is missing (seed it first — the
  orchestrator must not invent data).
- Model inference, training, the full pipeline and model downloads need explicit
  owner approval.

## Vision probe

`visual-auditor` starts by reading one image from `scripts/fixtures/vision/`.
The orchestrator holds `key.json` and compares the answer. A model that cannot
see images must report `vision: unavailable`; the orchestrator then treats the
visual part as `not verifiable` and asks the owner instead of guessing. The
visual auditor has a `read` deny on the key file — the probe is a sanity check,
not a security boundary.

## Running a plan stage

```
/stage docs/<plan>.md S3
```

The command is a thin wrapper: it tells the orchestrator which plan section is
the brief source. Everything else — preflight, audit, fix loop, gate, commit —
is the standard pipeline.
