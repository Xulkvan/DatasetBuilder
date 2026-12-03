# canvas-fit — visual audit, round 2

- **Brief:** `docs/agents/runs/2026-12-03-canvas-fit/brief.md` (§5, `## Acceptance`; round-2 states 1–6)
- **Base commit:** `f94acc8` · **Instance:** `http://127.0.0.1:8010` (restarted by the orchestrator before this run; not touched)
- **Round:** 2 (after the `< 1100 px` drawer-inset fix) · **Date:** 2026-12-03
- **Tooling:** Playwright (isolated automation browser) for layout, keyboard and screenshots. Real app entry points: `selectImage`, `#inspectorToggleBtn`, `Настройки` (`#themeSegment`, `#langSegment`, `#hideHintsToggle`). No `:8000` contact.

## Vision

`ok` — `scripts/fixtures/vision/probe-3.png` reads exactly **`ROMEO-9`**.

## Verdict

**FAIL** — the round-1 P1 is closed: at 1024×700 with the drawer open the photo, its card and the whole hint row now end inside the visible strip for all three crops, in both themes, with hints hidden and at 195% zoom. One acceptance state still fails: the **window toolbar is not inset**, so at 1024 with the drawer open its right end (export label cut mid-word, «Полная разметка», «Ещё», «Инспектор») sits under the opaque drawer. 0 P0, 1 P1.

## Environment

- `http://127.0.0.1:8010` answered `200` throughout (`V16.1.0`, canvas-fit tree, uncommitted working tree at the fix). Six requests to the app per scenario group, no restart.
- Viewports: 1024×700, 1280×800, 1440×900, 1920×1080. Themes: light and dark (dark switched through the real `#themeSegment` control, then back). Locale: RU throughout, EN switched in and back through `#langSegment`. Reduced motion: `prefers-reduced-motion: reduce` emulated.
- Demo data: project 1; square = image 516, 16:9 = image 7, 9:16 = image 503. No annotation was created, edited or saved; the only writes were UI preferences (theme, language, hints, inspector, zoom), all returned to their opening values.
- **Harness note (matters for reproducing these numbers).** This automation tab runs `requestAnimationFrame` at ≈1.5 Hz (3 frames in 2015 ms) with `visibilityState: "visible"`, and the shell's grid transition also lands late (the inspector column collapsed 300 → 0 px about 2 s after the click). `_refit` is rAF-coalesced by design, so after a programmatic resize or toggle the fit can lag 2–4 s. Every number below was taken only after polling until `AppState.fit` equalled the fit recomputed from the live host box **and** `#canvasHost` reported zero scroll; the transient readings before that are not reported as results. The screenshot of the toolbar occlusion and the geometry agree.
- **State-entry note.** At 1024 on load the pane has `data-inspector-open="1"` but `data-inspector-overlay="0"`, so it is `display:none` and the content column is full width; the drawer (`position: fixed`, 300 px, `z-index: 40`, plus a `z-index: 35` scrim) appears only after `#inspectorToggleBtn`. That is how the "drawer open" state was reached, the same way round 1 reached it.

## Acceptance re-check

