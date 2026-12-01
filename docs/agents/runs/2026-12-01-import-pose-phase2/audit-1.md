# audit-1 — import-pose-phase2 (Phase 2: schema-conflict UX)

- Round: 1 (code + contract audit; visual audit is a separate, later stage)
- Branch: `feat/import-pose-datasets-p2`, base `6093f9f`
- Worktree: `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`
- Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- Date: 2026-12-01

## Verdict

`FAIL` — two P1s, both mechanical one-line fixes; everything else is green.
The backend contract, permissions, retention and the DB behaviour all hold, and
the whole suite passes; the UI's keyboard path chooses the destructive answer and
one required test does not exist.

## Tree-SHA256

`sha256:8c11767a549e83b26ff8c0368a9169bfc1d1088b17e1b0698bf261765dc58596`

Recomputed with
`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`
and identical to the orchestrator's pre-audit value. It is unchanged after my run
(re-checked after every command below).

## Scope read

- `AGENTS.md` (whole), `docs/design/DESIGN.md`, `docs/design/motion-spec.md`,
  `docs/i18n-contract.md` (checked against, not re-read line by line).
- Brief `docs/agents/runs/2026-12-01-import-pose-phase2/brief.md` in full,
  including the plan §6 appendix.
- `implement-backend.md`, `implement-frontend.md` in full — treated as claims.
- Changed code read in full, not only the diff:
  `routers/imports.py` (new, 346 lines), `services/zip_import_service.py`
  (`inspect_dataset_zip`, `_extract_inspection_files`, `_is_full_backup_archive`,
  `_current_schema_block`, `_process_dataset_zip` policy/orphan block),
  `services/keypoint_schema_service.py` (`count_orphan_keypoints`, `schema_diff`,
  `ensure_project_schema`), `services/route_permissions.py` (`_compile`, new
  rules, `can_manage_keypoint_schema`), `app.py` (imports, delegate, lifespan,
  include_router), `js/ui.js` (`showChoice`, `_hideDialogExtra`,
  `_openDialog`/`_closeDialog`), `js/features/import-dataset.js` (all 701 lines),
  `js/main.js` (`handleImport`, `closeHandlers`, the two other `#dialogModal`
  users), `js/keyboard.js` (both Enter branches), `js/api.js`, `i18n.js` (new
  block, both locales), `js/changelog.js`, `index.html`, `docs/adr/0023`, ADR
  README, tests.
- Cross-checked callers: `services/project_access.check_project_access`,
  `services/rate_limiter`, `js/i18n-format.js::plural`, `js/api.js::csrfHeaders`,
  `style.css` `.btn` / `.modal-actions` / `.btn-danger`.
- Not verifiable in this round: browser rendering, light/dark, 1280/1440/1920,
  RU/EN paint, reduced motion, real flows against a live server — the only
  instance on `:8010` answers `{"version":"V16.0.0"}` (`/api/version`), i.e. it is
  **not** this worktree (V16.1 line), so a browser pass would audit the wrong
  build. That belongs to `visual-auditor` / the orchestrator; I did not start a
  server.

## Acceptance re-check

1. Fresh project (no keypoints) → `needs_confirmation=false`, schema created
   automatically, no dialog. **pass** —
   `tests/test_import_inspect_phase2.py::test_inspect_fresh_project_needs_no_confirmation`
   asserts `needs_confirmation is False`, `recommended_policy == "auto"`,
   then commits and asserts `schema_created`, `schema_points == 22`,
   `keypoints_imported == 22`, `orphan_keypoints == 0`. UI: `policy = 'auto'`
   when `needs_confirmation === false` (`import-dataset.js:610-626`).
2. 17-keypoint project + 22-point COCO → `needs_confirmation=true`, dialog shows
   current/incoming/matching/added/removed/orphans.
   **pass (backend), not verifiable by code audit (render)** —
   `test_inspect_conflict_reports_counts` asserts the flag and every count;
   `buildSchemaChoice()` (`import-dataset.js:335-385`) builds all five counts
   plus the orphans line when `orphan_keypoint_count > 0`. The visual result is
   `visual-auditor`'s.
