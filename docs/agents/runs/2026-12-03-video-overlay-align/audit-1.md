# audit-1 — 2026-12-03-video-overlay-align (code audit, round 1)

- **Auditor:** code-auditor (independent)
- **Base commit:** `6ddd50a`
- **Diff audited:** working tree, `index.html` + `style.css` (uncommitted)
- **Audit plan:** code+visual — this report covers the code half only.

## Verdict

`PASS WITH NOTES`

No P0/P1/P2. Two P3 notes (inert inset declarations, no regression test) and one
environment note (`:8010` was not listening when this audit ran). Acceptance 2
and 3 are rendering measurements and remain the visual auditor's to close; the
box-model derivation below shows the geometry is exact by construction, and the
implementer's numbers are internally consistent with it.

## Findings

| id | severity | file:line | what | why it matters | suggested direction |
|---|---|---|---|---|---|
| F1 | P3 | `style.css:3538-3540` | `right: var(--modal-pad)` and `bottom: 0` are inert: with `left`, a definite `width` and `right` all set, the box is over-constrained and `right` is ignored (same for `bottom`/`height`). | Harmless today — the used right edge is `left + width`, which is exactly the video edge. But the three declarations imply the box is anchored on both sides, so a later editor could delete `width` believing `left/right` are enough and silently restore the intrinsic-bitmap sizing (the original bug). | Either drop `right`/`bottom`, or keep them with one comment word (`inert: width/height resolve the box`; they are the correct fallback under `direction: rtl`). |
| F2 | P3 | `tests/` (absent change) | No regression test pins `#videoPlayerCanvas` to `class="vp-canvas"` and no `style`. | `AGENTS.md` §7 asks for a regression test; the brief's ownership list (`index.html` + `style.css`, "No other path") forbade adding one, so this is not a breach. Consequence: the class can be renamed or dropped with every counter still green — `inline_css` only proves no inline style came *back*, not that the class survived. | Follow-up brief: one assertion in `tests/test_shell_contract.py` that `#videoPlayerCanvas` has no `style` attribute and carries `vp-canvas` (the implementer proposed the same in "Next-step risk"). |

## Deviation review

**Claim:** the brief's `width: auto; height: auto` was replaced with
`width: calc(100% - var(--modal-pad) - var(--modal-pad)); height: 100%`.
**Judgement: correct and necessary. No acceptance bullet fails because of it.**

A canvas is a replaced element, so for an absolutely positioned replaced box an
`auto` width is substituted with the intrinsic (bitmap) width, *not* solved from
`left`/`right` (CSS 2.1 §10.3.8 → §10.3.7). The literal rule would therefore give
a box of `canvas.width` px — 1304 in the implementer's 1540-wide window where the
video content box is 1304.4 — and, worse, the box would not follow a viewport
resize until `draw()` re-runs, because `canvas.width` only changes inside
`draw()`. It would also create a layout feedback edge (`canvas.width = W` → CSS
box changes) that the explicit width removes. The brief's *outcome* ("the canvas
box equals the video content box", Goal; acceptance 2/3) is what the deviation
implements; the brief's Ownership section never prescribes the declarations, and
`draw()` is untouched, so no non-goal is crossed.

### Box model — the crux, with the containing block spelled out

Verified in source:

- `index.html:1094` — the player `.modal` carries an inline `padding:16px`; the
  `--modal-pad` custom property is untouched by that inline style and stays
  `24px` (`style.css:1224`).
- `style.css:1234-1237` — `.modal > *:not(.modal-body):not(.logs-body) {
  padding-left: var(--modal-pad); padding-right: var(--modal-pad); }`. This is
  the only `.modal > *` rule in the file (grep: 1 hit).
- `index.html:1101` — the wrapper is a **direct** `.modal` child with no class
  and an inline style of `position:relative; background:#000;
  border-radius:12px; overflow:hidden;`. No inline padding, no border, no
  other rule targets it. So: padding-left/right = **24 px**, padding-top/bottom
  = **0**, border = 0.
- `index.html:1102` — the video is `width:100%; display:block; max-height:75vh`
  and is the wrapper's only in-flow child, so the wrapper's content box *is* the
  video border box `W_c × H_c`, and the wrapper's content height is the video
  height.
- `index.html:1128` — the canvas is a child of that wrapper; the wrapper is
  positioned, so the canvas's **containing block is the wrapper's padding box**
  (not the content box, not `.modal`).

Let `p = 24px`. Padding-box width `P = W_c + 2p`; padding-box height `= H_c`
(no vertical padding). For an absolutely positioned box **every percentage,
including percentages inside `calc()`, resolves against the containing block —
i.e. the padding box — so `100%` is `P`, not `W_c`.** This is the crux and it is
what makes the rule correct:

