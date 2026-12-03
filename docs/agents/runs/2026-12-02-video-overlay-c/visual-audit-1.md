# visual-audit-1 — 2026-12-02-video-overlay-c

Round 1. Auditor: visual-auditor. Target: `http://127.0.0.1:8010` only.

## Vision

`ok` — `scripts/fixtures/vision/probe-1.png` reads **DELTA-7** (black text, white
background). No probe file was named explicitly in the task; this is the probe
the previous run in this pipeline used.

## Verdict

**PASS WITH NOTES**

All eight acceptance bullets pass on the running player. Two pre-existing
player behaviours are worth recording (one P2, two P3); none is introduced by
this stage and none blocks it. The overlay itself — continuity, clamping,
`animal_id` matching, toggle, close/reopen — behaves exactly as plan §8 requires.

## States captured

All screenshots are at
`docs/agents/runs/2026-12-02-video-overlay-c/screens/`. Box positions are the
normalised `x` of the left stroke edge, read from the overlay canvas pixels and
mapped back through the displayed video rect (canvas 1214×675 in the 1440
viewport, drawW 675, offX 269.5).

| # | State | File | What is visible / measured |
|---|---|---|---|
| 1 | First paint, paused at t=0, light, 1440×900 | `1-paused-first-paint-1440-light.png` | Player modal with the frame-0 box `#5` at x=0.150 (left stroke x 369 px), no play was pressed; time label `0:00 / 0:00`; checkbox «Плавные рамки» checked. |
| 2 | Paused at t=0.5, light, 1440 | `2-playing-t0.5-1440-light.png` | Box `#5` at x=0.2274 (expected 0.2283), time `0:00 / 0:04`, seek bar ~12 %, play icon. |
| 3 | Paused at t=1.5, light, 1440 | `3-playing-t1.5-1440-light.png` | Box `#5` at x=0.3844 (expected 0.3850), time `0:01 / 0:04`, seek bar ~37 %. |
| 4 | Paused at t=2.5, light, 1440 | `4-playing-t2.5-1440-light.png` | Box `#5` at x=0.5415 (expected 0.5417), time `0:02 / 0:04`, seek bar ~62 %. |
| 5 | Past the last annotated frame, t=3.5, light, 1920×1080 | `5-hold-t3.5-1920-light.png` | Box held at frame-3 geometry x=0.6198, y=0.421; time `0:03 / 0:04`; modal 1728 px wide, no horizontal overflow. |
| 6 | Smooth boxes OFF at t=1.5, light, 1280×800 | `6-smooth-off-t1.5-1280-light.png` | «Плавные рамки» unchecked, box snapped back to frame-0 geometry x=0.150; «Показывать рамки» still checked; both RU labels fully visible (scrollWidth == clientWidth), no overflow. |
| 7 | `animal_id = NULL` box, t=2.5, light, 1440 | `7-null-animal-id-t2.5-1440-light.png` | Two boxes: blue walk box (ann 445, `animal_id NULL`, no badge) at x=0.0496 — frame-0 geometry, not interpolated — and green `#5` at x=0.5415. |
| 8 | Same, dark theme, 1440 | `8-null-animal-id-t2.5-1440-dark.png` | Dark modal and controls; identical geometry (blue x=0.0496, green x=0.5415); RU labels legible. |

## Acceptance

1. **Smooth motion (Smooth boxes ON, playing). — PASS.**
   A rAF sampler read the overlay canvas every frame for one full 4 s pass:
   **238 samples, 60 samples in each of seconds 0–3** (56 in the truncated first
   second), 176 distinct x positions, monotonic, **0 backward steps**. A second
   3 s pass gave 173 samples with a **max per-sample delta of 0.0059 (≈4 px)**
   and x advancing 0.1519 → 0.6185. Measured at the requested times:
   **t≈0.5 s x=0.2274, t≈1.5 s x=0.3844, t≈2.5 s x=0.5415** — linear from 0.15
   to 0.62. An independent redraw counter (`clearRect` on the overlay canvas)
   recorded **71 draws in ~1.05 s (~67 Hz)** while playing, and **0 draws in
   700 ms while paused**. This is not a 4 Hz `timeupdate` repaint and it does not
   jump at frame boundaries. Evidence: screenshots 2, 3, 4.
