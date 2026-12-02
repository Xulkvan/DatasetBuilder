# interpolation-c — frontend (Stage B) implementation report

- Run: `2026-12-02-interpolation-c`
- Half: `ui`
- Base commit: `ba80862` (Stage A left uncommitted in the tree, untouched)
- Brief: `docs/agents/runs/2026-12-02-interpolation-c/brief.md`

## Status

done

Two follow-ups are recorded below and are **not** defects of this change:
`tests/js/interpolation-dialog.test.mjs` is outside my write allow-list, and the
inspector tooltip copy lives in `index.html`, which this brief forbids me to
touch.

## Files changed

- `js/features/interpolation.js` — new module (433 lines, zero imports): preview
  → dialog body → apply → status, plus the reason→toast map and the direction
  option text. Every legacy entry point arrives through the `ctx` object.
- `js/main.js` — one import (`createInterpolation`) and the wiring block that
  replaced `openInterpolateDialog`; `window.openInterpolateDialog` is still
  assigned. Line count 11815 → 11811, `window_globals` unchanged at 513.
- `i18n.js` — removed the eight keys in plan §7.5 (RU+EN), added the 17
  `interpolate.*` keys (RU+EN) and `error.annotationNotFound` (`Аннотация не
  найдена` / `Annotation not found`). RU/EN parity kept.
- `js/changelog.js` — Task 1 line under the existing `V16.1.0` entry, RU in
  `changes`, EN in `changesEn`, appended in the same order.
- `docs/agents/runs/2026-12-02-interpolation-c/implement-frontend.md` — this
  report.
- `style.css` — **not changed**. The rendered dialog needed no spacing block and
  no new rule; see Decisions for why the checkbox row is removed from the DOM
  instead of toggling `hidden`.

