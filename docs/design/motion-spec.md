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
| `--ease-emphasized` | `cubic-bezier(.2, 0, 0, 1)` | sheets, view changes |
| `--ease-spring` | `cubic-bezier(.34, 1.56, .64, 1)` | drag settle, lid, thumb |

Springs that need overshoot use a generated `linear()` curve (Motion AI Kit),
not a hand-tuned cubic-bezier. Store generated curves as tokens.

**Never** animate `height`, `width`, `top`, `left`, `margin` or `box-shadow`
for interaction feedback. Use `transform`, `opacity`, `filter`.

---

## 2. Interaction table

| Interaction | Motion | Duration / curve |
|---|---|---|
| Hover (dense control) | background tint only | 120ms standard (`--dur-fast`) |
| Press | `scale(.98)` | 80ms out (`--dur-instant`), release 120ms (`--dur-fast`) |
| Focus | 2px ring, 2px offset | instant; `outline-offset` is not reliably interpolable |
| Tooltip open | fade + 2px rise | 120ms out (`--dur-fast`), 0ms close |
| Popover / menu | fade + `scale(.98→1)` from origin | 180ms out (`--dur-normal`) |
| Modal | scrim fade + `scale(.98→1)` | 180ms emphasized (`--dur-normal`) |
| Sheet (right) | `translateX(100%→0)` + scrim | 240ms emphasized |
| Toast | `translateY(8px→0)` + fade | 200ms out; exit 150ms in |
| List reflow | FLIP, `translate` only | 220ms standard |
| View change (list ↔ trash) | crossfade 120ms + content 180ms | 240ms total |
| Segmented thumb | matched-geometry slide (W2 `segmented.js`; the legacy control swaps in place) | 180ms emphasized; width lands in one frame, only `transform` animates |
| Switch | thumb slide + track tint (W2 `switch.js`; the legacy control only tints the track) | 220ms spring |
| Progress | width is data, not motion; value tween ≤ 200ms | 200ms linear |
| Row delete (non-drag) | collapse via FLIP, 1 idea | 220ms standard |

Loading skeletons pulse opacity only (no shimmer gradients in dark mode).

Rows that still carry literal millisecond values (Toast, List reflow, Row
delete) describe components that do not exist yet. When they are built, map
them to tokens: Toast `--dur-normal` in / `--dur-fast` out, reflow and row
delete `--dur-lift`. No new hand-written duration enters a component.

Known legacy exception (M2): the command palette still enters with
`commandPaletteIn 260ms var(--ease-emphasized)` in `style.css`. It predates the
token layer; W3 maps it to `--dur-lift` and reviews the scale/rise. Under
reduced motion it is already zeroed by the global rule.

W5 (M3) changed only the canvas transform maths: the viewport is the crop
rectangle and the stage is translated by `-pad × zoom`, with the same single
`translate(...) scale(...)` write per frame. No new animated property, duration
or curve entered a component; reduced motion is unaffected. Sidebar thumbnails
switched source (`thumb?v=2`) without a transition, so the list does not move
on a thumb upgrade.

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
6. **Magnetic snap:** inside 24px of the trash centre, the ghost eases to the
   bin (120ms out) and the lid opens.
7. **Drop:** ghost shrinks to 0.2 and fades into the bin (180ms); the row is
   removed with FLIP (220ms); the counter increments with a single 120ms scale
   pulse (1 → 1.12 → 1).
8. **Cancel:** Esc or drop outside → ghost returns to origin (200ms out).

**Trash icon anatomy:** body and lid are separate SVG groups. The lid rotates
`-45deg` around its hinge when a valid drag enters, with a 180ms spring, and
closes with a 220ms settle. No lid motion under reduced motion.

**Keyboard equivalent (mandatory):** `Delete` moves the focused row to trash,
`Shift+Delete` asks for permanent deletion, `Ctrl/Cmd+Z` (or toast Undo)
restores the last move. Announce with `aria-live="polite"`.

---

## 4. Reduced motion

`prefers-reduced-motion: reduce` is a complete mode, not a partial opt-out.

| Normal | Reduced |
|---|---|
| Sheet slides | appears instantly, scrim fades 80ms |
| Modal scales | fades 80ms |
| Ghost follows pointer | ghost stays at pointer with no tilt/scale |
| Lid opens | lid snaps open with no rotation |
| Row FLIP collapse | row disappears, list reflows instantly |
| View crossfade | instant swap |
| Segmented slide | selected state changes instantly |

No motion may be required to understand state. Test with the DevTools
"Emulate CSS media feature prefers-reduced-motion".

---

## 5. Performance rules

- Animate only compositor-friendly properties; keep work off the main thread.
- `will-change: transform` only while a drag is active; remove on drop.
- Never animate `backdrop-filter`. Materials are static per surface.
- Cap concurrent transforms: one ghost, one sheet, one list reflow.
- Verify with a 4× CPU throttle performance trace; no frame > 16.7ms during a
  drag on a 1080p viewport with 500 rows.
- Long lists use the existing virtual scroller + FLIP; do not animate every row.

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
