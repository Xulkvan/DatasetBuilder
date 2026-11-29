# V16.0.0 — follow-up fixes: S6 verification evidence (2026-11-29)

Scope: stage **S6 (W10)** of `docs/2026-11-28-16.0.0-follow-up-fixes.md` — the
gate, the browser matrix, the manual owner-approved checks and the Definition of
Done for the six follow-up stages (S1, S2, S2.1, S3, S4, S5).

No product behaviour was changed in this stage beyond the DoD gaps the plan
names: the changelog lines, the stale `DESIGN.md` select row and the last raw
concatenation in the SAM hint.

## Environment

- HEAD `0d88e54` (`16.0.0 follow-up: S5 - stage status`), branch `V16-Beta`.
  The working tree carries this stage's four edited files plus this folder.
- Isolated demo: `http://127.0.0.1:8010` (never restarted, never stopped). The
  owner's `:8000` was not touched at any point.
- Chrome 158.0.8127.37 with CDP on `127.0.0.1:9222`.
- Tests run with `py -3.13 -m pytest`: the default `python` (3.15) on this
  machine has no `fastapi`, so the project's 3.13 interpreter is used.
- Demo data before and after the run is identical: projects `12 / 14 / 18`,
  `81` files in `uploads/`, image `323` annotations `[2124, 2125]`.

## Files

| File | What it is |
|---|---|
| `gate/00-head.txt` | HEAD, date, `git status --porcelain` of the run |
| `gate/01-check_ui_rules.log` | ratchet, all counters vs baseline |
| `gate/02-check_i18n.log` | untranslated-Russian gate |
| `gate/03-ruff.log` | `ruff check .` |
| `gate/04-typecheck-features.log` | `tsc --noEmit -p tsconfig.features.json` |
| `gate/05-test-js.log` | `node --test`, 132 checks |
| `gate/06-pytest-fast.log` | `pytest -m "not slow and not ml"`, 704 passed / 3 skipped |
| `gate/07-pytest-contracts.log` | the eight contract suites named in §10.1, 212 passed |
| `e2e/follow-ups.log` | `tests/e2e/follow-ups.mjs` on `:8010`, **148/148** |
| `e2e/follow-ups-first-run-flake.log` | the first run, **147/148** — one CDP-throttled miss, see "Harness artifacts" |
| `e2e/v16-fixes.log` | `tests/e2e/v16-fixes.mjs` on `:8010`, **74/74** |
| `matrix/matrix-results.json`, `matrix/matrix-run.log` | browser matrix, **73/73** |
| `matrix/*.png` | 12 viewport/theme/locale shots + keyboard focus + reduced motion + reduced transparency + the two armed-ghost shots |
| `matrix/changelog-run.log`, `matrix/changelog-{ru,en}.png` | the V16.0.0 release notes rendered in the app, RU and EN (6/6) |
| `manual/manual-results.json`, `manual/manual-run.log` | the two owner-approved manual checks, **17/17** |
| `manual/n4-*.png`, `manual/w1.1-*.png` | the observed result of each manual check |
| `harness/cdp.mjs` | the dependency-free CDP helper, copied from the 2026-11-27 release-verification harness |
| `harness/matrix.mjs` | the matrix, keyboard, reduced-motion/transparency and armed-ghost runs |
| `harness/manual-checks.mjs` | the N4 SAM click and the W1.1 debug autolabel |
| `harness/changelog-check.mjs` | the V16.0.0 release notes read from the rendered dialog in RU and EN |
| `harness/cleanup-disposable.mjs` | removes any `S6 disposable …` project a crashed run left behind |

## 10.1 Gate

