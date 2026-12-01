# Gate — 2026-12-01-quality-view-mockup

Run by the orchestrator on 2026-12-01, base commit `f97219f`, after
`audit-2.md` returned `PASS WITH NOTES` (P0 0 / P1 0 / P2 0 / P3 2).

## Guardrails

```
python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11933     12306    -373

OK: no UI debt regression.
```

Identical to the preflight table — no counter moved.

```
python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
```

## Brief's own verification commands

```
external-urls: 0
inline-style-attrs: 0
important: 0
window-dot: 0
transition-all: 0
external-src-href: 0
```

```
git status --short
?? docs/agents/runs/
?? docs/design/mockups/
```

## Browser verification (orchestrator, Chrome via chrome-devtools MCP, `file://`)

| Check | Result |
|---|---|
| Document loads | `GET file:///…/quality-view.html [200]`, the only request |
| Console | no messages |
| 1280 viewport | `innerWidth 1280`, `documentElement.scrollWidth 1280` — no horizontal overflow |
| 1920 viewport (device-metrics override) | `innerWidth 1920`, `scrollWidth 1920`, content column exactly `1440` |
| Tabs | 7, each switches (`aria-selected` true on click) |
| Dialogs in DOM | 8 |
| Verdict card | «Дообучение оправдано» / «Правок ожидается 19–27% рамок» / «≈ 1,4 ч на 2 400 кадров» |
| Theme toggle | light → dark → light, both themes finished |
| Queue → frame dialog | row `cam3_0002044.jpg` opens «Кадр 2 044», «Без рамок», «Рамок 0», «модель не нашла объекты в этом кадре» — the dialog describes its own row |
| Behaviour matrix | 5×5, diagonal 22 042 из 26 118 (84,4%), kappa 0,62 / 0,71, flip 9,4% |
| Skeletons | 61% coverage, 15 932 из 26 118, 17 points, jitter 3,1%, 7,8% frames > 10% |

Screenshots: `docs/agents/runs/2026-12-01-quality-view-mockup/screens/`
(`01-light-1280`, `02-dark-1280`, `04-light-1920`, `05-dark-1920`,
`11…16-tab-*`, `21-frame-2044`). They are **local evidence only**: `.gitignore:148`
ignores `docs/agents/runs/**/screens/`, so they stay on this machine and are not
part of the commit.

## Not run, and why

- `pytest -q -m "not slow and not ml"` — **cannot run in this environment**,
  pre-existing and unrelated to this change: the system interpreter is
  `C:\Python315` with no `fastapi` (`77 errors during collection`,
  `ModuleNotFoundError: No module named 'fastapi'`), and `.venv-mcp` has no
  `pytest`. The change touches no Python file; installing dependencies is the
  owner's decision, not this run's.
- `npm run typecheck:features` — `js/**` did not move.
- `ruff check .` — no Python file moved.

## Verdict

Gate green on everything this change can affect. Two P3 findings stay deferred
and are listed in the commit body.
