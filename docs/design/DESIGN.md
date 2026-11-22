# DESIGN.md — DatasetBuilder 16

**Direction:** Apple Pro App. The clarity and physicality of Apple software,
at the density of a professional tool (Xcode, Final Cut, Logic).

This document is the contract for every visual decision in 16.x. If a value is
not here or in `style.css` tokens, it does not exist yet — propose it first.

Where a value describes a target the current build has not reached, the
component says so explicitly (for example the 32px row). Everything else in
this document was measured against the build on 2026-11-22 (M1).

---

## 1. Principles

1. **The data is the interface.** Photos, boxes and keypoints get the contrast,
   space and attention. Chrome recedes.
2. **Density is a feature.** Users work for hours. 28–36px rows, 13–15px text,
   tight but breathable grouping. No marketing-page air.
3. **Direct manipulation.** If something can be dragged, it follows the pointer
   with real physics; if it can be toggled, it answers immediately.
4. **One moving idea.** Each interaction has at most one motion story.
5. **Materials mean hierarchy.** Glass and translucency belong to floating
   chrome (sidebar, toolbar, sheets), never to content cards.
6. **Restraint over decoration.** No gradients for decoration, no glow, no
   shadow stacking, no animation on data that changes often.

Anti-goals: playful bounce, rainbow accents, card-in-card nesting, giant
headlines inside the app, decorative glass on every surface.

---

## 2. Typography

**Family:** `Inter Variable` (self-hosted `woff2`, OFL) with
`-apple-system, "SF Pro Text", "Segoe UI", system-ui` fallback.
No CDN — CSP is `font-src 'self' data:`.

- Asset: `fonts/InterVariable.woff2` (weight axis 100–900), licence in
  `fonts/Inter-LICENSE.txt`. Served from `/fonts/`, also bundled by `build.spec`.
- `@font-face` uses `font-display: swap`; `index.html` preloads the file with
  `as="font" crossorigin` so first paint does not reflow.
- Root stays `100%` (user text size is respected); the app chrome base is
  **13px**. The legacy rem scale is now honest: `0.8125rem = 13px`,
  `0.9375rem = 15px`, `1.0625rem = 17px`.

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `--font-11` | 11 / 1.35 | 500 | badges, meta, table captions |
| `--font-12` | 12 / 1.4 | 400–500 | secondary labels, hints |
| `--font-13` | 13 / 1.45 | 400 | body, rows, controls (default) |
| `--font-15` | 15 / 1.45 | 400–500 | section titles, primary body |
| `--font-17` | 17 / 1.35 | 600 | modal titles |
| `--font-20` | 20 / 1.25 | 600 | page titles |
| `--font-24` | 24 / 1.2 | 600 | rare hero numbers |
| `--font-28` | 28 / 1.15 | 600 | empty-state headline |

Rules:

- Base UI text is **13px**, not 17px. 17px is for document-like surfaces only.
- Document surfaces (guide, version history) read at `--font-15`; modal
  titles stay `--font-17`. Everything else in the app is 11–15px.
- No UI text below **11px**; badges use 11 rather than 9–10.
- Numbers in stats, counts, timers and metrics use
  `font-variant-numeric: tabular-nums`.
- Letter-spacing: `-0.01em` at 20px+, `0` at 13px, `0.01em` for all-caps labels.
- Uppercase only for 11px section labels, with `letter-spacing: 0.06em`.
- Max two weights per screen (400 + 600). 500 for controls.
- RU text is ~8–12% longer than EN: every truncation needs an `EN` check.

---

## 3. Colour

Semantic tokens first; palette values live only in the token blocks.

### Light