| Command | Result |
|---|---|
| `python scripts/check_ui_rules.py` | `emoji 0, inline_css 286, important_css 64, patch_tags 266, raw_hex_css 48, cyrillic_html 0, window_globals 515, main_js_lines 12007` — every counter at or below the preflight, `main_js_lines 12007 ≤ 12225` |
| `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 0)` |
| `python -m ruff check .` | `All checks passed!` |
| `npm run typecheck:features` | no output (strict `tsc` clean) |
| `npm run test:js` | `tests 132 / pass 132 / fail 0` |
| `py -3.13 -m pytest -q -m "not slow and not ml"` | `704 passed, 3 skipped` |
| `py -3.13 -m pytest -q` on the eight contract suites | `212 passed` |
| `$env:E2E_URL="http://127.0.0.1:8010/"; node tests/e2e/follow-ups.mjs` | `148/148 checks passed` |
| `$env:E2E_URL="http://127.0.0.1:8010/"; node tests/e2e/v16-fixes.mjs` | `74/74 scenarios passed` |

Ratchet, before → after (this stage adds one i18n key, one changelog block, one
`DESIGN.md` row and replaces one `main.js` line):

| Counter | Preflight | After S6 | Baseline |
|---|---|---|---|
| `emoji` | 0 | 0 | 0 |
| `inline_css` | 286 | 286 | 300 |
| `important_css` | 64 | 64 | 64 |
| `patch_tags` | 266 | 266 | 267 |
| `raw_hex_css` | 48 | 48 | 79 |
| `cyrillic_html` | 0 | 0 | — |
| `window_globals` | 515 | 515 | 516 |
| `main_js_lines` | 12007 | 12007 | 12306 |

`git diff --stat` for the product files: `docs/design/DESIGN.md 2 ±`,
`i18n.js +2`, `js/changelog.js +22`, `js/main.js 2 ±`. Nothing else outside this
folder.

## 10.2 Browser matrix

`harness/matrix.mjs` drives one CDP tab through
1280×1024 / 1440×900 / 1920×1080 × light/dark × RU/EN (12 combinations) and then
the input modes. Every check passed (`matrix-results.json`, 73/73):

| Check | Result |
|---|---|
| theme + locale applied per combination | 12/12 PASS |
| sidebar is 272px | 12/12 PASS (`w=272`) |
| no horizontal page overflow | 12/12 PASS (e.g. `1920/1920 body=1920/1920`, `1280/1280`) |
| no console errors, warnings or exceptions | 12/12 PASS (`[]`) |
| no 4xx/5xx and no failed request | 12/12 PASS (`{"net":[],"failed":[]}`) — nothing was deleted in this run, so the "deliberately deleted temp project" exception is not needed |
| keyboard-only Tab pass, 1440 light RU | 14/14 stops reached without a mouse, every stop paints a ring (`outline-width`/`box-shadow`), shot `keyboard-focus.png` |
| `prefers-reduced-motion: reduce` | query active; the settings modal renders `animation-name: none`, `opacity: 1`, `transform: none`; **the drag ghost does not travel** — armed with the lid open, the ghost stays on the pointer at `(92, 189)` while the park is `(208.8, 237.4)`, and the ghost carries `transition: none` |
| `prefers-reduced-transparency: reduce` | query active; the modal stays `rgb(255,255,255)` with `backdrop-filter: none` |
| armed ghost under the bin, image row | `tx=209.0 ty=237.0`, park `(208.8, 237.4)`, lid open — `drag-armed-image.png`; released off the bin, nothing deleted |
| armed ghost under the bin, project row | same pose — `drag-armed-project.png`; released off the bin, no dialog |

Reduced motion keeps a complete static UI: the toasts, the lid, the badge and
every panel state still change; only the travel is gone.

### Changelog rendering (this stage's own user-visible change)

`harness/changelog-check.mjs` opens the version history in the app and reads the
rendered dialog: 6/6 — the `V16.0.0` entry is `CURRENT`, the new
`Исправления после проверки` / `Fixes after the verification pass` category is
present in the DOM in both locales, and the follow-up lines render
(`changelog-ru.png`, `changelog-en.png`).

## 10.3 Per-finding acceptance

