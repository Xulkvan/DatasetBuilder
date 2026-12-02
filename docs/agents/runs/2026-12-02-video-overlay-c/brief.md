# video-overlay-c

- **Id:** 2026-12-02-video-overlay-c
- **Date:** 2026-12-02
- **Source:** plan `docs/16.1.0-interpolation-plan.md` §8, §9.2 and the Task 2 changelog lines from §10
- **Class:** planned
- **Split:** ui
- **Audit plan:** code+visual
- **ADR:** not required
- **Base commit:** `6fcd9b6` (Task 1 — interpolation end to end)

## Goal

The video player's "Smooth boxes" mode stops stuttering and stops lying. The
overlay is redrawn on every animation frame while playing, keyframes are picked
by a pure clamped helper (no extrapolation past the last annotated frame, no jump
back to frame 0), and boxes are matched across frames by `animal_id` only — never
by `ann_id`, which cannot match across frames. Math moves out of `js/main.js`
into a pure, typed module with node tests. Scope is plan Stage C only.

## Non-goals

- No change to frame extraction, `frame_index` semantics, letterbox maths or the
  annotation canvas.
- No CSS transitions, no new tokens, no new motion: this is data, not decoration.
- No interpolation endpoint or dialog change (Task 1, already committed).
- No model inference, training, model download or pipeline run.
- Do not edit `docs/16.1.0-interpolation-plan.md`.

## Ownership

- `ui` — `js/features/video-overlay.js` (new pure module: `pickKeyframes`, `lerpBox`, `indexByAnimalId`; `// @ts-check`, JSDoc types, no DOM)
- `ui` — `js/main.js` (only the video player section: `openVideoPlayer`, `closeVideoPlayer`, `vpToggleInterp`, `vpToggleBoxes`, the module-level `_vpRaf`/`_vpDraw` and `_startVpLoop`/`_stopVpLoop`; plus one import line. Do not touch the interpolation wiring from Task 1.)
- `ui` — `tests/js/video-overlay.test.mjs` (new node test file)
- `ui` — `js/changelog.js` (Task 2 lines from §10)

Any other path needs a stated reason in the report and becomes a finding. No
server path is in scope; `package.json` is not edited (the `test:js` script
already globs `tests/js/*.test.mjs`).

## Cross-layer contract

none — pure frontend stage, no HTTP surface.

## Verified facts

none — all facts are in the repository (plan §8 references match
`js/main.js:3918-3993`, `tests/js/i18n-format.test.mjs` loading style,
`package.json` `"type": "commonjs"` and `test:js`).

---

## Plan §8 — Video player: "Smooth boxes" VERBATIM

### 8.1 Pure module

Create `js/features/video-overlay.js` (`// @ts-check`, JSDoc types, no DOM):

```js
/** @typedef {{x:number,y:number,w:number,h:number}} Box */
/** @typedef {{k1:number,k2:number,t:number}} Keyframes */

/** @param {number[]} keys ascending frame indexes
 *  @param {number} frame
 *  @returns {Keyframes} */
export function pickKeyframes(keys, frame) { ... }

/** @param {Box} a @param {Box} b @param {number} t @returns {Box} */
export function lerpBox(a, b, t) { ... }

/** @param {Array<{animal_id:number|null}>} next @returns {Map<number, any>} */
export function indexByAnimalId(next) { ... }
```

Rules:

- `pickKeyframes` clamps: `frame <= keys[0]` and `frame >= keys[last]` both
  return `{k1: edge, k2: edge, t: 0}`. Never return `k2 < k1`. Empty list →
  `null` (the caller already guards).
- `indexByAnimalId` skips `null`, `undefined` and non-finite ids; first wins on
  duplicates.
- `lerpBox` is a plain linear interpolation on all four components.

### 8.2 `js/main.js`

- Import the three helpers.
- Module-level `let _vpRaf = 0; let _vpDraw = null;` plus
  `_startVpLoop()` / `_stopVpLoop()`.
- In `openVideoPlayer`:
  - `_stopVpLoop()` first (reopening the modal must not stack loops).
  - Build `keys` once after `frame_annotations` is fetched.
  - `draw()` uses `pickKeyframes(keys, el.currentTime * extractFps)`; when
    `k1 === k2`, draw that frame's boxes without matching.
  - When interpolation is on and `k1 !== k2`, build
    `indexByAnimalId(frameAnns[String(k2)] || [])` and interpolate only boxes
    whose `animal_id != null` and which are in the map. Remove the
    `ann_id === ann_id` condition (it can never match across frames).
  - Start the loop on `play`, stop on `pause`/`ended`; call `draw()` once on
    `loadedmetadata` and `seeked`, and keep `timeupdate` for the seek bar/time.
  - `_vpDraw = draw;` after `await awaitVidInfo();` and call `draw()` once.
