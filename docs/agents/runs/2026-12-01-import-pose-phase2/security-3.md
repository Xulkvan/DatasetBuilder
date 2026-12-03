# Security audit — Phase 2 import schema-conflict (import-pose-phase2), round 3 (final)

## Mode

diff. Range `6093f9f` → working tree on `feat/import-pose-datasets-p2`
(13 modified files + `routers/imports.py`, `js/features/import-dataset.js`,
`tests/test_import_inspect_phase2.py`, `tests/js/dialog-choice.test.mjs`,
`docs/adr/0023-*.md`, `docs/agents/runs/…` untracked). Round 3 re-tests the
round-2 findings against the fixer's claims in `fix-2.md` and threat-models the
round-2 delta itself (member counting, placeholder condition, retention refusal,
`..` segments, `zlib.error`). Every number below is my own measurement unless it
says "fixer".

## Verdict

`FAIL` — every round-2 finding is closed as written, but the round-2 fix
introduced a new unbounded-work path: the name-level file/directory conflict
check is O(depth²) per member, so a 120 KB archive costs 5.44 s and a 0.6 MB
archive 22.66 s of a sync worker thread — the same class as the `P1` this round
closed (25–119 s for 1.8–2.0 MB), at ~3× the time per uploaded byte and growing
with name length. Two items are only partially closed: the round-2 placeholder
flood is back with one `.txt` member, and the member-count fix now refuses a
legitimate archive at the cap boundary that `commit` still accepts. Two `P3`
error-path leaks are new. No `P0`, no confidentiality or integrity finding, no
new server surface, no path escaped `IMPORT_DIR` in any probe.

## Scope covered

Documents read: `AGENTS.md`, `SECURITY.md`, `brief.md`, `security-2.md`,
`fix-2.md`, ADR-0023 §2/§8, and the whole changed inspect/retention code in
context (`routers/imports.py` 1-471, `services/zip_import_service.py`
1121-1531, `_safe_extract_zip`, `_resolve_limits`) plus the new tests.

| Area | Method |
|---|---|
| auth / CSRF on the three routes | unchanged in the delta; `security.py`, `route_permissions.py` and the three route rules re-read; the round-1 probes (anon → 401 with `X-Requested-With`, 403 without; logged-in without the header → 403) re-run green in `test_permissions`/`test_route_permissions_16` |
| RBAC (`replace` gate) | code re-read: the 403 now runs after `_resolve_inspection` and before `_claim_inspection`, so the token survives; `test_annotator_cannot_replace_but_can_keep` green; one-shot claim re-probed with two threads |
| IDOR (token ↔ project ↔ user) | re-read `_resolve_inspection`/`_claim_inspection`; two-user endpoint probe (annotators 1 and 2 on separate projects) |
| path traversal / zip-slip | 8-name matrix through the endpoint (POSIX, Windows, `.. `, ignored extensions, plus 3 legitimate `..`-in-segment names); after-scan of `IMPORT_DIR` and of the scratch parents for every request |
| zip-bomb / unbounded work | cost matrix over member classes: 20 000 dirs (flat, depth-4), 9 999 dirs + annotation, 10 000/10 001 junk members, 10 000 pure images, 1 `.txt` + 9 999 images, deep-name archives (1 and 5 members at ~60 000 chars), 50k/200k/600k-member central directories |
| stored XSS | no JS byte changed in round 2 (tree hash matches `fix-2.md`); server values reach the DOM through `detailText()`/`textContent` only — re-read, not re-probed |
| secret leakage | the new log lines carry the member name and the exception *class* only; 429/400/500 bodies re-read for paths (none) |
| reliability: races | 2 threads / same token (commit), commit vs cancel, 2 threads / cap 1 (retention), cross-user inspects |
| reliability: error paths | ENOSPC on `makedirs`, corrupt deflate on the first and on the *second* member, corrupt image payload at commit, budget refusal with and without an own archive |

SSRF and API v2 are untouched by this diff (unchanged from round 1 and not
re-audited). Browser/AX rendering is `visual-audit`'s; no UI byte changed in
round 2, which I confirmed by recomputing the tree hash.

## Findings

### Closed in round 3 (verified)

- **`P1` (r2) — directory members uncounted and doing `realpath` + `makedirs`**
  → **closed**. Pass 1 walks names only and counts every member
  (`services/zip_import_service.py:1249-1266`); pass 2 does `continue` for a
  directory (`:1296-1298`); parents are created by the file that lands in them.
  Evidence: flat 20 000 dirs, 1 777 802 B → `413 error.zipTooManyFiles` in
  **0.22 s** (was 200 in 25.04–33.98 s); depth-4 20 000 dirs, 2 017 802 B →
  413 in **0.11 s** (was 200 in 119.25 s); 9 999 dirs + `ann.json`, 878 133 B →
  200 `coco` in **0.11 s** (directories skipped without a syscall); 10 001
  members → 413 in 0.06 s; legitimate COCO (5 images) → 200 in 0.16 s,
  legitimate YOLO (`data.yaml`, 2 placeholders, 2 labels) → 200 `yolo`
  images=2 annotations=2 in 0.06 s.
