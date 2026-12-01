# Security audit — import-pose-phase2 (Phase 2: schema-conflict UX), round 4 (final)

## Mode

diff. Range `6093f9f` → working tree on `feat/import-pose-datasets-p2`, worktree
`C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2` (13 modified
files + `routers/imports.py`, `js/features/import-dataset.js`,
`tests/test_import_inspect_phase2.py`, `tests/js/dialog-choice.test.mjs`,
`docs/adr/0023-*.md`, `docs/agents/runs/…` untracked).

Round 4 re-tests the four round-3 findings against `fix-3.md` and threat-models
the round-3 delta itself: the 512-character name cap (truncation, collision,
name echo), the `posixpath.dirname` walk (`//`, trailing slash, `.`/`..`), the
one-placeholder-per-directory rule (how many directories 10 000 members can
create, and what each one costs), `MAX_ARCHIVE_MEMBERS` (off-by-one, memory),
the 429 unlink (foreign or claimed archive), and the `_safe_extract_zip`
`zlib.error` handler (swallowed bomb, partial file). Every number below is my
own measurement; the fixer's numbers are quoted only as claims being checked.

## Verdict

`PASS WITH NOTES` — every mandatory round-3 item is closed and reproduced
independently: the `P1` name-conflict blow-up (0.03 s, was 5.44 s), the `P2`
placeholder flood (0.11–0.13 s, 1 file written, was 13.00 s), the `P2`
member-vs-file cap (a 10 002-member legitimate archive is admitted, the file cap
still refuses 10 001 files), the `P3` 429 orphan zip (both the evicted own
archive and the refused upload are unlinked; foreign and claimed archives
survive) and the `P3` corrupt-image commit (`400 error.invalidZip`, was `500`).
No `P0`, no `P1`, no confidentiality or integrity finding, no new server
surface, no file escaped `IMPORT_DIR` in any probe. Still open: one `P2` that is
the same resource class as the round-3 `P2` — the inspect write budget is
unchanged at 12–36 s per request — and two `P3` error-path/memory items. None of
them is introduced by `fix-3`; the `P2` is the cost of the accepted "copy the
annotation files, cap the count at 10 000" design, which `fix-3` did not bound.

## Scope covered

Documents read: `AGENTS.md`, `SECURITY.md`, `brief.md`, `security-3.md`,
`fix-3.md`, ADR-0023 §1/§2/§Consequences, and the whole changed inspect/commit
code in context (`services/zip_import_service.py` 87-135, 1078-1572, 1575-1600,
`routers/imports.py` 1-488) plus the new tests.

| Area | Method |
|---|---|
| auth / CSRF on the three routes | no byte changed in the delta (tree hash below); the route rules and `security.py` re-read; `test_permissions`, `test_route_permissions_16`, `test_csrf` green |
| RBAC (`replace` gate) | code re-read: 403 is raised after `_resolve_inspection` and before `_claim_inspection`, so the token survives a refused `replace`; `test_annotator_cannot_replace_but_can_keep` green |
| IDOR (token ↔ project ↔ user) | `_resolve_inspection`/`_claim_inspection` re-read (ownership before age, pop under the lock); probes: two concurrent `commit`s → `200` + `404`; `commit` racing `cancel` → `404` + `200`; the 429 refusal leaves a foreign token and a claimed archive intact |
| path traversal / zip-slip | 13-name matrix through the endpoint: `a\b\c.jpg`, `a//b.jpg`, `./a.jpg`, `a/./b.jpg`, `x.jpg/`, `.`, `..`, `/a.jpg`, `C:/a.jpg`, `../evil.bin` (re-run from round 3), mixed-separator collision, duplicates, file-vs-dir prefix; `IMPORT_DIR` set-difference after every request, full `DATA_ROOT` walk for `tmp*`/scratch leftovers |
| zip-bomb / unbounded work | 24 archive shapes with wall-clock: deep names (1/5 members, 60 002 chars), 512/513-char names, 10 000 × 506-char names, directory floods at 20 000/50 000/50 001, file caps at 10 000/10 001 (+2 dirs), 40 000 dirs + 10 000 files, 10 000 pure images, `1 txt + 9 999 images`, `10 000 .txt`, `5 000 dirs × (txt + img)`, 200 000/400 000-member central directories |
| stored XSS | the new over-long-name refusal echoes up to 512 characters of the caller's own member name into `detail.params.name`; `js/features/import-dataset.js` `detailText()` passes it through `t()` into `textContent`/`dom.status`/`dom.result` only (no `innerHTML`); no JS byte changed in the delta |
| secret leakage | refusal/500 bodies re-read: no path, no SQL, no version; the 500 body carries only the support code, the absolute scratch path appears in the server log alone |
| reliability: races | `MAX_LIVE_INSPECTIONS_PER_USER = 1` with two threads behind a barrier → both `200`, exactly 1 live entry; two `commit`s on one token; `commit` vs `cancel`; 429 refusal vs a claimed (in-flight) archive |
| reliability: error paths | corrupt deflate on the first *and* the second member, corrupt image payload at `commit`, directory member colliding with a file member, 486-char image name, partial-file check in `UPLOAD_DIR`, zip-bomb ratio and file cap through the same handler |

