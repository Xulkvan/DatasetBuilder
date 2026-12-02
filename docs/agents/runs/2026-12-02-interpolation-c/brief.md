# interpolation-c

- **Id:** 2026-12-02-interpolation-c
- **Date:** 2026-12-02
- **Source:** plan `docs/16.1.0-interpolation-plan.md` §2, §5, §6, §7, §9.1, plus the Task 1 changelog lines from §10
- **Class:** planned
- **Split:** sequential — `backend-implementer` first (defines the contract), then `frontend-implementer` with the backend's `## Contract touched` pasted verbatim
- **Audit plan:** code+visual+security
- **ADR:** not required
- **Base commit:** `ba80862` (docs: V16.1.0 interpolation fix plan)

## Goal

The inspector's Interpolate button stops asking for ids. It previews the real
range resolved server-side from one trusted `annotation_id` (the current box),
opens a dialog that shows direction(s), intermediate count and occupied count,
and applies exactly what it previewed. The server resolves the neighbour frame
by `animal_id`, honours annotator visibility, writes in chunks of 500 with
rollback, invalidates the stats cache, and never writes outside the requested
project. The confirmed cross-project write is closed by construction and covered
by a regression test. Scope is plan Stages A then B in one commit.

## Non-goals

- No model inference, training, model download or pipeline run.
- No letterbox, coordinate-space, export-metadata or DB-schema change. No migration.
- No ADR (plan §3).
- No annotation undo/redo integration; no webhook `annotation.saved` dispatch.
- No compatibility shim for the old `{animal_id, from_ann_id, to_ann_id}` body (plan §2.7).
- No change to the video player (that is Task 2, a separate brief and commit).
- Do not edit `docs/16.1.0-interpolation-plan.md` — it is the contract.

## Ownership

- `server` — `services/interpolation_service.py` (new module: resolution, arithmetic, batching)
- `server` — `routers/images.py` (replace `interpolate_track`, add `InterpolateIn`, add both thin routes)
- `server` — `services/route_permissions.py` (add the GET rule next to the existing POST rule)
- `server` — `config.py` (`INTERPOLATE_CHUNK = 500` near `BATCH_IMPORT_CHUNK`)
- `server` — `tests/test_interpolation.py` (rewrite for the new contract + §9.1 cases)
- `server` — `tests/js/interpolation-dialog.test.mjs` (new; the UI regression
  test AGENTS.md §7 requires. `tests/**` is the server half per `ROSTER.md`; the
  file is the 12-scenario harness the ui half proved ad hoc, lifted verbatim.
  Added by orchestrator decision on 2026-12-02, before the audit.)
- `ui` — `js/features/interpolation.js` (new module: the whole dialog flow)
- `ui` — `js/main.js` (remove `openInterpolateDialog` and its `window` assignment, add one import and one wiring block, keep `window.openInterpolateDialog`; delete the `_currentAnnIds` comment only if nothing else uses the name; the player section is NOT touched in this task)
- `ui` — `i18n.js` (remove the keys in §7.5, add the new ones in RU and EN)
- `ui` — `js/changelog.js` (Task 1 lines from §10)
- `ui` — `style.css` (only if the rendered dialog actually needs spacing; plan §7.1 expects no change)

Any other path needs a stated reason in the report and becomes a finding. Do not
edit `index.html`, do not use `i18n.js` from the server half: the backend returns
`{key: "error.annotationNotFound", fallback: "Annotation not found"}` and the UI
half owns the dictionary.

## Cross-layer contract

Written here because the run is sequential; the frontend also receives the
backend's `## Contract touched` verbatim before it starts.

- endpoint and method:
  - `GET /api/projects/{project_id}/interpolate/candidates?annotation_id=<int>` (both required)
  - `POST /api/projects/{project_id}/interpolate`
- request shape (POST): `{"annotation_id": 812, "direction": "prev"|"next", "overwrite": false}`; `overwrite` defaults to `false`; no `auto` direction
- preview response (all fields always present):
  `annotation_id`, `animal_id`, `image_id`, `frame_index`, `prev`, `next` (each `null` or `{from_frame,to_frame,count,existing}`), `reason`
