# visual-audit-1 — 2026-12-03-interpolation-overlay-p2

Round 1. Auditor: visual-auditor. Target: `http://127.0.0.1:8010` only.
Scope: brief acceptance bullets **5** (canvas size guard) and **6** (Escape
closes the player), plus a regression re-check of the player states from
`2026-12-02-video-overlay-c`.

## Vision

`ok` — `scripts/fixtures/vision/probe-1.png` reads **DELTA-7** (black sans text
on white). No probe file was named in the task; this is the probe this pipeline
used in the previous run.

## Verdict

**PASS WITH NOTES**

Both in-scope bullets pass on the running tree: the guard never rewrites the
canvas backing store per frame and picks up a playback-time viewport resize on
the very next draw; Escape now runs `closeVideoPlayer()` (paused, `src` cleared,
rAF stopped, focus restored). Two **pre-existing** visual defects are recorded
(P2/P3); neither is introduced or worsened by this diff, and both exist at every
width including the fresh 1440 open.

## Environment

- `http://127.0.0.1:8010`, project 1, video id **2** (`interp-demo.mp4`, 4 s,
  fps 10, extract_fps 1, frames 0..3, `animal_id=5` at x=0.15/0.62), opened with
  `window.openVideoPlayer(2)`. `GET /` → 200, `GET /api/videos/2/stream` → 206,
  `frame_annotations`/`videos/2` → 200.
- Chromium (Playwright), DPR 1, page brought to front before every timing
  measurement (background rAF throttles to 1 Hz — tool artifact, not an app
  defect).
- Viewports 1280×800, 1440×900, 1920×1080; themes light and dark via
  `window.setThemeMode()`; RU and EN via `window.setLang()`; reduced motion
  emulated with `prefers-reduced-motion: reduce`.
- Instrumentation (audit only, not app code): wrapped the `canvas.width/height`
  setters and `CanvasRenderingContext2D.clearRect/strokeRect` for the overlay
  canvas to count backing-store resets, draws, and box rects.

## States captured

All paths under `docs/agents/runs/2026-12-03-interpolation-overlay-p2/screens/`.
Box x is the normalised left edge of the `#5` (green) stroke measured from the
canvas bitmap and mapped with the app's own `draw()` maths; "center" values
match the analytic line `0.25 + 0.47·(t/3)` for the box centre.

| # | State | File | What is visible / measured |
|---|---|---|---|
| 1 | Paused first paint, t=0, light, 1440×900 | `1-paused-first-paint-1440-light.png` | Player open and paused at `0:00 / 0:04`; green `#5` box at frame-0 geometry (left 0.1474, w 0.204) plus the blue NULL box top-left; Smooth boxes and Show boxes checked; no controls (pre-existing hover-only reveal). |
| 2 | Paused t=1.5, light, 1440 | `2-t1.5-1440-light.png` | Green box left 0.3830 (analytic 0.3850), badge `#5`; canvas 1214×675 = video client box; time label `0:01 / 0:04` (read from DOM). |
| 3 | Mid-playback resize 1440→1280, light | `3-mid-playback-resize-1280-light.png` | Shot taken while playing right after the resize: box at 0.5243 for ct 1.751 (analytic 0.5243), sibling positions continuous, canvas backing 1070×600 = new video box, 0 overflow. |
| 4 | Hold past last frame, t≈3.7, light, 1920×1080 | `4-hold-t3.5-1920-light.png` | Box held at 0.6185 (frame-3 geometry), time `0:03 / 0:04`; modal 1728 px wide, no horizontal overflow, box not clipped. |
| 5 | t=2.5, dark, 1440 | `5-t2.5-1440-dark.png` | Dark modal and chrome; green box left 0.5400 (analytic 0.5417), blue NULL box at 0.0481; RU title «Плеер видео» legible; controls hidden until hover (pre-existing); 0 overflow. |
| 6 | Immediately after Escape, settled, light, 1440 | `6-after-escape-1440-light.png` | Player gone (backdrop `display:none`), workspace visible; Экспорт has the 2 px focus ring — the returned focus (`:focus-visible` true). |
| 7 | EN, 1280, controls revealed | `7-en-1280-controls.png` | Title “Video player”, `0:01 / 0:04`, `1x`, checkboxes “Smooth boxes” / “Show boxes” fully visible and untruncated (81/81 and 69/69 px); green box at 0.3833; no untranslated key. |

