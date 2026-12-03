# audit-4 — import-pose-phase2 (Phase 2: schema-conflict UX), final code audit

- Round: 4 (verification of `fix-3.md` against `audit-3.md` and `security-3.md`; the
  visual verdict is a separate stage and is unchanged because no UI byte moved)
- Branch `feat/import-pose-datasets-p2`, base `6093f9f`, worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`
- Interpreter `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`,
  `$env:METRICS_AUTH='off'`
- Date: 2026-12-01. Read-only over product code: nothing staged, committed, stashed,
  reset or edited. No server started, restarted or stopped; `:8010` and `:8000` were
  never contacted. No `--write-baseline`. My probes ran from
  `%TEMP%\opencode\audit4_probe*.py` against isolated `DATA_ROOT`/`DB_PATH`; no repo
  file was written except this report.

## Verdict

`PASS WITH NOTES` — every finding `fix-3` claims to close is closed with numbers I
reproduced myself, the round-3 delta is exactly the four files it names, and it
introduced no regression in inspect, commit, the token store, the retention
budget, the UI bytes or the ratchet. One residual defect of the round-3 fix, the
same class as the one it closed: the commit-side extract handler still answers
`500` where the archive is merely malformed but the failure is not a deflate
error (`P2`). Two `P3` notes and one deferred `P3` follow. Nothing here fails an
acceptance bullet, loses data, weakens security or touches a ratchet.

## Tree-SHA256

`sha256:6e4bf3a52a3d272c4307193fe375f4bf1bdbc7025ddbedad8ad6cde9d409ca17`

`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`
— recomputed before my first check and again after my last one: identical, and
identical to the value the orchestrator handed me. So what I audited is what I was
given, and my run changed no product byte.

## Acceptance re-check

1. **Fresh project → `needs_confirmation=false`, schema created, no dialog.**
   **pass** — `test_inspect_fresh_project_needs_no_confirmation` green in the
   957-test run. My own probe: a 22-point COCO archive inspects
   `200 format=coco images=1 ann=1 points=22 policy=auto`, and `commit` answers
   `200 {"keypoints_imported": 22, "schema_points": 22, "schema_created": true,
   "orphan_keypoints": 0}`.
2. **17-point project + 22-point COCO → `true` with current/incoming/matching/
   added/removed/orphans.** **pass (backend)** / `not verifiable by code audit`
   (paint) — `test_inspect_conflict_reports_counts` green. The rendering of the
   dialog is `visual-auditor`'s; the UI bytes are the ones `visual-audit-2` ruled
   on (hashes below), so that verdict still stands.
3. **`keep` → boxes only, existing keypoints untouched, skipped reported.**
   **pass** — `test_commit_keep_skips_nonmatching`,
   `test_annotator_cannot_replace_but_can_keep` green.
4. **`replace` → dataset schema, all points, old rows kept, backup file,
   `orphan_keypoints`, basename.** **pass** —
   `test_commit_replace_creates_orphans_and_backup` green.
5. **`cancel` → project unchanged, temp zip and token gone.** **pass** —
   `test_cancel_deletes_temp_zip`, `test_commit_and_cancel_claim_the_token_exactly_once`
   green; the archive is unlinked by `_claim_inspection` + `_unlink_inspection`
   (`routers/imports.py:486-488`).
6. **Token: foreign project/user, expired, unknown rejected; no replay.**
   **pass** — `test_commit_token_ttl_and_scope`,
   `test_cleanup_removes_expired_inspections`,
   `test_a_foreign_token_is_not_consumed_by_the_claim`,
   `test_claim_inspection_pops_under_the_lock`,
   `test_retention_budget_is_enforced_inside_the_insert_lock` green.
7. **Phase 1 COCO/YOLO-pose imports still import as before.** **pass** — the
   full suite below (`957 passed, 1 skipped`) and the 16-file targeted run
   (`301 passed`) include `test_import_coco_keypoints`, `test_import_yolo_pose`,
   `test_import_schema_permission`, `test_import_cancel`,
   `test_import_cancel_409`, `test_smart_import`, `test_zip_bomb`,
   `test_cvat_real`, `test_keypoint_schema_service`. Independently: a normal
   22-point COCO zip and a canonical YOLO zip (`images/` + `labels/` +
   `data.yaml`) both inspect `200` with the expected counts (probes below).
8. **Legacy `POST /api/projects/{id}/import` still works with `auto`.**
   **pass** — `test_legacy_import_still_auto` green; `app.py`'s delegate forwards
   `schema_policy=None` → `"auto"` for every legacy call site.
9. **Browser matrix (1280/1440/1920, light/dark, RU/EN, keyboard,
   reduced-motion).** `not verifiable by code audit` — owned by `visual-auditor`;
   its round-2 verdict holds because the round-3 delta wrote no file under `js/`,
   `index.html`, `i18n.js`, `style.css` or `tests/js/` (SHA-256 equality below).

### Round-3 findings — closed / open

| Finding | State | Evidence I saw |
|---|---|---|
| security-3 `P1` name-level file/dir check O(depth²); 60 000-char member cost 5.44 s (1) / 22.66 s (5) | **closed** | member name **60 003 chars → `400 error.zipDangerousPath` in 0.24 s**, 60 002 / 60 004 → **0.03 s**, five deep names → **0.03 s**; `IMPORT_DIR` delta empty on every refusal. The cap is applied before `..` split and before the prefix walk (`services/zip_import_service.py:1284-1290`), and the walk is now `posixpath.dirname` per ancestor (`:1311-1316`), bounded because the name is |
| security-3 `P2` one 0-byte `.txt` re-enabled the per-image placeholder flood (13.0 s) | **closed** | 1 txt + 9 999 images → **`200 yolo images=9999` in 0.12 s**; the extractor call on the same archive reports `images = 9999 files_written = ['labels/only.txt']` — no placeholder at all there. Rule is one stub for the first image of a directory that ships a `.txt` (`:1321-1345`) |
| security-3 reliability `P2` member cap counted directories, `commit` counts files (10 002-member legit archive refused) | **closed** | 10 000 files + `images/` + `labels/` (10 002 members) → **`200 images_only` 0.10 s**; 10 001 files + 2 dirs → **`413 error.zipTooManyFiles`**; `file_count` increments only for non-directory members (`:1298`). `_safe_extract_zip` on the same 10 000-file archive completes (`10.67 s`, unchanged legacy cost) |
| security-3 `P3` 429 left the caller's evicted archive *and* the refused upload on disk (audit-3 `P2`) | **closed** | own 2 000 B + foreign 3 000 B, ceiling monkeypatched to 3 440, new upload 441 B → **`429 error.rateLimitedImport`**, store `['cccc…']`, `own_file=False refused_file=False foreign_file=True`; the decision is taken inside the lock and the unlinks happen outside it, before `raise` (`routers/imports.py:163-200`) |
| security-3 `P3` corrupt *image* payload turned `commit` into a 500 | **closed for `zlib.error` only — residual below** | corrupt `photo.png`: inspect `200 coco`, commit **`400 error.invalidZip` in 0.02 s**, token consumed, `IMPORT_DIR` unchanged. A corrupt `ann.json` → inspect `400 error.invalidZip` naming the member |
| audit-3 `P2` orphaned own archives on the 429 path | **closed** | same probe as the row above (it is one defect) |
| audit-3 `P3` ADR-0023 record shape omitted `bytes` | **closed** | `docs/adr/0023-import-schema-conflict-ux.md:58-68` lists `{path, project_id, user_id, created_at, format, bytes}` and explains `bytes`; `:45-49` documents `MAX_ARCHIVE_MEMBERS` 50 000, `MAX_INSPECTION_NAME_CHARS` 512 and "files only" against `MAX_EXTRACTED_FILES`; `:97-100` documents the unlink-before-raise; `:238-250` the placeholder rule |
| audit-3 `P3` the directory regression test pinned only the over-cap path | **closed** | `tests/test_import_inspect_phase2.py:882` `test_inspect_admits_a_directory_only_archive_under_the_member_ceiling` (20 000 dirs → `200`, `< 2.0 s`); the over-cap test (`:845`) keeps identical assertions and moved to `MAX_ARCHIVE_MEMBERS + 1` |
| audit-3 `P3` 4 GiB budget shared but not evictable across users | **open, accepted** | unchanged by design; `_retention_refused()` documents the trade |

## Findings

`P2` — `services/zip_import_service.py:1593` — the `commit`-side extract handler
catches `(zipfile.BadZipFile, zlib.error)` only, so a malformed archive whose
failure is neither still answers **500** where `inspect` answered **200**. Two
shapes I reproduced against a `raise_server_exceptions=False` client:

```
photo.png member, compression method 99   raw read: NotImplementedError ("That compression method is not supported")
                                          inspect: 200 coco   commit: 500 {"detail":"Внутренняя ошибка. Код для поддержки: ccf3199d"}
