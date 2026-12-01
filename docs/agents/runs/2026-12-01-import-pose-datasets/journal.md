# Journal — import-pose-datasets

- **Task:** implement Phase 1 of `docs/import-pose-datasets-plan.md`
- **Class:** planned
- **Owner request:** 2026-12-01, Russian, with an explicit scope, invariants,
  deliverable list and acceptance set.
- **Base commit:** `23fb1e5` (V16-Beta)
- **Branch / worktree:** `feat/import-pose-datasets` @
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import`
- **Commit:** `4573c36` (25 files, +4419/−141). `docs/agents/runs/**` and
  `docs/design/mockups/**` are not part of it, per the owner.
- **Interpreter:** `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
  (Python 3.13.1, fastapi/pytest/ultralytics/torch present). The `python` on PATH
  is 3.15 without the project deps — every command must use the venv binary.

## Preflight (before any child)

`git status --short` in the main checkout: clean except two untracked folders
owned by another session (`docs/agents/runs/`, `docs/design/mockups/`) — left
untouched, hence the worktree.

```
rule                   now  baseline   delta
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11933     12306    -373
OK: no UI debt regression.
```

`check_i18n.py`: `OK: no new untranslated strings (legacy baseline: 0).`

`:8010` status: down at preflight (started later, only for the visual audit and
the acceptance import). `DATA_ROOT=%TEMP%\pdb-baseline` exists and has a seeded
`data/dataset.db` and `models/pig.pt`.

## Audit plan

`code+visual+security`. The diff touches the import/upload surface
(`zip_import_service.py`, `cvat_service.py`) → security audit is mandatory, not
optional. The UI change is one line but its effect is visible (skeleton schema
after import) → visual audit. Code audit for everything.

## Acceptance data

Mendeley zip downloaded by the orchestrator:
`%TEMP%\pdb-mendeley\pig_pose_estimation.zip`, 257 682 189 bytes, SHA-256
`C63EC850B97D5B0F4891D37DAEE0651803C71186B798C71976E0F347B5487A36` — matches the
Mendeley public API. Structure measured and recorded in the brief's Verified
facts.

## Deviations decided by the orchestrator (to be reported to the owner)

1. §5.5 grouping: the plan's "any non-empty stem intersection" collapses
   train+val+test+cluster into one group on the real Mendeley archive
   (train∩val = 1 frame), which contradicts the plan's own acceptance (194/1737).
   Brief requires a substantial-overlap rule
   (`|A∩B| / min(|A|,|B|) >= 0.5`), which yields exactly train/val/test/cluster.
2. §5.7.3 `auto` policy: the owner's invariant ("never overwrite a schema when the
   project already has keypoints") is stricter than the plan's "names equal /
   incoming superset → replace" branches. `auto` creates only when the project has
   no keypoints; `replace` exists for Phase 2 and is tested.
3. Changelog entry labelled `V16.1.0` while `version.py` stays `V16.0.0` (owner
   kept the bump as a separate decision).
4. §5.10.1 vs §8.3 for `L_Hip`: the token rule wins (`hip` → `hip`); §8.3's
   AP-10K stifle note is a per-dataset exception, not a general rule.
5. Skeleton root is the highest-degree point (§5.7.1), so `Neck` is Mendeley's
   root and `Snout.parent = "Neck"`. The orchestrator's first acceptance bullet
   example said the opposite; the brief was corrected, not the code.
6. Variant-name markers match the basename, not the whole path (a directory such
   as `..._folder` must not drop every file under it).
7. pHash dedupe (owner decision after the first acceptance import): pose archives
   keep every frame. Measured 194 → 44 kept at threshold 6 (138 unique hashes;
   even threshold 0 keeps 138), so the dedupe cannot be reconciled with the
   acceptance by raising the threshold.
8. `app.py` +18 lines: the S-1 permission gate has to be decided at the route
   boundary. Recorded, authorised exception to "app.py must not grow".

## Implementer reports

- `implement-backend.md` — 10/10 work items, 5 new test files (106 cases), fast
  suite 885 passed / 1 skipped, ruff clean, mypy new 0 (93 pre-existing),
  `app.py` 3440 → 3434. One item not applied: `README.md` (denied by the agent
  edit allow-list) — routed through the fixer.
- `implement-frontend.md` — `js/main.js` one line, `js/changelog.js` V16.1.0 entry,
  `main_js_lines` unchanged at 11 933, i18n 0.

## Environment log

- Worktree checkout came with `core.autocrlf=true`, so every text file was CRLF
  and `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`
  failed on the byte hash of `docs/design/apple-pro-shell/action-manifest.json`
  (passes in the main checkout). Normalised that one file back to LF; git sees it
  unchanged (content identical) and the test passes. No repo change.
- `:8010` started 2026-12-01 with
  `scripts/demo_instance.ps1 -Start -Python <venv>\Scripts\python.exe` (the script
  defaults to the PATH `python`, which has no FastAPI). Health OK. Left running at
  the end of the run with projects 1–3 ("Mendeley pose" 44 frames from the failed
  pre-decision import, "Mendeley pose full" and "Mendeley final" 194 frames each).
- `run.py` recreates `.env` from `.env.example` on every start (`.env` is
  git-ignored). That copy sets `METRICS_AUTH=basic` with empty credentials and
  `DB_PATH=data/dataset.db`, which makes 2 `tests/test_health.py` cases 503 and
  moves the demo DB inside the worktree (`data/`, git-ignored). Removed the file
  before the gate and noted it; it is not a code defect.
- Acceptance import #1 (before the dedupe decision): 44 images / 328 annotations —
  pHash dropped 150 of 194 frames. Reported to the owner; the owner chose to skip
  pHash dedupe for pose datasets (brief `## Round 2 delta`).

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Implement `server` half | backend-implementer | ses_dd0942825ffeQnFe4gnUewx560 | done |
| 2 | Implement `ui` half (one line + changelog) | frontend-implementer | ses_dd0942823ffelThPNPnKkXYNAO | done |
| 2a | Apply the README line (blocked for both implementers by their edit allow-lists) | fixer | ses_dd076644effesdZ9PFApci2g5j | done |
| 3 | Code audit (round 1) | code-auditor | ses_dd06f03c1ffeTfEMiImHQknT6N | PASS WITH NOTES: 0 P0, 0 P1, 3 P2 |
| 4 | Security audit (round 1) | security-auditor | ses_dd06f03bfffeLNWJWJ2gLStjSy | FAIL: 0 P0, 2 P1, 4 P2, 1 P3 |
| 5 | Fix round 1 (2 P1 + 6 P2 + owner dedupe decision) | fixer | ses_dcf8e25ecffexMMX0ZfeuT4nfO | done |
| 6 | Visual audit on `:8010` + Mendeley import | visual-auditor | ses_dcf2d9f5fffeMkR53hG7C5VupU | PASS WITH NOTES: 0 P0/P1, 3 P2 (pre-existing renderer/i18n) |
| 7 | Audit round 2: code | code-auditor | ses_dcf2d9f66ffeg6u8zg32fIh0OU | FAIL: 1 P1 (CVAT 1e400) + 1 new P2 |
| 7a | Audit round 2: security | security-auditor | ses_dcf2d9f62ffebKEbD4G3YlYBQD | FAIL: 1 P1 (COCO scan retention) + 4 P2 |
| 7b | Fix round 2 (delta only) | fixer | ses_dcf1561a8ffeHwenkDb9DsOv2x | done: 5/5 closed |
| 8 | Audit round 3: code | code-auditor | ses_dcee71999ffesuJxFvroPCNTCm | PASS WITH NOTES: 0 P0/P1/P2, 4 P3 |
| 8a | Audit round 3: security | security-auditor | ses_dcee71994ffe7z8cG33zJB1met | PASS WITH NOTES: 0 P0/P1, 1 pre-existing P2 |
| 9 | Final gate | orchestrator | — | done (`gate.md`) |
| 10 | Commit | orchestrator | — | done: `4573c36` |

## Acceptance run (final tree, project 3 on `:8010`)

`format=coco`, `imported_images=194`, `skipped_duplicates=0`,
`added_annotations=1737`, `matched_images=193`, `keypoints_imported=38210`,
`schema_created=true`, `schema_points=22`, 4 selected / 3 skipped, `unmatched=0`.
Independent spot check of image `pen_a_side_cluster_keyframes_merged_194.png`
(source bbox `[338, 418, 68, 79]` at 1280×720): stored
`x=0.2640625 y=0.5453125 w=0.053125 h=0.06171875`, Snout `[376, 491]` →
`0.29375 / 0.60234375`. Exact. Behavior on real annotations: `drink` / `lie`,
16 canonical points. `data.yaml`: `kpt_shape: [22, 3]`, real `flip_idx`,
`kpt_names`, `skeleton`. One training epoch (164/29 images) starts and writes
`best.pt`; auto-labeling on a DB copy yields 10 instances × 22 points.

## Audits (final)

| Round | Auditor | Verdict | Open |
|---|---|---|---|
| 1 | code | PASS WITH NOTES | 3 P2, all closed in fix 1 |
| 1 | security | FAIL | 2 P1, closed |
| 1 | visual | PASS WITH NOTES | 3 P2, pre-existing, deferred |
| 2 | code | FAIL | 1 P1 + 1 P2, closed in fix 2 |
| 2 | security | FAIL | 1 P1 + 4 P2, closed in fix 2 |
| 3 | code | PASS WITH NOTES | 4 P3 |
| 3 | security | PASS WITH NOTES | 1 pre-existing P2 |

Deferred (recorded for the next rounds):

- `_select_coco_files` compares candidate groups pairwise: 1200 tiny JSON files →
  ~102 s and ~449 MB peak (security-3). New code in this task, extreme archive.
- Skeleton mode paints one label per point: 10 pigs × 22 = 220 labels hide the
  skeleton (visual-1). Pre-existing renderer, now the first thing a 22-point
  schema shows.
- The schema-editor helper text still names the default 17-point schema
  (visual-1) — an i18n string, Phase 2 territory.
- The invisible `.box-delete` chip accepts clicks in dense clusters (visual-1),
  pre-existing.
- `test_coco_file_over_the_size_cap_is_never_decoded` pins only one of the two cap
  legs (code-3 P3); the property itself was measured.

## Commit

`4573c36` — 25 files. `README.md`, `app.py`, `docs/IMAGE-PIPELINE.md`,
`docs/adr/README.md`, `docs/adr/0022-dataset-import-keypoints.md`,
`js/changelog.js`, `js/main.js`,
`services/{behavior,cvat,display_image,export,file,train,zip_import}_service.py`,
`services/keypoint_aliases.py`, `services/keypoint_schema_service.py`, six new
test files, two adjusted ones.
`docs/agents/runs/**` is intentionally **not** committed (owner instruction).