No other path was written. `index.html`, `tests/**` and every server file are
untouched (`git status` shows only Stage A's files plus mine).

## What changed

Acceptance bullet → change:

1. **No prompt, no id typing.** `openInterpolateDialog` no longer calls
   `showPrompt`. It reads `box.id` (the annotation id `GET /annotations`
   returns and `adoptSavedIds` fills after a save), saves first, previews that
   id, and only then builds the dialog. `interpolate.btn`,
   `interpolate.okText`, `interpolate.done`, `msg.interpolatedFrames`,
   `prompt.interpolateId.title`, `prompt.interpolateId.ok`, `msg_209ba2` and
   `msg_b47bca` are gone from RU and EN.
2. **Direction rendering.** Both directions → `<fieldset class="radio-group">`
   with a `<legend>` (`interpolate.direction`) and one `label.radio-option` per
   direction (real `<input type="radio" name="interp-direction">`, then
   `.radio-title` + `.radio-sub` with `interpolate.prevOption` /
   `interpolate.nextOption`); the checked radio carries `data-autofocus`, so
   `openModal` focuses it. One direction → a plain `.radio-sub` line, no input.
   No direction → the `reason` toast, no dialog.
3. **Overwrite.** A `label.checkbox-inline` with a real checkbox and
   `interpolate.overwrite` is rendered only while the selected direction has
   `existing > 0` (no special case, no different occupancy rule); switching to a
   direction with `existing === 0` removes the row and resets the state to
   `false`. The POST body is `{annotation_id, direction, overwrite}`.
4. **Apply outcome.** `interpolated_frames > 0` → `interpolate.result`
   (`{created}`, `{updated}`, `{skipped}`), success haptic, `ctx.refresh()`;
   otherwise `interpolate.resultZero` plus the same haptic/refresh. A
   non-null `reason` → the mapped toast and **no** haptic and **no** refresh
   (nothing was written). A thrown request → `setError(String(e.message).slice(0, 160))`
   (`api()` already translated `detail.key`).
5. **Reason → toast map** in the module: `no_video` → `interpolate.needVideo`,
   `no_animal_id` → `interpolate.needAnimalId`, `no_counterpart` →
   `interpolate.noCounterpart` (`{id}` = preview `animal_id`),
   `no_intermediate_frames` → `interpolate.noIntermediate`, `out_of_scope` →
   `interpolate.outOfScope`; an unknown code falls back to
   `interpolate.resultZero` so a raw code never reaches the status line.
6. **Tolerant of nulls.** `frame_index` / `from_frame` / `to_frame` / `prev` /
   `next` are read through `toNumber` / `toRange`; a range without both
   endpoints is treated as unavailable, a null `frame_index` is `interpolate.needVideo`
   and a null `animal_id` is `interpolate.needAnimalId`, with no dialog and no
   `null` rendered.
7. **Changelog** line is the plan's Task 1 text, verbatim, RU and EN.

## Contract consumed

From Stage A's `## Contract touched`, relied upon as given (not re-derived):

- `GET /api/projects/{project_id}/interpolate/candidates?annotation_id=<int>` —
  both parameters required; called with the selected box's annotation id.
  Response keys read: `animal_id`, `frame_index`, `prev`, `next` (each
  `{from_frame, to_frame, count, existing}` or `null`), `reason`.
- `POST /api/projects/{project_id}/interpolate` with exactly
  `{annotation_id, direction: "prev"|"next", overwrite: boolean}`; no `auto`,
  no `animal_id`, no `from_ann_id`/`to_ann_id`.
  Response keys read: `reason`, `created`, `updated`, `skipped`
  (`from_frame`/`to_frame` may be null and are deliberately not rendered — the
  result line uses counters only).
- `reason` value set `no_video` / `no_animal_id` / `out_of_scope` /
  `no_intermediate_frames` / `no_counterpart`; `reason` non-null only when both
  directions are null.
- 404 `{key: "error.annotationNotFound", fallback: "Annotation not found"}` —
  `api()` in `js/api.js` already turns `detail.key` into text, so the module
  only needs the dictionary entry, which Stage B owns and this change adds.
- "prev first, else next" is applied client-side from the preview, as the
  contract requires.

Verified against the live server code, not only the pasted contract:
`routers/images.py` (`interpolate_candidates`, `interpolate_track`,
`InterpolateIn`) and `services/interpolation_service.py` (`REASON_*`, the
preview/apply response literals).

## Evidence

Ad-hoc Node harness (no file committed: `tests/js/**` is outside my write
allow-list). The module has zero imports, so it loads straight from a data URL;
the harness fakes `document`, `showChoice` and `ctx`. Every assertion below
printed OK:

```
1 both directions: fieldset FIELDSET, 2 radios, prev checked + data-autofocus,
  no .checkbox-inline, POST body {annotation_id:812,direction:"prev",overwrite:false}
  status: interpolate.running | interpolate.result {"created":2,"updated":0,"skipped":0}
2 next.existing=2: checkbox row appears last, starts unchecked, disappears when
  switching back to existing=0
3 apply body: {"annotation_id":812,"direction":"next","overwrite":true}
  haptic: success | refresh: 1
4 single direction: no radio group, one .radio-sub, direction "next" applied
5 reason no_counterpart: 0 dialogs, status interpolate.noCounterpart {"id":5}
6 box.id null: save ran once, 0 API calls, status interpolate.noBox
7 0/0/2 apply: status interpolate.resultZero
8 frame_index null: 0 dialogs, status interpolate.needVideo
9 apply reason out_of_scope: status interpolate.outOfScope, no haptic, no refresh
10 preview throw: status-free, setError("Annotation not found"), 0 dialogs
11 box.animal_id null: interpolate.needAnimalId, no save
12 box null: interpolate.needBox
```

## Decisions

- **Direction title reuses `video.prevFrame` / `video.nextFrame`.** Plan §7.4
  asks for a `.radio-title` ("the direction name") and supplies only the option
  text keys. Inventing `interpolate.prev`/`interpolate.next` would add copy the
  owner has not approved; the two existing keys already read as "Предыдущий
  кадр"/"Следующий кадр" and are re-labelable later without touching the
  module.
- **A project guard before the request.** Plan §7.3 starts at `requireImage`,
  but the URL needs a project id. A null one reports the existing
  `toast.pickProject` key and returns, so no `/api/projects/null/...` request is
  possible.
- **The checkbox row is removed, not `hidden`.** `.checkbox-inline` sets
  `display: flex`, which outranks the UA `[hidden]` rule (the same reason
  `#dialogExtra[hidden]` and `.c-kpmap[hidden]` are restated in `style.css`).
  Toggling the node keeps `style.css` untouched exactly as plan §7.1 expects;
  the label is re-appended last so the block order is stable.
- **`resultZero` is the binary `interpolated_frames === 0` result**, not a
  separate "all skipped" state: `created + updated` mirrors
  `interpolated_frames`, so an all-skipped apply shows "Нечего
  интерполировать". An apply with a `reason` never reaches this line.
- **A `reason` on apply returns before the haptic and the refresh.** Nothing was
  written, so a `success` haptic would lie and the list cannot have changed.
  A reason-free apply always haptics and refreshes, including the zero-write
  case, exactly per §7.3 step 10.
- **`window._currentAnnIds` was left alone.** The brief allows deleting the
  trailing comment at the assignment, but the orchestrator's instruction limits
  `main.js` to "the `openInterpolateDialog` region and one import line", and the
  assignment still uses the name. The global is now unused; removing it is a
  separate cleanup in the save path, not this task.
- **No `style.css` change.** Reused `.radio-group`, `.radio-option`,
  `.radio-title`, `.radio-sub`, `.checkbox-inline`; no new id, no inline style,
  no new token.

## Self-check (preflight counters re-run)

```
rule                   now  baseline   delta     (preflight)
emoji                    0         0       0         0
inline_css             286       300     -14       286
important_css           64        64       0        64
patch_tags             265       267      -2       266  (now lower: legacy anchors elsewhere)
raw_hex_css             48        79     -31        48
cyrillic_html            0         0       0         0
window_globals         513       516      -3       513
main_js_lines        11811     12306    -495     11815  (hard max 11815 → 11811)
i18n                     0         —        —         0
```

## Skills used

- `better-accessibility` → native `<input type="radio">` inside a wrapping
  `<label>` within a `<fieldset>`/`<legend>` group (no ARIA rebuild), a real
  checkbox with its own label text and one hit target, `data-autofocus` on the
  selected radio for open-focus, the project's existing `input:focus-visible`
  ring (nothing removed), a status line instead of `role="alert"` for a
  zero-write, and no new timer or auto-dismiss.
- `impeccable` (Operate mode) → reuse the incumbent dialog, radio and checkbox
  patterns instead of a new modal world; show the numbers the user needs
  *before* committing (direction, in-between count, occupied count) and name the
  consequence of overwrite in the label; no motion added, because a dialog body
  appearing is not a change that needs explaining.

## HIG check

`docs/apple-hig-digest.md` rules that decide this change:

- **Never colour alone** → the chosen direction is a checked radio plus the
  word "Назад"/"Вперёд"; overwrite is a checkbox plus its sentence, not a tint.
- **One modal at a time, never nested, explicit close, focus returns** →
  `showChoice` reuses `#dialogModal`; Cancel is explicit, Escape and backdrop
  cancel come from `js/ui.js`, and focus returns to the inspector button that
  opened it (`openModal.__returnFocus`).
- **Never make someone wait for an animation** → no motion added; the body is
  in the dialog at open.
- **Under `prefers-reduced-motion` a complete static state** → nothing to
  reduce here; the only transition involved is the pre-existing modal open.
- **Loading finishes before it is noticed** → `interpolate.running` goes to the
  status line for 60s while the POST runs; the dialog itself is not blocked.
- **Contrast is checked, not eyeballed** → all text uses existing tokens
  (`.radio-title` `--text-primary`, `.radio-sub` `--text-secondary`); no colour
  pair was introduced. Visual audit still owes the 4.5:1 check on both themes.
- **Precision: every gesture has a keyboard equivalent** → radios by Tab +
  arrows, checkbox by Space, Enter applies, Escape cancels; no pointer-only
  affordance was added.

## Verification

- `python scripts/check_ui_rules.py` → `OK: no UI debt regression`, table above
  (`main_js_lines 11811 ≤ 11815`, `window_globals 513`).
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy
  baseline: 0)`; i18n count 0.
- `npm run typecheck:features` → clean (no output).
- `npm run test:js` → `tests 240, pass 240, fail 0` (includes
  `changelog.test.mjs` RU/EN line-count parity).
- `pytest -q tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py tests/test_shell_contract.py`
  → `135 passed`.
- `pytest -q tests/test_interpolation.py` → `25 passed` (read-only evidence that
  the contract this module consumes is the one implemented).
- `pytest -q -m "not slow and not ml"` → `1114 passed, 2 skipped` (the two
  skips are the pre-existing Windows symlink skips in `test_imports.py` and
  `test_keypoint_schema_history.py`).
- Node harness above → 12 scenarios OK.
- **Not run:** browser/visual/keyboard pass. `http://127.0.0.1:8010/api/version`
  was unreachable at the time of writing (`connection refused`), and I must not
  start or restart the server. The orchestrator runs `:8010` before the visual
  audit; acceptance 4 and 5 are therefore `Not verified` by me, with the static
  evidence below.