photo.png member, encryption flag set     raw read: RuntimeError ("File 'photo.png' is encrypted, password required for extraction")
                                          inspect: 200 coco   commit: 500 {"detail":"Внутренняя ошибка. Код для поддержки: 47e4876f"}
```

Why it matters: this is *the same* class of defect as the `security-3` `P3` this
round closed — `inspect` never reads image bytes, so damage in an image member
only surfaces in `_safe_extract_zip`; `NotImplementedError` is a `RuntimeError`
subclass and `security-3`'s recommended fix was literally "catch
`(zlib.error, RuntimeError)` next to `BadZipFile`". Only `zlib.error` was added.
No data loss and no leftovers (token consumed, archive and scratch dir removed —
`routers/imports.py:470-474`, `zip_import_service.py:1588`+`finally`), no new
server surface, but an authenticated `annotation.write` caller gets "the server
broke" for a merely malformed upload, and the operator gets a traceback in the
log instead of one warning line. Grading matches audit-2 / security-3, which
rated the analogous corrupt-deflate 500 as `P2`/`P3`.

A correct fix is one tuple: `except (zipfile.BadZipFile, zlib.error, RuntimeError)`
at `:1593` (covers `NotImplementedError` and the encrypted-member error), plus one
test that patches a member's compression method to 99 and asserts `commit` → 400
`error.invalidZip`. `OSError` (long path, `ENOSPC`) is the same gap but is
pre-existing at base and unreachable through the new flow — see the notes.

`P3` — `services/zip_import_service.py:1284-1290` — a too-long member name is
refused with `error.zipDangerousPath`, whose RU/EN text is "Unsafe path in
archive: {name}" / «Опасный путь в архиве». A legitimate user whose producer
wrote a 600-character path is told their archive contains a dangerous path, not
that a name is too long, and the response body carries up to 512 characters of
that name (`os.path.basename(name)[:512]`). Why it matters: a misleading remedy —
the user cannot tell what to shorten, and "dangerous" reads as a security
rejection of their file. A correct fix: a dedicated `error.importNameTooLong`
(RU + EN) that states the 512-character limit, reusing the existing truncation.
Not a security issue: the value reaches the DOM through the translated
`detailText()` path, never `innerHTML`.

`P3` — `services/zip_import_service.py:1293-1297`, `:1204-1377` — the round-3
member ceiling makes `inspect` admit an archive of up to 50 000 directory
members (measured: **50 000 dirs → `200` in 0.36 s**), and the `commit` that
follows hands it to the unchanged legacy extractor, which does `realpath` +
`makedirs` per member: **`_safe_extract_zip` on 20 000 dirs = 19.97 s**, **50 000
dirs = 43.62 s** (1.7 / 4.4 MB uploads). Why it matters: before round 3 the
10 000-member cap refused that archive at `inspect`; now the new route accepts it
and the cost lands in a sync worker at commit. It is not a new hole — the legacy
`POST /api/projects/{id}/import` always admitted it with the same extractor, the
rate limiter is 5/600 s and the caller must hold `annotation.write` — so this is
reported, not a blocker. A later fix belongs to the legacy extractor (skip empty
directories, or create parents only for files), not to this brief.

`P3` (open, deferred by `fix-3`) — `services/zip_import_service.py:1262` — the
warning line prints the attacker-chosen member name unescaped
(`inspect: cannot extract %s: %s`), so a name containing CRLF forges log lines;
same pattern as the legacy `skip non-regular file in zip`. I saw a 512-character
name reach the log verbatim in my probe. Log-forging hygiene only, no injection
into a UI.

## Checks I ran

All from the worktree root, `$py = C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`,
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
   (nothing staged; HEAD is still 6093f9f)
git diff --stat -> 13 files changed, 1055 insertions(+), 151 deletions(-)

round-3 delta, by mtime (files > 23:00, caches excluded):
  23:09:04 services/zip_import_service.py
  23:09:18 routers/imports.py
  23:11:48 tests/test_import_inspect_phase2.py
  23:13:45 docs/adr/0023-import-schema-conflict-ux.md
  -> no js/**, index.html, i18n.js, style.css or tests/js file (the newest UI
     mtime is js/main.js 21:52:14, before the fix session)

Get-FileHash of the eight UI files vs journal.md's visual-verdict list:
  index.html                      6f9c5918…4696204   identical
  js/ui.js                        0a324361…d7c8a87  identical
  js/main.js                      4eb4cc66…08d99c772 identical
  i18n.js                         83b3597e…80a8db120f8 identical
  js/changelog.js                 3ba655f2…948e194d51ec identical
  js/features/import-dataset.js   b7826720…6fbfd6ea identical
  style.css                       fe44bb6a…e221bc47ab identical
  tests/js/dialog-choice.test.mjs 3092613e…62955bd96f identical
```

