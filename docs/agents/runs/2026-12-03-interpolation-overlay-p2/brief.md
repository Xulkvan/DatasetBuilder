# interpolation-overlay-p2

- **Id:** 2026-12-03-interpolation-overlay-p2
- **Date:** 2026-12-03
- **Source:** chat — the owner approved closing P2 #1–#4 from the round-1 audits of `2026-12-02-interpolation-c` and `2026-12-02-video-overlay-c`
- **Class:** normal
- **Split:** parallel — disjoint paths, no cross-layer contract change (the HTTP shape is unchanged; only the correctness of `reason` and of the visibility predicate moves)
- **Audit plan:** code+visual+security (the change touches the fail-closed annotator predicate)
- **ADR:** not required
- **Base commit:** `2240274` (fix(video-player): continuous overlay redraw and clamped keyframes)

## Goal

Close four deferred P2 findings from the previous two runs, without touching
anything else:

1. **Annotator scope probe honours the direction** (`security-1.md` R1). Today
   `_neighbour`'s hidden-frame probe drops the `frame_index < / >` predicate, so
   it inspects the *opposite* side of the current frame. An annotator sharing a
   video is refused `out_of_scope` for a fully visible `prev` range whenever the
   same `animal_id` sits on another annotator's frame *after* the current one;
   preview and apply then disagree (`out_of_scope` vs `no_counterpart`).
2. **Visibility is single-source** (`audit-1.md` A1). `_visible_to_user`
   re-implements `effective_image_filter` as a Python mirror. Correct today, but
   a drift risk on the one security predicate that decides which frames may be
   written.
3. **The overlay does not resize the canvas every frame** (`audit-1.md` of the
   video run, P2). `draw()` assigns `canvas.width/height` on every rAF tick
   (~60 Hz), resetting the backing store each frame.
4. **Escape closes the player through `closeVideoPlayer()`** (visual audit P2).
   `js/keyboard.js` has a hardcoded modal→closer chain; `videoPlayerModal` is
   missing from it, so Escape falls through to the generic `closeModal`, leaving
   the video playing and the rAF loop ticking.

## Non-goals

