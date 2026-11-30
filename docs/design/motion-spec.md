# Motion specification — 16.x

Motion in DatasetBuilder explains change, preserves spatial continuity, and
gets out of the way. It is Apple-flavoured: interruptible, physical, quiet.

**Budget rule:** one moving idea per interaction. If two things move, one of
them is scenery (fade/opacity only) or they are choreographed as one gesture.

---

## 1. Tokens

| Token | Value | Use |
|---|---|---|
| `--dur-instant` | 80ms | primary press, checkbox tick |
| `--dur-fast` | 120ms | hover tint, icon press, tooltip open, focus colours |
| `--dur-normal` | 180ms | popover, menu, modal, small enter |
| `--dur-lift` | 240ms | sheet, save indicator, drag settle (W6) |
| `--dur-slow` | 320ms | theme cross-fade, progress fill, large surface |
| `--dur-story` | 480ms | rare, first-run only (reserved) |

| Token | Curve | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(0, 0, .2, 1)` | enter, release |
| `--ease-in` | `cubic-bezier(.4, 0, 1, 1)` | exit |
| `--ease-standard` | `cubic-bezier(.25, .1, .25, 1)` | colour, small state |
| `--ease-emphasized` | `cubic-bezier(.2, 0, 0, 1)` | panes, sheets, view changes, switch |
| `--ease-spring` | `cubic-bezier(.34, 1.56, .64, 1)` | frozen trash lid only (never a control, never the switch) |

Springs that need overshoot use a generated `linear()` curve (Motion AI Kit),
not a hand-tuned cubic-bezier. Store generated curves as tokens.

**Never** animate `height`, `width`, `top`, `left`, `margin` or `box-shadow`
for interaction feedback. Use `transform`, `opacity`, `filter`.

---

## 2. Interaction table

| Interaction | Motion | Duration / curve |
|---|---|---|
| Hover (dense control) | background tint only | 120ms standard (`--dur-fast`) |
| Press | background tint only (`--fill-2`; `brightness(.96)` for primary). No scale, no travel | 80–120ms (`--dur-instant`/`--dur-fast`) |
| Focus | 2px ring, 2px offset | instant; `outline-offset` is not reliably interpolable |
| Tooltip open | fade + 2px rise | 120ms out (`--dur-fast`), 0ms close |
| Popover / menu | fade + `scale(.98→1)` from origin | 180ms out (`--dur-normal`) |
| Modal / large dialog | scrim fade + top-drop (`translateY(-12px→0) scale(.995→1)`), starting from a rendered closed frame (`@starting-style`) for both the legacy `.modal` and the kit `.c-modal` | panel 180ms emphasized (`--dur-normal`); scrim 120ms (`--dur-fast`) |
| Alert (`#dialogModal`) | scrim fade + `scale(.98→1)`, no travel, no bounce | 180ms emphasized (`--dur-normal`) |
| Sheet (right) | `translateX(100%→0)` + scrim | 240ms emphasized |
| Toast | `translateY(6px→0)` + fade | `--dur-normal` / `--ease-emphasized` in; `--dur-fast` / `--ease-in` out |
| List reflow | **none** — rows appear, leave and reorder without travel (Phase 5) | — |
| View change (list ↔ trash) | root crossfade (`startViewTransition`); opacity-only fallback | `--dur-lift` both layers; fallback fade `--dur-normal`; instant under reduced motion |
| Segmented thumb | matched-geometry slide (W2 `segmented.js`; the legacy control swaps in place) | 180ms emphasized; width lands in one frame, only `transform` animates |
| Switch | thumb slide + track tint, no overshoot (W2 `switch.js`) | 180ms `--ease-emphasized` |
| Progress | width is data, not motion; value tween ≤ 200ms | 200ms linear |
| Row delete (non-drag) | **none** — the row is removed immediately; no FLIP | — |

Loading skeletons are static (no pulse, no shimmer): the opaque `--surface-3`
block is the loading state.

### 2.1. 16.0 shell (ADR-0021)

The shell scope is fixed by
`docs/design/apple-pro-shell/motion-spec.md`; these are the values it lands on:

