# implement-backend — s1-inspector-train-project-focus (server half)

Date: 2026-12-14. Brief: `docs/agents/runs/2026-12-14-s1-inspector-train-project-focus/brief.md`
(step 7, base `ed5b969` + the `ui` half already in the working tree). Tests only; no product code
was edited.

## Status

done

## Files changed

`tests/test_shell_contract.py` — `test_inspector_guards_module_is_the_single_gate` rewritten as a
guard policy table (handler → required guard) plus the negative "no `requireBox()`" half, and the
two new guards added to the export check.

`tests/js/train-size-labels.test.mjs` — new: four select values × five sizes, prefix-less
`__active__`/unknown, one dictionary lookup per size.

`tests/js/project-switch.test.mjs` — new: no frame / clean frame / dirty + resolved /
dirty + rejected, plus the fixed clear order and the resulting `State`.

`tests/js/list-focus-follow.test.mjs` — new: `shouldMoveFocus` for no focus, canvas, checkbox,
row action, same row, another row.

`docs/agents/runs/2026-12-14-s1-inspector-train-project-focus/implement-backend.md` — this report.

## What changed

### `tests/test_shell_contract.py`

- New module-level `GUARD_POLICY` (just above the test): handler → the one guard it must call.
  `requireBox()` — `_applyBehaviorToTargets`, `_applyAnimalIdToTargets`, `_assignNextAnimalId`,
  `_applyAllToPhoto`, `_deleteSkeleton`; `requireBoxesOnImage()` — `_autoDetectBehavior`,
  `_autoSkeletonPose`; `requireImage()` — `_linkFromPrev`, `_handleSmartCopy`,
  `auditBehaviorCurrent`, `toggleMotionVector`, `_autoDetectBehaviorQuiet`, `_startTracking`,
  `_validateBehavior`.
- New `IMAGE_LEVEL_GUARDS = frozenset({"requireImage()", "requireBoxesOnImage()"})` — the set of
  guards an image-level handler may use, i.e. the complement of `requireBox()` in the table.
- New helper `_handler_block(main, name)`: resolves a handler by declaration (`async function x(` /
  `function x(`) **or** by the legacy `window.x =` assignment, then cuts it with the existing
  `_function_block`. `_validateBehavior` is `window._validateBehavior = async function () {`
  (`js/main.js:10922`) and ends at `};` (`:10969`), so the assignment header is the only way to find
  it; the helper returns `""` when the header is absent, and the test asserts the block is non-empty.
- The old `guarded` dict is gone; the test now (a) asserts every policy handler exists in
  `js/main.js`, (b) asserts the required guard is inside its own block, (c) asserts the negative half
  — no image-level handler of the table contains the call literal `requireBox()`, which does not
  prefix-match `requireBoxesOnImage()`, and (d) keeps the `_startTracking` rule (an image, never a
  box: `POST /api/videos/{id}/track`) and the `_validateBehavior` rules (assignment header,
  `requireImage()`, no `requireBox()`, the project check kept, the image check ordered before the
  project check).
- Export check extended with `hasBoxesOnImage` and `requireBoxesOnImage`; added
  `'inspector.noBoxes'` to the key check and an ordering assertion inside `requireBoxesOnImage()`
  (`hasImage()` before `hasBoxesOnImage()`), mirroring the existing `requireBox()` ordering.
- Kept unchanged: `'inspector.selectImage'`, `'msg_dec384'`, `'warning'`, the `requireBox()`
  ordering assertion, the "no `window.X =` in the guards module" regex, and the
  `from './features/inspector-guards.js'` import assertion.

### `tests/js/train-size-labels.test.mjs` (new)

Loads `js/features/train-size-labels.js` through `data:text/javascript` (the `list-selection`
pattern) and drives it with its own `t`, because the module takes the lookup as a parameter. The fake
dictionary mirrors the five `train.size.*Family` keys with ASCII templates (`{family}s (small)` …),
so a label can only come from the lookup, never from a literal in the module.

