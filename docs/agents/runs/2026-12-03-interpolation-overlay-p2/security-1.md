# security — round 1 — 2026-12-03-interpolation-overlay-p2

Mode: `diff` — base `2240274` → working tree. Changed: `services/interpolation_service.py`,
`tests/test_interpolation.py`, `js/keyboard.js`, `js/main.js`. Untracked: this run's
`docs/agents/runs/` folder only. No product file outside the diff.

## Verdict

**PASS WITH NOTES** — 0 P0, 0 P1, 0 P2, 0 P3 findings. R1 is closed: the old module
reproduces the wrong refusal and the new one resolves the same range. The fail-closed
property survives, and the new count comparison cannot put a hidden frame into the
write set: the writer consumes the *filtered* row list, and the count only gates a
refusal. Notes are pre-existing, out-of-scope or hardening only.

## Threat model

Derived from `SECURITY.md` (RBAC/CSRF bypass, IDOR across project/image/annotation,
data leakage, stored XSS, secret leakage) and `AGENTS.md` §2 ("security is fail-closed"),
applied to this diff:

1. **Annotator write through a hidden frame.** An `annotator` sharing a video must never
   create/overwrite annotations on a frame assigned to another user, and must never get a
   *partial* range that silently skips a hidden frame: the whole range is refused.
2. **Direction-predicate bypass.** The hidden-frame probe and the counterpart query must
   use the same `frame_index < / >` predicate, and a crafted `direction` must not select
   a different predicate.
3. **Metadata leak from the probe.** A foreign-assigned frame must contribute at most an
   `out_of_scope` answer; no annotation content, id, owner, or box of that frame may
   reach the response.
4. **Count-comparison fooling.** Deleted frames, duplicate annotations, a hidden-and-empty
   frame, or duplicated `animal_id` rows must not make `_mid_frames` report "no hidden
   frame" and let the writer touch a row the canonical filter hides.
5. **Single source of visibility.** Removing the Python mirror must leave no call site
   using it and no second definition of the predicate.
6. **Existence oracle / error leakage.** 403-vs-404 and error bodies must not gain new
   distinctions; the live route must still return `{key, fallback}`.
7. **Middleware and CSRF.** The two interpolation routes keep their `annotation.write`
   rule and the POST keeps the double-submit check.
