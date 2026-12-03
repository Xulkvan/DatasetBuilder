# Visual audit — round 1 (re-run) — `2026-12-03-video-overlay-align`

- **Date:** 2026-12-03
- **Auditor:** visual (subagent)
- **Target:** `http://127.0.0.1:8010` (restarted by the orchestrator; `/api/health` 200, `version V16.1.0`)
- **Scope:** brief acceptance 2, 3, 4
- **Demo data:** project 1, video 2 (`interp-demo.mp4`, 4 s, 640×640, extract_fps 1), frames 0 and 3, `animal_id=5`
- **Result:** every measured value passes.

## Vision

`ok` — `screens/probe-vision.png` reads `VISION PROBE 7f3a-K9`. Every screenshot
below was opened and read; the claims cite what is visible in it.

## Verdict

`PASS WITH NOTES`

Acceptance 2 and 3 pass with margins far below the stated tolerances (0.00 px
edge delta, 1.00000 width ratio). Acceptance 4 passes: modal, wrapper, radius,
overflow, controls and video are byte-identical to the pre-change numbers the
implementer recorded, both themes render, playback stays continuous, Smooth
boxes toggles correctly and both Escape and the X close cleanly. The notes are
sub-pixel and pre-existing, listed as P3.

## Measurements

Method, identical at every width: resize → reload → `window.openVideoPlayer(2)` →
wait for the entry spring to settle (rect width stable for 4 frames) → pause and
seek to `t=0` and `t=3` (a seek fires `seeked` → `draw()`, so the bitmap is
redrawn after every resize). The `#5` box is stroked in `#34c759` (`behavior:
eat`, `lineWidth: 2`); the bitmap is scanned with `getImageData`, and the
centroid of the 2 px stroke band gives the path coordinate to ±0.01 px. The
"expected" column applies the stored box (`x=0.15` at frame 0, `x=0.62` at frame
3, `w=0.20`) to the video content box, which for a 640×640 source in the
element's box is `offX + x·drawW` with `drawW = clientHeight`.

### Box equality and scale

| viewport | canvas client | bitmap `canvas.width×height` | video client | canvas rect − video rect (dx, dy, dw, dh) | scale rect/bitmap | overflow |
|---|---|---|---|---|---|---|
| 1280×800 | 1070 × 600 | 1070 × 600 | 1070 × 600 | 0, 0, 0, 0 | 1.00037 / 1.00000 | `scrollWidth 1280` = viewport |
| 1440×900 | 1214 × 675 | 1214 × 675 | 1214 × 675 | 0, 0, 0, 0 | 1.00033 / 1.00000 | `scrollWidth 1440` = viewport |
| 1920×1080 | 1646 × 810 | 1646 × 810 | 1646 × 810 | 0, 0, 0, 0 | 1.00024 / 1.00000 | `scrollWidth 1920` = viewport |

`clientWidth`/`clientHeight` differences are **0 px** at all three widths. The
residual 1.0002–1.0004 is the integer bitmap against a fractional layout width
(1070.4 / 1070, 1214.4 / 1214, 1646.4 / 1646 — a 0.4 px total, 0.03 %), not the
1.0399–1.0448 stretch of the defect.

### Edge alignment (bitmap px; the video content is pillar-boxed, `offX` 235 / 269.5 / 418, `drawW` 600 / 675 / 810)

| viewport | t | expected L / C / R | drawn L / C / R | Δ L / C / R | drawn/expected width |
|---|---|---|---|---|---|
| 1280 | 0.0 | 325.00 / 385.00 / 445.00 | 325.00 / 385.00 / 445.00 | 0.00 / 0.00 / 0.00 | 1.00000 |
| 1280 | 3.0 | 607.00 / 667.00 / 727.00 | 607.00 / 667.00 / 727.00 | 0.00 / 0.00 / 0.00 | 1.00000 |
| 1440 | 0.0 | 370.75 / 438.25 / 505.75 | 370.75 / 438.25 / 505.75 | 0.00 / 0.00 / 0.00 | 1.00000 |
| 1440 | 3.0 | 688.00 / 755.50 / 823.00 | 688.00 / 755.50 / 823.00 | 0.00 / 0.00 / 0.00 | 1.00000 |
| 1920 | 0.0 | 539.50 / 620.50 / 701.50 | 539.50 / 620.50 / 701.50 | 0.00 / 0.00 / 0.00 | 1.00000 |
| 1920 | 3.0 | 920.20 / 1001.20 / 1082.20 | 920.20 / 1001.20 / 1082.20 | 0.00 / 0.00 / 0.00 | 1.00000 |

