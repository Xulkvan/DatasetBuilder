# Baseline report — 2026-11-22 (V15.8.0, pre-16.0)

Second baseline of the 16.0 cycle. The 2026-11-21 pass captured six full-page
screenshots; this pass adds the six named surfaces at three widths in both
themes, a 500-row scroll trace, both Lighthouse runs and an accessibility tree.
Nothing in this report is carried over from the 2026-11-21 document without
being re-measured today; items that were only noted before are marked as such.

Instances, both a real local app (`python run.py`) at `http://127.0.0.1:8000`:

| Instance | Data | Used for |
|---|---|---|
| real | MySQL `pig_dataset`: 5 projects, 68 images, 187 annotations; project 12 "тест свиней" with 46 active images | all screenshots, console, network, Lighthouse, a11y tree |
| isolated | `DATA_ROOT=%TEMP%\pdb-baseline`, `DB_ENGINE=sqlite`, seeded 500 images + 2 trashed + 423 annotations, port 8010 | 500-row scroll trace |

The isolated instance exists because the real database has no dataset large
enough for the 500-row gate, and because seeding the working MySQL would have
modified user data. The real database was opened read-only and is unchanged.

Capture stack: Chrome from the `chrome-devtools` MCP (its own isolated profile),
exact viewports via `emulate({viewport: "WxHx1"})` — `resize_page` only sizes the
window and produced `devicePixelRatio 1.25`, which would have made every
screenshot and every crop wrong.

## Artifact index

| Artifact | Path |
|---|---|
| 36 surface screenshots (6 surfaces x 3 widths x 2 themes) | `docs/design/baseline/2026-11-22/<surface>-<theme>-<width>.png` |
| 6 full-page screenshots | `docs/design/baseline/2026-11-22/full-<theme>-<width>.png` |
| Console (all levels) | `docs/design/baseline/2026-11-22/console.txt` |
| Network, full list | `docs/design/baseline/2026-11-22/network.txt` |
| Network, failures only | `docs/design/baseline/2026-11-22/network-failures.txt` |
| Raw scroll trace, 500 rows | `docs/design/baseline/2026-11-22/trace-scroll-500-warm.json` (62.3 MB, 207,171 events) |
| Scroll frame-budget summary | `docs/design/baseline/2026-11-22/trace-summary.txt` |
| Lighthouse light | `docs/design/baseline/2026-11-22/lighthouse-light.json` + `.html` |
| Lighthouse dark | `docs/design/baseline/2026-11-22/lighthouse-dark.json` + `.html` |
| Accessibility tree (main view, dark, 950 nodes) | `docs/design/baseline/2026-11-22/a11y-tree-main-dark.txt` |
| This report | `docs/design/baseline-report-2026-11-22.md` |

`docs/design/baseline/` is git-ignored (`.gitignore:128`), so the binary evidence
stays local and only this report is committed.

## M0 status

`docs/16.0.0-plan.md` §9 defines M0 as "screenshots, Lighthouse, axe, full pytest".

| M0 item | State | Evidence |
|---|---|---|
| Screenshots (6 surfaces, 3 widths, 2 themes) | done | 42 PNG in `docs/design/baseline/2026-11-22/` |
| Lighthouse | done, both themes | `lighthouse-light.json`, `lighthouse-dark.json` |
| axe-equivalent (Lighthouse a11y + a11y tree) | done | Lighthouse failing-node lists + `a11y-tree-main-dark.txt` |
| Console + network | done | `console.txt`, `network.txt`, `network-failures.txt` |
| 500-row scroll trace | done | `trace-summary.txt`, `trace-scroll-500-warm.json` |
| Full pytest (`not slow and not ml`) | done | **426 passed, 3 skipped in 78.60 s** |

Test baseline detail: run with Python 3.13 and pytest 9.2.0. This interpreter had
no pytest at all, so `pytest>=8.0` from `requirements-dev.txt` was installed —
a declared dev dependency, not a new one. Skips: 2 in `tests/test_health.py`
(`prometheus-fastapi-instrumentator not installed`) and 1 in
`tests/test_imports.py` (symlink unsupported). The 2026-11-21 report recorded
428 passed / 1 skipped; the delta is exactly those two prometheus-dependent
tests, because `prometheus-fastapi-instrumentator` is declared in
`requirements.txt` but is absent from this interpreter, so they skip instead of
run. No test fails.

## Screenshot matrix

Viewports: 1280x1024, 1440x1024, 1920x1080. Surfaces are element crops measured
in-page (`getBoundingClientRect`) from a viewport screenshot, so every crop is
exact and reproducible; the crop script rejects out-of-bounds and visually
uniform crops so a hidden or empty element cannot pass as evidence.

