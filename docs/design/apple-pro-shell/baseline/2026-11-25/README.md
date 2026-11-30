# Phase 0 baseline — 2026-11-25

Evidence captured before any Apple Pro shell work. Nothing in this folder is a
design target; it is the "before" half of the comparison. Product code was not
changed in Phase 0.

Contract: [`../..`](../..) (`README.md`, `decisions.md`, `inventory.md`,
`action-manifest.json`) and [`../../../adr/0021-apple-pro-shell.md`](../../../../adr/0021-apple-pro-shell.md).

---

## 1. Capture identity

| Field | Value |
|---|---|
| Date | 2026-11-25 |
| Commit | `3c8c85099318eba9337c57b1058df840b271f5ad` — `docs(shell): add Apple Pro shell pack and ADR-0021` |
| Branch | `V16-Beta` |
| Working tree at capture | clean; no product code touched by Phase 0 |
| App | `python run.py` → `http://127.0.0.1:8000` |
| Interpreter | `C:\Program Files\Python313\python.exe` (3.13.1) |
| Browser | Chrome `158.0.8127.37`, DPR 1, via chrome-devtools MCP |
| Locale | EN (string catalogue untouched); dataset names are RU |
| Data | repository `data/dataset.db`: project `тест свиней` (32 images, 31 annotated), image `#323` with 2 boxes, trash: 15 images in 3 projects |

The interpreter matters: `python` on `PATH` is 3.15.0 and has no project
dependencies (`fastapi` missing), so the suite must be run with 3.13.
See §3.

---

## 2. Screenshots

Viewport emulation `WxHx1`; every shot is the viewport, not the full page.
Theme was switched through the app's own control (`#themeSegment` →
`setThemeMode`), not by editing CSS.

| File | Viewport | Theme | State | What it shows |
|---|---|---|---|---|
| `1280x800-light-selected.png` | 1280×800 | light | image selected, box selected | floating toolbar card wrapping to 2 rows, ~340px sidebar, canvas, `#attrBar` card with `selected: 1` |
| `1280x800-dark-selected.png` | 1280×800 | dark | image selected, box selected | same layout, dark tokens |
| `1280x800-light-empty.png` | 1280×800 | light | nothing selected | canvas empty state "Pick an image on the left or drop files here", hint block, no `#attrBar` |
| `1280x800-dark-empty.png` | 1280×800 | dark | nothing selected | same, dark |
| `1280x800-light-trash.png` | 1280×800 | light | trash view | `TRASH` header, "3 projects · 15 images in trash", trash project rows, trash image rows |
| `1280x800-dark-trash.png` | 1280×800 | dark | trash view | same, dark |
| `1440x900-light-selected.png` | 1440×900 | light | image + box selected | toolbar still wraps (one stray icon on row 2) |
| `1440x900-dark-selected.png` | 1440×900 | dark | image + box selected | same, dark |
| `1920x1080-light-selected.png` | 1920×1080 | light | image + box selected | toolbar **one** row (53.6px), hint block visible |
| `1920x1080-dark-selected.png` | 1920×1080 | dark | image + box selected | same, dark |

How the state was produced:

- Image: real click on the first `.img-row` (`#323`).
- Box: `pointerdown` at the centre of the box's `.box-edge-n` hit strip. `.box`
  itself is `pointer-events: none`, so the edge strip is the surface a user
  click lands on. The event was dispatched from the page (synthetic, not
  browser-generated); the handler it enters is `main.js`'s real canvas one —
  `selected: 1`, animal ID `2` in the attr bar.
- The images list was then scrolled to `scrollTop = 0` so the sidebar shows
  Projects → Upload → Images in every frame; on a real click the app scrolls the
  selected row into view and hides the Projects header.

---

## 3. Command results at the baseline commit

Run from the repository root. `$PY = C:\Program Files\Python313\python.exe`.

| Command | Result |
|---|---|
| `$PY -m pytest -q -m "not slow and not ml"` | **486 passed, 3 skipped** in 81.30s |
| `$PY -m pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py` | **18 passed** in 6.14s |
| `$PY -m ruff check .` | **All checks passed!** |
| `$PY scripts/check_ui_rules.py` | **OK: no UI debt regression.** (exit 0) |
| `$PY scripts/check_i18n.py` | **OK: no new untranslated strings (legacy baseline: 0).** (exit 0) |
| `npm run typecheck:features` | exit 0, no diagnostics |

Skips in the fast suite: `tests/test_health.py` ×2
(`prometheus-fastapi-instrumentator not installed`), `tests/test_imports.py`
(`symlink not supported`).

UI-rules ratchet at capture:

```
rule                   now  baseline   delta
emoji                    0         0       0
inline_css             300       300       0
important_css           78        78       0
patch_tags             267       267       0
raw_hex_css             79        79       0
cyrillic_html            0         0       0
window_globals         516       517      -1
main_js_lines        12383     12421     -38
```

