# fix-1 — import-pose-phase2 (Phase 2: schema-conflict UX)

- Round: 1 (fix for `audit-1.md` code + `security-1.md` + `visual-audit-1.md`)
- Branch: `feat/import-pose-datasets-p2`, base `6093f9f`, worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`
- Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- Date: 2026-12-01. Nothing committed. No server started, restarted or stopped.

## Status

done

## Findings closed

### `P1` — `js/ui.js:149-241` + `js/keyboard.js:35-46` — Enter picks "Replace" by accident (code P1-1)

`showChoice` now binds a **document-capture** `keydown` listener while the choice
is pending. On `Enter`/`NumpadEnter` it `preventDefault()`s and
`stopPropagation()`s (so `js/keyboard.js`'s `dialogModal` branch, which returns
`#dialogOk` for any non-field focus, never sees the event) and clicks the answer
that actually has focus — else the one carrying `data-autofocus`, else nothing.
The listener is removed in `_closeDialog` and in every `_openDialog`/
`_openCustomDialog`, so no other dialog inherits it. `js/keyboard.js` was not
touched. The decision is exported as the pure helper
`pickChoiceEnterTarget(buttons, activeId)`.

Verified: `node --test tests/js/dialog-choice.test.mjs` → 9/9 pass. The tests
drive the real module through a fake DOM: focused Keep → `'keep'`; no focus yet
(autofocus timer not landed) → `'keep'`; focused Cancel → `null`; after the close
the capture listener is gone. **Negative control**: with `_bindDialogEnter()`
removed from `showChoice`, 5 of the then-8 tests fail (the promise never settles,
and `defaultPrevented` stays false) — the test does catch the bug.

### `P1` — `tests/test_import_inspect_phase2.py:723` — `test_legacy_import_still_auto` was glued into a comment (code P1-2)

Line 723 was `# ----…----def test_legacy_import_still_auto(client):`; the `def`
sat inside the comment, so the body belonged to the previous test and the name
never existed. Split into a closing comment line, a `def` line and a blank line;
no assertion changed.

Verified: `pytest -q --collect-only tests/test_import_inspect_phase2.py` →
`23 tests collected`, including `test_legacy_import_still_auto`;
`pytest -q tests/test_import_inspect_phase2.py -k legacy` → `1 passed`.
The whole module is now 23 tests (was 14 collected).

### `P1` (security) — `services/zip_import_service.py:1156-1265` — `inspect` counted only images and annotation files (security P1)

`_extract_inspection_files` now:

- refuses a member list larger than `2 × MAX_EXTRACTED_FILES` before the first
  filesystem call (so an archive made of directory entries cannot spin either);
- increments `file_count` for **every regular entry** before any `realpath` and
  whatever its extension, and enforces `MAX_EXTRACTED_FILES` on it — the two old
  increments (image branch, text branch) are gone, so a `.bin`-only archive is
  counted;
- applies the zip-slip containment check to every entry that reaches the disk
  (images and annotation files, plus directory entries); entries that are never
  written are counted and skipped without a syscall.

Verified: `tests/test_import_inspect_phase2.py::test_inspect_refuses_a_junk_only_archive`
posts 20 000 × `.bin` and gets `413 error.zipTooManyFiles`. Measured directly on
the service (probe, not committed): 20 000 → 413 in **0.092 s** (was `200` in
5.72 s), 100 000 → 413 in **0.421 s** (was `200` in 43.04 s). The 12 traversal
probes of the security report still answer 400
(`error.zipDangerousPath` / `error.zipAbsolutePath` / `error.zipWindowsPath`) and
no file appears outside the scratch dir.

### `P2` — `routers/imports.py:172-232` — the token was resolved, not claimed (security P2)

New `_claim_inspection(project_id, token, user)` validates ownership **inside the
lock** and pops the entry in the same critical section. `commit` and `cancel` now
claim instead of reading, and their `finally`/tail unlinks the archive by path
(the token is already gone). A second request on the same token gets 404
`error.importInspectInvalid` by construction, and `cancel` can no longer unlink an
archive a running commit is reading. A foreign token is refused *before* the pop,
so a guessed token cannot burn the owner's upload.