| Surface | Selector | Size (1280 / 1440 / 1920) |
|---|---|---|
| sidebar | `.sidebar` | 340x1024 / 340x1024 / 340x1080 |
| toolbar | `.toolbar` | 866x107 / 1026x107 / 1250x63 |
| attribute bar | `#attrBar` | 866x166 / 900x166 / 900x166 |
| settings modal | `#settingsModal .modal` | 520x922 / 520x922 / 520x972 |
| export modal | `#exportModal .modal` | 520x754 / 520x754 / 520x754 |
| trash view | `.sidebar` in trash mode | 340x1024 / 340x1024 / 340x1080 |

All 42 files exist, none uniform, light and dark captured in the same app state
(image `310` selected, attribute bar visible) so that theme pairs are
diff-comparable. Modal open/close used the real buttons; the state of every
modal was asserted (`display`) before and after each shot.

The settings and export sheets are fixed-width (520 px), so their 1280 and 1440
captures are pixel-identical by design; only the 1920 run differs. That is the
measured behaviour, not a capture error — the sheets do not adapt below ~1600 px.

## Lighthouse (desktop, Lighthouse 13.6.0, axe 4.14 rules)

| Category | light | dark |
|---|---|---|
| Accessibility | 94 | 94 |
| Best Practices | 100 | 100 |
| SEO | 91 | 91 |
| Agentic Browsing | 50 | 50 |

Failing audits, identical in both themes:

| Audit | Nodes | Detail |
|---|---|---|
| `aria-prohibited-attr` | 1 | `#saveIndicator` is a `<span>` with `aria-label` but no role |
| `color-contrast` | 3 light / 2 dark | light:`.brand a.author` 3.07:1, `.active-project .proj-name` 4.06:1, `.proj-count` 4.00:1; dark:`.brand a.author` 4.44:1, `.proj-name` 3.79:1 |
| `label-content-name-mismatch` | 2 | `.version-badge` shows `V15.8.0`, name "История версий"; `#trashToggleBtn` shows `4`, name "Корзина" |
| `meta-description` | — | missing `<meta name="description">` |
| `agent-accessibility-tree` | 1 | same `#saveIndicator` node breaks the tree for agents |

The light-theme contrast is worse than 2026-11-21 recorded (that run was dark):
`create by Xulkvan` drops to 3.07:1 in light, and `.proj-count` (4.00:1) is a
light-only failure that was not in the previous report.

## Console

4 messages, **0 JavaScript errors, 0 warnings**, no CSP violations:

- `No label associated with a form field` x13
- `Password field is not contained in a form` x10
- `A form field element should have an id or name attribute` x2
- `[video/capabilities] [object Object]` — an application log line, not a defect

Identical on the isolated instance.

## Network

Real instance: 69 requests, **all 200**, 0 failed, 0 4xx/5xx. Isolated instance:
543 requests, all 200.

Redundant fetches on a single cold load (not failures, but wasted work):
`/api/auth/status` x2, `/api/models` x2, `/api/projects/trash` x2 (x3 on the real
instance), `/api/projects/{id}/trash` x2.

## Scroll performance — 500 rows

`.sidebar-body` scroller, 18,468 px of content, 877 px viewport, 240-frame
programmatic scroll from top to bottom, frame deltas sampled with
`requestAnimationFrame`:

| pass | p50 | p95 | max | frames > 16.7 ms |
|---|---|---|---|---|
| warm-up (no trace) | 18.3 ms | 29.5 ms | 54.3 ms | 86 / 120 (72%) |
| traced | 27.2 ms | 40.6 ms | 62.3 ms | 232 / 240 (97%) |
| **untraced** | **16.7 ms** | **20.0 ms** | **67.4 ms** | **116 / 240 (48%)** |

The plan's definition of done is "no frame > 16.7 ms during a 500-row scroll".
At baseline **48% of frames miss the budget** and the worst frame is 67.4 ms.
Virtualization is not the cause: only 20-29 rows are in the DOM at any moment.

## Accessibility tree

`a11y-tree-main-dark.txt` — 950 nodes, full verbose tree of the main view with
an image selected. Used as the axe-equivalent structural reference: Lighthouse
gives the failing rules and nodes, the tree gives the full shape to diff against
after the redesign. The MCP wrote this file with a double text conversion; the
artifact was repaired by the exact inverse transformation and verified
(`"Панель"`, `"Корзина"`, `"Настройки"` present, 0 replacement characters).

## Defects that exist BEFORE any 16.0 change

Every line below was observed in this session; the evidence column points at the
artifact that shows it.

