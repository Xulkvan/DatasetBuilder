# audit-3 — 2026-12-01-import-pose-datasets

- **Round:** 3 (code audit, delta verification of `fix-2`)
- **Contract:** `docs/agents/runs/2026-12-01-import-pose-datasets/brief.md` (all 408 lines,
  incl. `## Round 2 delta`)
- **Inputs read:** `audit-2.md` (my previous report), `fix-2.md` (claims, verified),
  `security-2.md`, `gate.md`, `AGENTS.md`, `docs/adr/0022-dataset-import-keypoints.md`,
  and the touched code read in full: `services/zip_import_service.py`
  (`_read_coco_json`, `_coco_ref`, `_coco_text`, `_coco_stems`, `_coco_summary`,
  `parse_coco_detailed`, `_scan_coco_files`, `_select_coco_files`, `_coco_file_within_cap`,
  `_coco_summary_for`, `detect_format`, `_coco_carries_keypoints`, `_read_pose_yaml`,
  `_find_keypoint_schema_json`, `_process_dataset_zip`), `services/cvat_service.py`
  (whole diff), `tests/test_cvat_real.py`, `tests/test_import_coco_keypoints.py`.
- **Base:** `23fb1e5`, uncommitted working tree on `feat/import-pose-datasets`.
- **Interpreter:** `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`.
- No server started, `:8010`/`:8000` not touched, no product file edited, nothing staged or
  committed. Scratch probes and the "pre-fix" control copy live in
  `%TEMP%\pdb-audit3\` (outside the repo).

## Verdict

`PASS WITH NOTES`

Both previous blocking findings are closed and the fix introduced no regression in the
code-audit area. `audit-2` P1 (CVAT non-finite `<image width>` → 500 after the image
commit) is fixed with the same validation the COCO parser uses, `MAX_SOURCE_DIM` is reused
instead of a second constant, and 7 new tests cover it; reverting the guard in a scratch
copy makes 6 of them fail. `audit-2` P2 (every COCO payload retained for the whole request)
is fixed: the scan keeps only `{stems, ann_count, has_keypoints}` and the peak is now
proportional to one payload — measured independently at 1.13× the one-file peak, while the
old shape (`json.load` of every candidate into a dict) is 2.4×. Selection semantics are
unchanged (verified on the real Mendeley archive: 4 selected / 3 skipped / 193 stems /
1737 annotations / 22 points / `Neck` root). `RecursionError`, `MemoryError`, over-cap
files on *every* path (instrumented `json.load`: zero calls), unhashable `images[].id` and
numeric `file_name` all answer 200 on the touched tree.

Four `P3` notes, no `P1`/`P2`. One of them is a test-strength gap: the over-cap test counts
only `_read_coco_json` and therefore does not pin the `detect_format` leg it was written
for (the property itself holds — I measured it with an instrumented `json` module).

## Tree-SHA256

```
sha256:9fc9d5addfb5b6747b847eac7c738a937535f21e26e36a3a136cff98bba0858a
```

`& $py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`
— identical to the hash the orchestrator named and to `gate.md:119`. Re-run after writing
this report: identical (the report is under the excluded path).

## Acceptance re-check

### The fix's blast radius (claim: only 2 modules + 2 test files moved)

**pass.** `git diff --numstat` against audit-2's recorded numbers isolates exactly three
tracked files: `services/zip_import_service.py` `829→917` insertions (`+88`, deletions
unchanged at 62), `services/cvat_service.py` `8→17`/`2→3` (`+9/-1`), `tests/test_cvat_real.py`
`0→135` (`+135`). Every other tracked file is byte-identical to what audit-2 measured
(`app.py` 39/21, `file_service.py` 30/1, `behavior_service.py` 14/16, …), and the untracked
`tests/test_import_coco_keypoints.py` is the fourth file. File mtimes agree: only
`cvat_service.py` (12:31), `zip_import_service.py` (12:34), `test_import_coco_keypoints.py`
(12:36) and `test_cvat_real.py` (13:04) fall in the fix window, before `fix-2.md` (13:12);
`services/file_service.py` is 05:43, `app.py` 11:43, `models.py`/`config.py`/`security.py`/
`requirements.txt` 05:19. `git diff --check` → no output, `EXIT=0`.

### audit-2 P1 — CVAT non-finite/absurd `width`/`height`

**pass (closed).** `services/cvat_service.py:126-130` now rejects
`not (math.isfinite(iw) and math.isfinite(ih))` and anything outside
`0 < dim <= MAX_SOURCE_DIM` with `continue` *before* `src_w, src_h = int(iw), int(ih)`;
`MAX_SOURCE_DIM` is imported from `services.zip_import_service` (`:15`), no second constant.
No import cycle: `python -c "import services.cvat_service"` → `cvat-only import OK 1000000`,
`python -c "import services.zip_import_service"` → `zis-first import OK 1000000`,
`python -c "import app"` → `app import OK`.

Independent probes (own DB, own temp dir):

```
width=1e400   height=720    -> parsed={}      width=nan  height=720 -> parsed={}
width=inf     height=720    -> parsed={}      width=-1e400 height=720 -> parsed={}
width=100000000000000000000  height=720 -> parsed={}
width=1280    height=1e400  -> parsed={}      width=0    height=720 -> parsed={}
width=-5      height=720    -> parsed={}
mixed (1 hostile <image> + 1 good) -> {'good': 1}     # the rest of the XML is still parsed
```

End-to-end `_process_dataset_zip` on the same zips (import 200, no exception, DB state = the
reported state):

```
width=1e400  status=ok fmt=cvat imported=1 anns=0 db_images=1 db_anns=0
width=nan    status=ok fmt=cvat imported=1 anns=0 db_images=1 db_anns=0
width=-1e400 status=ok fmt=cvat imported=1 anns=0 db_images=1 db_anns=0
```

The *image* is kept (it is a valid frame); the un-remappable `<image>` annotation record is
skipped, exactly as COCO `width=1e400` behaves (`imported=1 anns=0`). No half-import: no 500,
nothing written that the response does not report. `tests/test_cvat_real.py::TestCvatHostileFrameSize`
(7 tests, incl. the endpoint test asserting `HTTP 200`) passes.

Differential proof (scratch copy `%TEMP%\pdb-audit3\prefix`, guard reverted to
`if not stem or iw <= 0 or ih <= 0: continue` + `src_w, src_h = int(iw), int(ih)`;
the repo itself untouched):

```
FAILED tests/test_cvat_real.py::TestCvatHostileFrameSize::test_parse_cvat_xml_skips_a_non_finite_width[1e400]
FAILED …[nan]   FAILED …[inf]   FAILED test_parse_cvat_xml_skips_an_absurd_width
FAILED test_import_survives_a_non_finite_frame_size
FAILED test_endpoint_answers_200_and_leaves_no_half_import
7 failed, 3 passed      (OverflowError: cannot convert float infinity to integer)
```

(`[-1e400]` passes without the fix — the pre-existing `iw <= 0` guard already caught it; not
a weakening.)

### audit-2 P2 — COCO scan retains one payload at a time; selection unchanged

**pass (closed).** `_scan_coco_files` decodes, reduces to `_coco_summary` (`stems`,
`ann_count`, `has_keypoints`) and `del`s the payload; `_select_coco_files(paths, summaries)`
consumes summaries (`_coco_summary_for` only reads when a path is missing from the map);
`_process_dataset_zip:1311-1319` re-reads the *selected* files once at insertion; the pHash
decision reads `has_keypoints` (`_coco_carries_keypoints`).

Independent memory A/B, same fixture in one process (3 × 9.6 MB JSON):

```
scan 1 file  : peak 61.6 MB  retained 4.08 MB
scan 3 files : peak 69.9 MB  retained 12.33 MB     (ratio 1.13)
old shape (json.load every candidate into a dict): peak 165.9 MB
```

Retention is now the summary dicts (stem strings: 12.3 MB for 126 000 stems), not payloads.
Real archive (257 682 189 bytes, SHA-256 `C63EC850…7A36`, matches the brief):

```
scan: 7 candidates, peak 8.5 MB, retained 0.09 MB, 1.82s
sum of stems in summaries: 412   (audit-2: retaining all seven peaked at 15.2 MB)
has_keypoints: True for all 7
selected: cluster_selection.json, vitpose_test.json, vitpose_train.json, vitpose_val.json
skipped : vitpose_train_occ-filtered.json, vitpose_train_old.json, vitpose_val_side-only.json
carries keypoints (pHash decision): True
stems 193  annotations 1737  deduped 0   schema points 22  roots ['Neck']  Snout parent Neck
```

Selection semantics unchanged, proven two ways: (a) the real-archive result is identical to
audit-2's and to `gate.md`; (b) a synthetic Mendeley-shaped tree gives the same 4/3 split
whether `_select_coco_files` is called with the summaries or with `summaries=None`
(`same without summaries: True True`). `test_import_keeps_every_pose_frame_despite_phash`,
`test_import_coco_without_keypoints_still_dedupes` and
`test_import_photo_archive_keeps_phash_dedupe` still pass, so the owner's Round-2 pHash
decision is intact.

### `RecursionError` / `MemoryError` from a hostile JSON

**pass.** `_read_coco_json` catches `(OSError, ValueError, RecursionError, MemoryError)`;
`_find_keypoint_schema_json` the same around its `json.loads`.

```
_read_coco_json("["*100000)          -> None        (raw json.loads -> RecursionError)
end-to-end photo zip + notes.json x100000 + keypoint_schema.json x100000:
   status=ok fmt=images_only imported=1 anns=0