| # / brief state | Result | Evidence |
|---|---|---|
| **1a.** 1024×700, drawer open, light, **square** — photo, card + shadow and the full hint row end before the drawer; `scrollWidth===clientWidth`, `scrollHeight===clientHeight`; badge `100%` | **pass** | `screens/2-1024-open-square-light.png` — the whole test-pattern photo, its white card with the 1 px hairline and shadow, and all four hint lines plus the «ЦВЕТ РАМКИ» legend end well left of the panel; the last legend line («заморожена L») is complete. Measured: drawer left **724.0**; host x 76 → 689.6 (613.6×437.1); card 429×429 at 168.3 → **597.3** (**126.7 px clear**); photo 387.4 px, right **576.5** (**147.5 px clear**); hint block 76 → **689.6** (**34.4 px clear**), `scrollWidth−clientWidth = 0`, `scrollHeight−clientHeight = 0`; host scroll **0×0**, document scroll **0×0**; badge `100%`; `AppState.fit 0.6053` = recomputed fit; card `inside host = true`; host padding 4 px so the `0 1px 2px` shadow is inside. |
| **1b.** same, **16:9** | **pass** | `screens/2-1024-open-16x9-light.png` — the wide photo, its card and the hint row are all left of the panel edge, badge `100%`. crop `{padX 0, padY 140, 640×360}`; card 606×359.1 at 79.8 → **685.8** (**38.2 px clear**); photo 564.4×317.5, right **665.0** (**59 px clear**); hint 613.6 wide → 689.6; host scroll **0×0**. |
| **1c.** same, **9:16** | **pass** | `screens/2-1024-open-9x16-light.png` — the tall photo, card and hints are fully visible; badge `100%`. crop `{padX 140, padY 0, 360×640}`; card 259.5×429 at 253 → **512.6** (**211.4 px clear**); photo 217.9×387.4; fit 0.6053 (height-bound); host scroll **0×0**. |
| **2.** 1024×700, drawer open, **dark**: same, surfaces correct | **pass** | `screens/2-1024-open-dark.png` — black host/body, the card as `#1c1c1e` with a `rgba(255,255,255,.1)` hairline and its dark shadow, hints in `rgb(161,161,166)`; geometry identical to 1a (card right 597.3, hint right 689.6, drawer 724; badge `100%`; host scroll 0×0). |
| **3.** 1024×700, drawer open, **hints hidden**: photo grows, nothing clipped, no scroller | **pass** | `screens/2-1024-hints-hidden.png` — `Настройки → Скрыть подсказки` set `data-hide-hints="1"` and `#hintBlock` `display: none`; the photo grows 387.4 → **564.4 px** (fit 0.6053 → 0.8819), host 613.6×**632** (down to the window bottom), card 606×606 at 79.8 → **685.8** (**38.2 px clear** of the drawer), host scroll **0×0**, `inside host = true`, badge `100%`. Hints were switched back on afterwards (measured: host back to 613.6×437.1). |
| **4.** Regression 1280×800 / 1440×900 / 1920×1080, open and closed, light: no scroll, photo and hints visible, badge `100%`, layout unchanged | **pass** | `screens/2-1280-open-light.png` — expanded sidebar, 300 px inspector column, the full photo card and the whole hints block with the legend, badge `100%`, nothing clipped. All six states measured (settled): 1280 closed host **950×569**, photo **519**, fit 0.8116 / 1280 open host **650×537**, photo **487**, card 529, fit 0.7616, hint 650×174.9 at y 617–792; 1440 closed host **1110×669** / open **810×669**, photo **619**, card 661, fit 0.9678, hint 760×142.9 at y 749–892; 1920 closed host **1590×849** / open **1290×849**, photo **799**, card 841, fit 1.2491, hint 760×142.9 at y 929–1072. Every case: host scroll **0×0**, document scroll **0×0**, `card inside host = true`, badge `100%`. Values equal round 1 to ≤0.5 px (round 1: 649.6×537.1 / 1109.6×669.1 / 809.6×669.1 / 1589.6×849.1 / 1289.6×849.1, photos 487.4 / 619.4 / 799.4). |
| **5.** Toolbar at 1024 open: reflows to its `More` form without clipped or overlapping controls, **and the toolbar is not covered by the drawer** | **fail** | `screens/2-1024-open-square-light.png` (also visible in the 16:9, 9:16 and 195% shots) — the toolbar still spans the full **0 → 1024** and the drawer starts at **724**: the export button (689 → 782.4) is **58.4 px** under the panel so its label renders as «Эксп» cut mid-word, «Полная разметка» (786 → 948) is **224 px** under, «Ещё» (952 → 980) **256 px** under and «Инспектор» (984 → 1012) **288 px** under; `document.elementFromPoint` at the centre of each of those returns the drawer's own content (`c-inspector__section-title`, `attr-bar c-inspector__content`), not the button. The remaining toolbar buttons are behind the modal scrim (`z-index: 35`, `rgba(0,0,0,.24)`). The `More` button exists and no two controls overlap each other, so the reflow half holds; the "not covered" half does not. |
| **6.** Focus mode at 1024 open, and one zoomed state: focus mode hides the drawer and fills the window; `+` ×3 then `Ctrl+0` | **pass** | `screens/2-1024-focus.png` — `data-focus-mode="1"`, `data-inspector-overlay="0"`, `#inspector` `display: none`, host 24 → 989.6 (965.6×491.2), card 483 at 265.3 → 748.3, photo 441.4, fit 0.6897, hints 965.6×120.8 at y 571–692 with the legend on one line, badge `100%`, host scroll 0×0. `screens/2-1024-zoom195.png` (drawer open, not focus): `+` ×3 → zoom **1.9531**, badge **195%**, effective 1.1823, pan −184.6/−184.6, stage cursor `grab`, the 640-space point under the viewport centre unchanged at **0.500000 / 0.500000**, card still 429 wide ending 126.7 px before the drawer, host scroll 0×0; `Ctrl+0` → zoom 1, badge `100%`, pan 0/0, cursor `crosshair`, host scroll 0×0. |
| **7.** Console / network per scenario | **see table** | 0 console errors and 0 failed requests for every state in this audit; the only failures are demo-row thumbnails that appear when the expanded sidebar lists more images at ≥1440. |
| Keyboard: `Ctrl+0` returns to 100%; ring visible; no new tab stop | **pass** | `Ctrl+0` verified above (195% → 100%, pan 0/0). Tab reaches `c-rail__button` with `:focus-visible` true and `solid 1.6px rgb(0,113,227)`; `#hintBlock` contains **0** focusable descendants and has no `tabindex`, so moving it into the footer added no tab stop. |
| Reduced motion: no animation on refit, complete final state | **pass** | With `prefers-reduced-motion: reduce` matched, resize 1024×700 → 1024×720 settled at fit **0.6366**, card 449 inside the host, host scroll **0×0**, badge `100%`; computed on `#canvasHost`, `#canvasCard`, `#canvasViewport`, `#canvasStage`: `transition-duration: 0s`, `animation-name: none` (in both motion modes — the refit is a direct style write). |
| RU and EN both render, no clipped label at 1024 | **pass (measured; no screenshot — 8-image cap)** | RU is in every screenshot. Through `#langSegment`: EN hint text ("A — autolabel, S / ⌘S — save, …"), `hint.scrollWidth−clientWidth = 0`, hint 614 wide → right 690, drawer 724, host 614×469, photo 419, card 461 at 152 → 613, host scroll 0×0, badge `100%`, `lang="en"`; no raw `area.key` rendered. Switched back to RU (measured identical to before). |

