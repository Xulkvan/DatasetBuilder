# Final gate — 2026-12-13-behavior-v2-s1

Run by the orchestrator in the foreground on the audited tree, before the commit.
Interpreter: `py -3.13` (3.13.1). Plain `python` on PATH is 3.15 with no
packages, so every `python scripts/…` line of the brief was run as
`py -3.13 scripts/…` (same script, same output).

Tree-SHA256 before the audits: `sha256:1442141f423b285c7a50d1ba0309c03eb03e7b1810254b31f85fd64094efb97f`
Recomputed by me after both audits: **identical**. Command:

```
python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md
```

The plan path is excluded so the progress-row write-back cannot move the hash;
`docs/agents/runs` is excluded so the reports cannot either.

## Commands

```
> py -3.13 -m pytest -q -m "not slow and not ml"
1 failed, 1155 passed, 4 skipped in 124.23s (0:02:04)
SKIPPED [1] tests\test_health.py:47: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_health.py:58: prometheus-fastapi-instrumentator not installed
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:925: symlinks are not available here (WinError 1314)
FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
EXIT=1
```

The one failure is **pre-existing and an artefact of the Windows checkout**, not
of this change. Proof run by me, not taken from a report:

```
disk sha256       : dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e
disk CRLF?        : 99 CRLF / 99 LF
normalised sha256 : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
HEAD blob sha256  : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
pinned in test    : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
git diff --stat HEAD -- docs/design/apple-pro-shell/action-manifest.json   → empty
git status --short docs/design/apple-pro-shell/action-manifest.json       → empty
```

The committed blob and the pin are the same bytes; only the working-copy line
endings differ (`core.autocrlf`). Neither the manifest nor
`tests/test_shell_release_contract.py` is touched by this run, so the test is red
at `568e0c9` as well. Fixing it means either `.gitattributes` or normalising the
digest inside the test — both outside this brief; the owner was asked and had not
answered when this gate was written.

```
> py -3.13 -m ruff check .
All checks passed!
EXIT=0
```

```
> python scripts/check_ui_rules.py
emoji 0 | inline_css 285 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (baseline 12306, hard maximum 12306)
OK: no UI debt regression.
EXIT=0
```

Every counter equals the preflight; none moved. `main_js_lines` is unchanged at
11803 and no `js/**` file was touched at all.

```
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
EXIT=0
```

```
> python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)
EXIT=0
```

`npm run typecheck:features` not run: no file under `js/features/**` or
`js/components/**` exists in this diff.

## Stage-specific evidence

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
project 31 | engine legacy (audit motion path)
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, drink 14, eat 4, stand 5
agreement 4/23 = 0.174
motion used for 0/24 samples | bbox passed for 24/24
confusion (human -> predicted):
  eat   : drink 10
  stand : <none> 1, drink 4, eat 4, stand 4
  walk  : stand 1
