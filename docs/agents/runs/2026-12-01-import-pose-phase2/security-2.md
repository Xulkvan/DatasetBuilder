# Security audit — Phase 2 import schema-conflict (import-pose-phase2), round 2

## Mode

diff. Range `6093f9f` → working tree on `feat/import-pose-datasets-p2`
(13 modified files + the untracked `routers/imports.py`,
`js/features/import-dataset.js`, `tests/test_import_inspect_phase2.py`,
`tests/js/dialog-choice.test.mjs`, `docs/adr/0023-*.md`). Round 2 re-tests the
five round-1 findings against the fixer's claims in `fix-1.md` and threat-models
the delta itself (atomic claim, eviction, entry counter, streamed caps, the new
Enter handler). Evidence below is my own unless it says "test".

## Verdict

`FAIL` — the round-1 `P1` is still reachable through a different entry class:
a 1.8 MB archive of 20 000 directory entries keeps a sync worker thread busy for
25–34 s, and a 2.0 MB variant for 119 s. Two of the three `P2`s are closed
(atomic claim, retention cap in the sequential case); the streamed byte cap is
present and inert-but-correct. One new `P2` (image placeholders, 1 MB → 15 s)
and four `P3`s. No P0, no confidentiality/integrity finding, no new server
surface.

## Scope covered

Documents read: `AGENTS.md`, `SECURITY.md`, ADR-0022/0023, the brief,
`security-1.md`, `fix-1.md`, and the changed code in context
(`routers/imports.py` whole file, `services/zip_import_service.py` inspect
path, `services/route_permissions.py` diff, `js/ui.js` diff,
`js/features/import-dataset.js` requests, `tests/test_import_inspect_phase2.py`
diff and new tests).

Areas from the in-scope list examined and the method for each:

| Area | Method |
|---|---|
| auth / CSRF on the three routes | TestClient in team mode: anon → 401 with `X-Requested-With`, 403 without it; logged-in without the header → 403. `security.py` is unmodified in the diff |
| RBAC (`replace` gate, full-backup exemption) | team-mode annotator + manager, live HTTP probes; rule table read |
| IDOR (token ↔ project ↔ user) | two annotators on one project; foreign and random tokens |
| path traversal / zip-slip / zip-bomb | 8 malicious-name archives + 20 000-entry junk/dir/symlink archives through the endpoint, before/after scan of `DATA_ROOT` |
| stored XSS | unchanged from round 1 (no server value reaches `innerHTML`); the delta only adds a keydown listener and text nodes — re-read, not re-probed |
| secret leakage | token shape/path construction re-read; retention/eviction adds no new output field |
| reliability: races | 2-thread commit, cancel-during-commit, commit-during-eviction, 2-thread inspect |
| reliability: unbounded work | entry-class cost matrix, 4 sizes, 2 shapes |
| reliability: error paths | ENOSPC during extraction, inconsistent names, non-zip, traversal with ignored extensions, cap aborts |

SSRF and API v2 are untouched by this diff and were not re-audited (unchanged
from round 1). The new UI Enter handler was read for server surface, not
exercised in a browser.

## Findings

### Closed in round 2 (verified)

- **`P2` (r1) — token resolved, not claimed** → **closed**.
  `_claim_inspection` (`routers/imports.py:259-293`) checks ownership and does
  the `pop` inside `_INSPECTIONS_LOCK`; `commit` claims only after the 400/403
  pre-flight (`:408-427`), `cancel` claims directly (`:459`).
  Evidence: two threads, same token → `200` + `404 error.importInspectInvalid`,
  `_process_dataset_zip` calls = **1**, token absent afterwards; cancel during a
  commit → `404`, archive still present at the end of the mocked import
  (`exists_mid=True`), commit `200`, archive gone after. Annotator `replace`
  → `403 error.importSchemaForbidden` then `keep` → `200` (token survived the
  403). A second annotator with access to the same project presented the owner's
  token: `404`/`404`, owner token still in the store. Random token → `404`.
- **`P2` (r1) — no aggregate retention budget** → **closed for the sequential
  case**. `MAX_LIVE_INSPECTIONS_PER_USER = 2`,
  `MAX_RETAINED_INSPECTION_BYTES = 4 GiB`, `_enforce_retention` runs before the
  new entry is inserted. Evidence: 3 inspects → store 2, first token and file
  gone; byte budget monkeypatched to one archive → older one evicted; a commit
  running while 4 foreign inspects land → archive present at the end of the
  import and commit `200` (a claimed token is no longer in the store, so it is
  not a candidate). Two residual gaps are reported below as `P3`.