| Finding | Check | Result |
|---|---|---|
| N1 thumbnail / park | e2e `W4` thumb, body, project and **scrolled list** scenarios (148/148) + the two armed-ghost screenshots | PASS |
| N2 selects | e2e `W5` (settings + training menus: `.custom-select-menu`, rounded glass, keyboard select, native select hidden and holding the value) | PASS |
| N3 tooltip | e2e `W6` (hover the thumb → filename tooltip, name tooltip still works, `pointer-events: none`) | PASS |
| N4 SAM | e2e `W7` stubbed Enter/Escape scenarios + the manual SAM click on `:8010` below | PASS |
| N5 draw | e2e `W8` above/below clamp, inside-the-photo draw, horizontal clamp, stored coordinates in 640 | PASS |
| N6 row menu | e2e `W9` open/rename/reveal/delete/Escape/drag + the wider name | PASS |
| W1.1 | `npm run test:js` (`debug-layer` suite) + `tests/test_confidence_threshold.py` (in the 212) + the manual debug autolabel below | PASS |
| W1.2 / W1.3 | `grep -n "501" docs/release-notes-16.0.0.md` → no match; the row now reads `504 изображения (497 активных + 7 в корзине, на 2026-11-27)`; `git status --porcelain` lists neither `.playwright-mcp/` nor any release-notes change | PASS |
| S2 (W2 + W3) | `npm run test:js` (`blur-persist`), `tests/test_blur_single_writer.py` and the rapid undo/redo e2e block 11c–11e in `v16-fixes.mjs`, `tests/test_design_tokens.py` contrast | PASS |

### N4 — manual SAM click on `:8010` (owner-approved)

Real clicks through CDP on image `323`, `mobile_sam.pt` already loaded
(`/api/sam/status` → `{"model":"mobile_sam.pt","loaded":true}`):

1. `#samBtn` → SAM mode on.
2. Click the centre of the saved pig → a preview in 1.7 s with the hint
   `Enter — принять · 99%` (`n4-sam-preview.png`). The hint is the new single
   parameterised key `sam.hint.acceptScore`, not a concatenation.
3. The focus is still on `#samBtn` after the photo click (the canvas cancels
   `pointerdown`), which is exactly the S5 defect case.
4. Native Enter (`Input.dispatchKeyEvent` with `\r`) → the preview disappears,
   one box is added (2 → 3), SAM mode stays on, the same image stays open, and
   `acceptAndNext` did not run (`n4-sam-confirmed.png`).
5. `Ctrl+Z` → `/api/images/323/annotations` is back to
   `[2124, 0, 0.338161, …], [2125, 0.309028, …]`, identical to the starting rows.

### W1.1 — manual debug autolabel on a disposable image (owner-approved)

A disposable project and a disposable image (a copy of `323`'s stored 640 file
through `/api/images/323/file`) were created through the app's own `api()`
calls, opened with a real project-row click and `selectImage`, and removed at the
end.

1. `window.setDebugMode(true)` then `window.runAutolabel()` → 471 ms,
   `/autolabel_debug` saved 6 target boxes (out of 9 detections: 6 × `Pig`,
   3 × `Window`).
2. `window.State.boxes` carried the server ids
   `[2662, 2663, 2664, 2665, 2666, 2667]`, confidences
   `0.963, 0.939, 0.242, 0.165, 0.162, 0.107` (`w1.1-debug-run.png`).
3. The project threshold was raised to 95% the way the settings modal does it
   (server `PATCH /api/projects/{id}/settings` + `currentProjectMeta`), then
   saved: `/api/images/{id}/annotations` still holds **the same six ids** — the
   pre-fix path would have sent `id: null` for all of them and the upsert would
   have deleted every below-threshold row (`w1.1-after-threshold-save.png`).
4. Cleanup: the project is removed permanently (`stillListed: []`), the three
   demo projects remain, `uploads/` is back to 81 files.

## Definition of Done (§10.4)

