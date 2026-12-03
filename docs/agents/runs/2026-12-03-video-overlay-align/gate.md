# Final gate — 2026-12-03-video-overlay-align

Run by the orchestrator in the foreground on the audited tree, before the commit.
Interpreter: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`.

Tree-SHA256 before and after the gate:
`sha256:c59640371dd768dc0abef7dcdc663b9defb66551909223202896c0166dc71911` —
identical to the value the code-auditor recomputed in `audit-1.md`.

## Commands

```
> pytest -q -m "not slow and not ml"
1118 passed, 2 skipped in 306.98s (0:05:06)
SKIPPED [1] tests\test_imports.py:76: symlink not supported
SKIPPED [1] tests\test_keypoint_schema_history.py:924: symlinks are not available here (WinError 1314)
EXIT=0
```

```
> pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py
135 passed in 21.39s
EXIT=0
```

```
> python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             285       300     -15
important_css           64        64       0
patch_tags             265       267      -2
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11811     12306    -495

OK: no UI debt regression.
EXIT=0
```

`inline_css` 285 ≤ preflight 286 (the removed inline style), `main_js_lines`
11811 == preflight, every other counter unchanged.

```
> python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
EXIT=0
```

```
> npm run typecheck:features
> tsc --noEmit -p tsconfig.features.json
(no diagnostics)
EXIT=0
```

```
> npm run test:js
ℹ tests 261 | pass 261 | fail 0
EXIT=0
```

## Audit verdicts

| Auditor | Verdict | P0 | P1 | P2 | P3 |
|---|---|---|---|---|---|
| code-auditor | PASS WITH NOTES | 0 | 0 | 0 | 2 |
| visual-auditor | PASS WITH NOTES | 0 | 0 | 0 | 3 |

The deviation from the brief (`width: calc(100% - 2 × var(--modal-pad))` instead
of `width: auto`) was reviewed on the geometry and accepted: a canvas is a
replaced element, so `auto` resolves to the bitmap size, and `100%` resolves
against the wrapper's padding box, which makes the box land exactly on the video's
content edges at every width.

Rendering measurements (visual audit): canvas box == video box at 1280/1440/1920
(1070×600, 1214×675, 1646×810, 0 px difference); drawn box vs stored box mapped
onto the video: Δ 0.00 px at left/centre/right, width ratio 1.00000 (was
−24/+24 px and 1.0449×); modal, radius, clipping and controls unchanged; light
and dark identical; playback and Escape intact.

Deferred P3s: the inert `right`/`bottom` declarations on `.vp-canvas` (the
`width` governs; the comment warns), a sub-pixel 1.0003 scale from the fractional
`90vw` layout, and two pre-existing player notes (controls span the padded
wrapper; `.vp-controls` is revealed by a selector that cannot match). No P2.

## Pre-commit check

`git status --short` shows only `index.html`, `style.css` and the run folder.
Tree hash unchanged after the gate. Nothing staged with `git add -A`.
