# audit-2 — import-pose-phase2 (Phase 2: schema-conflict UX)

- Round: 2 (re-audit of the round-1 fixes; visual audit is a separate stage)
- Branch: `feat/import-pose-datasets-p2`, base `6093f9f`, worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`
- Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
- Date: 2026-12-01. Nothing committed, nothing staged, no server started,
  restarted or stopped, no `--write-baseline`.

## Verdict

`PASS WITH NOTES` — every round-1 finding is closed and the fixes introduced no
regression. Two new, non-blocking items: one P2 (a corrupt deflate stream in an
otherwise valid zip answers 500, not the contract's 400 `error.invalidZip`) and
one P3 (the result pane prints raw counts, not the shared `Intl` formatter).
Neither fails an acceptance bullet, loses data or weakens security.

## Tree-SHA256

`sha256:f6c66f6b8036b327dfdfead813bd95cdf9cbdacee851817319f292f812ace8ec`

Recomputed at the end with
`python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`:
identical to the orchestrator's pre-audit value, so what I audited is what the
orchestrator handed me, and my run changed no product byte.

## Scope read

- `AGENTS.md`, the brief (`brief.md`, all 710 lines including the plan §6
  appendix), `audit-1.md`, `fix-1.md` (treated as claims throughout), ADR-0023,
  `docs/i18n-contract.md` rules checked against.
- Code read in full, not only the diff:
  `js/ui.js` (146-489), `js/keyboard.js` (1-80), `js/features/import-dataset.js`
  (1-699), `js/main.js` (the two direct `#dialogModal` users + `handleImport`),
  `routers/imports.py` (all 461 lines), `services/zip_import_service.py`
  (inspect block 1076-1459, the `_process_dataset_zip` policy/orphan block),
  `services/keypoint_schema_service.py::count_orphan_keypoints`,
  `services/route_permissions.py`, `app.py`, `style.css` (§`.modal` 1228-1232,
  §1299-1310), `tests/js/dialog-choice.test.mjs`,
  `tests/test_import_inspect_phase2.py` (all 23 tests), `tests/test_shell_contract.py`.
- Cross-checked callers: `openModal` focus candidate list, `trapFocus`,
  `js/i18n-format.js::plural/formatNumber`, `config.MAX_EXTRACTED_FILES` (10 000)
  / `MAX_IMPORT_BYTES` (2 GiB) / `MAX_COCO_JSON_BYTES`.
- Not verifiable by code audit: browser rendering, RU/EN paint at 1280/1440/1920,
  light/dark, real reduced-motion behaviour, actual hit-testing of the third
  button. Those belong to `visual-auditor` / the orchestrator; `:8010` serves
  `V16.0.0` (not this V16.1 worktree), so a browser pass would audit the wrong
  build and I did not start one.

## Acceptance re-check

1. Fresh project → `needs_confirmation=false`, schema created, no dialog.
   **pass** — `test_inspect_fresh_project_needs_no_confirmation` (unchanged, green);
   `import-dataset.js:609` only asks when `needs_confirmation === true`.
2. 17-point project + 22-point COCO → `true` with all counts.
   **pass (backend), not verifiable by code audit (render)** —
   `test_inspect_conflict_reports_counts` green; `buildSchemaChoice`
   (`import-dataset.js:331-383`) builds current/incoming/matching/added/removed
   plus the conditional orphan note. The painted dialog is `visual-auditor`'s.
3. `keep` → boxes only, existing keypoints untouched, skipped reported.
   **pass** — `test_commit_keep_skips_nonmatching`,
   `test_annotator_cannot_replace_but_can_keep` (403 then `keep` on the same
   token → 200, `schema_replaced false`); render path
   `import.result.skippedSchema_*` (`import-dataset.js:413-416`).
4. `replace` → 22-point schema, all points, old rows kept, backup file,
   `orphan_keypoints`, basename shown. **pass** —
   `test_commit_replace_creates_orphans_and_backup` asserts the file in
   `BACKUP_DIR`, the surviving `old_a`/`old_b` rows and the count;
   `renderResult:421-426` shows the basename only when `schema_backup` is set.
5. `cancel` → project unchanged, token and zip gone. **pass** —
   `test_cancel_deletes_temp_zip`, `test_commit_and_cancel_claim_the_token_exactly_once`.