### Interpreter trap (recorded, not fixed)

`python -m pytest -q -m "not slow and not ml"` with the `PATH` interpreter
(Python 3.15.0) fails collection:

```
ERROR collecting tests/test_annotation_id_stable.py
E   ModuleNotFoundError: No module named 'fastapi'
...
!!!!!! Interrupted: 67 errors during collection !!!!!!
67 errors in 5.57s
```

That is a missing local environment, not a regression: the same tree is green on
3.13. Phase 1+ verification must call the 3.13 interpreter explicitly.

### New guardrail

`tests/test_shell_contract.py` (added by this baseline) — **12 passed** on both
3.13 and 3.15, 0.95s. It asserts: unique ids in `index.html`; every non-empty
manifest `id` present exactly once; every manifest `data-action` present;
`#trashToggleBtn`, `#saveIndicator`, `#saveIndicatorText`, `#attrBar`,
`#tagChipsBar` exactly once; `.attr-actions` inside `#attrBar`;
`#pipelineBtn` carries `c-button--primary`; exactly 19 toolbar entries and each
one (id + action) in `index.html`, with the action on the same node as the id.

Deliberately **not** asserted in Phase 0: `#attrBar`/`#tagChipsBar` inside
`#inspector` — that is a Phase 4 assertion.

---

## 4. Performance baseline

See §4.1. Method is the existing `tests/e2e/perf-m4.mjs` (unmodified): 1280×1024,
isolated 501-image instance on `127.0.0.1:8010`
(`DATA_ROOT=%TEMP%\pdb-baseline`, `DB_ENGINE=sqlite`), idle rAF next to the
measured path, 4× CPU for the drag.

### 4.1. Setup

```
DATA_ROOT=%TEMP%\pdb-baseline   DB_ENGINE=sqlite   PORT=8010
C:\Program Files\Python313\python.exe run.py
chrome.exe --remote-debugging-port=9222 --user-data-dir=%LOCALAPPDATA%\pdb-chrome-debug
           --disable-backgrounding-occluded-windows --disable-renderer-backgrounding
           --disable-background-timer-throttling
node tests/e2e/perf-m4.mjs        # CDP_URL/ E2E_URL defaults: 9222 / 8010
```

Isolated instance contents at capture: 503 image rows, 2 trashed (501 active),
424 annotations. The script was not modified.

### 4.2. Results

```
idle     p50 17.9  p95 18.6  max 18.7  n=119
scroll #1 p50 17.8  p95 18.3  max 18.8  >33.4 0  n=240
scroll #2 p50 17.7  p95 18.3  max 18.6  >33.4 0  n=240
scroll #3 p50 17.8  p95 18.2  max 18.6  >33.4 0  n=240
idle 4x  p50 17.8  p95 18.4  max 20.0
drag 4x  p50 17.6  p95 18.2  max 18.6  >33.4 0  n=95
```

Reading: p50 ≈ 17.8 ms is the idle rAF cadence of this display, so the 500-row
scroll and the 4× drag sit **at the environment floor** — nothing to gain on the
current path, and nothing to lose against it. Phase 5/6 compares to these lines,
not to 16.7 ms.

First attempt hung with no output: the debug Chrome was occluded and paused
`requestAnimationFrame`, so the sampler never resolved. The relaunch added the
three anti-throttling flags above; saw only environment noise (`idle 4x max 20.0`).

---

## 5. Facts worth knowing before Phase 1

Observed in the screenshots, not interpreted as defects:

1. The toolbar is a floating card inside the content column, not a full-width
   bar, and it wraps to a second row at 1280 and 1440 (one stray icon). At 1920
   it is a single 53.6px row.
2. `#attrBar` is a card at the bottom of `.main`; `#tagChipsBar` sits under it
   and only renders a "No tags — create the first one: + Tag" line.
3. There is no rail, no inspector, no `More` menu yet — Phases 2–4.
4. The save indicator dot is the 16px badge at the top-right of the Save button.
5. `#emptyState` is the canvas placeholder; the shortcut `hint` block is visible
   under it in every state.
6. Sidebar width is ~340px (not the 248px of the target spec) and it stays
   visible at every tested width.

---

## 6. Gaps and non-captures

| Not captured | Why |
|---|---|
| 1024 width, RU-locale frames | Out of the Phase 0 brief; 1024 becomes load-bearing in Phase 6. |
| Rail, inspector, More, `data-shell-mode` states | Do not exist in the product yet. |
| Reduced-motion frames | Phase 5 scope; the current global override is still in `style.css`. |
| PNGs in git | Untracked on purpose: committing screenshots needs the owner's explicit approval. Paths above are stable for re-capture. |
| `docs/references animations/ui-*.html` | The brief expected three untracked files; they are absent from this checkout (`working tree clean`), so nothing was staged or deleted. |