SSRF and API v2 are untouched by this diff (unchanged since round 1, not
re-audited). Browser/AX behaviour is `visual-audit-2`'s; no UI byte changed in
round 3, confirmed by the tree hash.

## Findings

### Closed in round 4 (verified)

- **`P1` — quadratic name-conflict check (60 002-char member → 3.67–5.44 s)**
  → **closed**. `MAX_INSPECTION_NAME_CHARS = 512`
  (`services/zip_import_service.py:1092`) is enforced in pass 1 after the NUL
  check and before the `..` split and any prefix work (`:1284-1290`); the
  file-vs-directory check is one set lookup per ancestor
  (`posixpath.dirname`, `:1311-1316`). Evidence: one 60 002-char member
  (120 102 B) → `400 error.zipDangerousPath` in **0.38 s** on the first request
  of the process, **0.03 s** for five such members (was 5.44 s / 22.66 s);
  `IMPORT_DIR` delta `[]`. 512-char name → `200 images_only images=1` in
  0.03 s; 513 → `400` in 0.03 s; the refusal echoes 512 characters, no path.
  Residual cost of the walk is bounded and small: 10 000 members of 506 chars
  (251 segments each, 10.9 MB) cost **1.63 s** in the extractor, of which
  **1.33 s** is the whole dirname walk counted separately.
- **No legitimate archive rejected.** Legit COCO (1 image, 2 points) →
  `200 coco images=1 ann=1` 0.05 s; legit YOLO (`images/` + `labels/` +
  `data.yaml`) → `200 yolo images=2 ann=2` 0.04 s; 5 000-image YOLO label sets
  parse. A 512-char path is admitted; the cap only refuses names a Windows
  producer cannot create (`MAX_PATH` 260), and the legacy `/import` route is
  unchanged for exotic producers.
- **No new bypass in the walk.** A member name cannot lack a slash but still
  reach a fixpoint: `dirname` can only return itself for `/`, `//`, `\\…`,
  and every leading-separator name is refused at `:1278-1281`; `..` is refused
  per segment before the split; `a//b.jpg`, `./a.jpg`, `a/./b.jpg`, `x.jpg/`
  and `.` all answer in ≤ 0.04 s. Mixed-separator collision (`a\b.jpg` +
  `a/b.jpg/x.json`) → `400 error.invalidZip`; duplicate names → `200`; a file
  that is a directory prefix (`a` + `a/b.jpg`) → `400 error.invalidZip`.
- **`P2` — placeholder flood (1 `.txt` + 9 999 images → 13 s)** → **closed as
  specified**. One placeholder for the first image of a directory that ships a
  `.txt` member, none elsewhere (`:1318-1345`). Evidence: `1 txt + 9 999
  images` (997 808 B) → `200 yolo images=9999` in **0.11 s**; the extractor on
  the same archive writes **exactly 1 file** (`labels/only.txt`), 0.13 s;
  5 000 image-only directories → 0.06 s, **0 files written**; the canonical
  `images/` + `labels/` archive still answers `yolo` with its two point names.