- `closeVideoPlayer`: `_stopVpLoop(); _vpDraw = null;` before clearing the
  source.
- `vpToggleInterp` / `vpToggleBoxes` keep calling `draw()`.
- Do not add CSS transitions or new tokens. This is data, not decoration;
  `prefers-reduced-motion` needs no special case, but do not add motion either.

### 8.3 Edge cases

- The video may be paused when the modal opens: the `loadedmetadata` draw is
  the first paint.
- After the last annotated frame the overlay holds the last geometry; it must
  not jump to frame 0.
- Boxes with no `animal_id` are drawn from the previous keyframe and are not
  interpolated.
- `frame_annotations` is fetched once per open; edits made while the player is
  open are not reflected until it is reopened (documented behaviour).

## Plan §9.2 — JavaScript tests VERBATIM

`npm run test:js` runs `node --test "tests/js/*.test.mjs"`. `package.json` is
`"type": "commonjs"`, so load the module the way
`tests/js/i18n-format.test.mjs` does: read the source with `readFile` and
`import()` it through a `data:text/javascript,` URL.

Cases:

- `pickKeyframes([0,10,20], 25)` → `{k1:20, k2:20, t:0}` (regression: no
  extrapolation past the last frame).
- `frame < first` → `{k1:0, k2:0, t:0}`.
- exactly on a key → `k1 === k2`, `t === 0`.
- midpoint → `t === 0.5`.
- one key → `t === 0`.
- `indexByAnimalId`: `null` ids skipped, duplicates → first.
- `lerpBox` at 0, 0.5, 1.

## Plan §10 — Task 2 changelog lines VERBATIM

- Task 2 RU: "Видеоплеер: рамки в режиме «Плавные рамки» двигаются непрерывно
  и не уезжают за последний размеченный кадр."
- Task 2 EN: "Video player: boxes in Smooth boxes mode move continuously and
  no longer fly past the last annotated frame."

Add under the existing `V16.1.0` entry, RU in `changes` and EN in `changesEn`,
after the Task 1 line, same order.

## Acceptance

1. `js/features/video-overlay.js` exports `pickKeyframes`, `lerpBox`, `indexByAnimalId` with JSDoc types, `// @ts-check`, no DOM access, no imports of `main.js`.
2. `pickKeyframes` clamps at both edges (`frame <= first` and `frame >= last` → `{k1: edge, k2: edge, t: 0}`), never returns `k2 < k1`, returns `null` for an empty list.
3. `indexByAnimalId` skips null/undefined/non-finite ids and keeps the first on duplicates.
4. In the running player on `:8010`, with Smooth boxes on, boxes move continuously while playing (not 4 Hz), hold the last annotated frame's geometry past the last annotated frame, and never jump anywhere unexpected; boxes without `animal_id` are drawn from the previous keyframe and are not interpolated.
5. `openVideoPlayer` stops any previous loop first; `closeVideoPlayer` stops the loop before clearing the source; `play`/`pause`/`ended` start and stop it; `loadedmetadata` and `seeked` draw once.
6. `tests/js/video-overlay.test.mjs` passes under `npm run test:js` and covers every §9.2 case.
7. `js/main.js` does not grow (the math moved out); no new `window.*` global; no emoji, inline style, `!important` or raw hex added.
8. `npm run typecheck:features` is clean; every `scripts/check_ui_rules.py` counter is at or below preflight.

## Verification commands

- `npm run test:js`
- `npm run typecheck:features`
- `pytest -q -m "not slow and not ml"`
- `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py`
- `ruff check .`
- `python scripts/check_ui_rules.py` — no counter above preflight, `main_js_lines` must not grow
- `python scripts/check_i18n.py` — `0`

## Preflight numbers

Taken after commit 1 (`6fcd9b6`):

```
emoji 0 | inline_css 286 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11811 (hard maximum 11811 — must not grow) | i18n 0
```

## Environment

- `:8010` only; `:8000` is never touched, restarted or reused.
- The orchestrator starts/restarts `:8010`; children never start, restart or stop it.
- No ML inference, training, model download or full-pipeline run.
- Visual states to capture: player open paused (first paint), playing with
  Smooth boxes on, past the last annotated frame (must hold), box without
  `animal_id`, light and dark, 1280/1440/1920.

## Owner decisions already made

1. The player "Smooth boxes" is fixed inside V16.1.0, as its own stage and commit.
2. The overlay must be continuous while playing and must never extrapolate.
3. Matching across frames is by `animal_id` only; `ann_id` matching is removed.

## Stop conditions

- a golden contract from `AGENTS.md` §2 would have to change;
- this brief or the plan contradicts `AGENTS.md`, the code or the design docs;
- `main_js_lines` would exceed its post-Task-1 value;
- the work needs a new dependency, a migration or a CSS/token change;
- a child proposes scope outside this brief or the plan.