- Four families × five sizes: `v8`→`YOLOv8`, `v11`→`YOLO11`, `v26`→`YOLO26`, `__active__`→`''`.
  Each case asserts `trainFamilyLabel()` and the exact `{n,s,m,l,x}` object, i.e. `l` and `x` carry
  the family too (`YOLO26l (large)`, `YOLO26x (xlarge)`) — acceptance 5's `l`/`x` half.
- `trainSizeLabels('', t)` is the reference prefix-less object (`n (nano)` … `x (xlarge)`), and
  `__active__`, `'unknown'` and `'v5'` deep-equal it with `trainFamilyLabel === ''`.
- A prefix-less label never contains `YOLO`.
- One `t` call per size, in `n,s,m,l,x` order, with the exact five key names and `{family}` — pins
  that nothing is concatenated in JS and that `train.size.nano` (the markup key) is not asked for.

### `tests/js/project-switch.test.mjs` (new)

Loads `js/features/project-switch.js` through `data:text/javascript`. One `scenario()` factory builds
a fake `window` (store on both `State` and `AppState`, `isDirty`, `saveAnnotations`, and every legacy
handle `closeOpenImage` calls) plus a fake `document` (`#image` with a `src` attribute, a
`parentNode.querySelectorAll('.missing-image-placeholder')` returning removable nodes), sharing **one
ordered call log** so the clear sequence is a single assertion.

- No frame: `true`, no call at all, `currentImageId` stays `null`.
- Clean frame (`isDirty === false`): `true`, no save, the frame stays open — the commit never closes.
- Dirty + resolved: the only call is `saveAnnotations({"silent":true})`, the answer comes after the
  save settled (a flag set inside the async save is `true` after the `await`), and the state is
  untouched (`currentImageId`, `boxes.length`, `selectedIndex`).
- Dirty + rejected: `false`, exactly one attempt, no retry, the frame and its boxes stay.
- `isDirty` deleted: the save is still attempted — only an explicit `false` short-circuits.
- `closeOpenImage`: `currentImageId === null`, `boxes === []`, `selectedIndex === -1`,
  `multiSelected.size === 0` (cleared through `State`), `src` removed from `#image`, both
  placeholders removed, and the exact order `multiSelected.clear → removeAttribute(src) →
  querySelectorAll(.missing-image-placeholder) → placeholder.remove ×2 → _clearDebugBoxes →
  renderBoxes → showCanvas(false) → resetHistory → markClean → updateDelBoxBtn → _refreshAttrBar →
  renderTagChips`.
- Missing `#image`: state is cleared anyway and nothing throws.

### `tests/js/list-focus-follow.test.mjs` (new)

Loads `js/features/list-focus-follow.js` through `data:text/javascript`; row fakes read only
`classList.contains`.

- No focus (`null`, `undefined`) and no active row → `false`.
- Focus on the canvas or another non-row element → `false` (acceptance 10: arrows from the canvas
  move nothing).