```
$py -m pytest -q -m "not slow and not ml"
-> 957 passed, 1 skipped in 120.34s (0:02:00)
   SKIPPED tests\test_imports.py:76: symlink not supported
   (fix-3 claimed 957/1; confirmed)

$py -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py
    tests/test_import_schema_permission.py tests/test_import_coco_keypoints.py
    tests/test_import_yolo_pose.py tests/test_import_cancel.py tests/test_import_cancel_409.py
    tests/test_smart_import.py tests/test_zip_bomb.py tests/test_cvat_real.py
    tests/test_i18n_contract.py tests/test_i18n_completeness.py tests/test_ui_rules.py
    tests/test_design_tokens.py tests/test_shell_contract.py tests/test_shell_release_contract.py
-> 301 passed in 31.49s

$py -m pytest -q tests/test_zip_bomb.py
-> 8 passed in 22.03s          (failed_images behaviour unchanged)

$py -m pytest -q --collect-only tests/test_import_inspect_phase2.py
-> 39 tests collected in 0.91s (31 in audit-3, +8, none skipped/xfail)

$py -m ruff check .
-> All checks passed!                                          exit=0

$py -m mypy app.py services/ routers/ --ignore-missing-imports | $py -m mypy_baseline filter
-> Found 93 errors in 14 files (checked 68 source files)
   total errors: fixed 0, new 0, unresolved 93               exit=0
   (identical to preflight; nothing new in routers/imports.py or the touched services)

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
   -> every counter at preflight; main_js_lines 11815 (< 11 933 hard max)

$py scripts/check_i18n.py
-> OK: no new untranslated strings (legacy baseline: 0).       exit=0
$py scripts/check_agent_roster.py
-> agent roster: clean (8 agents, 7 subagents)                 exit=0

node ...\pig_dataset_builder\node_modules\typescript\bin\tsc -p tsconfig.features.json
-> (no output)                                                 exit=0
node --test "tests/js/*.test.mjs"
-> tests 192 / pass 191 / fail 1
   the only failure: release-contract.test.mjs:43 "changelog marks V16.1.0 current,
   version.py says V16.0.0" — pre-existing at 6093f9f (`git show 6093f9f:version.py`
   -> V16.0.0; the `V16.1.0 current: true` line is unchanged context in
   `git diff js/changelog.js`, which only appends one RU and one EN Phase 2 line)

git status --short models.py config.py version.py package.json requirements.txt
    requirements.lock docs/design -> (empty)
git diff | Select-String "^\+.*\bprint\(" -> (nothing)
Select-String routers/imports.py services/zip_import_service.py
    tests/test_import_inspect_phase2.py -Pattern "^\s*print\(" -> (nothing)
scripts/*baseline.json mtime 20:14:16 -> untouched (no --write-baseline)
git diff app.py -> no _MIGRATIONS change; one include_router, one lifespan cleanup
```