- apply response: `direction`, `from_frame`, `to_frame`, `created`, `updated`, `skipped`, `interpolated_frames`, `reason`
- error codes: 404 `{key: "error.annotationNotFound", fallback: "Annotation not found"}` for missing / other-project / deleted-image annotation; 403/404 from `check_image_access`; a request with the old body fails 422 (missing `annotation_id`)
- shared constant: `config.INTERPOLATE_CHUNK = 500` (server only)
- i18n keys the new messages use: the table in plan §7.5 below (`interpolate.*`), plus `common.cancel` for the ghost choice

## Verified facts

none — every fact the change rests on is in the repository and was checked
against the code at preflight (plan references match: `routers/images.py:881-941`,
`services/route_permissions.py:172`, `services/image_service.py:223,431`,
`services/project_access.py:59`, `config.py:198`, `js/main.js:3918-4084`,
`js/ui.js:437`, `i18n.js` keys).

---

## Plan §2 — Owner decisions (binding) VERBATIM

1. Build the full dialog (variant C): preview, direction choice, overwrite
   choice, apply.
2. Default direction rule when there is no choice: `prev` first, else `next`.
   The dialog shows a choice only when both directions are available.
3. Duplicate `animal_id` on the counterpart frame: pick the annotation with the
   greatest IoU against the current box; tie → the smallest annotation id.
4. `overwrite` is a dialog checkbox. Overwriting means geometry, keypoints and
   behaviour. Default is **off** (safe).
5. No counterpart / no intermediate frames: HTTP 200,
   `interpolated_frames: 0`, a concrete `reason`, and a specific toast. Not a
   red error.
6. Fix the player "Smooth boxes" too, in the same V16.1.0 work. It may be a
   separate stage/commit, but it is inside the Definition of Done.
7. The old request body `{from_ann_id, to_ann_id}` is removed immediately. No
   compatibility shim.

## Plan §5 — API contract VERBATIM

Both endpoints live in `routers/images.py`. The body is defined by a local
Pydantic model next to the route (the file already defines `BlurRegionIn`
locally).

### 5.1 Preview

```
GET /api/projects/{project_id}/interpolate/candidates?annotation_id=<int>
```

Both parameters required. Permission: `annotation.write` (see §6.4).

200 response (all fields always present):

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

- `prev` / `next` are `null` when that direction is unavailable.
- `count` = intermediate frames **visible to the user** that will be written.
- `existing` = how many of those already carry an annotation with this
  `animal_id` (`0 <= existing <= count`).
- `reason` is non-null only when both directions are `null`; it is one of
  `no_video`, `no_animal_id`, `out_of_scope`, `no_intermediate_frames`,
  `no_counterpart` (first applicable).

404 `error.annotationNotFound` when the annotation does not exist, does not
belong to `project_id`, or is on a deleted image. 403/404 from
`check_image_access`.

### 5.2 Apply

```
POST /api/projects/{project_id}/interpolate
Content-Type: application/json

{"annotation_id": 812, "direction": "prev", "overwrite": false}
```

- `direction` is `prev` or `next` only. There is no `auto` value; the client
  applies the "prev first, else next" rule itself from the preview.
- `overwrite` defaults to `false`.

200 response:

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

- `interpolated_frames = created + updated` (kept for the existing status key
  and tests).
- When nothing can be written the response is still 200 with all counters `0`
  and `reason` in the same set as §5.1. No rows change.
- The endpoint re-resolves the pair; it never trusts the preview.

The old body `{animal_id, from_ann_id, to_ann_id}` is deleted. A request with it
fails with 422 (missing `annotation_id`), which is the intended removal.

## Plan §6 — Backend implementation VERBATIM

### 6.1 Files

| File | Change |
|---|---|
| `services/interpolation_service.py` | new: all resolution, arithmetic, batching |
| `routers/images.py` | replace `interpolate_track` (currently lines 881-941) with two thin routes; add `InterpolateIn` |
| `services/route_permissions.py` | add the GET rule next to the existing POST rule (line ~162) |
| `config.py` | add `INTERPOLATE_CHUNK = 500` near `BATCH_IMPORT_CHUNK` |
| `tests/test_interpolation.py` | rewrite for the new contract, add the cases in §9.1 |

Keep routers thin (`AGENTS.md` §6): validate, call the service, return.

### 6.2 Service surface

```python
def build_candidates(db, *, project_id: int, annotation_id: int, user: dict) -> dict: ...
def apply_interpolation(db, *, project_id: int, annotation_id: int,
                        direction: str, overwrite: bool, user: dict) -> dict: ...
```