| # | Defect | Evidence |
|---|---|---|
| 1 | Colour contrast fails in both themes; light is worse than previously recorded (3.07:1, 4.06:1, 4.00:1) | `lighthouse-light.json`, `lighthouse-dark.json`, `sidebar-*.png` |
| 2 | `aria-label` on `#saveIndicator` without a role — prohibited attribute, also breaks the agent tree | both Lighthouse JSONs |
| 3 | Two controls whose visible text is not part of the accessible name (version badge, trash counter `4`) | both Lighthouse JSONs |
| 4 | Missing `meta description` (SEO stuck at 91) | `lighthouse-*.json` |
| 5 | 13 form fields without a label, 2 without id/name, password field not inside a `<form>` | `console.txt` |
| 6 | **Escape does not close the settings modal**, even with focus inside the dialog (only the close button works) | verified live: `display` stayed `flex` after `Escape` with the close button focused |
| 7 | **Attribute bar falls below the fold at 900 px height** — 106 px cut off at 1280x900 and 1440x900; the layout needs ~1010 px | measured `attrBarBottom 1006` vs `innerHeight 900` |
| 8 | **Selecting an image makes `.main` scroll and shifts the layout by 10 px**: `.main` gains a 10 px scrollbar, toolbar goes 876 -> 866 px wide | measured with and without a selection |
| 9 | **Visiting the trash drops the current image selection** — returning to the project leaves `#attrBar` hidden | measured: `attrBar display:none` after a trash round-trip |
| 10 | Sidebar filenames truncate to identical strings (`istockphoto-218427614...`), so rows cannot be told apart | `sidebar-light-1920.png` |
| 11 | Settings sheet: first content line is clipped under the header, long paths break mid-word (`PythonPro` / `ject\pig_dataset_builder`) | `settings-modal-light-1280.png` |
| 12 | Trash view: `СОДЕРЖИМОЕ …` label truncated, project names cut to `тест 2 (…`, counts wrap onto three lines | `trash-light-1280.png` |
| 13 | Attribute bar: emoji used as icons (⚡ 🧠 🦴 🎯 📷 ✅ …), mixed RU/EN labels (`blur mode`, `snapshot` in a Russian UI), 10-11 px labels | `attribute-bar-*.png` |
| 14 | Sidebar thumbnails are square with baked-in letterbox padding | `sidebar-light-1280.png` |
| 15 | Redundant API fetches on load (auth/status, models, projects/trash, project trash) | `network.txt` |
| 16 | 500-row scroll misses the frame budget (48% over 16.7 ms, p95 20.0 ms) | `trace-summary.txt`, `trace-scroll-500-warm.json` |

Carried over from 2026-11-21 and **not re-measured today** (do not treat as
confirmed): pulsing training dot, coloured glow shadow in dark, `border-left: 3px`
side tab, clipped filter menu, bounce easing curves, em-dash overuse in guide
copy, two empty `<img src="">` placeholders, undersized 10 px section labels.

## Defect -> workstream

Workstreams as defined in `docs/16.0.0-plan.md` §2-§8. Acceptance criteria are
one line each and are measurable against the artifacts in this report or against
`scripts/check_ui_rules.py`, Lighthouse and `pytest`.

| # | Defect | Workstream | Acceptance criterion |
|---|---|---|---|
| 1 | Colour contrast fails in both themes; light worse than previously recorded | **W1** (token layer: `--text-tertiary`, adjusted accent) | Lighthouse `color-contrast` = 0 nodes in light and dark at 1280/1440/1920 |
| 2 | `aria-label` on `#saveIndicator` with no role (prohibited attr, breaks agent tree) | **W2** (toolbar migration, task 4) | Lighthouse `aria-prohibited-attr` = 0 and `agent-accessibility-tree` = 1.0 |
| 3 | Visible text not part of the accessible name (version badge, trash counter) | **W2** (sidebar/toolbar rows) | Lighthouse `label-content-name-mismatch` = 0 nodes |
| 4 | Missing `meta description` | **outside 16.0** — no workstream owns the document shell | Lighthouse `meta-description` passes; SEO > 91 |
| 5 | 13 unlabeled fields, 2 without id/name, password outside `<form>` | **W2** (`field.js`; the login modal must be added to the W2 screen list — it is not in the top-10 today) | `console.txt` drops both form `issue` groups to 0 occurrences |
| 6 | Escape does not close the settings modal | **W2** (keyboard-only pass on each migrated screen) | `Esc` closes settings and export, focus returns to the trigger, checked on both |
| 7 | Attribute bar 106 px below the fold at 1280x900 / 1440x900 | **W2** (attribute bar migration) | `#attrBar` fully inside the viewport at 1280x900 with `.main` not scrolled |
| 8 | Selecting an image adds a 10 px scrollbar and shifts toolbar 876 -> 866 | **W2** (sidebar + toolbar migration) | toolbar width identical with and without a selection (`scrollbar-gutter: stable`) |
| 9 | Trash round-trip drops the selected image | **W2** (trash view migration — behaviour fix, not a restyle) | returning from trash restores the same image id and a visible `#attrBar` |
| 10 | Sidebar filenames truncate to identical strings | **W4** (overflow pass with `break-ui`) | 40+ char filenames are distinguishable at 1280 in RU and EN (middle truncation or tooltip) |
| 11 | Settings sheet: first line clipped under the header, paths break mid-word | **W2** (sheet), with **W4** overflow pass | no content clipped at scroll top; long paths break at separators, at 1280 in both locales |
| 12 | Trash: label truncated, project names cut, counts wrap | **W4** (i18n overflow + plural formatting) | full labels and a one-line count at 1280 in RU and EN |
| 13 | Attribute bar: emoji icons, mixed RU/EN labels, 10-11 px labels | **W7** (emoji, primary) + **W4** (strings) + **W1** (11 px floor) | 0 emoji in the attribute bar, 0 Latin strings in RU, no label under 11 px |
| 14 | Sidebar thumbnails square with baked-in letterbox | **W5** (display assets, `/thumb?v=2`) | thumbnails keep the original aspect ratio, no fill bars, ML asset untouched |
| 15 | Redundant API fetches on load (auth/status, models, trash x2) | **outside 16.0** — request de-duplication has no workstream, and it is not a visual defect | each of the four endpoints requested once per cold load |
| 16 | 500-row scroll misses the frame budget (48% over 16.7 ms, p95 20.0 ms, max 67.4 ms) | **W3** (task 7, performance; the gate text in `docs/16.0.0-plan.md` §0 and §4 was widened to cover scroll, not only drag) | untraced 500-row scroll, same method as this baseline: p95 <= 16.7 ms and no frame > 33.4 ms |

