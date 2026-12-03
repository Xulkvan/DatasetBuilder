# implement-frontend — import-pose-datasets (ui half)

- **Run:** `2026-12-01-import-pose-datasets`
- **Agent:** frontend-implementer (`ui` half)
- **Branch / worktree:** `feat/import-pose-datasets` @ `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import`
- **Base commit:** `23fb1e5`
- **Interpreter used:** `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`

## Status
done

## Files changed
- `js/main.js` — one-for-one line replacement in `handleImport` (line 4806): drop the cached keypoint schema before the image list is rendered. File stays at 11 933 lines.
- `js/changelog.js` — one new `V16.1.0` entry (RU + EN), `current: true` moved from `V16.0.0` (now `current: false`).

`git diff --stat`:

```
 js/changelog.js | 9 ++++++++-
 js/main.js      | 2 +-
 2 files changed, 9 insertions(+), 2 deletions(-)
```

## What changed

### 1. Brief bullet 12 / plan §5.13 — schema cache reset after import

Exact before (`js/main.js:4806`, success branch of `handleImport`):

```js
      await loadImages();
```

Exact after (same physical line, nothing else on it):

```js
      await loadKeypointSchema(currentProjectId, true); await loadImages();
```

`git diff -U1 -- js/main.js`:

```
@@ -4805,3 +4805,3 @@ async function handleImport() {
       result.innerHTML = html;
-      await loadImages();
+      await loadKeypointSchema(currentProjectId, true); await loadImages();
       if (data.is_full_backup) {
```

Why it is safe and what it does:

- `loadKeypointSchema(projectId = null, force = false)` is unchanged (line 694). `force = true`
  bypasses the `_kpSchemaProjectId` cache and re-fetches `/api/keypoint_schema?project_id=…`,
  so a schema created/replaced by the import is picked up before the image list renders.
- The function catches its own errors and returns `null`, so a schema fetch failure cannot break
  the import flow (no new error path, no new status message, no modal).
- `currentProjectId` is the existing module-level variable already used two lines earlier in the
  same function (`if (!currentProjectId) { … }`), so no global, no new string, no signature change.
- The cancelled-import branch (line 4786) and the error branch keep their plain `loadImages()`;
  the schema cannot have changed on a 409/abort, so only the success branch resets the cache.
- The file did not grow: `lines 11933`, `CRLF 11933`, `bare_LF 0`, `endswith_nl True` — identical
  shape to the pre-edit file (512 101 → 512 151 bytes: exactly the 50 characters the inserted call
  adds; still CRLF-terminated on every line).

### 2. Brief bullet 16 / plan §14 — changelog entry

`git diff -U1 -- js/changelog.js`:

```
@@ -18,3 +18,10 @@
 export const VERSION_HISTORY = [
-  { version: 'V16.0.0', current: true, changes: [
+  { version: 'V16.1.0', current: true, changes: [
+    { category: 'Разметка', icon: 'target' },
+    'Импорт COCO/YOLO-pose: рамки и keypoints пересчитываются в 640-пространство, кастомный скелет создаётся из датасета, поведение работает с именами точек из датасета.',
+  ], changesEn: [
+    { category: 'Annotation', icon: 'target' },
+    'COCO/YOLO-pose import: boxes and keypoints are remapped into the 640 space, a custom skeleton is created from the dataset, and behavior detection works with the dataset\'s keypoint names.',
+  ]},
+  { version: 'V16.0.0', current: false, changes: [
     { category: 'Интерфейс', icon: 'layers' },
```

Notes on the shape:

- Same structure as every other entry: `{ version, current, changes, changesEn }`, category objects
  first, then plain strings; RU and EN line arrays have the same length and the category sits at the
  same index in both.
