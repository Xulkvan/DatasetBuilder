# security — round 1 — 2026-12-02-interpolation-c

Mode: `diff` (`ba80862` → working tree, plus the three untracked files).

## Verdict

**PASS WITH NOTES** — no P0 and no P1. The confirmed attack the change set out
to close (an `annotation.write` user writing into another project's video frames
through a client-supplied `from_ann_id`/`to_ann_id`) is closed by construction
and could not be reopened by any input I tried. Two reproducible P2 defects in
the new service, both on the reliability lens and both fail-closed, are recorded
below.

## Threat model

Derived from `SECURITY.md` (in scope: RBAC/CSRF bypass, IDOR across
project/image/annotation/team, data leakage, secret leakage, stored XSS) and
`AGENTS.md` §2 (security is fail-closed), applied to this surface:

1. **Cross-tenant write (the regression being fixed).** An authenticated user
   with `annotation.write` in project A sends an annotation id from project B and
   causes rows to be created in B's video frames. Attacker capability: a normal
   account, one project membership, one valid annotation id or a guessable range
   of them. This is the P0-class outcome if it survives in any form.
2. **Cross-video write / IDOR inside one project.** Writing to frames of a
   different video (or a different project's video) because the neighbour is
   resolved by `animal_id` and `video_id` from data the caller does not own.
3. **Annotator scoping as a read and a write rule.** An `annotator` must not read
   or write annotations on frames assigned to another user, and must not learn
   their contents. Fail-closed means refusing the whole range, not a partial one.
4. **Existence oracle.** 403 vs 404 on an annotation id lets a caller enumerate
   ids that exist in other tenants' projects (the "why is it forbidden" leak).
5. **Middleware coverage.** The RBAC table is fail-closed (`__deny__` for an
   unlisted `/api/` path), so the new `GET` must match a rule for the exact path
   the router registers, and CSRF must still cover the write.
6. **Request-shape smuggling.** The old `{animal_id, from_ann_id, to_ann_id}`
   body must not be able to inject a pair into the new model.
7. **DoS / unbounded work.** One request must not be able to make the server do
   work proportional to something the caller controls without a ceiling, nor
   block other writers for an unbounded time.
8. **XSS / information in errors and logs.** Server-controlled data reaches a new
   dialog; error bodies and log lines must not carry stack traces, SQL, paths or
   user data.

Out of scope per `SECURITY.md`/ADRs and not re-opened: the in-memory rate
limiter (ADR-0008), `/api/docs` availability, anything needing admin or a
compromised host.

## Findings

| id | severity | file:line | title | reproduction (exact request and observed response) | impact | fix direction |
|---|---|---|---|---|---|---|
| R1 | P2 | `services/interpolation_service.py:166-181` | Annotator probe ignores the requested direction, so a legitimate range is refused as `out_of_scope` | Team-mode annotator `{'id':7,'role':'annotator'}`, video 903: frame 0 unassigned with `animal_id 5`, frame 5 owned by 7 (current), frame 9 owned by 8 with `animal_id 5`, frames 1-4/6-8/10-11 unassigned. `build_candidates(db, project_id=903, annotation_id=434, user=u7)` → `{"prev": null, "next": null, "reason": "out_of_scope"}` although the `prev` range 0..5 is fully visible. Control: identical video 905 with frame 9 owned by 7 → `{"prev":{"from_frame":0,"to_frame":5,"count":4,"existing":0},"next":{"from_frame":5,"to_frame":9,"count":3,"existing":0},"reason":null}`. Also inconsistent reasons: project 906 (hidden counterpart at frame 0, current at frame 4) preview → `reason: "out_of_scope"`, but `apply_interpolation(direction="prev")` → `reason: "no_counterpart"`. Cause: the probe at :167 applies `_frame_order(direction)` but never the `frame_index < / >` filter that `base` (:158-161) applies — for `prev` it queries the whole video descending, so it inspects a *later* frame; and it includes the current frame itself | An annotator who shares a video cannot interpolate whenever the same `animal_id` is annotated on another annotator's frame on the far side of their current frame — a realistic split-video team setup. The operation is refused, not wrongly allowed, and the toast says "some frames are assigned to other annotators" about a frame that is not in the range. | Give the probe the same direction predicate as `base` (`frame_index < image.frame_index` / `>`), or derive `out_of_scope` from `base` with `effective_image_filter` removed instead of re-querying; add a test that calls the `prev` direction alone and asserts `prev is None, reason == "out_of_scope"` |
| R2 | P2 | `services/interpolation_service.py:447-490` | Concurrent applies duplicate annotations on the same frames (non-idempotent under concurrency) | Two threads, `Barrier(2)`, one `SessionLocal()` each, both call `apply_interpolation(db, project_id=908, annotation_id=444, direction="next", overwrite=False, user={'local':True,...})` on a 700-frame video with endpoints at frames 0 and 699: thread 0 → `created=698, skipped=0`; thread 1 → `created=500, skipped=198`. Post-check: 700 annotated frames, **500 of them carry 2 annotations** (`max copies: 2`). A sequential retry after completion is safe (`no_intermediate_frames`, 0 writes) | Two users (or a timed-out client retrying while the first request is still writing) end up with two boxes for the same `animal_id` on 500 frames. The duplicate is exported, shown twice in the viewer, and `overwrite` does not repair it (it updates only the smallest id). The plan accepts the absence of a unique `(image_id, animal_id)` index, but the read-then-insert pattern plus a 500-row chunk keeps the window wide | Take a per-range guard before the write (`SELECT ... FOR UPDATE` on PostgreSQL/MySQL, or a process-local per-(video,animal) lock, or an `INSERT ... ON CONFLICT` where a unique index can exist), or document that concurrent apply is last-writer-wins and make the duplicate detectable (report `skipped` for rows inserted by a concurrent commit) |
| F3 | P3 | `services/interpolation_service.py:149-164` and `:217-225` | The write target is scoped by `video_id`, not by `project_id`; cross-project protection rests on an undocumented invariant | Not reproducible today — `suspicion`. Attempt: every path that creates images was inspected for a way to share a `video_id` across projects. `_bulk_transfer` sets `video_id=None` on move and on copy (`services/bulk_transfer_service.py:86,128`), full-backup import remaps every `old_video_id` through `video_map` into the new project (`services/backup_service.py:917,952`), and video upload sets `video_id=v.id` for a video of the same project (`app.py:1554`). No endpoint accepts `video_id` from the request. Consequence tried: seed two projects' images with one `video_id` → the write would follow `video_id`. Not reachable through the API, so not filed above P3 | If a future import, migration or repair tool ever produces one video id across two projects, `apply_interpolation` writes into the other project — exactly the bug this change fixes, re-entering through the neighbour query instead of the request body | Add `ImageModel.project_id == project_id` to `_neighbour`'s `base`/probe and to `_mid_frames`; it costs one indexed predicate and makes the security property explicit instead of inferred from the `video_id` convention |
| F4 | P3 | `services/interpolation_service.py:104-109` (via `services/project_access.py:71-84`) | 403 vs 404 distinguishes "annotation exists in a project you cannot see" from "annotation does not exist" | Team-mode service call, user 7 who is a member of projects 903/904 only: `build_candidates(db, project_id=902, annotation_id=429, user=u7)` → `HTTPException 403 {'key':'error.forbidden','fallback':'Access denied'}`; `build_candidates(db, project_id=902, annotation_id=999999, ...)` → `404 {'key':'error.annotationNotFound',...}` (and `docstring` claims the two are indistinguishable). Contract §5.1 explicitly allows "403/404 from `check_image_access`", and the same oracle exists on every existing image read | A user with `annotation.write` can tell whether a given annotation id exists somewhere they cannot see, one probe at a time — existence only, no content, no ids beyond what they already guessed | If it is cheap: resolve the annotation's image, and when the caller has no access to that project answer the same 404 `error.annotationNotFound` the service already uses for the project mismatch; keep 403 only for the caller's own project |
| F5 | P3 | `routers/images.py:883-886` | `InterpolateIn` silently ignores unknown fields, so the removed pair can accompany `annotation_id` without an error | Live, project 907 (frames 0 and 4 annotated, `animal_id 5`): `POST /api/projects/907/interpolate` with `{"annotation_id":443,"direction":"next","from_ann_id":429,"to_ann_id":432,"animal_id":999}` → `200 {"created":3,"updated":0,"skipped":0,"interpolated_frames":3,"reason":null}`; the three written rows carry `animal_id 5` and project 902 was untouched. The extras are ignored — safe, but accepted | No exploit: the server ignores the pair. It only hides a client that still sends the old contract, which the plan wanted to make loud (422) | `model_config = ConfigDict(extra="forbid")` on `InterpolateIn` so the removed body fails loudly instead of being silently dropped |

## Verified controls

Each item is an attempt that failed, not an inspection.

1. **Cross-project annotation id — read.** `GET /api/projects/1/interpolate/candidates?annotation_id=429` (annotation 429 lives in a second project I seeded) → `404 {"detail":{"key":"error.annotationNotFound","fallback":"Annotation not found"}}`. `?annotation_id=999999` → the same 404 body. The URL project is only accepted when it equals the annotation's image project (`:108`).
2. **Cross-project annotation id — write.** `POST /api/projects/1/interpolate {"annotation_id":429,"direction":"prev"}` → `404`; no row was created in project 902 (frame counts unchanged before/after).
3. **Pair smuggling.** `POST /api/projects/907/interpolate {"annotation_id":443,"direction":"next","from_ann_id":429,"to_ann_id":432,"animal_id":999}` → `200`, wrote only project 907 frames 1-3 with `animal_id 5`; project 902 unchanged. The resolved pair comes from `_resolve_annotation`/`_neighbour`, never from the body.
4. **Old body.** `POST {"animal_id":5,"from_ann_id":425,"to_ann_id":426}` → `422` (missing `annotation_id`).
5. **Middleware rule matches the registered path.** `match_permission("GET","/api/projects/42/interpolate/candidates") == "annotation.write"`; `POST .../interpolate` unchanged. Fail-closed variants: trailing slash, `HEAD`, one extra segment → `__deny__`; `/api/projects/1%2F2/interpolate/candidates` reaches the router as `/api/projects/1/2/...` → `404` from routing, not the candidates handler.
6. **CSRF.** `POST .../interpolate` without `X-Requested-With` → `403 {"detail":"CSRF check failed"}`; with it → handler. The new `GET` is a safe method with no side effect, so it needs no token.
7. **Annotator scoping as a read rule.** Hidden intermediate frame (project 904: frame 2 assigned to user 8, current on 4) → `{"prev":null,"next":null,"reason":"out_of_scope"}` and `apply_interpolation` returned `interpolated_frames: 0` with no row on any frame. No annotation content from a hidden frame is returned: the probe selects `id, frame_index, assigned_to` only (`:167-176`), and `_mid_frames` returns visible rows only.
8. **Apply does not trust the preview.** `apply_interpolation` calls `_resolve_range` again; preview and apply use the same query for the range, so the preview cannot widen the write. Verified on project 905: preview count 4, apply `created=4`.
9. **Retry idempotency (sequential).** A second apply after a completed one → `{"created":0,"updated":0,"skipped":0,"reason":"no_intermediate_frames"}` with no writes.
10. **Bounded work.** Videos are capped at `MAX_VIDEO_FRAMES=3000` at upload (`app.py:1505`, `services/ffmpeg_service.py:189`), so a request writes at most 2998 frames, in chunks of 500 with one `flush()` per chunk and a `rollback()` on failure; the per-chunk `IN (...)` is ≤500 ids and the preview's single `IN (...)` is ≤2998, below SQLite's 250000-variable ceiling (verified `sqlite_version 3.45.3`). The truncation path is not reachable by a caller who is not allowed to upload a video.
11. **No cross-video write.** Neighbour and mid-frame queries both require `ImageModel.video_id == image.video_id`; `animal_id` alone never selects frames outside that video. Tested by confirming only project 907 and project 1 rows changed in the two live applies.
12. **Errors and logs.** Every non-`check_*_access` failure is `{key, fallback}`; a foreign id yields no id, project name or path. The service log line is `interpolate project=1 animal=5 frames=10..15 direction=prev created=4 updated=0 skipped=0` — identifiers and counters only, no user data, no SQL.
13. **Stored XSS in the dialog.** `js/features/interpolation.js` writes only through `textContent`, `t()` and `createElement`; every server number passes `toNumber`/`toCount` (`Number.isFinite`), so `from_frame`/`count`/`animal_id` cannot become markup. No `innerHTML`, no inline style, no new id, no new global.
14. **Frontend cannot pick another project.** The URL is built from `ctx.getProjectId()` (`currentProjectId`) and the selected box's annotation id only; the server independently re-derives the project from the annotation and 404s on a mismatch (verified in 1-2). `annotationId`/`projectId` are numeric before interpolation into the URL.

## Notes

- `tests/test_interpolation.py::test_annotator_hidden_counterpart_is_out_of_scope` passes for the wrong reason: the hidden counterpart sits at frame 0 and the current frame also carries `animal_id 5`, so the `prev` probe returns the *current* frame (own) and only the `next` direction trips `out_of_scope`; the rollup then satisfies the assertion. Evidence above (project 906: preview `out_of_scope`, `prev`-only apply `no_counterpart`). Worth tightening with R1.
- `index.html:732` still has the tooltip "Интерполировать между двумя ключевыми кадрами" — stale after the flow stopped asking for a second keyframe (cosmetic, existing line, no counter growth).
- `window._currentAnnIds` (`js/main.js:4973`) is now unused but still assigned; leaving it keeps the global count flat, which is the right call for the ratchet.
- Reproduction artefacts: the race and scope scenarios live in a copy of the demo DB at `C:\Users\shsak\AppData\Local\Temp\pdb-sec\data\dataset.db` (projects 903/904/905/906/908, never committed, never touched by `:8010`). The two projects I seeded in the baseline DB (902, 907) were removed; the baseline is back to project 1.

## Checks I ran

- `git diff ba80862 --stat` → 7 files, +733/−119; untracked `services/interpolation_service.py`, `js/features/interpolation.js`, `tests/js/interpolation-dialog.test.mjs` read in full.
- `python -m pytest -q tests/test_interpolation.py` → 25 passed.
- `python -m pytest -q tests/test_route_permissions_16.py tests/test_permissions.py tests/test_idor.py tests/test_csrf.py` → 21 passed.
- `python -m pytest -q tests/test_rbac_complete.py` → 3 passed.
- `node --test tests/js/interpolation-dialog.test.mjs` → 12 passed.
- `match_permission` matrix (GET/POST/HEAD/trailing slash/encoded slash) → see item 5.
- `curl` against `:8010`: preview 200/404, old body 422, missing CSRF 403, foreign pair ignored, log line inspected.
- `pip-audit` → **not installed** (venv and PATH); `semgrep` → **not installed**. Neither was installed, per the rules.

## Not verified

- **Team-mode over HTTP.** `:8010` runs local auth (no `users` / `user_project_access` rows), so project membership and annotator scoping were exercised by calling `build_candidates`/`apply_interpolation` directly with a fabricated team user against a copy of the DB — the same entry the service tests use. The HTTP layer above the service adds only `get_current_user` and the middleware, both checked separately.
- **MySQL/PostgreSQL behaviour** of the chunked write and the `IN (...)` sizes: sqlite only.
- **Browser click-through** of the dialog and the double-click path: left to the visual/UI auditor; the JS harness was run and the module read line by line.
- **Real concurrent HTTP requests**: the race was reproduced with two sessions and a barrier in one process, which is how two request handlers would interleave; not with two live uvicorn connections.
