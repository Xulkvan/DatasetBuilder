# V16.0.0 — release verification evidence (2026-11-27/28)

Scope: the 33 owner items of `docs/2026-11-26-16.0.0-pre-release-fixes.md` §5
plus extras, the deferred P2 registry (§8), and the W11 leftovers.

Environment:
- HEAD `49dc18f` (branch `V16-Beta`), working tree clean except the untracked
  `.playwright-mcp/` directory (see P2 registry) and this evidence folder.
- Isolated demo: `http://127.0.0.1:8010` (PID 2972, started 2026-11-26 23:00).
  Its **backend predates W8** (`2026-11-27 11:08`): `GET /api/projects` and
  `/api/projects/{id}/info` do not expose `min_confidence`. Live persistence of
  item 1 therefore cannot be proven on this process (restart forbidden); the
  server side is covered by `tests/test_confidence_threshold.py` in the fast
  suite. The served static frontend **is** current (272px shell, 9-step tour,
  14-section guide, confidence slider).
- Chrome 158 with CDP on `127.0.0.1:9222`, `Emulation.setDeviceMetricsOverride`
  at 1280x1024 / 1440x900 / 1920x1080 / 1024x900 / 1280x300 / 1280x240.
- Owner dev instance `:8000` was never touched.

## Files

| File | What it is |
|---|---|
| `00-gate.txt` | `check_ui_rules`, `check_i18n`, `ruff`, `typecheck:features`, `test:js`, fast `pytest`, contract suites |
| `e2e-v16-fixes-63-63.log` | project e2e on 8010, 63/63 |
| `e2e-v16-fixes-first-run-flake.log` | first run of the same suite: scenario 1 failed (`status=""`, `Shift+N` did not add a box) — reproduces the known throttled-CDP flake (P2) |
| `e2e-drag-trash-9-9.log` | drag/trash e2e, 9/9 (magnet, lid, ghost park, reduced motion, touch, crop round-trip) |
| `core-results.json` + `raw-core.log` | matrix pass 1: 1280 layout RU/EN, rail, title, inspector, status, quick actions, import icons, palette, focus mode, focus ring, tour 1280, guide, 6 viewport/theme/lang combos, Tab rings, reduced motion/transparency, console/network |
| `core2-results.json` | corrected toolbar one-row metric, isolated Ctrl+K/Escape focus, autofit with an image, palette project search, rail at 1024 |
| `core3-results.json` + `18..25-*.png` | write session: temporary project, empty state, long name, 9:16 + 16:9 upload, confidence slider, settings/export/import/training/alert sheets, modals solid |
| `core4/core5-results.json` + `26..28-*.png` | palette→guide scroll, modal first-frame sampling, drag ghost arm/park |
| `core6/core7-results.json` + `29..31-*.png` | top-edge box chrome, behaviour icons, tour below 1100, drag ghost flip/clamp, demo counts |
| `01..34-*.png` | screenshots (light/dark, RU/EN, 1280/1440/1920, focus mode, rail, palette, modals, empty project, 9:16/16:9, top-edge box, drag ghost) |
| `harness/` | the CDP scripts used (`cdp.mjs`, `core*.mjs`, `probe-*.mjs`), no dependencies |

## Harness artifacts (not product defects)

The raw runs contain a few FAILs caused by the probe, corrected in later passes.
They are kept for honesty; the final verdict is in `SUMMARY.md` of the report.

| Raw FAIL | Cause | Corrected by |
|---|---|---|
| `layout.*.toolbar` rows=2 | compared raw `top` of controls of different heights | `core2` centre-spread = 0px |
| `item28.projects` | only the first 10 ranked ids were inspected (project rank 31) | `core2` `proj-1` present |
| `item10` | sampled after a guide modal close, not after Ctrl+K | `core2` focus = `#mainContent` |
| `item17`/`item17.normal` | no image open; later assumed a square crop although the demo is 16:9 | `core2`/`core3`: 640x360 and 360x640 |
| `item31.steps` | expected "готово/done"; RU label is "Завершить" | 9/9 spotlights, 9th = "Завершить" |
| `item15` | seeded `y=0` in the 640 space, above the 16:9 display crop | `core7` seeds the visible crop top |
| `item24.*` | sampled 250ms after the click (180ms transition already done) / waited 30ms for an async training modal | `core5` first-frame sample: `translateY(-12px) scale(.995)`, opacity 0 → identity; training `sheetDropIn`; alert `alertPop` 0.989→1 |
| `item12.clamp` (core3/4) | press landed on the checkbox `<input>` / thumbnail `<label>`, both ignored by the drag guard | `core5` presses the row body left of them |
| `extra.console3/network3` | 404 on `/api/projects/2/pipeline/status` after the temp project was deleted behind the UI | product data removed by the harness, not a defect |
| `item12.flip` | compared to a bin rect that scrolled off-screen after the resize | ghost 237→140px, inside a 240px viewport |

## Reproduce

```powershell
$env:E2E_URL="http://127.0.0.1:8010/"
node tests/e2e/v16-fixes.mjs      # 63/63
node tests/e2e/drag-trash.mjs     # 9/9
$env:OUT_DIR="<this folder>"
node harness/core.mjs             # read-mostly matrix
node harness/core3.mjs            # writes: temp project + 2 uploads, removes them
```

`core3` creates a temporary project and two generated images and deletes the
project at the end; the demo project is left untouched. One image
(`baseline_0001.jpg`) was trashed by the mid-drag-resize probe and restored via
`POST /api/images/1/restore`; `/api/projects/1/trash` is back to ids
`5,4,3,2,504,502,501`.