_read_coco_json under a json module that raises MemoryError -> None
_find_keypoint_schema_json under the same fake -> {}   (dir and file both)
```

### 256 MB cap on every path, including `detect_format` and the `src` fallback

**pass.** `MAX_COCO_JSON_BYTES` is checked in `_scan_coco_files:457`, in both `.json` loops of
`detect_format:939/962` (with a `log.warning`), and the `selected = [src]` fallback is gated
by `_coco_file_within_cap(src)` (`:1298`). Instrumented with a proxy `json` module counting
`load`/`loads` calls (cap lowered to 200 B, a 15 508-byte zip with a real `ann.json`):

```
cap=200B -> json.load calls: []   json.loads calls: []
response: status=ok fmt=images_only imported=1 anns=0 selected=[] skipped=[]
within cap -> json.load calls: ['ann.json', 'ann.json']   anns=1
```

i.e. **no** decoder touched the over-cap file on any path (`detect_format` included, which
uses `json.load` directly and is therefore invisible to `fix-2`'s own test — see P3-1).

### Unhashable `images[].id` / numeric `file_name` skipped, not 500

**pass.** `_coco_ref` gates `images[].id`, `categories[].id`, `ann["image_id"]`,
`ann["category_id"]`; `_coco_text` gates `file_name`.

```
images.id=[1]      status=ok fmt=coco imported=1 anns=0
image_id=[1]       status=ok fmt=coco imported=1 anns=0
category_id=[1]    status=ok fmt=coco imported=1 anns=1    (box kept, keypoints lost — as documented)
file_name=123      status=ok fmt=coco imported=1 anns=0
control            status=ok fmt=coco imported=1 anns=1
```

Same as the fix report's live table; the differential copy (with the reader exceptions
reverted) shows the companion nested-JSON test failing there, so the F-4 test is live.

### Brief acceptance 1–14 (re-verified on this tree)

1. **Fast suite green** — **pass**: `917 passed, 1 skipped in 254.50s` (skip
   `tests/test_imports.py:76`, symlink). No `.env` in the worktree, no `/api/metrics` 503.
2. **Five new test files with the §5.16 names** — **pass**: present and green; the six import
   test files are `128 passed` per `gate.md` and `123 + 5` = my audit-2 count plus the new COCO
   tests.
3. **Regression set green** — **pass**: 13-file run below, `189 passed`.
4. **Mendeley import 194/1737/22** — **not verifiable by code audit** (orchestrator owns
   `:8010`; he re-ran it, `gate.md:84-96`). Read-only replay on the real archive this round:
   4 selected / 3 skipped / 193 stems / 1737 annotations / 22 points / `Neck` root — unchanged.
5. **22 keypoints on a 1280×720 frame, 640×360 centred, light/dark/3 widths** — **pass at unit
   level, rendering not verifiable by code audit** (`visual-auditor` owns it; the remap code
   did not move this round).
6. **Schema `source = custom`, 22 points, highest-degree root** — **pass** (replay above).
7. **`kpt_shape [22,3]`, real `flip_idx`, `kpt_names`** — **pass** (files did not move;
   `test_flip_by_names` + `test_import_yolo_pose` green).
8. **Behaviour on a Mendeley-shaped pose** — **pass at unit level** (`test_behavior_aliases`),
   manual annotation check is the orchestrator's.
9. **COCO without keypoints → no schema; existing schema kept** — **pass**.
10. **Round-trip does not move coordinates** — **pass**
    (`test_reimporting_our_own_coco_export_does_not_move_coordinates`).
11. **`check_ui_rules` ≤ preflight, `check_i18n` 0** — **pass**, exact output below
    (`main_js_lines` 11 933/12 306, all counters at or below preflight).
12. **ruff clean, no new mypy entries** — **pass**: `All checks passed!`,
    `fixed: 0, new: 0, unresolved: 93`.
13. **`check_agent_roster.py` green** — **pass**: `agent roster: clean (8 agents, 7 subagents)`.
14. **ADR-0022 + README row + IMAGE-PIPELINE** — **pass** (unchanged this round; see P3-3 for
    the documentation gap the fix left).

Round-2 delta (`## Round 2 delta`, "Additional acceptance for this round"):

