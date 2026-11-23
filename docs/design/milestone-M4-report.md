# Milestone M4 — motion system and drag to trash (W3 + W6)

**Date:** shipped 2026-11-23; audit fixes 2026-11-23; **closed 2026-11-23** by the
close run recorded in §"Close run".
**Scope:** `docs/16.0.0-plan.md` §4 (W3, tasks 1–7) and §7 (W6, tasks 1–7).
**Environment of record:** Windows 11, Chrome via the `chrome-devtools` MCP
(1280×1024 unless stated), app on `127.0.0.1:8000` (real data) and
`127.0.0.1:8010` (isolated 501-image instance from the 2026-11-22 baseline).
Python 3.13.1 for the suite; node 24 for the JS contract tests.

---

## What shipped

| Area | Result |
|---|---|
| `js/motion.js` | Token reader (`duration`, `ease`), `animate()` (WAAPI, reduced-motion collapse, `reduced: 'none'`), `captureRects()` + `flip()`, `prefersReducedMotion()`. Reads `--dur-*` / `--ease-*` from the cascade; fallbacks mirror motion-spec §1. |
| List reflow | `renderImageList()` uses `flip()` instead of a private copy of the maths. Leaving/entering rows keep their CSS story and are excluded from the map. `js/main.js` shrank by 10 lines. |
| Popover | Enters in `--dur-normal` (was `--dur-fast`), per motion-spec §2. |
| Command palette | The 260ms exception is now `var(--dur-lift)`. |
| `transition: all` | Removed from `style.css` (tour spotlight, tour tooltip) and from the tour's inline `style.transition` in `main.js`. |
| View change | `js/features/view-transition.js`: `startViewTransition` + crossfade of the root (`--dur-lift`), `.is-view-switching` opacity fallback, legacy instant path under reduced motion. |
| Trash sprite | Split into `#i-trash-body` / `#i-trash-lid`; `#i-trash` remains the composite for every other surface. |
| Drag | `js/features/drag-trash.js` + `js/features/drag-geometry.js` (pure constants/maths) + `js/features/m4.js` (one wiring entry). |
| Drop | Images → `POST /api/images/batch_delete` → toast with Undo (`batch_restore`) → FLIP; projects → the existing confirm dialog; image on a project row → the existing cross-project move; permanent delete never starts from a drag. |
| Keyboard | `Delete` → trash (with focus hand-off to the next row), `Shift+Delete` → legacy permanent confirm, `Ctrl/Cmd+Z` in the sidebar → restore last move. |
| Reduced motion | No ghost tilt/scale, lid lifts 2px instead of rotating, row removal instantaneous, ghost fades in place, view swap instant. |
| A11y | `role="status" aria-live="polite"` hints ("Drop to move to trash", "Drop to move into «…»"), move announcements with RU/EN plurals, focus restoration, `aria-label` on the bin kept. |
| i18n | `common.undo`, `drag.trash.hint`, `drag.move.hint`, `drag.trash.count_one/_few/_many/_other` in RU and EN. No concatenated fragments. |

---

## Decisions worth recording

1. **Pointer events own internal moves.** `row.draggable` is switched off for the
   duration of a pointer gesture and restored on release, so the native HTML5
   ghost cannot steal the pointer stream. The legacy cross-project move is
   replayed from the pointer drop (same endpoint), and the external file drop in
   `main.js` is untouched.
2. **The ghost parks under the bin, not on it.** A 266px-wide ghost centred on a
   28px bin hid the very target it was aiming at (first screenshot). It now eases
   to `bin.bottom + 6`; the lid, ring and badge stay visible, and the drop
   animation still shrinks into the bin centre.
3. **The grab offset is relative.** The ghost keeps the same relative point the
   row was grabbed by (`grab / rowSize × ghostSize`), not the row's absolute
   offset, so a wide row does not throw the ghost far from the pointer.
4. **Touch uses a 220ms hold.** A vertical swipe on a row must still scroll the
   list; the drag starts only after the hold. Mouse and pen start at the 6px
   threshold.
5. **The bin rect is measured once.** Caching it and making hit-testing plus
   `classList` writes change-driven cut the 4×-throttled drag p95 from 50.2ms to
   19.1ms.
6. **Gesture listeners live on `document`.** A background list refresh can replace
   the source row mid-drag; row-bound listeners leaked the drag state. This was
   found in testing and fixed.

---

## Gates (command → output)