- No change to the API shape, status codes, `reason` value set or the UI copy.
- No unique index, migration or locking for the concurrent-apply duplicate (P2
  #5, explicitly deferred; plan §12 accepts it).
- No change to the overwrite/`existing` semantics (owner decision 8 of the
  previous run).
- No new dependency, no model run, no CSS or token change.
- Do not touch `docs/16.1.0-interpolation-plan.md`, `index.html`, `i18n.js`,
  `js/features/interpolation.js`, `js/features/video-overlay.js`,
  `services/route_permissions.py`, `routers/images.py`, `config.py`.

## Ownership

- `server` — `services/interpolation_service.py` — findings 1 and 2
- `server` — `tests/test_interpolation.py` — regression tests for findings 1 and 2
- `ui` — `js/main.js` — finding 3 (the `draw()` canvas sizing only; do not touch the interpolation wiring)
- `ui` — `js/keyboard.js` — finding 4 (the Escape modal chain)
- `ui` — `tests/js/video-overlay.test.mjs` — only if a helper can be tested without DOM (otherwise no change and say why)

Any other path needs a stated reason in the report and becomes a finding.

## Cross-layer contract

Unchanged from `2026-12-02-interpolation-c`. Restated so neither half re-derives
it:

- `GET /api/projects/{project_id}/interpolate/candidates?annotation_id=<int>`
  returns `annotation_id, animal_id, image_id, frame_index, prev, next, reason`,
  `prev`/`next` each `null` or `{from_frame,to_frame,count,existing}`.
- `POST /api/projects/{project_id}/interpolate` takes
  `{annotation_id, direction, overwrite}` and returns
  `direction, from_frame, to_frame, created, updated, skipped,
  interpolated_frames, reason`.
- `reason` set unchanged: `no_video`, `no_animal_id`, `out_of_scope`,
  `no_intermediate_frames`, `no_counterpart`.
- This task only makes the existing values *correct* and consistent between
  preview and apply. No key, field, status or header changes. The UI must not
  change: same dialog, same toasts.

## Verified facts

- `js/keyboard.js` Escape chain (lines ~170‑194) lists every modal except
  `videoPlayerModal`, so the generic `window.closeModal(top)` runs; the
  backdrop-click path in `js/main.js` (~9214‑9227) already calls
  `closeVideoPlayer`. Verified by reading both files at base `2240274`.
- `services/interpolation_service.py:166-181` builds the probe without the
  direction predicate that lines 158‑161 apply to the real query.
- `services/interpolation_service.py:122-129` (`_visible_to_user`) mirrors
  `services/project_access.effective_image_filter` (`:59-68`).
- `js/main.js:3941` assigns `canvas.width/height` at the top of `draw()`.

## Acceptance

1. For an annotator (`{"id": 7, "role": "annotator"}`), a fully visible `prev`
   range resolves even when a frame *after* the current one carries the same
   `animal_id` and is assigned to another user: `prev` is non-null with the right
   `count`, and `reason` is `null` when either direction is available.
2. The probe never returns `out_of_scope` for a frame outside the requested
   direction. When the nearest frame *in that direction* is hidden,
   `out_of_scope` is still returned (fail-closed) — and preview and apply return
   the same reason for the same direction.
3. Intermediate-frame visibility is derived from the canonical
   `effective_image_filter` (single source); a hidden intermediate frame still
   yields `out_of_scope` and writes nothing. No duplicated Python predicate of
   that filter remains in the service.
4. `tests/test_interpolation.py` gains a regression test for (1) and keeps the
   existing scope tests green; every §9.1 test of the plan still passes.
5. In the player, `draw()` assigns `canvas.width/height` only when the size
   actually changed; playback remains continuous, no visual change.
6. Escape on the open player calls `closeVideoPlayer()`: the element is paused,
   `src` is cleared/`load()`-ed, the rAF loop is stopped, focus returns to the
   opener; the X button and the backdrop click behave as before; no other modal
   changes its Escape behaviour.
7. `main_js_lines` does not grow (hard maximum 11811); every
   `scripts/check_ui_rules.py` counter stays at or below preflight; i18n stays
   `0`; no new `window.*`, emoji, inline style, `!important` or raw hex.

## Verification commands

- `pytest -q tests/test_interpolation.py`
- `pytest -q -m "not slow and not ml"`
- `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py`
- `ruff check .`
- `npm run typecheck:features`
- `npm run test:js`
- `python scripts/check_ui_rules.py` — no counter above preflight
- `python scripts/check_i18n.py` — `0`

## Preflight numbers (at `2240274`)

```
emoji 0 | inline_css 286 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11811 (hard maximum 11811) | i18n 0
```

## Environment

- `:8010` only; `:8000` is never touched, restarted or reused.
- The orchestrator starts/restarts `:8010`; children never do.
- The demo root already carries a playable 4 s video (`videos.id=2`, frames
  0..3, `animal_id=5` on frames 0 and 3) for the visual check of 3 and 4.
- No ML inference, training, model download or pipeline run.

## Owner decisions already made

1. Fix P2 #1–#4 now, before the V16.1.0 release; #5 (concurrent-apply
   duplicates) stays deferred and needs its own decision about an index/migration.
2. `existing`/overwrite semantics are unchanged (owner decision 8 of the
   previous run).
3. One brief, one commit for these four fixes.

## Stop conditions

- a golden contract from `AGENTS.md` §2 would have to change;
- the fix would alter the API shape, the `reason` set or the UI copy;
- the work needs a migration, a new dependency or a security weakening;
- `main_js_lines` would exceed 11811;
- a child proposes scope outside this brief.
