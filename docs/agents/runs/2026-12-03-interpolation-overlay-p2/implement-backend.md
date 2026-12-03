# server — 2026-12-03-interpolation-overlay-p2

Base: `2240274`. Findings 1 (R1, direction-aware annotator probe) and 2 (A1,
single-source visibility) of the brief. Findings 3 and 4 are the `ui` half.

## Status

done

## Files changed

- `services/interpolation_service.py` — direction filter extracted and shared by
  the counterpart query and the hidden-frame probe; `_visible_to_user` (the Python
  mirror of `effective_image_filter`) removed; intermediate visibility derived
  from the canonical filter plus an unfiltered count.
- `tests/test_interpolation.py` — three new annotator-scope regression tests and
  two extended ones; no existing assertion weakened.

## What changed

**Finding 1 — annotator scope probe honours the direction (R1).**

- `_direction_filter(direction, frame_index)` holds the `frame_index <` / `>`
  predicate once; `_neighbour` puts it in its single `base` query, so the
  counterpart query and the hidden-frame probe cannot disagree about the side of
  the current frame. The predicate excludes the current frame by construction
  (`<` / `>`, never `<=` / `>=`).
- `_nearest_is_hidden(base, visible, order, user)` replaces the old probe body.
  It runs the *same* `base` with `with_entities(ImageModel.id)` ordered nearest
  first and compares that id with the frame `effective_image_filter` admitted. A
  mismatch means the nearest frame of the requested direction is hidden:
  `out_of_scope`, fail-closed. Only `images.id` is selected, so the metadata-only
  posture is stronger than before (the old probe selected `id, frame_index,
  assigned_to`).
- The probe no longer inspects the whole video: a hidden frame *after* the
  current one cannot refuse a fully visible `prev` range, and a hidden frame
  *beyond* the visible counterpart in the same direction no longer produces a
  false `out_of_scope` (it is outside the range and is not part of the decision).
- Preview and apply both call `_resolve_range` → `_neighbour`, so the reason for
  one direction cannot differ between the two entry points (verified against the
  base implementation, see Verification).

**Finding 2 — visibility is single-source (A1).**

- `_visible_to_user` is deleted. `_mid_frames` builds one interval query, takes
  the visible rows through `effective_image_filter(user, base)` and compares
  `len(visible)` with the unfiltered `count(images.id)` of the same interval. Any
  difference is a hidden intermediate frame → `out_of_scope`, zero counters.
  No `assigned_to` predicate of our own remains in the service: `grep` finds
  `assigned_to` nowhere, and `annotator_scoped_user` is used only to skip the
  extra query for users the filter does not scope.
- The hidden rows of the interval are never loaded (count only), so the change
  also removes the in-memory load-and-filter of foreign-assigned rows.

**Tests.**

- `test_annotator_hidden_counterpart_does_not_block_the_other_direction` — the
  R1 regression: frame 9 carries the `animal_id` and is assigned to user 8, the
  current frame is 5 (user 7), frames 0-4 visible. `prev` is non-null with
  `count 4`, `next` is `None`, `reason` is `None`, and apply `prev` writes 4.
- `test_annotator_nearest_hidden_in_direction_is_out_of_scope` — the nearest
  `prev` frame (3) is hidden while a farther visible one (2) exists: still
  `out_of_scope`, nothing written to the interval, and the empty `next`
  direction answers `no_counterpart` on apply.
- `test_preview_and_apply_agree_on_the_reason_per_direction` — the 906 shape:
  hidden `prev` counterpart, visible `next` endpoint. Preview says `prev: null`,
  `next: count 3`, `reason: null`; apply `prev` is `out_of_scope` with zero
  counters; apply `next` is `null` and creates exactly the previewed 3.
- `test_annotator_hidden_intermediate_frame_is_out_of_scope` — both endpoints
  visible (0 and 3, current frame 3 owned by 7), one hidden intermediate (2):
  `out_of_scope`, no rows on the visible mid (1) or the hidden one.
- Existing `test_annotator_hidden_counterpart_is_out_of_scope` (previously green
  for the wrong reason, `security-1.md` note) now also asserts the apply side
  returns `out_of_scope` for `prev`; existing
  `test_annotator_scope_is_fail_closed` also asserts the opposite direction
  answers `no_counterpart` and that the mid frame stays empty.

## Contract touched

none — unchanged. No endpoint, field, status code or `reason` string moved; the
same five reasons, the same 200-with-zero-counters shape, `prev`/`next` objects
unchanged. Only which of the existing reasons is returned became correct.

## Threat surface

The change is inside the fail-closed annotator predicate (IDOR / annotator
scoping as a read *and* a write rule) and it tightens it by removal of a
duplicated predicate:

- No auth, session, CSRF, CSP, route-permission, export or secret path touched.
- Visibility of intermediate frames is now decided by `effective_image_filter`
  alone; a hidden intermediate still refuses the whole range (fail-closed), a
  hidden nearest counterpart still refuses the direction, and both still write
  zero rows.
- Fewer foreign rows are read: the probe selects `images.id` only (was
  `id, frame_index, assigned_to`), and the interval's hidden frames are never
  instantiated (aggregate count instead of load-and-filter). No annotation of a
  hidden frame is read anywhere in the service.
- A hidden frame outside the requested direction can no longer influence the
  answer, which removes an existence/ownership side-channel through the toast: an
  annotator is no longer told about a foreign-assigned frame on the far side of
  their current frame.

## Skills used

none. The change is a two-function correctness fix in one module with an
existing test file; R1 and A1 were already located with exact line numbers in
`security-1.md` / `audit-1.md`, so no `systematic-debugging` cycle and no graph
query was needed. The base-vs-working-tree comparison below was run directly.

## Verification

