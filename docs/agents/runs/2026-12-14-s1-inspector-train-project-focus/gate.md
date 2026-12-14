# gate — 2026-12-14-s1-inspector-train-project-focus

- **Date:** 2026-12-14
- **Base commit:** `ed5b969`
- **Brief:** `docs/agents/runs/2026-12-14-s1-inspector-train-project-focus/brief.md`
- **Plan:** `docs/16.2.0-interaction-fixes-plan.md` §S1
- **Audits:** `audit-1.md` (PASS WITH NOTES), `visual-audit-1.md` (PASS WITH NOTES)
- **Fix rounds:** none (no P0/P1 in either audit)

Everything below is a command the orchestrator ran in this working tree, with its output.

## `python scripts/check_ui_rules.py`

```
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             283       300     -17
important_css           64        64       0
patch_tags             262       267      -5
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         512       516      -4
main_js_lines        11755     12306    -551

OK: no UI debt regression.
```

Against preflight: every counter at or below it; `main_js_lines` 11756 → **11755**
(hard maximum of the stage is 11760; the plan expected 11756).

## `python scripts/check_i18n.py`

```
OK: no new untranslated strings (legacy baseline: 0).
```

## `npm run typecheck:features`

```
> pig_dataset_builder@16.2.0 typecheck:features
> tsc --noEmit -p tsconfig.features.json

exit 0
```

## `npm run test:js`

```
tests 288
pass 288
fail 0
cancelled 0
skipped 0
todo 0
```

267 at preflight; +21 from the three new files (7 each).

## `python -m ruff check .`

```
All checks passed!
```

## `pytest -q tests/test_shell_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py`

```
121 passed in 6.37s
```

## `pytest -q -m "not slow and not ml"`

```
FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
assert 'dc311281dd3a...2a645c14d5e6e' == '84d2a5178349...27228c286024f'
  - 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
  + dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e
SKIPPED [1] tests/test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests/test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests/test_imports.py:76: symlink not supported
SKIPPED [1] tests/test_keypoint_schema_history.py:925: symlinks are not available here
1 failed, 1253 passed, 4 skipped in 146.18s
```

**Pre-existing, not caused by S1 — proven independently by the orchestrator:**

```
git diff --stat ed5b969 -- index.html docs/design/apple-pro-shell/action-manifest.json tests/test_shell_release_contract.py
(no output)
git show ed5b969:docs/design/apple-pro-shell/action-manifest.json | sha256  -> 84d2a517…6024f  (the constant)
worktree docs/design/apple-pro-shell/action-manifest.json        | sha256  -> dc311281…5e6e
worktree CRLF pairs: 99   (core.autocrlf=true)
```

The three files are byte-identical to the base commit, so the test fails on the base commit too: it
hashes the CRLF working-tree copy while the constant is the LF blob. It is a checkout artifact of
this worktree, not a finding against S1. Nobody may "fix" it by editing the manifest or the constant
for this stage.

Interpreter note: the PATH `python` is 3.15 and cannot collect this repo (no `fastapi`). The suite
above ran with `C:\Program Files\Python313\python.exe`; the two extra skips versus the auditors' run
are `prometheus-fastapi-instrumentator` not being installed there — environment, not code.

## `python scripts/check_agent_roster.py`

```
agent roster: clean (8 agents, 7 subagents)
```

## Tree hash — before and after the audits

```
python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/16.2.0-interaction-fixes-plan.md
sha256:bb30ddbd31949e0c12b3cd1ab05727ec4dfe23b2e128030c72b51d199f1eaa0c
```

Recorded before the code audit, re-run after both audits: identical. The `code-auditor` and
`visual-auditor` reports both cite the same digest.

## Audit verdicts

| Auditor | Verdict | P0 | P1 | P2 | P3 |
|---|---|---|---|---|---|
| code-auditor (`audit-1.md`) | PASS WITH NOTES | 0 | 0 | 2 | 5 |
| visual-auditor (`visual-audit-1.md`) | PASS WITH NOTES | 0 | 0 | 1 | 3 |

Deferred P2 (recorded for the owner, not closed here):

1. `tests/js/project-switch.test.mjs:100` — the `settled` assertion cannot fail for a non-awaiting
   save; the rejected-save test in the same file still catches it. Strengthen with a deferred.
2. `js/features/list-focus-follow.js` — on a jump that unmounts the focused row (virtualised list,
   >100 images) focus falls to `<body>`; the plan's design says move focus only when
   `activeElement` is a row, so a fix needs an owner decision. Not reachable in the 24-image demo.
3. `_refreshTrainDatasetWarn()` is not called from `setLang()`: the training dialog's dataset warning
   keeps the old language on a live RU↔EN switch (pre-existing at `ed5b969`, outside the stage).

## Decisions I made

- Restarted `:8010` before the visual audit. The first `-Restart` died because the script's default
  `python` is 3.15 without fastapi; re-started with `-Python "C:\Program Files\Python313\python.exe"`.
  Logged in the journal. `:8000` was never touched.
- Sent the two implementers sequentially (`ui` → `server`) per the plan's split; the tests read
  `js/main.js`, so they must follow it.
- Authorised the visual auditor to manufacture a zero-box frame in the demo data by deleting a box
  of `s3-scratch-0.jpg` (project 3, image 25) — a demo-data operation, no product change. The frame
  stays in the demo data as the zero-box fixture.
- Did not open a fix round: both audits report 0 P0 and 0 P1, and every P2 is either pre-existing,
  needs an owner decision, or is a redundant assertion already covered by a sibling test.
- Did not touch `version.py`, `package.json` or the changelog version: the stage keeps `V16.2.0`.

## Commit scope

The brief's paths plus the plan (progress row + one log line) plus this run folder. Nothing else.
