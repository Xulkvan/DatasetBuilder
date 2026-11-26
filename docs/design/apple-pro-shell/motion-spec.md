# Motion specification — Apple Pro shell

Apple gives criteria, not milliseconds. The numbers below are the project tokens
from `style.css`; the criteria come from the HIG pages linked in
[`hig-basis.md`](hig-basis.md).

Read with `decisions.md` D10, D11 and D16.

---

## 1. Principles

1. **Purpose.** Motion explains a change: enter/exit, state change, spatial
   continuity. If it explains nothing, it does not animate.
2. **Brevity.** Short and precise. No one waits for an animation.
3. **Frequency.** Do not animate frequent interactions: hover, rows, boxes,
   tags, typing, selection. This is the most important rule for an annotation
   tool.
4. **Optional.** Reduce Motion is a complete alternative, not a broken
   half-state.
5. **Physical only where a gesture is physical.** The drag ghost follows the
   pointer; the rest of the UI does not bounce.
6. **No blur in/out, no z-depth, no looping decoration.**

HIG Motion: “In apps, generally avoid adding motion to UI interactions that
occur frequently.” HIG Accessibility: reduce automatic/repetitive animation;
tighten springs; track gestures directly; avoid animating depth; replace x/y/z
transitions with fades; avoid animating into and out of blurs.

---

## 2. Tokens (existing)

| Token | Value | Use |
|---|---|---|
| `--dur-instant` | 80ms | press feedback, checkbox tick |
| `--dur-fast` | 120ms | hover tint, menu, tooltip, panel |
| `--dur-normal` | 180ms | pane change, popover, modal, switch |
| `--dur-lift` | 240ms | sheet, list settle |
| `--dur-slow` | 320ms | theme cross-fade, large surface |
| `--dur-story` | 480ms | reserved; do not use in the shell |

| Token | Curve | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(0,0,.2,1)` | enter |
| `--ease-in` | `cubic-bezier(.4,0,1,1)` | exit |
| `--ease-standard` | `cubic-bezier(.25,.1,.25,1)` | colour/state |
| `--ease-emphasized` | `cubic-bezier(.2,0,0,1)` | panes, sheets, switch |
| `--ease-spring` | `cubic-bezier(.34,1.56,.64,1)` | existing trash lid only |

`--ease-spring` is not a real spring: it overshoots early and does not carry
velocity. It stays only on the frozen trash lid. Do not use it for new controls;
do not use it for the switch.

---

## 3. Surface table

| Surface | Trigger | Motion | Token | Reduced motion |
|---|---|---|---|---|
| Toolbar press | pointer down | background tint only, no travel/scale | `--dur-fast` | tint remains |
| Toolbar selected | toggle | tint + accent icon | `--dur-fast` | tint remains |
| Sidebar ↔ rail | toggle | grid columns 248 ↔ 52 | `--dur-normal` / `--ease-emphasized` | instant |
| Inspector open/close | toggle | grid column 300 ↔ 0 | `--dur-normal` / `--ease-emphasized` | instant |
| Rail panel open | button | opacity + 2px translate, no scale/height | `--dur-fast` / `--ease-out` | opacity only |
| Rail panel close | close | opacity + 2px, 80–120ms | `--dur-fast` / `--ease-in` | opacity only |
| Rail panel resize | content change | size transition, only here | `--dur-normal` | instant |
| Toolbar More menu | open | opacity + 2px | `--dur-fast` | opacity only |
| Popover | open | existing `c-popover-in`; no height/stagger | `--dur-normal`/`--ease-out` | opacity |
| Sheet | open/close | existing fade + scale .985→1 | existing | fade |
| Alert | open | existing fade; no bounce | existing | fade |
| Switch | toggle | thumb translate + track tint, no bounce | `--dur-normal` / `--ease-emphasized` | instant |
| Tags | toggle | none | — | none |
| Save indicator | save | existing 400ms scale pulse (frozen; docs matched the code in Phase 7) | existing | no pulse |
| Trash lid | drag over bin | existing −45° rotation | existing | existing 2px step |
| Trash view | click | existing crossfade | existing | existing instant |
| Drag ghost | drag | existing 1:1 rAF, no easing | — | existing no travel |
| Drop settle | drop | existing shrink/fade into bin | existing | existing fade in place |
| Rows / boxes | render | **none** | — | — |
| Progress | value | existing determinate fill/spinner | existing | existing |
| Focus mode | toggle | existing instant hide; no new travel | — | instant |
| Theme switch | system toggle | existing background cross-fade | `--dur-slow` | instant/short |

---

## 4. Specific implementation rules

### 4.1. CSS vs WAAPI

- CSS transitions for state that stays in the layout: colour, background,
  border, opacity, transform.
- WAAPI via `js/motion.js` for enter/exit that may be interrupted or cancelled.
- Do not add `@keyframes` loops except the existing spinner.
- Do not use `transition: all`.
- Do not animate `height`, `width`, `top`, `left`, `margin` for interaction
  feedback. The one documented exception is a popover/panel whose content
  changes size; HIG Popovers explicitly asks for a smooth size change there.

### 4.2. Panes

The sidebar/rail and inspector are structural changes. A one-off
`grid-template-columns` transition is acceptable; it is not hover feedback.
Measure it with a 4× CPU trace at 500 rows. Reduced motion: instant.

Do not use a `width` transition on the toolbar, buttons or rows.

### 4.3. Rail panels

- Open: opacity 0→1 + translateX(-2px)→0, 120ms.
- Close: opacity 1→0 + 2px, 120ms.
- No scale. No height animation. No stagger.
- When the trash pre-hook opens the Images panel before the existing
  view-transition, set `data-instant="1"` so the panel is already in place; the
  trash crossfade is the only motion the user sees.
- If the panel content changes size (e.g. filters), animate size only if it is
  visibly jarring; otherwise let it change instantly. HIG permits the smooth
  size change, it does not demand it.

### 4.4. Switch

- Track: background/border tint, 120–180ms.
- Thumb: `transform: translateX(...)`, 180ms `--ease-emphasized`.
- No stretch, no overshoot, no bounce. The Motion Studies toggle is not a HIG
  pattern; Apple’s switch communicates state, it does not play.
- The track must not rely on colour alone: the thumb position and the
  `aria-checked` state carry the meaning.

> **Implementation note (Phase 7, 2026-11-26).** The `c-switch` factory sets
> `role="switch"` on a native checkbox; `aria-checked` is left to the platform
> (`checked`) and was **not** added in Phase 7 — it is recorded as a deferred P2
> in the Phase 7 debt register, because changing the ARIA contract of a control
> is not a mechanical cleanup.

### 4.5. Data

No motion on:

- annotation boxes entering/leaving/settling;
- list rows entering/leaving/reordering;
- thumbnail upgrades;
- tag chips;
- counts/badges (except the existing trash counter pulse, frozen);
- hover in a dense list;
- canvas zoom/pan (direct manipulation, not animation).

This deliberately removes legacy `boxEnter`, `boxSettle`, `drawDot`,
`rowEnter`, `rowLeave`-style flourishes from the shell path. Do not add new
versions of them.

### 4.6. Drag and trash

Frozen. Do not change thresholds, ghost math, magnetic park, drop settle, lid
rotation or the crossfade. The shell only ensures the Images panel is visible
before the existing transition runs.

---

## 5. Reduce Motion

Replace the legacy global override:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}
```

