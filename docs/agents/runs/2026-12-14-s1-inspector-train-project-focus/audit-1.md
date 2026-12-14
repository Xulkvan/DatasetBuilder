# audit-1 — s1-inspector-train-project-focus (code audit)

- **Round:** 1
- **Date:** 2026-12-14
- **Base commit:** `ed5b969`
- **Brief:** `docs/agents/runs/2026-12-14-s1-inspector-train-project-focus/brief.md`
- **Class:** planned · **Audit plan:** code + visual (this report is the code half)

## Verdict

PASS WITH NOTES

No P0 and no P1. Every acceptance bullet that can be settled from the source holds; the
browser-only bullets are left to `visual-auditor` with the code expectations spelled out below.
Six non-blocking notes (5 × P2/P3 plus one environment note) are listed in `## Findings`.

## Findings

### P2 — `tests/js/project-switch.test.mjs:100` — one assertion cannot fail for the property it names

`assert.equal(settled, true, 'the answer comes after the save settled')` does not distinguish an
awaited save from a fire-and-forget one. The fake `saveAnnotations` resolves an already-resolved
promise, so `settled = true` runs in a microtask that lands before the caller's continuation either
way. Proof, with the real module source mutated in memory only (`await save({ silent: true });` →
`save({ silent: true });`):

```
mutation applied: true
returned true | settled at return: true
NO-AWAIT MUTANT STILL PASSES a settled-check -> that assertion is weak
```

Why it does not block: the same file still catches a non-awaiting implementation through
`a rejected save cancels the switch` — the same mutant returns `true` where that test asserts
`false` (`no-await mutant, rejected save returns: true -> test asserts false: false`). So the await
is pinned, by one test instead of two.

Correct fix: make the fake hold a deferred whose `resolve()` the test calls after starting
`commitOpenImageForSwitch()`, and assert the call is still pending before the resolve (or
`assert.equal(await Promise.race([p.then(() => 'done'), Promise.resolve('pending')]), 'pending')`).

### P2 — `js/features/list-focus-follow.js:60-68` — the ring is lost, not moved, when paging unmounts the focused row

`follow()` only moves focus when `document.activeElement` is a row. `renderImageList` removes every
row outside the new virtual window (`js/main.js:2925-2929`), so on a jump long enough to scroll
(`N`/`P` → `navigateToNextUnlabeled`, or `←/→` near a window edge) the focused row is unmounted,
Chrome moves focus to `<body>`, `shouldMoveFocus` answers `false` and nothing is focused afterwards.
`selectImage` scrolls before painting (`js/main.js:4949-4950`), so the window really can move.
Evidence: the predicate at `js/features/list-focus-follow.js:34-42`, the row removal at
`js/main.js:2925-2929`, the scroll-then-render order at `js/main.js:4949-4950`.
Reachability: not in the 24-image demo project (the whole list is rendered), so the visual pass on
`:8010` may not see it; a 200-image project would. It is outside the plan's design ("move focus only
if activeElement is the row itself", plan step 5), so a fix needs an owner decision rather than a
silent deviation. Correct fix if the owner wants it: remember the last focused row id on `focusin`
inside `#imageListInner` and re-focus the active row after a render when that id left the DOM.

### P3 — `js/main.js:54` — two ES `import` statements on one physical line

```js
import { trainSizeLabels } from './features/train-size-labels.js'; import { commitOpenImageForSwitch, closeOpenImage } from './features/project-switch.js';
```

Legal, typecheck-clean, and it is what keeps `main_js_lines` at 11755 instead of 11756. It also makes
the two import sites un-greppable as lines and reads as line-budget gaming. `git diff` shows it is
the only such line in the file. Leave as is if the counter is the constraint; split it when the
budget allows.

### P3 — `tests/test_shell_contract.py:1790` — the rewritten contract comment names the stage, not the owner decision

`# S1 guard policy: handler -> the one inspector guard it must call.` cites the stage but not the
decision and its date, while the repo convention is explicit ("W4 owner decision, 2026-11-27" in
`js/main.js`, "Owner decision: tracking takes video_id only" in the same test file). The rewrite is
authorised by the brief's `## Ownership` (server half), so this is documentation only:
add `owner decision 2026-12-14` to the comment.

