# Security audit — Phase 2 import schema-conflict (import-pose-phase2), round 1

## Mode

diff. Range `6093f9f` → working tree on `feat/import-pose-datasets-p2`
(`git diff` plus the untracked `routers/imports.py`, `js/features/import-dataset.js`,
`tests/test_import_inspect_phase2.py`). 12 modified files, 3 new ones.

## Verdict

`FAIL` — one P1 (availability: unbounded per-entry work in `inspect`), no P0,
no confidentiality or integrity finding.

## Scope covered

Documents read before touching the surface: `AGENTS.md`, `SECURITY.md`,
`docs/adr/0022-dataset-import-keypoints.md`, `docs/adr/0023-import-schema-conflict-ux.md`,
the brief. The threat model below is derived from the code, not from the
implementers' section.

**Threat model I derived** (actor → capability → asset):

| # | Actor | Path | Asset / failure | Result |
|---|---|---|---|---|
| T1 | authenticated, `annotation.write` on one project | crafted zip entry names → `_extract_inspection_files` | write outside the scratch dir (web root, `BACKUP_DIR`, `..`) | closed |
| T2 | authenticated, team mode, two users | token guessing / reuse across project or user | another user's archive or project | closed (128-bit, project+user bound, path from store only) |
| T3 | authenticated, `annotation.write`, **not** `project.manage` | `commit` with `schema_policy=replace` or `auto` | project skeleton (config) | closed (403 + fail-closed `keep` in the service) |
| T4 | authenticated | concurrent `commit` on one token | one-shot guarantee, duplicate import, partial state | **P2 race** |
| T5 | authenticated | crafted archive cost (entry count, bytes, compression) | worker threads, disk, RAM of the whole app | **P1 loop**, P2 retention |
| T6 | unauthenticated | any of the three routes without a session/cookie | import, archive read | closed (middleware 401 before the route; CSRF on all non-GET `/api`) |
| T7 | authenticated, digesting server data in the browser | schema names, `format`, `project_name`, backup basename, error text | stored XSS in `#importModal` / `#dialogModal` | closed (no data reaches `innerHTML`) |
| T8 | authenticated, `annotation.write` | crafted `manifest.json` → `import_full_project` | project creation without `project.manage` | pre-existing parity with the legacy route (**P3**) |
| T9 | authenticated | token values in URLs, logs, audit rows, error bodies | credential/secret leakage | closed |

Areas from the in-scope list examined: path traversal/zip-slip/zip-bomb on
import (T1, T5), RBAC bypass and privilege escalation (T3, T8), IDOR (T2),
CSRF (T6), stored XSS (T7), secret leakage (T9). SSRF and API v2 are not touched
by this diff and were not re-audited.

## Findings

P3 — routers/imports.py:309 — full-backup restore stays reachable at `annotation.write`, i.e. without `project.manage`
Exploit: a manifest-only zip `{"format":"datasetbuilder_full_backup"}` inspected and committed by an annotator (`tests/test_import_inspect_phase2.py::test_annotator_replace_on_full_backup_is_not_forbidden`, which I ran: passes) → 200 `{"status":"ok","is_full_backup":true,...}` and `import_full_project` creates a project; `POST /api/projects` and `POST /api/projects/import/full` both demand `project.manage`
Impact: an annotation-only role can create projects from an uploaded archive. Not introduced here — `app.py:2144-2160` (legacy `POST /api/projects/{id}/import`, also `annotation.write`) does the same — but this diff adds a second call site and a test that pins the behaviour as intended
Evidence: `pytest -q tests/test_import_inspect_phase2.py` → 14 passed, incl. the annotator full-backup case; `grep` of `services/route_permissions.py` shows `project.manage` for `POST /api/projects` (l.152) and `POST /api/projects/import/full` (l.331)
Fix: decide once whether a restore is "creating a project" (then require `project.manage` in `_import_full_backup` and in the legacy delegate) or "importing data" (then document it in ADR-0023 §8 and drop the `project.manage` rule on `/api/projects/import/full`)

## Reliability findings