- **Annotator gets `schema_created=false`/`schema_replaced=false`; manager gets the schema** —
  **pass**: untouched this round (`app.py` mtime 11:43, byte-identical to audit-2),
  `test_import_schema_permission.py` green.
- **A `data.yaml`/`keypoint_schema.json` above the cap is ignored, not read** — **pass**
  (`test_zip_bomb.py` green, file unchanged since fix-1).
- **Non-finite/absurd dims skipped instead of a 500, no half-import** — **pass** now for both
  COCO and CVAT (P1 above).
- **Two concurrent pose imports → 2xx, one schema row** — **pass at service level**; the HTTP
  variant remains **not verifiable by code audit** (no server may be started).
- **`app.py` +~18 lines, authorised exception; nothing else moved** — **pass**: 39/21 this
  round too, `app.py` 3 458 lines.

### Phase creep and golden contracts

**pass.** The delta touches only import internals: no endpoint, no router, no i18n key
(`check_i18n` 0), no schema-format change, no migration (`models.py` untouched), no new
dependency (`requirements.txt` untouched), no CSP/CSRF/RBAC change (`security.py` untouched),
`letterbox()`/`FIXED_SIZE`/`LETTERBOX_ORDER`/`_build_letterbox_meta` untouched
(`services/file_service.py` mtime 05:43), no `js/**` change this round, no runtime CDN.
Response fields are the §5.14 set; the only behaviour change is the recorded one (an archive
whose only COCO JSON is over the cap now imports as `images_only`).