- **`P2` — member cap vs file cap (10 002-member legitimate archive refused)**
  → **closed**. `MAX_ARCHIVE_MEMBERS = 50_000` bounds the member list
  (`:1097`, checked at `:1270`), and only non-directory members count against
  `MAX_EXTRACTED_FILES` (`:1293-1300`), exactly as `_safe_extract_zip` counts.
  Evidence: 10 000 files + `images/` + `labels/` (10 002 members) → `200` in
  0.11 s (was 413); 10 001 files + 2 dirs → `413 error.zipTooManyFiles`;
  50 000 directories → `200` in 0.35 s; 50 001 → `413` in 0.22 s; 40 000
  directories + 10 000 files → `200` in 0.30 s. Off-by-one is correct on both
  ceilings (`>` not `>=`).
- **`P3` — 429 leaves the caller's archives on disk** → **closed**. The refusal
  is decided inside `_INSPECTIONS_LOCK` and acted on outside it; every evicted
  entry and the refused upload are unlinked before `raise`
  (`routers/imports.py:194-200`). Evidence (the audit's numbers): own 2 000 B +
  foreign 3 000 B, ceiling monkeypatched to 3 440, new upload 441 B → `429
  error.rateLimitedImport`, store `[foreign]`, `own_file=False`,
  `refused_file=False`, `foreign_file=True`. A *claimed* (in-flight) archive
  survives a refusal (`file alive=True`): it is out of the store, so nothing
  can evict it, and `_unlink_inspection` refuses any path outside
  `realpath(IMPORT_DIR)`.
- **`P3` — corrupt image payload → commit 500** → **closed for that shape**.
  `_process_dataset_zip` catches `(zipfile.BadZipFile, zlib.error)` around the
  extract (`services/zip_import_service.py:1593-1599`). Evidence: corrupt
  `photo.png`, `inspect` `200`, `commit` **`400 error.invalidZip`** in 0.02 s
  (was `500 {"detail":"Внутренняя ошибка…"}`), token consumed, archive and
  scratch dir gone. The same for a corrupt *second* member, after a valid
  member was already written: `400`, `IMPORT_DIR` delta `[]`, no partial file
  in `UPLOAD_DIR`.
- **The handler does not swallow a bomb.** With the same handler in place,
  10 001 members → `413 error.zipTooManyFiles`; a 5 MB zero file at ratio 1026
  → `400 "Подозрительная компрессия"`. Both still raise before/independently of
  the copy, and the unit suite `test_zip_bomb.py` is green unchanged.

### Open

P2 — services/zip_import_service.py:1324-1377 — inspect's write budget is still 12–36 s per request, so the round-3 P2 is closed for one shape only
Exploit: `annotation.write` POSTs 10 000 zero-byte `a0.txt … a9999.txt` (937 802 B) → `200 images_only` in **12.11 s**; `("a/"*250)+str(i)+".json"` ×10 000 (10 977 802 B) → `200` in **35.97 s**; 5 000 dirs × (0-byte `.txt` + 0-byte `.jpg`, 975 582 B) → `200` in **17.53 s**
Impact: a sync endpoint pins one anyio worker per request for 12–36 s on 1–11 MB of zero-content archive (`_limiter_import` allows 5 per 600 s per user, so ~60–180 s of worker time per user per 10 min); the price per uploaded byte is the round-3 P2's (12.9 s/MB for the 0.94 MB shape vs 13.0 s/MB before the fix), because the fix removed the *image* placeholders and left the `realpath` + `open` + copy for every annotation member and one placeholder per label directory. `commit` pays the same extraction plus decoding, but commit is the long operation the user asked for; inspect is a pre-flight check
Evidence: TestClient, isolated `DATA_ROOT`, `MAX_EXTRACTED_FILES=10 000`, `MAX_IMPORT_BYTES=2048 MB`. Extractor alone: 10 000 flat `.txt` **11.06 s / 10 000 files written**; 10 000 `.txt` one per dir **14.91 s**; 5 000 dirs × (txt+img) **17.64 s**; 10 000 deep 506-char `.json` **31.65 s**; 5 000 image-only dirs **0.06 s / 0 files**; `1 txt + 9 999 images` **0.13 s / 1 file**. Baseline on this box: 10 000 bare `open()` in one dir = 5.51 s, 5 000 `makedirs` + 10 000 `open()` = 8.26 s — so ~1 ms per written file plus a per-entry `os.path.realpath` whose cost grows with name depth. Every request left only its retained `_inspect_*.zip`; the scratch dir was removed each time
Fix: bound the number of *files* the inspection writes (e.g. 1 000, then report the rest from the member list), or make `_find_yolo_label_dirs`/the parsers work from the member list and copy only the annotation files they actually need; keep the 10 000-file ceiling for `commit` only, and add a regression test with 10 000 zero-byte `.txt` under the same 0.5 s bar the P1 test uses. Not a regression: before `fix-3` the same archive paid this plus the O(depth²) loop

## Reliability findings

P3 — services/zip_import_service.py:1593-1599 + :1311-1316 — two malformed names still turn `commit` into a 500 after `inspect` answered 200
Exploit: (a) one archive with the members `a.jpg/` and `a.jpg` → `inspect` `200 images_only`; `commit` → **500** `{"detail":"Внутренняя ошибка. Код для поддержки: 1ff7b41a"}` (`os.makedirs(tmp/a.jpg)` then `open(tmp/a.jpg,"wb")` → `IsADirectoryError`, not caught). (b) `ann.json` + an image named `d/` + "b"×480 + `.jpg` (486 chars, under the 512 cap, never written by inspect) → `inspect` `200 images=1`; `commit` → **500** (`OSError [Errno 22] EINVAL`, path ≥ `MAX_PATH`)
Impact: a merely malformed archive is reported as a server error on the new route after the token was claimed — the exact class the round-3 `P3` closed, still reachable through two other shapes; no data loss (the extract happens before any DB write), token, archive and scratch dir are all removed, and the body leaks no path (the absolute scratch path appears only in the server log)
Evidence: statuses above, both in the fresh-commit probe and in a re-run with `raise_server_exceptions=False`; `token_left: False`, `new imports: []`, `new uploads: []` for both; the same two archives answer `500` on the legacy `POST /api/projects/{id}/import`, so the defect pre-dates this diff. The name-level check compares regular file names with their ancestors (`:1311-1316`) but not with directory members of the same name, so inspect still blesses an archive commit cannot materialise — ADR-0023 §Consequences still states the opposite ("inspect не благословляет архив, который commit отвергнет")
Fix: catch `OSError` in that extract block next to `zlib.error` and answer `400 error.invalidZip` (this also fixes the legacy route), and extend the pass-1 check to compare directory members against file members; add both archives to `test_import_inspect_phase2.py`

P3 — services/zip_import_service.py:1270 — `MAX_ARCHIVE_MEMBERS` is checked after `zipfile` materialises every entry, so memory grows with the central directory, not with the 50 000 ceiling
Exploit: suspicion. Upload a zip whose central directory carries millions of empty members (each needs ~46 bytes of header, so ~1.1 GB of upload buys ~12 million entries inside the 2 GiB `MAX_IMPORT_BYTES`); `zipfile.ZipFile` + `infolist()`/`namelist()` build a `ZipInfo` per entry before `len(members) > 50_000` can refuse
Impact: bounded here to one process (`_is_full_backup_archive` runs `namelist()` before the ceiling, so inspect and commit share it); the ceiling protects the walk and the writes, not the parse; `MemoryError`/OOM would take the whole process, not one worker
Evidence: measured, short of the OOM: 200 000 members / 18.2 MB → **116 MB** peak Python allocations (`tracemalloc`), `413` in 1.10 s; 400 000 / 36.6 MB → **232 MB**, `413` in 2.19 s; growth is linear at ~0.58 KB per entry, i.e. ~27 GB extrapolated at the byte cap. I did not attempt the end state (it would OOM the host), so the OOM itself is a suspicion and only the linear trend is measured
Fix: if this matters at production sizes, refuse on the end-of-central-directory record count (or stream the central directory) before `ZipFile` builds the list; otherwise record the arithmetic in ADR-0023 §Consequences so the accepted ceiling is not read as a memory bound

Closed in round 4 (reliability): the 429 refusal no longer leaks a file
(`own_file=False refused_file=False foreign_file=True`), the retention budget
is still one critical section (cap 1, two threads → both `200`, 1 live entry),
the token is still one-shot (two `commit`s → `200` + `404`; `commit` vs `cancel`
→ `404` + `200`), and the extract failure path leaves no partial file behind.

## Checks I ran

- `pytest -q tests/test_import_inspect_phase2.py` → `39 passed in 10.68s`
  (`--collect-only` → `39 tests collected`; fixer claimed 39, confirmed, no
  skips/xfail)
- `pytest -q` over `test_ssrf test_idor test_xss test_csp test_csrf
  test_path_traversal test_zip_bomb test_permissions test_download_limit
  test_login_xff test_safe_http_client test_route_permissions_16` →
  `97 passed in 31.69s`
- `pytest -q` over `test_rbac_bulk_rename test_rbac_complete` → `5 passed`
- `pytest -q` over `test_import_inspect_phase2 test_import_schema_permission
  test_import_coco_keypoints test_import_yolo_pose test_import_cancel
  test_import_cancel_409 test_smart_import test_cvat_real
  test_keypoint_schema_service test_backup_async` → `124 passed in 17.10s`
- `pytest -q -m "not slow and not ml"` → `957 passed, 1 skipped in 106.85s`
  (`tests/test_imports.py:76: symlink not supported`), identical to `fix-3.md`
- `python -m ruff check .` → `All checks passed!`; on
  `routers/imports.py services/zip_import_service.py` → same
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy
  baseline: 0)`; `scripts/check_ui_rules.py` → `main_js_lines 11815`,
  `OK: no UI debt regression`; `scripts/check_agent_roster.py` → `agent roster:
  clean (8 agents, 7 subagents)`
- `python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude
  docs/import-pose-datasets-plan.md` → `sha256:6e4bf3a52a3d272c4307193fe375f4bf
  1bdbc7025ddbedad8ad6cde9d409ca17`, identical to `fix-3.md`, so the numbers
  above were measured on the same bytes the fixer did
- `git status --short` → the same file set as round 3; my only addition is this
  report. No product file, test or baseline was modified; nothing was staged,
  committed or reset
- Probes (TestClient, isolated `DATA_ROOT`/`DB_PATH` in `%TEMP%`, scripts under
  `%TEMP%\opencode`, not in the repo): the four closed findings, the 13-name
  traversal matrix, the 24-shape cost matrix, the member/file boundary, the
  retention refusal (own/foreign/claimed), the races, the corrupt deflate on the
  first and second member, the corrupt image at commit, the two 500 shapes, and
  the legacy-route comparison; `60+` requests, each followed by an `IMPORT_DIR`
  / `UPLOAD_DIR` set-difference
- `pip-audit -r requirements.txt` → **not installed** (`No module named
  pip_audit`); `semgrep` → **not installed** (`No module named semgrep`)
- `:8010` was not contacted, restarted or stopped; `:8000` not touched

## Not verified

- The real 2 GB acceptance archive (orchestrator-owned). All cost numbers are
  synthetic archives up to 37 MB; the per-file and per-name rates are what
  scale.
- The `MemoryError`/OOM end state of the central-directory finding: measured to
  400 000 entries and extrapolated, deliberately not driven to exhaustion.
- Multi-worker deployment: the store, the budget and the limiter are in-process
  by design (ADR-0023 §2), so per-process only.
- `ENOSPC` on `makedirs` (verified in round 3, not re-run).
- Dependency advisories and SAST (`pip-audit`, `semgrep` absent).
- Browser/AX behaviour of the dialog: no UI byte changed in round 3, and
  `visual-audit-2` owns it.

## Notes for the owner

- The 513-character refusal reuses `error.zipDangerousPath`, whose RU/EN text
  says "dangerous path in the archive" — a long but harmless name is reported as
  a zip-slip attempt, and it is the only refusal that truncates what it echoes.
- A directory flood now reports `params.max_files = 50 000` under the
  "more than N files" text, so the message still counts members as files.
- A 429 destroys the caller's own two evicted archives even though the insert
  never happens: documented in ADR §2 as the instructed trade, but it costs a
  user their in-flight uploads whenever the shared 4 GiB is full.
- The 500 log lines print the full absolute scratch path; the response body does
  not, so this is a local-log detail only.
- `text_dirs` includes the dirname of every `.txt`-suffixed member, directories
  and symlinks included, so a directory with no real label still earns one
  placeholder — bounded by the `P2` above, not a separate finding.