Both raise `HTTPException` only for 403/404 (via `check_image_access` /
`check_project_access`). Everything else is a 200 `reason`.

Internal helpers (names are a suggestion, keep them private):

- `_resolve_annotation(db, project_id, annotation_id, user) -> (Annotation, ImageModel)`
  - `annotation = db.get(Annotation, annotation_id)`; 404 if missing.
  - `image = check_image_access(db, annotation.image_id, user)` (this also
    enforces project access and annotator scoping).
  - 404 if `image.project_id != project_id` or `image.is_deleted`.
- `_neighbour(db, image, animal_id, direction, user) -> (ImageModel, Annotation) | None`
- `_pick_by_iou(annotations, reference) -> Annotation` — max IoU with
  `services.image_service._iou_xywh`; tie → smaller `id`.
- `_mid_frames(db, image, f1, f2, user) -> (list[ImageModel], bool out_of_scope)`
- `_lerp(a, b, t)`.
- `_upsert_keypoints(...)`.

### 6.3 Data rules

- **Endpoints are annotations on video frames.** Require `image.video_id` and
  `image.frame_index` both non-null; otherwise `reason = no_video`. Never fall
  back to `0` (the old `frame_index or 0` bug).
- **`animal_id`** comes from the current annotation. `None` → `no_animal_id`.
- **Counterpart direction.** `prev`: nearest frame of the same video with
  `frame_index < current` that carries at least one annotation with this
  `animal_id`; `next`: the mirror. Apply `ImageModel.is_deleted.is_(False)` and
  `effective_image_filter(user, q)` (`services/project_access.py:59-68`) on the
  ImageModel query, so an annotator cannot read or write a foreign-assigned
  frame.
- **Duplicate `animal_id` on the counterpart frame** → `_pick_by_iou` against the
  current annotation (owner decision 3).
- **Intermediate frames** = images of the same video with `frame_index` strictly
  between the two endpoints, not deleted, visible to the user, ordered by
  `frame_index`.
- **Out of scope is fail-closed.** If any intermediate frame (or the counterpart
  frame itself) is hidden from the user, do not write a partial range: return
  `reason = out_of_scope`, counters `0`.
- **Count `0`** (adjacent endpoints) → that direction is unavailable
  (`no_intermediate_frames`).
- **Source and target.** Let `source` be the endpoint with the smaller
  `frame_index`, `target` the other. `t = (mid.frame_index - source.frame_index)
  / (target.frame_index - source.frame_index)`, strictly in `(0, 1)`.
- **Geometry.** `x/y/w/h` lerp on the normalised 0..1 values (letterboxed
  space — do not convert, do not touch the image pipeline).
- **Keypoints.** Only names present on both endpoints. `x/y` lerp;
  `visibility = 1.0` if both endpoint visibilities are `>= 0.5`, else `0.0`.
  Create missing points; update existing ones only when `overwrite` is true;
  never delete a keypoint.
- **Behaviour.** A categorical cannot be interpolated; copy `source.behavior`.
  On create this is the only behaviour written. On overwrite it replaces the
  existing value (owner decision 4).
- **Other fields.** Create: `label = source.label`, `confidence = None`,
  `is_frozen = False`, `animal_id = int(source.animal_id)`. Update: touch only
  `x/y/w/h`, `behavior` and the common keypoints; leave `label`, `confidence`,
  `is_frozen`, `behavior_source`, non-common keypoints, tags alone.
- **Existing row per intermediate frame** = the annotation with this
  `animal_id` and the smallest `id` on that image. Duplicates beyond it are left
  untouched (no schema change; a unique index cannot be added to legacy data).
- **`overwrite = false`** → such a frame is skipped and counted, nothing is
  written to it. **`overwrite = true`** → that one row is updated.
- **Counts.** `created`, `updated`, `skipped` count frames, not keypoints.
  `interpolated_frames = created + updated`.

### 6.4 Permissions

- Add to `services/route_permissions.py`, next to the existing line 162:

  ```python
  ("GET", "/api/projects/{id}/interpolate/candidates", "annotation.write"),
  ```

- The POST rule already exists; its path does not change.
- Do not weaken any existing rule.

### 6.5 Queries, chunks, commit