8. **Unbounded work.** The two new queries must stay bounded by the video frame cap.
9. **UI edits.** The Escape branch and the canvas-size guard must not open a new path
   (double close, bypass of the player's cleanup, script injection).

Out of scope and not re-opened: the in-memory rate limiter (ADR-0008), `/api/docs`,
anything needing admin/compromised host, and **R2** (concurrent apply duplicates,
accepted by plan §12 and explicitly excluded by the brief).

## Findings

| id | severity | file:line | title | reproduction | impact | fix direction |
|---|---|---|---|---|---|---|
| — | none | — | No finding reached P3. The attempts below failed. | — | — | — |

## Verified controls

Every item is an attempt I ran, not an inspection.

1. **R1 is actually closed (before/after).** Loaded the base module
   (`git show 2240274:services/interpolation_service.py`) next to the working copy and
   ran both on the same rows: annotator `{id:7, role:annotator}`, frames 0‑9, `animal_id 5`
   on 0 (unassigned), 5 (assigned 7, current), 9 (assigned 8). Base:
   `build_candidates` → `prev:null, reason:"out_of_scope"`; `apply(prev)` →
   `out_of_scope`; `apply(next)` → `no_counterpart` (the old preview/apply
   disagreement). Working tree: `prev:{from_frame:0,to_frame:5,count:4}`, `reason:null`;
   `apply(prev)` → `created:4`; `apply(next)` → `out_of_scope`; the hidden frame's
   annotation row was unchanged before/after. This is the exact R1 scenario from
   `2026-12-02-interpolation-c/security-1.md`.

2. **Hidden nearest frame *in the requested direction* still refuses, and no partial
   range is written.** Frames 0 (visible, `animal_id 5`), 1–3 (visible, no annotation),
   4 (assigned 8, `animal_id 5`), 5 (assigned 7, current). `apply(prev)` →
   `{reason:"out_of_scope", created:0}`; post-check frames 1,2,3,4 carried no new row.
   Without the probe the range would have resolved to frame 0 and written 1–3, skipping
   the hidden frame — the guard is doing its job.

3. **Hidden *empty* intermediate frame refuses.** Frames 0 (visible counterpart),
   1 (visible), 2 (assigned 8, **no annotation**), 3 (current). `preview` and `apply(prev)`
   → `out_of_scope`, `interpolated_frames:0`; frame 1 stayed empty. The image-count
   comparison detects a hidden frame that carries no annotation, which an
   annotation-based probe cannot see.

4. **Deleted frames are excluded from both sides and are not written.** Frames 0
   (visible), 1 (assigned 8, `is_deleted=1`), 2 (current). `prev` resolved to
   `{from_frame:0,to_frame:2}`, `reason:no_intermediate_frames`, `created:0`; frame 1
   kept zero annotations. The deleted row is in neither `visible` nor `count`, so the
   comparison is not skewed.

5. **Duplicate annotation rows do not fool either side.** Hidden nearest frame with
   three `animal_id 5` rows (3, assigned 8), visible frame 2, current 4: `prev` →
   `out_of_scope`, the three hidden rows unchanged. Duplicates of another `animal_id`
   on a visible intermediate frame plus duplicates on the visible counterpart: `prev`
   resolved `count:2`, wrote only the two `animal_id 5` rows, left the duplicate
   `animal_id 9` rows untouched. `_mid_frames` counts `images.id` and has no join, so
   annotation multiplicity cannot change `len(visible) == total`.

6. **Duplicate `frame_index` tie does not yield a hidden write.** Seeded two images with
   `frame_index 2`: one visible, one assigned 8, both `animal_id 5`, current at 4.
   SQLite returned the visible row first in the probe, so no `out_of_scope` was emitted
   (`reason:no_intermediate_frames`), **but** the hidden image kept zero annotations
   before and after. `mids` is the filtered result itself, so a tie can only change the
   refusal, never the write set. Not API-reachable (upload/stream assign unique counters;
   backup import preserves them), so this is a hardening note, not a finding.

7. **Crafted `direction` cannot select another predicate.** HTTP boundary
   (`routers/images.py:886`) constrains it with `Literal["prev","next"]`; the service
   re-checks (`:403`). Payloads `""`, `"prev "`, `"PREV"`, `"next\n"`, `"previous"`,
   `"next;select 1"`, `0`, `null` → `422` on live `:8010`; the service raised
   `HTTPException(422)` with zero writes for the same values. `_direction_filter` only
   ever sees `"prev"` or `"next"`.

8. **The probe is metadata-only.** Compiled SQL shows the probe as
   `SELECT images.id FROM images JOIN annotations ON annotations.image_id = images.id
   WHERE images.video_id=? AND images.is_deleted IS 0 AND annotations.animal_id=?
   AND images.frame_index<? ORDER BY images.frame_index DESC` — the same predicates and
   join as the visible query, only the `assigned_to` filter and the columns differ.
   A refused preview body for a hidden counterpart was
   `{"prev":null,"next":null,"reason":"out_of_scope"}`; the hidden annotation id (e.g. 9)
   never appears in the response.

9. **Visibility is single-source and the old mirror has no callers.** Grep for
   `_visible_to_user` over the tree: matches only in docs; no Python call site. The only
   definition of visibility used by the service is `services/project_access.effective_image_filter`
   (imported at `:38`, used at `:161` and `:227`).

10. **The count comparison fails closed under concurrent change.** `visible` is read
    first, then `total`. A frame added, removed or re-assigned between the two queries
    makes `len(visible) != total` in either direction, which yields `out_of_scope`
    (refusal), never a hidden write. The two queries are bounded by
    `MAX_VIDEO_FRAMES=3000` and run at most twice per preview/apply.

11. **Middleware and CSRF are unchanged.** `match_permission("GET",
    "/api/projects/42/interpolate/candidates")` → `annotation.write`;
    `("POST","/api/projects/42/interpolate")` → `annotation.write`; an extra segment and a
    trailing slash → `__deny__`. Live `:8010`: POST without `X-Requested-With` →
    `403 {"detail":"CSRF check failed"}`; the GET needs no token.

12. **Live route still behaves.** `GET …/candidates?annotation_id=999999` → `404
    {"key":"error.annotationNotFound",…}`; `annotation_id=9` (non-video) → `200
    reason:"no_video"`; video annotations 425/427/428 → `200`, no 500 and no stack trace.
    None of these wrote: every rejected POST stops in `_resolve_annotation` or validation.

13. **Structural: hidden rows cannot enter the write set.** `_resolve_range` stores
    `mids` from `_mid_frames`, which returns the output of the *filtered* query;
    `apply_interpolation` iterates only that list, and the counterpart comes from the
    filtered query too. The count comparison is a refusal gate only, so no value of
    `total` can add a row to the write set.

14. **UI edits open nothing.** `js/keyboard.js:193` routes Escape for
    `videoPlayerModal` to `window.closeVideoPlayer()` (assigned at `js/main.js:4061`),
    which pauses the element, removes `src`, calls `load()`, cancels the rAF loop and sets
    `_vpDraw = null` — the same cleanup the backdrop path already used (`js/main.js:9216`).
    The branch sits after the other modal closers and before the generic `closeModal`, so
    no other modal changes. `js/main.js:3941` only skips `canvas.width/height` assignment
    when `clientWidth/clientHeight` are unchanged; `clearRect` still runs each tick, and
    no user data reaches the canvas. Insertion of user data anywhere in this diff: none.

## Notes

- **R2 (concurrent apply duplicates) is untouched** and remains out of scope per the
  brief and plan §12. Still reproducible as before; not re-filed.
- **Previous F3 (`video_id` scoping, P3) is unchanged.** `_neighbour`/`_mid_frames` still
  scope by `video_id`, not `project_id`; this diff neither widens nor narrows it. I did
  not find a new API path that shares a `video_id` across projects.
- The pre-existing check-then-write window (a frame re-assigned between `_mid_frames` and
  the chunk write) is the same class as R2; not reproduced, not re-filed, and the write
  would land on a frame that was visible when checked.
- Preview `reason` is a rollup across both directions (plan §6.6), so it can report
  `out_of_scope` from the direction the user did not pick while `apply` on the other
  direction reports `no_intermediate_frames` (observed on a video where the visible
  direction had no intermediate frames). Contract behaviour, not a security issue, and
  unchanged by this diff.
- `_mid_frames` adds one `COUNT(images.id)` per direction; at the 3000-frame cap this is
  negligible and does not block the request path.

**Checks I ran**
`pytest -q tests/test_interpolation.py` → 29 passed.
`pytest -q tests/test_ssrf.py tests/test_idor.py tests/test_xss.py tests/test_csp.py
tests/test_csrf.py tests/test_path_traversal.py tests/test_zip_bomb.py
tests/test_permissions.py tests/test_download_limit.py tests/test_login_xff.py
tests/test_safe_http_client.py tests/test_route_permissions_16.py` → 97 passed.
`ruff check services/interpolation_service.py tests/test_interpolation.py` → all checks
passed. `python scripts/check_ui_rules.py` → OK, every counter at or below baseline
(`main_js_lines 11811`, `window_globals 513`, `i18n 0`). `python scripts/check_i18n.py`
→ 0. `node --test tests/js/video-overlay.test.mjs tests/js/interpolation-dialog.test.mjs`
→ 21 passed. `pip-audit` and `semgrep` → **not installed** (checked the venv and PATH);
neither was installed. Base-vs-working-tree service comparison, SQL compilation, and the
scenario matrix above ran against a throwaway SQLite DB at
`%TEMP%\pdb-sec-20261203\run2…run5`; `:8010` was used only for GETs and rejected POSTs.

**Not verified**
Team mode over HTTP: `:8010` runs local auth, so annotator scoping was exercised by
calling `build_candidates`/`apply_interpolation` directly with a fabricated annotator
user, as the service tests do; the HTTP layer above it was checked separately (items 11,
12). MySQL/PostgreSQL behaviour of `with_entities(func.count(...))`: SQLite only.
The browser Escape path was not driven in a real browser this round (JS unit tests pass;
the visual/UI auditor owns it).