P1 — services/zip_import_service.py:1133-1168 — `inspect` has no ceiling on per-entry work: entries that are neither images nor annotation files are never counted
Exploit: POST a zip whose entries are `junk/<i>.bin` (zero-byte, `ZIP_STORED`) to `/api/projects/{id}/import/inspect`. `file_count` is incremented only in the image branch (l.1160) and the text branch (l.1169); every other extension hits `continue` at l.1167-1168 *after* `os.path.realpath(os.path.join(target_dir, name))` at l.1143. The loop therefore runs once per entry with no cap, on the request thread (sync endpoint → `run_in_threadpool`).
Impact: one small upload pins a worker thread for a long time and the app answers nothing else on that thread; the anyio pool is 40, so a sustained stream of these starves every sync endpoint for all users. The legacy extractor this replaces (`_safe_extract_zip`) counts *every* non-directory entry and answers 413 at 10 000 — the bound was removed, not moved.
Evidence (TestClient, `MAX_IMPORT_MB=2048`, Windows 11, Python 3.13.1):
`n=5 000 (0.5 MB) → 200 in 1.51 s`; `n=20 000 (2.1 MB) → 200 in 5.72 s`;
`n=40 000 (4.1 MB) → 200 in 11.33 s`; `n=100 000 (10.4 MB) → 200 in 43.04 s`
→ linear at ~285 µs/entry; same 20 000-entry archive through the legacy route
`POST /api/projects/{id}/import → 413 {"key":"error.zipTooManyFiles","params":{"max_files":10000}}`.
`MAX_IMPORT_MB` is 2048, so the documented input cap allows ~20 M such entries
(≈1.6 h of one thread, arithmetic on the measured rate).
Fix: count every non-directory entry against `MAX_EXTRACTED_FILES` before the extension dispatch (one `file_count += 1` above l.1156, drop the two later increments), and/or reject up front with `if len(archive.infolist()) > max_files: 413`; add a regression test that a 50 000-entry junk archive is refused in well under a second

P2 — routers/imports.py:306 (resolve) + 332 (drop) — the one-shot token is resolved without being consumed, so two requests can spend it
Exploit: two concurrent `POST /api/projects/1/import/commit` with the same token, `schema_policy="auto"` (`_process_dataset_zip` wrapped with a 1.5 s sleep to open the window)
Impact: the import runs twice from one inspection, and one request unlinks the archive while the other is still inside `_process_dataset_zip` (`after-sleep exists` → `True` for one, `False` for the other). The same window lets `POST .../inspect/cancel` answer `{"status":"cancelled"}` while a commit on that token completes with 200 — the client is told nothing was imported, and on POSIX the archive disappears under the running import. Same user, same project: no cross-tenant effect, but the documented invariant ("a token is consumed by commit and cancel", acceptance 6) does not hold under concurrency.
Evidence: both requests `200`; `_process_dataset_zip` invocations `[(path, True, {...}), (path, True, {...}), ('after-sleep exists', True), ('after-sleep exists', False)]`; token then absent. Cancel probe: `cancel -> 200 {"status":"cancelled"}`, `archive exists right after cancel: False`, `commit -> 200`
Fix: make `_resolve_inspection` a *take*: `pop` under `_INSPECTIONS_LOCK` and return the entry (the 400 invalid-policy and 403 replace checks happen before the take; the 403 path must re-insert under the lock). `finally` then only unlinks the file, and a second concurrent request gets 404 by construction

P2 — routers/imports.py:247-278 — retained archives have no aggregate budget; the 1 h TTL is enforced only by a later request
Exploit: call `inspect` repeatedly and never `commit`/`cancel`
Impact: every inspection keeps its full upload in `IMPORT_DIR` for up to an hour with nothing bounding the sum. `MAX_IMPORT_MB=2048` and `_limiter_import` allows 5 per 600 s → 30 archives/hour ≈ 60 GB of disk, on the volume that also holds the database and images. `_cleanup_inspections` runs only at the start of the three endpoints, so an abandoned archive outlives the TTL until somebody uses one of them again (the 24 h startup sweep is the only backstop).
Evidence: 6 inspects, no commit → `retained archives: 6`, `store entries: 6`, nothing deleted; `_cleanup_inspections` is only called from the three handlers (grep) and from `lifespan`
Fix: keep `total_bytes` in the store and refuse (or evict oldest-first) above a fixed budget (e.g. 2 GB / 50 tokens) in `inspect_dataset_zip`'s caller, and sweep on a timer or on `/api/import/status` rather than only on the next mutation

