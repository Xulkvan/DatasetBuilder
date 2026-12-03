# Journal — import-pose-phase2

- **Task:** Phase 2 of `docs/import-pose-datasets-plan.md` — schema-conflict UX for
  COCO/YOLO-pose import (inspect → dialog keep/replace/cancel → commit).
- **Class:** planned (`docs/import-pose-datasets-plan.md` §Phase 2).
- **Base commit:** `6093f9f` (`V16-Beta`), worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`,
  branch `feat/import-pose-datasets-p2`.
- **Interpreter:** `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`
  (Python 3.13.1). Node 24.21.0; `tsc` from the main repo's `node_modules`
  (the worktree has no `node_modules`).
- **Split:** parallel (server and ui paths disjoint, the whole cross-layer
  contract is written in the brief).
- **Audit plan:** code + visual + security (upload, zip, token, new routes).

## Preflight (orchestrator, worktree, 2026-12-01)

```
$ git status --short
(clean)

$ git log --oneline -1
6093f9f docs: add pose-import Phase 1 run evidence

$ python scripts/check_ui_rules.py
emoji 0/0/0 | inline_css 286/300/-14 | important_css 64/64/0
patch_tags 266/267/-1 | raw_hex_css 48/79/-31 | cyrillic_html 0/0/0
window_globals 513/516/-3 | main_js_lines 11933/12306/-373

$ python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).

$ powershell -File scripts/demo_instance.ps1 -Status
demo :8010 is down
```

Hard maximum for `main_js_lines`: **11 933** (may not grow).

## Owner decisions

1. **`auto` keeps Phase 1/ADR-0022 semantics** (owner answer, option A): when the
   project already has keypoints, `auto` never changes the schema. The conflict
   is always resolved in the dialog; `replace` only on an explicit choice.
2. Phase 1 is not reworked; Phase 3 is out of scope.
3. A cross-layer contract (endpoints, response fields, error codes, i18n keys) is
   fixed in the brief; the halves do not invent their own.

## Steps

| # | Step | Agent | Session | Status |
|---|------|-------|---------|--------|
| 1 | Brief | orchestrator | — | done |
| 2 | Backend implement | backend-implementer | `ses_dcd60bb71ffeXxH77ZUmjbkl8X` | done |
| 3 | Frontend implement | frontend-implementer | `ses_dcd60bb6dffeI561zciqaihO1T` | done |
| 3a | Delta: full-backup path (owner) | both | same sessions | done |
| 3b | Gate fix: EN plural parity (my brief was wrong) | frontend | same session | done |
| 3c | Gate fix: `PHASE6_ID_COUNT` 537, schema-less `needs_confirmation` | backend | same session | done |
| 4 | Code audit | code-auditor | `ses_dcd37cc00ffe34F11cMufWFH5I` | FAIL: 2 P1, 3 P2, 7 P3 |
| 5 | Security audit | security-auditor | `ses_dcd37cbfcffe3wTxenv8WK8mfJ` | FAIL: 1 P1, 2 P2, 2 P3 |
| 6 | Visual audit | visual-auditor | `ses_dcd37cbf7ffeO0FKwKKm8fpw2C` | FAIL: 1 P1, 2 P2, 5 P3 |
| 7 | Fix round 1 | fixer | `ses_dcd2465bbffeDeIEL4rHsPPM1z` | done: 18 closed, 0 rejected, 4 accepted |
| 7a | Audit round 2 | code / security / visual | `ses_dcd06a21dffemdr1kHZwsmDqvV`, `ses_dcd06a21bffeY2Azsirzta60YX`, `ses_dcd06a218ffefxVa9XJSCrKIU8` | code PASS WITH NOTES, security FAIL (1 P1), visual PASS WITH NOTES |
| 7b | Fix round 2 (backend only) | fixer | `ses_dccef240fffe24xaqKeK3dfTj2` | done: 7 closed, 0 rejected, 3 accepted |
| 7c | Audit round 3 | code / security | `ses_dccdde18bffeUw5OQJCOkX4X4l`, `ses_dccdde18affezSMPe04JZy93H5` | code PASS WITH NOTES, security FAIL (1 new P1) |
| 8 | Gate + tree hash + commit | orchestrator | — | done: `bbfc417` (implementation), `695cae8` (evidence) |

## Audit verdicts (round 1)

- **Code** (`audit-1.md`): Enter in `#dialogModal` clicks `#dialogOk` (Replace) from
  `keyboard.js:29-49`; `test_legacy_import_still_auto` is glued into a comment and
  never collected. P2: no aggregate cap on retained archives, declared
  `file_size` trusted, `OSError` → 500. Everything else green (932 passed, 1
  skipped, counters at preflight).