Verified:
`::test_commit_and_cancel_claim_the_token_exactly_once` (cancel → commit 404;
commit 200 → cancel 404), `::test_claim_inspection_pops_under_the_lock`,
`::test_a_foreign_token_is_not_consumed_by_the_claim`, and the existing
`::test_commit_token_ttl_and_scope` / `::test_cancel_deletes_temp_zip`.

### `P2` — `routers/imports.py:56-77, 137-176, 380` — no aggregate retention budget (code P2-1 + security P2)

Added `MAX_LIVE_INSPECTIONS_PER_USER = 2` and
`MAX_RETAINED_INSPECTION_BYTES = 4 GiB` (constants in the router, no config
change) and `_enforce_retention(user_id, incoming_bytes)`, called on `inspect`
**before** the new entry is inserted. It evicts the oldest inspections (by
`created_at`, sizes from `stat` on the files) until the caller has fewer than two
live archives and the store plus the incoming file fits 4 GiB. Evicted archives
are unlinked; the client already treats a lost token as "upload again".

Verified: `::test_retention_evicts_the_oldest_inspection` (three inspects → first
token and file gone, two remain) and `::test_retention_evicts_by_total_bytes`
(byte budget monkeypatched to one archive size → the older one is evicted).

### `P2` — `services/zip_import_service.py:1133-1153` — the byte caps trusted the declared `file_size` (code P2-2)

`_copy_inspection_entry` stream-copies each annotation entry with an actual-byte
counter and aborts with `413 error.zipTooLarge` when the real bytes exceed the
per-entry cap or what is left of the total cap; the declared size is only the
cheap early-out (a *declared* oversize entry is still skipped with a log line, as
before). Note on the finding's stated impact: the exploit it describes ("a
central directory that understates `file_size` is inflated to disk in full") does
not reproduce on CPython — `zipfile.ZipExtFile` stops at `zinfo.file_size` and
never yields more — so this is defence in depth rather than a live hole. Applied
as instructed.

Verified: `::test_inspection_copy_counts_the_bytes_it_writes` (10 bytes copied,
11 bytes against a 10-byte entry cap → 413 `error.zipTooLarge`, 40 bytes against
30 total → 413).

### `P2` — `services/zip_import_service.py:1120-1131` — inconsistent entry names gave 500, not 400 (code P2-3 + security P3)

Every `makedirs`/`open` in the inspection extractor is wrapped: an `OSError`
(a file where a directory is needed, or the reverse) becomes
`400 error.invalidZip` instead of an unhandled 500.

Verified: `::test_inspect_rejects_inconsistent_entry_names` — both orders
(`photos/a.jpg` + `photos/a.jpg/ann.json`, and the reverse) answer 400
`error.invalidZip`, and `IMPORT_DIR` gains no file.

### `P2` — `js/features/import-dataset.js:387-436` — the result pane replayed inspect warnings (visual P2-01)

`renderResult(host, data)` renders the **commit response only**: the inspect
warning list is no longer passed in and `KNOWN_WARNINGS` is gone. The backup line
is still conditional on a non-null `schema_backup`, the unnamed-keypoints line
requires `unnamed_keypoints === true`, so "no name matches" no longer follows a
just-created schema and "saved to backup" no longer follows a `keep`.

Verified: `node --test tests/js/dialog-choice.test.mjs` asserts the source has no
`KNOWN_WARNINGS` and calls `renderResult(dom.result, result)`; the visual re-audit
is the render check (see "New risk introduced").

### `P2` — `js/features/import-dataset.js:345-360` — the backup sentence appeared for Keep (visual P2-02)

