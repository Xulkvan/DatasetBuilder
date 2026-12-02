# implement-backend — 2026-12-02-interpolation-c (Task 1, Stage A)

Brief: `docs/agents/runs/2026-12-02-interpolation-c/brief.md` (plan §2, §5, §6,
§7.5, §9.1, §10 Task 1). Base commit `ba80862`. Server half only; the UI half
(Stage B) is a separate brief and owns `js/**`, `i18n.js`, `js/changelog.js` and
`style.css`.

## Status
done

One structural note on the plan, answered rather than hidden: with the plan's
own counterpart rule (`nearest frame that carries the animal_id`) an intermediate
frame can never carry that id inside a single request — it would be nearer and
therefore the endpoint. So `existing` is `0` and `overwrite` is a
concurrent/legacy-data defence in normal operation. The writer implements
skip/overwrite exactly as §6.3 requires and both paths are covered by tests that
pin the endpoint, modelling the interleaving described in plan §12. See
`## Decisions` 2 and `## Open questions` 1.

## What changed

`services/interpolation_service.py` (new) — all resolution, arithmetic and
batching for both endpoints: `_resolve_annotation` (404 `error.annotationNotFound`
for missing / other-project / deleted-image), `_neighbour` (nearest frame by
`animal_id`, `effective_image_filter`, IoU tie-break, hidden-counterpart probe),
`_mid_frames` (strict intermediate frames + `out_of_scope`), `_existing_by_image`,
`_lerp`, `_keypoint_plan`/`_upsert_keypoints`, `build_candidates`,
`apply_interpolation` (chunks of `INTERPOLATE_CHUNK`, `flush()` per chunk, one
keypoint query per chunk, `rollback()` on failure, commit then
`_invalidate_stats_cache`, one `log_status` line).

`routers/images.py` — deleted the old `interpolate_track` (from/to id body);
added local `InterpolateIn` (`annotation_id`, `direction: Literal["prev","next"]`,
`overwrite: bool = False`) and two thin routes that validate, call the service
and return. Moved the existing `from pydantic import BaseModel as _PydB` import
to the top of the file because the new local model is defined before
`BlurRegionIn`.

`services/route_permissions.py` — added
`("GET", "/api/projects/{id}/interpolate/candidates", "annotation.write")` next
to the existing POST rule; first-match order preserved, no existing rule
touched.

`config.py` — `INTERPOLATE_CHUNK = 500` next to `BATCH_IMPORT_CHUNK`.

`tests/test_interpolation.py` — rewritten for the new contract: the §9.1 table
(all 13 rows), the reason matrix, deleted-image and hidden-counterpart 404/200
paths, chunking and rollback, request shapes and the GET permission rule.
25 tests.

Not changed: `models.py`, migrations, `requirements*`, `security.py`,
`i18n.js`, `js/**`, `index.html`, `style.css`, `docs/**` (other than this
report), the version files.

## Contract touched

Endpoints (both require permission `annotation.write`; the middleware is
fail-closed so the GET path is registered explicitly):

1. `GET /api/projects/{project_id}/interpolate/candidates?annotation_id=<int>`
   (both parameters required; missing `annotation_id` → 422).

   200 response, every key always present:

   ```json
   {
     "annotation_id": 812,
     "animal_id": 5,
     "image_id": 940,
     "frame_index": 42,
     "prev": {"from_frame": 39, "to_frame": 42, "count": 2, "existing": 1},
     "next": {"from_frame": 42, "to_frame": 46, "count": 3, "existing": 0},
     "reason": null
   }
   ```

   - `animal_id` is `null` only together with `reason: "no_animal_id"`.
   - `frame_index` is `null` only together with `reason: "no_video"`.
   - `prev` / `next` are `null` when that direction is unavailable, otherwise
     `{from_frame:int, to_frame:int, count:int, existing:int}` with
     `from_frame < to_frame` in both directions, `0 <= existing <= count`.
   - `reason` is non-`null` only when both directions are `null`; values:
     `"no_video"`, `"no_animal_id"`, `"out_of_scope"`,
     `"no_intermediate_frames"`, `"no_counterpart"`.
   - 404 body `{"detail": {"key": "error.annotationNotFound", "fallback":
     "Annotation not found"}}` for a missing annotation, an annotation of
     another project, or an annotation on a deleted image.
   - 403/404 from `check_image_access` / `check_project_access` pass through
     unchanged.

