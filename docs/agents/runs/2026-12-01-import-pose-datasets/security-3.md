# Security audit — import-pose-datasets (mode: diff, round 3 / delta verification of fix-2)

- Run: `2026-12-01-import-pose-datasets` / round 3
- Diff: `23fb1e5` → working tree (`feat/import-pose-datasets`)
- `Tree-SHA256`: `sha256:9fc9d5addfb5b6747b847eac7c738a937535f21e26e36a3a136cff98bba0858a`
  (`scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`;
  matches the value given in the brief, and was unchanged after every run below)
- Interpreter `…\.venv\Scripts\python.exe` (3.13.1). No server was started; `:8000` and `:8010`
  were not touched. `Test-Path .env` → `False` before the suite (the `run.py` artifact is absent).
- Delta since `security-2`: only `services/zip_import_service.py`, `services/cvat_service.py`,
  `tests/test_import_coco_keypoints.py`, `tests/test_cvat_real.py` per the brief; re-read those and
  everything they reach. Nothing was staged or committed; the tree hash proves the working tree did
  not move during the audit.

## Mode

diff

## Verdict

`PASS WITH NOTES`

The round-2 `P1` (F-1) and all four `P2` (F-2 … F-5) are closed, with reproductions below. No new
authentication, session, CSRF, RBAC, IDOR, XSS, SSRF, traversal, secret-leak or API-v2 issue was
introduced by the fix. One **pre-existing** reliability `P2` (quadratic multi-file selector) was
found in the path the fix touches; it is not a regression of fix-2 and does not reopen any round-2
finding — details under *Reliability findings*.

## Scope covered