6. Token scope/TTL/replay. **pass** — `test_commit_token_ttl_and_scope`,
   `test_cleanup_removes_expired_inspections`, `test_a_foreign_token_is_not_consumed_by_the_claim`,
   `test_claim_inspection_pops_under_the_lock`; the 23-test module is green.
7. Phase 1 imports still green. **pass** — the 16-file run below (285 passed)
   includes all eight Phase 1 files.
8. Legacy `POST /api/projects/{id}/import` still works with `auto`. **pass** —
   `test_legacy_import_still_auto` is now a real, collectable test:
   `--collect-only` → 23 collected including it, `-k legacy` → `1 passed`; it
   asserts the fresh-project create (22 points, 22 keypoints, 0 orphans) and the
   `auto`-keeps case (2 points, 0 imported, 22 skipped, schema names unchanged).
9. Browser matrix. **not verifiable by code audit** — owned by `visual-auditor`;
   the keyboard-only Enter half is now correct **by code and by test** (P1-1
   below), the rendered half still needs a browser.

Round-2 verification points:

- **P1-1 closed**: `showChoice` binds a document-capture `keydown`
  (`ui.js:211-228`), only while `#dialogModal` is open; `Enter`/`NumpadEnter` →
  `preventDefault` + `stopPropagation` + click of `pickChoiceEnterTarget(...)`
  (focused visible answer → else `data-autofocus` → else nothing). Unbound in
  `_closeDialog` (`:322`), `_openDialog` (`:270`), `_openCustomDialog` (`:461`).
  `js/keyboard.js` is untouched (absent from `git status`), so its `#dialogOk`
  branch still works for the 2-button dialogs. **pass**
