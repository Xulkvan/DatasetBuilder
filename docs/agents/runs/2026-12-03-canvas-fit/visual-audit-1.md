# canvas-fit — visual audit, round 1

- **Brief:** `docs/agents/runs/2026-12-03-canvas-fit/brief.md` (§5, `## Acceptance`)
- **Base commit:** `f94acc8` · **Instance:** `http://127.0.0.1:8010` (served by the orchestrator; not restarted)
- **Round:** 1 · **Date:** 2026-12-03
- **Tooling:** Playwright (isolated Chromium) for layout, real pointer drags and screenshots; real DOM state for every assertion. No `:8000` contact.

## Vision

`ok` — `scripts/fixtures/vision/probe-2.png` reads exactly **`KILO-3`**.

## Verdict

**FAIL** — one P1: at 1024×700 with the inspector open the fixed inspector drawer covers part of the photo and the hint row. Every other acceptance state passes.

## Environment

- `http://127.0.0.1:8010` answered `200` throughout; build is the implemented tree (`V16.1.0`, canvas-fit present).
- Viewports: 1280×800, 1440×900, 1920×1080, 1024×700. Themes: light and dark (switched through the real `#themeSegment` control). Locales: RU and EN (switched through `#langSegment`). Reduced motion: `prefers-reduced-motion: reduce` emulated.
- Demo data: project 1 (`Baseline 500`); square = image 516 (`interp_v_0.jpg`, 640×640), 16:9 = image 7 (`baseline_0007.jpg`, 1920×1080), 9:16 = image 503 (`tall-9x16.jpg`, 1080×1920). Images selected through the app's own `selectImage`.
- Harness note: the automation tab runs at ~2 Hz `requestAnimationFrame` (measured 2 frames in 1007 ms). The refit is rAF-coalesced by design, so it lands a few hundred ms after a programmatic resize in this harness; every number below is the settled state. The implementer's `implement-frontend.md` §Verification reports the same hidden/occluded-tab rAF behaviour.

## Acceptance re-check

