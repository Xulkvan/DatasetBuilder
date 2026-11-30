# Milestone M3 — W4 (batch 1) + W5

**Date:** 2026-11-23 · **Branch:** `V16-Beta` · **Scope:**
`docs/16.0.0-plan.md` §5 (W4) and §6 (W5). W2/W3/W6/W7 were not touched.

**Status:** closed on the M3 gate (plan §9: “i18n contract + crop unit tests”).
W5 is complete. W4 shipped batch 1 — the format layer, the HTML attribute layer
and the emoji sweep; the legacy string migration is batch 2 and the global DoD
(`check_i18n.py` baseline 0) is a release gate, not this one. That split is
explicit, not a silent green.

---

## 1. What shipped

### W5 — photo display (complete)

| Item | File | Result |
|---|---|---|
| Crop maths, square thumb, display render, blur-before-crop, 64-entry render cache | `services/display_image_service.py` (new) | `crop_box`, `clamp_display_width`, `ensure_square_thumb`, `ensure_display_thumb`, `render_display` |
| `GET /api/images/{id}/display?w=` | `routers/images.py` | clamped/rounded 64–2000, ETag, 304; **`Cache-Control: no-cache`** (see §4) |
| `GET /api/images/{id}/thumb?v=2&size=` | `routers/images.py` | square content crop, 32–160, legacy `/thumb` unchanged, no-cache + ETag |
| Original dimensions in the list payload | `routers/images.py` | `original_width/height`; uploads persist them (they were dropped before) |
| Canvas viewport crop | `js/features/display-crop.js` (new), `js/canvas.js` | viewport = crop size, stage shifted by `-pad`, pointer→640 mapping, zoom/pan/zoom-to-selection |
| Rendering | `js/main.js`, `style.css` | rows use `thumb?v=2&size=96`, preview uses `/display?w=1200`, neutral `--surface-3` behind |
| Rollout flag | `config.py` | `UI_DISPLAY_CROP` (default on); off returns the full frame and no `original_*` |
| Legacy rows | `scripts/backfill_original_dims.py` | dry run on the QA copy: `total=1 confident=1 skipped=0 unsafe=0` |

The model asset, the 640 coordinate space, export metadata and `letterbox()`
are untouched. Cropping is a viewport transform only.

### W4 — i18n (batch 1)

- `js/i18n-format.js` (new): `plural`, `pluralForm`, `formatNumber`,
  `formatDate`, `formatBytes`, `formatDuration` with RU/EN CLDR rules,
  non-breaking spaces before units, tests in `tests/js/i18n-format.test.mjs`.
- HTML attribute layer: 122 attributes across 106 values carry
  `data-i18n-aria-label` / `data-i18n-tooltip` / `data-i18n-placeholder`;
  84 new keys in RU and EN in the same edit.
- Emoji sweep: 468 occurrences removed from `index.html`, `i18n.js`,
  `style.css`, `js/**`, `js/changelog.js` and the two server log strings.
  Product UI emoji = 0. The 23 left are CLI/dev scripts, one test comment and
  `.opencode/`.
- Contract test hardened: `_locale_keys()` now brace-matches the RU and EN
  blocks instead of slicing at `en: {`. This caught 86 RU keys that had been
  inserted outside the RU object and were invisible to `t()` while the old
  test passed.
- `pipeline.status.*` moved from a hardcoded Russian map to `t()` in the same
  edit (closed set + literal prefix, allowed by `docs/i18n-contract.md` §2).

---

## 2. Milestone gates (command → output)

Interpreter: `C:\Program Files\Python313\python.exe` (3.13, pytest 9.2.0).

```powershell
pytest -q -m "not slow and not ml"
# 463 passed, 3 skipped in 63.72s

pytest -q tests/test_ui_rules.py tests/test_design_tokens.py \
          tests/test_i18n_contract.py tests/test_i18n_completeness.py \
          tests/test_a11y_buttons.py tests/test_components_contract.py \
          tests/test_display_image.py
# 46 passed in 10.80s

pytest -q tests/test_display_image.py      # M3 crop gate
# 17 passed in 2.31s

npm run typecheck:features                 # exit 0
npm run test:js                            # tests 23, pass 23, fail 0
ruff check .                               # All checks passed!
mypy app.py services/ routers/ --ignore-missing-imports
# Found 116 errors in 20 files (checked 65 source files)
# baseline filter: baseline 116, now 116, NEW 0, FIXED 0
# services/display_image_service.py alone: Success: no issues found

python scripts/check_ui_rules.py
# emoji 23/23, inline_css 300/300, important_css 78/78, patch_tags 267/267,
# raw_hex_css 79/79, cyrillic_html 164/164, window_globals 517/517,
# main_js_lines 12433/12433 -> OK: no UI debt regression.

python scripts/check_i18n.py
# OK: no new untranslated strings (legacy baseline: 309).
```