## Acceptance

1. Dialog with track note, direction option(s), overwrite only when
   `existing > 0`, no prompt and no id typing → **pass (static + harness)**:
   `createInterpolation` never calls `showPrompt`; the note is
   `interpolate.track`; one `checkbox-inline` gated by `existing > 0`; the eight
   old prompt/id keys are gone from `i18n.js`. Browser confirmation still owed.
2. Both → radios, one → plain `.radio-sub`, none → specific toast, no dialog →
   **pass (harness scenarios 1, 4, 5)**.
3. Apply → `interpolate.result`/`resultZero` + refresh; a `reason` → mapped
   toast; a throw → `setError` → **pass (harness 3, 7, 9, 10)**.
4. Keyboard-only flow (arrows, Space, Enter, Escape, focus return) → **not
   verified**: `:8010` down. Static: native inputs, `data-autofocus` on the
   checked radio, `showChoice` Enter handler and `js/keyboard.js` Escape path
   unchanged.
5. Light/dark, 1280/1440/1920, RU/EN, no clipped text → **not verified in the
   browser**. Static: tokens only, no fixed widths added, the longest option
   line wraps inside the 460px dialog, and `.dialog-extras` is the existing
   scorer-free flex slot.
6. `main.js` does not grow (11815 → 11811), no new `window.*`
   (`window_globals` 513), no emoji/inline style/`!important`/raw hex added,
   every counter ≤ preflight → **pass**.