- **Security** (`security-1.md`): inspect does not count non-annotation entries
  toward the file cap (100 k `.bin` → 43 s of a blocked worker). P2: token
  resolved but not claimed atomically (concurrent commit, cancel during commit);
  no aggregate retention budget. P3: inconsistent entry names → 500; full-backup
  restore at `annotation.write` (legacy parity). No P0, no traversal, no IDOR.
- **Visual** (`visual-audit-1.md`): the three-button row does not fit the 460px
  modal at 1280 (Cancel clipped, not hit-testable). P2: the result pane replays
  inspect warnings that contradict the outcome; the backup sentence appears in a
  Keep dialog. Vision probe `KILO-3` ok; keyboard/focus/reduced-motion/console
  pass except the Enter routing above.

Fix round 1 scope: all P1/P2 above + the cheap P3s (redundant Escape handler,
button semantics, locale-switch title, ADR wording, shell-contract comment);
accepted with evidence: full-backup permission parity, 1.6px focus ring,
duplicate image rows on pose re-import.

## Fix round 1 result

18 closed, 0 rejected, 4 accepted. Authorised widening: `style.css` (+12 lines:
`has-choice` panel width, action-row wrap, `[hidden]` honoured for
`#dialogExtra`) and `tests/js/dialog-choice.test.mjs` (9 cases for the pure
Enter-target helper). `main_js_lines` 11 815. Tree after the fix:
`sha256:f6c66f6b8036b327dfdfead813bd95cdf9cbdacee851817319f292f812ace8ec`.

Known environment facts at the gate: the worktree `.env` is a `run.py` artifact
of the demo instance (`METRICS_AUTH=basic`, empty credentials) — the full suite
runs with `METRICS_AUTH=off` or after removing `.env` (same deviation as Phase
1). `tests/js/release-contract.test.mjs` fails at base too: the changelog marks
`V16.1.0` current while `version.py`/`package.json` stay `V16.0.0` (Phase 1
owner decision, audit-1 P2-2); not a Phase 2 regression.

## Round 2

- **Code** (`audit-2.md`): PASS WITH NOTES, 0 P0/P1. All round-1 findings closed and
  proven (the Enter test fails 5/9 without the handler). New P2: corrupt deflate →
  `zlib.error` → 500 instead of 400; P3: counts without `formatNumber`.
- **Security** (`security-2.md`): FAIL, 1 P1. Directory entries are still unbounded
  (20 k → 25 s, depth-4 → 119 s). P2: placeholder flood (10 k zero-byte `.jpg` →
  15 s). P3: cross-user eviction, check-then-insert race, `../evil.bin` → 200 at
  inspect, `OSError` → 400 without a log. Claim/budget/real-byte caps/400 closed.
- **Visual** (`visual-audit-2.md`): PASS WITH NOTES, 0 P0/P1. Cancel fits and is
  hit-testable at 1280/1440/1920 × RU/EN × light/dark; result pane and copy fixed;
  Enter → Keep; Escape/Cancel clean; reduced motion; existing dialogs back to
  460 px. P3: live-locale repaint of two runtime strings, 1.6 px ring, wording.

UI bytes at the visual verdict (SHA-256, must stay identical through fix round 2 so
the verdict still applies):

```
index.html                      6f9c5918f6cfa1b9434fac9684e247e7d3b0d18c02592ddb1e4d445ff4696204
js/ui.js                        0a32436160b64be4e2714c977b60ba8ab71f6da2eafb77616695df1b5d7c8a87
js/main.js                      4eb4cc66c0a9a5dc59dd21feb8263a0cc995fe06eb5fb1048e23bf908d99c772
i18n.js                         83b3597ec4e6e4ff3100c7d2841110d23bd02526018ae214d92ce80a8db120f8
js/changelog.js                 3ba655f29c804d9ad137a0d3229ea902aaec7fc628e09d203e19948e194d51ec
js/features/import-dataset.js   b78267205c35ed39902a9f369116ba523367f0eafed72259f3ac03db6fbfd6ea
style.css                       fe44bb6ade395c12b52a7688ad0361f5391a84527c983db810ce4fe221bc47ab
tests/js/dialog-choice.test.mjs 3092613e65af6ece55b19fa16a240b548ea232b727c0834f1357c062955bd96f
```

## Round 3 (final audits, tree `68893d48…`)