| Surface | Motion | Token |
|---|---|---|
| Sidebar ↔ rail | `grid-template-columns` 272 ↔ 52, one layout move | `--dur-normal` / `--ease-emphasized` |
| Inspector open/close | grid column 300 ↔ 0 | `--dur-normal` / `--ease-emphasized` |
| Rail panel | opacity + 2px translate, no scale/height/stagger | `--dur-fast` / `--ease-out` |
| `More` menu | opacity + 2px | `--dur-fast` / `--ease-out` |
| Shell press / hover | tint only; `transform: none` | `--dur-fast` |
| Switch | 180ms `--ease-emphasized`, no spring | `--dur-normal` |
| Behaviour icon / box chrome (W3.3) | **none** — the icon swaps its sprite `href`, the row is written with the box frame | — |
| Rows, boxes, tags, badges, skeleton points | **none** | — |

Panels and menus **fade** (120ms); panes may move (180ms) because the grid is a
structural change, not feedback. A resize that crosses a breakpoint lands in one
frame (`data-pane-instant`); only a user toggle animates. Exceptions that stay:
real spinners/progress, the frozen save `saved` pulse (400ms one-shot) and the
frozen trash lid/crossfade.

W4.1 added **no motion**: a behaviour change swaps one monochrome sprite symbol
(no crossfade, no colour tween) and the box's chrome row is geometry written with
the frame, so a box never pops or slides its chips. Behaviour is a picture plus a
name; motion has nothing to explain there.

Toast and non-drag row delete now exist and read their tokens
(`css/components.css`, `js/motion.js`); no hand-written duration is left in
them. The Sheet is the only component whose duration has no consumer: no 16.0
screen uses it (DESIGN §6). List reflow has no motion at all (Phase 5).

Known exception, kept in M4: the command palette entered with
`commandPaletteIn` (`--dur-lift`, `--ease-emphasized`, `scale(.96→1)` + 8px
rise). M4 mapped its 260ms literal to the token but did not remove the motion;
`review-animations` flagged an entrance on a 100+/day keyboard action as a P2
(missed simplification). **M5 removed the entrance entirely**: the palette is
present the frame it opens, the scrim still fades, and
`tests/test_motion_contract.py` now asserts there is no animation and no
keyframes. Radius moved to `--radius-lg` (14) and the glass to the DESIGN §4
`blur(20px) saturate(180%)`, so the palette is the same material as the rest of
the chrome instead of a heavier one-off.

### 2.2. W6 — dialogs are sheets, alerts scale, glass leaves the dialog

Owner decision 2026-11-26 (items 23 and 24), shipped in the 16.0.0 pre-release:

- **Surface.** Every modal, sheet and the command palette are **solid**
  `--surface-1` with a `--separator` hairline and `--elev-3`; no
  `backdrop-filter` on the panel. Glass is now popover/menu/tooltip/drag ghost
  only. The scrim is dim + **2px** blur — the settings-modal treatment — for
  every legacy and kit dialog.
- **Sheet.** A legacy `.modal` is a top-drop: `sheetDropIn` /
  `sheetDropOut`, `translateY(-12px) scale(0.995)` → `translateY(0) scale(1)`,
  `--dur-normal` / `--ease-emphasized` in, `--ease-in` out. The settings kit
  `.c-modal` uses the same transform pair on its transition, so the open state
  is identical whether the dialog is mounted on the legacy stack or the kit.
  `js/ui.js` flips the backdrop from `display: none` to visible and adds the
  open class in one task, so both shells declare their closed frame in
  `@starting-style`; without it the browser only sees the final style and the
  dialog snaps. The scrim fades in and out with the panel.
- **Alert.** `#dialogModal` keeps the shorter decision motion: `alertPop` /
  `alertDismiss`, `scale(0.98→1)`, no travel, no bounce.
- **Palette.** Still no entrance animation (M5). It is a keyboard surface and
  now a solid one.
- **Reduced motion.** Both stacks fade only — `modalFadeIn/Out` at
  `--dur-instant` for legacy, `.c-modal { transform: none; transition: opacity
  ... }` for the kit. No translate, no scale, complete state change.

W5 (M3) changed only the canvas transform maths: the viewport is the crop
rectangle and the stage is translated by `-pad × zoom`, with the same single
`translate(...) scale(...)` write per frame. No new animated property, duration
or curve entered a component; reduced motion is unaffected. Sidebar thumbnails
switched source (`thumb?v=2`) without a transition, so the list does not move
on a thumb upgrade.