### P3 — two behaviours are code-verified but not test-pinned

- `_updateTrainSelects` wiring (`js/main.js:6816-6841`): `tests/js/train-size-labels.test.mjs` tests
  the module, so it still passes on a tree where `main.js` hardcodes `famName` and `(small)` again.
- Project-handler order (`js/main.js:1384-1388`): `commit → ++_selectToken → clear lists →
  currentProjectId → closeOpenImage` is asserted by nothing; `project-switch.test.mjs` pins the
  order *inside* `closeOpenImage`, not the handler.

Both are correct today (I read them and walked the order), and neither was in the brief's step-7
test list. Worth one source-level assertion each in `test_shell_contract.py` the next time that file
is opened.

### P3 — `i18n.js` — `msg_c9ceb0` is now dead in both locales

`_validateBehavior` used it for its own "no image" branch (`git diff`), and no file references it any
more:

```
Select-String -Path index.html,js/*.js,js/**/*.js,tests/*.py,tests/js/*.mjs -Pattern "msg_c9ceb0"
(empty = unused key)
```

Harmless; delete it in the next dictionary pass rather than in this stage (the plan does not ask).

### P3 — plan acceptance bullet 5, literal Russian reading, cannot be satisfied by the fixed table

The RU labels are `{family}s (small) … {family}x (xlarge)` because the brief's i18n table says so,
so a Russian dialog still shows the English size words — from `i18n.js`, not from `js/**`. The
brief's numbered acceptance 5 ("no English literal from JS remains — every label comes from `t()`")
holds; the plan's phrasing "после RU↔EN английских литералов в подписях нет" does not, and cannot
without rewording the table the brief forbids rewording. Owner's call if the wording matters.

### Note (not a finding against this change) — the fast suite is red in this worktree for a line-ending reason

`tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision` fails:

```
- 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
+ dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e
```

`index.html`, `docs/design/apple-pro-shell/action-manifest.json` and that test are byte-identical to
`ed5b969` (`git diff --stat ed5b969 -- …` prints nothing), the worktree file has 99 CRLF pairs
(`core.autocrlf=true`), and the committed LF blob hashes to the expected
`84d2a517…6024f`. The failure therefore pre-dates S1 and is a checkout artifact; nobody should
"fix" it by touching the manifest or the constant for this stage.

## Acceptance verdict