- **`P2` (r1) — caps trusted the declared `file_size`** → **present**. The
  copy counts streamed bytes (`:1133-1153`). End-to-end: with
  `config.MAX_EXTRACTED_BYTES=5`, a 100-byte annotation entry →
  `413 error.zipTooLarge`, `IMPORT_DIR` unchanged (the partial file dies with
  the scratch dir). The per-entry branch is unreachable on CPython
  (`ZipExtFile` never yields more than `file_size`), so it is defence in depth,
  as the fixer said; the unit test `::test_inspection_copy_counts_the_bytes_it_writes`
  covers it and passes.
- **`P3` (r1) — inconsistent entry names gave 500** → **closed**. Both orders
  with an image entry (`photos/a.jpg` + `photos/a.jpg/ann.json`) and both orders
  with a text entry (`ann.json` + `ann.json/x.json`) → `400 error.invalidZip`,
  no file left behind.
- **`P1` (r1) — junk entries not counted** → **closed for the class it named**:
  20 000 `.bin` → `413` in 0.31 s, 100 000 → `413` in 0.69 s, 10 000 → `200` in
  0.12 s (was 5.72 s / 43.04 s). The kernel of the finding survives through a
  different entry class — see `P1` below.

### Open / new

P1 — services/zip_import_service.py:1211-1222 — directory entries are neither counted nor cheap, so the round-1 `P1` is still exploitable
Exploit: authenticated `annotation.write` POSTs a 1 777 802 B zip of 20 000 entries named `d0/ … d19999/` to `/api/projects/{id}/import/inspect` → `200` in **25.04 s** (team mode, annotator with project access); a 2 017 802 B zip of 20 000 entries named `u0/a/a/a/ … u19999/a/a/a/` → `200` in **119.25 s**. The wholesale guard is `len(members) > max_files * 2` (`:1191-1192`), so exactly 20 000 members pass; the counter at `:1223-1227` sits *after* the directory branch at `:1211-1222`, which does `os.path.realpath` + `os.makedirs` for every entry. Cost is linear and measured: 2 000 flat dirs 3.01 s, 4 000 → 6.05 s, 10 000 → 16.51 s, 20 000 → 33.98 s (local) / 25.04 s (team); depth-4 dirs 2 000 → 12.00 s, 4 000 → 22.21 s.
Impact: one 2 MB upload pins one anyio worker thread for up to two minutes, on a sync endpoint, and the import limiter allows 5 such requests in flight — ~10 minutes of worker time from ~10 MB, for every user of the process. This is worse than the round-1 `P1` (43 s from 10 MB) and directly contradicts the fix's own docstring: "a member list of more than twice the file cap is refused outright, so an archive made of directory entries cannot spin the walk either."
Evidence: TestClient probes in isolated `DATA_ROOT`, `MAX_EXTRACTED_FILES=10000`, `MAX_IMPORT_MB=2048`, Windows 11 / Python 3.13.1: `dirs x20000 flat 1777802 B -> 200 33.98 s`, `dirs x20000 flat (team annotator) -> 200 25.04 s`, `dirs x20000 depth4 2017802 B -> 200 119.25 s`; control `dirs x20001 -> 413 error.zipTooManyFiles 0.15 s`. No file escapes; the scratch dirs are removed.
Fix: refuse the archive when `len(members) > max_files` (all members, not 2×), and stop doing per-entry filesystem work for directories — `os.makedirs` only for the parents of entries that are actually written (file paths already imply them), or skip the directory branch entirely; add a regression test that a 20 000-dir archive is refused, or answered, in well under a second

P2 — services/zip_import_service.py:1237-1245 — every image entry costs a placeholder file, so a 1 MB upload buys 15 s of a worker thread
Exploit: authenticated `annotation.write` POSTs 10 000 zero-byte `img/N.jpg` entries (997 802 B) → `200` in **15.08 s**; each image entry runs `realpath`, `makedirs` and `open(...,"wb")` on a fresh 0-byte file, i.e. ~1.5 ms per entry on the platform of record
Impact: the file cap bounds the damage at 15 s per request instead of unbounded, but an archive whose content is empty still costs 15 s of the shared thread pool (5 in flight → ~75 s), and the cost is proportional to attacker-chosen entry count, not to a legitimate payload
Evidence: `image placeholders x10000 997802 B -> 200 15.08 s`; the same request on a 22-point COCO archive (~30 KB) is `0.12 s`, so the 125× is entry-count driven; `symlink entries x20000 -> 200 0.97 s` shows the branch itself is cheap when no file is created
Fix: do not materialise one file per image while inspecting — record the entry names and let the YOLO layout check work from that list, or cap placeholders well below `MAX_EXTRACTED_FILES`; the same measurement is the acceptance criterion

