# Code audit — video-overlay-c (round 1)

- **Run:** `2026-12-02-video-overlay-c`
- **Base commit:** `6fcd9b6` (Task 1)
- **Tree audited:** working tree (uncommitted); `js/features/video-overlay.js` and
  `tests/js/video-overlay.test.mjs` are untracked and were read in full.
- **Round:** 1

## Verdict

**PASS WITH NOTES**

No P0/P1. Every brief acceptance bullet that is code-verifiable passes; the
runtime part of bullet 4 belongs to `visual-auditor` and is currently blocked by
the demo instance (no playable video: `/api/videos/1` is 404). Findings are one
P2 performance risk and four P3 notes.

## Findings

No P0/P1 findings.

| id | severity | file:line | what | why it matters | suggested direction |
|---|---|---|---|---|---|
| F-1 | P2 | `js/main.js:3941` | `draw()` re-assigns `canvas.width`/`canvas.height` on **every** call. The new rAF tick (`js/main.js:3888`) calls it ~60×/s, where the old `timeupdate` called it ~4×/s; `clearRect` at `js/main.js:3943` then repeats the clear the resize already did. | Assigning `canvas.width` resets the drawing state and the backing store; at 1920×1080 that is ~8 MB touched 60×/s. This is the exact smoothness the stage is fixing, and it is untested until the visual audit. | Assign only when the CSS size actually changed (`if (canvas.width !== W || canvas.height !== H)`); otherwise keep `clearRect`. Confirm with `visual-auditor` at 1920. The implementer already flagged this as a next-step risk. |
| F-2 | P3 | `js/main.js:3964` | `const { k1, k2, t } = kf;` shadows the module-level i18n `t` inside `draw()`. | Today `draw()` uses no translation so nothing breaks; a future `t('…')` inside `draw()` would call a number and throw. This diff introduces the shadow. | Rename the interpolation fraction to `mix`/`frac`, or destructure as `{k1, k2, t: frac}`. |
| F-3 | P3 | `docs/agents/runs/2026-12-02-video-overlay-c/seed-demo-video.py` | Untracked run artefact outside the brief's `## Ownership`; the implementer report does not mention it. It writes only into the demo SQLite DB under `%TEMP%\pdb-baseline` (and reads demo uploads there), never the repo or real data. | The brief says any other path needs a stated reason and becomes a finding. It is operational evidence, excluded from the tree hash, so there is no product risk — but an unexplained extra file should not reach commit 2 silently. | State it in the implementer report as run evidence, or delete it before the gate. Separately, the visual audit is still blocked: no playable video resolves on `:8010` (see acceptance 4). |
| F-4 | P3 | repo-local `.env` (untracked) | `pytest -q -m "not slow and not ml"` is red on this machine: 3 failures in `tests/test_import_inspect_phase2.py` and `tests/test_zip_bomb.py`. Root cause is the local untracked `.env` (`MAX_EXTRACTED_FILES=100000`, `MAX_EXTRACTED_MB=102400`), which `database.py` loads via `load_dotenv()` and `tests/conftest.py:118` picks up by reloading `config`. Not caused by this diff: a detached worktree at `6fcd9b6` passes those three tests without the env values and fails them with the same values exported; the diff touches only JS. | Do not treat the red suite as a regression of this stage, but the Definition of Done is not green on this machine and the report's "3 failed" line is accurate. | Run the gate with the default caps (or a temp worktree without `.env`), or make those tests derive the counts from `config.MAX_EXTRACTED_FILES` instead of hardcoding 10 500/20 000. Owner decision: keep the local `.env` or align it. |
| F-5 | P3 | `scripts/check_ui_rules.py` baseline | The ratchet baseline is still `main_js_lines 12306`; the script therefore permits growth from the current 11811 up to 12306. The brief's hard maximum (11811) is enforced only by the brief/orchestrator. | A later stage can silently grow `main.js` and still see "no UI debt regression". | After Task 2 commits, lower the baseline deliberately so the ratchet enforces the value the stage reached. No `--write-baseline` was used in this run. |

## Acceptance