Independent probes (`%TEMP%\opencode\audit4_probe*.py`, `TestClient`, isolated
`DATA_ROOT`/`DB_PATH`, no repo file written; every refusal followed by an
`IMPORT_DIR` set-difference):

```
name 60003 chars                  -> 400 error.zipDangerousPath  0.24s
name 60002 chars (the test's)     -> 400 error.zipDangerousPath  0.03s
name 60004 chars                  -> 400 error.zipDangerousPath  0.03s
five deep names (60 002 each)     -> 400 error.zipDangerousPath  0.03s  delta=[]
name 513 chars                    -> 400 error.zipDangerousPath  0.03s
name 512 chars                    -> 200 images_only            0.04s
512-char name, .json member       -> 400 error.invalidZip        0.03s  (OSError at makedirs; the cap admits it)
legit COCO 22 points              -> 200 coco images=1 ann=1 points=22  0.05s
canonical YOLO images/+labels/    -> 200 yolo images=2 ann=2 points=2   0.04s
YOLO + explicit dir entries       -> 200 yolo images=1 ann=1            0.04s
flat YOLO (root a.jpg + a.txt)    -> 200 images_only (same as the legacy route, see notes)
1 txt + 9999 images               -> 200 yolo images=9999 ann=0         0.12s
   extractor on the same archive  -> images=9999, files_written=['labels/only.txt']
10000 pure images                 -> 200 images_only images=10000        0.11s
10000 files + 2 dirs (10002)      -> 200 images_only                    0.10s
10001 files + 2 dirs              -> 413 error.zipTooManyFiles          0.10s
20000 dirs                        -> 200 images_only                    0.13s
50000 dirs (at ceiling)           -> 200 images_only                    0.36s
50001 dirs                        -> 413 error.zipTooManyFiles          0.29s
50001 dirs depth-4                -> 413 error.zipTooManyFiles          0.23s
retention: own 2000 + foreign 3000, ceiling 3440, new 441
   -> 429 error.rateLimitedImport; store ['cccc…']; own_file=False
      refused_file=False foreign_file=True
corrupt photo.png: inspect 200 / commit 400 error.invalidZip 0.02s; token left False
corrupt ann.json:  inspect 400 error.invalidZip (member named)
legit COCO commit: 200 {keypoints_imported 22, schema_points 22, schema_created True,
                       orphan_keypoints 0}; token left False
method-99 photo.png / encrypted photo.png: inspect 200 / commit 500   (Finding 1)
300-char .json path: inspect 400 error.invalidZip; legacy import 500  (pre-existing)
_safe_extract_zip: 20000 dirs 19.97s; 50000 dirs 43.62s; 10000 files + 2 dirs 10.67s
```