Browser (isolated instance, clean reload at 1280×1024):

- Console: 1 message, the application's `[video/capabilities]` log; 0 errors,
  0 warnings, no CSP violations.
- Network: 103 requests, **103 × 200**, 0 failed, 0 4xx/5xx.
- `/display?w=1200` and `/thumb?v=2&size=96` return `no-cache` + `ETag`
  (verified with a no-store fetch and the response headers).

The skip reasons are unchanged from baseline: 2 Prometheus tests (package not
installed) and 1 symlink test on Windows.

---

## 3. Screenshots

`docs/design/baseline/` is git-ignored; paths below are local evidence.

### 3.1 W5 — isolated 500-image instance (`127.0.0.1:8010`)

| Artifact | What it proves |
|---|---|
| `2026-11-23-m3/main-light-1280.png` | 16:9 row: viewport 640×360, `pad_y=140`, photo fills it, no letterbox bars |
| `2026-11-23-m3/preview-light-1280.png`, `preview-dark-1280.png` | preview request `/display?w=1200`, natural 1200×675; content 694×391 inside a 726×391 box (16px side padding), ratio 1.778 |
| `2026-11-23-m3/w5-tall-light-1920.png` | uploaded 1080×1920, API returns `original 1080×1920`; viewport 360×640, `pad_x=140`, no fill |
| `2026-11-23-m3/w5-tall-preview-light-1920.png` | tall preview: natural 1200×2133, rendered 460×762, ratio 0.562 (9:16) |
| `2026-11-23/w5-tall-zoom-light-1280.png`, `…-dark-1280.png` | prior M3 pass, same working tree: 208% zoom, a box on the tall image stays aligned; dark variant |

The 1920 tall capture is a 1920×1080 screenshot (the viewport was 1920 when the
capture ran); the name records the real size.

### 3.2 Surface comparison, real instance (`127.0.0.1:8000`)

Captured in the same state the 2026-11-23 M2 set used: project “тест свиней”,
image 310 selected, sidebar at `scrollTop=0`, RU unless marked EN. Crops are
element rectangles measured live (`getBoundingClientRect`), so the comparison
is like-for-like: 30 artifacts in `2026-11-23-m3/real/`, full viewports in
`2026-11-23-m3/real-*.png`, machine-readable diffs in
`2026-11-23-m3/real/surface-diff.json`.

| Surface | 1280 light | 1280 dark | 1280 EN | 1920 light | 1920 dark |
|---|---|---|---|---|---|
| sidebar | 0.25% | 0.50% | 0.25% | 0.26% | 0.53% |
| toolbar | 0.00% | 0.00% | 0.00% | 0.00% | 0.00% |
| attribute bar | 0.00% | 0.45% | 0.29% | 0.00% | 0.00% |
| settings modal | 0.76% | 1.54% | 0.86% | 0.72% | 1.46% |
| export modal | 0.00% | 0.00% | 0.00% | 0.00% | 0.00% |
| trash (sidebar) | 0.03% | 0.04% | 0.02% | 0.03% | 0.04% |

Percentages are pixels with a channel delta > 8; the method is fixed so the
numbers are comparable across milestones.

**Discrepancies, exhaustively:**

1. **Settings, all sizes — the package emoji is gone.** The “Полный бэкап
   проекта” button carried both an SVG download icon and 📦; its hint also had
   📦. Both were removed by the emoji sweep. This is the entire content diff;
   it is why settings changed at all. Zoom evidence:
   `2026-11-23-m3/diff/zoom-settings-row.png` (M2 above, M3 below).
2. **Settings height at 1280.** Now 520×976 at 1024 height and 520×1032 at 1080
   (`calc(100vh - 48px)`); the M2 1280 capture was 520×922 because the old
   `.modal` clamped at `90vh`. The 1920 number is unchanged. Recorded in
   `DESIGN.md` §5.