All commands with
`C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`.

- `pytest -q tests/test_interpolation.py` → `29 passed in 2.23s`
  (25 before the change; every pre-existing test still passes unchanged).
- `pytest -q -m "not slow and not ml"` → `1118 passed, 2 skipped in 121.29s`
  (both skips are Windows symlink limitations in `test_imports.py` and
  `test_keypoint_schema_history.py`).
- `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py
  tests/test_i18n_contract.py tests/test_shell_contract.py` → `135 passed`.
- `ruff check .` → `All checks passed!`
- `mypy app.py services/ routers/ --ignore-missing-imports` piped through
  `mypy_baseline filter --baseline mypy-baseline.txt` → `Found 89 errors in 14
  files (checked 69 source files)`, `new: 0`, `fixed: 2`. No error in
  `services/interpolation_service.py`.
- `python scripts/check_ui_rules.py` → `OK: no UI debt regression.`
  `emoji 0 | inline_css 286 (baseline 300) | important_css 64 | patch_tags 265
  (267) | raw_hex_css 48 (79) | cyrillic_html 0 | window_globals 513 (516) |
  main_js_lines 11811 (12306)`. The tree also contains the `ui` half's
  `js/main.js` and `js/keyboard.js` edits; the counters are at/below the preflight
  numbers of the brief.
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy
  baseline: 0)`.

Base-vs-change evidence for R1/A1 (the base module loaded from
`git show 2240274:services/interpolation_service.py`, same seeded rows, same
service entry points the tests use):

```
A base  prev=None next=None reason=out_of_scope
A new   prev={'from_frame': 0, 'to_frame': 5, 'count': 4, 'existing': 0} next=None reason=None
B base  preview reason=out_of_scope | apply prev=no_counterpart
B new   preview reason=out_of_scope | apply prev=out_of_scope
```

A: annotator 7, current frame 5 (owned by 7), `animal_id 5` on frame 0
(unassigned) and frame 9 (owned by 8), frames 1-4/6-8 unassigned.
B: hidden counterpart at frame 0 (owned by 8), current frame 4 (owned by 7) —
the `security-1.md` project-906 divergence.

Also confirmed by compiling the queries: the probe is
`SELECT images.id AS images_id ...` and the interval guard is
`SELECT count(images.id) AS count_1 ...`.

Not run (not applicable to this half / needs the owner): `npm run
typecheck:features`, `npm run test:js`, browser checks on `:8010`. No model,
training or pipeline run.

## Acceptance

1. **pass** — `test_annotator_hidden_counterpart_does_not_block_the_other_direction`:
   annotator 7, visible `prev` range 0..5 with `count 4`, a hidden same-`animal_id`
   frame at 9 (user 8) after the current frame 5; `prev` non-null,
   `reason is None`, apply creates 4. Base implementation refuses the same call
   (verification block A).
2. **pass** — the probe is built from the same `base` as the counterpart query
   (`services/interpolation_service.py:150-167`), so it cannot see the other
   side. `test_annotator_nearest_hidden_in_direction_is_out_of_scope`: nearest
   `prev` frame hidden → `out_of_scope`, zero counters; the opposite direction
   still answers `no_counterpart`. `test_preview_and_apply_agree_on_the_reason_per_direction`
   pins preview == apply per direction (base gave `out_of_scope` vs
   `no_counterpart`; verification block B).
3. **pass** — `_visible_to_user` deleted; `_mid_frames` uses
   `effective_image_filter` and an unfiltered `count` for detection
   (`services/interpolation_service.py:210-231`); `grep assigned_to
   services/interpolation_service.py` finds no predicate of its own.
   `test_annotator_hidden_intermediate_frame_is_out_of_scope`: visible endpoints,
   hidden mid frame → `out_of_scope`, `created/updated/skipped = 0/0/0`, no rows
   written. `test_annotator_scope_is_fail_closed` still green.
4. **pass** — `tests/test_interpolation.py` → 29 passed; the R1 regression test
   is new and the existing scope tests were kept (two extended, none weakened);
   all plan §9.1 tests are in the same file and pass.
5. **n/a (ui half)** — `js/main.js` untouched by me.
6. **n/a (ui half)** — `js/keyboard.js` untouched by me.
7. **pass for the server side** — `check_i18n.py` = 0; `check_ui_rules.py` all
   counters at or below baseline and at the preflight numbers
   (`main_js_lines 11811` = the hard maximum, observed on the tree that already
   contains the UI edits); no new `window.*` is introduced by the Python change.
   The pixel-level counters are owned by the `ui` half.

## Deviations from the brief

- `_mid_frames` issues the unfiltered count for every caller, including
  non-annotator users for whom the filter is the identity. That costs one
  aggregate over a bounded video interval and keeps a single code path with no
  branch that could diverge from `effective_image_filter`; the alternative
  (skip the count when `annotator_scoped_user` is false) reintroduces a
  hand-written bypass of the canonical rule.
- Tests: three new functions instead of four — the "preview and apply agree"
  case is covered both inside the new nearest-hidden-direction test and by a
  dedicated function; the "hidden intermediate" case extends the existing
  coverage with a both-endpoints-visible scenario rather than only patching the
  old one. No existing assertion was relaxed.

## Blocked on the other half

none.

## Open questions

none. The behaviour left intentionally unchanged: a hidden frame that sits
*beyond* the visible counterpart of the same direction is no longer reported as
`out_of_scope` (it is outside the written range and was the R1 false refusal);
if the owner ever wants "any hidden frame of the video blocks every range", that
is a different rule and needs its own brief.

## Next-step risk

The remaining deferred P2 (#5, concurrent-apply duplicates, `security-1.md` R2)
is untouched and still needs the index/migration decision the brief defers.