3. `keep` → boxes imported, only current-schema names, existing keypoints
   untouched, skipped count reported. **pass** —
   `test_commit_keep_skips_nonmatching`: `keypoints_imported == 0`,
   `keypoints_skipped_schema == 22`, `added_annotations == 1`, schema and
   keypoint names unchanged. Render path `import.result.skippedSchema_*`
   (`import-dataset.js:410-413`).
4. `replace` → 22-point schema, all points imported, old rows remain,
   backup file in `BACKUP_DIR`, `orphan_keypoints` in the response, result shows
   the basename. **pass** — `test_commit_replace_creates_orphans_and_backup`
   asserts `schema_replaced`, `schema_points == 22`, `keypoints_imported == 22`,
   `orphan_keypoints == 2`, `os.path.isfile(BACKUP_DIR/<basename>)` and that
   `old_a`/`old_b` rows still exist and are not renamed.
5. `cancel` → project unchanged, temp zip and token deleted. **pass** —
   `test_cancel_deletes_temp_zip` asserts `{"status": "cancelled"}`, the file is
   gone, the token is gone, image/annotation counts are 0 and the schema row is
   `None`; replay is 404.
6. Token: foreign project, foreign user, expired, unknown rejected; consumed
   token not replayable. **pass** — `test_commit_token_ttl_and_scope`
   (unknown/malformed 404, other project 404, other user 404, expired 410 with
   the file removed, bad policy 400, replay 404) and
   `test_cleanup_removes_expired_inspections` (TTL sweep + 24 h startup sweep).
7. Phase 1 imports still green. **pass** — the 16-file run below (276 passed)
   includes `test_import_coco_keypoints`, `test_import_yolo_pose`,
   `test_import_schema_permission`, `test_import_cancel`,
   `test_import_cancel_409`, `test_smart_import`, `test_zip_bomb`,
   `test_cvat_real`, `test_keypoint_schema_service`.
8. Legacy `POST /api/projects/{id}/import` still works with `auto`. **fail (as
   reported)** — the behaviour is asserted and passes, but the named test
   `test_legacy_import_still_auto` does not exist (P1-2).
9. Browser matrix (light/dark, 1280–1920, RU/EN, keyboard-only, reduced motion).
   **not verifiable by code audit** — owned by `visual-auditor`; and the
   keyboard-only half **fails by code** on Enter (P1-1).

Owner deltas:
- Full-backup restore through the file picker stays a restore. **pass** —
  `test_full_backup_is_delegated_to_the_backup_importer` and
  `test_annotator_replace_on_full_backup_is_not_forbidden`; `can_replace` is
  forced `false`, `needs_confirmation` `false`, commit returns
  `{"status":"ok","is_full_backup":true,"project_id":0,"project_name":"Imported Project"}`,
  the token is consumed, the zip is deleted; the UI branches on
  `inspect.format === 'full_backup'` and `result.is_full_backup === true`
  (`import-dataset.js:605-657`).
- `needs_confirmation` is `false` for an archive that carries no schema.
  **pass** — `test_inspect_schemaless_archive_skips_the_dialog_with_keypoints`
  (project with a keypoint, photo-only archive → `false`, `auto`,
  `import.warn.noSchema`, `diff.removed == DEFAULT_NAMES`);
  `zip_import_service.py:1237-1240` computes it with
  `bool(incoming_schema) and project_has_keypoints(..) and (added or removed)`.

## Findings

### P1-1 — `js/ui.js:338-352` + `js/keyboard.js:29-49` — Enter picks "Replace", not the focused/autofocused answer

`showChoice` maps three choices left-to-right onto `#dialogCancel`,
`#dialogExtra`, `#dialogOk` (`ui.js:339`), so the import dialog is
cancel → `#dialogCancel`, keep (primary, `autofocus`) → `#dialogExtra`,
replace (danger) → `#dialogOk` (`import-dataset.js:362-377`). But the *loaded*
keyboard router takes `dialogModal` before its generic modal branch and, on
Enter, unconditionally clicks `#dialogOk` whenever focus is not in an
input/textarea/select (`keyboard.js:35-46`, then `return` at line 48):

```js
if (e.code === 'Enter' || e.code === 'NumpadEnter') {
  const _tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
  if (_tag !== 'input' && _tag !== 'textarea' && _tag !== 'select') {
    e.preventDefault(); e.stopPropagation();
    const _ok = document.getElementById('dialogOk');
    _ok.click();
```