- Focus on a row checkbox → `false`; on a row action button → `false`.
- Same row → `false`; another row → `true`.
- An element without a `classList` → `false` (the module's own guard).

### Negative assertions, explicitly

The defect S1 closes is pinned twice, and a mutation check proves both halves have teeth: with
`_autoDetectBehavior`'s pre-S1 line (`requireImage() || requireBox()`) restored **in memory only**,
the positive half flags `['_autoDetectBehavior']` and the negative half flags `['_autoDetectBehavior']`.

## Contract touched

None. No endpoint, request/response field, error code, status code or DB column changed; no product
code was edited. The tests pin existing names only: `hasBoxesOnImage`, `requireBoxesOnImage`,
`requireImage`, `requireBox`, `trainFamilyLabel`, `trainSizeLabels`, `commitOpenImageForSwitch`,
`closeOpenImage`, `shouldMoveFocus`.

## Threat surface

None. Tests only; no auth, permission, IDOR, SSRF, path-traversal, XSS, key-scoping or
secrets-in-logs change.

## Skills used

none — the work was a mechanical rewrite against verified repo facts in the brief; no bug hunt, no
library question, no performance measurement.

## Verification

```
python -m pytest -q tests/test_shell_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py
121 passed in 6.16s

npm run test:js
ℹ tests 288
ℹ suites 0
ℹ pass 288
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0

npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(no output, exit 0)

python -m ruff check .
All checks passed!

python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             283       300     -17
important_css           64        64       0
patch_tags             262       267      -5
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         512       516      -4
main_js_lines        11755     12306    -551

OK: no UI debt regression.

python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

python scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)
```

`npm run test:js` moved 267 → 288: 21 new tests (7 train-size, 7 project-switch, 7 focus-follow).
The one pre-existing failure the `ui` half reported
(`test_inspector_guards_module_is_the_single_gate`, `['_autoDetectBehavior()', '_autoSkeletonPose()',
'toggleMotionVector()']`) is the test rewritten here and now passes. `main_js_lines` is unchanged at
11755, inside the 11760 hard maximum.

## Acceptance

Step 7 bullets, in the order the brief writes them:

1. **Guard policy table replaces the `guarded` dict** — pass: `GUARD_POLICY` in
   `tests/test_shell_contract.py` is handler → required guard for all fourteen handlers of the
   matrix, asserted through `_handler_block` per handler (a missing handler fails, not skips).
2. **Image-level handlers do not contain `requireBox()`** — pass: the negative list is empty today
   and non-empty after the in-memory mutation of `_autoDetectBehavior`; the match is the call
   literal `requireBox()`, so `requireBoxesOnImage()` is not matched.
3. **Exports** — pass: `hasBoxesOnImage` and `requireBoxesOnImage` are in the export loop, alongside
   the four existing guards; `'inspector.noBoxes'` and the ordering inside both guards are pinned.
4. **Existing module-level assertions kept** — pass: `'inspector.selectImage'`, `'msg_dec384'`,
   `'warning'`, the `requireBox()` ordering and the "no `window.X =`" regex are unchanged in the
   file; `_startTracking` and the `_validateBehavior` rules are still asserted.
5. **`train-size-labels.test.mjs`** — pass: 7 tests, four families × five sizes, `__active__` and
   unknown prefix-less, every label from `t`.
6. **`project-switch.test.mjs`** — pass: 7 tests, the four required scenarios plus the explicit-clean
   flag, the clear order and the resulting `State`.
7. **`list-focus-follow.test.mjs`** — pass: 7 tests, the four required `shouldMoveFocus` cases plus
   the canvas and no-`classList` cases.
8. **Tests read the real sources** — pass: all three `.mjs` files `readFile` from
   `js/features/*.js` relative to `import.meta.url`; the Python test reads through `_js(MAIN_JS)`.
9. **ASCII / no mojibake in Python** — pass: `tests/test_shell_contract.py` is ASCII-only and
   `test_no_mojibake_in_test_sources` is green inside the 121.

## Deviations from the brief

- The report uses the standing `implement-backend` heading set; the brief's list (`## Tests added or
  rewritten`, `## Commands run`) is mapped onto `## What changed` subsections and `## Verification`.
- `_applyAllToPhoto` keeps `requireImage() || requireBox()` with `requireBox()` as its policy guard,
  exactly as the matrix says; it is therefore not part of the negative half (it edits every box from
  the current panel selection, and the matrix keeps it box-level).
- Added two assertions the brief did not spell out but that the same policy implies:
  `'inspector.noBoxes'` plus the guard ordering inside `requireBoxesOnImage()`, and the
  `_validateBehavior` ordering (image check before the project check). No existing assertion was
  weakened or removed.

## Blocked on the other half

none — the `ui` half satisfies every assertion the new tests make, including the clear order, the
`appState || state` store read, the dictionary keys and the four-family labels.

## Open questions

none

## Next-step risk

The negative half only covers the fourteen handlers of the policy table: a new frame-level handler
added later without a table entry is not (yet) checked by the "no `requireBox()`" rule.