- One query for the neighbour frame (join `Annotation`), one for that frame's
  matching annotations (to apply IoU), one for the intermediate frames, one for
  existing annotations on them (`image_id.in_(...)` + `animal_id`), one for the
  endpoint keypoints, then one keypoint query per chunk.
- Process intermediate frames in chunks of `INTERPOLATE_CHUNK` (500):
  add/update ORM objects, `db.flush()` per chunk so created annotations get ids,
  then one keypoint query for that chunk's target annotation ids and upsert.
- One `db.commit()` at the end is not possible if a later chunk fails; wrap the
  loop in `try/except` and `db.rollback()` before re-raising, so a failure
  leaves no half-written range.
- After the commit: `_invalidate_stats_cache(project_id)`
  (`services/image_service`). Do not invalidate the pHash index.
- Log one `log_status`/`logger.info` line with project, animal, range, counts.
  No `print`.

### 6.6 Error and reason matrix

| Situation | HTTP | Body |
|---|---|---|
| annotation missing / other project / deleted image | 404 | `{key: "error.annotationNotFound", fallback: ...}` |
| no project/image permission | 403/404 | from `check_*_access` |
| image is not a video frame | 200 | counters 0, `reason: "no_video"` |
| annotation has no `animal_id` | 200 | counters 0, `reason: "no_animal_id"` |
| annotator scope blocks a frame | 200 | counters 0, `reason: "out_of_scope"` |
| endpoints adjacent | 200 | counters 0, `reason: "no_intermediate_frames"` |
| no frame with this `animal_id` in that direction | 200 | counters 0, `reason: "no_counterpart"` |

`error.annotationNotFound` does not exist yet. Stage A returns
`{key: "error.annotationNotFound", fallback: "Annotation not found"}` and must
not edit `i18n.js`; the RU/EN entries are added by Stage B, which owns the i18n
file. Between the two commits the client shows the fallback string, which is
acceptable.

## Plan §7 — Frontend: the dialog VERBATIM

### 7.1 Files

| File | Change |
|---|---|
| `js/features/interpolation.js` | new module; the whole flow |
| `js/main.js` | delete `openInterpolateDialog` (lines 4063-4084) and its `window` assignment; add one import and one wiring block; keep `window.openInterpolateDialog` |
| `i18n.js` | remove the keys in §7.5 and add the new ones (RU and EN) |
| `style.css` | no change expected: reuse `.radio-group`, `.radio-option`, `.radio-title`, `.radio-sub`, `.checkbox-inline`. Add a block only if the rendered dialog actually needs spacing |

### 7.2 Wiring

Keep the existing `window.openInterpolateDialog` name: `index.html`
(`data-action="openInterpolateDialog"`) and `js/command_palette.js:287-290`
call it. No new `window.*` global.

```js
import { createInterpolation } from './features/interpolation.js';

// where the old function lived
const openInterpolateDialog = createInterpolation({
  api, t, showChoice, haptic, setStatus, setError,
  requireImage,
  save: async () => { if (isDirty) await saveAnnotations(); },
  getProjectId: () => currentProjectId,
  getSelectedBox: () => {
    const sel = getSelectedIndices();
    return sel.length ? boxes[sel[0]] : null;
  },
  refresh: loadImages,
});
window.openInterpolateDialog = openInterpolateDialog;
```

`showChoice` is already imported in `main.js`. The module must not import
`main.js`; everything it needs comes through the context object.

### 7.3 Flow

```js
export function createInterpolation(ctx) {
  return async function openInterpolateDialog() {
    // 1. if (!ctx.requireImage()) return;
    // 2. box = ctx.getSelectedBox(); if (!box) { setStatus(t('interpolate.needBox')); return; }
    // 3. if (box.animal_id == null) { setStatus(t('interpolate.needAnimalId')); return; }
    // 4. try { await ctx.save(); } catch { return; }      // the save path already reported
    // 5. if (box.id == null) { setStatus(t('interpolate.noBox')); return; }
    // 6. preview = await api(GET .../interpolate/candidates?annotation_id=box.id)
    //    on throw: setError(String(e.message)); return;
    // 7. if (preview.reason) { setStatus(reasonToast(preview.reason, preview)); return; }
    // 8. build the dialog, await showChoice, read the chosen direction + overwrite
    // 9. if (choice !== 'apply') return;
    // 10. setStatus(t('interpolate.running'), 60000);
    //     r = await api(POST .../interpolate, {annotation_id, direction, overwrite})
    //     if (r.reason) -> reason toast; else setStatus(t('interpolate.result', {...}));
    //     haptic('success'); await ctx.refresh();
    // 11. on throw: setError(String(e.message))  // api() already translates detail.key
  };
}
```