3. **Sidebar and trash — thumbnails only.** The diff bounding box is the thumb
   column (x 59–84): rows ask for `thumb?v=2&size=96` instead of the legacy
   64px letterbox. On these legacy rows `original_*` is null, so the crop falls
   back to the full frame and the image content is the same; only resampling
   changed. Zoom: `diff/zoom-sidebar-thumbs.png`.
4. **Attribute bar dark 1280, 0.45%.** The enlarged crop
   (`diff/zoom-attr-left.png`) is pixel-identical in content; the delta is the
   translucent glass over a different backdrop plus antialiasing.
5. **Settings dark 1.46–1.54%** is mostly the same glass effect over a
   different canvas; the only content row that moves is item 1 (packed into
   `diff/settings-modal-dark-1280-diff.png`).
6. **Toolbar and export modal: 0.00%** — no visual change. The trash label and
   counts are unchanged (0.02–0.04% is scrollbar/AA noise).

A first pass compared the isolated instance with the M2 real-instance set and
reported 17–41% deltas. That was a data mismatch (500 synthetic photos vs the
real project), not a regression; the numbers above replace it. A second first
pass cropped a sidebar whose list was scrolled (the “ПРОЕКТЫ” header was out of
view); the recapture resets `scrollTop` and the header is present in all six
sidebar artifacts.

### 3.3 Defect found by the screenshots and fixed

The first fresh preview showed a red square on white instead of the crop. Root
cause: `/display?w=1200` was served with `public, max-age=86400` at a URL that
does not encode the blur state, so the debug browser kept a 24h response from
an earlier pass. This is also a privacy bug — adding a blur region would leave
the unblurred asset in the browser for a day. Fixed; see §4. The current
screenshots show the correct asset (the modal was re-captured after the fix and
a no-store fetch).

---

## 4. Defects fixed while closing M3

| Defect | Test first | Fix |
|---|---|---|
| A cached `_v2` thumb outlived a blur region and served the clear image | `test_derived_thumbs_pick_up_a_blur_region_added_later` (RED: same path) | derived names carry `_v2b_<sig8>`; `ensure_square_thumb` / `ensure_display_thumb` resolve the signature before the cache hit |
| `/display` and `/thumb?v=2` cached for 24h at a non-versioned URL | `test_display_endpoint_clamps_and_revalidates`, `test_thumb_v2_is_a_square_crop` (RED: `public, max-age=86400`) | `Cache-Control: no-cache` + ETag; repeat views are 304s |
| The emoji rule did not see media-control emoji (U+231A, U+23E9-EC, U+23F0-F3, U+23F8-FA); 21 real emoji survived in the pipeline chips, play button, changelog, i18n and training logs | `test_emoji_rule_catches_media_control_emoji` (RED: U+231A not detected) | range added to `EMOJI_RE`; the 21 glyphs removed; `⌘`/`⇧` stay text |
| The emoji sweep left an empty dev-panel close button, an empty freeze badge, and **unnamed, invisible delete buttons** in the webhooks and users lists | browser check + review | close is `×`; the empty badge element was removed (`.box.frozen` already carries the state); both list buttons are `×` with `aria-label`/tooltip from `common.delete` |
| `'' + t('section.un.allDone')` and `'' + window.t('versions.diff.identical')` left by the sweep | review | `t(...)` |
| Status strings still hardcoded Russian and the sweep changed their fingerprint | `check_i18n.py` flagged the line | moved to `pipeline.status.*` keys in RU/EN; legacy line gone |

---

## 5. Debt counters and baselines

| Counter | 16.0 baseline before M3 | Now | Baseline file |
|---|---|---|---|
| `emoji` | 491 (24 after the first sweep) | **23** | lowered deliberately |
| `cyrillic_html` | 260 | **164** | lowered deliberately |
| `main_js_lines` | 12 440 | **12 433** | lowered deliberately |
| `important_css` | 78 | 78 | unchanged |
| `raw_hex_css` | 81 | 79 | already lowered in the M3 tree |
| `window_globals` | 517 | 517 | unchanged |
| i18n legacy (`check_i18n.py`) | 275 recorded / 309 true | **309** | recorded the true pre-M3 count; M3 adds no Russian |

`check_i18n.py` was already red at HEAD (W2b added 34–46 lines without a
baseline update). The recorded 309 is the measured legacy count, not a target;
batch 2 lowers it.

