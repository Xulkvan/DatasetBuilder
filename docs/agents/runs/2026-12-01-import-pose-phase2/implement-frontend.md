# implement-frontend — import-pose-phase2 (UI half)

Run: `2026-12-01-import-pose-phase2`, branch `feat/import-pose-datasets-p2`, base `6093f9f`.
Brief: `docs/agents/runs/2026-12-01-import-pose-phase2/brief.md` (UI ownership list).

## Status

done

Frontend half of Phase 2 is implemented: `showChoice` in `js/ui.js`, the third
`#dialogExtra` button in `#dialogModal`, `js/features/import-dataset.js` (inspect →
dialog → commit), `handleImport` reduced to the thin wrapper, RU+EN keys, the
changelog line. Gates green, `main_js_lines` 11933 → 11815.

Delta (owner follow-up): the legacy file-picker import also restored DatasetBuilder
full backups, so the new flow now keeps that path — `inspect.format ===
'full_backup'` skips the schema dialog, commits with `auto`, and a commit response
carrying `is_full_backup: true` renders the old full-backup branch (success state,
plain-text `{name}` line, `loadProjects()`, project-row click + modal close after
1500 ms) instead of the dataset result.

Delta (gate correction): `tests/test_i18n_completeness.py::test_all_ru_keys_have_en`
requires every RU key in EN, so the EN side of all eleven new plural families now
carries `_few` and `_many` as well (copying the `_other` text; English
`Intl.PluralRules` never selects them). RU/EN parity is 1980 / 1980 keys.

## Files changed

- `index.html` — 2564 lines; one `<button class="btn btn-ghost" id="dialogExtra" hidden></button>` between `#dialogCancel` and `#dialogOk` (+1 line, no `style=`, no `data-i18n`).
- `js/ui.js` — 505 lines; `showChoice`, `DIALOG_BUTTON_IDS`, `_hideDialogExtra`, the `showChoice`-only Escape binding, `cancelBtn.className` reset, `#dialogExtra` hidden in `_openDialog`/`_openCustomDialog`/`_closeDialog` (+154 / −0).
- `js/features/import-dataset.js` — 701 lines (**new**); `runDatasetImport({ file, projectId, showChoice })` plus the full-backup branch and `scheduleProjectSwitch`.
- `js/main.js` — 11815 lines; thin `handleImport` + one import line (+10 / −128).
- `i18n.js` — 4311 lines; 130 new RU/EN lines (+130 / −0), including `import.fullBackup.createdText` in both locales and the full `_one/_few/_many/_other` parity for every new family.
- `js/changelog.js` — Phase 2 line appended to the existing `V16.1.0` entry in RU and EN (+2 / −0).
- `docs/agents/runs/2026-12-01-import-pose-phase2/implement-frontend.md` — this report.

`main_js_lines`: **11933 before → 11815 after** (Δ −118; hard max 11933;
`scripts/check_ui_rules.py` baseline row is 12306 and reports −491).

## What changed

1. **`showChoice` (js/ui.js)** — `showChoice({title, text, note, choices})` →
   `Promise<string|null>`. 2 choices map to `#dialogCancel` + `#dialogOk`,
   3 choices fill `#dialogExtra` as well, left to right. `#dialogTitle` via
   `textContent`; `#dialogText` is rebuilt with text nodes (`text`, `<br>`,
   `note`), `className` reset, `display` restored; `#dialogInputWrap` hidden and
   `#dialogInput` cleared; `data-autofocus` cleared on all three buttons, then
   set on the explicit `autofocus` choice, else the last non-ghost choice, else
   the last choice. Classes `btn btn-primary|btn-ghost|btn-danger`; `#dialogExtra`
   hidden for 2 choices. Reuses `_dialogResolver` / `_closeDialog` /
   `openModal('dialogModal')`, so the existing focus trap and z-index stack apply.
   No `innerHTML` with data.
2. **`#dialogExtra` hygiene** — `_openDialog`, `_openCustomDialog` and
   `_closeDialog` hide the third button and drop its `onclick`, and `_openDialog`
   resets `#dialogCancel` to `btn btn-ghost` (showChoice repaints it), so
   `showAlert`/`showConfirm`/`showPrompt` behave exactly as before a `showChoice`.
3. **Escape** — the generic keyboard map closes `#dialogModal` through
   `closeModal`, which does not resolve the pending promise (`_closeDialog` does).
   `showChoice` therefore binds a document-capture Escape handler that resolves
   `null`, and removes it in `_closeDialog`; older dialogs are untouched.
