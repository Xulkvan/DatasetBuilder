# Run journal — 2026-12-03-interpolation-overlay-p2

- **Task:** close deferred P2 #1–#4 from the round-1 audits of the two V16.1.0 tasks, one commit.
- **Class:** normal
- **Split:** parallel (server: service + tests; ui: `js/main.js`, `js/keyboard.js`)
- **Audit plan:** code+visual+security (the annotator visibility predicate is security-relevant)
- **Base commit:** `2240274`
- **Session:** orchestrator

## Preflight numbers

`python scripts/check_ui_rules.py`:

```
rule                   now  baseline   delta
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             265       267      -2
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11811     12306    -495
```

Hard maximum: `main_js_lines <= 11811`. `check_i18n.py`: 0.
`:8010`: healthy (restarted for the previous stage's visual audit); demo video 2
with frames 0..3 is seeded for this stage's visual check.

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Brief written | orchestrator | — | done |
| 2 | Fix #1/#2 (direction-aware probe, single-source visibility) | backend-implementer | ses_dc7279fa1ffeBVjM1ZYtMgBN8o | done — 29 tests, full suite 1118 |
| 3 | Fix #3/#4 (canvas size guard, Escape close path) | frontend-implementer | ses_dc72756b3ffeLkWw0UNYcy1vvS | done — 2-line diff |
| 4 | Restart :8010 with the new Python | orchestrator | — | done — health 200 |
| 5 | Audit round 1 (code + visual + security) | code/visual/security auditors | ses_dc71bd6a1ffeZ05kF7TY84NY28 / ses_dc71b97b7ffeJWf65dC7CoCNP4 / ses_dc71bb79affeU4HoZZ0aKGR9ID | running |
| 6 | Fix loop if P0/P1 | fixer | — | pending |
| 7 | Final gate + tree hash + commit | orchestrator | — | pending |
