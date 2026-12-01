# fix-3 — import-pose-phase2 (Phase 2: schema-conflict UX), round 3 (final)

- Round: 3 (fix for `security-3.md` `P1` + 2 × `P2`, `audit-3.md` `P2` + `P3`,
  `security-3.md` `P3`; all listed as mandatory by the owner)
- Branch: `feat/import-pose-datasets-p2`, base `6093f9f`, worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`
- Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- Date: 2026-12-01. Nothing committed, staged, stashed, pushed or reset. No
  server started, restarted or stopped (`:8010` and `:8000` never contacted). No
  `--write-baseline`, no test weakened, no contract loosened, no new i18n key.
- Backend-only round: no byte under `js/`, `index.html`, `i18n.js`, `style.css`
  or `tests/js/` was written (their mtimes are still 20:26–21:52; this session
  started 23:00), so the `visual-audit-2` verdict holds for the same UI bytes.
  Tree hash for the orchestrator:
  `sha256:6e4bf3a52a3d272c4307193fe375f4bf1bdbc7025ddbedad8ad6cde9d409ca17`
  (was `68893d48…` after round 2; the delta is the four files below plus this
  report, which the hash excludes).

## Status

done

## Findings closed

### `P1` — `services/zip_import_service.py:1092`, `:1284-1290`, `:1303-1316` — the name-conflict check was O(depth²) per member

Two changes, one per half of the finding:

- a member name longer than **`MAX_INSPECTION_NAME_CHARS = 512`** (`:1092`) is
  refused with 400 `error.zipDangerousPath` in pass 1 — after the NUL check,
  **before** the `..` split and before any prefix work — so a 60 002-character
  name never reaches either per-name pass. The answer carries only the last
  segment (`os.path.basename(name)[:512]`), so a 60 KB name does not echo 60 KB
  back in the error. The i18n key is reused; no new key was added.
- the file-vs-directory conflict check is now one set lookup per ancestor:
  `parent = posixpath.dirname(key)` / `while parent: … parent =
  posixpath.dirname(parent)` (`:1311-1316`), replacing
  `"/".join(parts[:depth])` for every depth. `posixpath` is imported at the top
  (`:5`). The per-name walk is bounded because the name is bounded.

Verified — probe (`TestClient`, isolated `DATA_ROOT`/`DB_PATH`, script in
`%TEMP%`, not in the repo):

```
deep name x1 (60 002 chars, 30 000 segments)  400 error.zipDangerousPath   0.14-0.18 s
deep name x5 (same member five times)         400 error.zipDangerousPath   0.03 s
name 513 chars                                400 error.zipDangerousPath   0.03 s
name 512 chars (at the cap)                   200 images_only              0.03 s
legit COCO (1 image, 2 points)                200 coco points=2            0.04 s
legit YOLO (images/ + labels/ + data.yaml)    200 yolo                     0.04 s
```

The auditor measured 3.67 s (orchestrator) / 5.44 s (security-3) for the single
deep name and 22.66 s for five; `IMPORT_DIR` delta is `[]` on every refusal.

Tests: `tests/test_import_inspect_phase2.py:953`
`test_inspect_rejects_an_over_long_member_name` — asserts the 60 002-character
name is 400 `error.zipDangerousPath` in `< 0.5 s`, that a 512-character name is
`200 images=1`, and that 513 characters is 400 again (the cap is a cap, not a
ban on long but sane names). `-k over_long` → 1 passed.

### `P2` — `services/zip_import_service.py:1318-1345` — one 0-byte `.txt` re-enabled the per-image placeholder flood

`text_dirs` is the set of directories that ship a `.txt` member; a placeholder is
written for the **first image in such a directory only** (`placeholder_dirs`
remembers the directory), and for none elsewhere. `has_text_member` is gone.
`_find_yolo_label_dirs` still sees what it needs: the `images/` + `labels/`
layout is found by the `labels` name and needs no placeholder at all, and a
directory that holds both `.txt` and images gets its one image stub. No image
byte is ever written; `image_count` still counts every image member, so
`images` and `images_only` are unchanged.

Verified:

```
1 txt + 9 999 images (997 808 B)     200 yolo images=9999   0.11-0.12 s   (was 13.00 s)
10 000 pure images                   200 images_only 10000  0.11 s
extractor on the 1-txt flood:        images=9999, files_written=1 -> ['labels/only.txt']
```

Tests: `:999` `test_a_single_txt_does_not_re_enable_the_placeholder_flood`
(200 `yolo`, `images == 9_999`, `annotations == 0`, `< 3.0 s`), `:932`
`test_image_placeholders_are_one_per_label_directory` (the extractor writes
exactly `labelled/a.jpg` + `labelled/a.txt`, the stub 0 bytes, nothing for the
second image, the `.png`, or the unlabelled directory), and `:1022`
`test_a_normal_yolo_archive_still_parses` (the canonical `images/` + `labels/`
archive still answers `yolo images=2 annotations=2` with the two declared
point names). `-k "single_txt or one_per_label or normal_yolo"` → 3 passed.

### `P2` — `services/zip_import_service.py:1097`, `:1270-1271`, `:1293-1301` — `inspect` counted directories as files, `commit` did not

`MAX_ARCHIVE_MEMBERS = 50_000` (`:1097`) is a new module constant checked
against `len(members)` — directories included — before the name walk, so a
directory flood is still refused up front (`_too_many_members`, `:1254`,
413 `error.zipTooManyFiles` with `params.max_files = 50 000`). Directory members
are then skipped and **only non-directory members** count against
`MAX_EXTRACTED_FILES`, which makes `inspect` agree with `_safe_extract_zip`
(`file_count` at `:121` there). The per-file 413 keeps `params.max_files` at the
file cap, so its text now matches what it counts.

Verified:

```
10 000 files + explicit images/ + labels/ (10 002 members)  200 images_only   0.10 s   (was 413)
10 001 files + 2 dirs                                       413 error.zipTooManyFiles
50 001 directory members (flat and depth-4)                 413 error.zipTooManyFiles  0.21-0.23 s
20 000 directory members (under the ceiling)                200 images_only   0.13 s
```

Tests: `:1045` `test_inspect_admits_the_file_cap_with_directory_entries`
(the audit's exact case → 200; one more file → 413) and `:882`
`test_inspect_admits_a_directory_only_archive_under_the_member_ceiling`
(20 000 directories admitted, `< 2.0 s`, `images == 0`).

`test_inspect_refuses_a_directory_only_archive` (`:845`) was **updated, not
weakened**: the assertions are identical (413 `error.zipTooManyFiles`, the
`params.max_files` the refusal reports, a runtime bound, `IMPORT_DIR` unchanged),
the probe size moved from 20 000 to `MAX_ARCHIVE_MEMBERS + 1` for both shapes
because that is now the ceiling that refuses a directory flood, and the 20 000
case is pinned separately as admitted-and-cheap.

### `P3` — `routers/imports.py:141-201` — a 429 left the caller's archives on disk (audit-3 `P2`)

The refusal no longer `raise`s inside `_INSPECTIONS_LOCK`: the decision sets
`refused = True` and the insert is skipped, then, outside the lock, every entry
in `evicted` is unlinked (it is already gone from the store, so nothing can reach
it) and the refused upload's own zip is unlinked before
`raise _retention_refused()` (`:194-200`). The eviction policy itself is
untouched — still own-oldest only, still the same priorities and log line.

Correction to the finding as written: the *just-written* zip was already removed
by the endpoint's `except BaseException` (`routers/imports.py:393-397`); what
actually leaked was the **evicted own archive** of the same request
`audit-3` `P2` describes. Both are unlinked now (the store's unlink is
idempotent with the endpoint's), so the fix covers the finding's text and its
evidence.

Verified:

```
own 2000 B + foreign 3000 B, ceiling 3440, new upload 441 B
  -> 429 error.rateLimitedImport
     store=['cccc…']  own_file=False  refused_file=False  foreign_file=True