So Enter — with focus on "Keep current" (a `<button>`, `_tag === 'button'`), with
focus on "Cancel", or before the 80 ms autofocus lands — runs
`_closeDialog('replace')` and **replaces the project schema**. `Tab`+`Enter` and
`Shift+Tab`+`Enter` behave the same way; only Escape (cancel) and a mouse click
or Space behave as labelled. That fails acceptance bullet 9 (keyboard-only
Enter) and contradicts the frontend report's HIG claim ("keyboard.js sends a
bare Enter to `.btn-primary` (then `.btn-danger`)", `implement-frontend.md:136-138`)
— that claim describes `keyboard.js:150-168`, which the `dialogModal` branch
returns before ever reaching.

Why it matters: the one destructive, project-configuration-changing answer is
what the keyboard default does, while the UI says "Keep current" is focused. The
data is not lost (schema backed up, keypoints kept), but the wrong action runs.

Correct fix (smallest, inside an authorised file): intercept Enter on
`#dialogModal` in `showChoice` — a `keydown` listener on the modal element that
`preventDefault()`/`stopPropagation()`s and clicks the button that currently
holds focus (or the `data-autofocus` one), removed in `_closeDialog` alongside
the Escape handler. Equivalent and better long-term (but touches `js/keyboard.js`,
which the brief does not own, so it needs an owner delta): make the
`dialogModal` branch resolve like the `MODAL_STACK` branch at
`keyboard.js:161-166`, i.e. `.modal-actions .btn-primary` → `.btn-danger` →
`[data-autofocus]`. Add a `tests/js/*.test.mjs` case that dispatches Enter on the
autofocused button and asserts the resolved value is `keep`.

Evidence: code as quoted; `pytest -q tests/test_import_inspect_phase2.py -k legacy`
is unrelated, and no JS test covers the dialog (`tests/js/` has no
`showChoice` reference).

### P1-2 — `tests/test_import_inspect_phase2.py:723` — `test_legacy_import_still_auto` does not exist; its body is swallowed by the previous test

Line 723 is a single line, `# ----…----def test_legacy_import_still_auto(client):`
— the `def` sits inside the comment, so lines 724-752 (the whole legacy-import
test) are just a continued indented block of
`test_full_backup_is_delegated_to_the_backup_importer` (669-752). Verified:

- `python -c "ast.parse(...)"` lists 14 functions and **no**
  `test_legacy_import_still_auto`;
- `pytest -q --collect-only tests/test_import_inspect_phase2.py` → "14 tests
  collected";
- `pytest -q tests/test_import_inspect_phase2.py -k legacy` → "14 deselected".

The assertions do still run (as the tail of the full-backup test, which passes),
so acceptance 8's *behaviour* is covered; but the test named in the implementer
report (`implement-backend.md:219-221`, "**pass** (`test_legacy_import_still_auto`)")
cannot be collected or run by name, a targeted run silently collects nothing, and
a future edit to the full-backup test can delete the legacy coverage without any
test failing. The report's claim is false as written.

Fix: split line 723 into a closing `# ---…` comment line and
`def test_legacy_import_still_auto(client):` on its own line, with a blank line
between. Two lines, no behaviour change.

### P2-1 — `routers/imports.py:229-285` — no aggregate limit on retained inspected archives

`inspect` keeps every upload on disk until commit/cancel/TTL. The only throttle
is `_limiter_import` = 5 per 600 s (`services/rate_limiter.py:77`,
`fail_mode="open"`), and `MAX_IMPORT_BYTES` = 2 GiB (`config.py:167-168`). One
`annotation.write` user can therefore hold ≈30 archives × 2 GiB ≈ 60 GiB under
`IMPORT_DIR` for an hour (more with `fail_mode="open"` under churn). The brief
mandates the retention design and sets no quota, so this is a design
consequence, not a contract breach — but it is a new disk-exhaustion surface that
the legacy one-shot route did not have.

Fix: cap concurrent inspections per project (e.g. drop the caller's previous
token on a new `inspect`, which the one-shot client already assumes), and/or add a
total-byte budget for `_inspect_*.zip` in `_cleanup_inspections`; a per-user cap
needs `user_id` in the sweep, which is already stored.

### P2-2 — `services/zip_import_service.py:1200-1235` — the per-entry and total caps trust the archive's declared `file_size`