Rules:

- `box.id` is the annotation id. It is reliable: `GET /annotations` returns it
  (`routers/images.py:584`) and `adoptSavedIds` (`js/main.js:7897`) fills it
  after a save. Do not reintroduce `window._currentAnnIds`; delete the comment
  at `js/main.js:4977` only if nothing else uses the name (nothing does).
- Direction resolution: if both `preview.prev` and `preview.next` are non-null,
  offer both; if one, use it without a radio; if none, toast.
- The preview is advisory; the apply re-resolves server-side.

### 7.4 Dialog DOM and accessibility

Use `showChoice` from `js/ui.js:437`; it opens the existing `#dialogModal`,
traps focus, returns focus and clears `.dialog-extras` between calls. Do not
add a new modal or new shell ids (`tests/test_shell_contract.py` freezes the id
set).

- Title: `t('interpolate.title')`.
- Note (prose, `#dialogText`): `t('interpolate.track', {id, frame})`.
- `render(host, {setConfirmEnabled})` appends, in order:
  1. When both directions exist: `<fieldset class="radio-group">` with
     `<legend>` = `t('interpolate.direction')` and one `label.radio-option`
     per direction. Inside: `<input type="radio" name="interp-direction"
     value="prev|next">`, then `<div>` with `.radio-title` (the direction name)
     and `.radio-sub` (`t('interpolate.prevOption'|'nextOption', {...})`).
     The checked radio gets `data-autofocus`.
  2. When one direction exists: a plain `.radio-sub` line with the same option
     text, no input.
  3. When the selected direction has `existing > 0`: a
     `label.checkbox-inline` with `<input type="checkbox">` and
     `t('interpolate.overwrite')`.
- Direction state and the checkbox are closure variables updated on `change`;
  hide/reset the checkbox when switching to a direction with `existing === 0`.
- All text through `textContent`/`t()`; no `innerHTML` with data, no inline
  styles, no new ids, no emoji.
- Choices: `[{value: null, label: t('common.cancel'), kind: 'ghost'},
  {value: 'apply', label: t('interpolate.apply'), kind: 'primary'}]`.
- Keyboard: Escape and backdrop cancel (built into `showChoice`); radios are
  reachable by Tab and arrow keys by default; the checkbox is a real input.

### 7.5 i18n keys

Remove (RU and EN): `interpolate.btn`, `interpolate.okText`, `interpolate.done`,
`msg.interpolatedFrames`, `prompt.interpolateId.title`,
`prompt.interpolateId.ok`, `msg_209ba2`, `msg_b47bca`.

Add (RU and EN, same place, literal keys used in `t()`):

| Key | RU | EN |
|---|---|---|
| `interpolate.title` | Интерполяция | Interpolation |
| `interpolate.needBox` | Выдели рамку | Select a box |
| `interpolate.needAnimalId` | У рамки нет animal_id | The box has no animal_id |
| `interpolate.needVideo` | Интерполяция работает только для кадров видео | Interpolation works only on video frames |
| `interpolate.noBox` | Рамка не сохранена, попробуй ещё раз | The box is not saved, try again |
| `interpolate.noCounterpart` | Нет соседнего кадра с animal_id #{id} | No neighbouring frame with animal_id #{id} |
| `interpolate.noIntermediate` | Между кадрами нет промежуточных кадров | There are no frames between these two |
| `interpolate.outOfScope` | Часть кадров назначена другим аннотаторам | Some frames are assigned to other annotators |
| `interpolate.track` | animal_id #{id}, кадр f{frame} | animal_id #{id}, frame f{frame} |
| `interpolate.direction` | Направление | Direction |
| `interpolate.prevOption` | Назад: f{from} → f{to} · промежуточных: {n} · занято: {existing} | Backward: f{from} → f{to} · in between: {n} · occupied: {existing} |
| `interpolate.nextOption` | Вперёд: f{from} → f{to} · промежуточных: {n} · занято: {existing} | Forward: f{from} → f{to} · in between: {n} · occupied: {existing} |
| `interpolate.overwrite` | Перезаписать занятые рамки (геометрию, keypoints и поведение) | Overwrite occupied boxes (geometry, keypoints and behaviour) |
| `interpolate.apply` | Интерполировать | Interpolate |
| `interpolate.running` | Интерполяция… | Interpolating… |
| `interpolate.result` | Создано: {created}, обновлено: {updated}, пропущено: {skipped} | Created: {created}, updated: {updated}, skipped: {skipped} |
| `interpolate.resultZero` | Нечего интерполировать | Nothing to interpolate |