- **`P2` (r2) — image placeholders cost 15 s for a 1 MB upload** → **closed for
  the shape it measured, still open for a crafted one** (see `P2` below).
  Evidence: 10 000 zero-byte `img/N.jpg`, 997 802 B → 200 `images_only`
  images=10000 in **0.27 s** (was 15.08 s); 1 `.txt` + 9 999 images → 13.00 s.
- **`P3` (r2) — retention evicted another user's archive** → **closed**. Two
  annotators (ids 1 and 2 on separate projects): A inspects, B inspects three
  times → A's token and file alive after each, A's `commit` → 200, the store
  ends with B's two archives only. Seeded foreign 3 000 B with the budget at
  3 001 → `429 error.rateLimitedImport`, foreign token and file intact, and the
  request's own archive deleted.
- **`P3` (r2) — budget was check-then-insert** → **closed**. Cap 1, two threads
  behind a barrier → both 200, exactly **1** live entry, 441 B (was 2 live,
  2 090 B against 1 567); the insert and both checks run under
  `_INSPECTIONS_LOCK` (`routers/imports.py:156-181`).
- **`P3` (r2) — `../evil.bin` blessed by inspect** → **closed**. `ann.json` +
  `../evil.bin` → `400 error.zipDangerousPath` in 0.15 s; `a/../../evil.bin`,
  `..\evil.bin`, `..\..\evil.json`, `.. /evil.json` → 400; nothing outside
  `IMPORT_DIR` created, no scratch dir left.
- **`P3` (r2) — `OSError` → 400 with no log** → **closed, as scoped**.
  `makedirs` failing `ENOSPC` → 400 `error.invalidZip` and exactly one warning,
  `inspect: cannot extract ann.json: OSError`; no leftovers. `ENOSPC` still maps
  to 400, which `fix-2.md` records as a deliberate owner decision.
- **`P2` (audit-2) — corrupt deflate → 500** → **closed**. First compressed byte
  flipped: raw read raises `zlib.error`; endpoint → `400 error.invalidZip` in
  0.15 s with `inspect: cannot extract broken.json: zlib.error`; the same with
  the corrupt member *second*, after a valid member was already extracted →
  400, one log line, `IMPORT_DIR` unchanged (scratch dir removed).
- **One-shot token, re-checked after the retention rewrite**: two concurrent
  `commit`s on one token → `200` + `404 error.importInspectInvalid`,
  `_process_dataset_zip` calls = 1; cancel during a running commit → `404`,
  archive present at the end of the import, commit `200`, archive gone after.

### Open / new

P1 — services/zip_import_service.py:1276-1280 — the name-level file/dir conflict check is O(depth²) per member, so a 120 KB archive pins a worker for 5 s
Exploit: authenticated `annotation.write` POSTs a zip to `/api/projects/{id}/import/inspect` containing one member named `0y/` + `x/`×29 999 + `y` (~60 000 chars, ~30 000 segments, 0 bytes of data) — 120 102 B → `200 images_only` in **5.44 s**; five such members, 600 422 B → **22.66 s**
Impact: sync endpoint, one anyio worker thread blocked per request (`_limiter_import` allows 5 per 600 s, so five 22 s requests are available at once → ~113 s of worker time from 3 MB); linear in member count and quadratic in name length, so 10 000 members at the 65 535-byte name limit (~1.31 GB, under `MAX_IMPORT_BYTES`) buys ~11 h of a worker and ~655 MB of Python strings for `regular_names` — about three times the time per uploaded byte of the `P1` this round closed
Evidence: TestClient, isolated `DATA_ROOT`, `MAX_EXTRACTED_FILES=10 000`, `MAX_IMPORT_BYTES=2048 MB`: `deep names len=60000 count=1 zip=120102 B -> 200 images_only 5.44 s`; `count=5 zip=600422 B -> 200 22.66 s`; the loop alone (same name set) `prefix-loop count 1 segments 30001 -> 3.99 s`, `count 5 -> 19.6 s`, while five flat 60 000-char names (`…zzzz`, one segment) → `0.0 s`
Fix: refuse a member whose name exceeds a small cap in pass 1 (a real dataset path is < 260 chars on Windows; 4 096 is generous) with 400 `error.invalidZip`, or replace the prefix loop with a trie/prefix-set built in O(total name bytes); add a regression test that a 60 000-char member name is refused, or answered, in well under a second