```
left   = p                    -> video content left     (offsets are from the padding edge)
width  = calc(100% - 2p)      -> (W_c + 2p) - 2p = W_c  -> exactly the video width
right edge = left + width     -> p + W_c = video content right
top    = 0                    -> video content top      (no vertical padding)
height = 100%                 -> padding-box height = H_c = video height
```

- `* { box-sizing: border-box }` (`style.css:166`) makes `width` the border-box
  width; the canvas has no border or padding, so border box = content box and the
  result is unchanged.
- The three-way constraint (`left`, `width`, `right` all definite) is
  over-constrained; `right` is the ignored side in LTR and `bottom` in the
  vertical axis, which is why F1 exists but also why the result is *exactly*
  `left + width` at any width, fractional included (e.g. 1214.4).
- The bitmap is sized from `el.clientWidth/clientHeight` (`js/main.js:3939-3941`)
  — integer-rounded values of the same layout box, so the layout scale is
  1.0000 and the residual is a sub-pixel rounding of <1 px at the right/bottom
  edge (0.4 px at 1920; 0.03 %), not a 1.04× stretch. That is inside acceptance
  2's ±1 px and acceptance 3's 1 px.
- No feedback loop: `width`/`height` are definite, so changing `canvas.width`
  cannot change the CSS box.

Vector check against the implementer's numbers: old canvas widths 1118 / 1262 /
1694 are exactly the video widths 1070 / 1214 / 1646 **+ 48** — the padding box,
as the brief predicted — and the new column equals the video column. The
reported wrapper at 1440 (`88.8, 129.5, 1262.4 × 675`, video at `x=112.8`) is
consistent with `p = 24` and with `P = W_c + 48`. The measurements match the
model; the model alone already proves exactness.

## Acceptance

| # | Bullet | Result | Evidence |
|---|---|---|---|
| 1 | No inline `style` on `#videoPlayerCanvas`; one named class in `style.css` using `var(--modal-pad)` for the horizontal inset; no raw 24px, no hex, no `!important` | **pass** | `index.html:1128` is `<canvas id="videoPlayerCanvas" class="vp-canvas"></canvas>` — id kept, `style` gone, nothing else on the line changed. `style.css:3535-3544` is the only `.vp-canvas` rule (grep: 1 hit in CSS, 1 in HTML); it uses `--modal-pad` three times (`left`, `right`, `width`). Block grep: `!important` false, hex false, `24px` false, no `transition`/`animation`. |
| 2 | `canvas.clientWidth === videoPlayerEl.clientWidth` and heights equal (±1 px) at 1280/1440/1920; bitmap = CSS box (1.000, not 1.04) | **not verifiable by code audit** — rendering, owned by `visual-auditor` | No layout engine ran here: `:8010` is not listening (`Test-NetConnection 127.0.0.1:8010` → False; only `:8000` is up) and I may not start/restart a server. Static evidence: the derivation above proves the CSS box is `W_c × H_c` at every width, and `draw()` derives the bitmap from the same box (`js/main.js:3939-3941`), so scale = 1.0000 ± sub-pixel. The implementer's 1070/1070, 1214/1214, 1646/1646 are consistent with it, but they are a claim, not my measurement. |
| 3 | Rendered box edges align within 1 px at left / centre / right; the ±24 px drift is gone | **not verifiable by code audit** — rendering, owned by `visual-auditor` | Same environment limit. By construction the left edge is the wrapper's own padding (`left = --modal-pad` ≡ the wrapper's `padding-left`), so the −24 px offset cancels exactly; the right edge is `left + width = W_c`; the centre is unchanged. The old horizontal stretch (`P / W_c` = 1.0399/1.0448) is structurally gone because the box no longer spans the padding box. |
| 4 | Nothing else moves: modal size, radius/overflow, controls, video fill; both themes; playback; Escape | **pass (static part) / not verifiable (rendering part)** | The canvas is absolutely positioned and contributes no in-flow box, so its geometry change cannot move the modal, wrapper, video or `.vp-controls`; the wrapper's height still comes from the in-flow video. `index.html:1101` (radius 12px, `overflow:hidden`, black background) and `style.css:3509-3519` (`.vp-controls`) are untouched; `.vp-canvas` declares no colour, so no dark-theme value is owed. `pointer-events: none` is retained (`style.css:3543`) and `.vp-controls` keeps `pointer-events: auto` (`style.css:3513`), so clicks reach the controls. Note the prompt's "controls later in the DOM" is inverted: the controls (1103-1127) *precede* the canvas (1128), exactly as before the change; painting order is unchanged and hit-testing is unaffected because the canvas is pointer-transparent. Themes, playback continuity and Escape: `visual-auditor`. |
| 5 | `check_ui_rules.py` no counter above preflight (`inline_css` 286→285, `main_js_lines` 11811); `check_i18n.py` 0; `test_shell_contract.py` green; id set unchanged | **pass** | `check_ui_rules.py`: `emoji 0 | inline_css 285 | important_css 64 | patch_tags 265 | raw_hex_css 48 | cyrillic_html 0 | window_globals 513 | main_js_lines 11811`, `OK: no UI debt regression` — all ≤ preflight (286/64/265/48/0/513/11811). Baselines are untouched (300 / 267 / 79 / 516 / 12306), so no `--write-baseline` was used. `check_i18n.py`: `OK: no new untranslated strings (legacy baseline: 0)`. The four test files: `135 passed in 22.05s`. |

