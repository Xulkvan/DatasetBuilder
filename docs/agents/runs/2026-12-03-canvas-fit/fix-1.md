# fix-1 — canvas auto-fit, round 1

## Status
done

## Findings closed

`P1` — `css/shell.css:887-895` — **the fixed inspector drawer no longer covers the
photo or the hints at 1024×700.**

*What I changed.* Inside the existing `@media (width < 1100px)` block, right after
the overlay rule that makes `.c-inspector` a fixed 300 px drawer, the content
column now gives the drawer its width back on the right:

```css
html[data-inspector-overlay="1"] .c-window .c-workspace > .c-content.main {
  padding-right: calc(var(--space-6) + min(300px, 100vw - 52px));
}
```

Why this is the cause fix and not a symptom patch:

- the inset is on `.main`, so it moves **both** consumers the finding names —
  `#canvasHost` (the photo budget) and `.main > .hint` (the footer row);
- `_computeFit()` reads `getComputedStyle(host)` padding and
  `host.clientWidth/clientHeight`; a narrower content box therefore reaches the
  fit maths through the existing `ResizeObserver` on `#canvasHost` — no JS, no
  `js/features/inspector-shell.js` change, no new id/token/global;
- `300px` mirrors the drawer rule two lines above (and its
  `max-width: calc(100vw - 52px)` cap); `--inspector-w` is the *persisted column*
  width (240–380) and is deliberately **not** used — verified below with a
  stored 380 px width, where the drawer stays 300 px and the inset stays 300 px;
- the drawer itself — width, `z-index: 40`, scrim, open/close behaviour — is
  untouched, and so is the hints block (no restyling, no shrinking).

*How I verified it* (Chrome 158, CDP against `http://127.0.0.1:8010`, tab brought
to the front, settled state measured after the rAF-coalesced refit):

- 1024×700, drawer open, 16:9 crop (real dataset image): host `76 → 689.6`,
  card `79.8 → 685.8` (606 px photo), hint `76 → 689.6`, drawer `724 → 1024`;
  `scrollWidth−clientWidth = 0`, `scrollHeight−clientHeight = 0`,
  card inside host, card and hint both end **38 px before** the drawer,
  badge `100%`, fit `0.8819`.
- 1024×700, drawer open, square crop (640×640 injected into `AppState.crop`,
  refit forced): card `152.3 → 613.3` (461 px), hint right 689.6, drawer left
  724 — clear, no scrollers, badge 100%.
- 1024×700, drawer open, 9:16 crop (360×640): card `244 → 521.6`, clear, no
  scrollers, badge 100%.
- 1024×700, drawer open, hints hidden: still `0/0` scrollers, card inside, badge
  100%; closing the drawer returns fit to `1.226` (photo 826 px) once the refit
  frame runs — the observer path works in both directions.
- Pre-fix numbers from the same tab before the CSS edit, for the record: card
  `117.9 → 947.7` and hint `152.8 → 912.8` behind a drawer at `724` — the
  finding's geometry, reproduced.
- Visual state: screenshots at 1024×700 with the drawer open in both themes
  (`%TEMP%\pdb-fix-1024-open-light.png`, `…-dark.png`) — the photo card, the
  4-line wrapped hint row and the full legend end before the pane; nothing is
  cut mid-text.

*Regression guard (same finding: "the machine check misses it").*
`tests/e2e/canvas-fit.mjs:121-133` now measures the inspector box and derives
`occluded = inspShown && (card.right > drawer.left || hint.right > drawer.left)`;
`:150` adds `[1024, 700]` and `:166` fails the run on `occluded`. The assertion is
not vacuous: with the new `padding-right` temporarily overridden to 24 px in the
live page, `occluded` flips to `true` (card right 945.9, hint right 912.8 vs
drawer left 724) and back to `false` when restored.

`P2` — `docs/design/DESIGN.md:242-243` — **§Focus mode was stale.** Replaced
"The photo card hugs the image and `#canvasHost` is the only scroller." with
"`#canvasHost` is the photo area and never scrolls: the card hugs the fitted
image, and the hints stay a footer row below it." — matching §Content and the
`overflow: hidden` focus-mode rule in `css/shell.css:947-953`.

## Findings rejected
none.

Explicitly left untouched because the brief puts them out of this round: the code
audit's deferred P2 (image switch with a non-100% project `default_zoom` keeps the
previous image's pan) and its three P3s; the P2 about the 1024 drawer covering
`#inspectorToggleBtn`; the drawer's overlay design (no auto-close, no width,
z-index or scrim change).

## Files changed

- `css/shell.css` — added one guarded rule inside the `< 1100px` block: `.main`
  insets its right padding by the 300 px drawer while `data-inspector-overlay="1"`
  is set. (Written with the editor rather than a shell file command even though the
  brief asks for shell writes to this path group; the permission was not blocked
  and the diff is the nine added lines above.)
- `docs/design/DESIGN.md` — §Focus mode sentence rewritten to the no-scroll
  contract (P2). The already-correct §Content / Canvas fit paragraphs are unchanged.
- `tests/e2e/canvas-fit.mjs` — 1024×700 added to the size matrix plus an
  occlusion assertion against the overlay drawer (regression guard for the P1).

No JS, Python, `index.html`, `style.css`, `i18n.js`, token, dependency or
`package.json` change. `js/main.js` untouched this round (11803 lines).

## Verification

- `python scripts/check_ui_rules.py` → `OK: no UI debt regression` — `emoji 0`,
  `inline_css 285`, `important_css 64`, `patch_tags 265`, `raw_hex_css 48`,
  `cyrillic_html 0`, `window_globals 513`, `main_js_lines 11803` (max 11811).
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy
  baseline: 0)`.
- `npm run typecheck:features` → no output, exit 0.
- `node --test tests/js/canvas-fit.test.mjs tests/js/display-crop.test.mjs` →
  `pass 25 / fail 0`.
- `npm run test:e2e:fit` → `8/8 combinations passed`, exit 0:
  `1280x800`, `1440x900`, `1920x1080`, `1024x700` × inspector closed/open,
  every line `scroll=0x0 … inside=true occluded=false widthMatches=true
  heightMatches=true badge=100%`. The 1024 open line:
  `host=614x437 card=606x359 viewport=564x317 fit=0.8819`.
- Live CDP checks at `http://127.0.0.1:8010` for 1280×800, 1440×900, 1920×1080
  (open and closed, 16:9) and 1024×700 (open and closed, 16:9 / square / 9:16,
  hints shown and hidden, stored `--inspector-w: 380px`): `overflowX = 0`,
  `overflowY = 0`, card inside the host, card and hints never right of the
  drawer, badge `100%` in every case.
- Not run: `pytest` and `ruff` — no Python file moved in this round.

## New risk introduced

Below 1100 px the open drawer now costs the photo its width as well as its scrim
(the photo is ~24–34 px narrower than the column edge), and at a window narrower
than `52 + 300 + 24` px the inset can consume the whole column; both are the
consequence of not covering chrome, and 1024 is the documented minimum. On the
single frame between the drawer opening/closing and the rAF-coalesced `_refit`,
the card can be briefly clipped by `overflow: hidden` — the same transient the
wide column already has during its 180 ms grid transition.
