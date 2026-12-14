# Journal — 2026-12-14-s1-inspector-train-project-focus

- **Task:** run stage `S1` of `docs/16.2.0-interaction-fixes-plan.md`
- **Class:** planned
- **Split:** sequential (`ui` → `server`)
- **Audit plan:** code + visual (plan says security audit not needed; the diff touches
  `js/main.js`, `js/features/**`, `i18n.js`, `js/changelog.js`, `tests/**` — no security surface)
- **Base commit:** `ed5b969`
- **Owner extra instruction:** none

## Preflight (measured 2026-12-14, before any child)

Dirty tree: one untracked file, `docs/16.2.0-interaction-fixes-plan.md` — that is the plan this run
executes, and the plan write-back belongs to this commit. Nothing else dirty, nothing to stash.

```
python scripts/check_ui_rules.py
emoji                    0         0       0
inline_css             283       300     -17
important_css           64        64       0
patch_tags             262       267      -5
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         512       516      -4
main_js_lines        11756     12306    -550
OK: no UI debt regression.

python scripts/check_i18n.py  -> OK: no new untranslated strings (legacy baseline: 0)
```

Hard maximum for this stage (plan §S1): `main_js_lines` ≤ 11760.

`:8010` status before the run: `demo :8010 healthy (DATA_ROOT=%TEMP%\pdb-baseline)`.

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Implement `ui` half | frontend-implementer | ses_d8d95ce19ffehUK1mgn0Be9jYA | done |
| 2 | Implement `server` half (tests only) | backend-implementer | ses_d8d882e86ffeqrs7KaK6ZFyUb1 | running |
| 3 | Code audit | code-auditor | ses_d8d801dbaffeqoqbLIXQI5yVi2 | PASS WITH NOTES (0 P0, 0 P1, 2 P2, 5 P3) |
| 4 | Visual audit on `:8010` | visual-auditor | ses_d8d7fd68effeKn6E1mffT1l1Sk | PASS WITH NOTES (0 P0, 0 P1, 1 P2 pre-existing, 3 P3) |
| 5 | Fix rounds | fixer | — | not needed (no P0/P1) |
| — | Restart `:8010` failed with the PATH `python` (3.15, no fastapi); started with `-Python "C:\Program Files\Python313\python.exe"`, healthy `V16.2.0` | orchestrator | — | done |
| 5 | Fix rounds | fixer | — | not needed yet |
| 6 | Final gate + tree hash + commit | orchestrator | — | pending |

## Notes

- `:8010` restart: the first `-Restart` used the PATH `python` (3.15, no fastapi) and the instance did
  not come back. Started with `-Python "C:\Program Files\Python313\python.exe"`; healthy, `V16.2.0`.
  `:8000` was never touched.
- Pre-existing environment failure in the full fast suite:
  `tests/test_shell_release_contract.py::test_manifest_is_unchanged_without_an_owner_decision`.
  Verified independently: `git diff ed5b969 -- index.html docs/design/apple-pro-shell/action-manifest.json tests/test_shell_release_contract.py`
  is empty; the committed LF blob hashes to `84d2a517…6024f` (the constant) while the worktree copy
  has 99 CRLF pairs (`core.autocrlf=true`) and hashes to `dc311281…5e6e`. Not caused by S1.