P2 — services/zip_import_service.py:1284-1306 — one `.txt` member re-enables the per-image placeholder flood, so a 1 MB upload still costs 13 s
Exploit: `annotation.write` POSTs 1 zero-byte `labels/only.txt` + 9 999 zero-byte `img/N.jpg` (997 808 B) → `200 yolo images=9999` in **13.00 s**; `has_text_member` is attacker-controlled, so the expensive branch is one member away from the cheap one
Impact: the round-2 `P2` is only closed for the pure-image shape; an archive with no data at all still buys 13 s of a shared worker thread (`_limiter_import` allows 5 per 600 s), bounded by the 10 000-member cap but not by payload size; the "genuine YOLO archive pays this" rationale does not hold, because the trigger is a 0-byte `.txt`, not a real label set
Evidence: `pure images x10000 997802 B -> 200 images_only images=10000 0.27 s`; `1 txt + images x9999 997808 B -> 200 yolo images=9999 13.00 s`; `IMPORT_DIR` delta: only the retained `_inspect_*.zip`
Fix: do not create one file per image even in the YOLO branch — record the image names and let `_find_yolo_label_dirs`/`detect_format` work from the member list, or cap placeholders (e.g. 1 000) and report the rest from the count; the acceptance measurement is this probe, not the pure-image one

## Reliability findings

P2 — services/zip_import_service.py:1249-1250 — the cap counts members but `commit` counts files, so inspect refuses an archive at the cap that the import still accepts
Exploit: a legitimate YOLO dataset with 5 000 images + 5 000 labels + explicit `images/` and `labels/` directory entries = 10 002 members → inspect `413 error.zipTooManyFiles` ("более 10000 файлов") while `_safe_extract_zip` counts 10 000 regular files and imports it; reproduced minimally: 10 000 `aN.json` + `images/` → inspect 413 (0.06 s), the same archive through `_safe_extract_zip` → extracted, 10 001 top-level entries, no exception
Impact: a dataset at the documented 10 000-file cap that carries directory entries cannot use the new dialog route at all, while the legacy `/import` (and the commit step it hands off to) would accept it; the error text says "files" while counting members, so the user cannot tell what to remove
Evidence: `10000 members -> 200 images_only 0.27 s`, `10001 members -> 413 0.06 s`, `10000 files + images/ -> inspect 413 error.zipTooManyFiles 0.06 s`, `same archive via _safe_extract_zip -> OK (10001 top-level)`
Fix: count non-directory members against `MAX_EXTRACTED_FILES` (directories are now O(1) and cannot spin the walk), keep the `len(members)` guard at a multiple of the cap only as a central-directory bound, and word the 413 as the file cap it enforces

P3 — routers/imports.py:164-173 — evict-then-refuse drops the caller's own token and leaves its zip on disk
Exploit: the caller owns a 2 000 B archive, another user holds 3 000 B, the byte ceiling is monkeypatched from 4 GiB to 3 440 for the probe → a new inspect (441 B) pops the caller's own entry, re-checks, still refuses → `429 error.rateLimitedImport`; own token gone (`own token alive: False`), own file still present (`own file alive: True`)
Impact: the caller loses a token they were told is valid (their next `commit` is 404) and the archive stays on the volume until the 24 h startup sweep; the `evicted` list is unlinked only after a successful insert, so the refusal path skips it; bounded to the caller's own ≤2 archives per saturation episode, no cross-tenant effect
Evidence: `budget=3440 (foreign 3000 + new 441 - 1), own 2000 present -> 429 error.rateLimitedImport 0.15 s`, `own token alive: False`, `own file alive: True`, no retention log line
Fix: either unlink the evicted entries before raising (move the `for entry in evicted: _unlink_inspection(...)` into a `finally` around the critical section, or collect and unlink before `raise`), or compute the decision without popping first and evict only when the insert will succeed

P3 — services/zip_import_service.py:1550-1553 — a corrupt *image* payload passes inspect and turns commit into a 500, which contradicts the accepted note in `fix-2.md`
Exploit: zip with a valid `ann.json` + `photo.png` whose first deflate byte is flipped → inspect `200` with a token (images are never read), `commit` → **500** ("Внутренняя ошибка. Код для поддержки: 2b63ab3c"), because `_safe_extract_zip` reads the member and only `BadZipFile` is caught
Impact: a merely malformed archive is reported as a server error on the new route, after the token was claimed; no data loss and no leftovers (token, archive and scratch dir are all removed), but `fix-2.md`'s acceptance ("not reachable through the new flow: inspect reads the same members first") is false for image members, so the deferred item needs the corrected rationale and should be scheduled
Evidence: TestClient with `raise_server_exceptions=False`: `inspect -> 200`, `commit -> 500 {"detail":"Внутренняя ошибка. Код для поддержки: 2b63ab3c"}`, `token left: False | archive left: False`, `IMPORT_DIR delta: []`; the server log shows `zlib.error: Error -3 while decompressing data` from `_safe_extract_zip`
Fix: catch `(zlib.error, RuntimeError)` next to `BadZipFile` in `_process_dataset_zip`'s extract block and answer 400 `error.invalidZip`, or read the image payloads during inspect (they are already skipped for cost, so the handler is the cheaper fix); add the corrupt-`photo.png` case to the test