`buildSchemaChoice` no longer pushes `import.warn.orphans` into the notes. The
orphan fact (and the backup promise) moved into the new plural family
`import.schema.orphansNote` — «Если заменить схему, {n} точки станут невидимыми;
старая схема будет сохранена в backup» — shown only when
`orphan_keypoint_count > 0 && can_replace`. The unconditional orphan entry in the
counts line is dropped (it duplicated the note and was the same lie in shorter
form).

Verified: `node --test tests/js/dialog-choice.test.mjs` (source assertions:
`plural('import.schema.orphans'` is gone, `plural('import.schema.orphansNote'`
is present); `pytest tests/test_i18n_contract.py` (`_one/_few/_many/_other` in
RU and EN, no EN-only keys).

### `P1` (visual) — `style.css:1299-1312` + `js/ui.js:showChoice` — three buttons did not fit at 1280 (visual P1-01)

`showChoice` toggles `has-choice` on `#dialogModal` for three answers and removes
it in `_closeDialog`/`_openDialog`/`_openCustomDialog`; `style.css` adds
`#dialogModal.has-choice .modal { max-width: 560px; }` and
`#dialogModal .modal-actions { flex-wrap: wrap; row-gap: 8px; }` as the safety
net. Layout only: no colour, no `!important`, no raw hex, dark theme unaffected.
The RU row needs ~487 px and gets a 512 px content box (560 − 2 × 24).

Verified: `node --test tests/js/dialog-choice.test.mjs` pins the class toggle
(three answers → `has-choice`, two → not, cleared on close). The rendered check
(RU/EN × 1280/1440/1920 × light/dark) belongs to the visual re-audit — I did not
start or restart `:8010`.

### `P3` — `js/features/import-dataset.js:362-377` — Keep was the primary button (visual P3-01 + P1-1 safety)

The conflict dialog now has **no primary answer**: `cancel` ghost, `keep` ghost
with `autofocus: true`, `replace` danger (and with `can_replace === false`,
cancel + keep, both ghost, keep autofocused). Enter therefore keeps the schema;
the destructive answer is the only coloured one.

Verified: `node --test tests/js/dialog-choice.test.mjs` (`kind: 'primary'` is
absent from `buildSchemaChoice`, keep is `ghost` + autofocus, replace is
`danger`).

### `P3` — `js/ui.js:149-176` — duplicate Escape capture handler with a wrong comment (code P3-4)

Deleted `_dialogEscapeHandler`, `_bindDialogEscape` and `_unbindDialogEscape`
(and the comment claiming `closeModal` would not resolve the promise).
`js/keyboard.js:29-34` already answers Escape for `dialogModal` with
`window._closeDialog(null)` (bound at `js/main.js:9053`), which resolves the
pending promise. The Enter comment now states that plainly.

Verified: `grep _bindDialogEscape|_unbindDialogEscape|_dialogEscapeHandler js/ui.js`
→ no match; `node --test tests/js/dialog-choice.test.mjs` (the dialog still
resolves on a cancel click and on `_closeDialog`); the visual audit's Escape pass
is re-run in the next round.

### `P3` — `js/ui.js:showChoice/_openDialog/_openCustomDialog` — a locale switch rewrote the dialog title (visual P3-02)

Each of the three entry points now removes `data-i18n` from `#dialogTitle` when it
sets a runtime title; the static attribute in `index.html` stays as the first-paint
fallback and nothing is restored on close.

Verified: `node --test tests/js/dialog-choice.test.mjs` — the title keeps the
runtime text and loses the attribute; every other dialog still sets its own title
through the same code path.

### `P3` — `tests/test_shell_contract.py:1540-1545` — the id-pin comment lacked the owner decision (code P3-1)

Added "Owner decision 2026-12-01 (import-pose Phase 2 brief, widened file list)"
next to `PHASE6_ID_COUNT = 537`; no code change. `pytest tests/test_shell_contract.py`
green. (This file is edited under the same round's authorisation that widened the
file list to `style.css` and `tests/js/dialog-choice.test.mjs`; the pin itself was
already raised by the previous round and is unchanged here.)