**M5 close (2026-11-23) added no motion.** The trash round-trip now re-selects
the image after the main list has rendered (the W5 crop needs its metadata), so
the photo no longer comes back as a full-frame square; it is a state change
with no travel. The palette stays instant, and the reduced-motion palette
measures `animation: none`, `transform: none`, `opacity: 1`. The primary fill
change and the 11px badge/kbd are colour and type, not motion. The drag
scenarios, including the new round-trip regression, pass 9/9 under the same
reduced-motion emulation.

---

## 3. Drag & drop physics

**Source of truth:** pointer events, not HTML5 DnD, for internal moves.

1. **Threshold:** 6px before drag starts; below it, treat as a click.
2. **Ghost:** clone of the row thumbnail at 1:1 size, `scale(1.02)`,
   `elev-2`, max 1.5° tilt based on horizontal velocity.
3. **Follow:** ghost position = pointer + grab offset, updated in
   `requestAnimationFrame`; no CSS transition on position while dragging.
4. **Auto-scroll:** 12px edge zone, speed proportional to distance.
5. **Targets:** valid drop zones highlight with accent tint + 1px ring.
   Invalid zones do not react at all.
6. **Magnetic snap:** inside 24px of the trash centre the ghost eases (per
   frame, 55% of the remaining distance — S3/W4 raised it from 28% so the ghost
   reaches the park while the bin is still moving) to a park **just under** the
   bin — `left = bin.left`, `top = bin.bottom + 16` — and the lid opens. The
   extra 10px over M4's `+6` clears the 16px count badge at the bin's
   bottom-right, so the ghost's corner cannot cover it (M4 D3, e2e-covered). The
   bin lives inside the scrolling sidebar body (W5.1 reversal), so its rectangle
   is re-read on every frame the scroller moved. The release snaps the ghost onto
   the park before it fades, so the last visible frame is the park. W5.2 (item
   12, kept by the 2026-11-27 review): the park is clamped — if the ghost does
   not fit below the bin it flips **above** it (`top = bin.top - 16 -
   ghost.height`), `top` is clamped to `8 … innerHeight - ghost.height - 8` and
   `left` to `max(8, bin.left) … innerWidth - ghost.width - 8`.
   The ghost stays visible with the sidebar bin and with the rail bin, which
   sits at the bottom and therefore always flips. The same 24px ring is the drop
   zone, so the lid never promises a drop the release rejects. Under reduced
   motion the ghost stays on the pointer; no travel.
7. **Drop:** ghost shrinks to 0.2 and fades into the bin (`--dur-normal`); the
   row is removed immediately (no FLIP; Phase 5 removed row travel); the counter
   increments with one `--dur-fast` scale pulse (1 → 1.12 → 1), none under
   reduced motion.
8. **Cancel:** Esc or drop outside → ghost returns to origin (`--dur-normal`,
   `--ease-out`).

**Trash icon anatomy:** body and lid are separate SVG groups. The lid rotates
`-45deg` around its hinge when a valid drag enters, with `--dur-normal` on
`--ease-spring`, and closes with `--dur-lift` / `--ease-standard`. No lid motion
under reduced motion: it steps down 2px.

**Keyboard equivalent (mandatory):** `Delete` moves the focused row to trash,
`Shift+Delete` asks for permanent deletion, `Ctrl/Cmd+Z` (or toast Undo)
restores the last move. Announce with `aria-live="polite"`.

---

## 4. Reduced motion

`prefers-reduced-motion: reduce` is a complete mode, not a partial opt-out.

| Normal | Reduced |
|---|---|
| Sheet slides | appears instantly, scrim fades 80ms |
| Modal / sheet enter (top-drop, scale, slide) | panel and scrim fade 80ms (`--dur-instant`), no travel |
| Ghost follows pointer | ghost stays at pointer with no tilt/scale |
| Lid opens | lid steps down 2px, no rotation |
| Drop settle | ghost fades out in place (≤80ms), no shrink or travel |
| Row delete / list reflow | row disappears, list reflows instantly (no FLIP) |
| View crossfade | instant swap |
| Counter pulse | no pulse; the number changes |
| Segmented slide | selected state changes instantly |
| Shell panes (sidebar ↔ rail, inspector) | instant |
| Rail panel / `More` | opacity only, ≤80ms, no translate |
| Switch | instant state change, no thumb travel |
| Save `saved` pulse | none; the dot stays `saved` |
| Rows, boxes, tags, badges, skeleton points | none (already none) |