P3 — routers/imports.py:130-168 — retention evicts another user's pending archive (undocumented, cross-tenant availability)
Exploit: annotator A inspects one archive on project A; annotator B (own project) inspects three times → A's token and file are gone and A's `commit` answers `404 error.importInspectInvalid`; the eviction order is global oldest-first, so an older entry is evicted whatever its owner
Impact: any user with `annotation.write` on any project can silently kill another user's in-flight inspection (the victim re-uploads; no data loss, no exposure, and it cannot touch a claimed/running import — verified)
Evidence: `A token alive: True → True → False` on B's 1st/2nd/3rd inspect, `A file exists: False`, `A commit -> 404`; `commit -> 200 | archive existed at end of import: True` for the running-commit control
Fix: either document the cross-owner eviction in ADR-0023 §2 (the router docstring already says "whatever their owner", the ADR does not) or make the per-user cap hard and evict only the caller's own archives, refusing with 429 when the global budget is full

P3 — routers/imports.py:144-168 + 380-387 — the budget is check-then-insert, so concurrent inspects overrun both caps
Exploit: with `MAX_LIVE_INSPECTIONS_PER_USER=1` and a 1.5-archive byte budget, one inspect lands, then two concurrent inspects (barrier held inside `_inspection_size`, the snapshot step) → both answer `200` and the store holds 2 entries for that user, 2090 bytes against a 1567-byte budget
Impact: the new ceiling is advisory under concurrency; the overshoot is bounded by `MAX_IMPORT_MB` × concurrent uploads and self-heals on the next inspect or the TTL
Evidence: `results: {1: (200, …), 2: (200, …)} | live entries: 2 (cap 1) | own: 2 | bytes: 2090 budget: 1567`
Fix: compute the eviction and insert in one critical section (hold `_INSPECTIONS_LOCK` across size accounting and insert, or re-check the budget after inserting and evict down)

P3 — services/zip_import_service.py:1228-1236 — a traversal name is now accepted when its extension is ignored
Exploit: zip with `../evil.bin` (+ `ann.json`) → `inspect` `200` with a token; `../evil.json`, `../evil.jpg`, `../evil/` → `400 error.zipDangerousPath`. The containment check moved below the extension filter, so ignored extensions are counted and skipped before it
Impact: no traversal — nothing outside `IMPORT_DIR` was created in any case, and `commit` on the token answers `400 error.zipDangerousPath` through `_safe_extract_zip`. It is a contract regression (an archive `inspect` blesses, `commit` rejects) and a lost early refusal, not a hole
Evidence: `junk ext ../evil.bin -> 200`; `text ext ../evil.json -> 400`; `commit -> 400 error.zipDangerousPath`; `new entries in DATA_ROOT: []`
Fix: run the `realpath` containment check before the `ext not in …` skip (it is one call the old code already made for every member), and assert `../evil.bin` → 400 in the existing traversal test

P3 — services/zip_import_service.py:1218-1221, 1239-1244, 1254-1260 — any `OSError` during extraction becomes `400 error.invalidZip`, including disk-full
Exploit: `os.makedirs` failing with `ENOSPC` inside the scratch dir (monkeypatched to reproduce; the same handler catches `EACCES`, `EDQUOT`, `EMFILE`) → `inspect` answers `400 error.invalidZip`, "the archive is malformed", with no log line (`raise … from None`)
Impact: an operational failure is reported as a client error, so the UI tells the user the zip is broken and the operator gets no trace; a retry loop makes it worse. No file or token is left behind
Evidence: `disk-full during extraction -> 400 error.invalidZip`, `leftovers: []`, and no `db` log line for the request
Fix: catch the *specific* errors that mean "unmaterialisable name" (`FileExistsError`, `NotADirectoryError`, `IsADirectoryError`, `ENAMETOOLONG`) as 400 and let `ENOSPC`/`EACCES` surface as 500 with `log.exception`; keep the scratch-dir cleanup as it is

## Reliability findings

Covered by the `P1` (directory entries, 25–119 s), the `P2` (image placeholders,
15 s) and the `P3` (non-atomic budget) above. Two further observations that are
not findings:

- Upload abort / 413 / 400 / 500 paths leave nothing behind: after every one of
  the 20+ probe requests `IMPORT_DIR` contained at most the retained
  `_inspect_*.zip` that belongs to a token, and the scratch dir was always
  removed (checked as a set difference per request).
- `IMPORT_CANCELS` is still one `threading.Event` per project (legacy parity,
  `app.py:2106`), so two concurrent commits on two tokens in one project make
  the first uncancellable via `POST /api/import/cancel`. Not introduced here.

## Checks I ran

- `pytest -q tests/test_import_inspect_phase2.py` → `23 passed in 5.00s`
  (fixer claimed 23 collected; confirmed, including `test_legacy_import_still_auto`)