4. **`js/features/import-dataset.js`** — opens `#importModal` (indeterminate bar,
   `startOperation('import', cancelFn)`), posts `…/import/inspect` (multipart,
   `AbortController`, CSRF headers), commits with `recommended_policy` when
   `needs_confirmation === false`, otherwise asks through `showChoice` and commits
   `keep`/`replace`, or posts `…/import/inspect/cancel` on `null`. Commit polls
   `/api/import/status?project_id=` every 500 ms; the toolbar cancel aborts the
   request and posts `/api/import/cancel`. Result is rendered into `#importResult`
   with `textContent`/`<b>` nodes only (format, images, duplicates, unreadable,
   matched, boxes, keypoints imported, skipped outside the schema, schema
   created/replaced with points, backup basename, orphan keypoints, unnamed
   keypoints, known `warnings` keys, deduplicated). Success refreshes
   `loadKeypointSchema(projectId, true)` + `loadImages()` and fires
   `haptic('success')`; `finally` clears the poll, `endOperation()` and shows
   `#importCloseBtn`. Cancelled commit (`AbortError` or `409`
   `error.importCancelled`) renders `import.cancelled.text`, not an error.
5. **`handleImport` (js/main.js)** — reads `#importInput`, clears it, guards the
   missing project with `toast.pickProject`, then `runDatasetImport(...)`. The old
   ~130-line body, including its `is_full_backup` branch, is gone.
   `_importZipViaDrag` is untouched (still the legacy `auto` route).
6. **Full backup (owner delta)** — `inspect.format === 'full_backup'` sets the
   policy to `auto` and skips `showChoice` entirely (a full backup carries no
   dataset schema). A commit response with `is_full_backup === true` does not reach
   `renderResult`: the status becomes `import.fullBackup.success`, `#importResult`
   gets `import.fullBackup.createdText` with `{name}` via `textContent`,
   `haptic('success')` fires, `loadProjects()` is awaited, and 1500 ms later the
   matching `#projects` row (`data-project-id`) is clicked and `#importModal` is
   closed through `closeModal('importModal')` (bridged as `window.closeModal`).
   `loadKeypointSchema`/`loadImages` are deliberately not called on this path; the
   call returns the commit response. The timer is guarded with
   `typeof setTimeout === 'function'`; the row lookup walks `#projects` children
   instead of interpolating the server id into a CSS selector (same behaviour, no
   selector-injection surface).
7. **i18n** — every new string in RU **and** EN; RU plural families carry
   `_one/_few/_many/_other`, and EN carries the same four forms (`_few`/`_many`
   copy the `_other` text, because English `Intl.PluralRules` never selects them
   but `tests/test_i18n_completeness.py` requires RU/EN key parity); errors went
   into the same import block. `import.schema.*` (title, body, 6 count families,
   replace/keep/replace-forbidden warnings, 3 labels), `import.result.*` (keypoints,
   skippedSchema, schemaCreated, schemaReplaced, orphans families + backup),
   `import.unnamedKeypoints`, `import.warn.*` (noSchema, unnamedKeypoints,
   noMatchingKeypoints, orphans, cocoSkipped), `import.fullBackup.createdText`
   (plain text; `import.fullBackup.created` stays for the legacy drag-and-drop
   path), `error.importInspectExpired`, `error.importInspectInvalid`,
   `error.importSchemaForbidden`, `error.importInvalidPolicy`.

## Skills used

- `impeccable` — Operate mode: the decision is a protected-focus interruption, so a
  modal is right; one authored moment (no new motion added, the existing modal
  transition is reused); "controls name their action" (Оставить текущую / Заменить
  схемой датасета / Отмена) and "errors name the problem and the recovery"
  (`error.importInspectExpired` says to upload the zip again). Read
  `reference/craft-floor.md` and checked contrast/reduced-motion/states against it.
- `better-accessibility` — native `<button>`s only, Escape resolves the pending
  choice, focus trap + focus restore are the existing ones, visible labels double
  as accessible names, status colour is always paired with words (1.4.1), target
  height 36 px (2.5.8), no new motion so `prefers-reduced-motion` stays intact.

## HIG check

- **Glass is the functional layer** → no new surface; the dialog reuses the
  existing `.modal` materials. No glass on data; `#importResult` stays flat text.
- **Motion explains a change or does not happen** → nothing new animated; the
  progress bar keeps its existing width transition, which honours the existing
  reduced-motion block. The conflict dialog is a deliberate interruption, not a
  frequent interaction, so the modal's existing entrance is the only motion.
- **Contrast is checked, not eyeballed** → only existing tokens are used
  (`--warning`, `--danger`, `--success`, `.btn-*`); no new colour, no raw hex;
  `check_i18n`/`test_design_tokens` stay green.
- **Never colour alone** → the import status is a sentence (`Импорт завершён` /
  `Импорт отменён`) plus a colour; the destructive choice carries its own words.
- **Nothing auto-dismisses on a timer** → the conflict dialog waits for an answer;
  the result pane stays until the user closes the modal.
