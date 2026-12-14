# implement-frontend — s1-inspector-train-project-focus (ui half)

Date: 2026-12-14. Brief: `docs/agents/runs/2026-12-14-s1-inspector-train-project-focus/brief.md`
(base `ed5b969`). Steps 1–6 executed; step 7 (tests) belongs to the `server` half.

## What changed

### `js/features/inspector-guards.js`

- `GuardWindow` typedef extended with `GuardState` (`{ boxes?: unknown }`) and
  `AppState?: GuardState` (`:17-29`).
- `hasBoxesOnImage()` (`:111-117`) — `Boolean(state && Array.isArray(state.boxes) && state.boxes.length > 0)`,
  read from `window.AppState`; `export`.
- `requireBoxesOnImage()` (`:119-135`) — no image → `report(tr('inspector.selectImage'))`;
  image without boxes → `report(tr('inspector.noBoxes'))`; both go through the existing
  `report()` (status 2500 + `haptic('warning')`); `export`.
- `hasImage` / `hasBox` / `requireImage` / `requireBox` untouched.

### `js/main.js` (11756 → 11755 lines)

- `:53` import of `inspector-guards.js` now also takes `requireBoxesOnImage`.
- `:54` one combined wiring line: `trainSizeLabels` (from `./features/train-size-labels.js`) and
  `commitOpenImageForSwitch, closeOpenImage` (from `./features/project-switch.js`).
- Guards, exactly by the matrix: `:3476` `_autoDetectBehavior` and `:3586` `_autoSkeletonPose`
  → `requireBoxesOnImage()`; `:3497` `_autoDetectBehaviorQuiet`, `:3701` `_linkFromPrev`,
  `:4135` `toggleMotionVector`, `:4334` `_handleSmartCopy`, `:8828` `auditBehaviorCurrent`
  → `requireImage()`. `requireBox()` kept in `_applyBehaviorToTargets`, `_applyAnimalIdToTargets`,
  `_assignNextAnimalId`, `_applyAllToPhoto`, `_deleteSkeleton`; `_startTracking`,
  `toggleBlurMode`, `clearBlurRegions`, `createVersionSnapshot`, `openDatasetVersionsModal`,
  `_submitForReview`, `_approveImage`, `_rejectImage`, `toggleTagChip`, `openTagCreate` and
  `js/features/interpolation.js` untouched.
- `:10922-10924` `window._validateBehavior`: own `window.currentImageId` check replaced by
  `requireImage()`, `requireBox()` dropped, project check kept (image → project, the old order).
- `:6816-6842` `_updateTrainSelects`: `famName` deleted; all five size options rewritten from
  `trainSizeLabels(fam, t)` (`:6840-6841`), unknown/`__active__` values give the prefix-less label.
- `:9097` `['isDirty', () => isDirty, null]` added to the `_defs` table — a read-only getter through
  the existing `Object.defineProperty` loop, so `window_globals` did not move (512).
- `:1381-1389` project click handler is `async` and has the brief's order: same-project return →
  `await commitOpenImageForSwitch()` → return on false → `++_selectToken` → clear `allImages`/
  `imagesList` → `currentProjectId` → `_rememberProjectId` → `closeOpenImage()` →
  `selectedForDelete.clear(); activeTagIds.clear(); sessionSeen = new Set();`. Everything after that
  (project meta, visuals, tags, images, highlight) is unchanged. No first frame is opened.

### `js/features/train-size-labels.js` (new)

- `trainFamilyLabel(family)` → `v8`→`YOLOv8`, `v11`→`YOLO11`, `v26`→`YOLO26`, otherwise `''`.
- `trainSizeLabels(family, t)` → `{n,s,m,l,x}` from `train.size.nanoFamily`,
  `.smallFamily`, `.mediumFamily`, `.largeFamily`, `.xlargeFamily`; family `''` ⇒ prefix-less label
  (`s (small)`). `// @ts-check`, full JSDoc, no imports, no state.

### `js/features/project-switch.js` (new)

- `commitOpenImageForSwitch(win = window)` (`:62-77`): no image → `true`; `win.isDirty === false` →
  `true`; else `await saveAnnotations({ silent: true })` → `true`; throw → `false`.
- `closeOpenImage(win = window, doc = document)` (`:88-111`): state, then
  `State.multiSelected.clear()`, then `#image` `src`, `.missing-image-placeholder`, then
  `_clearDebugBoxes → renderBoxes → showCanvas(false) → resetHistory → markClean →
  updateDelBoxBtn → _refreshAttrBar → renderTagChips`. No imports, no globals.