## Findings

**P1 — 1024×700, drawer open — the window toolbar is not inset and its right end is cut by the drawer.**
`.c-toolbar` is a sibling of `.c-workspace`, so the new rule (`html[data-inspector-overlay="1"] … > .c-content.main { padding-right: … }`) never reaches it: the toolbar still measures 0 → 1024 while the drawer starts at 724. The export button is 58.4 px under the panel and its label is rendered as «Эксп» cut mid-word at the panel edge; «Полная разметка», «Ещё» and «Инспектор» (the only entry to the drawer) are entirely under it and are not hit-testable. This is the residue of the same root cause round 1 reported, now that the photo and hint row are correctly inset.
*Why it matters:* the round-2 acceptance asks specifically that the toolbar not be covered, and a label cut mid-word at an opaque edge reads as a rendering bug at the smallest supported width. The drawer is a scrim-backed modal by design (shell-spec 6.3), so *interaction* being blocked is expected while it is open — the defect is that the toolbar is not laid out in the visible strip, which the `.main` rule already establishes for the canvas.
*Correct fix:* give the toolbar the same inset in the same media block, e.g. `html[data-inspector-overlay="1"] .c-window > .c-toolbar { padding-right: calc(var(--space-6) + min(300px, 100vw - 52px)); }` (confirm the actual toolbar parent), so it reflows to its `More` form inside 700 px. If the owner prefers the drawer to float over a full-width toolbar, the export label must not be truncated — but then the brief's "not covered" bullet has to be relaxed explicitly.
*Scope note:* pre-existing shell behaviour, not introduced by the canvas-fit diff — the fix added the `.main` inset in the same file and could have covered the toolbar in the same rule.
*Evidence:* `screens/2-1024-open-square-light.png` (the «Эксп» label stops at the panel edge); measured boxes and `elementFromPoint` results in state 5 above.

*Non-finding observation:* at 1024 on load `data-inspector-open="1"` with `data-inspector-overlay="0"` renders no drawer at all until the toggle is pressed, so a reload at that width silently drops the inspector the user had open. Pre-existing shell state handling, outside this change; noted only because it determines how the "drawer open" state is reached.

## Console and network

Listeners attached per scenario group; counts are for that group only.

| Scenario | Console errors | Responses ≥400 |
|---|---|---|
| 1024 load → square (516) → 16:9 (7) → 9:16 (503), drawer open | 0 | 0 |
| 1024 dark theme (settings → dark → close) | 0 | 0 |
| 1024 hints hidden → hidden → restored | 0 | 0 |
| 1024 focus mode / `+` ×3 (195%) / `Ctrl+0` | 0 | 0 |
| 1024 RU → EN → RU | 0 | 0 |
| 1024 reduced motion, resize | 0 | 0 |
| 1280×800 closed + open | 0 | 0 |
| 1440×900 closed + open | 3 | 3 |
| 1920×1080 closed + open | 5 | 5 |

The eight failures are all `404 /api/images/{27,28,29,30,31,32,33,34}/thumb?v=2&size=96`, triggered as the expanded sidebar renders further rows at ≥1440. Verified with direct `fetch`: those ids return 404 for both `/file` and `/thumb`, while the three audited images (7, 503, 516) return **200** for both. They are demo rows with no stored asset, the same class as round 1's ids 16–21; no failure is attributable to the canvas-fit path, and every audited scenario added **0**.

## Not verified

- **Pointer accuracy (draw / move / resize at fit < 1 and fit > 1, box on a visible frame edge)** — not re-exercised this round; it would write annotations, and this round's states do not include it. Round 1 verified it (1280 fit 0.7616 and 1920 fit 1.2491, DOM rects exactly under the pointer) and nothing on that path changed in the fix. Reported as not verified rather than inherited as a pass.
- **Blur regions at fit ≠ 1** — not exercised (mutates demo annotations), unchanged from round 1.
- **Dragging the inspector to a custom width** and the 1100–1280 inspector band — not part of this round's states; unchanged by a `< 1100 px` rule.
- **Full theme × crop × width × inspector matrix** — only the named states; dark was checked at 1024 open square, and geometry is theme-independent (measured identical light vs dark).
- **Off-centre pan anchor** — the zoom check used `+` (viewport-centre anchor), so it proves D5's centre-preservation path but not an arbitrary pan origin.
- The exact "one frame after the resize" moment of the refit is unobservable here (rAF ≈1.5 Hz); the claim is about the settled final state, not the transition. There is no CSS animation to observe, which the `0s / none` readings confirm.
