# Baseline report — 2026-11-21 (V15.8.0, pre-16.0)

Captured against a real local instance (`python run.py`, `http://127.0.0.1:8000`)
with Chrome DevTools MCP at 1280/1440/1920, light and dark.

Screenshots live in `docs/design/baseline/` (git-ignored, local evidence).

## Lighthouse (desktop, dark theme)

| Category | Score |
|---|---|
| Accessibility | **94** |
| Best Practices | 100 |
| SEO | 91 |

### Accessibility failures to fix in 16.0

1. **`aria-prohibited-attr`** — `#saveIndicator` is a `<span>` with
   `aria-label` but no role. Fix: make it `role="status"` or move the label to a
   visually hidden text node.
2. **`color-contrast`** (3 nodes)
   - `.brand p.author a` — `#7f7f83` on `#18181a`, 4.44:1 (needs 4.5).
   - `.active-project .proj-name` — `#0a84ff` on `#152e48`, 3.79:1.
   - `#tourBtnNext` — white on `#0a84ff`, 3.64:1.
   Fix with the 16.0 token pass: text-tertiary for meta, accent-adjusted
   selection foreground, and a darker accent for primary buttons.
3. **`label-content-name-mismatch`** (2 nodes)
   - `.version-badge` visible text `V15.8.0`, accessible name "История версий".
   - `#trashToggleBtn` visible badge `4`, accessible name "Корзина".
   Fix: include the visible text in the name, or hide the counter with
   `aria-hidden="true"` and put the count in the label.
4. **`meta-description`** — add a short description (self-hosted, no indexing
   concerns, but it is a one-line win).

## Console

- No JavaScript errors.
- `[issue] No label associated with a form field` ×13.
- `[issue] A form field element should have an id or name attribute` ×2.
- `Password field is not contained in a form` — login modal. Fix by wrapping the
  login fields in a `<form>` with `autocomplete` and a submit handler.

## Network

60 application requests, **all 2xx**. No missing app assets. Lighthouse's own
probes (`/health`, `/robots.txt`, `/llms.txt`, `.well-known/*`) return 404 by
design; `/api/health` is the real health endpoint. `purify.min.js.map` is
absent — harmless, but add `/*.map` to the build or ignore it.

## Visual observations (1280 dark, with the tour open)

- The primary "Полная разметка" button is a green gradient with a rocket emoji —
  off-direction for Apple Pro App. It becomes an accent-filled button with a
  `i-play` icon.
- Auto-label and several attribute actions use emoji (⚡, 🧠, 🦴, 🎯…) — mapped in
  `docs/design/icons.md`.
- Sidebar thumbnails are visibly square with baked-in letterbox padding — the
  W5 fix.
- The onboarding tooltip overlaps the project list and is the source of two
  contrast failures; it needs a scrim and a non-overlapping anchor.
- The empty canvas placeholder is good and stays.

## Test baseline

`pytest -q -m "not slow and not ml"` → **428 passed, 1 skipped** in 82s.
The skip is a symlink test (Windows privilege), unrelated to UI work.

## Impeccable detector (source scan)

Full output: `docs/design/impeccable-baseline-2026-11-21.txt`.
**13 anti-patterns, 6 advisories** on `index.html` + `style.css`.

| Finding | Detail | 16.0 fix |
|---|---|---|
| low contrast | white on `#ff3b30` 3.5:1; white on `#0a84ff` 3.6:1; `#6e6e73` on `#f1f1f1` 4.49:1; hover 4.3:1 | token pass: darker danger/accent for text-on-fill, text-secondary → `--text-tertiary` only for non-essential |
| broken image | two `<img src="">` placeholders | empty-state image or `hidden` until a src exists |
| undersized text | six 10px functional labels ("Статус", "Теги", "Файлы"…) | floor 11px; use 11/12px tokens |
| pulsing dot | `.icon-btn.training-pulse::after` infinite animation | static status dot; pulse only for live data |
| dark glow | colored `box-shadow` `#0071e3` on dark | neutral elevation (`--elev-*`) |
| side-tab | `border-left: 3px` warning bar | background tint or leading icon |
| clipped overflow | `div.app` clips the filter menu | portal the menu to `body` or allow overflow |
| bounce easing | `cubic-bezier(.34,1.56,.64,1)` and `(.34,1.4,.64,1)` | remove generic spring; generated `linear()` springs only where intentional |
| em-dash overuse | 44 em-dashes in guide body copy | plain punctuation in user-facing copy |

These are part of W1/W2 and the i18n copy pass, not separate work.

## What this means for 16.0

- The app is healthy at baseline: the redesign work is visual/structural, not a
  rescue mission.
- Accessibility is already close; the remaining failures are token and markup
  issues, not architecture.
- Add Playwright visual baselines before the first CSS change so regressions are
  caught per screen, not by eye.

## Reproduce

```powershell
python run.py
powershell -ExecutionPolicy Bypass -File scripts/chrome-debug.ps1
# chrome-devtools MCP:
#   new_page http://127.0.0.1:8000/
#   resize_page 1280×900 / 1440×900 / 1920×1000
#   set data-theme=light|dark
#   take_screenshot → docs/design/baseline/
#   lighthouse_audit, list_console_messages, list_network_requests
```