## Findings

### P1

none.

### P2

none.

### P3

- **P3 — `tests/test_import_coco_keypoints.py:879-903` — `test_coco_file_over_the_size_cap_is_never_decoded`
  does not actually pin the `detect_format` leg it was written for: it counts
  `zis._read_coco_json` calls, while `detect_format` sniffs JSON through the plain
  `json.load`.** Why it matters: F-3's whole point was "the cap was bypassed by
  `detect_format` + the `src` fallback"; the test would still pass if `detect_format` read
  the over-cap file, because the response would be identical (`fmt=coco`, `selected` gated,
  0 annotations). The property itself **does** hold — I measured it with a proxy `json`
  module (zero `load` calls with cap=200 B, see "Checks I ran") — so this is test strength,
  not a defect. Correct fix: monkeypatch a proxy over the module's `json` (as the probe
  does) or assert on a counter that both readers share, and keep an `images_only`-vs-`coco`
  assertion. Evidence: fix-2 never claims the counter covers `detect_format`; the docstring
  says "Never decoded, not even to sniff the format" while the assertion only proves
  "never decoded by `_read_coco_json`".
- **P3 — `services/zip_import_service.py:487-492` (`_coco_summary_for`) — the summary cache
  miss path reads the file with no cap check.** Why it matters: every in-request caller
  passes a map filled by `_scan_coco_files`, so the path is unreachable from the route
  today; but `_select_coco_files(paths, summaries=None)` (used directly by tests and by any
  future caller) would decode an arbitrarily large JSON through `_read_coco_json`, which
  checks nothing. Correct fix: `if not _coco_file_within_cap(path): return None` at the top
  of the miss branch. Evidence: `_coco_file_within_cap` exists one screen above and is the
  guard used everywhere else; `_coco_summary_for` is the only reader that skips it.