2. `POST /api/projects/{project_id}/interpolate`

   Request body (the only accepted shape; the old
   `{animal_id, from_ann_id, to_ann_id}` body now fails 422 for the missing
   `annotation_id`, and `direction` other than `"prev"`/`"next"` fails 422):

   ```json
   {"annotation_id": 812, "direction": "prev", "overwrite": false}
   ```

   - `overwrite` is optional and defaults to `false`.
   - There is no `"auto"` direction; the client applies "prev first, else next"
     from the preview.

   200 response, every key always present:

   ```json
   {
     "direction": "prev",
     "from_frame": 39,
     "to_frame": 42,
     "created": 2,
     "updated": 0,
     "skipped": 0,
     "interpolated_frames": 2,
     "reason": null
   }
   ```

   - `from_frame` / `to_frame` are `null` only when no counterpart frame could
     be resolved (`no_counterpart`, or a hidden nearest counterpart). When a
     counterpart exists but the range is unusable they carry the endpoint frame
     indexes (`no_intermediate_frames`, mid-range `out_of_scope`).
   - `interpolated_frames = created + updated`; `created/updated/skipped` count
     frames. A range that resolves but writes nothing (all occupied,
     `overwrite=false`) is `200` with `reason: null`, `created: 0`,
     `updated: 0`, `skipped: n`.
   - Zero-write reasons are the same set as the preview: `"no_video"`,
     `"no_animal_id"`, `"out_of_scope"`, `"no_intermediate_frames"`,
     `"no_counterpart"`, all with status 200 and zero counters.
   - 404 body identical to the preview (missing / other project / deleted
     image).
   - Apply re-resolves the pair and never trusts the preview.

Server-only constant (not exposed): `config.INTERPOLATE_CHUNK = 500`.

Backward compatibility: the old request body is removed on purpose (owner
decision 7) — not compatible; the old 400s are gone. No other endpoint, field,
status code or DB column changed.

Frontend-facing notes for Stage B:

- Send the selected box's annotation `id` as `annotation_id` (never
  `window._currentAnnIds`), and read `reason` to choose the toast.
- `from_frame`/`to_frame` (apply) and `frame_index` (preview) may be `null`;
  do not render them without a guard.
- `existing` is `0` in normal single-request use (see Decisions 2), so the
  overwrite checkbox will normally stay hidden; that is the specified
  behaviour (`existing > 0`), not a preview bug.
- `error.annotationNotFound` is returned as `key` + `fallback`; Stage B owns the
  RU/EN dictionary entry.

## Evidence

Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
(the `python` on PATH is 3.15 and has no SQLAlchemy/FastAPI, so the project
environment was used).

```
> python -m pytest -q tests/test_interpolation.py
.........................                                                [100%]
25 passed in 2.23s
```

```
> python -m pytest -q -m "not slow and not ml"
1114 passed, 2 skipped in 126.49s (0:02:06)
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:924: symlinks are not available here
```

```
> python -m pytest -q tests/test_route_permissions_16.py tests/test_backend_integrity.py tests/test_shell_contract.py
134 passed in 15.37s
```

```
> python -m ruff check .
All checks passed!
```

```
> python -m mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
Found 89 errors in 14 files (checked 69 source files)

total errors:
  fixed: 2
  new: 0
  unresolved: 89

errors by error code:
  assignment              54
  arg-type                37  -2
```

`mypy-baseline` reports `new: 0` (the gate) and 2 resolved by removing the old
endpoint's code. `.mypy-baseline` was not rewritten.

