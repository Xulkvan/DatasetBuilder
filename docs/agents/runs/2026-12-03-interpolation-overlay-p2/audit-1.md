# code audit — round 1 — 2026-12-03-interpolation-overlay-p2

Mode: diff review of the working tree against base `2240274`, plus an independent
run of the base module with the new tests loaded (`git archive --format=zip 2240274`
into `%TEMP%\opencode\audit-base2`, the current `tests/test_interpolation.py`
copied in; the audited working tree was not modified).

## Verdict

**PASS WITH NOTES** — no P0, no P1. All four findings are closed in code, the
diff is surgical (1 line + 1 line + one service refactor + tests), the new tests
fail on the base implementation for the right assertions, and every required
check is green. Three P3 notes only.

## Findings

| id | severity | file:line | what | why it matters | suggested direction |
|---|---|---|---|---|---|
| F1 | P3 | `services/interpolation_service.py:181-195` | `_nearest_is_hidden` decides "hidden" from an **id mismatch** between the filtered query and `base.with_entities(ImageModel.id)`, and both order only by `frame_index`. `images` has no unique `(video_id, frame_index)` (`models.py:50` is a plain `Column`), so two frames at the same index can make the two queries pick different rows; the ids then differ and the direction answers `out_of_scope`. | Fail-closed only (a false refusal, never a wrong write or a leak), and no current producer is known to create duplicate `frame_index` rows. It is a nondeterminism introduced by comparing two separately ordered queries where the old probe compared `assigned_to` of one row. | Cheapest: make the comparison total-order deterministic — `.order_by(order, ImageModel.id)` in both places (or `_frame_order` returning a tuple). A unique index is the real fix but is a migration and out of this brief. |
| F2 | P3 | `docs/agents/runs/.../implement-backend.md:16,201` | The report says "three new functions instead of four", while four test functions are added (29 tests now, 25 at base: `..._does_not_block_the_other_direction`, `..._nearest_hidden_in_direction_is_out_of_scope`, `..._hidden_intermediate_frame_is_out_of_scope`, `..._preview_and_apply_agree_on_the_reason_per_direction`). | Bookkeeping only; all four exist and pass, nothing is missing. | Correct the wording in the report (or add a 29 = 25 + 4 line), no code change. |
| F3 | P3 | `services/interpolation_service.py:226-230` | `len(visible) != int(total)` is a row-count comparison over a join-free `base`, so it is correct today; but it is the one place where a future `join(Annotation)` added to that `base` would over-count and turn every annotator range into `out_of_scope`. The docstring does not state the no-join precondition. | Not a defect now (I checked: `_mid_frames`'s `base` has no join and `func.count(ImageModel.id)` counts frames, so a frame with several annotations or a `is_deleted` frame cannot fool it). It is the fragility the original A1 finding was about, moved one level up. | One sentence in the docstring ("the interval query must stay un-joined; both sides count frames, not rows") is enough. |

## Acceptance

1. **pass** — An annotator gets a fully visible `prev` range despite a same-`animal_id` hidden frame *after* the current one. `tests/test_interpolation.py:652-698`: frame 9 (user 8) hidden, current frame 5 (user 7), frames 0-4 visible → `preview["prev"] == {"from_frame": 0, "to_frame": 5, "count": 4, "existing": 0}`, `preview["next"] is None`, `preview["reason"] is None`, apply `prev` `created == 4`. Against the base module the same test fails at `tests/test_interpolation.py:679` — `assert None == {'from_frame': 0, 'to_frame': 5, 'count': 4, 'existing': 0}`.
2. **pass** — The probe is `_direction_filter` (`:130-134`) inside one `base` (`:150-158`) used by both the counterpart query and `_nearest_is_hidden` (`:163`, `:181-195`), so it cannot see the other side. Nearest hidden frame *in* the direction still refuses: `test_annotator_nearest_hidden_in_direction_is_out_of_scope` (`:701-743`) → `prev is None`, `reason == "out_of_scope"`, `(created, updated, skipped) == (0,0,0)`, farther visible frame untouched; the empty opposite direction → `no_counterpart` on both paths. Preview/apply agreement is pinned per direction by `test_preview_and_apply_agree_on_the_reason_per_direction` (`:781-829`), which fails on the base module at `:805` (`assert None == {'from_frame': 4, 'to_frame': 8, 'count': 3, ...}`), and by the extended `test_annotator_hidden_counterpart_is_out_of_scope` (`:620-649`), whose apply assertion returns `'no_counterpart'` on the base module — exactly the R1 divergence.
3. **pass** — `_visible_to_user` is deleted (repo-wide grep: only docs mention it; no `assigned_to` predicate remains in the service). `_mid_frames` (`:210-231`) runs the interval query once and takes the visible rows through `effective_image_filter(user, base)`; the hidden detection is `len(visible) != int(base.with_entities(func.count(ImageModel.id)).scalar())` over the same interval predicate (`video_id`, `is_deleted.is_(False)`, `f1 < frame_index < f2`). A hidden intermediate still yields `out_of_scope` and writes nothing: `test_annotator_hidden_intermediate_frame_is_out_of_scope` (`:746-778`) asserts `created/updated/skipped == 0/0/0`, no row on the visible mid frame, hidden frame unchanged.
4. **pass** — 29 tests (25 at base + 4 new functions); the R1 regression test genuinely fails on the base behaviour (see 1, 2). No assertion was weakened: `git diff -U0 -- tests/test_interpolation.py` removes exactly two lines, both a reformat of the `build_candidates(..., user=...)` call. `pytest -q tests/test_interpolation.py` → 29 passed.
5. **pass (code level)** — `js/main.js:3941` now `if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }`. Behaviour on a real resize is preserved: the assignment still clears the backing store, and the following `getContext`/`clearRect`/full geometry pass repaints every box; nothing inside `draw()` depends on the assignment side effect (`strokeStyle`, `fillStyle`, `lineWidth`, `font` are set per call; no transform/`scale`/`save`). Playback smoothness and pixel output are rendering behaviour owned by `visual-auditor` — `not verifiable by code audit`.
6. **pass (code level)** — `js/keyboard.js:193` (`else if (top === 'videoPlayerModal') window.closeVideoPlayer();`) is one inserted branch immediately before the generic fallback; no other branch or its order changed. `closeVideoPlayer` (`js/main.js:4028-4034`, exported `:4061`) is the same closer the backdrop map (`js/main.js:9216`) and the X button (`index.html:1097`, `data-action="closeVideoPlayer"`) already use: `_stopVpLoop()`, `_vpDraw = null`, `el.pause()`, `removeAttribute('src')`, `load()`, `closeModal('videoPlayerModal')`; `closeModal` (`js/ui.js:73-115`) still returns focus to `__returnFocus` with `#mainContent` as fallback. The player is on `MODAL_STACK` (`openModal('videoPlayerModal')` at `js/main.js:3905`). Runtime close/pause/loop/focus observation is `visual-auditor`'s; `not verifiable by code audit`.
7. **pass** — `main_js_lines` 11811 = the hard maximum, no growth; every counter at or below preflight (emoji 0, inline_css 286, important_css 64, patch_tags 265, raw_hex_css 48, cyrillic_html 0, window_globals 513); `check_i18n.py` 0; the diff touches no CSS/HTML/i18n file, so no new `window.*`, emoji, inline style, `!important` or raw hex is possible; the baseline file was not rewritten (no `--write-baseline`, `git status` shows only the four source files).

Cross-checks asked for, all verified in code: no annotation of a hidden frame is read (`frame` comes from the filtered query; `_nearest_is_hidden` selects `ImageModel.id` only, i.e. *fewer* columns than the old probe's `id, frame_index, assigned_to`; `_mid_frames` loads only visible rows, hidden ones are counted); preview and apply still share `_resolve_range` → `_neighbour` (`:234-254`, `:375`, `:424`); the `count` comparison cannot be fooled by a `is_deleted` frame (excluded on both sides of the same `base`) or by a frame with several annotations (no join in `_mid_frames`); the probe cannot leak a hidden frame beyond the sanctioned `out_of_scope` (it is now scoped to the requested direction, so the far-side existence oracle the R1 finding described is gone); visible set and hidden detection share one interval predicate (`:220-230`).

## Commands

Run with `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`; no server was started, restarted or stopped; no ML work.

- `git status --short` → `M js/keyboard.js`, `M js/main.js`, `M services/interpolation_service.py`, `M tests/test_interpolation.py`, `?? docs/agents/runs/2026-12-03-interpolation-overlay-p2/`
- `git diff --stat` → `js/keyboard.js +1`, `js/main.js 1 changed`, `services/interpolation_service.py 94 changed`, `tests/test_interpolation.py +203`; 4 files, 252 insertions, 48 deletions
- `git diff --check` → clean (exit 0)
- `pytest -q tests/test_interpolation.py` → `29 passed in 3.02s`
- `pytest -q -m "not slow and not ml"` → `1118 passed, 2 skipped in 288.71s` (skips: symlink not supported, `test_imports.py:76`; symlinks unavailable, `test_keypoint_schema_history.py:924`)
- `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py` → `135 passed in 13.37s`
- `ruff check .` → `All checks passed!`
- `npm run typecheck:features` → clean (only the npm banner and `tsc --noEmit -p tsconfig.features.json`, no diagnostics)
- `npm run test:js` → `tests 261 / pass 261 / fail 0 / skipped 0 / todo 0`, duration_ms 1037.5
- `check_ui_rules.py` → `emoji 0 | inline_css 286 (300) | important_css 64 (64) | patch_tags 265 (267) | raw_hex_css 48 (79) | cyrillic_html 0 | window_globals 513 (516) | main_js_lines 11811 (12306)`; `OK: no UI debt regression.`
- `check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0).`
- `python -m mypy app.py services/ routers/ --ignore-missing-imports` (extra, AGENTS §7) → `Found 89 errors in 14 files (checked 69 source files)`, `0` mentions of `interpolation_service` — same total as the implementer's claim, no new error in the changed module
- Base-behaviour probe (`git archive --format=zip -o … 2240274` → `%TEMP%\opencode\audit-base2\src`, current test file copied in):
  - `pytest -q tests/test_interpolation.py -k "hidden_counterpart_does_not_block or nearest_hidden_in_direction or hidden_intermediate or preview_and_apply_agree"` → `2 failed, 2 passed`; failures: `:679 assert None == {'from_frame': 0, 'to_frame': 5, 'count': 4, 'existing': 0}` and `:805 assert None == {'from_frame': 4, 'to_frame': 8, 'count': 3, 'existing': 0}`
  - `pytest -q tests/test_interpolation.py -k "hidden_counterpart_is_out_of_scope or scope_is_fail_closed"` → `1 failed, 1 passed`; failure: `:644 assert 'no_counterpart' == 'out_of_scope'` (the R1 preview/apply divergence, now pinned)
- `python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/16.1.0-interpolation-plan.md` → see below; identical to the orchestrator's pre-audit value

## Tree-SHA256

`sha256:fac54745fdd8130e3b31ae9f5e59cde20137f5e295bcd783eafc380b895a72a8`

Recomputed during this audit: identical to the value the orchestrator recorded before the audit.

## Scope creep

None. `git status --short` lists exactly the four files the brief assigns
(`services/interpolation_service.py`, `tests/test_interpolation.py`,
`js/main.js`, `js/keyboard.js`) and nothing else; the only other entry is this
run's own `docs/agents/runs/2026-12-03-interpolation-overlay-p2/` directory.
`docs/16.1.0-interpolation-plan.md`, `index.html`, `i18n.js`, `style.css`,
`js/features/*`, `services/route_permissions.py`, `routers/images.py` and
`config.py` are untouched, as the non-goals require. `tests/js/video-overlay.test.mjs`
is untouched with the reason the brief asked for (the canvas rule has no DOM-free
home inside the allowed paths; the Escape chain is DOM-bound).

## Notes for the owner

- The two UI findings have no automated guard (brief-permitted); the cheapest
  durable one is a Python source-contract test on the `keyboard.js` branch plus a
  `needsResize(canvas, w, h)` helper, both needing a path outside this brief.
- F1's tie risk disappears with `ORDER BY frame_index, id`; a unique
  `(video_id, frame_index)` index would be the real fix but is a migration.
- `_mid_frames` now runs one extra aggregate per direction per request (~2 per
  preview) for every user, annotator or not — documented, bounded by
  `MAX_VIDEO_FRAMES`, not worth a branch.