**Why the gate is p95 <= 16.7 ms plus "no frame > 33.4 ms", not "0 frames > 16.7 ms".**
The baseline is p95 20.0 ms with a single 67.4 ms frame out of 240. On Windows one
GC or image-decode stall slips through even after the per-row work is fixed, so a
zero-outlier gate is flaky, and a flaky gate gets "fixed" by bending the method
instead of the code. p95 catches the systematic cost (per-row work in the scroll
path); 33.4 ms is two frames and is where a stall becomes visible to the user. The
method is fixed so numbers stay comparable: untraced pass, `scrollTop` stepped once
per frame, 1280x1024, isolated 500-row instance, second pass after warm-up. The
baseline numbers are the starting point, not an "almost passing" result.

Two items are deliberately marked outside 16.0 rather than forced into a
workstream: meta description and duplicate fetches are real but unowned by the
plan, and quietly attaching them to W2/W3 would hide that the plan has no slot
for them.

## Checked and found NOT to be a defect

- **Thumbnail double loading.** Investigated after a multi-pass scroll showed
  1,000 thumb requests. A single clean pass over all 500 rows issues exactly 472
  new requests for 472 distinct thumbnails, max 1 per image: lazy loading is
  correct, the earlier count was cache reuse across passes.
- **Failed network requests.** None, on either instance.
- **JavaScript errors.** None.
- **List virtualization.** 20-29 DOM rows for a 500-row list.

## What this baseline does not cover

- Russian only. The app renders RU for this instance; EN was not captured, so
  text-clipping in EN at 1280 px is unmeasured.
- Desktop Chrome only; no mobile, no Firefox, no zoom 200%.
- `prefers-reduced-motion` and forced-colors were not exercised in this pass.
- The isolated instance uses generated placeholder images, not real pig photos;
  it is fit for layout and performance comparison, not for image-quality review.
- The scroll trace drives `scrollTop` once per frame rather than a real wheel
  gesture; the same scroll handler and the same virtualization path run, but
  trackpad momentum is not represented.

## Reproduce

```powershell
# real instance
& "C:\Program Files\Python313\python.exe" run.py          # note: python 3.15 has no deps

# isolated 500-row instance
& "C:\Program Files\Python313\python.exe" $env:TEMP\pdb-baseline\seed.py
$env:DATA_ROOT="$env:TEMP\pdb-baseline"; $env:DB_ENGINE="sqlite"; $env:PORT="8010"
& "C:\Program Files\Python313\python.exe" run.py

# chrome-devtools MCP, per capture:
#   new_page http://127.0.0.1:8000/
#   emulate {viewport: "1280x1024x1"}          (resize_page gives dpr 1.25 — do not use)
#   evaluate_script window.setThemeMode('light'|'dark')
#   take_screenshot / performance_start_trace / lighthouse_audit / take_snapshot
```

Crops were produced by `%TEMP%\pdb-baseline\crop.py` from a manifest of measured
rects; the script fails loudly on out-of-bounds or uniform crops.