The reason → toast map lives in the feature module: `no_video` →
`interpolate.needVideo`, `no_animal_id` → `interpolate.needAnimalId`,
`no_counterpart` → `interpolate.noCounterpart` (with `id`),
`no_intermediate_frames` → `interpolate.noIntermediate`, `out_of_scope` →
`interpolate.outOfScope`.

`tests/test_i18n_contract.py` scans literal `t('…')` calls in `js/**`, so every
key above must appear literally in `js/features/interpolation.js`, and RU/EN
parity is mandatory.

## Plan §9.1 — Backend tests VERBATIM

Keep the existing helper style (`TestClient`, `SessionLocal`, real rows).
Rewrite the two old tests for the new contract and add:

| Test | Asserts |
|---|---|
| `test_prev_direction_creates_middle_frames` | frames 0/1/2, boxes on 0 and 2, apply on frame 2 → `created == 1`, frame 1 geometry is the midpoint |
| `test_next_direction_from_first_frame` | apply on frame 0 → frame 1 written |
| `test_candidates_report_both_directions` | preview on frame 10 with neighbours both sides → counts, `existing`, no `reason` |
| `test_candidates_single_direction` | only prev exists → `next is None` |
| `test_no_counterpart_returns_zero` | one annotated frame → 200, `reason == "no_counterpart"`, nothing created |
| `test_adjacent_frames_return_zero` | frames 0/1 both annotated → `reason == "no_intermediate_frames"` |
| `test_overwrite_false_skips_existing` | an existing box on the middle frame keeps geometry, keypoints and behaviour |
| `test_overwrite_true_rewrites_geometry_keypoints_behavior` | all three change |
| `test_keypoints_visibility_rule` | both visible → 1.0; one hidden → 0.0; non-common names untouched |
| `test_duplicate_animal_id_picks_max_iou` | two boxes with the same id on the counterpart frame → the closer one is used |
| `test_cross_project_annotation_is_rejected` | annotation id from another project → 404, and no row in that project changes |
| `test_annotator_scope_is_fail_closed` | call the service directly with `{"id": 7, "role": "annotator"}` and a middle frame assigned to 8 → `reason == "out_of_scope"`, nothing written |
| `test_old_body_is_rejected` | POST `{animal_id, from_ann_id, to_ann_id}` → 422 |

Notes:

- The existing suite runs in local mode; the annotator test calls
  `apply_interpolation`/`build_candidates` directly instead of going through
  the HTTP layer.
- Assert geometry with a tolerance (`pytest.approx`).
- Do not delete a test without replacing what it protected.

## Plan §10 — Task 1 changelog lines VERBATIM

- Task 1 RU: "Интерполяция: диалог с направлением и перезаписью, сервер сам
  находит соседний кадр по animal_id; запись больше не выходит за пределы
  проекта."
- Task 1 EN: "Interpolation: a dialog with direction and overwrite choice; the
  server finds the neighbouring frame by animal_id and never writes outside
  the project."

Add under the existing `V16.1.0` entry, RU in `changes` and EN in `changesEn`,
same order, one line per task.

## Acceptance

