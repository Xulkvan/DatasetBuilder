# fix-2 — import-pose-phase2 (Phase 2: schema-conflict UX), round 2 (final)

- Round: 2 (fix for `security-2.md` `P1` + `P2` + 4 × `P3`, `audit-2.md` `P2`;
  `visual-audit-2.md` had `P0/P1 = 0`, nothing to fix)
- Branch: `feat/import-pose-datasets-p2`, base `6093f9f`, worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`
- Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- Date: 2026-12-01. Nothing committed, staged, stashed, pushed or reset. No
  server started, restarted or stopped (`:8010` and `:8000` never contacted). No
  `--write-baseline`, no test weakened, no contract loosened.
- Backend-only round: no byte under `js/`, `index.html`, `i18n.js`, `style.css`
  or `tests/js/` was written by me (those files' mtimes are 20:26–21:52, my
  session started 22:29), so the `visual-audit-2` verdict holds for the same UI
  bytes. Tree hash for the orchestrator:
  `sha256:68893d48b9980fadf628b2fde2b5a293b62d97e21c0a5235fc32fc1813892066`
  (was `f6c66f6b…` before this round; the delta is the four backend/ADR files
  below).

## Status

done

## Findings closed

### `P1` — `services/zip_import_service.py:1193` (`:1246-1250`, `:1262-1266`, `:1296-1298`) — directory entries were unbounded work

`_extract_inspection_files` is now two passes and the first one makes **no
filesystem call**. It walks `archive.infolist()` and, for every member:

- cheap name checks (absolute path, drive letter, NUL) — unchanged keys;
- `_inspection_escapes(name)` (`:1142`): a `..` **path segment** refuses the
  archive with 400 `error.zipDangerousPath`, before the extension filter;
- one counter increment against `MAX_EXTRACTED_FILES` — **directories and
  ignored-extension entries included** — and a `len(members) > max_files` guard
  (`:1249`) that answers 413 `error.zipTooManyFiles` without touching the list.

Pass 2 (`:1282`) skips a directory member with `continue` via
`_inspection_is_dir` (`:1154`): no `realpath`, no `makedirs`. Parent directories
are created on demand by the entry that lands in them (`:1314`, `:1329`).

Measured on the platform of record (TestClient, isolated `DATA_ROOT`,
`MAX_EXTRACTED_FILES = 10 000`, `MAX_IMPORT_MB = 2048`; probe kept out of the
repo):

```
dirs x20000 flat      1 777 802 B -> 413 error.zipTooManyFiles  0.22 s  (was 200 in 25.04-33.98 s)
dirs x20000 depth-4   2 017 802 B -> 413 error.zipTooManyFiles  0.11 s  (was 200 in 119.25 s)
dirs x20000 + ann.json            -> 413 error.zipTooManyFiles  0.10 s  (was 200)
symlinks x20000                   -> 413 error.zipTooManyFiles  0.11 s  (was 200 in 0.97 s)
```

Regression test: `tests/test_import_inspect_phase2.py:845`
`test_inspect_refuses_a_directory_only_archive` builds both shapes, asserts 413
`error.zipTooManyFiles`, `IMPORT_DIR` unchanged, and `elapsed < 2.0 s` — a bound
the old 25 s / 119 s behaviour could not pass.
`python -m pytest -q tests/test_import_inspect_phase2.py -k directory_only` →
1 passed.

### `P3` — `services/zip_import_service.py:1262-1263` — an ignored `../evil.bin` was blessed by `inspect`

The `..` segment check moved into pass 1 and runs for every member **before** the
extension filter, so the archive `inspect` used to answer 200 for now answers 400
`error.zipDangerousPath`, i.e. the same verdict `commit` gives through
`_safe_extract_zip`. The realpath containment check stays as defence in depth for
every entry that actually reaches the disk (`:1309-1311`).

Probe: `ann.json + ../evil.bin -> 400 error.zipDangerousPath`,
`a/../../evil.bin -> 400`, `..\evil.bin -> 400`; `IMPORT_DIR` unchanged, nothing
created outside it. Test: `:942`
`test_inspect_rejects_a_parent_escape_whatever_the_extension`.
`python -m pytest -q tests/test_import_inspect_phase2.py -k parent_escape` →
1 passed.

### `P2` — `services/zip_import_service.py:1284-1306` — image placeholders cost 15 s for a 1 MB upload

Image entries are now materialised as 0-byte placeholders only when the archive
carries at least one `.txt` member (the YOLO-like layout, which is what
`_find_yolo_label_dirs` needs); `image_count` is still incremented for every
image entry, whatever the branch, so `images` and `detect_format`'s
`images_only` answer are unchanged. A pure image archive therefore costs a
counter, not one `realpath` + `makedirs` + `open` per entry.

Measured: `image placeholders x10000 997 802 B -> 200 in 0.16 s` (was 200 in
15.08 s). `photo archive (2 jpg) -> 200 images_only images=2` — the count comes
from the member list.

Tests: `:875` `test_inspect_pure_image_flood_creates_no_placeholders` (10 000
entries → 200, `images == 10_000`, `< 5.0 s`) and `:895`
`test_a_pure_image_archive_writes_no_placeholder_file` (the extractor leaves the
scratch dir empty). `-k "placeholders or placeholder_file"` → 2 passed.

**Accepted, not chased** (as instructed): a *genuine* YOLO archive still pays one
placeholder per image. Measured breakdown of the inspect for
`images/fN.jpg` + `labels/fN.txt` + `data.yaml`, deflated:

```
1000+1000 (253 723 B): extract 1.72 s, parse 1.42 s, total 3.16 s
2000+2000 (511 723 B): extract 4.30 s, parse 2.85 s, total 7.17 s
4000+4000 (1 027 723 B): extract 8.65 s, parse 5.79 s, total 14.48 s
end-to-end through the endpoint (4000+4000): 200 in 16.09 s
```

That is proportional to a real dataset that yields real annotations, it is
bounded by the member cap (a 10 000-member archive is the largest YOLO archive
that passes), and it is the same code that parses those labels. Making it
cheaper needs a design decision (skip placeholders when a `labels/` directory
member exists), which is not this brief's to take.

One consequence of dropping placeholders had to be handled inside the same
finding: `test_inspect_rejects_inconsistent_entry_names` (the audit P2-3
regression test) asserts that `photos/a.jpg` + `photos/a.jpg/ann.json` is a 400.
With no placeholder for the image, that collision no longer reached the
filesystem, so the test would have gone red. Rather than weaken it, the
file-vs-directory conflict is now decided **on the names** (`:1273-1280`): a
regular member whose path is a directory prefix of another regular member is a
400 `error.invalidZip`, before any write, for every extension. The existing test
is unchanged and green (`-k inconsistent` → 1 passed).

### `P2` — `services/zip_import_service.py:1333`, `:1356`, `:1409` — a corrupt deflate payload answered 500, not 400 `error.invalidZip` (audit-2 P2)

`import zlib` added; `zlib.error` and `zipfile.BadZipFile` (plus the
password-flagged member's `RuntimeError`, same class, same handler) are caught
around every read of the archive:

- `_copy_inspection_entry`'s caller (`:1333`) → 400 `error.invalidZip`;
- `_is_full_backup_archive` (`:1356`) → "not a backup" (the extractor then
  answers 400 on the same member);
- `inspect_dataset_zip`'s open/read block (`:1409`) → 400 `error.invalidZip`.

Probe with a deflated `ann.json` whose first compressed byte is flipped (CRC
stays wrong, container intact): the raw read raises
`zlib.error` (`Error -3 while decompressing data`), the endpoint answers
`400 error.invalidZip` in 0.03 s with one log line
`inspect: cannot extract ann.json: zlib.error`. Test `:907`
`test_inspect_rejects_a_corrupt_deflate_payload` first asserts the raw read
raises `zlib.error` (so it really covers the handler, not `BadZipFile`) and then
the 400 + untouched `IMPORT_DIR`. `-k corrupt_deflate` → 1 passed.

### `P3` — `routers/imports.py:127-186`, `:389-397` — retention evicted another user's archive

`_enforce_retention` is replaced by `_store_inspection`
(`routers/imports.py:139`), which evicts **only the caller's own** oldest
archives. When the 4 GiB ceiling cannot be met without touching a foreign entry
the insert is refused with **429 `error.rateLimitedImport`** ("Слишком много
импортов.", `:127`) — chosen over 413 because the archive is not over its own
cap, the shared budget is busy, and a retry after those archives age out or are
committed succeeds; a 413 would render as "Архив больше 2048 МБ", which is false.
The refusal happens inside the request's `try`, so the just-written zip is
deleted by the existing `except BaseException` (`:393-397`) and no token is
stored. Documented in the router docstring, in `_retention_refused`'s docstring
and in ADR-0023 §2 (`docs/adr/0023-import-schema-conflict-ux.md:77-95`,
consequences `:227-234` and `:245-248`).

Tests: `:1127` `test_retention_refuses_to_evict_another_users_archive` (foreign
entry in the store, budget monkeypatched to its size + 1 → 429, foreign token and
file intact, `IMPORT_DIR` unchanged) and `:1165`
`test_store_inspection_evicts_only_the_callers_own_archive` (two own + one
foreign, cap 2 → the oldest **own** archive is evicted and unlinked, the foreign
one is untouched). `-k "another_users or callers_own"` → 2 passed.

### `P3` — `routers/imports.py:139-186` — the budget was check-then-insert

The budget and the insert are one critical section: `_store_inspection` computes
`own`/`total` from the store inside `_INSPECTIONS_LOCK`, evicts, re-checks and
inserts before releasing it. The entry's size is recorded at inspect time
(`"bytes": int(size)`, the streamed upload byte count from `:381`), so no
`getsize` runs outside the lock — `_inspection_size` and `_enforce_retention` are
gone. The store record is now
`{path, project_id, user_id, created_at, format, bytes}`.

Tests: `:1196` `test_retention_budget_is_enforced_inside_the_insert_lock`
(`MAX_LIVE_INSPECTIONS_PER_USER = 1`, two TestClients behind a `Barrier(2)`;
both answer 200 and the caller ends with exactly **1** live archive, ≤ byte
budget) — ran 5× in a loop, 2 passed each time; and `:1109`
`test_retention_evicts_by_total_bytes` now also asserts the stored `bytes` equals
the file size.

### `P3` — `services/zip_import_service.py:1240-1244`, `:1315-1318`, `:1333` — an `OSError` became a 400 with no log line

The 400 `error.invalidZip` behaviour is kept and now logs one `log.warning` with
the entry name and the error **class** (`_error_kind`, `:1163` → `zlib.error`,
`FileExistsError`, …; no message, no absolute path, no payload) before raising
`from None`. Applies to the placeholder `open`/`makedirs`, the annotation copy
and the corrupt-payload path. Probe log line observed:
`[WARNING] db: inspect: cannot extract ann.json: zlib.error`.

Not changed, deliberately: an `ENOSPC`/`EACCES` during extraction still answers
400 rather than 500. The finding asked for "a `log.warning` … keep the 400", and
the owner's brief repeated that; splitting the *cause* (client vs. server) would
change the contract for retry loops, which is an operator decision, not this
round's. Recorded here so the owner can decide in a later round.

## Findings rejected

None rejected — every listed finding reproduced and is now closed.

**Accepted / deferred, unchanged in this round** (all outside the allowed file
list, or explicitly deferred by the brief):

- `accepted` — `js/features/import-dataset.js:404-410` (audit-2 `P3`, UI):
  result counts still print `String(n)` instead of `formatNumber(n)`. Out of this
  round (no `js/**` edit allowed; the visual verdict must stay valid).
- `accepted` — `visual-audit-2` `P3-01…P3-05`: live-locale repaint of
  `#dialogCancel`/`#importStatus`, 1.6 px focus ring, danger-button prominence,
  "backup" vs "Резервная копия", autofocus without `:focus-visible`. Cosmetic /
  design-system, not reachable while the dialog is open.
- `accepted` — full-backup restore stays reachable at `annotation.write`
  (security-2 "Notes"): pre-existing parity with the legacy route, pinned by
  `test_annotator_replace_on_full_backup_is_not_forbidden`, needs a permission
  decision (ADR), not a fix.
- `accepted` — the commit path's own extractor (`_safe_extract_zip`,
  `services/zip_import_service.py:85`) still turns a corrupt deflate payload into
  a 500. Not named by finding 3 ("every read of the archive: `_is_full_backup_archive`,
  `_extract_inspection_files`…"), pre-existing legacy behaviour, and not
  reachable through the new flow: `inspect` reads the same members first and
  answers 400, so no token exists for a corrupt archive.

## Files changed

`services/zip_import_service.py` — inspect extractor rewritten as a no-syscall name/count pass plus a bounded extraction pass (`..` segments, every member counted, directories skipped, YOLO-only placeholders, name-level file/dir conflict), `zlib`/`BadZipFile`/`RuntimeError` → 400 with one logged error class, widened `_is_full_backup_archive` handler.
`routers/imports.py` — `_store_inspection` (budget + insert in one critical section, own-only eviction, size recorded at inspect time) replaces `_enforce_retention`/`_inspection_size`; 429 `error.rateLimitedImport` when another user's archive would be the victim; docstrings updated.
`tests/test_import_inspect_phase2.py` — 8 new tests (directory-only archive, image flood, no placeholder file, corrupt deflate, parent escape, cross-user refusal, own-only eviction, budget under the lock) + `bytes` assertion in the byte-budget test.
`docs/adr/0023-import-schema-conflict-ux.md` — §1 placeholder rule, §2 retention (atomic insert, own-only eviction, 429, `bytes`), consequences.
`docs/agents/runs/2026-12-01-import-pose-phase2/fix-2.md` — this report.

No other path was written. `js/**`, `index.html`, `i18n.js`, `style.css`,
`tests/js/**`, `config.py`, `models.py`, `version.py`, `package.json`,
`requirements*`, `_MIGRATIONS` untouched.

## Verification

All from the worktree root with
`$py = C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`.

```
$env:METRICS_AUTH='off'
$py -m pytest -q tests/test_import_inspect_phase2.py tests/test_import_schema_permission.py
→ 33 passed in 6.91s          (module: 31 collected, was 23; +8 new tests)

$py -m pytest -q tests/test_import_inspect_phase2.py --collect-only
→ 31 tests collected in 0.80s

1..5 | ForEach-Object { $py -m pytest -q tests/test_import_inspect_phase2.py -k "insert_lock or another_users" }
→ 2 passed in 1.72s / 1.62s / 1.61s / 1.65s / 1.64s      (threaded test stable 5/5)

$py -m pytest -q -m "not slow and not ml"
→ 949 passed, 1 skipped in 96.62s (0:01:36)
  SKIPPED tests\test_imports.py:76: symlink not supported
  (was 941 passed + 1 skipped in audit-2; +8 new tests, no other change)

$py -m ruff check .
→ All checks passed!                                   exit=0

$py -m mypy app.py services/ routers/ --ignore-missing-imports | $py -m mypy_baseline filter
→ Found 93 errors in 14 files (checked 68 source files)
  total errors: fixed 0, new 0, unresolved 93          exit=0
  (unchanged from preflight; nothing new in routers/imports.py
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
OK: no UI debt regression.                             exit=0
  → main_js_lines = 11815, unchanged; no --write-baseline

$py scripts/check_i18n.py
→ OK: no new untranslated strings (legacy baseline: 0).   exit=0

$py scripts/check_agent_roster.py
→ agent roster: clean (8 agents, 7 subagents)             exit=0

$py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md
→ sha256:68893d48b9980fadf628b2fde2b5a293b62d97e21c0a5235fc32fc1813892066
```

Cost matrix and behaviour probe (own script under `%TEMP%`, isolated
`DATA_ROOT`/`DB_PATH`, not in the repo):

```
dirs x20000 flat      1 777 802 B -> 413 error.zipTooManyFiles        0.22 s
dirs x20000 depth-4   2 017 802 B -> 413 error.zipTooManyFiles        0.11 s
dirs x20000 + ann.json            -> 413 error.zipTooManyFiles        0.10 s
image placeholders x10000 997 802 B -> 200 images_only images=10000   0.16 s
junk x10000                       -> 200                              0.10 s
symlinks x20000                   -> 413 error.zipTooManyFiles        0.11 s
photo archive (2 jpg)             -> 200 images_only images=2
yolo 4000+4000   1 027 723 B      -> 200 (accepted, see P2 above)    16.09 s
corrupt deflate                   -> 400 error.invalidZip             0.03 s
../evil.bin                       -> 400 error.zipDangerousPath       0.03 s
a/../../evil.bin                  -> 400 error.zipDangerousPath       0.02 s
IMPORT_DIR after every probe: only the retained _inspect_*.zip files, no
scratch dir, nothing outside IMPORT_DIR
```

Not run: browser/e2e (`:8010` is the orchestrator's and serves `V16.0.0`), the
node test suite (no JS byte changed), the real 2 GB acceptance archive.

## New risk introduced

The member cap now counts **every** archive member, directories included, so an
archive with the cap in files *plus* explicit directory entries (e.g. 5 000
images + 5 000 labels + `images/` + `labels/` = 10 002 members) answers 413 where
it used to pass — stricter by design per this round's instruction, and the
boundary is documented in ADR-0023; a genuine YOLO archive still pays ~1
placeholder + ~1 parse per image (14.5 s for 4 000+4 000, measured, accepted).