| Token | Value | Use |
|---|---|---|
| `--bg-app` | `#f5f5f7` | app background |
| `--surface-1` | `#ffffff` | panels, rows |
| `--surface-2` | `#fbfbfd` | inset areas |
| `--surface-3` | `#f0f0f2` | wells, tracks |
| `--text-primary` | `#1d1d1f` | |
| `--text-secondary` | `#6e6e73` | |
| `--text-tertiary` | `#8e8e93` | timestamps, placeholders |
| `--separator` | `rgba(0,0,0,0.08)` | hairlines |
| `--fill-1` | `rgba(0,0,0,0.04)` | hover |
| `--fill-2` | `rgba(0,0,0,0.08)` | pressed / track |
| `--accent` | `#0071e3` | actions, selection |
| `--accent-hover` | `#0077ed` | |
| `--success` | `#248a3d` | |
| `--warning` | `#b25000` | |
| `--danger` | `#d70015` | |

### Dark

`--bg-app #000`, `--surface-1 #1c1c1e`, `--surface-2 #232325`,
`--surface-3 #2c2c2e`, `--text-primary #f5f5f7`, `--text-secondary #a1a1a6`,
`--text-tertiary #8e8e93`, `--separator rgba(255,255,255,0.10)`,
`--fill-1 rgba(255,255,255,0.06)`, `--fill-2 rgba(255,255,255,0.10)`,
`--accent #0a84ff`, `--success #30d158`, `--warning #ff9f0a`, `--danger #ff453a`.

Rules:

- Text contrast ≥ 4.5:1; UI boundaries and icons ≥ 3:1.
- Selection = accent tint at 10–14%, not a saturated fill.
- Status colours are semantic only (success/warning/danger), never decorative.
- No raw hex in components. If a component needs a one-off, add a token.
- Dark mode is not an inversion: re-check elevation, shadows and glass.

---

## 4. Space, radius, elevation

**Spacing (4px grid):** `--space-1 4`, `--space-2 8`, `--space-3 12`,
`--space-4 16`, `--space-5 20`, `--space-6 24`, `--space-7 28`, `--space-8 32`,
`--space-9 36`, `--space-10 40`.

**Control heights:** `--control-sm 28`, `--control-md 32`, `--control-lg 36`,
`--toolbar 44`, `--statusbar 28`.

**Radius:** `--radius-xs 4`, `--radius-sm 6` (rows, controls, inputs),
`--radius-md 10` (popovers, menus), `--radius-lg 14` (cards, sheets, modals),
`--radius-xl 20` (rare containers), `--radius-pill 999`.
Legacy `--radius-card` aliases `--radius-lg`.

**Elevation:**

| Token | Light | Dark | Use |
|---|---|---|---|
| `--elev-1` | `0 1px 2px rgba(0,0,0,.05)` | `0 1px 2px rgba(0,0,0,.55)` | rows, sticky headers |
| `--elev-2` | `0 4px 16px rgba(0,0,0,.08)` | `0 6px 20px rgba(0,0,0,.60)` | popover, menu, drag ghost |
| `--elev-3` | `0 16px 48px rgba(0,0,0,.18)` | `0 24px 64px rgba(0,0,0,.72)` | modal, sheet |

The six legacy shadow names remain as aliases:
`--shadow-soft → elev-1`, `--shadow-glass/hover/lift/lift-accent → elev-2`,
`--shadow-modal → elev-3`. No component declares a new shadow.

Glass: `--glass-bg` + `--glass-border` + `backdrop-filter: blur(20px) saturate(180%)`.
Glass only on chrome that floats over content. Never on a content card.

---

## 5. Layout

```
┌──────────────────────────────────────────────────────┐
│ sidebar 340 │ toolbar 44 (one row; 62/104 wrapped)   │
│             ├────────────────────────────────────────┤
│             │ canvas / content, padding 16–24        │
│             │                                        │
│             ├────────────────────────────────────────┤
│             │ status bar 28                          │
└──────────────────────────────────────────────────────┘
```

- Sidebar: 340px (300 at ≤1100, 260 at ≤880, single column at ≤720).
- The toolbar wraps: 62px at 1920 (one row), 104px at 1280 (two rows). The
  `--toolbar` token (44px) is the single-row control height, not the measured
  bar; both rows use the 36px control tier.