Not a finding (measured for the brief): the member cap is checked *after* `zipfile` parses the central directory, so a huge directory costs linear parse time before the 413 — 50 000 members/4.4 MB → 0.40 s, 200 000/17.8 MB → 1.08 s, 600 000/53.8 MB → 3.01 s; the upload of those bytes dominates, so the ratio is not an amplifier and no change is needed beyond the `..`/length checks.

## Checks I ran

- `pytest -q tests/test_import_inspect_phase2.py` → `31 passed in 5.79s` (fixer claimed 31 collected; confirmed, no skips)
- `pytest -q` over the round-1 security set (`test_ssrf`, `test_idor`, `test_xss`, `test_csp`, `test_csrf`, `test_path_traversal`, `test_zip_bomb`, `test_permissions`, `test_download_limit`, `test_login_xff`, `test_safe_http_client`, `test_route_permissions_16`) → `97 passed in 25.19s`
- `pytest -q` over `test_import_inspect_phase2`, `test_import_schema_permission`, `test_import_coco_keypoints`, `test_import_yolo_pose`, `test_import_cancel`, `test_import_cancel_409`, `test_smart_import`, `test_cvat_real`, `test_keypoint_schema_service`, `test_backup_async` → `116 passed in 10.34s`
- `node --test tests/js/dialog-choice.test.mjs` → `9 pass / 0 fail`
- `python -m ruff check routers/imports.py services/zip_import_service.py` → `All checks passed!`
- `python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md` → `sha256:68893d48b9980fadf628b2fde2b5a293b62d97e21c0a5235fc32fc1813892066`, identical to `fix-2.md` (round 2 changed no file outside its report)
- `python scripts/check_i18n.py` → `OK: no new untranslated strings`; `python scripts/check_ui_rules.py` → `main_js_lines 11815` (unchanged), `OK: no UI debt regression`; `git status --short` → the same file set as round 2, my only addition is this report
- Probes (TestClient, isolated `DATA_ROOT`/`DB_PATH`, `METRICS_AUTH=off`, scripts under `%TEMP%`, not in the repo): directory cost matrix, 10 000/10 001/10 002-member boundary, pure-image and `1 txt + N images` floods, deep-name loop (1 and 5 members, plus an isolated loop benchmark), central-directory sizes, traversal matrix, `zlib.error` on the first and second member, ENOSPC, retention refusal with/without an own archive, cap-1 race, two-user eviction, one-shot token and commit-vs-cancel, corrupt image payload at commit; `20+` requests, every one followed by an `IMPORT_DIR` set-difference check, and a full `DATA_ROOT` walk after the traversal matrix (no file named `evil*`, no `pdb_inspect_*` dir)
- `pip-audit -r requirements.txt` → **not installed** (`No module named pip_audit`); `semgrep` → **not installed** (`No module named semgrep`, not on PATH)
- `:8010` was not contacted, restarted or stopped; `:8000` not touched; no product file, test or baseline was modified

## Not verified

- The real 2 GB acceptance archive (orchestrator-owned). The cost numbers are measured on synthetic archives up to 54 MB; the per-name and per-member rates are what scale, and the 10 000-deep-name case is arithmetic from the measured 4 s per 65 KB name, not a completed run (it would take hours).
- Multi-worker deployment: the store, the budget and the limiter are in-process by design (ADR-0023 §2), so per-process only; not tested.
- Dependency advisories and SAST: `pip-audit` and `semgrep` are not installed.
- The 4 GiB budget refusal at production sizes: reproduced by monkeypatching the ceiling (4 GiB of real fixtures is out of scope); the code path is the same.
- Browser/AX behaviour of the dialog (no UI byte changed in round 2; `visual-audit-2` owns it).

## Notes for the owner

- `file_count > max_files` at `services/zip_import_service.py:1265` is now dead code — `len(members) > max_files` at `:1249` subsumes it; keep one.
- The new warning line prints the attacker-chosen member name unescaped (`inspect: cannot extract %s`), so a name with CRLF forges log lines; same pattern as the legacy `skip non-regular file in zip`, so P3 hardening at most.
- The 429 refusal reaches the UI as `error.importFailed` + the translated limiter text; acceptable, but the dialog cannot tell "the shared budget is busy" apart from "you import too often".
- ADR-0023 §2 documents "the just-written zip is deleted" on refusal, which holds; it says nothing about the evicted own archive that the refusal leaves behind (`P3` above).
