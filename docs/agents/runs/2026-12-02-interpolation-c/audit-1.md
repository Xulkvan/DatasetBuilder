# Audit — 2026-12-02-interpolation-c, round 1 (code)

- Run: `2026-12-02-interpolation-c` (V16.1.0 interpolation, Task 1, Stages A+B)
- Base commit: `ba80862`; change read as `git diff ba80862` plus the three untracked files
  (`services/interpolation_service.py`, `js/features/interpolation.js`,
  `tests/js/interpolation-dialog.test.mjs`).
- I did not edit product code, tests, CSS or the brief. Browser, rendering, keyboard
  feel and visual states are `visual-auditor` territory; bullets that need them are
  marked `not verifiable by code audit` below.

## Verdict

**PASS WITH NOTES** — 0 × P0, 0 × P1, 1 × P2, 6 × P3.
Every code-verifiable acceptance bullet and every plan §5/§6/§7/§9.1 requirement I can
inspect holds. The security rewrite is real: the raw `from_ann_id`/`to_ann_id` body and
its id-guessing path are gone from the code, `annotation_id` resolves through
`check_image_access`, a foreign project / deleted image is the same 404, annotator
visibility is fail-closed on the counterpart *and* the intermediate frames, and the
write loop is chunked with one commit and a rollback guard. The two open items are a
duplicated visibility predicate (future-drift risk, P2) and several documented P3
deviations/cleanup notes; none is user-visible on the main path.

## Findings

| id | severity | file:line | what | why it matters | suggested direction |
|---|---|---|---|---|---|
| A1 | P2 | `services/interpolation_service.py:122-129` (used at `:226`, `:178`) | `_visible_to_user` re-implements `effective_image_filter`'s predicate (`assigned_to is NULL or == uid`, plus the `uid <= 0` / non-annotator bypasses) as a Python mirror instead of deriving visibility from the canonical helper. | This is the one security predicate that decides whether an intermediate frame may be written. The mirror is correct today (I checked it line by line against `services/project_access.py:59-68`), but if the canonical filter changes (e.g. project membership is added) the mirror silently diverges and `_mid_frames` can write to frames the canonical rule hides — a security regression with no failing test. | Keep the mirror's *fail-closed* intent but make it single-source: run the interval query twice (unfiltered for the hidden-frame probe, `effective_image_filter(user, q)` for the visible set) and compare, or extract one shared predicate both functions call. |
| A2 | P3 | `services/interpolation_service.py:486-491` | The `try/except → db.rollback()` wraps the chunk loop only; `db.commit()` and `_invalidate_stats_cache(project_id)` are outside it. | A commit-time failure is atomic in the DB and the request-scoped session is closed anyway, but an exception from `_invalidate_stats_cache` (e.g. lock) would surface as a 500 *after* rows are committed, which contradicts the "error ⇒ nothing written" story the UI implies. | Wrap `db.commit()` in its own `try/except: db.rollback(); raise`, and call `_invalidate_stats_cache` after success in a guard that logs instead of failing the response (the data is already committed). |
| A3 | P3 | `services/interpolation_service.py:166-181` | For an annotator, if the *nearest* frame carrying the `animal_id` is hidden and no visible counterpart exists, the probe returns `out_of_scope`; §6.3/§6.6 read more like `no_counterpart` when no *counterpart* frame is resolvable. | Behaviour is fail-closed (nothing written) either way; only the toast differs (`interpolate.outOfScope` vs `interpolate.noCounterpart`). It also tells the annotator a hidden frame carries that id — the plan's fail-closed clause arguably sanctions this, but the reading is an interpretation, not the matrix. | Confirm with the owner; if `no_counterpart` is preferred, only run the probe when a visible counterpart was found (hidden frames inside the interval are already caught by `_mid_frames`), and update `tests/test_interpolation.py:610-631`. |
| A4 | P3 | `tests/test_interpolation.py:274-295` | `test_chunk_failure_rolls_back_the_whole_range` patches `_upsert_keypoints` to raise and asserts *after the session is closed* that the middle frames are empty. | Closing a session without a commit also discards the flushed rows, so the test passes even if the explicit `db.rollback()` were removed — it proves "no stray commit", not "rollback runs". The brief asks for both. | After catching the exception, query the same session before `close()` (`db.query(Annotation).filter(...).count() == 0`), or spy on `db.rollback`; keep the post-close assertion too. |
| A5 | P3 | `js/main.js:4973` | `window._currentAnnIds = (anns || []).map(...)  // for interpolation` still runs; nothing reads the global any more (`grep` finds only this assignment). | Dead state on every image open, and a comment that advertises a mechanism the plan explicitly banned. Not a behaviour defect (`window_globals` stayed 513) and the save-path edit was outside this role's region per the frontend report. | Remove the assignment and its comment in a follow-up brief that owns the save path (plan §12 says stop and report if another user appears — none did). |
| A6 | P3 | `index.html:732` | The inspector tooltip is still `data-tooltip="Интерполировать между двумя ключевыми кадрами"` (RU literal, describes the old "between two key frames" flow). | Pre-existing and outside this brief's file list (the brief forbids editing `index.html`), so it is not this change's defect, but it is the one piece of user-facing copy the new flow did not reach. | A follow-up shell brief: `data-i18n-tooltip` + a new RU/EN key, e.g. "interpolate to the neighbouring frame by animal_id". |
| A7 | P3 | `js/features/interpolation.js:415-419` | An apply that returns a `reason` returns before `haptic('success')` and `ctx.refresh()`; plan §7.3's pseudocode places those two lines after the reason/result branch. | Deliberate and documented (nothing was written; a success haptic would lie), and `tests/js/interpolation-dialog.test.mjs` pins it. If the owner wanted the list re-read on every apply, a legitimate `reason` (e.g. a concurrent change) would leave it stale. | Keep as is unless the owner objects; if not, move only `await ctx.refresh()` before the early return and leave the haptic out. |