| Area | Method | Result |
|---|---|---|
| F-1 / COCO scan memory (round-2 `P1`) | `_scan_coco_files` peak + retention, 1 vs 3 files and 3 × 60 000-stem splits, `tracemalloc`; read the summary-only cache and the re-parse at insertion | closed |
| F-2 / CVAT non-finite frame size (round-2 `P2`) | live `TestClient` import for `1e400`, `nan`, `-1e400`, `1e20`, plus the scalar control; direct `parse_cvat_xml`; read `services/cvat_service.py:116-130` | closed |
| F-3 / 256 MB cap bypass (round-2 `P2`) | cap lowered to 200 KB with a 246 043-byte COCO JSON: `_read_coco_json` call counter through the whole import, `detect_format` on the same dir, the `src` fallback | closed |
| F-4 / deeply nested JSON (round-2 `P2`) | photo zip + `notes.json = "[" * 100000` through the endpoint; read the two `except` tuples | closed |
| F-5 / unhashable ids (round-2 `P2`) | four endpoint payloads (`images[].id`, `image_id`, `category_id`, numeric `file_name`) + scalar control; read `_coco_ref` / `_coco_text` | closed |
| S-1 permission gate (round-2 closed) | `_process_dataset_zip(..., can_manage_schema=False/True)` against a fresh project; read `app.py:148-166` and all nine call sites; `pytest tests/test_import_schema_permission.py` | still closed, no bypass |
| S-2 byte caps (round-2 closed) | 3 MB `keypoint_schema.json` through `_find_keypoint_schema_json`; `_read_pose_yaml` untouched by fix-2 | still closed |
| R-2 single-parse (round-2 closed) | `test_import_parses_each_coco_file_once` re-read: still pins exact counts (`len(calls) == 2`, `set(calls.values()) == {2}`), not weakened; memory property pinned separately | still closed (2 decodes per selected file) |
| dedupe branch / `keep_pose_frames` | read `_coco_carries_keypoints` against the new summaries (`has_keypoints`); `test_import_keeps_every_pose_frame_despite_phash` and the photo/no-keypoint dedupe tests | behaves as specified |
| response fields | read every producer; live response bodies for the hostile imports; `coco_files_selected` and `coco_files_skipped` are `tmp_dir`-relative, `schema_backup` is a basename | no path/secret leak |
| new import coupling | `services/cvat_service.py:17` imports `MAX_SOURCE_DIM` from `zip_import_service`; checked for an import cycle (the importer's `cvat_service` import stays lazy at `:1331`) | no cycle, 917 tests green |
| hostile numeric/type inputs in the touched parsers | CVAT box/skeleton coordinates at `1e400`, COCO keypoint/bbox/annotations junk and nested keypoint lists, all through the endpoint | all `200`, no exception |
| selector / dedupe branch reliability | measured `_select_coco_files` scaling and end-to-end imports with many split files | new `P2` below (pre-existing) |

**Round-2 findings — closure evidence**

| # | Finding | Status | Reproduction (this round) |
|---|---|---|---|
| F-1 | `P1` aggregate COCO payload retention | **closed** | 1 file 3.7 MB → peak 22.1 MB / retained 3.1 MB; 3 files 11.1 MB → peak **28.3 MB** / retained **9.2 MB** (3 summaries). 3 × 60 000-stem splits, 33.5 MB total → peak 76.5 MB, retained 15.1 MB. Peak is one payload + metadata, not the sum (round 2: peak 331 MB / retained 308 MB). |
| F-2 | `P2` CVAT non-finite width → 500 after commit | **closed** | endpoint, one 64×64 JPEG + XML: `width=1e400` → `200 images=1 anns=0`, `nan` → `200/1/0`, `-1e400` → `200/1/0`, `1e20` → `200/1/0`, `720` → `200/1/1`; `parse_cvat_xml` returns no stems for the junk sizes and 1 box for the control. |
| F-3 | `P2` 256 MB cap bypassed by `detect_format` + `src` fallback | **closed** | cap 204 800, `ann.json` 246 043 B: `coco scan: … over the per-file size cap`, `detect_format: … not read` ×2, import `200 images=1 anns=0 format=images_only selected=[]`, **`_read_coco_json` calls = 0**; `detect_format` on an over-cap-only dir → `(None, None)`, 0 reads. |
| F-4 | `P2` nested JSON `RecursionError` escaped the scan | **closed** | `{photo.jpg, notes.json="["*100000}` → `200 images=1 anns=0 format=images_only` (round 2: `500 images=0`). `_read_coco_json` now catches `RecursionError`/`MemoryError` (`:221`), same for `_find_keypoint_schema_json` (`:718`). |
| F-5 | `P2` unhashable id 500 after the image commit | **closed** | `images[].id=[1]` → `200 images=1 anns=0`; `image_id=[1]` → `200/1/0`; `category_id=[1]` → `200/1/1` (box kept, keypoint dropped); `file_name=123` → `200/1/0`; scalar control → `200/1/0` with 1 keypoint. No 500. |

S-1 … S-3 / R-1 … R-3 / round-1 `P3` stayed closed: `can_manage_schema=False` → `schema_created=false`,
`schema_replaced=false`, `schema_points=17`, `keypoints_imported=0`, `ProjectKeypointSchema` rows `0`;
`can_manage_schema=True` → `created=true`, 2 points, 2 keypoints, 1 row. A 3 MB `keypoint_schema.json`
is ignored (`{}` in 0.001 s).

## Findings

`none` — no new authentication, session, CSRF, RBAC, IDOR, XSS, SSRF, path-traversal, secret-leak or
API-v2 issue was found in the fix. Hostile inputs in the touched parsers all answer `200`:
CVAT box/skeleton coordinates at `1e400` (`200 images=1 anns=1`, values clamped by the importer),
CVAT frame size at `1e6` (`200/1/1`), COCO keypoints `[1e400, nan, 2]` (`200/1/1`), COCO bbox
`[1e400, …]` (`200/1/0`), `annotations` as a string (`200/1/0`), nested keypoint lists (`200/1/1`).
No new outbound call, no new file path, no new response field carrying a server path.

## Reliability findings

```
P2 — services/zip_import_service.py:536 — the COCO split selector groups candidates with an O(files² × stems) pairwise scan and no candidate ceiling (pre-existing: introduced with the multi-file selector before round 2; fix-2 only changed how summaries reach it)
Exploit: authenticated POST /api/projects/{id}/import of a small zip whose entries are many disjoint COCO split files (one real image, 400 stems per file, no keypoints): 300 files / 1.37 MB → 19.0 s, 600 / 2.74 MB → 41.4 s, 1200 / 5.48 MB → 101.8 s on one worker. `_select_coco_files` alone (summaries precomputed, no JSON decode) measured 0.160 s / 0.686 s / 2.778 s / 11.309 s at 150/300/600/1200 files — 4.0–4.1× per doubling.
Impact: one ordinary-looking upload occupies a request worker for minutes and the parse/summary path holds ~450 MB (tracemalloc peak 449.1 MB for 480 000 unmatched stems). The caps do not bound it usefully: 10 000 extracted files × 10 GB is allowed, and the selector is superlinear in file count, so a ~25 MB archive extrapolates to tens of minutes. On a single-worker self-hosted deployment this is a denial of service for every user for the duration; no data is corrupted.
Evidence: `%TEMP%\opencode\sec3\selector.py` → n=150/300/600/1200 ⇒ 0.160/0.686/2.778/11.309 s; `%TEMP%\opencode\sec3\selzip.py` → 300 files/1.37 MB 18.98 s, 600/2.74 MB 41.39 s; `selzip3.py` → 1200/5.48 MB 101.8 s (`selected=1200 unmatched=479999`); `selzip2.py` (tracemalloc on) → 303.2 s, peak 449.1 MB. Code: `groups = [...]` scans every existing group per candidate (`:537-549`), each `_substantial_overlap` intersects the full stem sets (`:507-513`).
Fix: replace the pairwise group scan with union-find keyed on shared-stem hashes (or bucket candidates by a stem hash before comparing), and refuse an archive above a candidate-file ceiling (e.g. 256) with a 413 before selection; the per-file caps stay as they are.
```

The finding is not a regression of fix-2: the grouping loop is unchanged since the round-2 tree; the
round-2 audit read `_select_coco_files` only for its variant-marker behaviour and did not measure its
cost. It is reported here because the round-3 brief asks for measurement of the paths the fix reaches
and the reliability lens names "unbounded work" explicitly.

## Checks I ran

- `scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md` → `sha256:9fc9d5addfb5b6747b847eac7c738a937535f21e26e36a3a136cff98bba0858a` (before and after; matches the brief)
- `Test-Path .env` → `False`
- `pytest -q tests/test_import_coco_keypoints.py tests/test_cvat_real.py tests/test_import_schema_permission.py tests/test_keypoint_schema_service.py tests/test_import_yolo_pose.py tests/test_zip_bomb.py` → **76 passed in 60.35s**
- `pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py tests/test_csp.py tests/test_csrf.py tests/test_path_traversal.py tests/test_zip_bomb.py tests/test_permissions.py tests/test_download_limit.py tests/test_login_xff.py tests/test_safe_http_client.py tests/test_route_permissions_16.py` → **97 passed in 74.70s**
- `pytest -q -m "not slow and not ml"` → **917 passed, 1 skipped in 241.86s** (skip: `tests/test_imports.py:76 symlink not supported`)
- `ruff check .` → **All checks passed!**
- `mypy app.py services/ routers/ --ignore-missing-imports` → **Found 93 errors in 14 files** (checked 67); filter for `zip_import_service|cvat_service|keypoint_schema_service` → **no hits** (same baseline as fix-2)
- `scripts/check_ui_rules.py` → **OK: no UI debt regression** (`main_js_lines 11933/12306`, `patch_tags 266/267`, others ≤ baseline)
- `scripts/check_i18n.py` → **OK: no new untranslated strings (legacy baseline: 0)**
- `scripts/check_agent_roster.py` → **agent roster: clean (8 agents, 7 subagents)**
- `python -m bandit -q -l -i services/zip_import_service.py services/cvat_service.py` → **0 high, 2 medium, 7 low** (unchanged; broad `except` around the metrics counter and `try/except/pass` guards)
- `pip-audit` → **not installed** (`No module named pip_audit`); `semgrep` → **not installed**; bandit CLI not on PATH (module 1.9.4 used via `python -m`). Nothing installed.
- In-process measurements (throw-away `DATA_ROOT`/SQLite, no server, `%TEMP%\opencode\sec3\*`): the F-1 A/B, the CVAT/CAP/nested/unhashable endpoint matrices, and the selector scaling above. All raw output is in `%TEMP%\opencode\sec3\measure.out.txt` and the scripts named in the finding.

## Not verified

- No live server and no browser: every HTTP observation is an in-process `TestClient` against a
  throw-away SQLite database. `:8000` and `:8010` were not touched, so `/api/import/status` polling
  and the UI half were not exercised.
- The 258 MB Mendeley archive was not re-imported; the acceptance numbers remain the orchestrator's
  step. The split-selection behaviour was exercised on synthetic archives only.
- An actual OOM was not produced: the memory figures are `tracemalloc` peaks, and the worker
  occupation is measured wall time on this machine (which is slow per file — likely AV scanning).
- R-3's cross-process behaviour (PostgreSQL/MySQL unique-constraint path) was not exercised; SQLite
  in-process only, as in round 2.
- F-3 was reproduced with the cap lowered to 200 KB (same branch, small fixture); a >256 MB JSON was
  not allocated.

## Notes for the owner

- Consequence of F-3, as fix-2 admits: an archive whose only annotation JSON is over 256 MB (COCO or
  Label Studio) is now imported as `images_only` with the annotations silently absent — only a log
  line, and `coco_files_skipped` does not list the file. A response field or a 413 would be clearer.
- `_read_coco_json` is uncapped by design; the cap lives at its four call sites (scan, both
  `detect_format` loops, the `src` fallback). Any future caller must repeat the gate.
- Summaries retain ~83 bytes per image until the request returns (~15 MB for 180 000 images
  measured); bounded by the per-file cap, but it is part of the same selector memory profile.
- `parse_cvat` at `services/zip_import_service.py:862` is a legacy wrapper with no route caller and
  still computes `float(width)` without the new `math.isfinite` guard; dead today, a trap tomorrow.
- ADR-0022 §10 still describes the removed single-parse cache (fix-2 already flagged; `docs/**` was
  outside its file list).
