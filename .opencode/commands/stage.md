---
description: Run one stage of a plan through the standard delivery pipeline
agent: orchestrator
---

Run stage `$2` of the plan `$1` through your standard pipeline.

- `$1` — plan path, relative to the repository root. Required.
- `$2` — stage id exactly as the plan writes it (`S1`, `S3`, `W2`, `§N` …).
  Required.
- `$3` — extra owner instruction for this run, may be empty.

The stage section is the brief source: cut its heading, file list, steps and
acceptance bullets **verbatim** into `brief.md`. Do not paraphrase scope and do
not pick a stage yourself. If the plan has no such section, stop and ask.

Everything else is the normal pipeline: preflight, implement, independent
audit, fix loop, final gate, commit. When the stage is closed, add its progress
row and one dated log line to the plan — that write-back is part of the commit.

Environment: `:8010` only, never `:8000`. Start or restart `:8010` with
`powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Start`
(or `-Restart`) when the stage needs a browser; children never touch a server.
Model inference, training and model downloads need explicit owner approval.