## Commands

| command | result |
|---|---|
| `git status --short` | `M index.html`, `M style.css`, `?? docs/agents/runs/2026-12-03-video-overlay-align/` (reports only) |
| `git diff --stat` | `index.html \| 2 +-`, `style.css \| 20 ++++++++++++++++++++`, `2 files changed, 21 insertions(+), 1 deletion(-)` |
| `git diff --numstat` | `1 1 index.html`, `20 0 style.css` |
| `git diff --quiet 6ddd50a -- js/main.js` | exit 0 (byte-identical); `git hash-object js/main.js` = `6ddd50a:js/main.js` = `60583f80213755500583d88df80555dff12564c5` |
| `git diff --check` | exit 0, no whitespace errors; `style.css` stays UTF-8/CRLF, no BOM, `×` in the comment is U+00D7 |
| `python scripts/check_ui_rules.py` | `emoji 0 \| inline_css 285 (baseline 300, −15) \| important_css 64 \| patch_tags 265 \| raw_hex_css 48 \| cyrillic_html 0 \| window_globals 513 \| main_js_lines 11811` → `OK: no UI debt regression.` exit 0 |
| `python scripts/check_i18n.py` | `OK: no new untranslated strings (legacy baseline: 0)` exit 0 |
| `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py` | `135 passed in 22.05s` |
| `npm run test:js` | `tests 261 \| pass 261 \| fail 0 \| cancelled 0 \| skipped 0 \| todo 0 \| duration_ms 1121.1997` |
| `npm run typecheck:features` | `tsc --noEmit -p tsconfig.features.json`, no diagnostics, exit 0 |
| `Test-NetConnection 127.0.0.1:8010` | False (not listening); `netstat` shows only `127.0.0.1:8000` LISTENING. Nothing started or stopped by me. |
| `python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/16.1.0-interpolation-plan.md` | see below; equals the orchestrator's pre-audit value |

## Tree-SHA256

```
sha256:c59640371dd768dc0abef7dcdc663b9defb66551909223202896c0166dc71911
```

Recomputed after reading the tree; identical to the value the orchestrator
recorded before the audit, so nothing outside the two product files moved.

## Scope creep

`none`.

- Product paths touched: `index.html` (1 line: `style` → `class`, same id, same
  DOM position) and `style.css` (+20: one comment + one `.vp-canvas` block,
  placed inside the existing video-player section). Exactly the brief's
  ownership list.
- `js/main.js` is byte-identical to `6ddd50a` (blob hash match), so `draw()`,
  `_annBboxToVideo` and the player lifecycle are untouched — no non-goal crossed.
- No test, doc, token, id, manifest or baseline changed; no new class collides
  (`vp-canvas`: 2 hits total, the HTML use and the rule); no `#videoPlayerCanvas`
  reference exists in `tests/` or `docs/design/apple-pro-shell/action-manifest.json`,
  so no stale guard needs regenerating.
- Untracked `docs/agents/runs/2026-12-03-video-overlay-align/` holds the brief,
  the implementer report, the journal and the ignored `screens/` — run evidence,
  not product code.

## Notes for the owner

1. `:8010` was down for this audit (`connect` refused; only `:8000` listens) even
   though the journal records step 3 as restarted. The visual half cannot run
   until it is back; I did not start anything.
2. Acceptance 2/3 hinge on the visual auditor's measurement, not on this report;
   the derivation says they will land at 0.0 px, ±0.4 px of bitmap rounding at
   the far edge.
3. F2's one-line shell-contract assertion is worth its own trivial brief — the
   ratchet alone cannot notice the class disappearing.