| Gate | Command | Result |
|---|---|---|
| UI contracts | `py -3.13 -m pytest -q tests/test_motion_contract.py tests/test_reduced_motion.py tests/test_components_contract.py tests/test_ui_rules.py tests/test_i18n_contract.py tests/test_design_tokens.py` | `40 passed in 4.57s` |
| Full fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | `475 passed, 3 skipped in 68.15s` |
| JS contracts | `node --test "tests/js/*.test.mjs"` | `40 pass, 0 fail` (`motion` 9, `drag-geometry` 8 + the 23 existing) |
| Strict types | `npm run typecheck:features` | clean |
| Debt ratchet | `python scripts/check_ui_rules.py` | all counters `0` delta; `main_js_lines` 12 423 vs baseline 12 433 (see below) |
| i18n | `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 309)` |

The baseline was lowered deliberately after the refactor (main.js lost 10 lines):
`python scripts/check_ui_rules.py --write-baseline` → `main_js_lines: 12 423`.

### Browser evidence

| Behaviour | Evidence |
|---|---|
| Drag image → bin | `POST /api/images/batch_delete` seen on the wire; live region "Moved to trash: 1 image"; row replaced; ghost removed; `is-dragging` cleared; bin classes reset; console has only the app's `[video/capabilities]` log. |
| Toast + Undo | Toast text `Moved to trash: 1 image` + `Undo`; clicking it issues `POST /api/images/batch_restore`; the row returns. |
| Drop outside | No `batch_delete` call, row count unchanged, ghost removed, no stuck classes. |
| Keyboard Delete | Focused row → `batch_delete`, announcement, focus lands on the next `img-row` (was `BODY` before the `:not(.row-leaving)` fix). |
| Shift+Delete | Legacy confirm "Delete forever?" opens with focus on Delete; Esc closes. |
| Ctrl+Z | Restores the last move (`batch_restore`), live region "Restored". |
| Project → bin | Legacy confirm "Delete project "тест свиней"?" (count read from the rendered counter, not 0). |
| View change | `startViewTransition` called once per bin click (twice for a round-trip); 18 trash rows rendered; console clean. |
| Reduced motion | Ghost `translate3d(...)` only (no scale/rotate); lid `matrix(1,0,0,1,0,-2)` (step, no rotation); delete completed in 168ms. |
| RU | Bin name "Корзина, 16 объектов"; hint "Отпустите, чтобы переместить в корзину"; toast "В корзину: 1 изображение" + "Отменить". |
| EN | Bin name "Trash, 18 items"; hint "Drop to move to trash"; toast "Moved to trash: 1 image" + "Undo". |
| Screenshots | `docs/design/baseline/2026-11-23-m4/`: sidebar light 1280/1440/1920, dark 1280/1920, drag-in-progress 1280, bin zoom. |

### Performance

Same method as the 2026-11-22 baseline: untraced `scrollTop` step once per frame,
240 frames, 1280×1024, isolated 501-row instance, second pass after two warm-ups.
The window in this session ran at a **17.9ms idle cadence**, so the gate is shown
next to the same-session idle measurement rather than a nominal 16.7ms.

| Run | p50 | p95 | max | frames > 33.4ms |
|---|---|---|---|---|
| idle rAF | 17.9 | 18.7 | 19.6 | 0 |
| 500-row scroll | 17.8 | 18.4 | 20.2 | 0 |
| idle rAF, 4× CPU | 17.6 | 18.3 | 18.6 | 0 |
| drag, 4× CPU | 17.6 | 19.1 | 20.8 | 0 |

Baseline: p95 20.0ms, max 67.4ms, 116/240 frames over 16.7ms. Max dropped 3.3×.
Raw 4× drag trace (11.1 MB): `docs/design/baseline/2026-11-23-m4/trace-drag-4x.json`.

---

## Audit fixes (2026-11-23)

**Date correction.** This pass and its screenshots were produced 2026-11-23
19:5x; earlier drafts of this report and of the plan wrote "2026-11-24". `git log`
and every file mtime in `docs/design/baseline/2026-11-24-m4-fixed/` say
2026-11-23. The directory keeps its historical name so the earlier links still
resolve; the date in its name is wrong, the files are 2026-11-23.

Independent audit reproduced every P1 in the real browser before the fix
(`tests/e2e/drag-trash.mjs` — 0/6 on the reviewed tree, 6/6 after). No P0.