- Category reuses the existing pair from `V16.0.0` — `Разметка` / `Annotation` with sprite id
  `target` (`i-target` exists in the `index.html` sprite; `docs/design/icons.md` §"Changelog
  categories" allows reusing a symbol with the same meaning and forbids a one-off pictogram).
  No new sprite symbol, no new icon.
- `current: true` moved to the new entry; `V16.0.0` now carries `current: false`, matching the
  convention used by every older entry (`V15.8.0`, …) and AGENTS.md §8.
- No emoji, no new i18n key, no user-facing string outside the existing changelog arrays
  (`js/changelog.js` is excluded from `check_i18n.py` by design and carries RU/EN side by side).
- `version.py` / `package.json` untouched (owner decision: label `V16.1.0`, app version stays
  `V16.0.0`); `tests/test_shell_release_contract.py::test_version_py_and_package_json_are_in_sync`
  still passes.

Nothing else was edited: no `index.html`, `style.css`, `i18n.js`, `js/features/**`,
`js/components/**`, test or Python file, and no Phase 2 UI.

## Skills used
none — the whole change is one call-ordering edit inside an existing function plus a data entry in
an existing array. No new component, layout, motion, gesture or accessibility surface exists to
design, so `impeccable` / `animate` / `better-accessibility` had nothing to decide; the relevant
constraints (line ratchet, CRLF, i18n placement, icon reuse) are fully specified by `AGENTS.md` §4/§8
and `docs/design/icons.md`.

## HIG check
- **Loading finishes before it is noticed** (`docs/apple-hig-digest.md`) → the schema is now fetched
  and awaited *before* the image list is rendered, so the annotation UI never paints keypoint names
  from the pre-import cache. Ordering only; no spinner, no skeleton, no extra perceived wait.
- **Motion explains a change or it does not happen** → no animation added; nothing animates on
  import completion beyond what already existed.
- **Glass is the functional layer** → no surface added or changed.
- **Contrast is checked, not eyeballed / never colour alone** → no colour, state or icon added in
  the UI; the changelog category icon is decorative (`aria-hidden`) and its label carries meaning.
- **Every new user-facing string lives in `i18n.js`, RU and EN** → no user-facing string was added;
  the changelog is bilingual content by design (RU `changes` + EN `changesEn`, same length).
- **One modal at a time** → no modal touched; Phase 2 UI explicitly not built.

## Verification

```
& $py scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11933     12306    -373

OK: no UI debt regression.
EXIT=0
```

```
& $py scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
EXIT=0
```

```
& $py -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py
........................................................................ [ 53%]
...............................................................          [100%]
135 passed in 3.15s
EXIT=0
```

Extra checks (files I touched, beyond the brief's list):

```
node --test tests/js/changelog.test.mjs
✔ the newest entry ships RU and EN in the same edit (0.9079ms)
✔ every entry ships RU and EN: the version history is bilingual end to end (0.7753ms)
✔ translated changelog lines are real EN, sentence by sentence (1.2100ms)
✔ the 16.0 entry groups its lines under categories with icons (0.5168ms)
✔ every category icon resolves in the index.html sprite (0.3607ms)
✔ categories use objects, never the legacy "# " text marker (0.6914ms)
✔ changesFor picks the locale and falls back to RU when an entry has no EN (0.1618ms)
ℹ tests 7   ℹ pass 7   ℹ fail 0
EXIT=0
```

```
node --check <temp copy of js/main.js as .mjs>
main_syntax_exit=0
```

(plain `node --check js/main.js` fails on `import` because `package.json` is `"type": "commonjs"`;
that is a tooling artefact of this repo, so the file was copied to a `.mjs` in `%TEMP%\opencode`
and parsed there, then deleted.)

```
& $py -m pytest -q tests/test_shell_release_contract.py
F..................................                                      [100%]
FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
1 failed, 34 passed in 1.14s
EXIT=1
```

This failure is **not** caused by my change and I did not "fix" it. Exact failure:

```
assert 'dc311281dd3a...2a645c14d5e6e' == '84d2a5178349...27228c286024f'
AssertionError: action-manifest.json changed. A command change needs an owner decision;
update MANIFEST_SHA256 only together with that approval.
```

`tests/test_shell_release_contract.py:30` hashes `docs/design/apple-pro-shell/action-manifest.json`
**on disk**, and that file is unmodified — at the time of the check `git status --porcelain` listed
only `M js/changelog.js`, `M js/main.js`, `?? docs/agents/runs/` (the parallel `server` half's
`M services/file_service.py` appeared later in the run; I did not touch it). The repository has
`core.autocrlf=true`, so the checkout
contains CRLF while `MANIFEST_SHA256` was captured from the LF blob:

```
HEAD blob sha256 (git show HEAD:…) : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
on-disk sha256                     : dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e
on-disk with CRLF→LF               : 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
crlf_count in the file             : 99
```

So the test fails on this Windows worktree at base `23fb1e5` too, for any commit. The changelog
contract in the same file (`test_changelog_names_the_shell_work_in_ru_and_en`) **passes**, as does
`test_version_py_and_package_json_are_in_sync` (V16.0.0 / 16.0.0 unchanged).

No server was started, restarted or stopped; `:8010`/`:8000` were not touched. Nothing was committed.

## Acceptance

- Brief bullet 12 / plan §5.13 — schema cache reset in `handleImport` → **pass**:
  `js/main.js:4806` is `await loadKeypointSchema(currentProjectId, true); await loadImages();`,
  `main_js_lines 11933` (unchanged), one-line diff (`1 insertion(+), 1 deletion(-)`).
- `js/main.js` must keep exactly 11 933 lines → **pass**: `11933` from `check_ui_rules.py`, and
  `lines 11933 / CRLF 11933 / bare_LF 0` from the byte check.
- Brief bullet 16 / plan §14 — changelog entry `V16.1.0`, `current: true`, previous unset,
  RU + EN → **pass**: diff above; `node --test tests/js/changelog.test.mjs` 7/7, including
  "the newest entry ships RU and EN in the same edit" and "every category icon resolves".
- No new `window.*` / inline style / `!important` / raw hex / emoji / hardcoded string →
  **pass**: `window_globals 513 ≤ 516`, `emoji 0`, `inline_css 286 ≤ 300`,
  `important_css 64 ≤ 64`, `raw_hex_css 48 ≤ 79`, `check_i18n` 0.
- No Phase 2 UI (no import modal, no choice dialog, no result panel) → **pass**: no such code
  touched or added.
- No version bump in `version.py` / `package.json` → **pass**: both untouched;
  `test_version_py_and_package_json_are_in_sync` green.
- Ratchet / i18n gates → **pass**: `check_ui_rules.py` exit 0, `check_i18n.py` exit 0.
- Brief's pytest set → **pass**: 135 passed.

## Deviations from the brief
- `V16.0.0` was given `current: false` instead of deleting the property. The brief says "remove
  `current: true` from the previous entry"; every older entry in the file carries an explicit
  `current: false` (`V15.8.0`, …), so keeping the key preserves the file's existing shape and the
  `VersionEntry` typedef (`current?: boolean`).
- Category chosen for the new entry: `Разметка` / `Annotation` with sprite id `target`, reused from
  `V16.0.0`. The brief requires "an existing sprite icon id from `docs/design/icons.md`" without
  naming one; this is the only existing category whose meaning matches a keypoint/box import, and
  the icon resolves in the sprite (asserted by the node test).
- No UI regression test was added. The brief restricts me to `js/main.js` and `js/changelog.js`;
  `tests/**` is not mine. See Open questions.

## Blocked on the other half
none — the call only relies on the already-existing `loadKeypointSchema(projectId, force)`
signature and on the server creating the schema during the same `POST /api/projects/{id}/import`
request. No new endpoint, field or constant is needed by the UI in Phase 1.

## Open questions
1. A regression test that pins the ordering ("the import refreshes the keypoint schema before the
   image list") would have to live in `tests/js/**` or `tests/**`, which is outside my allow-list.
   The behaviour is currently covered only by the visual audit and by reading the diff. If the
   orchestrator wants it pinned, it needs a follow-up brief that names the test path — suggested
   assertion: the `handleImport` source contains
   `await loadKeypointSchema(currentProjectId, true); await loadImages();` and `main_js_lines` stays
   11 933.
2. `test_manifest_is_unchanged_without_an_owner_decision` fails on this worktree because
   `core.autocrlf=true` rewrites `docs/design/apple-pro-shell/action-manifest.json` to CRLF while
   `MANIFEST_SHA256` is the LF hash (proof above). It is pre-existing and unrelated to this run;
   the fix belongs to whoever owns `tests/test_shell_release_contract.py` (hash the normalised text,
   e.g. `read_bytes().replace(b"\r\n", b"\n")`, or add a `.gitattributes` `-text` rule). Not fixed
   here on purpose.

## Next-step risk
The one-line refresh only helps if the server actually commits the new keypoint schema before it
responds; if `ensure_project_schema` is called after the response is built (or rolled back), the UI
will faithfully re-fetch the *old* schema and acceptance 6 (`source = custom`, 22 points) will fail
even though this diff is correct.