## Acceptance

### Bullet 5 — `draw()` writes `canvas.width/height` only when the size changed; playback continuous, no visual change

**PASS (with a pre-existing note, finding F1).**

- **Not reset per frame:** during a full 4.3 s playback pass at 1440 the
  overlay was drawn **185 times** and the canvas `width`/`height` setters were
  called **0 times** (`sizeSetsDuringPlay: 0`). The only writes in the session
  are 2 per real size change (one `w`, one `h`), at open and per resize.
- **A needed resize is not skipped:** 1440→1280 while playing produced exactly
  one size transition at ct 1.751 (`1214×675 → 1070×600`), immediately followed
  by a normal draw; the backing store equalled `el.clientWidth/clientHeight`
  afterwards (1070×600), box centre `0.5243` against an analytic `0.5243`,
  box aspect 120/120 = 1.0 in canvas pixels. The later 1280→1920 and 1920→1440
  resizes likewise produced a fresh backing store matching each new box
  (1646×810 at 1920, 1214×675 back at 1440).
- **Continuity / no stale frame:** 136 `#5` samples across the resize, **0
  backward steps**, max per-sample delta 0.0226 (one ~0.14 s rAF gap in the
  audit sampler). The first draw after the resize already used the new backing
  size (the transition is recorded on that draw), so no stale frame is shown
  while playing; no draw was skipped across the resize. Measured centres:
  ct 0.52 → 0.3316, ct 1.50 → 0.4855, ct 2.50 → 0.6418, ct ≥3.0 → 0.720 held
  (shots 2, 3, 5, 4).
- **"Not stretched":** drafting is correct in the app's coordinate space, but
  the canvas **element** is 48 px wider than the video element (`.modal > *`
  adds 24 px padding each side; the absolutely-positioned canvas fills the
  padding box). The bitmap is therefore displayed 1.04–1.045× wider and offset
  by up to ±14 px at the video edges at every width. This is pre-existing (the
  base line set the same `canvas.width = el.clientWidth`; `index.html` and
  `style.css` are untouched by this diff) and identical before and after the
  resize. Filed **F1 (P2)**; it is not a skipped resize by the guard.
- Smooth boxes OFF at t=1.5 snaps to frame-0 geometry (0.1474) and back ON
  restores 0.3830; 10 rapid toggles leave one consistent state; reopen leaves
  **1 canvas / 1 video** and **59 draws/s** (no stacked rAF loop).

### Bullet 6 — Escape calls `closeVideoPlayer()`; X and backdrop unchanged; no other modal's Escape changes

**PASS.**

- **Escape while playing:** pre-state `paused=false`, ct 0.805, `src=/api/videos/2/stream`.
  After Escape: modal `display:none`, `MODAL_STACK=[]`, `paused=true`,
  `currentTime` 0 → 0 over 700 ms (**does not advance**), `src` attribute removed
  (`null`, `readyState` 0), overlay draw count delta **0 / 700 ms** (rAF stopped;
  no repaint), no audio track (`webkitAudioDecodedByteCount 0`, silent demo).
- **Focus:** with `#exportBtn` as the pre-open focus, Escape returned focus to
  `exportBtn` with `:focus-visible = true` (shot 6). With the app's own overflow
  item `#videoPlayerBtn` as the opener, focus fell back to `#mainContent` — the
  **documented fallback** in `closeModal` — because the overflow menu closes on
  Escape and hides the trigger. Both outcomes are within the acceptance.
- **X button:** identical (paused, ct frozen, `src` null, 0 draws, focus
  `exportBtn`).
- **Backdrop mousedown** at (20,450): identical.
- **Shared Escape chain:** stack `[videoPlayerModal, shortcutsModal]`; first
  Escape closed **only** `shortcutsModal` — the player stayed open and playing
  (ct 1.04 → 2.61, +18 draws in 500 ms); the second Escape then closed the
  player (paused, `src` null, 0 draws, focus `exportBtn`). Escape with no modal
  open is a no-op.

### Regression re-check of yesterday's states