### `js/features/list-focus-follow.js` (new)

- `shouldMoveFocus(focusedRow, activeRow)` (`:34-42`): false when either is missing, false for the
  same row, otherwise `focusedRow.classList.contains('img-row')`.
- `installListFocusFollow(doc = document)` (`:53-75`): `MutationObserver` on `#imageListInner` with
  `{ subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }`; moves focus only
  when `doc.activeElement` is itself a `.img-row` and the active row differs; active row
  `tabindex="0"`, previous `tabindex="-1"`, then `focus({ preventScroll: true })`. Installed once.

### `js/features/w2a.js`

- Import of `installListFocusFollow` and the call in `boot()` directly after `installListKeyboard()`.
  `w2a/list-keyboard.js` untouched.

### `i18n.js`

- RU `inspector.noBoxes` (`:388`), EN (`:2647`): «На этом фото нет ни одной рамки» /
  "No boxes on this photo".
- RU/EN `train.size.smallFamily|mediumFamily|largeFamily|xlargeFamily` next to `train.size.nanoFamily`
  (RU `:2171-2174`, EN `:4427-4430`), values exactly as the brief's table. `train.size.nano` and
  `train.size.nanoFamily` kept.
- `setLang()` (`:4571-4573`) calls `_updateTrainSelects()` right after `_refreshAttrBar()`.

### `js/changelog.js`

- Four RU lines under «Исправления» (`:35-38`, verbatim from the brief) and four EN lines under
  `Fixes` (`:55-58`). Version, `current: true` and the icons untouched; no emoji.

## Acceptance evidence

1. **Frame-level actions.** Browser, `:8010`, project 4 / image 28 (3 boxes, nothing selected):
   `#attrVectorBtn` → status «Вектор: нет рамок с animal_id», `aria-pressed=true` then `false`;
   `#attrAuditBehBtn` → `POST /api/images/28/behavior_audit` and «Согласие: 3/3 (100.0%)»;
   `#attrValidateBehBtn` → the validation prompt opens (no request until answered). None printed
   «Сначала выдели рамку» (`t('msg_dec384')`). Static: the five handlers named in the matrix call
   `requireImage()`/`requireBoxesOnImage()` (lines above); `#attrPredictBehBtn` and
   `#attrSkeletonPoseBtn` were **not** clicked on a frame with boxes (no ML).
2. **Box-level actions unchanged.** Browser: `#attrApplyAllBtn`, `#attrDeleteSkelBtn`,
   `#animalIdNewBtn` each answered «Сначала выдели рамку» with `getSelectedIndices() === []`.
   `requireBox()` is unchanged in `inspector-guards.js`; the interpolation module is untouched.
3. **Zero-box frame.** `inspector.noBoxes` exists in both locales and is the only message
   `requireBoxesOnImage` reports for an empty frame. No zero-box frame exists in the demo data
   (project 1: 24 images / 24 annotations), and manufacturing one means deleting a demo box and
   saving — the orchestrator's call, so the branch is evidenced statically and by the contract test.
4. **Quiet pass.** `_autoDetectBehaviorQuiet` is `if (!requireImage()) return;` (`js/main.js:3497`).
5. **Training labels.** Browser, training dialog: `v8` → `YOLOv8n/s/m/l/x`, `v11` → `YOLO11…`,
   `v26` → `YOLO26…` (all five, including `l` and `x`); `__active__` → `n (nano — быстрая)`,
   `s (small)`, `m (medium)`, `l (large)`, `x (xlarge)`. After `setLang('en')` the five labels read
   `YOLOv8n (nano — fast)` … and contain no Cyrillic (asserted in the page).
6. **Project switch, open frame.** Browser, project 4 (image 28 open) → project 3: after the switch
   `State.currentImageId === null`, `#image` has no `src` attribute, `State.boxes.length === 0`,
   `selectedIndex === -1`, `multiSelected.size === 0`, `#emptyState` `display: flex`,
   `.missing-image-placeholder` count 0, `.img-row.active` count 0, counter «Сначала выберите
   изображение», new list rendered (3 rows), nothing auto-opened.