- **Code** (`audit-3.md`): PASS WITH NOTES, 0 P0/P1. All round-2 findings closed
  and reproduced. P2: a 429 retention refusal leaves the caller's just-written
  `_inspect_*.zip` on disk (the `raise` skips the unlink loop). P3: ADR §2 record
  omits `bytes`; the directory test pins only the over-cap path; the shared 4 GiB
  budget can 429 everyone for an hour. UI bytes identical to the visual-verdict
  list; `main_js_lines` 11 815.
- **Security** (`security-3.md`): FAIL, 1 new P1. The name-level file/dir
  conflict check is O(name length × segments): a 120 KB zip with one 60 003-char
  member name blocks a sync worker. **Reproduced by the orchestrator** with
  `_extract_inspection_files`: `120104` bytes, `60003`-char name → **3.67 s**
  (a legitimate `images/a.jpg` + `labels/a.txt` archive: 0.012 s). Arithmetic
  from the 1.31 GB that still fits `MAX_IMPORT_BYTES`: hours.
  P2: placeholder flood with one 0-byte `.txt` + 9 999 images (13 s); the member
  cap counts directories while `commit` counts files, so a 10 002-member
  legitimate YOLO archive is refused by inspect but accepted by
  `_safe_extract_zip`. P3: the 429 orphan zip; a corrupt *image* payload still
  500s in `commit` (Phase 1 `_safe_extract_zip`).

## Final state

No commit. Two fix rounds are spent and a P1 remains on the tree, so the run
stopped for the owner (pipeline rule). Everything else is green: full suite
`949 passed, 1 skipped` (`METRICS_AUTH=off`), ruff clean, mypy `new: 0`,
`tsc` exit 0, `check_ui_rules` at preflight, `check_i18n` 0, roster clean.
`:8010` stopped so it cannot serve a stale tree.

Proposed third (backend-only) round if the owner authorises: cap the member name
length and make the prefix check linear; one placeholder per directory that has
a label (instead of one per image); count files, not directories, against
`MAX_EXTRACTED_FILES` (separate archive-member cap); unlink the refused zip on
429; catch `zlib.error` in `_safe_extract_zip` (Phase 1 bugfix with a test).

**Owner authorised the third backend-only round** (2026-12-01). Fixer
`ses_dccc99b91ffeKxqmxL03G6R9c5`; after it, a final security+code audit, then the
gate and the commits. UI files stay untouched so the visual-2 verdict applies.

## Fix round 3 result

6 closed, 0 rejected. 512-char name cap + `posixpath.dirname` walk (60 002-char
member → 400 in 0.14 s); one placeholder per label directory (1 txt + 9 999
images → 0.12 s, one file); file-only `MAX_EXTRACTED_FILES` + new
`MAX_ARCHIVE_MEMBERS = 50_000`; 429 unlinks the refused upload and the evicted
own archives; `_safe_extract_zip` → 400 on corrupt deflate; ADR updated.
Full suite `957 passed, 1 skipped`; `main_js_lines` 11 815. Tree
`sha256:6e4bf3a52a3d272c4307193fe375f4bf1bdbc7025ddbedad8ad6cde9d409ca17`.
UI SHA-256 list above is unchanged (verified again after round 3).

## Commits

- `bbfc417` — `import-pose-datasets: Phase 2 - schema-conflict dialog,
  inspect/commit/cancel` (18 files, +4297/−151).
- `695cae8` — `docs: add pose-import Phase 2 run evidence` (this folder).

Branch `feat/import-pose-datasets-p2`, worktree
`C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`. The owner's
`V16-Beta` in the main checkout is untouched at `6093f9f`; nothing was pushed,
merged or amended. `:8010` is stopped; `:8000` was never touched.

Final gate numbers: 957 passed / 1 skipped, 301 targeted passed, ruff clean,
mypy `new: 0`, tsc exit 0, `main_js_lines` 11 815, `check_i18n` 0, roster clean.
Delta hash at commit `sha256:6e4bf3a5…`; after the commit the working tree is
clean, so `agent_tree_hash.py` returns the empty-tree hash by design.

Tree hash before the audits:
`sha256:8c11767a549e83b26ff8c0368a9169bfc1d1088b17e1b0698bf261765dc58596`
(`--exclude docs/agents/runs --exclude docs/import-pose-datasets-plan.md`).

## Demo instance log

| When | Action | Result |
|------|--------|--------|
| preflight | `-Status` | down |
| before visual audit | `-Restart -Python <venv python>` | started on the worktree, DATA_ROOT `%TEMP%\pdb-baseline` |