P3 — services/zip_import_service.py:1183 — a crafted archive produces an unhandled `FileExistsError` (HTTP 500) instead of a 400
Exploit: zip with `photos/a.jpg` (placeholder, 0 bytes) and `photos/a.jpg/ann.json` → `os.makedirs(os.path.dirname(target), exist_ok=True)` on a path that is now a file
Impact: a well-formed-but-hostile archive gets a 500 and an exception in the log; no data loss, the archive and scratch dir are cleaned up correctly
Evidence: `POST .../import/inspect → 500`, log `FileExistsError: [WinError 183] ...\pdb_inspect_a00_870j\photos\a.jpg`, `new files in IMPORT_DIR: []`, `store: 0`
Fix: wrap the `os.makedirs` in `try/except OSError` and answer 400 `error.zipDangerousPath` (same key the sibling checks use)

**Verified closed / absent**

- Zip-slip, absolute paths, drive letters, UNC, `..` through a directory entry, NUL:
  `../evil.json`, `..\evil.json`, `a/b/../../../evil.json`, `/tmp/evil.json`,
  `C:/evil.json`, `\\srv\share\evil.json`, `a/../../evil.json` → all
  `400 error.zipDangerousPath|error.zipAbsolutePath|error.zipWindowsPath`; no
  file appeared outside the scratch dir for any case (before/after scan of
  `DATA_ROOT`).
- Symlinks and special files: an entry with `S_IFLNK` is skipped (l.1146-1149), so
  no symlink is ever created; a following `link/evil.json` becomes an ordinary
  file inside the scratch dir. Block/char devices are skipped by the same branch.
- Images are never decompressed: a 2-image archive leaves exactly one new file in
  `IMPORT_DIR` (the `_inspect_*.zip`), no image byte on disk; `images` is counted
  from the entry list.
- Entry-count and byte caps: 10 001 image entries → 413; a 256 MB annotation entry
  is skipped; declared sizes are used for the total cap and for the ratio check
  (`cpython`'s `ZipExtFile` never yields more than the declared `file_size`, so a
  forged size cannot amplify past the caps).
- Non-zip upload → 400 `error.invalidZip`, nothing left behind; unknown or deleted
  project → 404 before any file is written (no unauthenticated disk write).
- IDOR / token confusion: token is `uuid4().hex`, regex `^[0-9a-f]{32}$`, path
  always `IMPORT_DIR/_inspect_<token>.zip`, the request token never becomes a path
  component, `realpath` containment before `unlink`, foreign project → 404, foreign
  user → 404, sequential replay → 404, expired → 410 with the archive removed.
- RBAC: the three rules are anchored (`_compile` → `^...$`, `{id}` → `[^/]+`),
  placed before the looser `/api/projects/{id}/import` rule, and the fail-closed
  `__deny__` default covers unregistered paths; the middleware enforces before the
  handler. `check_project_access` runs before the rate limiter and before any write.
- `replace` gate: 403 `error.importSchemaForbidden` for a user without
  `project.manage`, and `_process_dataset_zip` independently downgrades any policy
  to `keep` without the permission, so `auto` cannot reach the schema either.
- CSRF: `SecurityMiddleware` requires `X-Requested-With` plus the double-submit
  cookie for every non-GET `/api` path except `/api/v2/`; the new routes are not
  exempt, and the client sends `csrfHeaders` with `Content-Type` merged
  (`csrfHeaders(extra)` does `Object.assign`).
- Stored XSS: no server value reaches `innerHTML` in the new code — diff counts,
  `format` (falls through to an arbitrary server string, inserted as text),
  `schema_backup`, `project_name`, `detail`, `fallback` and warnings all go through
  `textContent` / `createTextNode` / `appendValueLine`; warnings are allow-listed
  against `KNOWN_WARNINGS`; the new i18n values contain no markup.