First paint (paused, box drawn without pressing play), playback at t≈0.5/1.5/2.5,
hold at t≈3.5, smooth-box toggle, re-open, light/dark, 1280/1440/1920, RU/EN,
reduced motion — all as reported above. No state regressed.

## Findings

| id | severity | state | what | why it matters |
|---|---|---|---|---|
| F1 | P2 | Any width, player open (pre-existing) | The overlay canvas fills the wrapper’s **padding box** (24 px padding each side from `.modal > *`) while `draw()` sizes its bitmap from the **video** box (`el.clientWidth/Height`). At 1440 the canvas is 1262.4 px wide with a 1214 px backing (x-scale 1.0399); at 1280 it is 1118.4 / 1070 (1.0448). The drawn box is 4 % wider than the video content and shifts up to ~14 px at the frame edges (exact at the centre). | A 4 % horizontal scale of the overlay and a small lateral misalignment against the video feature; the brief’s literal “not stretched / not blurry” is not met. It is present at every width, before and after the resize, and is **not caused by this diff** (base set the same value; HTML/CSS untouched). Correct fix: back the bitmap from the canvas’s own client box (or make the canvas match the video box, e.g. `inset: 0 24px`), optionally × DPR. |
| F2 | P3 | Window resized while the player is **paused** (pre-existing) | Nothing triggers a redraw on window resize; the last frame stays in the old backing store and is stretched until the next draw (seek, frame step, toggle, or playback). Reproduced: after 1280→1440 while paused, the canvas stayed 1070×600 in a 1214×675 box until `vpToggleBoxes()` ran. | A blurry/stretched overlay after a paused resize. Unchanged by this diff (the old code also only resized inside `draw()`); during playback the next rAF fixes it within a frame, which is what bullet 5 asks for. A `ResizeObserver` on the canvas (or a window resize listener calling `draw`) would close it. |

Yesterday’s F1 (**Escape left the video playing and the rAF ticking**) is
**closed** and verified by bullet 6. No P0/P1. Nothing else regressed.

## Console and network

- Whole session (page load, ~12 open/close cycles, playback, seeks, resizes
  1280/1440/1920, light/dark, RU/EN, reduced motion): **115 console ERROR lines,
  all `GET /api/images/<id>/thumb?v=2&size=96 → 404`** for the known demo
  thumbnails (images 16–34); **0 other errors**. 3 warnings, all this audit’s
  own `Canvas2D: Multiple readback operations using getImageData` (my pixel
  measurement), none from the app.
- Player traffic: `GET /api/videos/2/frame_annotations → 200`,
  `GET /api/videos/2/stream → 206`, `GET /api/videos/2 → 200` on every open.
  **0 failed player requests**; the only failed requests are the thumbnail 404s
  above (regenerated whenever the grid relayouts on a viewport change).

## Not verified

- Real audio output — the demo file has no audio track (`webkitAudioDecodedByteCount 0`)
  and the automation browser has no output device; silence is asserted from
  `paused=true` plus no audio track, not by listening.
- HiDPI rendering — the automation browser reports DPR 1, so the pre-existing
  “backing store in CSS px” behaviour cannot be judged; not touched by this diff.
- A literal A/B against the base build — no second instance was allowed. The
  equivalence is argued from the one-line diff: the base assigned the same
  `el.clientWidth/Height` to `canvas.width/height` on every draw.

## Notes

- The probe image was not named in the task; `probe-1.png` was used and reads
  **DELTA-7**.
- The demo DB still carries yesterday’s test annotation **id 445** (image 516,
  `animal_id NULL`); I added no data. The page was restored to RU + light and
  the player closed at the end.
- Pre-existing F3 from yesterday (`.vp-controls` only reveal when the pointer is
  over the strip because this modal has no `.modal-body`) is unchanged and not
  re-filed; shot 7 reveals the controls by hovering the strip.
- The `getImageData`-based box measurements force a slow path; draw counts per
  second are therefore a lower bound (43–59/s) and not a frame-rate verdict.

## Server

- Used `http://127.0.0.1:8010` only. Never touched, restarted or reused `:8000`;
  I did not start, restart or stop any server.
- `GET /api/health` → 200 (`status: ok`, db/disk/ffmpeg/model true) at the end
  of the run; the browser log shows `GET /api/videos/2/stream → 206` on every
  open. Seeded video 2 and both original annotations intact.