2. **Hold past the last annotated frame. — PASS.**
   t=3.5 s → x=0.6198, y=0.421 (frame-3 geometry); t=3.9 s → x=0.6200. It does
   not jump to frame 0 or vanish. Screenshot 5 (1920).
3. **No extrapolation backwards. — PASS.**
   Paused at t=0.1 s the left edge is x=0.1652; frame 0's geometry is 0.15 and
   the value is *to the right* of it. This is the correct forward interpolation
   at frame index 0.1 of the 0→3 span (the analytic value is 0.1657); nothing
   is extrapolated before frame 0 and nothing is negative or reversed.
4. **First paint. — PASS.**
   With `HTMLMediaElement.play` suppressed so the player opens paused, the
   overlay is drawn by the `loadedmetadata`/post-`vidInfo` draw without pressing
   play: light t=0 frame-0 box at x=0.150 (screenshot 1), dark t=0 the same box
   plus the NULL box (1350 and 810 green/blue stroke pixels). No CSS or JS
   motion was needed.
5. **Box without `animal_id`. — PASS.**
   Inserted annotation id 445 on image 516 (`x=0.05, y=0.08, w=0.12, h=0.12,
   behavior=walk, animal_id=NULL`) directly into the demo DB, reopened the
   player. At t=2.5 s the blue walk box is at x=0.0496, y=0.0815 — the previous
   keyframe's (frame 0) geometry, not interpolated — while the `animal_id=5`
   box is at 0.5415. It is drawn (402 stroke pixels), has no `#` badge, does not
   crash and does not disappear. Screenshots 7 (light) and 8 (dark).
6. **Toggle. — PASS.**
   OFF at t=1.5 s → x=0.150 (current keyframe only); ON again → x=0.385. Ten
   rapid synchronous clicks left the checkbox on, the box at 0.3844, and the
   stroke count at 810 px — identical to a single draw, i.e. no trail and no
   duplicated/accelerated redraw. Screenshot 6.
7. **Reopen. — PASS.**
   Close via the modal's X button: `src` removed, canvas `clearRect` count
   delta **0 over 800 ms**, modal `display:none`. Escape closes the modal too
   (see finding F1 for what it leaves running). Reopening twice in quick
   succession leaves exactly **1 canvas and 1 video** in the modal and the
   redraw rate is **61/s**, not 120/s — no stacked rAF loop. Geometry after the
   reopen is correct (green 0.5415, NULL 0.0496).
8. **Player otherwise unchanged. — PASS.**
   `#vpPlayBtn` icon is `#i-pause` while playing and `#i-play` when paused; the
   time label advanced `0:00 → 0:01 → 0:02 → 0:03 / 0:04` at t=0.5/1.5/2.5/3.5
   and the seek bar tracked it (26.5 % at t=1.19 s). Zero non-thumbnail console
   errors and zero failed requests caused by the player (details below).

Additional checks from the standing visual brief:

- **Widths** 1280 / 1440 / 1920: no horizontal overflow (`scrollWidth ==
  innerWidth` at all three), RU labels not clipped at 1280
  (`scrollWidth == clientWidth` for both control labels). Screenshots 5, 6 and
  the 1440 series.
- **Themes**: light and dark both render the overlay and controls correctly
  (screenshot 8 vs 7).
- **Locale**: EN renders `Smooth boxes`, `Show boxes`, title `Video player`,
  play button aria-label `Play`, time `0:02 / 0:04`; RU restored afterwards —
  no untranslated key, no concatenated fragment.
- **Reduced motion**: the overlay adds no CSS motion; with
  `prefers-reduced-motion: reduce` the same complete final state is drawn
  (x=0.3844 at t=1.5, 810 stroke pixels). The only non-zero transition in the
  modal is the pre-existing `.vp-controls` opacity hover (finding F3).

## Findings