| # / brief bullet | Result | Evidence |
|---|---|---|
| 1. 1280×800, inspector open, square, light: no scroll, photo + shadow inside, hints below and outside host, badge 100% | **pass** | `screens/1-1280-open-square-light.png` — photo card centred with the whole test pattern visible, hints row below it, badge `100%`. Measured: host 649.6×537.1, `scrollWidth−clientWidth = 0`, `scrollHeight−clientHeight = 0`, card 529×529 at (356.3, 72.1) fully inside, photo 487.4 px, `#hintBlock` at y 617.1–792.0 and **not** a descendant of `#canvasHost`, badge `100%`. |
| 2. Same at 1440×900 and 1920×1080, inspector closed and open | **pass** | `screens/1-1440-closed-light.png`, `screens/1-1440-open-light.png`, `screens/1-1920-open-light.png` — the photo, card and hints are all visible at both widths; 1920 closed was measured but not screenshotted (8-image cap). Numbers: 1440 closed host 1109.6×669.1 / open 809.6×669.1, photo 619.4, scroll 0×0; 1920 closed host 1589.6×849.1 / open 1289.6×849.1, photo 799.4, scroll 0×0; card inside and badge `100%` in all four. |
| 3. 1024×700, inspector open: still fully visible, no clipped hints, no overflow | **fail** | `screens/1-1024-open-light.png` — the fixed 300 px inspector (x = 724, `position: fixed`, `z-index: 40`, opaque) starts over the photo; the card's right **39.3 px** and the photo's right **18.5 px** are behind it, and **188.8 px** of the 760 px hint block is behind it, so hint lines are cut mid-sentence at the panel edge. `scrollWidth−clientWidth = 0`, `scrollHeight−clientHeight = 0`, card inside the host and badge `100%` — the machine check passes because the host is not the thing that is obscured. |
| 4. 9:16 crop at 1280×800, hints visible | **pass** | `screens/1-1280-9x16-open-light.png` — the whole tall photo, card and hints row are visible. crop `{padX:140, padY:0, width:360, height:640}`, fit 0.7616, photo 274.2×487.4, card 315.8×529, host scroll 0×0, hint block 617.1–792.0, badge `100%`. |
| 5. 16:9 crop at 1280×800, no horizontal scroller | **pass** | `screens/1-1280-16x9-open-light.png` — full wide photo visible, card 642×379.3 at x = 299.8 inside the 649.6 px host (3.8 px margins), host scroll 0×0, document scroll 0×0, badge `100%`. |
| 6. Dark theme at 1440×900 | **pass** | `screens/1-1440-dark-open.png` — dark host/body `#000`, card `#1c1c1e` with its `rgba(255,255,255,.1)` hairline and `rgba(0,0,0,.55) 0 1px 2px` shadow, hints `rgb(161,161,166)`; card 661×661 inside, hints y 749.1–892.0 (viewport 900), host scroll 0×0, badge `100%`. |
| 7. Hints hidden at 1280×800 does not clip and the photo grows | **pass (measured; no screenshot — 8-image cap)** | Real `Настройки → Скрыть подсказки` switch: `#hideHintsToggle` checked, `data-hide-hints="1"`, `#hintBlock` `display: none`, hint height 0. Photo grew 487.4 → 600.4 px (fit 0.7616 → 0.9381), host height 537.1 → 732.0, card 642×642 inside, host scroll 0×0, badge `100%`. Hints were switched back on afterwards. |
| 8. Focus mode (`Ctrl+\`) at 1440×900 | **pass (measured; no screenshot — 8-image cap)** | `data-focus-mode="1"`; host 1381.6×715.2, `overflow: hidden`, `align-items: center`, `justify-content: center`; card 707×707, centre delta vs host = **0.0 / 0.0 px**, host scroll 0×0, hints at y 795.2–892.0 (not clipped), badge `100%`. `Ctrl+\` again restored focus 0. |
| 9. One zoomed state; resize keeps the same point at centre; `Ctrl+0` returns to 100% | **pass (measured; no screenshot — 8-image cap)** | `+` ×3 → zoom **1.9531**, badge **195%**, effective 1.8903, cursor `grab`, host scroll 0×0. Resize 1440 → 1280: fit 0.9678 → 0.7616, viewport 619.4 → 487.4, pan re-solved (−295.2 → −232.3), the 640-space point under the viewport centre stayed **x 0.500000, y 0.500000**, host scroll 0×0, badge still `195%`. `Ctrl+0` → zoom 1, badge `100%`, pan (0, 0), scroll 0×0. Note: `+` anchors at the viewport centre (the image centre), so this is the centre-preservation path the brief names, not an off-centre pan. |
| 10. Pointer accuracy at 1280 (fit < 1) and 1920 (fit > 1), box on a visible frame edge | **pass (measured; no screenshot — 8-image cap)** | 1280, fit 0.7616: real Playwright mouse drag from 2 px inside the visible photo's top-left corner, 100 px square → new box `x = y = 0.0041`, `w = h = 0.20517`; its DOM rect was exactly `[379.1, 94.8, 100, 100]`, i.e. under the pointer. 1920, fit 1.2491: drag from 2 px inside the corner, 120 px → `x = y = 0.0025`, `w = h = 0.15011`, DOM rect `[543.1, 94.8, 120, 120]`. Both test boxes were removed with the keyboard `Delete`; the two original demo boxes returned to their exact stored values (0.15/0.4/0.2/0.2 and 0.05/0.08/0.12/0.12). No box was saved. |
| 11. Reduced motion: resize refit is instant and complete, no animation | **pass (measured; no screenshot — 8-image cap)** | `prefers-reduced-motion: reduce` matched. Resize 1920 → 1440 ended with fit 0.9678, photo 619.4, card 661 inside, host scroll 0×0, badge `100%`. Computed on `#canvasStage`, `#canvasViewport`, `#canvasCard`, `#canvasHost`: `transition-duration: 0s`, `animation-name: none` — the refit is a direct style write, so there is no travel or spring in either mode. The harness's 2 Hz rAF makes the exact "next frame" moment unobservable; there is no CSS animation to observe. |
| Keyboard: `Ctrl+0`, visible focus ring, no new tab stop | **pass** | `Ctrl+0` → 100% (above). Tab reached skip link → `#sidebarToggleBtn` → `#autolabelBtn`; ring computed `solid 2.4px rgba(0,113,227,.8)` at offset 1.6 px (skip link) and `solid 1.6px` on buttons. `#hintBlock` contains **0** focusable descendants (`a,button,input,select,textarea,[tabindex]`), so the move added no tab stop. |
| RU and EN render; no untranslated key; no clipped label at 1280 | **pass (EN measured; no screenshot — 8-image cap)** | RU is in every screenshot. Switched to EN via `#langSegment`: hint text is English ("A — autolabel, S / ⌘S — save, …"), `hint.scrollWidth−hint.clientWidth = 0`, hint block 760 px wide ending at y 792, host scroll 0×0, badge `100%`, `document.documentElement.lang = "en"`; no value renders as a raw `area.key` (only `V16.1.0` and the numeric `video.speed` options were flagged, both correct literals). Switched back to RU. |

## Findings

**P1 — 1024×700, inspector open — the fixed inspector drawer covers the photo and the hint row.**
The < 1100 px layout makes `#inspector` `position: fixed`, 300 px wide, `z-index: 40`, with an opaque surface; it starts at x = 724. `#canvasHost` is **not** inset by it (host x 76 → right 989.6), so the fit centres the card in the full host: card 302.3 → 763.3, photo 323.1 → 742.5, `.main > .hint` 152.8 → 912.8. Result: **39.3 px** of the card, **18.5 px** of the photo and **188.8 px** of the hint block are behind the panel; in the screenshot the hint lines and the legend are cut mid-text at the panel edge and the card's right corner/shadow is hidden. `scrollWidth===clientWidth` and `scrollHeight===clientHeight` still hold, which is why the machine check misses it — the content is occluded, not scrolled. This fails the audit state "1024×700 with the inspector open: still fully visible, no clipped hints".
*Why it matters:* at the smallest supported width the inspector cannot be used while seeing the whole photo or reading the full hints row; the acceptance explicitly requires both.
*Correct fix:* when the inspector is in its fixed-drawer mode, inset the photo budget and the hint row by the drawer width — e.g. a `.main` class while the drawer is open with `padding-right` (or a `#canvasHost` width/margin reduction) equal to the open drawer, so `_computeFit` sees the visible strip and `.main > .hint` wraps inside it. Alternatively auto-close the drawer at < 1100 when a photo is open (but the bullet asks for the open state). The overlay itself is a pre-existing shell pattern, not introduced by this change; the new 1024 acceptance is what exposes it.
*Evidence:* `screens/1-1024-open-light.png` (the inspector panel visibly starts over the photo; hint text runs under it).

**P2 — `docs/design/DESIGN.md` §Focus mode is now stale.**
Line 242–243 still says "The photo card hugs the image and `#canvasHost` is the only scroller." This change makes `#canvasHost` `overflow: hidden` with no scroller in focus mode, and §Content was updated, but this sentence was not. *Fix:* replace it with the new contract (the canvas is the photo area and never scrolls; hints stay a footer). Not visual, but it will mislead the next implementer.
*Evidence:* the CSS/DOM state measured for state 8 above; no screenshot (documentation).

**P2 — at 1024 the fixed inspector also covers the toolbar's right end and `#inspectorToggleBtn`.**
With the drawer open, a Playwright click on `#inspectorToggleBtn` is intercepted by `h3.c-inspector__section-title`; only the `Alt+Ctrl+I` shortcut closes it. This is pre-existing drawer behaviour (the overlay is `z-index: 40`), not introduced by canvas-fit, and it is consistent with the P1 root cause. Worth a follow-up; not counted against this change.

## Console and network

Controlled run with fresh `page.on('console')` / `page.on('response')` listeners and a clean reload (per scenario, cumulative counts):

| Scenario | Console errors | ≥400 responses |
|---|---|---|
| load at 1440×900 | 0 | 0 |
| inspector open/close | 0 | 0 |
| resize to 1920×1080 | 5 | 5 |
| resize to 1024×700 | 5 | 5 (no new) |
| 9:16 select | 5 | 5 (no new) |
| 16:9 select | 5 | 5 (no new) |
| square select | 5 | 5 (no new) |
| `+` ×3 (195%) | 5 | 5 (no new) |
| `Ctrl+0` | 5 | 5 (no new) |

The five failures are all `404 /api/images/{16,17,19,20,21}/thumb?v=2&size=96`, triggered when the wider 1920 sidebar renders those rows. They are demo-data rows with no stored asset — `/api/images/{16,17,19,20,21}/file` also returns 404, while the three audited images (`7`, `503`, `516`) return 200 for both `/file` and `/thumb`. No failed request, and no console error, is attributable to the canvas-fit path; the audited scenarios add **0**.

## Not verified

- **Blur regions drawn at fit ≠ 1** (the acceptance sentence "Blur regions drawn at fit ≠ 1 cover the drawn area") — not exercised; it would mutate demo annotations, and the shared `normalizedRectFromPoints`/`AppState.effective` code path is the same as the box path I did verify. Reported as not verified rather than substituted.
- **Full theme × crop × width × inspector matrix** (2 themes × 3 crops × 4 widths × 2 inspector states): only the combinations named in the audit states were run; dark was checked at 1440×900 square, and geometry is theme-independent.
- **1920×1080 inspector closed** and states 7–11 have numbers but no screenshot because of the eight-image cap.
- The zoomed-anchor check used `+` (centre anchor), not an off-centre pan, so it proves the D5 centre-preservation path but not an arbitrary pan anchor.
- Unit/e2e/ratchet commands are the code auditor's and orchestrator's; this report covers only the running interface.