`_extract_inspection_files` skips an entry above `MAX_INSPECTION_ENTRY_BYTES`
using `member.file_size` and accumulates `total_bytes` the same way, then copies
the whole stream with `shutil.copyfileobj`. A central directory that understates
`file_size` passes both checks and is then inflated to disk in full (the
compression-ratio check only fires above 1 MiB *declared*). `_safe_extract_zip`
(85-132) has the identical weakness, so this is not a regression — but inspect is
the first importer pass that runs on an archive before anything else, and the
brief explicitly asks for "a byte cap per entry and in total".

Fix: count bytes as they are copied (`n = src.read(min(chunk, remaining))`,
abort at the cap with the existing 413 key) and use the declared size only as an
early-out.

### P2-3 — `services/zip_import_service.py:1180-1205` — a hostile/inconsistent entry name yields 500, not 400 `error.invalidZip`

`os.makedirs(os.path.dirname(target), exist_ok=True)` and `open(target, "wb")`
raise `OSError` when the archive contains `a` as a file and `a/b.json` as a
member (or a directory entry whose parent is a file). The router's
`except BaseException` (`routers/imports.py:266-269`) deletes the temp file and
re-raises, so the client gets an unhandled 500 instead of the contract's 400
`error.invalidZip` for a malformed archive.

Fix: wrap the copy/open calls in `try/except OSError` → `HTTPException(400,
{"key": "error.invalidZip", ...})`.

### P3-1 — `tests/test_shell_contract.py:1537-1543` — test edited outside the brief's file list, comment lacks the owner decision + date

`PHASE6_ID_COUNT` 536 → 537 is unavoidable once `#dialogExtra` exists (the pin
counts ids), and it is disclosed in `implement-backend.md:253-255`. But the
brief's ownership list does not include this file and the stop conditions say to
report `blocked` when a test other than the named two must be edited; AGENTS.md
also requires a contract-test change to carry "a comment naming the owner
decision and its date". The comment names plan §6.4.1 only.

Fix: add the owner decision + date to the comment (one line), and record the
authorisation in the run evidence; no code change.

### P3-2 — `routers/imports.py:271-278` — the token entry has a fifth key, `format`

Brief ("Token store and cleanup") and ADR-0023 §2 both specify
`{path, project_id, user_id, created_at}`; the code stores `format` as well (needed
for the full-backup branch). Harmless, but the ADR is now a partial description of
the state object.

Fix: add `format` to ADR-0023 §2.

### P3-3 — `routers/imports.py:316-320` — a 403 `replace` refusal does not consume the token

Owner decision 8 says a token is "consumed by `commit` and `cancel` even when the
import fails"; the code deliberately keeps it alive on the pre-flight 403 so the
same user can retry with `keep` (asserted by
`test_annotator_cannot_replace_but_can_keep`). The behaviour is sensible and
documented in the implementer report, but neither the ADR nor the brief records
the exception.

