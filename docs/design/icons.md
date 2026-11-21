# Icon system — 16.x

All UI iconography is SVG. Emoji are not icons.

## Source and licence

- Primary set: **Lucide** (ISC). Compatible alternatives: **Phosphor** (MIT).
- Fetch exact icons through the `iconify` MCP (`search_icons` → `get_icon`),
  then commit the SVG into the sprite. No runtime CDN, no `<img src="https://…">`.
- Keep the licence note in this file when adding a new set.

## Geometry

| Property | Value |
|---|---|
| viewBox | `0 0 24 24` |
| stroke | `1.75` at 20–24px, `2` at 14–16px |
| caps / joins | round |
| fill | `none` (except status dots and the "filled" selected variant) |
| colour | `currentColor` only |
| optical padding | 2px inside the 24px box |

Sizes: 14 (inline meta), 16 (dense rows), 20 (toolbar), 24 (primary actions).
Never scale an icon non-uniformly. Never use an icon below 14px.

## Naming and markup

```html
<symbol id="i-trash" viewBox="0 0 24 24">
  <g id="i-trash-body">…</g>
  <g id="i-trash-lid">…</g>
</symbol>
```

```html
<svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg>
```

- IDs: `i-<noun>` or `i-<noun>-<modifier>` (`i-folder-open`).
- Decorative icons: `aria-hidden="true"`. Meaningful standalone icons need a
  text alternative on the control (`aria-label`), never on the `<svg>`.
- Animated icons must expose moving parts as named groups.

## Trash icon (animated)

- Body: tapered can + two vertical ribs.
- Lid: separate group, hinge at the back edge (top-left), `transform-box:
  fill-box; transform-origin: 10% 90%`.
- Open state: `rotate(-45deg)`; close: spring back.
- The same symbol is used for "move to trash" and the sidebar bin so the
  animation reads as one object.

## Emoji → icon map (16.0 migration)

| Legacy | Icon | Notes |
|---|---|---|
| 🚀 pipeline | `i-play` | "Run" is clearer than a rocket |
| ⚡ auto-label | `i-zap` | |
| 🧠 AI / behaviour | `i-sparkles` | AI affordance |
| 🔍 audit / search | `i-search` | |
| 🦴 skeleton | `i-bone` | |
| 🗑 delete / trash | `i-trash` | animated lid |
| 🎯 tracking | `i-crosshair` | |
| 🔗 link / previous | `i-link` | |
| 📋 copy / versions | `i-clipboard-list` / `i-history` | pick by meaning |
| 🔒 blur / lock | `i-lock` / `i-eye-off` | blur = `i-eye-off` |
| 🧹 clear | `i-eraser` | |
| 💾 snapshot | `i-save` | |
| ✅ validate / approve | `i-check-circle` | |
| ✗ reject | `i-x-circle` | |
| 🔔 webhooks | `i-bell` | |
| 📊 metrics / quality | `i-chart-bar` | |
| 📦 package / backup | `i-package` | |
| 📁 folder / import | `i-folder` | |
| 👥 users | `i-users` | |
| 📥 import | `i-download` | |
| 🌍 language | `i-globe` | |
| 🛡 security | `i-shield` | |
| 🐛 fix | `i-bug` | changelog only |
| ⚑ hard flag | `i-flag` | |
| ★ active | `i-star` | |

Changelog: do not replace one emoji with one icon per line. Use plain text, or
a single category icon per group (Feature / Fix / Security / Performance).

## Checklist for adding an icon

- [ ] 24×24, 2px optical padding, `currentColor`
- [ ] named symbol in the sprite, no duplicate paths inline
- [ ] visible at 14px on a 1× display and at 200% zoom
- [ ] meaning checked in RU and EN tooltips
- [ ] dark-mode contrast ≥ 3:1
- [ ] animated parts grouped and named