with per-component rules. The global rule kills the 80ms opacity fades the
spec promises and is too blunt to audit. The new behaviour:

| Normal | Reduced |
|---|---|
| Panes slide/grid | instant |
| Rail panel translate | opacity only, ≤80ms |
| Menu translate | opacity only |
| Sheet scale | opacity only |
| Switch thumb travel | instant state change |
| Save pulse | none |
| Trash lid rotation | existing 2px step |
| Drag ghost tilt/scale | existing no travel |
| Row/box flourishes | none (already none) |

Do not remove all feedback: colour/opacity state changes remain.

`js/motion.js` already collapses WAAPI travel to opacity with an 80ms cap; keep
that behaviour. The CSS side must match it.

---

## 6. Reduce Transparency and Increase Contrast

### Reduce transparency

```css
@media (prefers-reduced-transparency: reduce) {
  .c-toolbar, .c-sidebar, .c-rail, .c-inspector,
  .c-popover, .c-menu, .c-sheet {
    background: var(--surface);
    backdrop-filter: none;
  }
}
```

The shell is solid by default (D17), so this is a safety net rather than a
major re-skin. Do not add glass to the content layer.

### Increase contrast

```css
@media (prefers-contrast: more) {
  :root { --separator: ...stronger...; }
}
```

Use token overrides, not per-component hex. Check light and dark.

---

## 7. Forbidden in new shell code

| Don't | Why |
|---|---|
| `transition: all` | animates layout/paint by accident |
| `box-shadow` animation | paint cost; the legacy dirty dot is frozen, do not copy it |
| `filter: blur()` in/out | HIG Accessibility explicitly warns |
| z-axis/depth animation | HIG Accessibility |
| height/width spring | layout thrash; popover resize is the only size exception |
| stagger on lists/menus | decorative, competes with reading |
| looping decorative animation | distracts; pulse only for genuine ongoing activity |
| hover translate/lift/scale | dense tool |
| bounce on destructive/state | playful, wrong tone |
| animation on data rows/boxes | frequent UI |
| `will-change` outside an active drag | memory/compositor cost |

---

## 8. Verification

- DevTools “Emulate CSS media feature prefers-reduced-motion: reduce”:
  - panes instant;
  - panel/menu/sheet fade with no translate/scale;
  - switch instant;
  - trash lid steps 2px;
  - no save pulse.
- “prefers-reduced-transparency: reduce”: no `backdrop-filter` on shell
  surfaces; content remains legible.
- “prefers-contrast: more”: separators visible in both themes.
- 4× CPU trace at 500 rows: pane toggle, rail panel open/close, menu, drag.
  Gate: p95 ≤ 16.7ms, max ≤ 33.4ms, zero frames > 33.4ms on the exercised path.
- Slow-motion/frame-by-frame review of the panel, sheet and trash transition.