- **Every gesture has a keyboard equivalent** → Tab/Shift+Tab through the existing
  trap, Enter activates the focused button, Escape resolves `null` (cancel).
  **A destructive button is never the default**: `keep` is `btn-primary` and
  autofocused in both the 2- and 3-choice cases, because `keyboard.js` sends a
  bare Enter to `.btn-primary` (then `.btn-danger`).
- **Loading finishes before it is noticed** → indeterminate bar plus the real
  `/api/import/status` phase and percentage; the dialog never blocks on an
  animation.
- **One modal at a time, never nested** → one `#importModal`; `#dialogModal`
  stacks above it and returns focus; the inspect archive is cancelled whenever the
  dialog ends in `null`.

## Verification

```text
$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491

OK: no UI debt regression.
exit=0

$ python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
exit=0

$ python -m pytest -q tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py
.....................                                                    [100%]
21 passed in 1.46s

$ python -m pytest -q tests/test_i18n_contract.py      # re-run after the full-backup delta
....                                                    [100%]
4 passed in 1.02s

$ python -m pytest -q tests/test_i18n_completeness.py tests/test_i18n_contract.py   # after the EN parity fix
.....                                                   [100%]
5 passed in 1.07s

$ python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491

OK: no UI debt regression.

$ node .../typescript/bin/tsc -p tsconfig.features.json
(no output) exit=0

$ (Get-Content js/main.js).Count
11815
```

Extra evidence:

- Preflight vs now: `emoji 0|0`, `inline_css 286|286`, `important_css 64|64`,
  `patch_tags 266|266`, `raw_hex_css 48|48`, `cyrillic_html 0|0`,
  `window_globals 513|513`, `main_js_lines 11933|11815`.
- No new `window.*` assignment and no new inline style: `Select-String` over
  `js/features/import-dataset.js` and `js/ui.js` for
  `innerHTML|window\.[A-Za-z_$]+\s*=|!important|style="` returns only the
  pre-existing `textEl.innerHTML = ''` in `_openCustomDialog` (unchanged line).
- `node --check` on copies of `js/ui.js`, `js/main.js`, `js/changelog.js`,
  `i18n.js`, `js/i18n-format.js`, `js/features/import-dataset.js`: exit 0 for all.
- Key audit script: 0 `t()` keys missing in RU, 0 missing in EN, 0 plural
  suffixes missing for the 11 families (`import.schema.*`, `import.result.*`),
  all 5 `import.warn.*` keys present in both locales; RU/EN set difference empty
  (1980 keys each).
- No browser run: `http://127.0.0.1:8010` was down for the whole run (orchestrator
  owns it) and browser/CDP work is restricted to that instance, so acceptance 9
  is left to the orchestrator's visual audit. Everything above is static +
  contract-level.

## Acceptance

UI half of each bullet (1–8 are backend behaviour and are owned by the server
half; the frontend is what the user sees):

1. Fresh project (no keypoints) → the frontend sends the file to `inspect`, gets
   `needs_confirmation=false`, commits with `auto`, shows no dialog. **pass (code
   path)**.
2. 17-keypoint project + 22-point COCO → `needs_confirmation=true`, `showChoice`
   with `import.schema.title/body` and the current/incoming/matching/added/
   removed counts, plus the orphans count when `orphan_keypoint_count > 0`.
   **pass (code path; browser render not run)**.
3. `keep` → commit with `schema_policy="keep"`, result shows
   `import.result.keypoints_*`, `import.result.skippedSchema_*` when > 0,
   `import.result.orphans_*` when > 0. **pass (code path)**.
4. `replace` → commit with `schema_policy="replace"`, result shows
   `import.result.schemaReplaced_*`, `import.result.backup` with the basename and
   the orphan count. **pass (code path)**.
5. `cancel` (dialog `null`, Escape, backdrop or the toolbar cancel) →
   `…/import/inspect/cancel` is posted (errors ignored) and the modal shows
   `import.cancelled.text`; nothing is committed. **pass (code path)**.
6. Token errors → `404 error.importInspectInvalid`, `410
   error.importInspectExpired`, `403 error.importSchemaForbidden` are rendered as
   the status line; `413` shows the server detail (`error.zipTooLarge` with
   `{max_mb}`); anything else is `error.importFailed` + the server detail.
   **pass (code path)**.
7. Legacy Phase 1 paths → not touched by this half (`_importZipViaDrag`,
   `_runExternalImport`, the video extract flow still use their own code).
   **pass**.
8. Legacy `POST /api/projects/{id}/import` → still exists, untouched by this half.
   **pass**.
9. Browser matrix → not run here (see Verification). Static guarantees: one
   `#importModal`, `#dialogModal` stacked above it, focus trap on, Escape resolves
   the choice, Enter lands on `keep`, `#dialogExtra` hidden and its handler
   cleared before any `showAlert`/`showConfirm`/`showPrompt` (and `#dialogCancel`
   repainted as ghost). **not verified in a browser — orchestrator audit**.