This is **per-component**: there is no global
`* { animation-duration: 0.001ms !important }` override. Removing that rule was
the point — a global kill switch also removed the 80ms fades and hid regressions
from audits. Colour and opacity state changes remain: reduced motion is a
complete alternative, not a dead UI.

`prefers-reduced-transparency: reduce` makes every shell surface opaque and
drops `backdrop-filter` (the shell is solid already; the rule is a safety net).
`prefers-contrast: more` strengthens separators through token overrides, not
per-component hex.

No motion may be required to understand state. Test with the DevTools
"Emulate CSS media feature prefers-reduced-motion".

---

## 5. Performance rules

- Animate only compositor-friendly properties; keep work off the main thread.
- `will-change: transform` only while a drag is active; remove on drop.
- Never animate `backdrop-filter`. Materials are static per surface.
- Cap concurrent transforms: one ghost, one sheet.
- Verify with a 4× CPU throttle performance trace on a 1080p viewport with 500
  rows. The gate is **p95 ≤ 16.7ms and no frame > 33.4ms**, reported next to the
  same-session idle rAF cadence: a p95 at the idle line means the path adds no
  measurable cost, and an absolute number below the display's own cadence
  cannot be reached. Max frame is the second half of the gate.
- Structural grid paths (pane toggle, inspector open/close) are the documented
  two-frame exception; the absolute 16.7ms number is a display budget, not a
  code constant.
- Long lists use the existing virtual scroller; rows never travel (no FLIP).

---

## 6. Anti-patterns

| Don't | Why |
|---|---|
| `transition: all` | animates layout and paint by accident |
| Global `button:hover { transform }` | every control jumps; destroys calm |
| Bounce on delete/confirm | makes destructive actions feel playful |
| Stagger on data tables | motion competes with reading |
| Animating shadows/filters on scroll | main-thread paint |
| Long easings (>400ms) for frequent actions | feels laggy at 100 ops/hour |
| Motion that cannot be interrupted | drags and sheets must be interruptible |

---

## 7. What 16.0 M4 shipped (W3 + W6)

`js/motion.js` is the only place that knows a duration or a curve now:
`duration(name)`, `ease(name)`, `animate(el, frames, opts)`, `captureRects()`,
`flip(fromRects)` and `prefersReducedMotion()`. It reads the tokens from the
cascade (fallbacks mirror §1) and, under reduced motion, collapses travel to
opacity (`animate(..., {reduced: 'none'})` for anything that must not animate).

Applied:

- The list reflow in `renderImageList()` **was** `flip()` in M4: capture rects,
  render, slide the survivors with `--dur-lift` / `--ease-standard`. **Phase 5
  removed it**: rows now appear, leave and reorder without travel; the FLIP
  helper is no longer imported. The history below is kept as written.
- Popover enters in `--dur-normal` (was `--dur-fast`, §2).
- The command palette has no entrance animation (M5): it is present on open.
- `transition: all` is gone from `style.css` and from the onboarding tour's
  inline `style.transition`; every remaining transition names its properties.
- View change list ↔ trash: `document.startViewTransition` with a `--dur-lift`
  root crossfade. Browsers without the API fade the section in (opacity only)
  through `.is-view-switching`. Reduced motion takes the legacy instant path.
- Drag to trash (W6): pointer events, 6px threshold, ghost anchored to the grab
  point (relative position, not the corner), 1:1 in `requestAnimationFrame`,
  magnetic park at `bin.left` / `bin.bottom + 16` once the pointer is inside 24px
  of the bin centre — W5.2 clamps it: no room below the bin flips the
  park above and pulls `left` and `top` into the viewport — and the same 24px ring is a
  **drop zone** — the lid never
  promises a drop the release rejects. The lid rotates −45° around its hinge and
  paints outside the 16px icon box (`overflow: visible`; W5.3 does not clip the
  open lid);
  the count badge sits at the bin's bottom-right (4px below it) so the lid's
  moving end is visible; the counter gets one `--dur-fast` pulse; one
  announcement channel (toast **or** live region, never both); toast with Undo,
  `aria-live` hints. Touch starts the drag after a 220ms hold so a swipe still
  scrolls; once the hold wins, a non-passive `touchmove` guard cancels the
  scroll and the context menu for the rest of the drag. Verified with real
  `Input.dispatchTouchEvent`, not just pointer-type logic.
