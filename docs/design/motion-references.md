# Motion references — designbookmark /motion

A curated list of references for 16.x. These are **inspiration, not
dependencies**: copy the *idea*, implement with our tokens (`docs/design/motion-spec.md`),
and never paste third-party code without checking licence and fit.

Source: <https://designbookmark.com/motion> (each card has "Copy for Claude/Codex").

## Shortlist for DatasetBuilder

| Reference | What to borrow | Where it lands |
|---|---|---|
| **Sidebar collapse** | width/position continuity, no content jump | focus mode, narrow viewports |
| **Segmented control** | matched-geometry thumb, 180ms slide | simple/expert mode, filters |
| **Command palette** | scrim + panel origin, fast filter feedback | existing `⌘K` palette |
| **File drop** | dashed target, drag-over scale, success check | upload overlay (external files) |
| **Spring dropdown** | origin-aware popover, 150ms | sort/filter menus, selects |
| **Toggle switch** | thumb spring, track tint | settings |
| **Step progress** | one moving indicator, no bouncing | setup wizard, pipeline |
| **Dynamic menu** | content morph without layout jank | attribute menus |
| **Stat card** | number count-up only on first view | metrics, dashboard |
| **Pull cord / Pull to refresh** | physical affordance done tastefully | *reject* — not a fit |
| **Glass lens** | material + depth reference only | evaluated for chrome, likely reject |
| **Magnetic button** | subtle pull ≤4px, release spring | primary empty-state action only |

## Explicitly rejected

- Goo/morph effects, jelly sliders, particle bursts, Siri orbs, rubber docks.
  They are delightful on a marketing page and hostile in an annotation tool.
- Scroll-driven reveals inside the editor. The data surface must stay still.
- Anything that moves on every hover in a dense list.

## Implementation notes

- CSS transitions for state changes; Web Animations API for orchestrated exits.
- Springs: generate a `linear()` curve (Motion AI Kit) and store it as a token.
- Every reference must pass: reduced-motion variant, 4× CPU trace, 1280px RU.
- Record the decision in `docs/design/DESIGN.md` or an ADR if it changes a
  component's contract.
