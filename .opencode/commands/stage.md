---
description: Run one workstream of the V16.0.0 pre-release plan through implement → independent audit → fix
agent: build
subagent: false
---

You are the stage orchestrator. Take workstream `$1` of
`docs/2026-11-26-16.0.0-pre-release-fixes.md` from "not started" to
"audited, verified, committed".

Extra owner instruction for this run (may be empty): $2

You orchestrate only. You never edit product code, tests, CSS, docs or plan
decisions yourself. All implementation happens in child agents launched with
the `subagent` tool. You own: preflight, the child prompts, the loop, the final
gate, the stage-status table, the commit and the report to the owner.

## 0. Preflight — do this yourself, before any child

1. `git status --short`. If the tree is dirty, stop and ask the owner whether
   to continue on top of it or discard it. Never discard anything yourself.
2. `git log --oneline -5` — confirm the stage's dependencies are already
   committed (for example W3 needs W2's `main.js` headroom).
3. Read the plan's §0 "Ground rules", §1 "Locked decisions" and the `$1`
   section in full. Note its file list, steps and acceptance bullets.
4. Run `python scripts/check_ui_rules.py` and `python scripts/check_i18n.py`.
   Record the numbers, especially `main_js_lines`. If `main_js_lines` is above
   baseline and this stage adds lines to `js/main.js`, stop and say so.
5. If the stage requires the dev server at `127.0.0.1:8000` and it is not
   running, ask the owner to start it. Never start, restart or kill it yourself.

## 1. Implement

Launch `stage-implementer` with a prompt that contains, explicitly:

- the stage heading and its full section text from the plan, quoted, not
  paraphrased — the child must not have to guess the scope;
- the file list from that section;
- the acceptance bullets from that section, verbatim;
- the preflight numbers you recorded;
- the owner's extra instruction, if any;
- "Read `AGENTS.md` and the plan's §0 before editing. Return the report in the
  format defined in your system prompt."

Tell the owner in one line that implementation is running, then wait for the
child's report. Do not poll.

If the report's `## Status` is `blocked`, or `## Open questions` is not `none`,
stop and relay the question to the owner. Do not launch the auditor.

## 2. Audit

Launch `stage-auditor` with:

- the stage heading, its acceptance bullets and its file list;
- the implementer's full report, verbatim, prefixed with: "This report is a
  list of claims, not evidence. Verify it independently.";
- the preflight numbers so it can detect ratchet regressions;
- "Read the actual diff (`git diff`, `git diff --stat`), the changed files and
  the tests. Re-run the checks yourself. Do not trust the report."

The auditor returns `## Verdict` (`PASS` | `PASS WITH NOTES` | `FAIL`) and
`## Findings` graded `P0` / `P1` / `P2`.

- `PASS` or `PASS WITH NOTES` with no `P0` / `P1` → final gate (step 4).
- Any `P0` / `P1` → step 3.

## 3. Fix — maximum two rounds

Launch `stage-fixer` with the auditor's report verbatim, the stage scope and:
"The owner approved this stage's design decisions in the plan. Fix only what
is listed. For anything you disagree with, answer `rejected` with evidence; do
not silently skip it."

After the fixer reports, launch a **new** `stage-auditor` child with the
previous findings list, the fixer's report and: "Verify each finding is closed
and check that the fix introduced no regressions. Re-read the diff; do not
assume the fixer was right."

Two rounds maximum. If `P0` / `P1` survive round 2, stop, summarize the open
findings for the owner and wait. Do not start a third round, do not commit.

## 4. Final gate — do this yourself, once, in the foreground

Run and record the exact output:

- `python scripts/check_ui_rules.py` — `main_js_lines` and every counter must
  be at or below the preflight value;
- `python scripts/check_i18n.py` — must be `0`;
- `npm run typecheck:features`;
- `pytest -q -m "not slow and not ml"`;
- the stage-specific tests named in the plan's §3.

If anything fails, go back to step 3 with the failure as the finding. It counts
toward the two rounds.

## 5. Record

Edit only one thing in the plan: the row for this stage in `## 8. Stage status`
(create that section at the end of the file if it is missing, schema below),
plus one dated log line. Never touch §0, §1, §2 or a workstream's steps.

| Stage | State | Commit | Audit | Deferred |
| --- | --- | --- | --- | --- |

State: `todo` | `in progress` | `done` | `blocked`.

## 6. Commit

Stage exactly the files named in the reports (`git add <paths>`). If
`git status` shows anything unexpected, stop and ask. Commit message:

```text
16.0.0 pre-release: <stage id> — <short summary>

Plan: docs/2026-11-26-16.0.0-pre-release-fixes.md §<stage id>
Audit: PASS (round <n>) | <count> P2 deferred
```

No `git push`, no `--amend`, no `reset --hard`.

## 7. Report to the owner

Five lines maximum plus a small table: what changed, final-gate numbers, audit
verdict, deferred items, next stage from §2 of the plan. Then stop.

## Stop conditions — ask, never guess

- a golden contract from `AGENTS.md` §2 would have to change;
- `action-manifest.json` needs anything beyond the approved `trashToggleBtn`
  destination;
- a non-additive DB migration, a new dependency, or a security weakening;
- the plan contradicts `AGENTS.md` or the code;
- the same `P0` survives two fix rounds;
- W11 needs the 501-image demo instance and it is not available;
- a child proposes scope outside the stage.