---

## 6. Open P2 (carried, not hidden)

| # | Item | Why it is not in M3 | Owner |
|---|---|---|---|
| 1 | `cyrillic_html` 164 lines (text nodes, guide paragraphs, keyboard hints) | per-block keys and markup-preserving edits; needs RU/EN screenshots per block | W4 batch 2 |
| 2 | 309 legacy Russian lines in `js/main.js` | section-by-section migration, plurals per section | W4 batch 2 |
| 3 | Changelog category headings (343 entries) | content rewrite; emoji already gone | W4 batch 2 |
| 4 | Duplicate `data-i18n-tooltip` / `data-i18n-aria-label` attributes on some migrated controls (e.g. `#settingsBtn`, `#trashToggleBtn`) | invalid HTML but the first attribute wins and both keys resolve; clean while editing those blocks | W4 batch 2 |
| 5 | Geometric glyphs remain: `▶` play, `↻` refresh, `←/→` navigation, `×` close | text glyphs, not emoji; replacing them is the sprite pass | W7 |
| 6 | `_remove_thumb` does not delete `_v2*` variants | orphaned files after a hard delete; legacy thumbs have the same behaviour | W5 follow-up / M5 |
| 7 | No axe/Lighthouse pass in M3 | not an M3 gate; the UI contract set and browser console/network were run | M5 |
| 8 | 1280 settings height grew 922 → 976 vs the M2 capture | correct for the kit cap; recorded in DESIGN §5, but the owner may prefer the old clamp | design review |

---

## 7. Risks for M4 (W3 + W6)

1. **Motion over the new crop.** Toolbar/attribute bar are measured at the same
   size as M2; list reflow and drag targets must not read `original_*` or the
   crop. W5 only writes one `translate(...) scale(...)` per frame.
2. **Drag start selector.** `.img-row` still exists and its thumb is the same
   element, now sourced from `thumb?v=2`. W6 may start on it; do not introduce
   `pointer-events` changes on `.img-thumb` without re-running the drag tests.
3. **Conditional requests.** `/display` and `/thumb?v=2` now revalidate. On a
   500-row list this is one conditional request per visible thumb per reload;
   expect 304s, keep the ETag stable, and do not “optimise” it back to a 24h
   max-age — that would reintroduce the blur leak.
4. **Legacy rows.** Upgraded installs have null `original_*`; they keep the full
   frame. `scripts/backfill_original_dims.py` is diagnostic only and never
   writes `original_*` (see `docs/verification-16.0.0.md`). Do not treat the
   full-frame look as a W5 regression.
5. **The flag.** `UI_DISPLAY_CROP=0` returns the full frame and null originals;
   the client falls back to 640. Re-check the canvas after any W3 transform
   change with the flag both on and off.

---

## 8. Decisions and rollback

- **M3 gate = plan §9**, not the release DoD. Recorded in the plan table; W4
  batch 2 stays open and visible.
- **24h caching is only for versioned names.** `/thumb?v=2` is versioned by
  format, not by content, so both new endpoints revalidate. This is the
  documented rule in `docs/IMAGE-PIPELINE.md` §4, now enforced.
- **Blur signature in the file name** rather than rewriting the thumb in place
  (AGENTS §5: never mutate an existing thumb; clients cache it).
- **Emoji detector tightened**, baseline lowered from 24 to 23. A tighter
  counter that finds more is only acceptable because the product occurrence is
  zero.
- **Rollback:** set `UI_DISPLAY_CROP=0` for the server response; the canvas
  falls back to the 640 frame. The new modules are inert without the flag.

---

## 9. Reproduce

```powershell
# isolated instance (never touches the real MySQL DB)
$env:DATA_ROOT="$env:TEMP\pdb-baseline"; $env:DB_ENGINE="sqlite"
$env:DB_PATH="$env:TEMP\pdb-baseline\data\dataset.db"; $env:AUTH_MODE="local"
$env:PORT="8010"; & "C:\Program Files\Python313\python.exe" run.py

# gates
& "C:\Program Files\Python313\python.exe" -m pytest -q -m "not slow and not ml"
npm run typecheck:features; npm run test:js
& "C:\Program Files\Python313\python.exe" scripts/check_ui_rules.py
& "C:\Program Files\Python313\python.exe" scripts/check_i18n.py
```