## Acceptance

### Brief acceptance bullets

| # | Result | Evidence |
|---|---|---|
| 1 | **pass** | `build_candidates` always emits the 7 §5.1 keys (`services/interpolation_service.py:355-388`); a direction is filled only when `_Range.available` (`:72-78`, `:374-385`); `_reason_for_ranges` returns `None` if any direction is available (`:276-287`). `tests/test_interpolation.py::TestCandidates::test_candidates_report_both_directions`, `::test_candidates_single_direction`, `::test_response_shapes_are_stable` pass (25/25 file, 160/160 with the contract suites). |
| 2 | **pass** | `routers/images.py:883-886` (`annotation_id: int`, `direction: Literal["prev","next"]`, `overwrite: bool = False`), POST route `:899-906`; the old body has no `annotation_id` → 422. `test_old_body_is_rejected`, `test_direction_is_prev_or_next_only`, `test_candidates_require_annotation_id` pass. |
| 3 | **pass** | Apply re-resolves (`:420`) then lerps `x/y/w/h` (`:453-457`), keypoints via `_keypoint_plan` (`:310-322`), `behavior=source.behavior` on create (`:471-479`), counts per frame and `interpolated_frames = created + updated` (`:499-502`). `test_prev_direction_creates_middle_frames` (midpoint asserted with `pytest.approx`), `test_next_direction_from_first_frame`, `test_keypoints_visibility_rule`, `test_duplicate_animal_id_picks_max_iou` pass. |
| 4 | **pass** | Skip path `:460-464` (geometry/kp/behaviour untouched, `skipped += 1`), overwrite path `:465-469` rewrites the one smallest-id row plus common keypoints (`_upsert_keypoints` `:325-344`). `test_overwrite_false_skips_existing`, `test_overwrite_true_rewrites_geometry_keypoints_behavior` pass. Both pin the endpoint by stubbing `_neighbour` — explicitly sanctioned by owner decision 8 / the brief ("the backend overwrite tests pin the endpoint with a stubbed neighbour"); the production path is not special-cased. |
| 5 | **pass** | `_resolve_annotation:104-110` returns the same 404 `{key:"error.annotationNotFound", fallback:"Annotation not found"}` for missing / other-project / deleted-image; `check_image_access` runs first. `test_cross_project_annotation_is_rejected` asserts 404 on both verbs and that project B rows are untouched; `test_deleted_image_annotation_returns_404`. Annotator fail-closed: `_neighbour:163-181` and `_mid_frames:217-227`; `test_annotator_scope_is_fail_closed` (hidden middle frame, service called directly) and `test_annotator_hidden_counterpart_is_out_of_scope` both return `out_of_scope` and write nothing. |
| 6 | **pass** | `_endpoint_reason:113-119` (`no_video` before `no_animal_id`), adjacency via `_Range.reason:80-86`, `no_counterpart` when no frame resolves. All are 200 with zero counters (`:415-428`). `test_non_video_image_returns_no_video`, `test_annotation_without_animal_id_returns_no_animal_id`, `test_no_counterpart_returns_zero`, `test_adjacent_frames_return_zero` pass. |
| 7 | **pass** | `services/route_permissions.py:172-175` adds only the GET rule (diff is +3 lines; no existing rule touched); `config.py:201` `INTERPOLATE_CHUNK = 500`; loop `services/interpolation_service.py:447-488` with `db.flush()` per chunk (`:484`), one `commit()` (`:490`), `rollback()` on error (`:486-488`), `_invalidate_stats_cache(project_id)` after commit (`:491`), one `log_status` (`:492-497`). `test_candidates_route_permission_rule`, `test_writes_in_chunks`, `test_chunk_failure_rolls_back_the_whole_range` pass. |
| 8 | **not verifiable by code audit** | Owned by `visual-auditor` on `:8010`. Static evidence: the module never calls `showPrompt` and never reads an id from the user (`js/features/interpolation.js:309-433`); the inspector button still reaches it through `window.openInterpolateDialog` (`js/main.js:4070-4082`, `js/events.js:24-30`, `js/command_palette.js:289`); the track note/direction/overwrite gating are `t('interpolate.*')` (`:383-389`, `:201-293`), and `refresh: loadImages` (`js/main.js:2621`) reloads the image list. |
| 9 | **not verifiable by code audit** | Owned by `visual-auditor`. Static evidence: native `<input type="radio" name="interp-direction">` and checkbox inside labels (`js/features/interpolation.js:220-271`), `data-autofocus` on the checked radio (`:225`), `#dialogOk`'s Enter handler resolves to the autofocus button (`js/ui.js:187-231`, `:554`), Escape/backdrop/focus-return come from `js/ui.js:437-562` and `js/keyboard.js`; `style.css` was not changed, so the pre-existing `.radio-*`, `.checkbox-inline`, focus ring and dark tokens apply. Overwrite row absent at `existing === 0` is correct per owner decision 8. |
| 10 | **pass** | `check_ui_rules.py`: emoji 0, inline_css 286, important_css 64, patch_tags 265, raw_hex_css 48, cyrillic_html 0, window_globals 513, main_js_lines **11811** (preflight 11815, hard max 11815) — all at or below preflight. `js/main.js` diff is one import + the wiring block; the module adds no `window.*`, no `innerHTML`, no inline style, no new id. No baseline file changed (`git status` has no ratchet file). |
| 11 | **pass** | All 13 §9.1 test names exist and pass: `pytest --collect-only` lists them (see Commands); `pytest -q tests/test_interpolation.py` → `25 passed`. The overwrite reachability question is owner decision 8, documented in the test docstring. |