| # | Bullet | Verdict | Evidence I saw |
|---|---|---|---|
| 1 | Frame-level inspector actions pass the guard, print no box message, send no request when no frame is open | **holds (code)** | Guard per handler: `_autoDetectBehavior` → `requireBoxesOnImage()` (`js/main.js:3476`), `_autoSkeletonPose` → `requireBoxesOnImage()` (`:3586`), `_linkFromPrev` (`:3701`), `_handleSmartCopy` (`:4334`), `toggleMotionVector` (`:4135`), `auditBehaviorCurrent` (`:8828`), `_validateBehavior` (`:10923`) → `requireImage()`. Button→handler map read out of `index.html:732-765` + `js/main.js:4657-4682`, `:8838`, `data-action` for audit/validate. `requireImage()` reports `inspector.selectImage` only, `requireBox()` is not on these paths. ML-request half (behaviour dialog, pose) is **not verifiable by code audit** and the brief forbids inference — `visual-auditor` owns the browser proof. |
| 2 | Box-level actions still demand a selected box | **holds (code)** | `requireBox()` kept at `_applyBehaviorToTargets:3406`, `_applyAnimalIdToTargets:3422`, `_assignNextAnimalId:3440`, `_applyAllToPhoto:3451`, `_deleteSkeleton:4586`; `#behaviorSelect` → `_applyBehaviorToTargets` (`:4634-4640`), `#animalIdInput/Clear/New`, `#attrApplyAllBtn:4682`, `#attrDeleteSkelBtn:4671`. Interpolation is a separate module (`js/features/interpolation.js:310` `requireImage()`, `:318-326` `interpolate.needBox` / `needAnimalId`) and is untouched (`git status` empty for it). |
| 3 | Zero-box frame: behaviour and skeleton print `inspector.noBoxes`, no request | **holds (code); browser not verifiable here** | `requireBoxesOnImage()` reports `tr('inspector.noBoxes')` when `hasImage()` and not `hasBoxesOnImage()` (`js/features/inspector-guards.js:127-135`); both keys exist in both locales with the brief's exact values (codepoint comparison below). No zero-box frame exists in the demo data and manufacturing one is a demo-data mutation the brief reserves for the orchestrator, so the browser half belongs to `visual-auditor`. |
| 4 | `_autoDetectBehaviorQuiet()` uses `requireImage()` only | **holds** | `js/main.js:3495-3498`: `if (!requireImage()) return;` |
| 5 | Training labels: five sizes for `v8/v11/v26`, prefix-less `__active__`, all from `t()`, re-rendered on `setLang` | **holds (code)** | `js/features/train-size-labels.js:28` (`FAMILY_LABELS`), `:46-55` (one `t()` per size); `_updateTrainSelects` labels all five options from `trainSizeLabels(fam, t)` (`js/main.js:6840-6841`); `setLang` calls `_updateTrainSelects()` after `_refreshAttrBar()` (`i18n.js:4568-4573`), i.e. after `applyI18nToDOM`. Option values are exactly `n,s,m,l,x` (`index.html:2078-2084`), families `v8,v11,v26,__active__` (`index.html:~2065`). RU↔EN render is `visual-auditor`'s. See P3 about the English size words coming from the table. |
| 6 | Project switch with an open frame clears everything | **holds (code)** | `closeOpenImage()` (`js/features/project-switch.js:85-109`): `currentImageId=null`, `boxes=[]`, `selectedIndex=-1`, `State.multiSelected.clear()`, `removeAttribute('src')`, placeholder removal, then `_clearDebugBoxes → renderBoxes → showCanvas(false) → resetHistory → markClean → updateDelBoxBtn → _refreshAttrBar → renderTagChips`. `State` notifies synchronously (`js/store.js:15-20`), so `_refreshAttrBar` sees no image and renders `inspector.selectImage`. `showCanvas(false)` shows `#emptyState` (`js/main.js:8814-8817`). No row can be `.active` afterwards: `showImageSkeleton()` wipes the rows once `allImages=[]` and the next render is `force: true` (`js/main.js:2916` vs `applyFiltersAndRender`). |
| 7 | Dirty frame: await silent save; rejection cancels; `++_selectToken` before the clear | **holds** | `js/main.js:1381-1389`: `if (!(await commitOpenImageForSwitch())) return;` precedes every mutation; `++_selectToken; allImages = []; imagesList = [];` on the next line; `closeOpenImage()` after `_rememberProjectId`. `commitOpenImageForSwitch` (`js/features/project-switch.js:59-72`) returns `false` only on rejection; `_performSave` rethrows for the current image (`js/main.js:7933-7950`). `selectImage` takes its token at `:4944` and checks it at `:5005`/`:5017`, so the bump invalidates an unfinished load. Unit tests + my mutation run cover the save/reject halves. |
| 8 | Focus follows the open frame | **holds for the documented path; P2 edge case** | `shouldMoveFocus` + observer (`js/features/list-focus-follow.js:34-75`), observer options exactly `{subtree, childList, attributes, attributeFilter:['class']}`; installed in `js/features/w2a.js:29` right after `installListKeyboard()`; `.active` is written in place by `syncVisibleRows` (`js/features/list-selection.js:92-96`, called from `js/main.js:2917`) and at `js/main.js:2961`. Focus from the canvas/checkbox/palette is never touched (predicate + its 7 unit tests). The previous row's `tabindex="-1"` comes from the frozen `list-keyboard.js` `focusin`/observer `makeTabStop` (`:28-36`, `:49-57`, `:68-76`), not from this module's first move. Unmounting-jump case: P2 above. Ring rendering is `visual-auditor`'s. |
| 9 | Ratchet: `main_js_lines ≤ 11760`, no counter above preflight | **holds** | `main_js_lines 11755` (preflight 11756, base file 11756 lines), `inline_css 283`, `important_css 64`, `patch_tags 262`, `raw_hex_css 48`, `cyrillic_html 0`, `emoji 0`, `window_globals 512` — all equal to or below preflight. No baseline file in the diff, no `--write-baseline`. |
| 10 | Contracts: `check_i18n.py = 0`, three pytest files green, `test:js` green incl. the three new files, typecheck clean | **holds** | `check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0)`; `pytest -q tests/test_shell_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py` → `121 passed`; `npm run test:js` → `tests 288 / pass 288 / fail 0` (267 at preflight, +21 = 7+7+7); `npm run typecheck:features` → exit 0, no output; `python -m ruff check .` → `All checks passed!`; `check_agent_roster.py` → `agent roster: clean (8 agents, 7 subagents)`. |
| 11 | Changelog: four RU and four EN lines in the current V16.2.0 entry, no emoji, no version bump | **holds** | `js/changelog.js:35-38` (RU «Исправления») and `:55-58` (`Fixes`), all four RU lines compare equal to the brief's quotes after whitespace normalisation (`True` ×4); `version.py:2 APP_VERSION = "V16.2.0"`, `package.json:3 "version": "16.2.0"`, one `current: true` (line 19); `check_ui_rules` emoji 0; `check_i18n` 0 (no RU outside `i18n.js`/`js/changelog.js`). |
| 12 | Visual: `:8010`, both themes, 1280/1440/1920, keyboard, reduced motion | **not verifiable by code audit** | Owned by `visual-auditor`. My contribution: no CSS or `index.html` change at all (`git status` clean for both), so nothing can clip from this stage except the text that already existed; the only new visible strings are the five i18n values, checked character-for-character against the brief's table. |