- **P1-1 test is not tautological**: I copied `js/ui.js`, `js/features/`, `i18n.js`
  and the test into a scratch dir under `%TEMP%` and mutated the copy.
  (a) deleting `_bindDialogEnter();` from `showChoice` → 4 pass / 5 fail (tests
  3,4,5,6,7); (b) restoring the old rule `target = 'dialogOk'` → 6 pass / 3 fail
  (tests 3,4,5, i.e. "Enter activates the focused answer", "Enter before the
  autofocus lands still keeps", "Enter on Cancel answers null"). The clean copy is
  9/9. **pass** — the suite catches exactly the bug it was written for.
- **Button semantics**: cancel `ghost`, keep `ghost` + `autofocus: true`, replace
  `danger` (`import-dataset.js:361-375`); no `kind: 'primary'` anywhere in the
  dialog, and the test pins that. **pass**
- **Three-button layout**: `#dialogModal.has-choice .modal { max-width: 560px }`
  plus `#dialogModal .modal-actions { flex-wrap: wrap; row-gap: 8px }`
  (`style.css:1307-1308`); `.modal` keeps `max-width: 460px` (`:1231`), and
  `has-choice` is toggled only for exactly three answers (`ui.js:450`) and
  cleared on every close/open path (`:237-240`, `:269`, `:462`, `:323`).
  Two-answer dialogs therefore keep 460 px. **pass (code)**; the 1280 RU/EN
  hit-test is `not verifiable by code audit` (`visual-auditor`) — worst case the
  row wraps, it cannot clip.
- **No inline style / `!important` / raw hex added**: the `style.css` diff adds
  one comment plus three declarations (`flex-wrap`, `row-gap`, `max-width`) and
  one `[hidden]` rule; `raw_hex_css 48`, `important_css 64`, `inline_css 286`
  are all at preflight. **pass**
- **P1-2 closed**: `test_legacy_import_still_auto` is a top-level `def`
  (`tests/test_import_inspect_phase2.py:726`), collects, runs, and asserts the
  legacy route's `auto` behaviour (both branches). **pass**
- **Security P1 (entry count)**: `_extract_inspection_files:1195-1230` refuses a
  member list > 2 × `MAX_EXTRACTED_FILES` before any filesystem call, then
  increments `file_count` for **every** regular entry before any `realpath` and
  regardless of extension; the two old per-branch increments are gone.
  `test_inspect_refuses_a_junk_only_archive` (20 000 × `.bin` → 413
  `error.zipTooManyFiles`, < 5 s, `IMPORT_DIR` unchanged). **pass**
- **Security P2 (atomic claim)**: `_claim_inspection` (`routers/imports.py:259-293`)
  validates ownership inside `_INSPECTIONS_LOCK` and pops in the same critical
  section; `commit` resolves (read-only) only for the 400/403 pre-checks, then
  claims; `cancel` claims. Second request → 404 by construction; `cancel` after
  `commit` → 404, `commit` after `cancel` → 404
  (`test_commit_and_cancel_claim_the_token_exactly_once`); a foreign token is
  refused before the pop (`test_a_foreign_token_is_not_consumed_by_the_claim`).
  The 403 `replace` refusal stays before the claim, so the token survives
  (`test_annotator_cannot_replace_but_can_keep`: 403 then 200 with `keep`).
  **pass** (sequential tests + structural pop-under-lock; no threaded test, see
  Notes).
- **Retention budget**: `MAX_LIVE_INSPECTIONS_PER_USER = 2`,
  `MAX_RETAINED_INSPECTION_BYTES = 4 GiB`; `_enforce_retention` is called on
  `inspect` **before** the new entry is inserted (`:373-387`), so the incoming
  archive can never be its own victim, and an archive already claimed by a
  running commit is no longer in the store, so it cannot be evicted from under
  the import. Evicts oldest by `created_at`, sizes from `stat`
  (`test_retention_evicts_the_oldest_inspection`,
  `test_retention_evicts_by_total_bytes`). **pass**
- **Streamed byte caps**: `_copy_inspection_entry` counts the bytes it writes and
  aborts at the per-entry cap or at what is left of the total
  (`zip_import_service.py:1133-1159`, used at `:1254-1258`); the declared
  `file_size` survives only as the cheap early-out. **pass** —
  `test_inspection_copy_counts_the_bytes_it_writes` (10/11/40 bytes against
  10/10/30 caps).
- **`OSError`/`FileExistsError`/`NotADirectoryError` → 400**: every
  `makedirs`/`open` in the extractor is wrapped (`:1198-1205`, `:1216-1222`,
  `:1259-1261`); `_inspection_invalid_zip` is 400 `error.invalidZip`.
  **pass** — `test_inspect_rejects_inconsistent_entry_names`, both orders, and
  `IMPORT_DIR` gains nothing. (A corrupt *deflate stream* is a different
  exception — new P2 below.)
- **No regression**: inspect→commit, `keep`, `replace`, cancel, full backup,
  legacy import, Phase 1 — 285 targeted + 941 full green. The full-backup branch
  still ignores `schema_policy`, consumes the token and deletes the zip
  (`test_full_backup_is_delegated_to_the_backup_importer` asserts the response
  dict and the 404 replay).
- **Result pane renders the commit response only**:
  `renderResult(dom.result, result)` (`import-dataset.js:397-434`, `:660`); the
  inspect warning list is no longer passed in, `KNOWN_WARNINGS` is gone, the
  backup line is conditional on `schema_backup`, the unnamed line on
  `unnamed_keypoints === true`. **pass**
- **`orphansNote` conditional and RU-clean**: pushed only when
  `orphans > 0 && canReplace` (`import-dataset.js:351-355`); RU is «Если
  заменить схему, {n} точка/точки/точек станет/станут невидимой/невидимыми;
  старая схема будет сохранена в backup» in all four forms, no English noun
  (`i18n.js:1858-1861`, EN `:3961-3964`); the old unconditional
  `import.schema.orphans` entry is gone from the dialog. **pass**
- **ADR-0023 matches the code**: §2 documents the fifth key `format`, the
  claim-under-the-lock semantics, `exclude=token`, the 2-live/4-GiB budget and
  where it runs; §3 documents "403 is checked before the claim so the token
  survives" and the `full_backup` exemption; §8 documents the delegation.
  **pass** (one word-level nit in Notes).
- **`tests/test_shell_contract.py` comment**: carries "Owner decision 2026-12-01
  (import-pose Phase 2 brief, widened file list)" next to `PHASE6_ID_COUNT = 537`
  (`:1540-1545`), and the file is green in the 285-test run. **pass**
- **New scope justified**: `git status` shows exactly the brief's lists plus
  `style.css` and `tests/js/dialog-choice.test.mjs` (both declared widenings) and
  `tests/test_shell_contract.py` (round-1 P3-1, now annotated). `config.py`,
  `models.py`, `version.py`, `package.json`, `requirements*`, `js/keyboard.js`,
  `docs/design/**`, `docs/import-pose-datasets-plan.md`, `_MIGRATIONS` and
  `_importZipViaDrag` are untouched. `main.js` 11815, all eight ratchet counters
  at preflight, no baseline rewritten. **pass**

## Findings

`P2` — `services/zip_import_service.py:1254-1261` (with `:1330`) — a zip whose
member *content* is corrupt raises `zlib.error` (and a password-flagged member
raises `RuntimeError`), which is neither `OSError` nor `BadZipFile`, so it
escapes both handlers and the client gets an unhandled **500**, not the
contract's 400 `error.invalidZip`. The archive is malformed, not the server, so
this is the same class as the just-closed P2-3 — the fix covered the filesystem
half only. Evidence (probe against the real function, temp files only):
`clean -> OK images= 1`, `corrupt-deflate -> error status= None detail= Error -3
while decompressing data: invalid distance too far back`, i.e. a bare
`zlib.error`. Impact: the router's `except BaseException` unlinks the temp file
and re-raises, so nothing leaks and nothing is written — the user sees
`error.importFailed` instead of "invalid archive", and one traceback is logged.
A correct fix looks like widening the catch around the copy to
`except (OSError, zipfile.BadZipFile, zlib.error, RuntimeError)` →
`_inspection_invalid_zip(name)` (with `import zlib`), plus one test that steals
one compressed byte. Not a regression: the extractor is new Phase-2 code and no
round-1 finding covered member-content corruption.

`P3` — `js/features/import-dataset.js:404-410` — the result pane prints raw
counts with `String(n)` (`String(images)`, `String(duplicates)`,
`String(failed)`, `String(Number(data.matched_images) || 0)`, `String(Number(data.added_annotations) || 0)`),
while `js/i18n-format.js::formatNumber` exists and is used elsewhere
(`command-providers.js`, `confidence-threshold.js`); AGENTS.md §4.6 asks for
shared `Intl` formatters. Values are correct, only grouping is missing
(`1737` instead of `1 737` in RU), and the plural families in the same pane do
not group either, so the pane is internally consistent. Fix: use
`formatNumber(n)` for the five counts. Cosmetic; no acceptance bullet depends on
it.

Round-1 findings, all **closed**:

| Round-1 | State | Evidence |
|---|---|---|
| P1-1 Enter picked Replace | **closed** | capture handler + `pickChoiceEnterTarget`; mutation of the copy fails 5/9 (handler removed) and 3/9 (old `#dialogOk` rule); `keyboard.js` untouched |
| P1-2 legacy test not collectable | **closed** | `:726` top-level `def`, 23 collected, `-k legacy` → 1 passed, asserts both `auto` branches |
| P2-1 60 GiB of retained archives | **closed** | `_enforce_retention` 2/user + 4 GiB, called before insert; two tests |
| P2-2 caps trusted `file_size` | **closed** | `_copy_inspection_entry` counts written bytes; test with a fake stream |
| P2-3 inconsistent names → 500 | **closed** | `except OSError` → 400 `error.invalidZip`; both orders tested (member *content* still open — new P2 above) |
| P3-1 shell-contract comment | **closed** | owner decision + date at `tests/test_shell_contract.py:1540-1545` |
| P3-2 `format` key undocumented | **closed** | ADR-0023 §2 and the module docstring both name it |
| P3-3 403 keeps the token undocumented | **closed** | ADR-0023 §3, and the code checks it before the claim |
| P3-4 duplicate Escape handler | **closed** | `_bindDialogEscape`/`_dialogEscapeHandler` gone; `keyboard.js:29-34` documented as the owner |
| P3-5 no JS test for the dialog | **closed** | `tests/js/dialog-choice.test.mjs`, 9 tests, non-tautological (mutations above) |
| P3-6 environment failures | **closed (not this change)** | full suite 941 passed with `METRICS_AUTH=off`; `release-contract` fails identically at `6093f9f` (`git show 6093f9f:js/changelog.js` → `V16.1.0, current: true`, `version.py` → `V16.0.0`) |
| P3-7 direct `#dialogModal` users | **closed** | `_hideDialogExtra()` at `main.js:2115` and `:4436`, plus `#dialogModal #dialogExtra[hidden] { display: none }` in CSS; `main.js` unchanged at 11815 |

## Checks I ran

All from the worktree root, `$py = C:\...\PythonProject\.venv\Scripts\python.exe`.

```
git status --short
→ M app.py, docs/adr/README.md, i18n.js, index.html, js/changelog.js, js/main.js,
  js/ui.js, services/keypoint_schema_service.py, services/route_permissions.py,
  services/zip_import_service.py, style.css, tests/test_keypoint_schema_service.py,
  tests/test_shell_contract.py
  ?? docs/adr/0023-import-schema-conflict-ux.md,
     docs/agents/runs/2026-12-01-import-pose-phase2/, js/features/import-dataset.js,
     routers/imports.py, tests/js/dialog-choice.test.mjs, tests/test_import_inspect_phase2.py
  (no path outside the brief's lists except the three disclosed widenings:
   style.css, tests/js/dialog-choice.test.mjs, tests/test_shell_contract.py)

$py -m pytest -q --collect-only tests/test_import_inspect_phase2.py
23 tests collected in 0.86s          # includes ::test_legacy_import_still_auto
$py -m pytest -q tests/test_import_inspect_phase2.py -k legacy
1 passed, 22 deselected in 2.09s

$py -m pytest -q <16 files from the brief>
285 passed in 29.68s

$env:METRICS_AUTH='off'; $py -m pytest -q -m "not slow and not ml"
941 passed, 1 skipped in 119.44s (0:01:59)
  SKIPPED tests\test_imports.py:76: symlink not supported
→ without METRICS_AUTH=off the two .env-driven test_health failures reappear
  (P3-6, environment, not this change)

$py -m ruff check .
All checks passed!                                             exit=0

$py -m mypy app.py services/ routers/ --ignore-missing-imports | $py -m mypy_baseline filter
Found 93 errors in 14 files (checked 68 source files)
total errors: fixed 0, new 0, unresolved 93                     exit=0
→ unchanged from preflight; nothing in routers/imports.py or the touched services

$py scripts/check_ui_rules.py
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11815     12306    -491
OK: no UI debt regression.                                     exit=0
→ identical to preflight; main.js 11815

$py scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).          exit=0
$py scripts/check_agent_roster.py
agent roster: clean (8 agents, 7 subagents)                    exit=0

node C:\...\pig_dataset_builder\node_modules\typescript\bin\tsc -p tsconfig.features.json
(no output)                                                    exit=0

node --test "tests/js/*.test.mjs"
tests 192 / pass 191 / fail 1
  ✖ release-contract.test.mjs:43 "exactly one changelog entry is current and it
    is the shipped version" (actual V16.1.0, expected V16.0.0) → pre-existing at
    base 6093f9f, confirmed with `git show 6093f9f:js/changelog.js|version.py`;
    `git diff js/changelog.js` only appends the Phase 2 line
node --test "tests/js/dialog-choice.test.mjs"
tests 9 / pass 9 / fail 0

# negative control, on a copy under %TEMP% (product files untouched):
# clean copy                         → tests 9 / pass 9 / fail 0
# minus `_bindDialogEnter();`        → tests 9 / pass 4 / fail 5 (3,4,5,6,7)
# Enter target forced to '#dialogOk' → tests 9 / pass 6 / fail 3 (3,4,5)

$py scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md
sha256:f6c66f6b8036b327dfdfead813bd95cdf9cbdacee851817319f292f812ace8ec
→ identical to the pre-audit hash given by the orchestrator
```

## Notes for the owner

1. The `P2` above is the only real gap left on the new inspect surface: a damaged
   deflate stream answers 500 where the contract says 400 `error.invalidZip`.
2. Retention constants live in `routers/imports.py` (AGENTS.md §3 says
   `config.py`, but `config.py` is outside the brief's ownership); fine as
   module constants, move them if they ever become deployment knobs.
3. The conflict dialog's safe answer is `ghost` + `autofocus` even when `replace`
   is forbidden, where the brief's frontend detail said `primary` (visual P3-01);
   Enter still lands on Keep, so the outcome the brief wanted is preserved.
4. The claim's atomicity is proven sequentially plus by pop-under-lock; there is
   no threaded race test (deliberately, to keep the suite non-flaky).
5. ADR-0023 §2 says an expired token is dropped by `_resolve_inspection` — true
   for `commit`, while `cancel` drops it in `_claim_inspection`; one-word nit, no
   behaviour difference.