### `P3` — `docs/adr/0023-import-schema-conflict-ux.md` — the ADR did not describe the state object (code P3-2/P3-3)

§2 now documents the fifth key `format`, the claim semantics
(`_claim_inspection` pops under the lock; `_resolve_inspection` is read-only and
only pre-checks), the retention budget (2 live archives per user, 4 GiB, oldest
evicted on insert) and why the token survives an eviction; §3 documents the rule
that a 403 `replace` refusal leaves the token usable (claim **after** the
permission checks) and the full-backup exemption; the consequences bullet now
states the retention bounds.

### `P3` — `js/main.js:2113, 4421` — the two direct `#dialogModal` users never hid `#dialogExtra` (code P3-7)

`showBackupResult` and `_showSmartCopyCaseCDialog` now call `_hideDialogExtra()`
(exported from `js/ui.js` for exactly this) before painting their own buttons.
Both call sites are line-neutral — no growth in `js/main.js`. `style.css` also
honours the attribute explicitly
(`#dialogModal #dialogExtra[hidden] { display: none; }`), because
`.btn { display: inline-flex }` outranks the UA rule.

Verified: `python scripts/check_ui_rules.py` → `main_js_lines 11815` (unchanged);
`node --test tests/js/dialog-choice.test.mjs` (the two-answer case keeps
`#dialogExtra` hidden).

### `P3` — no JS test for the dialog (code P3-5)

New `tests/js/dialog-choice.test.mjs` (authorised widening): 9 tests over the pure
helper, the real document-capture handler, the class toggle, the title/i18n
detachment and the source contract of `buildSchemaChoice`/`renderResult`.

Verified: `node --test tests/js/dialog-choice.test.mjs` → 9 passed, 0 failed.

### `P3` — `i18n.js` — RU orphan copy contained the English noun (visual P3-04)

`import.schema.orphans_*` is rewritten as «{n} точка/точки/точек станет/станут
невидимой/невидимыми» and the new `import.schema.orphansNote_*` family carries no
English noun either.