Additional cross-cutting checks I ran against the brief:

- **Scope** — see `## Scope check`; nothing outside `## Ownership`, and `js/features/w2a/list-keyboard.js`,
  `js/features/interpolation.js`, `index.html`, `style.css` are byte-identical to `ed5b969`.
- **Contracts** — no `import` and no `window.X =` in the three new modules (`Select-String` over
  `^import |window.<name>\s*=|innerHTML` → empty); exports are exactly the cross-layer list;
  no dependency, migration, endpoint, permission, CSRF/CSP change (`package.json`,
  `requirements*`, `app.py`, `models.py`, `services/**`, `routers/**` untouched); `AGENTS.md` §2
  golden contracts untouched (`services/file_service.py`, `_MIGRATIONS`, `_build_letterbox_meta`,
  `security.py` not in the diff).
- **`window.isDirty`** — declared as `['isDirty', () => isDirty, null]` inside the `_defs` table
  (`js/main.js:9097`); the loop registers it with `Object.defineProperty`, `set` becomes the
  read-only warning (`:9099-9109`). `isDirty` is the module-level `let` at `:882`, so the getter
  closes over the live value. No `window.isDirty =` anywhere.
- **Tests have teeth** — the guard-policy negative half does catch a restored
  `requireImage() || requireBox()`; the block cutter does not overrun (block sizes 3–92 lines, each
  ending on its own body); the fake-window test pins an ordered call log, so a swapped order fails
  an exact `deepEqual`; the train-size test pins key names *and* order, so a literal string in the
  module fails it; no existing assertion was deleted or weakened (I diffed the hunk: only the old
  `guarded` dict is gone, and its four surviving members are asserted at least as strictly, with
  `_applyAllToPhoto` moved from `requireImage()` to the stricter `requireBox()`).

## Commands run

```
git status --short
 M i18n.js
 M js/changelog.js
 M js/features/inspector-guards.js
 M js/features/w2a.js
 M js/main.js
 M tests/test_shell_contract.py
?? docs/16.2.0-interaction-fixes-plan.md
?? docs/agents/runs/2026-12-14-s1-inspector-train-project-focus/
?? js/features/list-focus-follow.js
?? js/features/project-switch.js
?? js/features/train-size-labels.js
?? tests/js/list-focus-follow.test.mjs
?? tests/js/project-switch.test.mjs
?? tests/js/train-size-labels.test.mjs

git diff --stat
 i18n.js                         |  13 +++++
 js/changelog.js                 |   8 +++
 js/features/inspector-guards.js |  36 +++++++++++++-
 js/features/w2a.js              |   2 +
 js/main.js                      |  37 +++++++-------
 tests/test_shell_contract.py    | 108 ++++++++++++++++++++++++++++++++--------
 6 files changed, 161 insertions(+), 43 deletions(-)
```