- `pytest -q` over the round-1 security set (`test_ssrf`, `test_idor`, `test_xss`,
  `test_csp`, `test_csrf`, `test_path_traversal`, `test_zip_bomb`,
  `test_permissions`, `test_download_limit`, `test_login_xff`,
  `test_safe_http_client`, `test_route_permissions_16`) → `97 passed in 30.88s`
- `pytest -q` over `test_import_inspect_phase2`, `test_import_schema_permission`,
  `test_import_coco_keypoints`, `test_import_yolo_pose`, `test_import_cancel`,
  `test_import_cancel_409`, `test_smart_import`, `test_cvat_real`,
  `test_keypoint_schema_service`, `test_backup_async`, `test_shell_contract`
  → `222 passed in 17.13s`
- `node --test tests/js/dialog-choice.test.mjs` → `9 pass / 0 fail`
- `grep` of the new tests for `skip|xfail|assert True` → none; no test was weakened
- Probe A — cost matrix (TestClient, isolated `DATA_ROOT`, `METRICS_AUTH=off`):
  junk `.bin` 20 000 → `413 0.31 s`, 100 000 → `413 0.69 s`, 10 000 → `200 0.12 s`;
  dirs 20 000 → `200 33.98 s` / `25.04 s` (team annotator), 20 001 → `413 0.15 s`,
  depth-4 20 000 → `200 119.25 s`; images 10 000 → `200 15.08 s`; symlinks 20 000
  → `200 0.97 s`
- Probe B — two threads, same token → `200`/`404`, `_process_dataset_zip` = 1,
  token gone; cancel during commit → `404`, archive alive mid-import, commit `200`
- Probe C — annotator `replace` → `403`, token alive, `keep` → `200`, token spent
- Probe D — second annotator on the same project with the owner's token →
  `404`/`404`, owner token untouched; random token → `404`
- Probe E — retention: 3 inspects → store 2, oldest token+file gone; foreign
  inspects while a commit runs → commit `200`, archive alive throughout
- Probe F — concurrent inspects with a 1/1.5-archive budget → 2 live, 2090 B vs
  1567 B
- Probe G — `MAX_EXTRACTED_BYTES=5` → `413 error.zipTooLarge`, `IMPORT_DIR`
  unchanged
- Probe H — traversal matrix: `../evil.json`/`../evil.jpg`/`../evil/` → `400`,
  `../evil.bin`/`a/../../evil.bin` → `200` (skipped), absolute/drive → `400`,
  nothing created outside `IMPORT_DIR`
- Probe I — ENOSPC on `makedirs` → `400 error.invalidZip`, no log line, no leftovers
- Probe J — team mode: anonymous + `X-Requested-With` → `401 401 401`; logged in
  without the header → `403` (CSRF)
- `python -m ruff check routers/imports.py services/zip_import_service.py` →
  `All checks passed!`
- `pip-audit -r requirements.txt` → **not installed** (`No module named pip_audit`)
- `semgrep` → **not installed** (`No module named semgrep`; no `semgrep` on PATH)
- `:8010` was not contacted, restarted or stopped; `:8000` not touched; no
  product file, test or baseline was modified

## Not verified

- The real 2 GB acceptance archive (orchestrator-owned); the `P1`/`P2` cost
  claims are measured on synthetic archives up to 2 MB, and the per-entry rate
  is what scales.
- Multi-worker deployment: the store and `_enforce_retention` are in-process by
  design (ADR-0023 §2), so the budget is per process; not tested.
- Dependency advisories and SAST: `pip-audit` and `semgrep` are not installed.
- The per-entry streamed cap end-to-end: CPython never yields more than the
  declared `file_size`, so only the unit-level test can drive that branch.
- The Enter handler in a real browser (focus order, dark theme, 1280 px) — read
  for server surface only; the visual re-audit owns the rendering.

## Notes for the owner

- The `P1`'s docstring claim (`:1165-1170`) is now wrong in the file; if the
  directory branch is fixed, keep the sentence, otherwise delete it.
- ADR-0023 §2 describes eviction as "the oldest inspections" without saying it
  crosses owners; the router docstring does. Pick one wording.
- 20 000 symlink entries produce 20 000 `log.warning` lines per request
  (`:1209`) — bounded log amplification, identical in legacy `_safe_extract_zip`.
- `MAX_EXTRACTED_BYTES` is 10 GiB, so one 2 GiB upload can write 10 GiB of
  annotation JSON into `IMPORT_DIR` before any parse; unchanged by this fix and
  identical to the legacy import, but it is the volume that holds the database.
- The accepted `P3` (full-backup restore at `annotation.write`) still holds:
  reproduced (`200`, `is_full_backup: True`) and not widened — the 403 exemption
  reads the stored `format` and the claim still happens after the 403 check.