| id | severity | state | what | why it matters |
|---|---|---|---|---|
| F1 | P2 | Escape-close while playing | Escape hides `#videoPlayerModal` through the generic modal path, so `closeVideoPlayer()` is not called: the video keeps playing (`paused=false`, t 0.68 → 1.69 over 1 s, `src` still `/api/videos/2/stream`) and the new rAF loop keeps ticking until `ended`. Nothing is painted because `draw()` bails on `clientWidth === 0`, so bullet 7's "no leftover loop drawing" is literally met. | Closing a player with Escape leaves its media running behind the app (audio) for up to the rest of the clip, plus a wasted 60 Hz loop. Pre-existing Escape path, but the loop is new in this stage; a correct fix is to route the player modal's Escape/backdrop close through `closeVideoPlayer()` (or register an on-close hook) so the loop is stopped and `src` cleared. |
| F2 | P3 | Open-paused first paint | `#vpTime` is not reset when the player opens; opening paused after a previous session shows the old time (e.g. `0:02 / 0:04`) until the first `timeupdate`. | Cosmetic and pre-existing (the normal path autoplays and self-corrects within ~250 ms); only visible when autoplay is blocked or suppressed. Out of this stage's scope. |
| F3 | P3 | Player controls | `.vp-controls` is `opacity:0` and the reveal selector is `#videoPlayerModal .modal-body:hover …`, but this modal has no `.modal-body`; the controls only appear when the pointer is directly over the control strip itself. | Pre-existing player polish unrelated to the overlay; noted because controls are invisible on open until hovered. Out of scope here. |

`none` of the findings is caused by the interpolation change; no P0/P1.

## Notes

- The probe image was not named in the task; I used `probe-1.png` and read
  **DELTA-7**. If the orchestrator's key is a different probe file, only that
  comparison is affected.
- The 4 Hz concern was tested head-on: the app's `clearRect` was counted per
  second on the overlay canvas only, giving ~67 draws/s while playing and 0
  while paused. Note that Playwright's page must be brought to front first;
  in a background/occluded tab Chrome throttles rAF to 1 Hz and the very first
  sampler run measured 5 points in 4 s for that environment reason alone. After
  `page.bringToFront()` the same page gave 60 fps consistently; this is a tool
  artifact, not an app defect, and no screenshot or measurement in this report
  uses a throttled run.
- The Canvas2D `willReadFrequently` console warning in the log comes from this
  audit's `getImageData` pixel measurements, not from the app.
- Test data added to the demo DB as instructed: annotation **id 445** (image
  516, `animal_id NULL`). Remove with
  `DELETE FROM annotations WHERE id = 445` if the pristine seed is wanted.
- Line level maths moved to the pure module was not re-reviewed here (code
  auditor's job); behaviour only.
- Known project-1 demo thumbnail 404s were observed (images 16–34) and are
  recorded once below, not re-filed.

## Console and network

- Page load baseline: **13 console errors**, all
  `GET /api/images/<id>/thumb?v=2&size=96 → 404` (known demo thumbnails).
- Whole session (reload, player open/close/reopen, playback, seeks, three
  viewports, two themes, language switch): **34 console ERROR lines, 34 of them
  thumbnail 404s, 0 others**. Thumbnail 404s repeat because the grid reloads its
  thumbs on viewport change (images 16–21 twice, 22–34 once).
- Player traffic: `GET /api/videos/2/frame_annotations → 200`,
  `GET /api/videos/2 → 200`, `GET /api/videos/2/stream → 206` (verified
  directly after the restart). **0 failed player requests.**
- 1 warning, this audit's own instrumentation:
  `Canvas2D: Multiple readback operations using getImageData…`.
- Per-scenario deltas: +0 errors on open/play/pause/seek/toggle/reopen; the only
  new errors were 8 further thumbnail 404s when the viewport changed to 1920 and
  back to 1440.

## Server

- Used `http://127.0.0.1:8010` only. Never touched, restarted or reused
  `:8000`; I did not start, restart or stop any server.
- The orchestrator restarted `:8010` once mid-audit. No step of this audit
  returned a connection error; the key measurements (reopen geometry, redraw
  rate, theme, locale) were repeated after the restart and are the ones
  reported. At the end of the run `GET /api/health → 200` and
  `GET /api/videos/2/stream (Range: bytes=0-1023) → 206`; the seeded video and
  both original annotations are intact, the NULL test annotation (445) is mine.

## Not verified

- EN at 1280 px visually — checked in the DOM (labels `Smooth boxes` /
  `Show boxes`, no clipping) but the 8-screenshot budget was spent on the
  states the brief names; no EN screenshot.
- Autoplay with real audio output and GPU-composited rendering — the demo has
  no audio device and runs in an automation browser; the play/pause path and
  timing were verified numerically (icon, time, seek, draw rate) instead.
- Anything requiring a real user session signed into team mode — not touched by
  this stage.