### Plan requirements

| Requirement | Result | Evidence |
|---|---|---|
| §5.1 preview shape / null directions / reason only when both null / 404 | **pass** | `services/interpolation_service.py:351-388`, `_resolve_annotation:96-110`; tests above. |
| §5.2 POST shape, 422 old body, no `auto`, re-resolve | **pass** | `routers/images.py:883-906`; `apply_interpolation:391-428` calls `_resolve_range` over `DIRECTIONS` validation `:399-401`; tests `test_old_body_is_rejected`, `test_direction_is_prev_or_next_only`. |
| §6.1 files and thin router | **pass** | The router functions are 4 lines each (`routers/images.py:890-896`, `:899-906`); all logic lives in the new service. |
| §6.2 service surface (`build_candidates`, `apply_interpolation`) | **pass** | `:351`, `:391`; helpers `_resolve_annotation`, `_neighbour`, `_pick_by_iou`, `_mid_frames`, `_lerp`, `_upsert_keypoints` all present. |
| §6.3 endpoints are video frames, never `or 0` | **pass** | `_endpoint_reason:113-119` checks `is None`; `grep` finds no `frame_index or 0` in the new service or router. |
| §6.3 `animal_id` from the current annotation, `None → no_animal_id` | **pass** | `:113-119`, `:430`. |
| §6.3 counterpart direction + `is_deleted` + `effective_image_filter` | **pass** (with A1 note) | `_neighbour:149-164` applies both; the hidden-counterpart probe is metadata-only (`:166-177`). |
| §6.3 duplicate id → max IoU, tie → smaller id | **pass** | `_pick_by_iou:203-207` (`min` of `(-iou, id)`); `test_duplicate_animal_id_picks_max_iou`. |
| §6.3 intermediate frames strict, not deleted, visible, ordered | **pass** | `_mid_frames:210-227` (strict `>`/`<`, `is_deleted.is_(False)`, `order_by(frame_index)`), visibility via the verified `_visible_to_user` mirror. |
| §6.3 out-of-scope is fail-closed | **pass** | `_resolve_range:235-248`, `apply:426-428`; two annotator tests. |
| §6.3 `count 0` → `no_intermediate_frames` | **pass** | `_Range.reason:80-86`; `test_adjacent_frames_return_zero`. |
| §6.3 source/target and `t` strictly in (0,1) | **pass** | `:435-440`, `t` at `:453`; mids are strict so `t` cannot leave the open interval. |
| §6.3 geometry lerp in normalised space | **pass** | `:453-457`; no conversion, no pipeline touch. |
| §6.3 keypoint rule (common names, visibility AND, no delete) | **pass** | `_keypoint_plan:310-322`, `_upsert_keypoints:325-344`; `test_keypoints_visibility_rule`. |
| §6.3 behaviour copied on create / replaced on overwrite | **pass** | `:466`, `:477`; both overwrite tests. |
| §6.3 create/update field set | **pass** | Create sets exactly `image_id,x,y,w,h,label,confidence=None,is_frozen=False,behavior,animal_id` (`:471-479`); update touches only geometry/behavior/common keypoints (`:465-468`). |
| §6.3 smallest-id existing row, duplicates untouched | **pass** | `_existing_by_image:253-273` (`order_by(image_id,id)` + `setdefault`). |
| §6.3 overwrite false skip / true update, counts per frame | **pass** | `:460-469`, `:499-502`. |
| §6.4 GET permission rule, no weakening | **pass** | `services/route_permissions.py:172-175`; diff adds 3 lines and changes none; `test_candidates_route_permission_rule`; the POST rule is unchanged. |
| §6.5 query set, chunks of 500, flush per chunk, one commit, rollback, stats cache, one log line | **pass** (A2 note) | `:149-195`, `:253-273`, `:298-307`, `:447-497`; `config.py:201`; no phash invalidation, no `print`. |
| §6.6 error/reason matrix | **pass** | Verified row by row against `_endpoint_reason`, `_Range.reason`, `_neighbour` and the 404 body; tests cover every row (except the 403 path, which the plan says passes through from `check_*_access`). |
| §7.1 files (no `style.css` change, no `index.html`) | **pass** | `git status`/diff: neither file changed; reused classes exist in `style.css:1435-1462`, `:3545-3547`. |
| §7.2 wiring keeps `window.openInterpolateDialog`, no new global | **pass** | `js/main.js:66-68`, `:4070-4082`; `index.html:732` `data-action` resolves via `window[action]`; `command_palette.js:289`. `window_globals` unchanged at 513. |
| §7.3 flow 1-11 | **pass** (A7 note) | `js/features/interpolation.js:309-433`: requireImage → project guard → box → `animal_id` → save → `box.id` → GET → reason toast → dialog → answer → running status → POST → reason/result → haptic/refresh. Step 10's haptic/refresh are skipped on a `reason` (A7). |
| §7.4 DOM + a11y | **pass** | Fieldset/legend, `label.radio-option` wrapping a real radio, `.radio-title` + `.radio-sub`, plain `.radio-sub` for one direction, `label.checkbox-inline` with a real checkbox gated on `existing > 0`, all text through `textContent`/`t()`, no ids/inline styles/emoji, choices exactly `common.cancel` + `interpolate.apply` (`:382-390`). Direction title reuses the existing `video.prevFrame`/`video.nextFrame` keys because §7.5 defines none; documented, no new copy. |
| §7.5 i18n remove/add, RU+EN parity | **pass** | All eight removed keys have no reference left (`grep` across `js/**`); the 17 `interpolate.*` keys + `error.annotationNotFound` + `common.cancel` exist in both blocks (script check: `missing RU []`, `missing EN []`, `ru-only 0 en-only 0`). `scripts/check_i18n.py` → 0; `test_i18n_contract.py` green. |
| §9.1 backend tests, every row, no weakened security path | **pass** (A4 note) | 13/13 names exact (Commands), 25 pass. The only security-path stub is `_neighbour` in the two overwrite tests plus one preview-count test, sanctioned by owner decision 8; `_resolve_annotation`/`check_image_access` are never stubbed. |
| §10 Task 1 changelog, RU+EN same place | **pass** | `js/changelog.js:26` and `:34`, verbatim plan text, appended last in the current `V16.1.0` entry; `npm run test:js` changelog parity tests pass. |
| §12 risks: no migration/unique index, no fps conversion, no `_currentAnnIds` reintroduction, no shim | **pass** (A5 note) | No `models.py`/migration change; `grep fps` in the new service → none; `_currentAnnIds` is untouched/pre-existing (not reintroduced), old body rejected 422. |