Fix: one sentence in ADR-0023 §3 ("the token survives a 403 pre-check so the same
upload can be committed with `keep`").

### P3-4 — `js/ui.js:149-176` — the Escape handler's stated rationale is wrong (duplicate of `keyboard.js:30-34`)

`js/keyboard.js:30-34` already resolves Escape for `dialogModal` with
`window._closeDialog(null)` (and `window._closeDialog` is assigned at
`main.js:9053`), which *does* resolve the pending promise. The new capture
handler works and is harmless (it runs first and resolves `null`), but the comment
and `implement-frontend.md:57-60` claim the generic map "closes `#dialogModal`
through `closeModal`, which does not resolve" — that is the `MODAL_STACK` branch
(`keyboard.js:193`), which the `dialogModal` branch returns before reaching.

Fix: correct the comment so the next reader does not "fix" the wrong branch — and
see P1-1, where the same early `return` is the actual bug.

### P3-5 — no JS-level test for the new dialog/flow

`package.json` has `test:js` (`node --test "tests/js/*.test.mjs"`) and
`tests/js/i18n-format.test.mjs` already exercises `plural()` with a fake `t`.
Nothing covers `showChoice`, the 2-vs-3-choice slot mapping, or
`runDatasetImport`'s policy choice. P1-1 would have been caught by one such test.

Fix: `tests/js/import-dataset.test.mjs` (fake `showChoice`, fake DOM via the
existing pattern) + one Enter-key assertion.

### P3-6 (environment, not this change) — two `test_health.py` failures and one node test failure are pre-existing

- The worktree's ignored `.env` sets `METRICS_AUTH=basic` with empty
  `METRICS_BASIC_USER/PASSWORD`, so `/api/metrics` answers 503 and
  `tests/test_health.py::test_metrics_endpoint_returns_prometheus_format` /
  `::test_metrics_endpoint_public` fail. With `METRICS_AUTH=off` the full suite is
  green (see Checks). `config.py:334-336`, `app.py:788`, untouched by this diff.
- `node --test "tests/js/*.test.mjs"` has one failure:
  `release-contract.test.mjs:43-49` ("changelog marks V16.1.0 current,
  version.py says V16.0.0"). `version.py`/`package.json` are V16.0.0 at base
  `6093f9f` while `js/changelog.js` already had `V16.1.0 current: true` — a Phase 1
  leftover, unchanged by this run (`git diff js/changelog.js` shows no `current:`
  change). Not in the brief's command set, so it does not block, but the release
  gate will trip on it eventually.

### P3-7 — `js/main.js:2113` / `js/main.js:4421` — the two direct `#dialogModal` users never hide `#dialogExtra`

`.btn { display: inline-flex }` (`style.css:407`) outranks the UA `[hidden]`
rule, which is why `showChoice` also sets `style.display` (correct, and the
frontend report documents it). `showBackupInfo` (~2100-2149) and
`_showSmartCopyCaseCDialog` (4415-4500) open `#dialogModal` themselves and do not
call `_hideDialogExtra()`. Today it is always already hidden and cleared, because
every `showChoice` close path goes through `_closeDialog`. It is only latent: a
force-close that bypasses `_closeDialog` (e.g. the `trainModal` branch that zeroes
`MODAL_STACK`, `keyboard.js:52-63`) would leave an empty ghost button in the
action row.

Fix (either): call `_hideDialogExtra()` from a `MutationObserver`-free hook, or
add `#dialogExtra[hidden] { display: none; }` to `style.css` (outside this brief;
needs an owner delta).

## What the implementers got right (easy to break later)

- **Fail-closed policy resolution lives in one place.**
  `zip_import_service.py:1657-1663` (`policy in ("auto","keep","replace")` else
  `auto`; `if not can_manage_schema: policy = "keep"`) is the real gate, so no
  caller can talk the importer into a rewrite. Router and importer share
  `can_manage_keypoint_schema`; `app._can_manage_keypoint_schema` is now a
  delegate, so the two cannot drift.
- **`orphan_keypoints` is measured, not guessed.** It is counted after the final
  `db.commit()` from the schema in effect (`valid_names`), with the same
  `is_deleted is False` filter as `keypoint_counts_by_name`, and the `IN` list is
  bounded by the schema, never by the table. `schema_points` keeps its "points in
  effect" meaning.
- **Token hygiene.** Server-built path, `^[0-9a-f]{32}$` before use, `realpath`
  containment on every unlink/write, scope checked before age (a foreign token
  does not leak its expiry), `exclude=token` so expired answers 410 rather than
  404, and the archive files are swept on TTL and at startup.
- **`IMPORT_CANCELS` identity.** One dict, moved to the service and bound in
  `app.py` by import, so `from app import IMPORT_CANCELS` and the legacy
  `/api/import/cancel` keep working unchanged (verified through
  `test_import_cancel*.py`).
- **Dialog hygiene.** `_closeDialog` hides `#dialogExtra` *and* clears its text
  and `onclick`; `_openDialog` re-paints `#dialogCancel`/`#dialogOk` classes. That
  is what keeps `showAlert`/`showConfirm`/`showPrompt` clean after a `showChoice`
  — easy to lose if someone "simplifies" `_closeDialog`.
- **No HTML from server data.** `renderResult` builds text nodes and `<b>` only
  (`import-dataset.js:394-436`); the full-backup name goes through `textContent`.
  No new `window.*`, no `innerHTML` with data, `main.js` shrank 118 lines.

## Checks I ran

All from the worktree root, with
`$py = C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`.

```
git status --short
→ M app.py, docs/adr/README.md, i18n.js, index.html, js/changelog.js, js/main.js,
  js/ui.js, services/keypoint_schema_service.py, services/route_permissions.py,
  services/zip_import_service.py, tests/test_keypoint_schema_service.py,
  tests/test_shell_contract.py
  ?? docs/adr/0023-import-schema-conflict-ux.md,
     docs/agents/runs/2026-12-01-import-pose-phase2/, js/features/import-dataset.js,
     routers/imports.py, tests/test_import_inspect_phase2.py
  (every path is in the brief's ownership lists except tests/test_shell_contract.py
   — P3-1; docs/design/**, models.py, version.py, package.json, requirements*,
   app.py::_MIGRATIONS and docs/import-pose-datasets-plan.md are untouched)
```

```
$py scripts/check_ui_rules.py
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491
OK: no UI debt regression.                                   exit=0
→ matches preflight exactly (emoji 0, inline 286, important 64, patch 266,
  raw_hex 48, cyrillic 0, window 513, main_js 11815 < hard max 11933)
```

```
$py scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).          exit=0
$py scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)                    exit=0
$py -m ruff check .
All checks passed!                                             exit=0
```

```
$py -m mypy app.py services/ routers/ --ignore-missing-imports
Found 93 errors in 14 files (checked 68 source files)
$py -m mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
total errors: fixed 0, new 0, unresolved 93                     exit=0
→ no error in routers/imports.py, services/zip_import_service.py,
  services/keypoint_schema_service.py, services/route_permissions.py
```

```
node C:\...\pig_dataset_builder\node_modules\typescript\bin\tsc -p tsconfig.features.json
(no output)                                                    exit=0
```

```
$py -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py
  tests/test_import_schema_permission.py tests/test_import_coco_keypoints.py
  tests/test_import_yolo_pose.py tests/test_import_cancel.py tests/test_import_cancel_409.py
  tests/test_smart_import.py tests/test_zip_bomb.py tests/test_cvat_real.py
  tests/test_i18n_contract.py tests/test_i18n_completeness.py tests/test_ui_rules.py
  tests/test_design_tokens.py tests/test_shell_contract.py tests/test_shell_release_contract.py
276 passed in 26.63s
```

```
$py -m pytest -q -m "not slow and not ml"
2 failed, 930 passed, 1 skipped in 108.51s
  FAILED tests/test_health.py::test_metrics_endpoint_returns_prometheus_format
  FAILED tests/test_health.py::test_metrics_endpoint_public   (503 == 200)

$env:METRICS_AUTH='off'; $py -m pytest -q -m "not slow and not ml"
932 passed, 1 skipped in 111.09s
→ the two failures come from the worktree's ignored .env (METRICS_AUTH=basic with
  empty credentials), see P3-6; not attributable to this diff
```

```
$py -m pytest -q --collect-only tests/test_import_inspect_phase2.py
14 tests collected
$py -m pytest -q tests/test_import_inspect_phase2.py -k "legacy"
14 deselected                                                 exit=1
→ test_legacy_import_still_auto is not collectable (P1-2)
```

```
node --test "tests/js/*.test.mjs"
1 failing: release-contract.test.mjs:43 "exactly one changelog entry is current
and it is the shipped version" (actual V16.1.0, expected V16.0.0) → P3-6,
pre-existing from Phase 1; the suite is not in the brief's command set
```

```
$py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md
sha256:8c11767a549e83b26ff8c0368a9169bfc1d1088b17e1b0698bf261765dc58596
→ identical to the orchestrator's pre-audit hash
```

## Notes for the owner

1. Fix P1-1 before any browser pass: pressing Enter in the conflict dialog
   replaces the schema even though "Keep current" is focused; the whole keyboard
   acceptance bullet is unproven until it is fixed.
2. Both P1s are two-line fixes and need re-audit of nothing else (P1-1 also wants
   one `tests/js` case).
3. The retention design keeps up to ~60 GiB of `_inspect_*.zip` per user-hour
   (P2-1); the brief allowed it, but a quota is cheap now and awkward later.
4. `main.js` went 11933 → 11815; the hard max has ~118 lines of headroom left for
   the whole V16.1 line.
5. The extra `#dialogModal` button broke no other dialog only because
   `_closeDialog` hides and clears it — keep that line if `_closeDialog` is ever
   touched.