```
> python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             265       267      -2
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491

OK: no UI debt regression.
```

```
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
```

`git status --porcelain` shows only:
`M config.py`, `M routers/images.py`, `M services/route_permissions.py`,
`M tests/test_interpolation.py`, `?? services/interpolation_service.py`, plus the
pre-existing untracked `docs/agents/runs/` folders.

Not verified: no model inference, training, pipeline run, browser or `:8010`
check (the server half has no UI surface; the visual audit belongs to Stage B).

## Decisions

1. **Hidden counterpart is `out_of_scope`, not silently skipped.** The
   counterpart query applies `effective_image_filter` as §6.3 requires. For
   annotator-scoped users only, one extra metadata-only probe
   (`ImageModel.id/frame_index/assigned_to`) detects a hidden *nearer* frame and
   answers `out_of_scope`; it never reads annotations of a foreign-assigned
   frame. Hidden intermediate frames are detected by loading the interval's
   image rows and comparing visibility with `_visible_to_user`, a literal mirror
   of `effective_image_filter`; again no annotation of a hidden frame is read.
2. **`existing`/`overwrite` reachability.** Proved by construction: `prev`
   counterpart = the nearest frame `< current` carrying the `animal_id`; any
   intermediate frame carrying the same id would be nearer, so it would be the
   endpoint. Therefore `existing == 0` and `overwrite` never triggers in a
   single request. The plan's own §5.1 example (`existing: 1`) is unreachable
   under §6.3. The writer still implements `existing` (smallest annotation id
   per image), `skipped`, and overwrite of geometry/keypoints/behaviour exactly
   as §6.3/§6.6 say; the two §9.1 overwrite tests pin the endpoint with
   `_stub_neighbour`, which models a concurrent apply committing between the
   neighbour query and the mid-frame query (plan §12), or legacy duplicates.
   No production code path was special-cased for the test.
3. **Apply re-resolves, preview is advisory.** Both call the same
   `_resolve_range`, so the preview cannot widen what apply writes.
4. **Batching.** Apply processes `INTERPOLATE_CHUNK` (500) frames per chunk:
   one existing-annotation query and one keypoint query per chunk,
   `flush()` before the keypoint query so new rows have ids, `rollback()` on any
   exception across the whole loop, one `commit()` at the end, then
   `_invalidate_stats_cache(project_id)` (phash index untouched).
5. **Preview `existing` query.** One `IN (...)` over the intermediate ids per
   direction, bounded by `MAX_VIDEO_FRAMES` (3000); no per-frame query (the old
   N+1 is gone).
6. **`from_frame`/`to_frame` semantics.** Set as soon as a counterpart is
   resolved (even for a zero-write result), `null` otherwise; the frontend only
   reads `reason` on the zero path, so null is safe and truthful.
7. **Local Pydantic model.** `InterpolateIn` sits next to the routes as §5
   requires; the existing `_PydB` import was moved to the module imports because
   the class is defined before the mid-file `BlurRegionIn` block. No behaviour
   change to other routes.
8. **Defensive 422 in the service.** The router already enforces
   `Literal["prev","next"]`; the service raises a 422 `error.invalidDirection`
   if called directly with another value. Unreachable through HTTP.