- Reduced motion for the drag: no tilt or scale on the ghost, the ghost stays on
  the pointer while armed (no parking travel), the lid lifts 2px instead of
  rotating, the row disappears at once, the ghost fades in place.
- The tour spotlight snaps to the next element and only the tooltip fades/rises;
  the cutout is a full-viewport shadow and must not animate layout or paint.
- Touch: a 220ms hold starts the drag, then a non-passive `touchmove` guard keeps
  the scroll and the context menu out of the gesture. Verified with real
  `Input.dispatchTouchEvent`; a physical device remains the post-16.0 manual
  check.

### Performance

First pass, 2026-11-23, isolated 500-row instance (1280×1024). That window ran at
a **17.9ms idle cadence**, so the gate is shown next to its own idle baseline:

| Run | p50 | p95 | max | frames > 33.4ms |
|---|---|---|---|---|
| idle rAF (scroll session) | 17.9 | 18.7 | 19.6 | 0 |
| 500-row scroll, untraced | 17.8 | 18.4 | 20.2 | 0 |
| idle rAF (4× CPU) | 17.6 | 18.3 | 18.6 | 0 |
| drag, 4× CPU | 17.6 | 19.1 | 20.8 | 0 |

Close run, 2026-11-23, the same method on a **16.7ms (60Hz) cadence** — the
condition the first pass left open:

| Run | p50 | p95 | max | frames > 33.4ms |
|---|---|---|---|---|
| idle rAF | 16.7 | 17.0 | 17.3 | 0 |
| 500-row scroll ×3 | 16.7 | 16.8 | 17.2 | 0 |
| idle rAF (4× CPU) | 16.7 | 17.0 | 17.3 | 0 |
| drag, 4× CPU | 16.7 | 17.0 | 17.2 | 0 |

M5 close run, 2026-11-23, same script and instance (`node tests/e2e/perf-m4.mjs`):

| Run | p50 | p95 | max | frames > 33.4ms |
|---|---|---|---|---|
| idle rAF | 16.7 | 17.1 | 33.5 | — |
| 500-row scroll ×3 | 16.7 | 16.8 | 17.2 | 0 |
| idle rAF (4× CPU) | 16.7 | 17.0 | 17.1 | — |
| drag, 4× CPU | 16.7 | 17.0 | 17.3 | 0 |

The 33.5ms max sits on the idle pass, not the scroll or drag path; the gate
applies to those two and both report zero frames over 33.4ms.

Scroll and drag p95 sit at or below the idle line, so the path adds no
measurable cost; zero frames crossed 33.4ms in every pass. The absolute gate
writes 16.7ms; the measured 16.8–17.0 is the display's own rAF interval plus
sampling, which is why the idle row is printed beside it.

Baseline 2026-11-22: p95 20.0ms, max 67.4ms, 48% of frames over 16.7ms. The
per-frame drag cost fell from p95 50.2ms to 17.0ms (4× CPU) after the bin rect
was cached and hit-testing plus class writes became change-driven. The raw
4× drag traces are `docs/design/baseline/2026-11-23-m4/trace-drag-4x.json` and
`tests/e2e/perf-m4.mjs` (re-runnable).

### 16.0 shell (Phases 5–7)

**Phase 5 (2026-11-26)** removed the last data/motion debt: the global
`0.001ms` reduced-motion override, the switch spring, box enter/settle, row
enter/leave and tag transitions. The switch is 180ms `--ease-emphasized` with no
overshoot; `--ease-spring` is the frozen trash lid only. Reduced motion is
per-component.

**Phase 6** added the responsive width table and the inspector band; it
introduced no new motion (pane transition and rail-panel/More fades only, with
`data-pane-instant` on resize crossings).

**Phase 7 (2026-11-26)** accepted the pane toggle at p95 33.3–33.4ms on 4× CPU
as the known cost of animating a structural grid change (Phase 5 P2-01) and left
it unchanged. The save indicator's frozen pulse is **400ms**; earlier documents
said 420ms — the documents now match the code.