Top edge: 270.00 drawn 270.00 at 1440/t0; 283.5 expected vs 283 first painted
row at 1440/t3 (a half-pixel quantisation of a fractional edge). Previous
defect for comparison: −24 px left, +24 px right, 1.0449× at 1280 — now 0.00 and
1.00000.

On screen the 0.4 px sub-pixel above plus the canvas origin puts the 1440/t0
left edge at 370.75 × 1.00033 + 112.8 = 483.67 px against a video content edge
of 269.52 + 0.15 × 675.0 + 112.8 = 483.57 px — a 0.1 px difference.

### Layout around the overlay (1440, both themes)

| element | rect | notes |
|---|---|---|
| modal | 72.0, 68.7, 1296 × 762.6 | `max-width: 90vw`; identical to the implementer's pre-change measurement |
| stage wrapper | 88.8, 129.5, 1262.4 × 675 | `border-radius: 12px`, `overflow: hidden`, `background: #000` |
| video | 112.8, 129.5, 1214 × 675 | content 675 × 675 centred in the 1214 px box (`object-fit: contain`) |
| controls | 88.8, 748.5, 1262.4 × 56 | flush to the stage bottom, inside the radius |

At 1280: modal 64.0, 56.2, **1152 × 687.6** (= 90vw), `scrollWidth` 1280 =
`clientWidth` 1280 — no horizontal scrollbar; canvas and video both at x 104.8.

## States captured

| state | screenshot | what is visible |
|---|---|---|
| vision probe (not app evidence) | `screens/probe-vision.png` | `VISION PROBE 7f3a-K9` on white |
| 1280, light, t=0 | `screens/1280-light-t0.png` | player at 90vw; black stage with 12 px corners; `#5` box at the left third of the pillar-boxed content, label `#5` just above it; no clipping, no scrollbar |
| 1440, light, t=0 | `screens/1440-light-t0.png` | same box proportionally larger and at the same place in the content; modal edges and stage corners intact |
| 1920, light, t=0 | `screens/1920-light-t0.png` | same box over the same cyan/magenta stripes — the box tracks the same video feature at every width |
| 1440, dark, t=0 | `screens/1440-dark-t0.png` | identical geometry on the `rgb(28,28,30)` modal; stage still black with rounded, clipped corners |
| 1440, light, t=3, controls | `screens/1440-light-t3-controls.png` | box at 0.62 over the green stripe; control bar spans the stage bottom — play, step, seek, `0:03 / 0:04`, 1×, both checkboxes — none clipped; tooltip `Воспроизвести` |
| 1440, dark, t=3, controls | `screens/1440-dark-t3-controls.png` | same state in dark; bar, labels and checkboxes fully inside the radius |

The two control-bar screenshots forced `opacity: 1` on `.vp-controls` (it is
`opacity: 0` until hovered) — a harness setting for the capture only, removed
afterwards; no page CSS was changed.

## Acceptance