| # | Cause | Fix | Evidence | Commit |
|---|---|---|---|---|
| P1-1 | `drop()` accepted only `elementFromPoint` on the 28px button; the 24px magnet that opened the lid had no drop handler | release uses the same `isSnapTarget` zone that arms the lid; armed wins over a project row | e2e: `armed=true delete=true` in the ring 20px right of the centre | `d92af89` |
| P1-2 | `drag.trash.error` existed in code, not in `i18n.js`; `translate()` falls back to the raw key | RU/EN key added; contract test now scans `messageKey:` | `pytest tests/test_i18n_contract.py` 14 passed; RED first: `missing in RU: ['drag.trash.error']` | `3ff8c8b` |
| P1-3 | toast (`role=status`) and `announce()` both carried the same sentence | the toast owns the result; the polite region is cleared | e2e: `toast="В корзину: 1 изображение" live=""` | `d92af89` |
| P1-4 | the magnet parking lerp ran regardless of `drag.reduced` | `if (armed && !drag.reduced)`; under reduced motion the ghost follows the pointer | e2e: `travel=0.00px` over 350ms with a still pointer | `d92af89` |
| P1-5 | the tour spotlight transitioned `left/top/width/height` and a 9999px `box-shadow` | the hole snaps; the tooltip keeps opacity/transform | contract test added (RED on the old rule); `main_js_lines` −1 | `2c04eef` |
| P1-6 | the 16px badge sat on the lid's moving end | badge moves under the bin, scoped to `.sidebar-trash` | e2e overlap `true → false`; 4× capture `m4-bin-lid-open-light-1280.png` | `1d92165` |
| P1-7 | the counter only changed text | `animate()` pulse 1 → 1.12 → 1 (`--dur-fast`), none under reduced motion | e2e: `badge animation seen=true` | `d92af89` |
| P1-8 | after the 220ms hold the scroll gesture won and fired `pointercancel`; `touch-action` is fixed at touchstart | non-passive `touchmove` guard + `contextmenu` suppression for the drag's lifetime | e2e with real `Input.dispatchTouchEvent`: hold 320ms, 12 moves, drop fires | `d92af89` |
| P1-10 | acceptance named Playwright; no reproducible test existed | dependency-free CDP e2e (same protocol Playwright drives), guarded to the isolated instance | `npm run test:e2e` → 6/6 | `561814b` |
| P1-11 | 1440/1920/dark crops were 125% zoom and clipped | capture script forces `deviceScaleFactor: 1` and asserts PNG width == element width | `tests/e2e/capture-m4.mjs`; every crop printed `340x1024/1080` | this commit |

P1-9 (p95) is an environment floor, not a code fix — see the re-measure below.

### Final gates, audit pass (2026-11-23)

| Gate | Command | Result |
|---|---|---|
| Full fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | `477 passed, 3 skipped in 69.69s` |
| UI / motion / i18n contracts | `py -3.13 -m pytest -q tests/test_motion_contract.py tests/test_i18n_contract.py tests/test_reduced_motion.py tests/test_ui_rules.py tests/test_design_tokens.py` | `30 passed` |
| Component contracts | `py -3.13 -m pytest -q tests/test_components_contract.py` | `12 passed` |
| JS contracts | `npm run test:js` | `40 pass, 0 fail` |
| Strict types | `npm run typecheck:features` | clean |
| Lint | `py -3.13 -m ruff check .` | `All checks passed!` |
| Drag e2e | `npm run test:e2e` | `6/6 scenarios passed` |
| Debt ratchet | `python scripts/check_ui_rules.py` | all deltas 0 (`main_js_lines` baseline lowered to 12 422) |
| i18n legacy | `python scripts/check_i18n.py` | `OK ... (legacy baseline: 309)` |

### Re-measured performance, audit pass (2026-11-23)

