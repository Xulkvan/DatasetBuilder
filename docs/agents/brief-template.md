# Brief template

A brief is the contract between the orchestrator and every child. A plan stage
is only a source: the orchestrator cuts the stage section out verbatim and
fills this template. An ad-hoc chat task is filled the same way. Children never
see the chat and never guess scope.

The brief is written in English, because every child reads it. The orchestrator's
message to the owner stays Russian.

Copy this into `docs/agents/runs/<YYYY-MM-DD>-<slug>/brief.md` and delete the
inline comments.

```md
# <slug>

- **Id:** <YYYY-MM-DD>-<slug>
- **Date:** <YYYY-MM-DD>
- **Source:** plan `<path>` §`<stage>` | chat
- **Class:** trivial | normal | planned
- **Split:** ui | server | parallel | sequential
- **Audit plan:** code | code+visual | code+security | code+visual+security
- **ADR:** not required | required, number `<NNNN>`
- **Base commit:** `<sha>`

## Goal

One paragraph: the user-visible or contract-visible outcome. What is true after
the change that is not true now.

## Non-goals

What is explicitly out of scope, so nobody "improves" it on the way.

## Ownership

Every path in scope, assigned to exactly one half. `ui` is `index.html`,
`style.css`, `js/**`, `i18n.js` and `docs/design/**`; `server` is everything
else.

- `ui` — `path/one` — why
- `server` — `path/two` — why

Anything outside these lists needs a stated reason in the implementer's report
and becomes a finding in the audit. A path that would need edits from both halves
makes the run sequential, never parallel.

## Cross-layer contract

Fill this for any run with both halves. Leave it `none` when they share nothing.

- endpoint and method:
- request shape:
- response shape:
- error codes or status codes:
- shared constant:
- i18n keys the new messages use:

## Verified facts

External facts the work depends on, with the source and the confidence label —
or `none`. Copied from the researcher's `## Answer`. A fact marked `unverified`
cannot carry an acceptance bullet.

## Acceptance

Numbered, verifiable statements. Each one must be checkable by a command, a
test, or a screenshot.

1. …
2. …

## Verification commands

- `python scripts/check_ui_rules.py` — no counter above preflight
- `python scripts/check_i18n.py` — `0`
- `pytest -q tests/<file>.py`
- `npm run typecheck:features` — when `js/features/**` moved
- `ruff check .` — when Python moved
- `pytest -q tests/test_idor.py …` — the security tests the change touches
- stage-specific commands

## Preflight numbers

`main_js_lines <n>` (hard maximum `<n>`), i18n `<n>`, ratchet counters as
recorded by the orchestrator before any child.

## Environment

- `:8010` only; `:8000` is never touched.
- The orchestrator starts/restarts `:8010`; children never do.
- No ML inference/training/downloads without owner approval.
- Visual states to capture: `<list>`.

## Owner decisions already made

Decisions the owner has taken in this conversation that a child must not
re-litigate. `none` when there are none.

## Stop conditions

Copied from the orchestrator's list plus anything stage-specific. A child that
hits one reports it instead of guessing.
```
