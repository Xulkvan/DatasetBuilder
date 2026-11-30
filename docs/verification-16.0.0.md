# V16.0.0 — verification summary

**Date:** 2026-11-30
**Branch:** `V16-Beta`
**HEAD at verification:** `17878d82ebef0429bdbbedfa2964a40ff4a615cd`
**Scope:** the nine release blockers fixed in this session, plus the full fast
suite, lint, types, UI-debt ratchet, i18n, shell e2e and a browser matrix.

This file is the stable, sanitized record. Raw harness logs and one-off
evidence folders are not referenced and are not required to reproduce any
result below.

---

## 1. Gates

| Gate | Command | Result |
|---|---|---|
| Fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | **741 passed, 3 skipped** |
| Target release tests | `py -3.13 -m pytest -q tests/test_autolabel_access.py tests/test_autolabel_debug_unsupported_class.py tests/test_backfill_original_dims.py tests/test_display_privacy_failclosed.py tests/test_route_permissions_16.py tests/test_api_v2_upload_original_dims.py tests/test_sam_cancel.py tests/test_display_image.py` | **69 passed** |
| JS contracts | `npm run test:js` | **150 pass, 0 fail** |
| Strict types | `npm run typecheck:features` | exit 0, no diagnostics |
| Lint | `py -3.13 -m ruff check .` | **All checks passed** |
| Types (legacy) | `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | **94 errors in 14 files** = `mypy-baseline.txt` (94) |
| UI debt ratchet | `python scripts/check_ui_rules.py` | OK; every delta 0 or lower |
| i18n | `python scripts/check_i18n.py` | OK, 0 new untranslated strings (baseline 0) |
| Whitespace | `git diff --check` | clean |

Ratchet detail at this HEAD: `emoji 0/0`, `inline_css 286/300`,
`important_css 64/64`, `patch_tags 266/267`, `raw_hex_css 48/79`,
`cyrillic_html 0/0`, `window_globals 513/516`, `main_js_lines 11939/12306`.

The three skips are environmental: two need
`prometheus-fastapi-instrumentator`, one needs symlink support.

## 2. Blockers and the tests that pin them

| # | Blocker | Fix location | Regression test |
|---|---|---|---|
| 1 | IDOR in autolabel | `app.py::autolabel_debug`, `routers/autolabel_batch.py::batch_autolabel_start` | `tests/test_autolabel_access.py` (8) |
| 2 | Manual blur ignored crop/pan/zoom | `js/features/display-crop.js`, `js/features/blur-draw.js`, `js/main.js` | `tests/js/display-crop.test.mjs` (new geometry cases) |
| 3 | Backfill wrote content size to `original_*` | `scripts/backfill_original_dims.py` | `tests/test_backfill_original_dims.py` (4) |
| 4 | Debug `replace` with unsupported class | `app.py::autolabel_debug` | `tests/test_autolabel_debug_unsupported_class.py` (2) |
| 5 | New routes missing from RBAC | `services/route_permissions.py` | `tests/test_route_permissions_16.py` (5) |
| 6 | Fail-open blur / thumbnail | `services/display_image_service.py`, `routers/images.py` | `tests/test_display_privacy_failclosed.py` (10) |
| 7 | Right-click keypoint ignored crop | `js/canvas.js`, `js/features/keypoint-hit.js` | `tests/js/keypoint-hit.test.mjs` (5) |
| 8 | `original_*` missing on ingest | `routers/api_v2.py`, `cli.py`, `services/stream_service.py` | `tests/test_api_v2_upload_original_dims.py` (1) |
| 9 | Hygiene | `style.css`, `tests/test_reduced_motion.py` | `git diff --check` |

### Team-mode access checks (blocker 1 and 5)

- Annotator on a foreign project's image → 403, model never called.
- Annotator on another annotator's image → 403.
- Annotator on an assigned image → 200 with the stub model invoked.
- Batch start with a foreign `project_id` → 403 and `BATCH_STATE` back to `idle`.
- Batch start with a foreign `image_id` → 403, no worker thread.
- Batch with mixed-project ids → 400, no worker thread.
- Permitted batch → 200 and the worker receives exactly the validated ids.
- Local mode batch → 200 (no auth regression).
- `GET /api/images/{id}/display` and `POST /api/images/{id}/sam_cancel` reach
  their handlers in team mode (admin and assigned annotator); `sam_cancel` on a
  foreign image stays 403.

The same set plus `tests/test_idor.py` (9 files) ran as **74 passed**.

### Privacy checks (blocker 6)

- A raised blur-region query propagates as `BlurRegionError`.
- `/thumb` (v1 and v2) and `/display` answer **503** on that error and never
  return the model bytes.
- A real region plus a forced v2 generation failure → 503, not the raw asset.
- A confirmed empty region set keeps the normal thumbnail path working.
- `db=None` (pure-helper path) still returns `[]`.

### Geometry checks (blockers 2 and 7)

- Landscape 1920×1080 (`padY = 140`): a drag from the top of the photo yields
  `y = 140/640`, not 0; a full-viewport drag yields the content rect only.
- Portrait (`padX = 140`) mirrors it.
- Zoom 2 and a pan offset still land in the 640 space.
- A drag inside the padding collapses to a zero-size rect.
- Right-click: the keypoint under the pointer is chosen for landscape,
  portrait, zoom 2 and pan; a far click returns -1 (remove-last behaviour).

## 3. Browser checks

Isolated demo instance (not the operator's working instance), Chrome 158 over
CDP. The page was loaded fresh in every cell.

| Width | Theme | Language | Console errors | Horizontal overflow |
|---|---|---|---|---|
| 1280 | light | ru | 0 | 0 |
| 1280 | dark | ru | 0 | 0 |
| 1440 | light | ru | 0 | 0 |
| 1440 | dark | ru | 0 | 0 |
| 1920 | light | ru | 0 | 0 |
| 1920 | dark | ru | 0 | 0 |
| 1280 | light | en | 0 | 0 |

`document.documentElement.lang` followed the stored locale (`ru`/`en`) and
`data-theme` followed the stored theme.

Reduced motion: `prefers-reduced-motion: reduce` matched, the sampled button's
`transition-duration` was `0s`, and the layout kept zero overflow.

Shell e2e (`npm run test:e2e:shell`): **9/9**. An earlier run reported 8/9
because the Escape-drag scenario checked `.c-drag-ghost` at 200 ms; the ghost
was still in the DOM at that instant. The immediate rerun passed 9/9. The
scenario is pre-existing e2e timing, outside this diff (no drag/rail file was
touched).

## 4. Not verified

- **PyInstaller build and smoke test:** not run.
- **Real model inference:** all autolabel tests stub the model; no weights were
  loaded.
- **Browser scenario for manual blur and skeleton right-click:** unit-tested
  geometry only.
- **CLI and RTSP `original_*`:** code-reviewed; no test (the stream worker is a
  live capture loop and the CLI path has no clean seam without heavy mocking).
- **`npm run test:e2e:fixes`:** aborted at scenario 2 (Shift+N/Ctrl+Z, outside
  this release set).
- **PostgreSQL/MySQL matrix:** SQLite only in this session.

## 5. Known accepted debt

28 legacy modals and the inline-SVG tail, 32px rows deferred to a traced PR,
mypy at the 94-error baseline, and the physical touch-device check.
