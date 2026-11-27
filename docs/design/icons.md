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

## Changelog categories (V16.0+)

A category is a data object in `js/changelog.js`, not a heading string:
`{ category: 'Интерфейс', icon: 'layers' }`. One icon per group, 14px, in
`--text-tertiary`; the label carries the meaning, the icon is decorative
(`aria-hidden="true"`). `tests/js/changelog.test.mjs` fails when a category has
no sprite id, when an icon is missing from the sprite, or when a legacy `"# "`
heading returns.

| Category | Icon |
|---|---|
| Интерфейс / Interface | `i-layers` |
| Доступность и языки / Accessibility and languages | `i-keyboard` |
| Фотографии / Photos | `i-image` |
| Движение и перетаскивание / Motion and dragging | `i-move` (added in V16.0) |
| Исправления / Fixes | `i-bug` (added in V16.0) |
| Безопасность / Security | `i-shield` |
| Производительность / Performance | `i-gauge` |

A new category reuses the symbol with the same meaning, or adds one through the
Iconify MCP. Never invent a one-off pictogram per version and never put an icon
on an individual changelog line.

## Checklist for adding an icon

- [ ] 24×24, 2px optical padding, `currentColor`
- [ ] named symbol in the sprite, no duplicate paths inline
- [ ] visible at 14px on a 1× display and at 200% zoom
- [ ] meaning checked in RU and EN tooltips
- [ ] dark-mode contrast ≥ 3:1
- [ ] animated parts grouped and named

## Added in V16.0 / W2a

The sprite in `index.html` now carries the Lucide set fetched through the
Iconify MCP (ISC, no CDN, committed inline). Symbols introduced for the
sidebar, toolbar and attribute bar:

`i-play i-zap i-bone i-crosshair i-lock i-flag i-eraser i-tag i-signal
i-tracks i-video i-route i-bell i-maximize i-x-circle i-chevron-down i-sliders
i-link i-target i-clipboard-list i-check-circle i-sparkles i-eye-off i-eye
i-arrow-right i-copy i-list-checks i-fast-forward i-hash i-apply-all i-refresh
i-help i-keyboard i-book i-inbox i-image i-info i-warning i-check i-folder-open
i-chart i-shield i-users i-globe i-save i-history i-undo i-camera i-gauge
i-layers i-sort i-settings i-command i-user i-log-in`

`i-trash` stays the shared bin (the animated lid is W6: split it into
`#i-trash-body` / `#i-trash-lid` at that point).

## Added in V16.0 / W7 (M5)

Text glyphs used as icons are gone from the product surfaces:

| Was | Now |
|---|---|
| `▶` / `◀` / `II` in the video controls | `i-play` / `i-pause` / `i-skip-back` / `i-fast-forward`, 16px, stroke 2 |
| `▶ Видео` in the track player | `i-play` + the translated label |
| `← Предыдущий` / `Следующий →` | `i-arrow-left` / `i-arrow-right` + the translated label (the arrows left the i18n strings) |
| `×` close (26 static modals + JS-created row actions) | `#i-close` (26 inline paths collapsed into one symbol) |
| `↻` in the dev panel | `i-refresh` with an aria-label, no `title` |

New symbols: `i-pause`, `i-arrow-left`, `i-skip-back`. Rules held: 24×24
viewBox, `currentColor`, stroke 1.75 in the sprite / 2 at 14–16px,
`stroke-linecap`/`join` round, `aria-hidden` on the SVG and a real
`aria-label` on the control. `js/features/icons.js` owns the markup
(`setIcon`, `setIconWithLabel`, `setMediaIcon`), so a control cannot paste a
path again. Canvas overlays (`box-delete`, keypoint-schema rows) use the same
14px sprite icon — 14 is the floor, so do not shrink these further.

`tests/test_icon_contract.py` guards the contract: every `<use>` resolves, the
close path exists once, and the video controls keep their i18n accessible
names.

## Added in V16.0 / W10 (item 27)

The import-source picker (`#importSourceModal`) no longer uses coloured letter
tiles. Every row carries one monochrome 18px sprite icon inside a 34px tile;
the tile is a tint surface (`--fill-1` + `--separator`, `--text-secondary`) and
turns accent-coloured on row hover. The source name is the accessible name, the
tile is `aria-hidden="true"`.

| Row | Symbol | Why |
|---|---|---|
| Roboflow, Supervisely | `i-cloud` | generic hosted-API import |
| URL | `i-link` | direct link / signed URL |
| Local folder | `i-folder` | filesystem path |
| Full backup | `i-archive` | DatasetBuilder archive restore |
| Labelbox, Scale AI, V7 Darwin (the `Enterprise` group) | `i-server` | enterprise API integration, not a security claim and not a brand logo |

New symbols in the sprite (Lucide ISC, fetched through the Iconify MCP, stroke
1.75, `currentColor`): `i-cloud`, `i-archive`, `i-server`. `i-link`, `i-folder`
and `i-shield` already existed and are reused; `i-shield` stays the security
icon and is not used in this picker.