other motion path (predict): agreement 1/23 = 0.043
EXIT=0
```

Fixture, counted by me directly from the JSON (visibility ≥ 0.5):

```
records 24 | labels stand 13, eat 10, walk 1
groups animal:1 … animal:6
nose + at least one spine point: 23 / 24
bbox present: 24 / 24
```

```
app.py                        3447  (was 3475)
grep -c "def predict_behavior" app.py           → 0
routers/ml.py                  390  (was 462)
grep -c "behavior/calibrate" routers/ml.py      → 0
routers/projects.py           1252  (was 1280)
git diff services/route_permissions.py          → empty (verify-only, as briefed)
git diff services/behavior_service.py           → two hunks, canonical_by_name only
```

## Audit verdicts

| Auditor | Round | Verdict | P0 | P1 | P2 | P3 |
|---|---|---|---|---|---|---|
| code-auditor | 1 | PASS WITH NOTES | 0 | 0 | 2 | 5 |
| security-auditor | 1 | PASS WITH NOTES | 0 | 0 | 0 | 3 |

Both recomputed the tree hash and matched. The code auditor re-ran all eleven
acceptance bullets, all 24 stage tasks, the full fast suite, ruff and the guard
scripts; it independently loaded the fixture, dumped the OpenAPI route set (231
operations, identical to `568e0c9`) and diffed `behavior_service.py` hunk by
hunk. The security auditor drove the endpoints with probes rather than reading
them: 403 for a foreign project on all seven, 401 without a session, CSRF still
enforced, no new unregistered `/api/` path, the eval script genuinely
SELECT-only.

## Findings and how I closed them

**P2-1 (code) — the legacy agreement depends on which motion path is default.**
The plan's §0.2 "before" number is `4/23 = 17.4 %` and the acceptance band is
0.15–0.20; only the no-motion path reproduces it, and the plan's own task 12
defines `legacy` by "passes the annotation bbox", not by motion. My brief's
clarification ("motion the way `predict_behavior` takes it") was therefore the
wrong half of a contradiction I introduced. **Closed by decision:** `--motion
audit` stays the default and `4/23 = 0.174` is the S1 baseline; `--motion
predict` (`1/23 = 0.043`) is printed next to it as a diagnostic. No threshold,
rule or engine was touched. S2 must re-baseline once the motion rules move onto
torso-relative speed.

**P2-2 (code) — bug 6 is plumbed but not wired into the live classifier.**
`_behavior_features`/`_try_classifier` accept `canonical_by_name` and prove it
(`source="classifier"` with `{"p1":"nose"}`), but
`predict_behavior_from_keypoints` still calls `_try_classifier(project_id,
keypoints, bbox)` without the map. **Accepted as S1 scope:** the stage's task 21
asks exactly for the function-level capability, and acceptance 4 forbids changing
`predict_behavior_from_keypoints` in this commit. **Deferred to S2/S3:** the
wrapper must pass the resolved map. Recorded here so "bug 6 closed" is not read
as end-to-end.

## Deferred P2/P3 (no blocker)

- `routers/ml.py:14,17` — two imports left dead by the move
  (`PredictBehaviorIn`, `predict_behavior_from_keypoints`). `pyproject.toml`
  ignores F401 for this file, so ruff cannot see it. Cosmetic; belongs to the
  next commit that touches the file.
- `services/behavior_geometry.py` — `motion={"delta": None}` becomes
  `displacement = 0.0` / `speed = 0.0` instead of `None`. Unreachable from
  today's callers (`_check_motion` always returns a float), but S2's rules will
  distinguish `0.0` from "no motion" and must not inherit it.
- Fixture `group` is prefixed (`animal:6` / `video:3` / `image:912`) to stop
  `animal_id == 1` and `video_id == 1` colliding in one CV fold. Sound, disclosed;
  S2 calibration must parse the prefix.
- `scripts/behavior_eval.py` has no row ceiling and walks the project three
  times; it is an offline script, not a request path.
- `behavior_source` is client-assertable when a label changes (a client may send
  `heuristic` for a human edit). Pre-existing field contract; the server still
  refuses values outside `heuristic|manual|classifier`.
- `routers/behavior.py` returns 500 rather than 422 for a non-numeric
  `visibility` in a keypoint; carried over verbatim from `app.py`.
- Implementer report `implement-backend.md` explains the pre-existing red test
  with a wrong digest story (it is CRLF, not a changed HEAD blob). Its conclusion
  stands; the correct proof is in this file.
- 4 *unrelated* pre-existing duplicate `(GET|POST /api/videos/{video_id}/track/*)`
  pairs exist at `568e0c9`; untouched.

## Pre-commit check

Owner answered **option 1** on 2026-12-13: record the pre-existing red test here
with its proof and commit S1; the platform test fix (`.gitattributes` or a
normalised digest inside the test) is a separate task, not part of this run.

The tree contains only the brief's files, the run folder and the plan progress
row; nothing staged with `git add -A`. Tree hash re-checked immediately before
staging: identical to the pre-audit value.