7. `npm run typecheck:features` clean, `python scripts/check_i18n.py` → 0,
   `tests/test_i18n_contract.py` green → **pass**.

## Deviations from the brief

- **No regression test file.** `AGENTS.md` §7 requires one, but `tests/js/**` is
  outside this role's write allow-list (`write`/`edit` there is rejected). The
  module is written for exactly that test (all dependencies injected, zero
  imports); the harness in `## Evidence` is its proof and can be lifted into
  `tests/js/interpolation-dialog.test.mjs` verbatim. See Open questions.
- **A project-id guard** was added before the preview request (plan §7.3 step 1
  did not list it). Reason: the URL is built from `currentProjectId`; the
  existing `toast.pickProject` key reports it. No new copy.
- **Direction titles reuse `video.prevFrame`/`video.nextFrame`** instead of new
  `interpolate.*` keys (plan §7.4 names a "direction name" but §7.5 supplies no
  key for it). Reason: no unapproved copy.
- **`style.css` untouched** — as the brief hoped — because the checkbox row is
  removed from the DOM rather than toggled with `hidden`.
- Nothing else: no opportunistic refactor, no rename, no formatting sweep.

## Blocked on the other half

none — the module consumes Stage A's contract as pasted and the live routes
match it (checked in `routers/images.py` and `services/interpolation_service.py`).

## Open questions

1. **Who writes the regression test?** `tests/js/interpolation-dialog.test.mjs`
   is the right home; I cannot create it. If the orchestrator wants it in this
   run, it needs a one-line allow-list extension or a follow-up brief. Scenarios
   are listed in `## Evidence` (12 cases).
2. **Stale inspector tooltip.** `index.html` line 732 still says
   `data-tooltip="Интерполировать между двумя ключевыми кадрами"` ("interpolate
   between two key frames"), which no longer describes the flow. `index.html` is
   outside this brief, so it is unfixed; it is a one-line RU/EN copy fix in the
   next brief that touches the shell (`data-i18n-tooltip`, new keys).
3. **`error.invalidDirection`** is raised by the service for a 422 but has no
   RU/EN entry; plan §7.5 does not list it and the client cannot send a bad
   direction, so it is unreachable and was not added. Confirm it stays
   server-internal.
4. **`resultZero` for an all-skipped apply** (`created=0, updated=0,
   skipped=n`) — my reading is `interpolated_frames === 0` → "Нечего
   интерполировать". If the owner prefers "Создано: 0, обновлено: 0,
   пропущено: n" in that case, it is a one-line change in the module.

## Next-step risk

The visual and keyboard acceptance (bullets 4–5) rests on a browser pass that
`:8010` was not running for; the DOM and focus wiring are conventional and
statically checked, but merge should wait for the orchestrator's visual audit.

## Audit focus (for the visual auditor)

- `#dialogModal` is 460px with two answers: check the RU `interpolate.overwrite`
  sentence at 1280 (expect two wrapped lines inside `.checkbox-inline`) and the
  RU option line at the same width.
- The checkbox row's appearance/disappearance has no transition on purpose; make
  sure the visual audit does not read the instant layout shift as a missing
  animation.
- `data-autofocus` now sits on the radio as well as on `#dialogOk`; the intended
  order (radio first in the DOM) is what `openModal` picks. Confirm focus lands
  on the checked radio, not the button, in both themes.