1. `GET /api/projects/{project_id}/interpolate/candidates?annotation_id=<int>` returns the §5.1 shape with `prev`/`next` `null` when a direction is unavailable and a `reason` only when both are `null`.
2. `POST /api/projects/{project_id}/interpolate` accepts `{annotation_id, direction, overwrite}` only; the old body returns 422; `direction` is `prev` or `next` only.
3. Apply writes exactly the previewed intermediate range: geometry lerp, keypoint visibility rule, behaviour copied from the source endpoint, and `created/updated/skipped` counted per frame with `interpolated_frames = created + updated`.
4. `overwrite:false` leaves an occupied intermediate frame untouched and counted as `skipped`; `overwrite:true` rewrites geometry, common keypoints and behaviour on that one row.
5. An annotation id from another project (or a deleted image) returns 404 `{key, fallback}` and no row in that project changes; an annotator without visibility of a middle frame gets `reason == "out_of_scope"` and nothing is written.
6. Non-video image → `no_video`; annotation without `animal_id` → `no_animal_id`; one annotated frame only → `no_counterpart`; adjacent endpoints → `no_intermediate_frames`; all HTTP 200 with zero counters.
7. `services/route_permissions.py` has the GET rule for the candidates path; no existing rule weakened; `config.INTERPOLATE_CHUNK = 500`; writes are chunked with `flush()` per chunk and `rollback()` on failure; `_invalidate_stats_cache(project_id)` runs after commit.
8. In the browser on `:8010`, the inspector button opens the dialog with the track note, the direction option(s) and the overwrite checkbox only when `existing > 0`; Apply shows `Создано/обновлено/пропущено` and the image list counters refresh; no prompt and no id typing appear anywhere.
9. Keyboard-only: dialog opens, arrows switch direction, Space toggles overwrite, Enter applies, Escape cancels, focus returns to the inspector button. Light and dark, 1280/1440/1920, RU and EN, no clipped text at 1280. The overwrite checkbox is normally hidden (owner decision 8); do not treat its absence as a defect.
10. `js/main.js` does not grow; no new `window.*` global; no emoji, inline style, `!important` or raw hex added; every `scripts/check_ui_rules.py` counter is at or below preflight.
11. `tests/test_interpolation.py` covers every row of the §9.1 table and the whole file passes.

## Verification commands

- `pytest -q tests/test_interpolation.py`
- `pytest -q -m "not slow and not ml"`
- `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py`
- `ruff check .`
- `npm run typecheck:features` (js/features moved)
- `npm run test:js`
- `python scripts/check_ui_rules.py` — no counter above preflight, `main_js_lines` must not grow
- `python scripts/check_i18n.py` — `0`

## Preflight numbers

```
emoji              0
inline_css       286
important_css     64
patch_tags       266
raw_hex_css       48
cyrillic_html      0
window_globals   513
main_js_lines  11815   (hard maximum 11815 — must not grow)
i18n               0
```

The i18n contract test scans for literal `t('…')` calls; keep the key names
exactly as written.

## Environment

- `:8010` only; `:8000` is never touched, restarted or reused.
- The orchestrator starts/restarts `:8010`; children never start, restart or stop it.
- No ML inference, training, model download or full-pipeline run.
- Visual states to capture (for the visual auditor): dialog with both directions
  and with one direction, overwrite checkbox on and off, light and dark,
  1280/1440/1920, keyboard-only pass.

## Owner decisions already made

1. Dialog variant C: preview, direction choice, overwrite choice, apply.
2. Direction default: `prev` first, else `next`; show a choice only when both exist.
3. Duplicate `animal_id` on the counterpart frame → greatest IoU, tie → smallest annotation id.
4. `overwrite` checkbox defaults to off; overwriting means geometry, keypoints and behaviour.
5. No counterpart / no intermediate → 200 with `reason` and a specific toast, not a red error.
6. The old request body is removed immediately; no compatibility shim.
7. Closing the confirmed cross-project write is part of the task, not an extra.
8. **(Owner decision at implementation time, 2026-12-02.)** `existing` is
   structurally `0` in normal single-request use: §6.3 defines the counterpart as
   the nearest frame carrying the same `animal_id`, so an intermediate frame
   cannot carry it. The server rule stays exactly as written in §6.3; `overwrite`
   remains implemented and tested as a defence against a concurrent apply and
   legacy duplicate rows. The dialog keeps §7.4 literally (checkbox rendered only
   when `existing > 0`), so the checkbox is normally hidden. The §4 example
   "занято: X" and the visual states "checkbox on/off" are therefore **not
   applicable** to this run: the visual auditor must not report them as missing
   or as a defect, and the backend overwrite tests pin the endpoint with a stubbed
   neighbour.

## Stop conditions

- a golden contract from `AGENTS.md` §2 would have to change;
- this brief or the plan contradicts `AGENTS.md`, the code or the design docs;
- the work needs a migration, a new dependency or a security weakening;
- `main_js_lines` would exceed 11815;
- a child proposes scope outside this brief or the plan;
- the two halves produce different contracts.