### Brief acceptance

1. **Pure module exports `pickKeyframes`, `lerpBox`, `indexByAnimalId` with JSDoc, `// @ts-check`, no DOM, no `main.js` import — pass.**
   Evidence: `js/features/video-overlay.js:1` (`// @ts-check`), typedefs at :14-16, exports at :27, :54, :72. The file has no `import`, no `document`/`window` use (only a comment mentions `window` at :8), and no access to `main.js`. `npm run typecheck:features` compiles it (`tsconfig.features.json` includes `js/features/**/*.js`, strict + `noUncheckedIndexedAccess`).

2. **`pickKeyframes` clamps at both edges, never `k2 < k1`, empty list → `null` — pass.**
   Evidence: `js/features/video-overlay.js:28` (empty → null), :31 (`frame <= first` → `{first,first,0}`), :32 (`frame >= last` → `{last,last,0}`), :34-43 (loop; `t` computed only when `k1 !== k2`, so `t` ∈ [0,1] for ascending keys). Direct probe: `pickKeyframes([0,10,20],25)` → `{"k1":20,"k2":20,"t":0}`; `...,-5` → `{"k1":0,"k2":0,"t":0}`; `...,10` → `{"k1":10,"k2":10,"t":0}`; `...,15` → `{"k1":10,"k2":20,"t":0.5}`; `pickKeyframes([7],99)` → `{"k1":7,"k2":7,"t":0}`; `pickKeyframes([],0)` → `null`.

3. **`indexByAnimalId` skips null/undefined/non-finite and keeps the first duplicate — pass.**
   Evidence: `js/features/video-overlay.js:76-78` (`typeof id !== 'number' || !Number.isFinite(id)` continue, `if (!byId.has(id))`). Direct probe with null, undefined, NaN, Infinity, an absent property, and two id-3 rows → map size 1 and the first row kept.