10. Full backup through `#importInput` (owner delta) → `inspect.format ===
    'full_backup'` skips the dialog and commits `auto`; a response with
    `is_full_backup === true` shows `import.fullBackup.success` +
    `import.fullBackup.createdText` (plain text, `{name}` from `project_name`),
    fires the success haptic, awaits `loadProjects()`, then clicks the new
    `#projects` row and closes `#importModal` after 1500 ms, returning the response
    without touching `loadImages`/`loadKeypointSchema`. Dropped files still take
    the legacy route (`_importZipViaDrag`) and its `import.fullBackup.created`
    HTML key. **pass (code path)**.

## Deviations from the brief

1. **No direct `import … from '../api.js' | '../ui.js' | '../utils.js'` in
   `js/features/import-dataset.js`.** The strict features program
   (`tsconfig.features.json`) includes every file it reaches, and those three
   legacy modules are not type-clean: importing them turns
   `npm run typecheck:features` into ~200 errors in `api.js`/`ui.js`/`utils.js`,
   which `AGENTS.md` §9 forbids fixing and the brief requires exit 0. The module
   therefore reads `window.t`, `window.openModal`, `window.api`,
   `window.haptic`, `window.csrfHeaders` through the same typed readonly bridge
   the brief mandates for `loadImages` etc. (the `inspector-guards.js` pattern),
   keeps `plural` from `../i18n-format.js` (clean, already used by features), and
   takes `showChoice` as a dependency, which `js/main.js` passes from its existing
   `./ui.js` import. No new `window.*` assignment; `runDatasetImport` has one extra
   optional argument (`showChoice`) compared with the brief's signature.
2. **`keep` is `btn-primary` in the 3-choice case**, not `btn-ghost` as the brief
   lists. `keyboard.js` resolves a bare Enter to `.modal-actions .btn-primary`
   (and would otherwise fall through to `.btn-danger` = replace), so a ghost
   `keep` would make Enter destructive whenever focus is not on a button. `keep`
   also carries `autofocus`.
3. **`showChoice` also sets `style.display` on the three buttons** (`hidden` is
   kept in sync). `#dialogExtra` carries `hidden` in `index.html` as the brief
   requires, but `.btn { display: inline-flex }` outranks the UA `[hidden]` rule,
   so the attribute alone would leave the button on screen. No CSS was added and
   `style.css` was not touched.
4. **`showChoice` binds Escape itself** (document capture, removed in
   `_closeDialog`) because the shared keyboard map closes `#dialogModal` without
   resolving the pending promise; without it Escape would leave the import stuck
   with no close button. Other dialogs keep their current behaviour.
5. **400 handling**: the status line is `error.importFailed` ("otherwise" in the
   brief) and the result line falls back to `error.importInvalidPolicy` only when
   the server sends no detail, so a non-zip upload still shows the server's own
   message (`error.invalidZip`).
6. **Orphans body line only when `orphan_keypoint_count > 0`** — "0 keypoint
   станут невидимыми" would be noise; the family exists in both locales
   regardless.
7. **`closeModal` is reached through the bridge** (`window.closeModal`) only in the
   full-backup branch, which closes `#importModal` 1500 ms after the restore; the
   dataset path still closes the modal through its own button/backdrop.
8. **Full-backup parity restored inside the feature module** (owner follow-up): the
   `is_full_backup` branch deleted with the old `handleImport` body now lives in
   `js/features/import-dataset.js`, with the plain-text `import.fullBackup.createdText`
   key instead of the legacy HTML `import.fullBackup.created` (which stays for
   drag-and-drop). The project row is found by walking `#projects` children and
   comparing `dataset.projectId` rather than interpolating `project_id` into a CSS
   selector — same behaviour, no selector-injection surface.

## Blocked on the other half

`none`. The full-backup contract is now consumed as specified: `inspect` answers
`format: "full_backup"`, `needs_confirmation: false`, `recommended_policy: "auto"`,
`can_replace: false` and a normal token; `commit` answers
`{"status":"ok","is_full_backup":true,"project_id":…,"project_name":…}`. The server
half owns the detection; the UI only branches on those two fields.

## Open questions

`none`. Owner answers: the conflict dialog keeps its six schema counts (no
images/annotations line), and `keep` as `btn-primary` plus the injected `showChoice`
dependency are accepted as recorded above.

Standing note, not a question: `tests/**` is outside this half, so no UI regression
test was added; the new keys are covered by `tests/test_i18n_contract.py` and the
dialog/flow by the orchestrator's browser audit.

## Next-step risk

One line: the sidebar click at +1500 ms depends on the project row already being in
the DOM after `loadProjects()`, so a slow projects response would leave the user on
the old project (the modal still closes); the import itself has already succeeded.