9. **404 order.** `check_image_access` runs before the project-membership check
   (the plan's order); a missing id, a foreign-project id and a deleted image all
   return the same `error.annotationNotFound` body.

## Open questions

1. Confirm the reading in Decisions 2: `existing` is a concurrent-apply /
   legacy-duplicate defence, and `overwrite` is therefore dormant in normal
   single-request use. Recommended default: keep the rule as written (the UI
   hides the checkbox when `existing == 0`, per §7.4) and leave §6.3 unchanged.
   The alternative — making `existing` reachable — would require redefining the
   counterpart, which the plan does not specify.
2. Confirm that `from_frame` / `to_frame` may be `null` on the
   `no_counterpart` path (the plan does not state their value for zero-write
   responses). Recommended default: `null`, as implemented.

Neither blocks Stage B: the frontend only reads `reason` on those paths.

## Blocked on the other half

No file or selector is required from the UI to make the server work. Stage B must
provide, in its own files:

- `i18n.js` (RU and EN) entries for `error.annotationNotFound` returned by this
  backend as `{key, fallback}` (the fallback string renders until then).
- the `interpolate.*` keys of §7.5 and `common.cancel` (already Stage B's brief).
- the dialog must tolerate `null` `from_frame`/`to_frame`/`frame_index` and
  `null` `prev`/`next`, and must send `annotation_id` (the selected box's `id`),
  `direction`, `overwrite`.

## Self-check

- Preflight counters re-run after the change: yes (see `## Evidence`) —
  `main_js_lines` 11815 (hard max 11815, unchanged), `window_globals` 513,
  `patch_tags` 265 (-1 from removing the old `[STAGE1-D:test-interpolation]`
  anchor), `emoji` 0, `i18n` 0.
- Golden contracts untouched: letterbox/640, normalised space, `original_*`,
  export `scale/pad_x/pad_y`, additive migrations (none added), commit-then-
  delete (no file deletion), fail-closed security (one rule added, none
  weakened), no CDN.
- No migration, no new dependency, no `print`, no blocking inference, no server
  started/stopped, no `:8000` contact.
- `git` was not committed, staged or reset; the tree is dirty for the
  orchestrator.

## Round 2 — UI regression test

The orchestrator extended the brief's `## Ownership` with
`tests/js/interpolation-dialog.test.mjs` (new). AGENTS.md §7 requires a
regression test for the behaviour, and `tests/**` belongs to this half, so the
dialog flow now has one; no product file was touched.

`tests/js/interpolation-dialog.test.mjs` — 12 tests, one per behaviour, loading
`js/features/interpolation.js` through a `data:text/javascript,` URL (it has
zero imports) with a fake element tree and a fake `showChoice` that renders
`options.render(host, control)` and resolves on command. Assertions are on the
keys/parameters passed to `t()`, the exact request bodies and the callback
calls — never on translated copy, so a wording change cannot break them.

- both directions → `fieldset.radio-group`, two radios, `prev` checked and
  `data-autofocus`, no `.checkbox-inline`, option params from the preview;
- the POST body is exactly `{annotation_id, direction, overwrite}`; a written
  result reports the counts, `haptic('success')` and one `refresh`;
- a direction with `existing > 0` appends the checkbox row last, unchecked, and
  switching to `existing === 0` removes it and resets `overwrite` to false (the
  POST body proves the reset);
- one direction → no radio group, exactly one `.radio-sub`, direction applied;
- `reason: "no_counterpart"` → no dialog, status `interpolate.noCounterpart`
  with `{id}`;
- `box.id == null` after the save → status `interpolate.noBox`, zero API calls;
- all-skipped apply (`0/0/2`) → status `interpolate.resultZero`;
- `frame_index: null` → status `interpolate.needVideo`, no dialog;
- apply `reason: "out_of_scope"` → status `interpolate.outOfScope`, no haptic,
  no refresh;
- a thrown preview → `setError("Annotation not found")`, no dialog, no status;
- `box.animal_id == null` → status `interpolate.needAnimalId`, save not called;
- no selected box → status `interpolate.needBox`.

```
> npm run test:js
ℹ tests 252
ℹ suites 0
ℹ pass 252
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

(240 before this file; 12 new. No existing JS test changed.)

```
> python scripts/check_ui_rules.py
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
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
```

`main_js_lines` moved 11815 → 11811 because the UI half replaced the old prompt
function; still under the run maximum of 11815. Every scenario on the
orchestrator's list was observable without changing product code: the module
already exposes every decision through `t()` keys, the two request bodies and
the `setStatus`/`setError`/`haptic`/`refresh` callbacks.