## Commands

Project interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe` (the PATH `python` is 3.15 without the project dependencies).

`python scripts/check_ui_rules.py`:

```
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

`python scripts/check_i18n.py`:

```
OK: no new untranslated strings (legacy baseline: 0).
```

`python -m ruff check .`:

```
All checks passed!
```

`npm run typecheck:features`:

```
> pig_dataset_builder@16.1.0 typecheck:features
> tsc --noEmit -p tsconfig.features.json

(exit 0, no diagnostics)
```

`python -m pytest -q tests/test_interpolation.py`:

```
.........................                                                [100%]
25 passed in 3.49s
```

`python -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py`:

```
........................................................................ [ 53%]
...............................................................          [100%]
135 passed in 14.79s
```

`python -m pytest -q -m "not slow and not ml"`:

```
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:924: symlinks are not available here: [WinError 1314] ...
1114 passed, 2 skipped in 180.82s (0:03:00)
```

`python -m pytest -q tests/test_interpolation.py --collect-only` (test names):

```
tests/test_interpolation.py::TestApplyRange::test_prev_direction_creates_middle_frames
tests/test_interpolation.py::TestApplyRange::test_next_direction_from_first_frame
tests/test_interpolation.py::TestApplyRange::test_duplicate_animal_id_picks_max_iou
tests/test_interpolation.py::TestApplyRange::test_writes_in_chunks
tests/test_interpolation.py::TestApplyRange::test_chunk_failure_rolls_back_the_whole_range
tests/test_interpolation.py::TestCandidates::test_candidates_report_both_directions
tests/test_interpolation.py::TestCandidates::test_candidates_count_occupied_intermediates
tests/test_interpolation.py::TestCandidates::test_candidates_single_direction
tests/test_interpolation.py::TestReasons::test_no_counterpart_returns_zero
tests/test_interpolation.py::TestReasons::test_adjacent_frames_return_zero
tests/test_interpolation.py::TestReasons::test_non_video_image_returns_no_video
tests/test_interpolation.py::TestReasons::test_annotation_without_animal_id_returns_no_animal_id
tests/test_interpolation.py::TestReasons::test_missing_annotation_returns_404
tests/test_interpolation.py::TestOverwrite::test_overwrite_false_skips_existing
tests/test_interpolation.py::TestOverwrite::test_overwrite_true_rewrites_geometry_keypoints_behavior
tests/test_interpolation.py::TestOverwrite::test_keypoints_visibility_rule
tests/test_interpolation.py::test_cross_project_annotation_is_rejected
tests/test_interpolation.py::test_annotator_scope_is_fail_closed
tests/test_interpolation.py::test_annotator_hidden_counterpart_is_out_of_scope
tests/test_interpolation.py::test_deleted_image_annotation_returns_404
tests/test_interpolation.py::test_candidates_route_permission_rule
tests/test_interpolation.py::test_response_shapes_are_stable
tests/test_interpolation.py::test_old_body_is_rejected
tests/test_interpolation.py::test_direction_is_prev_or_next_only
tests/test_interpolation.py::test_candidates_require_annotation_id
```