Verified: `node --test tests/js/dialog-choice.test.mjs` ("the Russian orphan note
carries no English noun", 4 RU forms, no `keypoint`); `python scripts/check_i18n.py`
→ 0.

## Findings rejected

None rejected. Two findings are **accepted, not fixed**, by owner decision:

- `accepted` — `routers/imports.py:309` (security P3) — a full-backup restore stays
  reachable at `annotation.write`. Pre-existing parity with the legacy
  `app.py:2144-2160` route, pinned as intended by
  `::test_annotator_replace_on_full_backup_is_not_forbidden`, and the owner asked
  for backward compatibility. Changing it would need a new permission decision
  (ADR), not a fix.
- `accepted` — `style.css` focus ring measures 1.6 px (visual P3-03). Pre-existing
  design-system value (`--focus-ring`), untouched by this change and not
  introduced by Phase 2; changing it is a design-system decision.
- `accepted` — duplicate image rows on re-import of the same pose archive
  (visual P3-05). Phase 1 owner decision: pHash dedupe is disabled for pose
  archives because the letterboxed pHash is degenerate (ADR-0022, Phase 1 delta);
  a same-name collision policy is not this brief's to invent.
- `accepted` — `tests/test_health.py` (2 failures) and the `release-contract`
  node test (P3-6). Environment, not this change: the worktree's ignored `.env`
  sets `METRICS_AUTH=basic` with empty credentials (503 from `/api/metrics`), and
  `js/changelog.js` already had `V16.1.0 current: true` at base `6093f9f` while
  `version.py` is `V16.0.0` (no version bump in this brief). The full suite is
  green with `METRICS_AUTH=off` (941 passed, 1 skipped); the node failure is
  unchanged by this round (`git diff js/changelog.js` has no `current:` change).

## Files changed

`js/ui.js` — Enter capture handler + `pickChoiceEnterTarget`, Escape duplicate removed, `has-choice` toggle, runtime title detaches `data-i18n`, `_hideDialogExtra` exported.
`js/features/import-dataset.js` — no primary answer, keep ghost+autofocus, conditional `orphansNote`, result pane renders the commit response only.
`js/main.js` — two direct `#dialogModal` users clear `#dialogExtra` (line-neutral).
`style.css` — widened three-answer dialog, wrapping action row, `[hidden]` honoured for `#dialogExtra` (layout only).
`i18n.js` — new `import.schema.orphansNote_one/_few/_many/_other` (RU + EN), RU `import.schema.orphans_*` de-Anglicised.
`routers/imports.py` — retention constants + `_enforce_retention`, atomic `_claim_inspection`, 403-before-claim, updated module docstring.
`services/zip_import_service.py` — bounded entry count, stream byte caps, `OSError` → 400 `error.invalidZip`.
`docs/adr/0023-import-schema-conflict-ux.md` — `format` key, claim semantics, retention budget, 403-keeps-token rule.
`tests/test_shell_contract.py` — owner decision + date on the `PHASE6_ID_COUNT` pin (comment only).
`tests/test_import_inspect_phase2.py` — `test_legacy_import_still_auto` split out; 9 new tests (junk archive, byte counter, inconsistent names, claim/one-shot, retention ×2, foreign token).
`tests/js/dialog-choice.test.mjs` — new (authorised widening).

Authorised widenings used: `style.css`, `tests/js/dialog-choice.test.mjs`. Nothing
else left the brief's ownership.

## Verification

```
$py -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py tests/test_shell_contract.py tests/test_shell_release_contract.py
195 passed in 6.79s

$py -m pytest -q --collect-only tests/test_import_inspect_phase2.py
23 tests collected in 0.79s        # includes ::test_legacy_import_still_auto
$py -m pytest -q tests/test_import_inspect_phase2.py -k legacy
1 passed, 22 deselected in 1.70s

$py -m pytest -q -m "not slow and not ml"
2 failed, 939 passed, 1 skipped in 98.06s (0:01:38)
  FAILED tests/test_health.py::test_metrics_endpoint_returns_prometheus_format
  FAILED tests/test_health.py::test_metrics_endpoint_public   # .env METRICS_AUTH=basic, pre-existing (P3-6)

$env:METRICS_AUTH='off'; $py -m pytest -q -m "not slow and not ml"
941 passed, 1 skipped in 98.50s (0:01:38)

$py -m ruff check .
All checks passed!

$py -m mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
Found 93 errors in 14 files (checked 68 source files)
total errors: fixed 0, new 0, unresolved 93
  (the brief's `mypy_baseline` is not on PATH in this shell; the venv's
   `mypy-baseline.exe` was used — same matcher, same result as audit-1)

$py scripts/check_ui_rules.py
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491
OK: no UI debt regression.

$py scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

$py scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)

node C:\...\pig_dataset_builder\node_modules\typescript\bin\tsc -p tsconfig.features.json
(no output)                        exit=0

node --test "tests/js/*.test.mjs"
192 tests / 191 pass / 1 fail
  ✖ release-contract.test.mjs:43 "exactly one changelog entry is current and it
    is the shipped version" (actual V16.1.0, expected V16.0.0) — pre-existing
    Phase 1 leftover, P3-6 accepted; unchanged by this round

node --test "tests/js/dialog-choice.test.mjs"
9 tests / 9 pass / 0 fail
```

`main_js_lines` = **11815**, unchanged from the pre-fix value (≤ 11 933). No
`--write-baseline` was run.

## New risk introduced

The P1-01 layout fix is verified by construction and by a class-toggle test, but
the rendered three-button row at 1280/1440/1920 in RU/EN has not been seen in a
browser by me (the orchestrator owns `:8010` and the visual re-audit) — if the
560 px panel were still too narrow, `flex-wrap` turns the overflow into a second
action row rather than a clipped label.