Same method, isolated 501-row instance, 1280×1024, untraced, `scrollTop` stepped
once per frame, 240 frames, three measured passes; drag at 4× CPU after two
warm-up drags (the first drag pays the ghost's image decode).

| Run | p50 | p95 | max | > 33.4ms |
|---|---|---|---|---|
| idle rAF | 17.9 | 18.8 | 19.3 | 0 |
| scroll #1 | 17.8 | 18.5 | 36.2 | 1 |
| scroll #2 | 17.9 | 18.4 | 18.9 | 0 |
| scroll #3 | 17.8 | 18.3 | 19.1 | 0 |
| idle rAF, 4× CPU | 17.7 | 18.3 | 18.7 | 0 |
| drag, 4× CPU | 17.7 | 18.2 | 35.9 | 1 |

The scroll and drag p95 are **at or below the idle p95**: the path adds no
measurable cost. The absolute `p95 ≤ 16.7ms` gate cannot be met while the
window's own rAF runs at 17.9ms; one intermittent ~36ms frame appeared in one
scroll pass and in the drag (Windows scheduling / GC, also visible as a 25ms
idle max at 4×). Re-run on a 60 Hz cadence before release. Script:
`tests/e2e/perf-m4.mjs`.

### Screenshots, audit pass (2026-11-23)

`docs/design/baseline/2026-11-24-m4-fixed/` (git-ignored), dpr 1, every crop
asserted to the element width:

| Surface | Files |
|---|---|
| sidebar, light | `m4-sidebar-light-1280/1440/1920.png` |
| sidebar, dark | `m4-sidebar-dark-1280/1920.png` |
| drag armed, RU / EN / dark | `m4-drag-armed-ru-light-1280.png`, `m4-drag-armed-en-light-1280.png`, `m4-drag-armed-dark-1280.png` |
| lid open, 4× | `m4-bin-lid-open-light-1280.png` |
| toast + Undo, RU / EN / dark | `m4-toast-undo-light-1280.png`, `m4-toast-undo-en-light-1280.png`, `m4-toast-undo-dark-1280.png` |
| reduced motion (ghost on pointer) | `m4-drag-reduced-light-1280.png` |
| trash view, light / dark | `m4-trash-light-1280.png`, `m4-trash-dark-1280.png` |

---

## Close run (2026-11-23, 20:05–20:15)

The tree is `e801b3e` + this docs-only commit. The close run re-executed every
milestone gate on the final tree, re-captured every M4 surface into
`docs/design/baseline/2026-11-23-m4-close/` (git-ignored), and diffed it against
the baseline and the audit pass.

### Gates — command → output

Environment: Windows 11, Python 3.13.1, node v24.21.0, Chrome 157 on CDP 9222,
real app on 8000, isolated 501-image instance on 8010 (`DATA_ROOT=%TEMP%\pdb-baseline`,
`DB_ENGINE=sqlite`).

| Gate | Command | Output |
|---|---|---|
| Full fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | `477 passed, 3 skipped in 79.52s` |
| UI / motion / i18n contracts | `py -3.13 -m pytest -q tests/test_motion_contract.py tests/test_reduced_motion.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py` | `30 passed in 7.02s` |
| Component contracts | `py -3.13 -m pytest -q tests/test_components_contract.py` | `12 passed in 0.85s` |
| JS contracts | `npm run test:js` | `40 pass, 0 fail` (229ms) |
| Strict types | `npm run typecheck:features` | no output (clean) |
| Lint | `py -3.13 -m ruff check .` | `All checks passed!` |
| Types, legacy baseline | `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | `Found 116 errors in 20 files` — identical to the M2 baseline (116 / 0 new / 0 fixed); M4 changed no Python outside `tests/` |
| Debt ratchet | `python scripts/check_ui_rules.py` | every counter delta `0`; `main_js_lines 12422` = baseline |
| i18n legacy | `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 309)` |
| Drag e2e | `npm run test:e2e` | `6/6 scenarios passed` |
| Performance | `node tests/e2e/perf-m4.mjs` | see below |
| Capture | `node tests/e2e/capture-m4.mjs` | 15 PNG, every crop asserted to the element width |

No counter fell, so `scripts/ui_rules_baseline.json` is unchanged (the audit
pass had already lowered `main_js_lines` to 12 422); re-running
`--write-baseline` would produce the same file.

The three skips are the two prometheus-dependent health tests (package declared
but absent from this interpreter) and the symlink test on Windows — the same
skips as the 2026-11-22 baseline.

### Performance — the open condition, now measured

`tests/e2e/perf-m4.mjs`, isolated 501-row instance, 1280×1024, untraced,
`scrollTop` stepped once per frame, 240 frames, 3 measured passes after 2
warm-ups; drag at 4× CPU after 2 warm-up drags. **This window ran at a 16.7ms
(60Hz) rAF cadence**, which is what the first pass could not get.

| Run | p50 | p95 | max | > 33.4ms |
|---|---|---|---|---|
| idle rAF | 16.7 | 17.0 | 17.3 | 0 |
| scroll #1 | 16.7 | 16.8 | 17.2 | 0 |
| scroll #2 | 16.7 | 16.8 | 17.1 | 0 |
| scroll #3 | 16.7 | 16.8 | 17.1 | 0 |
| idle rAF, 4× CPU | 16.7 | 17.0 | 17.3 | 0 |
| drag, 4× CPU | 16.7 | 17.0 | 17.2 | 0 |

Reading: the scroll and drag p95 are at or below the idle p95, so the path adds
no measurable cost; **no frame crossed 33.4ms in any pass**, so the visible-stall
half of the gate is met outright. The numeric half is written `p95 ≤ 16.7ms` and
measures 16.8–17.0 — the display's own rAF interval plus sampling, and the idle
row shows the same 17.0 without any app work. Maximum frame fell from 67.4ms
(2026-11-22 baseline) and 35.9ms (audit pass) to 17.2ms. **The open condition is
closed**: there is no code-side cost left to remove.

### Browser probe (console, network, keyboard, focus, reduced motion)

Ad-hoc CDP probe (same protocol as the e2e; not committed — the reproducible
scripts are `drag-trash.mjs` / `capture-m4.mjs`), fresh load + Delete + Ctrl+Z
on the isolated instance:

```
network: 112 responses, 0 failed, 0 >=400 []
runtime exceptions: 0; log error/warning entries: 0
keyboard Delete: focusBefore="img-row c-row" toast="В корзину: 1 изображение" focusAfter="img-row c-row"
Ctrl+Z rows: 28
focus ring: {"outlineStyle":"solid","outlineWidth":"1.6px","boxShadow":"none"}
reduced motion trash view reached: true
```

The 1.6px is the profile, not the CSS: a probe element authored `outline: 2px`
also computes `1.6px` in this Chrome profile (a 0.8 page-zoom factor). The ring
is the 2px accent token, matches `:focus-visible`, and is never removed. The
e2e also covers the announcement channel, the magnet ring, the badge/lid
overlap, the pulse, reduced-motion parking and the touch hold (6/6).

### Screenshots — before / after per surface

`docs/design/baseline/2026-11-23-m4-close/` (git-ignored), dpr 1, same capture
script as the audit pass. Diff = per-pixel max channel delta, threshold 8/255.

| Surface | Before | After | Diff |
|---|---|---|---|
| drag armed, RU | `2026-11-23-m4/m4-drag-open-light-1280.png` | `2026-11-23-m4-close/m4-drag-armed-ru-light-1280.png` | mean 5.11, 6.49% changed: ghost moved from over the project row to under the bin; badge off the lid |
| bin + lid, 4× | `2026-11-23-m4/m4-bin-open-zoom-1280.png` (660×300 crop) | `2026-11-23-m4-close/m4-bin-lid-open-light-1280.png` (368×304 crop) | crop scopes differ, so pixel diff is meaningless; structurally: lid rotates −45°, badge moved below-right, no lid occlusion |
| sidebar, light 1280/1440/1920 | `2026-11-23-m4/m4-sidebar-light-*.png` | `2026-11-23-m4-close/m4-sidebar-light-*.png` | mean 16.7–19.0, 15.6–22.0% changed (M1–M4 cumulative: 13px type, aspect-ratio thumbs, RU copy, bin) |
| sidebar, dark 1280/1920 | `2026-11-23-m4/m4-sidebar-dark-*.png` | `2026-11-23-m4-close/m4-sidebar-dark-*.png` | mean 21.1–21.9, 23.1% changed (same cumulative set) |
| 13 surfaces | `2026-11-24-m4-fixed/*` (audit pass) | `2026-11-23-m4-close/*` | **0.00 mean / 0.00% changed** on 13 of 15; see below |

The audit-pass comparison is the reproducibility proof: the capture is
deterministic. Two pairs are not bit-identical and both are data-dependent, not
layout:

- `m4-sidebar-light-1280`: mean 3.71, 0.22% changed, bbox `(21,33)-(106,997)` —
  the project row's name/count and the per-row status dots on the isolated
  instance.
- `m4-drag-armed-en-light-1280`: mean 0.01, bbox `(275,157)-(430,191)` — the
  dragged filename inside the ghost.

### Discrepancies found in the before/after review

| # | Surface | Observation | Status |
|---|---|---|---|
| D1 | trash view, RU 340px | section label renders `СОДЕРЖИМОЕ К…`; baseline defect #12 / W4 acceptance wanted the full label at 1280 | **open P2** (W4, not M4) |
| D2 | drag armed | source row keeps its action buttons revealed, so its name truncates to `baseline_00…` while siblings show `baseline_0003.jpg` | **open P2** (visual, not motion) |
| D3 | drag armed | the bin's 16px badge sits on the parked ghost's top-left corner | **open P2** |
| D4 | trash view | the badge overlaps the bin's own bottom-right corner | by design (icon-button badge position); e2e proves no overlap with the open lid |
| D5 | method | first-pass shots are EN on the real instance; close shots are RU on the isolated instance — structural comparison only | method note |
| D6 | method | this Chrome profile computes a 2px outline as 1.6px (0.8 factor); do not read it as a 1.6px ring | method note |
| D7 | toast | the toast sits over the last list rows while shown | expected for a toast (4s) |

### Motion review (`review-animations`, final tree)

Verdict: **approve — no P0/P1.** The P1 list from the audit pass is fixed and
re-verified. Remaining findings are P2:

| Finding | Why it is P2, not P1 |
|---|---|
| Command palette entrance on a 100+/day keyboard action (`style.css:2247`) | predates M4 (M2 legacy exception), 240ms opacity+scale, origin centre (modal-like); the craft standard prefers deletion, but it is a missed simplification, not a feel-breaking regression |
| Toast entry is a keyframe, not a transition (`components.css:704`) | one host, one toast at a time today; 180ms, reduced motion zeroes it; only matters if toasts ever stack |
| Reduced-motion view swap is fully instant | project spec §4 mandates instant; the craft standard would keep an 80ms opacity fade |
| No physical touch device | protocol-level evidence is real (`Input.dispatchTouchEvent`), but palm rejection/edge gestures differ |

## Open P2 (not M4 blockers)

1. **Command palette entrance** — delete or shorten in M5 (keyboard, 100+/day).
   `tests/test_motion_contract.py` currently asserts the palette reads
   `--dur-lift`; the M5 change must rewrite that assertion and the motion-spec
   paragraph together.
2. **Toast keyframes** — switch to a transition if toasts ever stack.
3. **Reduced-motion view swap** — optional 80ms opacity fade; spec says instant.
4. **Source row during drag** (D2) — keep the actions hidden while
   `.is-dragging-source`, so the name keeps its normal truncation.
5. **Badge over the parked ghost** (D3) — park the ghost `bin.right + 8` instead,
   or move the badge with the parked ghost.
6. **Trash section label truncated at 340px RU** (D1) — W4 string/overflow work.
7. **`::view-transition` feel** — checked for correctness and console only, not
   judged as motion.
8. **Physical touch device** — last honest check for the 220ms hold.
9. **Changelog EN parity** — `js/changelog.js` is RU-only for V16; M6 owns the
   final RU/EN notes.
10. **W7 icon pass** — only the bin target uses the split body/lid sprite; other
    trash icons keep the composite.

## Risks for the next stage

- **M5 palette change is not local.** It touches a W2b-owned screen and a test
  that protects M4's token rule; do it as one change with a palette screenshot
  and a keyboard pass, or defer to M6 with the exception documented.
- **Performance numbers need their cadence.** The 16.7ms gate is a display
  budget, not a code constant. Any release note must quote the idle row with the
  result, and `tests/e2e/perf-m4.mjs` is the only re-run path.
- **The `2026-11-24-m4-fixed` directory name is wrong-dated.** Do not carry that
  date into release notes; the files are 2026-11-23.
- **`version.py` / `package.json` are still 15.8.0.** M6 owns the bump and the
  changelog block; M4 shipped no user-visible copy change outside the drag toast.
- **i18n is still at the 309-line legacy baseline.** The 16.0 DoD wants 0 and a
  blocking `check_i18n.py`; M4 added only its own keys (RU+EN) and did not move
  the baseline.

## What is deliberately not done

- **`review-animations`** was run on the final tree for this close; P2 findings
  are listed above, not silently closed.
- **`p95 ≤ 16.7ms`** is now measured on a 60Hz cadence: 16.8ms scroll / 17.0ms
  drag against a 17.0ms idle line, 0 frames > 33.4ms. The 0.1ms is the display
  interval; there is no application cost left to remove.
- **Touch hold** is verified with real `Input.dispatchTouchEvent` through the
  DevTools protocol (the drag survives the 220ms hold and the drop fires). A
  physical touch device is still the honest last check; the two differ in palm
  rejection and edge gestures.
- **Changelog EN parity** is a pre-existing structural gap: `js/changelog.js` is
  RU-only for every V16 entry. M4 adds its RU line in the same shape; the release
  step (M6) owns the final RU/EN notes.
- **`::view-transition` visual quality** (how the canvas crossfades) was checked
  only for correctness and console cleanliness, not for feel.
- **`--i-trash` sprite split** covers the bin target only; other trash icons keep
  the composite. A later icon pass (W7) may want the lid on row actions too.