- **P3 — `services/zip_import_service.py:1294-1302` — an archive that contains *only* variant
  annotation files still imports one of them, and the response lists the same file as both
  selected and skipped.** Verified live: a zip with a single `annot/pig_train_old.json`
  (and its frame) answers `fmt=coco imported=1 anns=1 selected=['annot/pig_train_old.json']
  skipped=['annot/pig_train_old.json']`. Why it matters: the brief's rule "variants of one
  labelling are dropped" is silently inverted for this shape, and the two response lists
  contradict each other — a user cannot tell that the file they were told was skipped is the
  one their annotations came from. Pre-existing (the `if not selected and src:` fallback is
  round-1 code; this round only added the cap gate to it), so not a regression. Correct fix:
  fall back only when selection produced no *candidates* (`not selected and not skipped`), or
  keep the fallback and drop the path from `skipped`. Evidence: probe output above,
  `_select_coco_files` returns `([], [pig_train_old])` for that tree.
- **P3 — `docs/adr/0022-dataset-import-keypoints.md` §6/§10 — the metadata-only COCO scan is
  undocumented, and `fix-2.md`'s stated doc debt does not exist.** `fix-2` says "ADR §10
  describes the old single-parse cache"; §10 is about the yaml/schema byte caps and §6 about
  split selection — neither mentions a cache, so nothing in the ADR is stale, but the new
  design decision (scan keeps metadata only, selected files are decoded twice, peak is one
  payload) and the F-3 behaviour change (over-cap JSON is never sniffed, so such an archive
  imports as `images_only`) are now recorded only in a run report. `docs/**` was outside the
  round's file list, so this is for the owner: one paragraph in §10 keeps the ADR honest.
  Evidence: grep of the ADR for `кэш|один раз|повторно|декод|parse_coco|_read_coco_json` →
  three hits, all about `_src_*`, the 640 re-import and "schema once", none about parsing.

### Round-2 items still open, unchanged and non-blocking

- P3s from audit-2 (test tautology in `test_keypoint_schema_service.py`, the 13 blank lines,
  unused `_DEFAULT_PARENT_BY_NAME`, the unguarded `pose_yaml_extras` call in both YOLO
  writers, `#` in `_read_pose_yaml`, silent `MAX_POSE_YAML_LINES` stop, `visibility == 0.0`,
  `print(file=f)` in `train_service`) — all in files this round did not touch; still open,
  still not blocking.
- `MAX_POINTS_PER_CATEGORY = 300` truncates silently; `_scan_coco_files` retention is now
  O(total stems) (12.3 MB for 126 000 stems) rather than O(1) — both accepted by design.

## Checks I ran