7. **Dirty frame.** `commitOpenImageForSwitch` awaits `saveAnnotations({silent: true})` before any
   state change and returns `false` on a rejection, so `closeOpenImage()` and `currentProjectId`
   are untouched; `++_selectToken` is on the clear line, before `closeOpenImage()`
   (`js/main.js:1384-1388`). Exercised with fake windows in Node (see Commands): no image → true,
   clean → true (0 saves), dirty + resolved → true (1 save with `{"silent":true}`), dirty + rejected
   → false.
8. **Focus follows the frame.** Browser, 1440×900, focus on row 29 (active) + `ArrowRight`:
   image 30 opens, `document.activeElement` is row 30, row 29 `tabindex="-1"`, the single
   `tabindex="0"` is row 30, `:focus-visible` true with an outline. Focus on a row checkbox +
   `ArrowRight`: focus stays on the checkbox. Focus on `main` + `ArrowRight`: image changes, focus
   stays on `main`, no row steals it.
9. **Ratchet.** `main_js_lines 11755` (preflight 11756, hard max 11760); every other counter at or
   below preflight (`window_globals 512`, unchanged).
10. **Contracts.** `check_i18n.py` → 0; `npm run test:js` 267/267; `npm run typecheck:features`
    clean; `tests/test_shell_contract.py::test_inspector_guards_module_is_the_single_gate` fails
    **as agreed** with exactly `['_autoDetectBehavior()', '_autoSkeletonPose()', 'toggleMotionVector()']`
    — the old policy table, which the `server` half rewrites in this same run. The other 120 tests of
    the three named files pass.
11. **Changelog.** Four RU + four EN lines in the current V16.2.0 entry, no emoji, RU only inside
    `i18n.js` / `js/changelog.js` (`check_i18n.py` = 0).