4. **Running player on `:8010`: continuous motion, hold past the last annotated frame, no unexpected jump, no-`animal_id` boxes not interpolated — not verifiable by code audit (runtime part); deterministic rules pass; `visual-auditor` owns the runtime check.**
   Evidence (deterministic): `js/main.js:3962` draws from `pickKeyframes(keys, el.currentTime * extractFps)`; :3966 disables matching when `k1 === k2`; :3971-3980 interpolates only when `a.animal_id != null` and the id is in `indexByAnimalId(frameAnns[String(k2)] || [])`, otherwise keeps the k1 box. Frame index alignment is correct: frames are extracted at `extract_fps` and stored `frame_index = idx` (`app.py:1491`, :1518, :1546-1554`), so `currentTime * extractFps` is the sampled index, not the source-video frame (`plan §12`). Runtime blocked: `GET http://127.0.0.1:8010/api/videos/1` → 404, while `/api/videos/1/frame_annotations` → 200; the implementer reported the same. The visual auditor must confirm 60 Hz smoothness, the hold after the last frame, and light/dark at 1280/1440/1920.

5. **`openVideoPlayer` stops any previous loop first; `closeVideoPlayer` stops before clearing; `play`/`pause`/`ended` start/stop; `loadedmetadata`/`seeked` draw once — pass.**
   Evidence: `js/main.js:3900-3902` (`_stopVpLoop()`, `_vpDraw = null`, old property handlers cleared) before `el.src` at :3904; `_stopVpLoop`/`_startVpLoop` at :3883-3890, with `_startVpLoop` cancelling first so a second `play` event cannot stack; :3997 (`onloadedmetadata`/`onseeked` → one `draw()` each), :3998 (`onplay` → `_startVpLoop`), :3999 (`onpause`/`onended` → `_stopVpLoop`), :4000-4006 (`ontimeupdate` keeps seek bar/time only); :4030-4032 (`_stopVpLoop(); _vpDraw = null;` before `removeAttribute('src')`/`load()`). `_vpDraw = draw` after `await awaitVidInfo()` at :4022-4024, so a paused first paint exists. Caveat, pre-existing and not loop stacking: two `openVideoPlayer` calls that complete out of order could still install the older `draw`/`keys`; local fetches make this narrow.

6. **`tests/js/video-overlay.test.mjs` passes under `npm run test:js` and covers every §9.2 case — pass.**
   Evidence: the file loads the source with `readFile` + `data:text/javascript,` exactly like `tests/js/i18n-format.test.mjs` (`tests/js/video-overlay.test.mjs:6-13`). Cases: past-last regression :15, below-first :21, exact key :25, midpoint :32, one key :39, empty list :45, `k2 >= k1`/`t` sweep :49, `indexByAnimalId` null/undefined/NaN/Infinity/duplicate :59, `lerpBox` at 0/0.5/1 :73. `npm run test:js`: 261 tests, 261 pass (9 new).

7. **`js/main.js` does not grow; no new `window.*`; no emoji, inline style, `!important`, raw hex — pass.**
   Evidence: `main.js` is 11811 lines at `6fcd9b6` and 11811 in the working tree (`git diff --numstat` is 37/37 for the file; `Get-Content .Count` 11811/11811). Added lines declare only module-level `let _vpRaf`/`_vpDraw` (`js/main.js:3880-3881`); `window_globals` stays 513. `check_ui_rules.py`: emoji 0, inline_css 286, important_css 64, raw_hex_css 48, cyrillic_html 0 — all equal to preflight; no CSS file changed.

8. **`npm run typecheck:features` clean; every `check_ui_rules.py` counter at or below preflight — pass.**
   Evidence: typecheck exits with no diagnostics; ratchet table: emoji 0 | inline_css 286 | important_css 64 | patch_tags 265 | raw_hex_css 48 | cyrillic_html 0 | window_globals 513 | main_js_lines 11811, followed by `OK: no UI debt regression.`

### Plan §8.1–§8.3 rules

- §8.1 signatures, typedefs, `// @ts-check`, no DOM — pass: `js/features/video-overlay.js:1-16,27,54,72`.
- §8.1 clamp/`k2 >= k1`/empty → null — pass: module :28-43; probe above.
- §8.1 `indexByAnimalId` null/undefined/non-finite/first-wins — pass: module :76-78; probe above.
- §8.1 `lerpBox` linear on all four — pass: module :55-60; probe `(0,0,1,1)↔(1,2,3,4)` at 0.5 → `{x:0.5,y:1,w:2,h:2.5}`.
- §8.2 import the three helpers — pass: `js/main.js:65-66`.
- §8.2 module-level `_vpRaf`/`_vpDraw` + `_startVpLoop`/`_stopVpLoop` — pass: :3880-3890.
- §8.2 `_stopVpLoop()` first in `openVideoPlayer` — pass: :3900 (the element lookups precede it; nothing else runs between).
- §8.2 `keys` built once after `frame_annotations` — pass: :3910-3914.
- §8.2 `draw()` uses `pickKeyframes(keys, el.currentTime * extractFps)` — pass: :3961-3964.
- §8.2 `k1 === k2` draws without matching — pass: :3966 (isInterp requires `k1 !== k2`); :3973 keeps the k1 box.
- §8.2 interpolation uses `indexByAnimalId(frameAnns[String(k2)] || [])`, only `animal_id != null` boxes in the map — pass: :3968, :3974-3979.
- §8.2 old `ann_id === ann_id` condition removed — pass: no `ann_id` left in `js/main.js` except the Task 1 comment at :4068.
- §8.2 start on `play`, stop on `pause`/`ended`, one `draw()` on `loadedmetadata`/`seeked`, `timeupdate` keeps seek bar/time — pass: :3997-4006.
- §8.2 `_vpDraw = draw` after `await awaitVidInfo()` and one paint — pass: :4022-4024.
- §8.2 `closeVideoPlayer` order — pass: :4030-4032.
- §8.2 `vpToggleInterp`/`vpToggleBoxes` still call `draw()` — pass: :3995, :4020.
- §8.2 no CSS transition/token — pass: no CSS file in the diff.
- §8.3 paused first paint — pass by :3997 + :4024 (metadata already loaded ⇒ :4024 paints; loaded later ⇒ the handler paints).
- §8.3 hold past the last frame, never jump to frame 0 — pass: clamp at module :32.
- §8.3 boxes without `animal_id` drawn from the previous keyframe, not interpolated — pass: :3974.
- §8.3 `frame_annotations` fetched once per open — pass: :3910-3912.
- §10 changelog RU/EN lines verbatim, under `V16.1.0`, after Task 1, same order — pass: `js/changelog.js:27` and :36 (entry starts `{ version: 'V16.1.0', current: true, ...}` at :19).

## Commands

All Python commands were run with
`C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`; `python`
below means that interpreter. `npm` and `node` are the repo's local toolchain
(Node v24.21.0).

```
$ npm run test:js
> node --test "tests/js/*.test.mjs"
... (9 new video-overlay tests listed, all ✔)
ℹ tests 261
ℹ pass 261
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ duration_ms 996.2556
```
```
$ npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(no diagnostics; exit 0)
```
```
$ pytest -q -m "not slow and not ml"
FAILED tests/test_import_inspect_phase2.py::test_inspect_refuses_a_junk_only_archive
FAILED tests/test_import_inspect_phase2.py::test_inspect_admits_the_file_cap_with_directory_entries
FAILED tests/test_zip_bomb.py::test_zip_with_too_many_files_rejected
3 failed, 1111 passed, 2 skipped in 140.31s (0:02:20)
```
Pre-existing/environment check for those three (detached worktree at `6fcd9b6`, removed afterwards):
```
# worktree without the local .env:
3 passed in 24.62s
# same worktree with MAX_EXTRACTED_FILES=100000, MAX_EXTRACTED_MB=102400 (the local .env values):
3 failed in 26.49s
```
```
$ pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py
135 passed in 8.17s
```
```
$ ruff check .
All checks passed!
```
```
$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             265       267      -2
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11811     12306    -495

OK: no UI debt regression.
```
```
$ python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
```
```
$ python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/16.1.0-interpolation-plan.md
sha256:029cb73536d2126a5e620ce2837d69fec774ced150c1eb357552ca644a506c44
```
Extra, because `js/main.js` is outside `typecheck:features`:
```
$ node -e "acorn.parse(<file>, {ecmaVersion:2024, sourceType:'module'})"
js/main.js parse OK
js/changelog.js parse OK
js/features/video-overlay.js parse OK
```
Server spot-check (read-only, `:8010`): `/api/videos/1/frame_annotations` → 200 with frames; `/api/videos/1` → 404; `/js/features/video-overlay.js` → 200 (2631 bytes).

## Tree-SHA256

```
sha256:029cb73536d2126a5e620ce2837d69fec774ced150c1eb357552ca644a506c44
```

This matches the value the orchestrator recorded before the audit. My only write
is this report under `docs/agents/runs/`, which is excluded from the hash.

## Scope creep

Tracked diff: only `js/main.js` (37/37, video-player section + one import block)
and `js/changelog.js` (2 lines), both owned by the brief. New files:
`js/features/video-overlay.js` and `tests/js/video-overlay.test.mjs`, both owned.
`package.json`, CSS, tokens, `i18n.js`, Python, `docs/16.1.0-interpolation-plan.md`
and `index.html` are untouched; no new dependency, no `--write-baseline`, no
`window.*` assignment, no deleted or weakened test.

Outside `## Ownership`: `docs/agents/runs/2026-12-02-video-overlay-c/seed-demo-video.py`
(untracked run artefact, unmentioned in the implementer report; writes only to
`%TEMP%\pdb-baseline`) — F-3. The other extra files in that directory
(`brief.md`, `journal.md`, `implement-frontend.md`, this audit) are run evidence,
which is the expected scratch area and is excluded from the tree hash.

One environment note, not part of the tree: the untracked local `.env`
(`MAX_EXTRACTED_FILES=100000`, `MAX_EXTRACTED_MB=102400`) turns three unrelated
security-cap tests red on this machine (F-4). I could not attribute the file to
this run and it is gitignored; the same failures reproduce on `6fcd9b6` with the
same values.