- Content max width is not capped — the canvas uses available space.
- Sticky section headers inside long lists; 1px separator, no shadow.
- Modals: max 720px wide; sheets slide from the right for detail/edit,
  centre for decisions. 38 legacy modals — migrate the top 10 only.
- Focus mode hides both rails and keeps the canvas + attribute bar.

---

## 6. Components

Each component has: default, hover, active/pressed, focus-visible, selected,
disabled, loading, error. No component ships without dark values.

- **Button** — primary (accent fill), secondary (fill-1), ghost (transparent),
  danger. Height 28/32/36. Press = 98% scale for 80ms (`--dur-instant`), no hover
  lift.
- **IconButton** — 28/32 square, radius 6, hover fill-1, tooltip required.
- **Segmented** — track surface-3, selected thumb surface-1 + elev-1,
  matched-geometry slide 180ms.
- **Field** — 32px, surface-1, 1px separator, focus ring accent; error text 12px.
- **Select / Menu** — popover, radius 10, elev-2, 28px rows, checkmark on right.
- **Checkbox / Radio / Switch** — 16/18/32px; switch thumb spring 220ms.
- **Tooltip** — 12px, surface-1 inverse in dark, 400ms open delay, 0ms close,
  never for essential information.
- **Sheet** — right side 400px, slides with `--ease-emphasized`, scrim 24%.
- **Modal** — centre, scale 0.98→1 + fade 180ms, focus trap, Esc closes.
- **Toast** — bottom-left above status bar, elev-2, 4s + undo action.
- **EmptyState** — icon 40px at 60% opacity, one sentence, one action.
- **Row** — 32px target (compact 28), 6px radius, hover fill-1, selected accent
  tint. The legacy `.img-row` is still 36px; W2 changes it together with
  `ROW_H` in `js/main.js` — a CSS-only height change breaks virtual-scroll
  hit-testing.
- **Progress** — 4px track, accent fill, no stripes, no shine.

---

## 7. Interaction states

| State | Treatment |
|---|---|
| Hover | fill-1 tint, 120ms; no movement on dense controls |
| Pressed | 98% scale 80ms (`--dur-instant`, primary only), or fill-2 tint |
| Focus | 2px accent ring, 2px offset; never `outline: none` |
| Selected | accent 10–14% tint + 2px accent inset marker |
| Disabled | 40% opacity, no hover/active response |
| Loading | inline 14px spinner, preserve layout width |
| Error | danger border + 12px message, never colour alone |
| Dragging | source 40% opacity, ghost elev-2 + 2° tilt max |

**Tiers** (one vocabulary, no global `button:hover` transform):

| Tier | Hover | Press | Never |
|---|---|---|---|
| `.btn-primary` | accent-hover fill | `scale(.98)` for `--dur-instant` | lift, shadow growth |
| `.btn-secondary` | accent-soft tint | `--bg-active` tint | lift |
| `.btn-ghost` | fill-1 tint | fill-2 tint | lift |
| `.btn-danger` | brightness +8% | brightness −6% | bounce |
| `.icon-btn` | fill-1 tint, text-primary | fill-2 tint | scale, travel |
| `.row` / list rows | fill-1 tint | fill-2 tint | lift, shadow |
| Cards (`stat-card`, `upload-zone`) | tint / `--elev-1` | state change only | bounce, spring |

---

## 8. What changes from 15.8

1. Base text 17px → 13px; type scale becomes a real scale.
2. Global `button:hover` lift removed. Interaction feedback becomes per-tier.
3. Surfaces get three levels; shadows get calmer and fewer.
4. Rows tighten to 32px; icon buttons to 28/32.
5. Emoji → sprite icons (see `icons.md`).
6. Glass stays, but only in chrome.
7. Motion gets tokens and a budget (see `motion-spec.md`).
8. Light/dark checked together; no dark-only tokens.

Migration is incremental: tokens → primitives → screens. No big-bang rewrite of
`style.css`, no framework, no build step.
