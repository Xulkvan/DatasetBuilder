# audit-3 — import-pose-phase2 (Phase 2: schema-conflict UX), final code audit

- Round: 3 (verification of `fix-2.md` / `security-2.md` findings; visual audit is a
  separate stage)
- Branch: `feat/import-pose-datasets-p2`, base `6093f9f`, worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`
- Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- Date: 2026-12-01. Nothing staged, committed, stashed or reset. No server started,
  restarted or stopped; `:8010` and `:8000` never contacted. No `--write-baseline`.
  Product code was read only; my probes ran from `%TEMP%` against an isolated
  `DATA_ROOT`/`DB_PATH`.

## Verdict

`PASS WITH NOTES` — every round-2 finding (`security-2` `P1` + 2 × `P2` + 4 × `P3`,
`audit-2` `P2`) is closed with evidence I reproduced myself, and the fix introduced
no regression in the import, the token store or the UI. One new, narrow defect in
the round-2 code (a `P2`: the archives `_store_inspection` has already evicted are
not unlinked when the insert is then refused with 429) plus three `P3` notes.
Nothing here fails an acceptance bullet, loses data, weakens security or touches a
ratchet.

## Tree-SHA256

`sha256:68893d48b9980fadf628b2fde2b5a293b62d97e21c0a5235fc32fc1813892066`

Recomputed with
`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`
after all my checks: identical to the orchestrator's pre-audit value, so what I
audited is what I was handed and my run changed no product byte.

## Acceptance re-check

1. **Fresh project → `needs_confirmation=false`, schema created, no dialog.**
   **pass** — `test_inspect_fresh_project_needs_no_confirmation` green (293-test run
   below); my own probe against a fresh project: `200 format=coco images=1 ann=1
   points=22 needs_confirmation=False 0.04s`.
2. **17-point project + 22-point COCO → `true` with all counts.**
   **pass (backend)** / `not verifiable by code audit` (paint) —
   `test_inspect_conflict_reports_counts` green; `buildSchemaChoice`
   (`js/features/import-dataset.js:331-383`) is byte-identical to the build the
   `visual-audit-2` verdict covers (UI hashes below). The rendered dialog is
   `visual-auditor`'s.
3. **`keep` → boxes only, existing keypoints untouched, skipped reported.**
   **pass** — `test_commit_keep_skips_nonmatching` (`keypoints_imported 0`,
   `keypoints_skipped_schema 22`, schema names unchanged),
   `test_annotator_cannot_replace_but_can_keep`.
4. **`replace` → dataset schema, all points, old rows kept, backup file,
   `orphan_keypoints`, basename.**
   **pass** — `test_commit_replace_creates_orphans_and_backup` asserts the file in
   `BACKUP_DIR`, the surviving `old_a`/`old_b` rows and `orphan_keypoints == 2`.
5. **`cancel` → project unchanged, token and zip gone.**
   **pass** — `test_cancel_deletes_temp_zip` (0 images, 0 annotations, schema
   `None`, zip absent) and `test_commit_and_cancel_claim_the_token_exactly_once`.
6. **Token: foreign project/user, expired, unknown rejected; no replay.**
   **pass** — `test_commit_token_ttl_and_scope`,
   `test_cleanup_removes_expired_inspections`,
   `test_a_foreign_token_is_not_consumed_by_the_claim`,
   `test_claim_inspection_pops_under_the_lock`; all green.
7. **Phase 1 COCO/YOLO-pose imports still import as before.**
   **pass** — the 16-file run below (`293 passed`) includes
   `test_import_coco_keypoints`, `test_import_yolo_pose`,
   `test_import_schema_permission`, `test_import_cancel`,
   `test_import_cancel_409`, `test_smart_import`, `test_zip_bomb`,
   `test_cvat_real`, `test_keypoint_schema_service`. Independently: a normal
   22-point COCO zip and a normal YOLO zip (images + labels + `data.yaml`) both
   answer `200` with the expected counts (probes below).
8. **Legacy `POST /api/projects/{id}/import` still works with `auto`.**
   **pass** — `test_legacy_import_still_auto` (both `auto` branches) green in the
   module run; every legacy call site in `app.py` (`:2170`, `:2199`, `:2297`,
   `:2309`, `:2398`, `:2491`) omits `schema_policy`, so the service defaults to
   `None` → `"auto"`.
9. **Browser matrix (1280/1440/1920, light/dark, RU/EN, keyboard,
   reduced-motion).** `not verifiable by code audit` — owned by `visual-auditor`;
   its round-2 verdict stands unchanged because **no UI byte moved in round 2**
   (SHA-256 equality with the journal's visual-verdict list, below).

### Round-2 findings — closed / open

| Finding | State | Evidence I saw |
|---|---|---|
| security-2 `P1` directory entries unbounded (20 k → 25 s, depth-4 → 119 s) | **closed** | 20 000 flat dirs → `413 error.zipTooManyFiles` in **0.23 s**; depth-4 → `413` in **0.10 s**, `IMPORT_DIR` delta `[]` (own probe); pass 1 = name/count pass with **0** `makedirs`/`open` and 1 `realpath` for 9 999 dir members (syscall counter) |
| security-2 `P2` placeholder flood (10 k `.jpg` → 15 s) | **closed** | 10 000 zero-byte `img/N.jpg` → `200 images_only images=10000` in **0.11 s**, `IMPORT_DIR` delta `[]`; 5 000 image entries → 0 `makedirs`, 0 `open`, 1 `realpath` |
| security-2 `P3` cross-user eviction | **closed** | `_store_inspection` evicts only `user_id == caller`; foreign entry + near-full budget → `429 error.rateLimitedImport`, foreign token and file intact, nothing left behind |
| security-2 `P3` check-then-insert race | **closed** | budget + eviction + insert inside one `_INSPECTIONS_LOCK` section, size from the recorded `bytes`; `test_retention_budget_is_enforced_inside_the_insert_lock` (2 threads, cap 1 → 1 live) passes, 3/3 repeats stable |
| security-2 `P3` `../evil.bin` blessed by inspect | **closed** | `_inspection_escapes` runs for every member **before** the extension filter and before any syscall; `ann.json + ../evil.bin`, `a/../../evil.bin`, `..\evil.bin` → `400 error.zipDangerousPath` (test + my probe of the same shapes) |
| security-2 `P3` `OSError` → 400 with no log | **closed** | `400 error.invalidZip` plus exactly one line `inspect: cannot extract ann.json: PermissionError` — entry name and error **class** only, no message, no absolute path (captured in my probe) |
| audit-2 `P2` corrupt deflate → 500 | **closed** | raw read raises `zlib.error`; endpoint `400 error.invalidZip` in 0.04 s with `inspect: cannot extract ann.json: zlib.error`; ditto for a corrupt `manifest.json` (full-backup sniff path); `NotImplementedError` (unsupported compression method, a `RuntimeError` subclass) is also caught → `400` |
| audit-2 `P3` result counts without `formatNumber` | **open, accepted** | `js/features/import-dataset.js` unchanged (no `js/**` edit permitted this round); cosmetic, no acceptance bullet |

## Findings

`P2` — `routers/imports.py:155-186` — when `_store_inspection` refuses the insert
with 429, the caller archives it has **already evicted** stay on disk. The eviction
loop pops them from `IMPORT_INSPECTIONS` and appends them to `evicted`, but the
`for entry in evicted: _unlink_inspection(...)` runs after the `with
_INSPECTIONS_LOCK` block; the `raise _retention_refused()` happens *inside* it, so
the unlink is skipped and the zip becomes an orphan with no store entry. Why it
matters: those files are invisible to every code path that deletes archives
(`_drop_inspection`, `commit`, `cancel`), so they survive until the 24 h startup
cleanup — i.e. until the next process start — which is exactly the "tens of
gigabytes on the volume that holds the database" the retention budget exists to
prevent (ADR-0023 §2). Bound: at most the caller's own archives
(`MAX_LIVE_INSPECTIONS_PER_USER ≤ 2`, each ≤ `MAX_IMPORT_BYTES`), and only when the
shared 4 GiB budget is within one archive of full, so it is small in practice. Not
a regression from round 1 (`_enforce_retention` unlinked inside its loop), so it is
**new in this round**. A correct fix: move the unlink into a `finally` around the
lock body, or unlink each victim before `raise`. Evidence (probe, store seeded
directly): `before: store=['aaaa…','cccc…'] own file=True` →
`refused -> 429 error.rateLimitedImport` → `after: store=['cccc…']` /
`own archive file still on disk = True`. No test covers this shape:
`test_retention_refuses_to_evict_another_users_archive` has no own entry, so
nothing is evicted before the refusal.

`P3` — `docs/adr/0023-import-schema-conflict-ux.md:52-53` — the store record is
documented as `{path, project_id, user_id, created_at, format}`; the code now
stores a sixth key `"bytes"` (`routers/imports.py:174-181`) and the router docstring
(`:81-87`) does list it. Why it matters: §2 is the document an operator reads to
reason about the budget, and the key the budget is computed from is missing from
the record shape (the budget paragraph at `:82` does mention it, so the gap is
one line). Fix: add `bytes` to the shape on line 53. Evidence: ADR text vs
`_store_inspection`'s insert dict.

`P3` — `tests/test_import_inspect_phase2.py:845` — the directory regression test
only pins the over-cap path. Both shapes it builds have 20 000 members, which
`len(members) > max_files` (`services/zip_import_service.py:1249`) refuses in pass 1
before pass 2 runs, so the test would still pass if pass 2 went back to
`realpath` + `makedirs` per directory for a sub-cap archive (≤ 10 000 members,
which pass 1 admits). Why it matters: the "no syscall per directory member" property
is the half of the fix that keeps a 10 000-dir archive from costing ~15 s, and it is
unpinned. Fix: add one case with ~9 000 dir members asserting `200` and
`elapsed < 1.0 s` (today: `200` in **0.30 s**, `makedirs: 0`, `open: 0`,
`realpath: 1`). Evidence: my syscall counter + the measurements above.

`P3` — `routers/imports.py:139-186` — the 4 GiB ceiling is now shared but not
evictable across users, so one caller can park the whole budget and every other
caller's `inspect` answers `429 error.rateLimitedImport` for up to an hour
(`MAX_LIVE_INSPECTIONS_PER_USER` lets that caller renew indefinitely). This is the
instructed trade (`security-2` P3: nobody's archive may be destroyed), it costs the
attacker ~4 GiB of real uploads, denies only the import feature and loses no data —
so: report, do not change now. If it ever matters, a per-user share of the byte
budget is the knob. Evidence: code read; reproduced the refusal direction in my
probe (foreign entry + near-full budget → 429, nothing inserted).

## Checks I ran

All from the worktree root. `$py = C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`,
`$env:METRICS_AUTH='off'`.

```
git status --short
-> M app.py, docs/adr/README.md, i18n.js, index.html, js/changelog.js, js/main.js,
     js/ui.js, services/keypoint_schema_service.py, services/route_permissions.py,
     services/zip_import_service.py, style.css, tests/test_keypoint_schema_service.py,
     tests/test_shell_contract.py
   ?? docs/adr/0023-import-schema-conflict-ux.md, docs/agents/runs/2026-12-01-import-pose-phase2/,
      js/features/import-dataset.js, routers/imports.py, tests/js/dialog-choice.test.mjs,
      tests/test_import_inspect_phase2.py
git diff --stat -> 13 files, 1008 insertions(+), 150 deletions(-)
```

`js/**`, `i18n.js`, `index.html`, `style.css`, `tests/js/**` are in the diff only
because the *frontend half* of the feature is uncommitted, not because of round 2.
Round-2 delta, by method:

```
files with mtime > 22:25 (fix-2 session started 22:29), caches excluded:
  22:29:09 routers/imports.py
  22:34:27 docs/adr/0023-import-schema-conflict-ux.md
  22:34:41 services/zip_import_service.py
  22:38:18 tests/test_import_inspect_phase2.py
  -> no js/**, index.html, i18n.js, style.css or tests/js file

Get-FileHash of the eight UI files vs journal.md's visual-verdict list:
  index.html                        6f9c5918…4696204   identical
  js/ui.js                          0a324361…d7c8a87   identical
  js/main.js                        4eb4cc66…08d99c772 identical
  i18n.js                           83b3597e…80a8db120f8 identical
  js/changelog.js                   3ba655f2…948e194d51ec identical
  js/features/import-dataset.js     b7826720…6fbfd6ea identical
  style.css                         fe44bb6a…e221bc47ab identical
  tests/js/dialog-choice.test.mjs   3092613e…62955bd96f identical
```

```
$py -m pytest -q -m "not slow and not ml"
-> 949 passed, 1 skipped in 112.78s (0:01:52)
   SKIPPED tests\test_imports.py:76: symlink not supported
   (fix-2 claimed 949/1; confirmed)

$py -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py
    tests/test_import_schema_permission.py tests/test_import_coco_keypoints.py
    tests/test_import_yolo_pose.py tests/test_import_cancel.py tests/test_import_cancel_409.py
    tests/test_smart_import.py tests/test_zip_bomb.py tests/test_cvat_real.py
    tests/test_i18n_contract.py tests/test_i18n_completeness.py tests/test_ui_rules.py
    tests/test_design_tokens.py tests/test_shell_contract.py tests/test_shell_release_contract.py
-> 293 passed in 29.55s            (285 in audit-2 + the 8 new tests)

$py -m pytest -q --collect-only tests/test_import_inspect_phase2.py
-> 31 tests collected in 0.81s     (23 in audit-2, +8, none skipped/xfail)

$py -m pytest -q tests/test_import_inspect_phase2.py -k "insert_lock or another_users
    or directory_only or corrupt_deflate or parent_escape or placeholder"   (three runs)
-> 7 passed, 24 deselected in 8.50s / 6.53s / 6.02s   (threaded test stable 3/3)

$py -m ruff check .
-> All checks passed!                                         exit=0

$py -m mypy app.py services/ routers/ --ignore-missing-imports | mypy_baseline filter
-> Found 93 errors in 14 files (checked 68 source files)
   total errors: fixed 0, new 0, unresolved 93               exit=0
   (identical to preflight; nothing in routers/imports.py or the touched services)

$py scripts/check_ui_rules.py
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491
OK: no UI debt regression.                                     exit=0
   -> every counter at preflight; main_js_lines 11815 (< 11933 hard max)

$py scripts/check_i18n.py
-> OK: no new untranslated strings (legacy baseline: 0).        exit=0
$py scripts/check_agent_roster.py
-> agent roster: clean (8 agents, 7 subagents)                  exit=0

node C:\...\pig_dataset_builder\node_modules\typescript\bin\tsc -p tsconfig.features.json
-> (no output)                                                  exit=0
node --test "tests/js/*.test.mjs"
-> tests 192 / pass 191 / fail 1
   the only failure: release-contract.test.mjs:43 "changelog marks V16.1.0 current,
   version.py says V16.0.0" — pre-existing at 6093f9f
   (`git show 6093f9f:version.py` -> V16.0.0; the `V16.1.0 current: true` line is
   unchanged context in `git diff js/changelog.js`; the diff only appends the
   Phase 2 line, RU + EN)
node --test "tests/js/dialog-choice.test.mjs"
-> tests 9 / pass 9 / fail 0

git status --short | Select-String baseline -> (nothing)
scripts/*baseline.json mtime 20:14:16 -> untouched (no --write-baseline)
git diff | Select-String "^\+.*\bprint\(" -> (nothing)
git status --short models.py config.py version.py package.json requirements.txt
    requirements.lock js/keyboard.js docs/design -> (empty)
```

Independent probes (my own script, `%TEMP%`, isolated `DATA_ROOT`/`DB_PATH`, no repo
file written):

```
dirs x20000 flat        1817802 B -> 413 error.zipTooManyFiles  0.23s  IMPORT_DIR delta=[]
dirs x20000 depth-4     2057802 B -> 413 error.zipTooManyFiles  0.10s  IMPORT_DIR delta=[]
dirs x9900 (under cap)             -> 200 images=0             0.30s
dirs x10001 (cap+1)                -> 413 error.zipTooManyFiles 0.09s
9999 dirs + ann.json (=cap)        -> 200 format=coco           0.12s
images x10000            997802 B  -> 200 images_only images=10000  0.11s  delta=[]
2 photos                           -> 200 images_only images=2  0.03s
COCO 22-point, 1 image             -> 200 coco images=1 ann=1 points=22  0.04s
YOLO (images + labels + data.yaml) -> 200 yolo images=1 ann=1 names=['Snout','Neck'] 0.07s
YOLO + explicit dir entries         -> 200 yolo images=3 ann=3 names=['Snout','Neck']
corrupt deflate in ann.json        -> 400 error.invalidZip     0.04s
   log: 'inspect: cannot extract ann.json: zlib.error'
corrupt deflate in manifest.json   -> 400 error.invalidZip     0.03s
   log: 'inspect: cannot extract manifest.json: zlib.error'
compression method 99              -> 400 error.invalidZip     0.04s
   log: 'inspect: cannot extract ann.json: NotImplementedError'
OSError on the target path (probe) -> 400 error.invalidZip
   log: 'inspect: cannot extract ann.json: PermissionError'  (class only, no path)
retention, cross-user              -> 429 error.rateLimitedImport, foreign intact,
                                      file kept, nothing inserted
retention, own-only eviction       -> only caller entries evicted, foreign file kept,
                                      bytes recorded on the new entry = 10
syscall counter (_extract_inspection_files):
   9999 directory members        images=0     makedirs 0  open 0  realpath 1
   5000 pure image entries       images=5000  makedirs 0  open 0  realpath 1
   2 images + 1 .txt (YOLO-like) images=2     makedirs 3  open 3  realpath 4
```

`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`
→ `sha256:68893d48b9980fadf628b2fde2b5a293b62d97e21c0a5235fc32fc1813892066`
(re-run after writing this report: unchanged, see above).

## Notes for the owner

1. The `P2` above (orphaned own archives on the 429 refusal path) is the only real
   defect left and it needs two lines; nothing blocks the commit if you accept it as
   a follow-up.
2. `MAX_EXTRACTED_FILES` now counts directory entries too, so a legitimate YOLO
   archive of 5 000 images + 5 000 labels + one explicit `images/` member (10 001
   members) is refused `413`; 10 000 members exactly is admitted (measured). The
   boundary is documented in ADR-0023; the Mendeley-size datasets are far below it.
3. The 4 GiB retention ceiling is shared but not evictable across users: 4 GiB of
   uploads buys an hour of `429` for everyone else's `inspect` (the cost of never
   destroying another user's archive). Fine as designed; note it in release notes if
   you consider it an operator-visible knob.
4. The result pane still prints raw counts (`String(n)`, audit-2 `P3`) because the UI
   was frozen for round 2; it is a one-line `formatNumber` change whenever the UI is
   allowed to move again.