`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`
→ `sha256:6e4bf3a52a3d272c4307193fe375f4bf1bdbc7025ddbedad8ad6cde9d409ca17`
(re-run after every check: unchanged).

### Are the new tests real?

Eight tests were added in round 3 (`39 collected`, none skipped/xfail). Checked
against the documented and measured pre-fix behaviour, they fail on it:

- `test_inspect_rejects_an_over_long_member_name` (`:953`) — pre-fix code had no
  cap and walked `"/".join(parts[:depth])`, answering `200` after ~4–5 s; the
  test asserts `400` **and** `< 0.5 s`, so both assertions fail pre-fix.
  Deterministic (status) plus a 10× timing margin.
- `test_image_placeholders_are_one_per_label_directory` (`:932`) — asserts the
  exact written set `{"labelled/a.jpg", "labelled/a.txt"}`; the old rule wrote a
  stub for every image, so the set assertion fails pre-fix. Fully deterministic.
- `test_inspect_admits_a_directory_only_archive_under_the_member_ceiling` (`:882`)
  and `test_inspect_admits_the_file_cap_with_directory_entries` (`:1045`) — both
  assert `200` where the pre-fix code answered `413`. Deterministic.
- `test_retention_refusal_unlinks_the_evicted_and_refused_archives` (`:1400`) —
  asserts both caller files are gone; pre-fix both survived. Deterministic.
- `test_commit_rejects_a_corrupt_image_payload` (`:1108`) — pre-fix `commit`
  answered `500`; it asserts `400 error.invalidZip` and that the token was
  consumed. Deterministic. (It also asserts the raw read raises, so it pins the
  handler and not the container check.)
- `test_a_single_txt_does_not_re_enable_the_placeholder_flood` (`:999`) — pure
  timing (`< 3.0 s` against a measured 13.0 s), the weakest of the eight, but a
  real detector.
- `test_inspect_refuses_a_directory_only_archive` (`:845`) was **updated, not
  weakened**: same assertions (`413 error.zipTooManyFiles`, the reported
  `params.max_files`, a runtime bound, `IMPORT_DIR` unchanged), only the probe
  size moved to `MAX_ARCHIVE_MEMBERS + 1`, which is now the ceiling that refuses
  a directory flood.
- `tests/test_shell_contract.py` grows `PHASE6_ID_COUNT` 536 → 537 with a comment
  naming the owner decision and its date — the form `AGENTS.md` requires for a
  contract-test change.

## Notes for the owner

1. The `P2` above is one tuple (`RuntimeError`) plus one test; nothing blocks the
   commit if you accept it as a follow-up, and it is the only real defect left.
2. A 512-character name is admitted by the cap but cannot be materialised on
   Windows (`MAX_PATH` 260): `inspect` answers a clean `400 error.invalidZip`,
   while the legacy route answers `500` for the same archive — pre-existing at
   base, unreachable through the new flow, and fixed by the same `OSError` catch
   if you ever touch that handler.
3. A *flat* YOLO layout (labels next to images, no `labels/` directory) is
   reported as `images_only` by `detect_format` — unchanged code, and the legacy
   import answers `images_only` + 0 keypoints for the same archive, so `inspect`
   and `commit` agree; real YOLO datasets ship `labels/`.
4. `MAX_EXTRACTED_FILES` now counts files only, so a 10 000-file archive with
   explicit directory entries inspects (0.10 s) exactly as `commit` accepts it —
   the count text in the 413 now matches what it counts.
5. The deferred log-forging line (member names unescaped in
   `inspect: cannot extract %s`) is still open and still `P3`; the 4 GiB shared
   budget is still the documented, accepted trade.