- Information leak: `schema_backup` is a basename, `files.selected/skipped` are
  archive-relative, error texts carry the caller's own entry names, the token is
  never in a URL, a log line or the audit `details`, and `_safe_error_message`
  wraps the restore failure.
- A full backup always creates a new `Project` row (`services/backup_service.py:852`)
  and never reuses an id from the archive, so a restore cannot overwrite an
  existing project.

## Checks I ran

- `pytest -q tests/test_import_inspect_phase2.py` → 14 passed
- `pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py tests/test_csp.py tests/test_csrf.py tests/test_path_traversal.py tests/test_zip_bomb.py tests/test_permissions.py tests/test_download_limit.py tests/test_login_xff.py tests/test_safe_http_client.py tests/test_route_permissions_16.py` → 97 passed
- `pytest -q tests/test_import_inspect_phase2.py tests/test_import_schema_permission.py tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py tests/test_import_cancel.py tests/test_import_cancel_409.py tests/test_smart_import.py tests/test_cvat_real.py tests/test_keypoint_schema_service.py tests/test_backup_async.py` → 99 passed
- `pip-audit` → not installed (`No module named pip_audit`); not installed, as instructed
- `semgrep` → not installed (`CommandNotFoundException`); no local SAST run
- Probe 1 — 12 malicious-name archives through `POST .../import/inspect`, before/after file scan of `DATA_ROOT` → traversal/absolute/drive/UNC/NUL blocked, symlink skipped, no escape (numbers above)
- Probe 2 — two threads, same token: `200`+`200`, `_process_dataset_zip` entered twice, `after-sleep exists` `True`/`False`; cancel-during-commit → `200 {"status":"cancelled"}` + archive gone + `commit 200`
- Probe 3 — 6 inspects retained → 6 archives, 6 store entries, no cleanup; 100 000 `.bin` entries → `200` in 43.04 s
- Probe 4 — linearity `5 000/20 000/40 000` → `1.51 / 5.72 / 11.33 s` (≈285 µs/entry); legacy route on 20 000 → `413` in 14.80 s
- Probe 5 — non-zip → `400`; deleted project → `404` with token and archive still alive (TTL-cleaned); unknown project → `404`, nothing written
- Code read: `routers/imports.py`, the whole `inspect`/`extract`/`_process_dataset_zip`/`ensure_project_schema` path, `services/project_access.py`, `services/route_permissions.py`, the CSRF middleware, `js/features/import-dataset.js`, `js/ui.js`, `js/api.js`

## Not verified

- Dependency advisories and SAST: `pip-audit` and `semgrep` are not installed here.
- The P1 under real concurrency: I measured a single-request cost, not 40 threads on the demo instance — I did not load-test `:8010` (would disturb the demo) and did not start a server.
- Browser behaviour of the conflict dialog (focus, Escape resolving the promise, dark theme): frontend was read for sinks, not exercised; the e2e half belongs to the visual audit.
- The real Mendeley 2 GB acceptance archive (owned by the orchestrator); the cost claims for archives of that size are arithmetic on the measured per-entry rate.
- Multi-worker deployments: the in-memory store is documented as single-process by design (ADR-0023 §2), not tested here.

## Notes for the owner

- `file.headers.get("content-length")` reads the *multipart part* headers, which browsers do not send — that pre-check at `routers/imports.py:239` is dead; the streaming cap below it is what actually enforces 413 (verified).
- A killed process leaves `pdb_inspect_*` directories in `IMPORT_DIR`; `cleanup_stale_inspections` removes only `_inspect_*.zip` files (`pdb_import_*` has the same gap, pre-existing).
- `showChoice` assigns `_dialogResolver` without settling a previously pending dialog, so a second dialog opened on top leaks the first promise.
- `_extract_inspection_files` duplicates `_safe_extract_zip`'s traversal block instead of sharing it, and the two have already diverged on the file counter — that divergence is the P1.
- `tests/test_shell_contract.py` raises `PHASE6_ID_COUNT` 536 → 537 for `#dialogExtra`; for the code auditor to confirm that is the sanctioned way to grow the id ratchet.