12. **Visual.** Both themes were not re-shot (the orchestrator's audit); what was checked at
    1280/1440: sidebar/rows render, the training dialog labels do not clip, the inspector counter
    reads the no-image state, console clean (0 errors, 0 warnings) over the whole session.

## Commands run

```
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

npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(no output; exit 0)

npm run test:js
ℹ tests 267
ℹ suites 0
ℹ pass 267
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0

python -m pytest -q tests/test_shell_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py
1 failed, 120 passed in 4.46s
FAILED tests/test_shell_contract.py::test_inspector_guards_module_is_the_single_gate
  AssertionError: handlers without their inspector guard:
  ['_autoDetectBehavior()', '_autoSkeletonPose()', 'toggleMotionVector()']
  (expected: the server half replaces this handler list with the guard policy table)
```

Ad-hoc Node check of the three new modules (loaded through `data:text/javascript`, source unchanged
by the test, run from `%TEMP%\opencode\s1verify`):

```
v8  {"n":"YOLOv8n (nano)","s":"YOLOv8s (small)","m":"YOLOv8m (medium)","l":"YOLOv8l (large)","x":"YOLOv8x (xlarge)"}
v11 {"n":"YOLO11n (nano)",…,"x":"YOLO11x (xlarge)"}
v26 {"n":"YOLO26n (nano)",…,"x":"YOLO26x (xlarge)"}
act {"n":"n (nano)","s":"s (small)","m":"m (medium)","l":"l (large)","x":"x (xlarge)"}
no focus false | checkbox false | same row false | other row true | no active false
no image true | clean true saveCalls 0 | dirty ok true saveCalls 1 | dirty fail false
state after {"currentImageId":null,"boxes":[],"selectedIndex":-1}
order  save({"silent":true}) > multiSelected.clear > removeAttribute(src) >
       querySelectorAll(.missing-image-placeholder) > placeholder.remove > _clearDebugBoxes >
       renderBoxes > showCanvas(false) > resetHistory > markClean > updateDelBoxBtn >
       _refreshAttrBar > renderTagChips
```

Browser: Playwright against `http://127.0.0.1:8010` only (project 4 → 3 → 4, images 28–31 opened,
read-only endpoints `behavior_audit` / `motion_vectors`, no inference, no training, no annotation
write). Console after the whole session: 2 messages, 0 errors, 0 warnings. The instance is left as
found: project 4, no open frame, 12 rows, no `.active` row, `isDirty` false.

## Contract touched

Public names the `server` half tests against:

- `js/features/inspector-guards.js`: `hasBoxesOnImage()`, `requireBoxesOnImage()` (added);
  `hasImage`, `hasBox`, `requireImage`, `requireBox` unchanged. Both new guards report through the
  existing `report()`: status (`setStatus(msg, 2500)`) + `haptic('warning')`.
- `js/features/train-size-labels.js`: `trainFamilyLabel(family): string`,
  `trainSizeLabels(family, t): {n,s,m,l,x}` where `t` is `(key, vars) => string`.
  `trainSizeLabels('__active__', t)` and `trainSizeLabels('unknown', t)` equal
  `trainSizeLabels('', t)`: `n = t('train.size.nanoFamily', {family:''})` etc., i.e. a prefix-less
  label.
- `js/features/project-switch.js`: `commitOpenImageForSwitch(win = window): Promise<boolean>`,
  `closeOpenImage(win = window, doc = document): void`. No imports in the file. The store is read as
  `win.AppState || win.State` (they are the same object, `js/main.js:863-864`), so a fake may provide
  either; `multiSelected.clear()` is reached through `win.State || win.AppState`. The `<img>` is
  cleared with `removeAttribute('src')` and the placeholder with
  `img.parentNode.querySelectorAll('.missing-image-placeholder').forEach(el => el.remove())`.
  Call order after the three state assignments:
  `multiSelected.clear → removeAttribute('src') → placeholder removal → _clearDebugBoxes →
  renderBoxes → showCanvas(false) → resetHistory → markClean → updateDelBoxBtn → _refreshAttrBar →
  renderTagChips`.
- `js/features/list-focus-follow.js`: `shouldMoveFocus(focusedRow, activeRow)` (pure; `classList`
  is the only member it reads) and `installListFocusFollow(doc = document)`. No imports.
- New read-only `window.isDirty` getter, declared in the `_defs` table (`js/main.js:9097`), not as
  `window.isDirty =`.
- i18n keys and exact values (both locales):
  - `inspector.noBoxes` — RU `На этом фото нет ни одной рамки`, EN `No boxes on this photo`
  - `train.size.smallFamily` — RU `{family}s (small)`, EN `{family}s (small)`
  - `train.size.mediumFamily` — RU `{family}m (medium)`, EN `{family}m (medium)`
  - `train.size.largeFamily` — RU `{family}l (large)`, EN `{family}l (large)`
  - `train.size.xlargeFamily` — RU `{family}x (xlarge)`, EN `{family}x (xlarge)`

## Deliberate deviations

- **`main_js_lines` is 11755, not 11756.** The plan's number is an estimate; the hard maximum is
  11760. The edits are net −1 line (`_validateBehavior` loses one guard line; `famName` and the
  five-line size block become two lines) against +2 lines for the wiring + `_defs` getter + the
  project switch, with three one-line savings from the file's own idioms: both new modules imported
  on one wiring line (`js/main.js:54`), `++_selectToken` on the same line as the list clear
  (`:1385`), and one `for (…) if (…)` line for the size options (`:6841`). No unrelated line was
  removed.
- **The store is read as `AppState || State`** in `project-switch.js` so a unit-test fake may supply
  either name; in the running app the two are the same object.
- **`msg_c9ceb0` is no longer used** by `_validateBehavior` (its own check became `requireImage()`),
  as the plan requires. The key stays in both dictionaries; nothing else referenced it.
- **No zero-box frame was manufactured** in the demo data to demonstrate acceptance 3 in the
  browser: that means deleting a demo box and saving, which is a data mutation the brief reserves
  for the orchestrator (`Environment`, «Demo data note»). The branch is covered statically and will
  be covered by the contract test.
- **`_startTracking`'s own `requireImage()`** was left exactly as it was (the old policy table also
  asserted it); nothing in the matrix asked for a change.

## Blocked on the other half

Nothing at runtime: no endpoint, schema, permission or save-contract change is needed.

The one open item is the test rewrite the brief assigns to `server`:

- `tests/test_shell_contract.py::test_inspector_guards_module_is_the_single_gate` must replace the
  `guarded` handler dictionary with the guard policy (handler → required guard, plus "no
  `requireBox(` in an image-level handler", matching the literal `requireBox()`) and add
  `hasBoxesOnImage` / `requireBoxesOnImage` to its export check. Today it fails with exactly
  `['_autoDetectBehavior()', '_autoSkeletonPose()', 'toggleMotionVector()']`, which is the intended
  new policy.
- `tests/js/train-size-labels.test.mjs`, `tests/js/project-switch.test.mjs`,
  `tests/js/list-focus-follow.test.mjs` — the semantics they must pin are listed under
  `## Contract touched` above.

## Open questions

none
