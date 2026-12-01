# fix-2 — 2026-12-01-import-pose-datasets

- **Round:** 2 (last allowed), closing `audit-2.md` (1 P1 + 1 P2) and
  `security-2.md` (1 P1 + 4 P2)
- **Contract:** `docs/agents/runs/2026-12-01-import-pose-datasets/brief.md`
  (incl. `## Round 2 delta`) and the fixer prompt's five-item list
- **Base:** `23fb1e5`, branch `feat/import-pose-datasets`, uncommitted working tree
- **Interpreter:** `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- No server was started; `:8000` and `:8010` were not touched. Nothing committed.
  `visual-audit-1.md`'s pre-existing renderer/i18n P2s were not touched.

## Status

done

All five items are `fixed`; none is rejected. No P3 was taken.

## Findings closed

### 1. `P1` (audit-2 P1, security-2 F-2) — `services/cvat_service.py:122` — a non-finite CVAT `<image width>` reached `int()` and 500'd after the image commit

What I changed: `parse_cvat_xml` now validates the frame the same way
`parse_coco_detailed` does before the `_src_w`/`_src_h` conversion —
`math.isfinite(iw) and math.isfinite(ih)` and
`0 < iw <= MAX_SOURCE_DIM and 0 < ih <= MAX_SOURCE_DIM`
(`services/cvat_service.py:126-130`). A junk `<image>` is skipped with
`continue`; the rest of the XML is still parsed and the import completes. The
bound is `MAX_SOURCE_DIM` imported from `services/zip_import_service.py`, not a
second constant (no import cycle: `zip_import_service` imports `cvat_service`
lazily inside `_process_dataset_zip`).

How I verified it: `tests/test_cvat_real.py::TestCvatHostileFrameSize` — five
new tests: `test_parse_cvat_xml_skips_a_non_finite_width` (parametrised
`1e400`, `-1e400`, `nan`, `inf`), `test_parse_cvat_xml_skips_an_absurd_width`
(`1e20`), `test_import_survives_a_non_finite_frame_size` (end-to-end
`_process_dataset_zip`) and
`test_endpoint_answers_200_and_leaves_no_half_import` (`POST
/api/projects/{id}/import` through a `TestClient`). Live reproduction of the
audit's cases through the endpoint:

```
coco: id=[1]                 HTTP 200  images=1 anns=0 format=coco
coco: image_id=[1]           HTTP 200  images=1 anns=0 format=coco
coco: category_id=[1]        HTTP 200  images=1 anns=1 format=coco
coco: file_name=123          HTTP 200  images=1 anns=0 format=coco
coco: width=1e400            HTTP 200  images=1 anns=0 format=coco
coco: skeleton 1e400         HTTP 200  images=1 anns=1 format=coco
coco: width=nan              HTTP 200  images=1 anns=0 format=coco
cvat: width=1e400            HTTP 200  images=1 anns=0 format=cvat
cvat: width=nan              HTTP 200  images=1 anns=0 format=cvat
cvat: width=-1e400           HTTP 200  images=1 anns=0 format=cvat
photo zip + nested json      HTTP 200  images=1 anns=0 format=images_only