| bullet | result | evidence |
|---|---|---|
| 2 — `canvas.clientWidth/Height === videoPlayerEl.clientWidth/Height` ±1 px at 1280/1440/1920, bitmap = CSS box (1.000) | **pass** | 1070/1070, 600/600; 1214/1214, 675/675; 1646/1646, 810/810. `canvas.width/height` equals both. Scale 1.0004/1.0003/1.0002 — a 0.4 px sub-pixel (P3 note N1), not 1.04. `screens/1280-light-t0.png`, `screens/1440-light-t0.png`, `screens/1920-light-t0.png` |
| 3 — edges align within 1 px at left/centre/right; the ±24 px drift is gone | **pass** | Δ 0.00 px on L, C and R at t=0 and t=3, at all three widths; width ratio 1.00000; drawn box is exactly `offX + x·drawW`. Same feature under the box at every width in the three light screenshots |
| 4 — nothing else moves: modal, radius, overflow, controls, video fill, both themes, playback, Escape | **pass** | modal 1296 × 762.6, wrapper 1262.4 × 675 @ 12 px radius with `overflow: hidden`, controls 1262.4 × 56 at y 748.5 — the implementer's pre-change numbers exactly. Dark renders identically (`screens/1440-dark-t0.png`, `screens/1440-dark-t3-controls.png`). Playback: 24 sampled frames, 0 blank, canvas constant 1214 × 675, box left edge 375 → 687 monotonic. Smooth boxes: OFF → 0 stroke pixels, ON → 675. Escape: `display:none`, `modal-backdrop`, `src` removed; X: same. Click through the overlay (`pointer-events:none`) starts playback: `paused false`, `t 3.89`, icon `#i-pause` |

Extra, item 5 of the assignment: at 1280 the modal is 1152 px (= 90vw), the
document `scrollWidth` equals the viewport at 1280/1440/1920, the canvas is not
clipped and the controls are not shifted.

## Findings

| id | severity | state | what | why it matters |
|---|---|---|---|---|
| N1 | P3 | all widths, settled | layout scale is 1.0004 / 1.0003 / 1.0002, not exactly 1.0000: the CSS box is 0.4 px wider than the integer bitmap (1070.4/1070, 1214.4/1214, 1646.4/1646) | within the brief's ±1 px tolerance and invisible (0.03 %); it is integer-bitmap rounding against a fractional `90vw` layout, not the 4 % defect. A fix needs `devicePixelRatio` scaling / `ResizeObserver`, explicitly out of scope. No action for this run. |
| N2 | P3 | player open | `.vp-controls` spans the wrapper (1262.4 px) and so overhangs the video content (1214 px) by 24 px each side | pre-existing design of the bar (`left:0; right:0`), unchanged by this diff; it sits inside the stage's radius, so it is not a regression, but it must not be read as canvas drift. No fix needed here. |
| N3 | P3 | player open | the control bar is `opacity: 0` until hovered, and `#videoPlayerModal .modal-body:hover .vp-controls` can never match because this modal has no `.modal-body`; only hovering the bar itself reveals it | pre-existing UX, out of scope for this brief; it made the bar invisible in the plain screenshots, so it was forced visible for the two control captures. Optional future fix: hover rule on the stage. |

No P0, P1 or P2 findings. 3 P3 observations, all pre-existing or sub-pixel.

## Notes

- The known limitation was respected, not re-filed: the viewport is changed and
  the page reloaded **before** opening the player, and a seek to t=0 and t=3 is
  issued after each resize, so every bitmap is drawn against the current layout.
- The demo video is 640×640, so `_annBboxToVideo` is the identity here and
  `x=0.15` really is 15 % of the video content — the brief's expectation holds
  exactly; measured 0.00 px.
- The player opens with `el.play()`; every measurement pauses first, so no
  measurement is taken from a moving frame.
- Playback was verified on the real display path (canvas readback per frame),
  not from the DOM only: the stroke never disappears and its left edge only
  moves right.
- No reduced-motion pass was run: it is outside bullets 2–4, and the change adds
  no motion (geometry only). No RU/EN pass either, for the same reason; the
  visible RU strings in the player are unchanged.

## Server

- Audited `http://127.0.0.1:8010` — `/api/health` 200 (`V16.1.0`) at start and
  healthy throughout.
- The auditor did not start, restart or stop any server. `:8000` was not used.

### Console and network (player scenario, 1280 reload)

- Console: 11 messages — 10 errors, 0 warnings, 1 log. All 10 errors are
  `404 /api/images/{16..26}/thumb?v=2&size=96` from the gallery, present before
  the player opens (pre-existing; the implementer saw the same). The only log is
  `[video/capabilities]`. Nothing from the player, the stylesheet or CSP.
- Network since that navigation: 135 requests — 114 × 200, 1 × 206 (video
  stream range), 10 × 304, 10 × 404 (the gallery thumbs above). No 5xx, no
  failed player asset, no failed stylesheet.