`python scripts/check_ui_rules.py` (also run with the project venv interpreter, same output):

```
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
```

`python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0).`

Line count of `js/main.js` at base vs now:

```
python -c "import subprocess; d=subprocess.run(['git','show','ed5b969:js/main.js'],capture_output=True).stdout; print('base lines', len(d.decode('utf-8').splitlines()))"
base lines 11756
python -c "print('now lines', len(open('js/main.js',encoding='utf-8').read().splitlines()))"
now lines 11755
```

`python -m pytest -q tests/test_shell_contract.py tests/test_i18n_contract.py tests/test_ui_rules.py`
(run with `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`, Python 3.13.1 —
the PATH `python` is 3.15 without fastapi and cannot collect this repo's tests):

```
........................................................................ [ 59%]
.................................................                        [100%]
121 passed in 6.56s
```

`python -m pytest -q -m "not slow and not ml"` (same interpreter):

```
=================================== FAILURES ===================================
_____________ test_manifest_is_unchanged_without_an_owner_decision _____________
tests\test_shell_release_contract.py:84: in test_manifest_is_unchanged_without_an_owner_decision
    assert digest == MANIFEST_SHA256, (
E   AssertionError: action-manifest.json changed. A command change needs an owner decision; update MANIFEST_SHA256 only together with that approval.
E   assert 'dc311281dd3a...2a645c14d5e6e' == '84d2a5178349...27228c286024f'
E     - 84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
E     + dc311281dd3a69a509cb19a8e985c0db3ab934def09a4b0ed372a645c14d5e6e
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:925: symlinks are not available here
FAILED tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision
1 failed, 1255 passed, 2 skipped in 165.48s (0:02:45)
```

Why this is not an S1 failure (three independent checks):

```
git status --short index.html docs/design/apple-pro-shell/action-manifest.json tests/test_shell_release_contract.py
(no output)
git diff --stat ed5b969 -- index.html docs/design/apple-pro-shell/action-manifest.json tests/test_shell_release_contract.py
(no output)
crlf pairs: 99          # the worktree copy has CRLF, core.autocrlf=true
# the committed LF blob hashes to the constant the test expects:
84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f
```

`npm run test:js`:

```
> pig_dataset_builder@16.2.0 test:js
> node --test "tests/js/*.test.mjs"
…
✔ all five sizes of v8 carry "YOLOv8" (5.6837ms)
✔ all five sizes of v11 carry "YOLO11" (0.5984ms)
✔ all five sizes of v26 carry "YOLO26" (0.4026ms)
✔ all five sizes of __active__ carry "" (0.3315ms)
✔ an unknown value renders the same prefix-less labels as __active__ (1.5157ms)
✔ a prefix-less label never names a family (0.4025ms)
✔ every label is one dictionary lookup per size, in n s m l x order (0.4535ms)
ℹ tests 288
ℹ suites 0
ℹ pass 288
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 888.6452
```

`npm run typecheck:features`:

```
> pig_dataset_builder@16.2.0 typecheck:features
> tsc --noEmit -p tsconfig.features.json

EXIT=0
```

`python -m ruff check .` → `All checks passed!` (exit 0)
`python scripts/check_agent_roster.py` → `agent roster: clean (8 agents, 7 subagents)` (exit 0)

Guard-policy test teeth (throwaway script importing the real `tests/test_shell_contract.py` helpers;
it mutates the source string in memory only, no file written to the tree):

```
_applyBehaviorToTargets: 14 lines | first: 'function _applyBehaviorToTargets(beh) {' | last: "  haptic('selection');"
_applyAnimalIdToTargets: 14 lines | …
_assignNextAnimalId: 12 lines | …
_applyAllToPhoto: 20 lines | …
_deleteSkeleton: 31 lines | last: '  }'
_autoDetectBehavior: 18 lines | last: '  await _detectBehaviorForBoxes(overwrite);'
_autoSkeletonPose: 40 lines | last: '  }'
_linkFromPrev: 27 lines | last: '  }'
_handleSmartCopy: 92 lines | last: '  }'
auditBehaviorCurrent: 10 lines | …
toggleMotionVector: 7 lines | last: '  await _refreshMotionVector();'
_autoDetectBehaviorQuiet: 3 lines | …
_startTracking: 24 lines | last: '  }'
_validateBehavior: 47 lines | last: '  }'
asks_for_box: []
mutation applied: True
mutation caught: ['_autoDetectBehavior']
mutation2 applied: True
mutation2 block has requireImage: False | has requireBox(): True
mutation2 caught by negative: ['_linkFromPrev'] | by positive: ['_linkFromPrev']
```

(The last groups: restoring `requireImage() || requireBox()` in `_autoDetectBehavior`, and replacing
`_linkFromPrev`'s `requireImage()` with `requireBox()`, are both caught — the negative half is not a
prefix match on `requireBoxesOnImage()`.)

i18n values against the brief's table (booleans only, so the console encoding cannot flatter them):

```
RU noBoxes matches brief table: True | codepoints equal: True
EN noBoxes is "No boxes on this photo": True
nanoFamily RU has em dash U+2014: True
smallFamily ru True en True
mediumFamily ru True en True
largeFamily ru True en True
xlargeFamily ru True en True
```

Changelog against the brief's four RU quotes:

```
brief RU lines found: 4
True  <line 1>
True  <line 2>
True  <line 3>
True  <line 4>
```

## Scope check

Every changed path is in the brief's `## Ownership` list:

| Path | Status | Owner in the brief |
|---|---|---|
| `js/main.js` | M | `ui` — guards, `_validateBehavior`, `_updateTrainSelects`, project handler, `isDirty` getter, imports |
| `js/features/inspector-guards.js` | M | `ui` — `hasBoxesOnImage`, `requireBoxesOnImage` |
| `js/features/w2a.js` | M | `ui` — install `installListFocusFollow()` |
| `i18n.js` | M | `ui` — five keys + `_updateTrainSelects()` in `setLang` |
| `js/changelog.js` | M | `ui` — four RU + four EN |
| `tests/test_shell_contract.py` | M | `server` — guard policy |
| `js/features/train-size-labels.js` | new (untracked) | `ui` |
| `js/features/project-switch.js` | new (untracked) | `ui` |
| `js/features/list-focus-follow.js` | new (untracked) | `ui` |
| `tests/js/train-size-labels.test.mjs` | new (untracked) | `server` |
| `tests/js/project-switch.test.mjs` | new (untracked) | `server` |
| `tests/js/list-focus-follow.test.mjs` | new (untracked) | `server` |
| `docs/16.2.0-interaction-fixes-plan.md` | new (untracked) | the plan this run executes (orchestrator) |
| `docs/agents/runs/2026-12-14-s1-inspector-train-project-focus/**` | new (untracked) | run evidence (this report, brief, reports, journal, screens) |

Nothing outside the list moved. Explicitly frozen paths, all identical to `ed5b969`
(`git status --short` prints nothing for them):

```
js/features/w2a/list-keyboard.js
js/features/interpolation.js
index.html
style.css
```

Also untouched: `version.py`, `package.json`, `requirements*`, `app.py`, `models.py`, `services/**`,
`routers/**`, `security.py`, `docs/design/**`, the ratchet baseline (no `--write-baseline`).

## Tree-SHA256

```
sha256:bb30ddbd31949e0c12b3cd1ab05727ec4dfe23b2e128030c72b51d199f1eaa0c
```

Command: `python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/16.2.0-interaction-fixes-plan.md`

Identical to the hash the orchestrator recorded before this audit — the tree did not move under me,
and this report lives under the excluded `docs/agents/runs` prefix.