`npm run test:js`:

```
ℹ tests 252
ℹ suites 0
ℹ pass 252
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/16.1.0-interpolation-plan.md`:

```
sha256:a8a5f78d13d3a1b2af5bc7ea52edbaa9c0ee75807035a7ac819780bbb22f82e
```

Security greps I ran by hand: `from_ann_id|to_ann_id` in `routers/` and `js/` → only historical changelog lines, JSDoc and the old `[PATCH:STAGE5-ANN-UPSERT]` docstring; no request path. `print(` in the new service → none. `innerHTML|window\.|style =|onclick=` in the new module → none.

## Tree-SHA256

```
sha256:a8a5f78d13d3a1b2af5bc7ea52edbaa9c0ee75807035a7ac819780bbb22f82e
```

This is byte-identical to the value the orchestrator recorded before the audit; no drift.

## Scope creep

Changed versus `ba80862` (tracked): `config.py`, `i18n.js`, `js/changelog.js`,
`js/main.js`, `routers/images.py`, `services/route_permissions.py`,
`tests/test_interpolation.py`. Untracked new: `services/interpolation_service.py`,
`js/features/interpolation.js`, `tests/js/interpolation-dialog.test.mjs`. Every one of
these is named in the brief's `## Ownership` (`tests/js/interpolation-dialog.test.mjs`
via the orchestrator's 2026-12-02 extension). `style.css`, `index.html`, `models.py`,
migrations, `security.py`, `requirements*`, `.mypy-baseline` and the ratchet baseline
are untouched. Nothing outside the brief's file list was changed by this run.

`docs/agents/runs/2026-12-02-interpolation-c/` holds the run's own evidence
(`brief.md`, `journal.md`, the two implementer reports, the screens folder) plus the
orchestrator's `_probe_db.py`/`_seed.py`; it is excluded from the tree hash by design.
`docs/agents/runs/2026-12-02-video-overlay-c/` is also untracked in the tree but
predates this run's brief (mtime 22:57 vs 23:31) and is Task 2 material — it is not part
of this change and I read nothing there as evidence for Task 1.