| Item | Status |
|---|---|
| All six stages merged; gate commands green | PASS — S1…S5 committed (`13257f9` is S5), this stage is the working tree; every 10.1 command green above |
| `main_js_lines` ≤ 12225; no other counter grows | PASS — 12007, all counters equal to the preflight |
| RU and EN both render; no clipped labels at 1280; light and dark checked | PASS — 12 matrix combinations, no overflow, screenshots |
| `prefers-reduced-motion` keeps a complete static UI; the drag ghost does not travel | PASS — `rm.modal`, `rm.ghost.armed`, `rm.ghost.travel`, `rm.ghost.none` |
| No new emoji, inline style, `!important`, raw hex, `window.*`, `transition: all` | PASS — every counter unchanged; the two `transition: all` matches in `css/` are inside comments that forbid it; no new inline style or global in the diff |
| Regression tests added for every stage (pytest + node:test + e2e) | PASS — 704 pytest, 132 node tests, 148 + 74 e2e scenarios |
| Golden contracts untouched (§2) | PASS — the diff touches no model/annotation/export/security code |
| Changelog `V16.0.0` gains RU/EN lines; release-notes count corrected; no version bump | PASS — 10 RU + 10 EN lines under one new category in each locale, `version.py` `V16.0.0`, `package.json` `16.0.0`, `current: true` untouched |
| Evidence folder with gate output, e2e logs and screenshots | PASS — this folder |

## Harness artifacts (not product defects)

- `e2e/follow-ups-first-run-flake.log` — the very first run missed
  `W4 the project ghost parks under the bin's current position` with
  `tx=1254 ty=7 lid=false moves=32`: the tab was throttled and a CDP
  `mouseMoved` was dropped, so the app kept hit-testing the previous point.
  The immediate re-run is 148/148 and the same case also passes in
  `matrix.mjs` (project ghost `tx=209.0 ty=237.0`). This is the known
  throttled-CDP flake, not a park regression.
- The first W1.1 attempt uploaded a `?size=640` **thumbnail** (a 64 px source
  upscaled) and `/autolabel_debug` found 0 detections — a harness mistake, not a
  product one. The recorded run uses `/api/images/323/file` (the stored 640
  letterbox), which yields 9 detections.
- Disposable projects `19`, `20`, `21`, `22`, `23`, `24`, `25` were created by
  the aborted diagnostic attempts and every one of them was removed; `uploads/`
  went 81 → 83 → 81 and the three demo projects are unchanged.

## Reproduce

```powershell
# gate
python scripts/check_ui_rules.py
python scripts/check_i18n.py
python -m ruff check .
npm run typecheck:features
npm run test:js
py -3.13 -m pytest -q -m "not slow and not ml"
py -3.13 -m pytest -q tests/test_shell_contract.py tests/test_shell_release_contract.py tests/test_motion_contract.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_i18n_completeness.py tests/test_i18n_hardcoded.py tests/test_confidence_threshold.py

# e2e (instance must already run: 8010, CDP 9222)
$env:E2E_URL="http://127.0.0.1:8010/"; node tests/e2e/follow-ups.mjs
$env:E2E_URL="http://127.0.0.1:8010/"; node tests/e2e/v16-fixes.mjs

# matrix + manual checks (write JSON/PNG into this folder)
$env:OUT_DIR=(Resolve-Path "docs/design/apple-pro-shell/evidence/2026-11-28-follow-ups").Path
node docs/design/apple-pro-shell/evidence/2026-11-28-follow-ups/harness/matrix.mjs
node docs/design/apple-pro-shell/evidence/2026-11-28-follow-ups/harness/manual-checks.mjs
node docs/design/apple-pro-shell/evidence/2026-11-28-follow-ups/harness/changelog-check.mjs
```

`manual-checks.mjs` runs real SAM and YOLO inference on `:8010` (owner-approved
in the plan §10.3) on a disposable project it creates and removes; the demo
project and its images are not touched.