all 2xx: True
```

(The audit measured `HTTP 500 images=1 anns=0` for the three CVAT cases, the
`id`/`image_id`/`category_id` cases and the nested `json`.)

### 2. `P1` (security-2 F-1) / `P2` (audit-2) — `services/zip_import_service.py:390-413` — every candidate COCO payload was retained for the whole request

What I changed: `_scan_coco_files` now decodes each candidate, reduces it to a
metadata dict and releases it (`_coco_summary`: `stems`, `ann_count`,
`has_keypoints`; `has_keypoints` is the flag the pose-dedupe decision needs, so
it replaces the old full-payload look at `categories[].keypoints`). Selection
consumes summaries (`_select_coco_files(paths, summaries=None)`; a path missing
from the map is still read, so a direct call works), the pHash decision reads
`has_keypoints` (`_coco_carries_keypoints(summaries, selected)`), and the
selected files are decoded once more at insertion
(`parse_coco_detailed(path, default_label=…)` with no `data=` argument). Peak is
therefore one payload, not the sum.

How I verified it: memory A/B in one process, identical fixture —
`tests/test_import_coco_keypoints.py::test_coco_scan_keeps_one_payload_at_a_time`
pins the shape (three files vs one file, peak and retention); the measurement
script (below) produced:

```
3 COCO JSONs          : 29.2 MB total (9.7 MB each)
one payload decoded   : peak 63.8 MB
OLD: hold every JSON  : peak 171.8 MB, retained after return 162.0 MB (dict of 3 payloads)
NEW: scan only meta   : peak 64.4 MB, retained after return 0.95 MB (3 summaries)
```

Request level, same 3-split archive (29.2 MB of JSON inside a 0.4 MB zip —
`_process_dataset_zip`, own SQLite, in-process `tracemalloc`):

```
request, payloads NOT held (now) : peak 390.1 MB
request, payloads held (old)     : peak 550.8 MB
delta                            : 160.8 MB
both runs imported 6 / 6 annotations from 3 files
```

The "payloads held" arm keeps one decoded payload per candidate alive for the
whole call — exactly what `data_by_path` did — so the 160.8 MB is the retention
this finding named, removed without changing any imported data. Base `23fb1e5`
on the same archive peaks at 65.1 MB because it keeps no keypoints and decodes
one file at a time; the residual 390.1 MB of the current tree is the parsed
box/keypoint dicts the Phase-1 parser builds for every stem (12 000 stems in this
synthetic fixture, 11 994 of them unmatched), which is a pre-existing cost this
finding did not name and this fix does not change (see "New risk introduced").

Two consequence notes, both deliberate:

- `tests/test_import_coco_keypoints.py::test_import_parses_each_coco_file_once`
  is re-based on the new design: a *selected* candidate is decoded twice (summary
  + insertion), a skipped one once. The test keeps its name and still pins an
  exact count (`len(calls) == 2`, `set(calls.values()) == {2}`), so it is neither
  loosened nor made impossible to fail; the memory property is pinned separately
  by the new test above. Two passes is also below the base's 3–4.
- `docs/adr/0022-…` §10 describes the old single-parse cache. `docs/**` is
  outside this round's file list, so the ADR sentence is now stale — one line for
  the owner (§"New risk introduced" of `fix-1` is likewise superseded).

### 3. `P2` (security-2 F-4) — `services/zip_import_service.py:214` — a deeply nested `.json` raised `RecursionError` out of the unconditional scan

What I changed: `_read_coco_json` catches `RecursionError` and `MemoryError`
alongside `OSError`/`ValueError` (the only path that decoded before format
detection), and `_find_keypoint_schema_json` got the same two exceptions for its
`json.loads`.

How I verified it:
`tests/test_import_coco_keypoints.py::test_import_ignores_a_deeply_nested_json`
(a photo zip with `notes.json = "[" * 100000`); live: `HTTP 200
images=1 anns=0 format=images_only` (the audit measured `HTTP 500 images=0`
where base answered 200). `detect_format` already swallowed it via
`except Exception`.

### 4. `P2` (security-2 F-3) — `services/zip_import_service.py:404` — the 256 MB COCO cap was bypassed through `detect_format` + the `src` fallback

What I changed: both `.json` loops of `detect_format` now skip a file above
`MAX_COCO_JSON_BYTES` (with a log line) instead of decoding it to sniff the
format, and the `selected = [src]` fallback in `_process_dataset_zip` is gated by
the new `_coco_file_within_cap(src)`, so an over-cap file can no longer be
decoded by the parser after the scan refused it. The second guard also covers a
`None`/missing `src`.

How I verified it:
`tests/test_import_coco_keypoints.py::test_coco_file_over_the_size_cap_is_never_decoded`
(counts `_read_coco_json` calls: none). Live with the cap lowered to 200 KB and
a 409 868-byte `ann.json`, the same branch the audit used:

```
coco scan: ann.json is over the per-file size cap
detect_format: ann.json is over the per-file size cap; not read
detect_format: ann.json is over the per-file size cap; not read
ann.json bytes       : 409868  cap 204800
HTTP                 : 200
body                 : format=images_only images=1 anns=0 files selected=[]
_read_coco_json calls: []
```

The audit's run logged the cap warning and then decoded the same file twice
(response `HTTP 200 format=coco imported_images=1`). Behaviour change recorded
under "New risk introduced": an archive whose only annotation JSON is over the
cap is now imported as images-only instead of annotations-included, which is what
"a single annotation JSON larger than this is not read" already claimed.

### 5. `P2` (security-2 F-5) — `services/zip_import_service.py:265` — an unhashable `images[].id` raised after the image commit

What I changed: ids that become dict keys go through `_coco_ref` (scalar
`str`/`int`/`float`, else `None` → entry skipped) for `images[].id`,
`categories[].id`, `ann["image_id"]` and `ann["category_id"]`; `file_name` goes
through `_coco_text` (non-string → `""`), which also removes the `TypeError`
that `_split_name_ext` raised on a numeric name. A junk `category_id` costs the
keypoints only — the box still imports, which is the least surprising outcome.

How I verified it:
`tests/test_import_coco_keypoints.py::test_import_skips_an_unhashable_image_id`
and `::test_import_skips_unhashable_image_and_category_ids` (three junk variants
plus a scalar-id control that still imports its annotation); live endpoint:
`id=[1]` → 200/0 anns, `image_id=[1]` → 200/0, `category_id=[1]` → 200/1,
`file_name=123` → 200/0 (the audit measured `HTTP 500` for all four).

## Findings rejected

none — all five are confirmed by the reports' own evidence and are fixed.

## Files changed

`services/zip_import_service.py` — metadata-only COCO scan (`_coco_summary`,
`_coco_summary_for`, `_coco_file_within_cap`), `_coco_ref`/`_coco_text` guards,
`RecursionError`/`MemoryError` in both JSON readers, cap in `detect_format` +
the `src` fallback, re-parse of the selected files at insertion.
`services/cvat_service.py` — finite/range guard before `int(iw)`, `MAX_SOURCE_DIM`
reused.
`tests/test_import_coco_keypoints.py` — new: one-payload scan, over-cap file never
decoded, nested `.json`, unhashable ids (2 tests); re-based:
`test_import_parses_each_coco_file_once`.
`tests/test_cvat_real.py` — new `TestCvatHostileFrameSize` (5 tests) + the
`local_client`/limiter fixtures and two helpers.

## Verification

```
& $py -m pytest -q tests/test_import_coco_keypoints.py tests/test_import_yolo_pose.py tests/test_keypoint_schema_service.py tests/test_behavior_aliases.py tests/test_flip_by_names.py tests/test_import_schema_permission.py tests/test_zip_bomb.py tests/test_cvat_real.py
→ 145 passed in 57.63s

& $py -m pytest -q -m "not slow and not ml"
→ 917 passed, 1 skipped in 245.02s (0:04:05)
  (re-run: 917 passed, 1 skipped in 250.86s; skip: tests/test_imports.py:76
   symlink not supported)

& $py -m pytest -q tests/test_import_cancel.py tests/test_import_cancel_409.py tests/test_permissions.py tests/test_idor.py tests/test_path_traversal.py tests/test_display_image.py tests/test_smart_import.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
→ 92 passed in 19.32s

& $py -m ruff check .
→ All checks passed!

& $py -m mypy app.py services/ routers/ --ignore-missing-imports
→ Found 93 errors in 14 files (checked 67 source files)
  (| mypy_baseline filter → fixed: 0, new: 0, unresolved: 93 — identical to the
   audit-2 baseline; no entry for zip_import_service / cvat_service /
   keypoint_schema_service)

& $py scripts/check_ui_rules.py
→ emoji 0/0, inline_css 286/300, important_css 64/64, patch_tags 266/267,
  raw_hex_css 48/79, cyrillic_html 0/0, window_globals 513/516,
  main_js_lines 11933/12306
  OK: no UI debt regression.

& $py scripts/check_i18n.py
→ OK: no new untranslated strings (legacy baseline: 0).
```

`main_js_lines` is `11 933` — unchanged (the brief's hard maximum). No `.env`
exists (`Test-Path .env` → `False`), so `tests/test_health.py` had no
`/api/metrics` 503. `scripts/check_agent_roster.py` → `agent roster: clean
(8 agents, 7 subagents)`.

Regression proof on the real archive — read-only replay of
`%TEMP%\pdb-mendeley\pig_pose_estimation.zip` (257 682 189 bytes) through
`_safe_extract_zip` → `_scan_coco_files` → `_select_coco_files` →
`parse_coco_detailed` → `schema_from_coco_category`, throw-away temp dir and
SQLite DB, no import into `:8010`:

```
archive bytes        : 257682189
json entries         : 7
candidates           : 7  scan peak 8.1 MB, summaries 412 stems (1.68s)
retaining all (old)  : peak 15.2 MB
selected             : cluster_selection/annotation/cluster_selection.json,
                       vitpose_train_val_test/test/annotation/vitpose_test.json,
                       vitpose_train_val_test/training/annotation/vitpose_train.json,
                       vitpose_train_val_test/validation/annotation/vitpose_val.json
skipped              : vitpose_train_val_test/training/annotation/vitpose_train_occ-filtered.json,
                       vitpose_train_val_test/training/annotation/vitpose_train_old.json,
                       vitpose_train_val_test/validation/annotation/vitpose_val_side-only.json
images (unique stems): 193
annotations (deduped): 1737 (exact duplicates removed: 0)
carries keypoints    : True
schema points        : 22
schema roots         : ['Neck']
Neck parent          : None
Snout parent         : Neck
first 6 names        : ['Snout', 'Neck', 'Base left ear', 'Base right ear', 'Tip left ear', 'Tip right ear']
```

4 selected, 3 skipped, 1737 annotations, 22 points, `Neck` as root — the brief's
Phase-1 acceptance numbers, unchanged by this round. The archive's 7 JSONs are
5.62 MB in total (largest `vitpose_train.json`, 2.68 MB); the scan peaks at
8.1 MB, i.e. proportional to the largest file and not to the 5.62 MB sum
(retaining all seven cost 15.2 MB), and retained memory after the scan is the
metadata only.

The measurement scripts live outside the repository
(`%TEMP%\pdb-fix2\{mem,hold_ab,base_ab,replay,hostile,cap}.py`); nothing under
`scripts/` was added and no product file outside the round's list was touched.

## New risk introduced

Selected COCO files are now JSON-decoded twice per import (metadata pass +
insertion) — CPU only, bounded memory, and still fewer decodes than base; the
code now also refuses an over-cap `.json` for Label Studio detection, and
`services/cvat_service.py` imports `MAX_SOURCE_DIM` from `services.zip_import_service`
(no import cycle, but the two modules are now coupled through that constant).