```
& $py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md
  → sha256:9fc9d5addfb5b6747b847eac7c738a937535f21e26e36a3a136cff98bba0858a

git status --short        → 16 M + 10 ?? (audit-2 had 15 M + 10 ??; the new M is
                            tests/test_cvat_real.py) — all inside the brief's ownership list
git diff --stat           → 16 files changed, 1376 insertions(+), 141 deletions(-)
git diff --numstat        → zip_import_service 917/62, cvat_service 17/3, test_cvat_real 135/0;
                            every other file identical to audit-2's numbers
git diff --check           → no output, EXIT=0

& $py scripts/check_ui_rules.py
  → emoji 0/0, inline_css 286/300, important_css 64/64, patch_tags 266/267,
    raw_hex_css 48/79, cyrillic_html 0/0, window_globals 513/516,
    main_js_lines 11933/12306 — OK: no UI debt regression. EXIT=0
& $py scripts/check_i18n.py            → OK: no new untranslated strings (legacy baseline: 0). EXIT=0
& $py scripts/check_agent_roster.py    → agent roster: clean (8 agents, 7 subagents). EXIT=0

& $py -m ruff check .                  → All checks passed! EXIT=0
& $py -m mypy app.py services/ routers/ --ignore-missing-imports | mypy_baseline filter
  → Found 93 errors in 14 files (checked 67 source files); fixed: 0, new: 0, unresolved: 93

& $py -m pytest -q -m "not slow and not ml"
  → 917 passed, 1 skipped in 254.50s (0:04:14)
    SKIPPED [1] tests/test_imports.py:76: symlink not supported
& $py -m pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py \
    tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py \
    tests/test_flip_by_names.py tests/test_import_schema_permission.py \
    tests/test_cvat_real.py tests/test_zip_bomb.py tests/test_import_cancel_409.py \
    tests/test_display_image.py tests/test_smart_import.py tests/test_ui_rules.py \
    tests/test_design_tokens.py tests/test_i18n_contract.py
  → 189 passed in 80.29s

js/main.js                 → 512 151 bytes, LF 11 933, CRLF 11 933, line 4806 =
                             "await loadKeypointSchema(currentProjectId, true); await loadImages();"
app.py                     → 3 458 lines (39/21, the authorised +18)
Test-Path .env             → False

# differential: guards reverted in %TEMP%\pdb-audit3\prefix (repo not touched)
& $py -m pytest -q tests/test_cvat_real.py::TestCvatHostileFrameSize \
    tests/test_import_coco_keypoints.py::test_import_ignores_a_deeply_nested_json \
    ::test_import_skips_an_unhashable_image_id ::test_coco_file_over_the_size_cap_is_never_decoded
  → 7 failed, 3 passed
    6 × TestCvatHostileFrameSize (OverflowError: cannot convert float infinity to integer)
    1 × test_import_ignores_a_deeply_nested_json (RecursionError … decoding a JSON array)
```

Independent probes (own SQLite, own `DATA_ROOT`, no server; scripts in `%TEMP%\pdb-audit3\`):

```
CVAT hostile sizes (8 variants)   → all skipped, no exception; mixed XML keeps the good frame
CVAT end-to-end 1e400/nan/-1e400  → status=ok fmt=cvat imported=1 anns=0 db_images=1 db_anns=0
COCO scan memory 3 × 9.6 MB       → peak 69.9 MB vs one file 61.6 MB (1.13×);
                                    old shape 165.9 MB; retained 12.33 MB of summaries
Real Mendeley archive (read-only) → 7 candidates, peak 8.5 MB, retained 0.09 MB, 412 stems,
                                    4 selected / 3 skipped / 193 stems / 1737 anns / 22 points
RecursionError / MemoryError      → caught in both readers; photo zip with "["*100000 → 200
Per-file cap (proxy json module)  → cap=200 B → 0 json.load / 0 json.loads calls, 200
                                    images_only; within cap → 2 loads, 1 annotation
Unhashable ids / numeric name     → 200 for all four variants, control still imports
Import order / cycles             → cvat-first, zis-first and `import app` all OK
```

## Notes for the owner

- `fix-2`'s "New risk introduced" is accurate and worth knowing: an archive whose only COCO
  JSON is over 256 MB now imports as `images_only` (annotations silently absent, `coco_files_selected: []`
  in the response, one `log.warning`). The alternative (413) is arguably friendlier.
- The over-cap/`MemoryError` behaviour was measured with a lowered cap and a fake `json`
  module, not with a real >256 MB JSON or a real OOM — same technique as `security-2`, and
  the branch is identical.
- The variant-only fallback (P3-3) is the only place where the response can contradict
  itself; it predates this round and no acceptance bullet covers it.
- `tests/test_cvat_real.py` gained a module-level autouse fixture that reaches into
  `services.rate_limiter._limiter_import._buckets` under a broad `except Exception: pass` —
  harmless, but a private-attribute reach that a future limiter refactor will break silently.