```

Test: `tests/test_import_inspect_phase2.py:1400`
`test_retention_refusal_unlinks_the_evicted_and_refused_archives` (the audit's
numbers; asserts the 429, the store, the foreign file kept, and both caller
files gone). The existing endpoint-level
`test_retention_refuses_to_evict_another_users_archive` still passes unchanged.

### `P3` — `services/zip_import_service.py:1593` — a corrupt image payload turned `commit` into a 500

`_process_dataset_zip`'s extract block now catches `zlib.error` next to
`zipfile.BadZipFile` and answers 400 `error.invalidZip`. The zip-bomb behaviour is
untouched: the compression-ratio 400 and the file/byte caps 413 are raised before
any copy, and `test_zip_bomb.py` is green unchanged. The same handler also serves
the legacy `POST /api/projects/{id}/import`, which shares the service — the same
malformed archive now answers 400 there instead of 500.

Verified: `inspect` answers 200 for a zip whose `photo.png` payload is corrupt
(images are never read), `commit` then answers `400 error.invalidZip` in 0.02 s
(was `500 {"detail":"Внутренняя ошибка…"}`), and the token, the archive and the
scratch dir are all gone.

Test: `tests/test_import_inspect_phase2.py:1108`
`test_commit_rejects_a_corrupt_image_payload` — first asserts the raw read of
`photo.png` raises `zlib.error`/`BadZipFile` (so it covers the handler, not the
container check), then the 200 inspect + 400 commit, then that the token was
consumed. `-k corrupt_image` → 1 passed.

### `P3` — `docs/adr/0023-import-schema-conflict-ux.md:58-69`, `:44-51`, `:97-101`, `:238-250` — ADR-0023 drifted from the code

- §2 record shape is now `{path, project_id, user_id, created_at, format, bytes}`
  with `bytes` explained (the streamed upload size recorded at inspect time, the
  number the retention budget is computed from — a `stat` outside the lock was
  the race the earlier round closed).
- §2 retention paragraph states that the 429 refusal also unlinks the archives
  this call had already evicted, before raising.
- §1 documents the three new ceilings: `MAX_ARCHIVE_MEMBERS` (50 000, whole
  member list), `MAX_INSPECTION_NAME_CHARS` (512) and the rule that
  `MAX_EXTRACTED_FILES` counts file members only, as `commit` does; the
  placeholder rule is rewritten to "one stub for the first image in a directory
  that ships a `.txt` member, none elsewhere".
- Consequences: the "20 000 directories → 413" sentence is replaced by the new
  counting rule and the two new ceilings.

Evidence: the text now matches `routers/imports.py:184-191` and
`services/zip_import_service.py:1092-1097`, `:1265-1345`.

## Findings rejected

None — every listed finding reproduced and is closed. One factual correction is
recorded above (the refused upload was already unlinked; the real leak was the
evicted own archive) and the fix covers both.

Not changed, deliberately (outside this round's list):

- `security-3` "Notes" — the warning line prints the attacker-chosen member name
  unescaped (`inspect: cannot extract %s`); same pattern as the legacy
  `skip non-regular file in zip`. Log-forging hygiene, `P3` at most, not named by
  this round.
- `security-3` "Notes" — the 4 GiB ceiling is shared but not evictable across
  users; the instructed trade, needs an operator decision.
- `audit-3` `P3` — the result pane still prints `String(n)` (`formatNumber`); a
  `js/**` edit, and the UI must not move this round.

## Files changed

`services/zip_import_service.py` — `MAX_INSPECTION_NAME_CHARS` (512) and
`MAX_ARCHIVE_MEMBERS` (50 000); name-length refusal before the per-name passes;
linear `posixpath.dirname` prefix walk; file-only counting against
`MAX_EXTRACTED_FILES`; one placeholder per label directory; `zlib.error` → 400 on
the commit extract.
`routers/imports.py` — `_store_inspection` decides the refusal in the lock and
unlinks the evicted entries and the refused upload outside it before raising;
docstrings updated.
`tests/test_import_inspect_phase2.py` — 8 new tests; the directory-flood test
moved to the new ceiling with identical assertions.
`docs/adr/0023-import-schema-conflict-ux.md` — record shape incl. `bytes`, the
three ceilings, placeholder rule, retention-unlink on refusal.
`docs/agents/runs/2026-12-01-import-pose-phase2/fix-3.md` — this report.

No other path was written. `js/**`, `index.html`, `i18n.js`, `style.css`,
`tests/js/**`, `config.py`, `models.py`, `version.py`, `package.json`,
`requirements*`, `_MIGRATIONS` untouched.

## Verification

All from the worktree root, `$py = …\.venv\Scripts\python.exe`,
`$env:METRICS_AUTH='off'`.

```
$py -m pytest -q tests/test_import_inspect_phase2.py tests/test_zip_bomb.py
    tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py
→ 82 passed in 25.38s

$py -m pytest -q tests/test_import_inspect_phase2.py --collect-only
→ 39 tests collected in 0.81s          (31 before, +8 new, none skipped/xfail)

$py -m pytest -q -m "not slow and not ml"
→ 957 passed, 1 skipped in 102.03s (0:01:42)
  SKIPPED tests\test_imports.py:76: symlink not supported
  (was 949 + 1 after round 2: +8 new tests, no other change)

$py -m ruff check .
→ All checks passed!                                    exit=0

$py -m mypy app.py services/ routers/ --ignore-missing-imports | $py -m mypy_baseline filter
→ Found 93 errors in 14 files (checked 68 source files)
  total errors: fixed 0, new 0, unresolved 93           exit=0
  (identical to preflight; nothing new in routers/imports.py
   or services/zip_import_service.py)

$py scripts/check_ui_rules.py
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491
OK: no UI debt regression.                              exit=0
   → main_js_lines = 11815, unchanged; no --write-baseline

$py scripts/check_i18n.py
→ OK: no new untranslated strings (legacy baseline: 0).  exit=0

$py scripts/check_agent_roster.py
→ agent roster: clean (8 agents, 7 subagents)            exit=0

$py scripts/agent_tree_hash.py --exclude docs/agents/runs
    --exclude docs/import-pose-datasets-plan.md
→ sha256:6e4bf3a52a3d272c4307193fe375f4bf1bdbc7025ddbedad8ad6cde9d409ca17
```

Probe (`%TEMP%\opencode\fix3_probe.py`, `TestClient`, isolated
`DATA_ROOT`/`DB_PATH`, not in the repo; every line followed by an `IMPORT_DIR`
set-difference, which contains only the retained `_inspect_*.zip`):

```
deep name x1 (60 002 chars)                400 error.zipDangerousPath  0.14 s  delta=[]
deep name x5                               400 error.zipDangerousPath  0.03 s  delta=[]
name 513 chars                             400 error.zipDangerousPath  0.03 s  delta=[]
name 512 chars                             200 images_only             0.03 s
1 txt + 9 999 images                       200 yolo images=9999        0.12 s
10 000 pure images                         200 images_only 10000       0.11 s
10 000 files + 2 dirs (10 002 members)     200 images_only             0.10 s
50 001 directory members                   413 zipTooManyFiles         0.21 s  delta=[]
20 000 directory members                   200 images_only             0.13 s
legit COCO (1 image, 2 points)             200 coco points=2           0.04 s
legit YOLO (images/ + labels/)             200 yolo                    0.04 s
raw read of corrupt photo.png              raises zlib.error
corrupt image: inspect                     200 coco                    0.03 s
corrupt image: commit                      400 error.invalidZip        0.02 s
retention refusal (own evicted)            429 store=['cccc…']
    own_file=False refused_file=False foreign_file=True
extractor, 1-txt flood                     images=9999, files_written=1 ['labels/only.txt']
```

Not run: `node --test` / `tsc` (no JS byte changed, so the round-2 JS results
stand), browser/e2e (`:8010` is the orchestrator's), the real 2 GB acceptance
archive (orchestrator-owned).

## New risk introduced

The member ceiling changes what a directory-heavy archive may do: 20 000
directory entries are now admitted (200, 0.13 s) instead of refused 413, and a
name longer than 512 characters is refused for every extension — a legitimate
path that long does not exist on Windows (`MAX_PATH` 260), but a non-Windows
producer with exotic names would now get 400 `error.zipDangerousPath`; the 429
path also deletes the caller's evicted own archives instead of leaving them until
the 24 h sweep, which is the point of the fix and only ever removes files no
store entry references.
