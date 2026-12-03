# Run journal — 2026-12-03-postgres-ci

- **Task:** make the GitHub `tests-postgres` job green. Two Postgres-only failures: an unordered copy source query (`app.py:1659`) and a SQLite-only project-id-reuse assumption in `tests/test_keypoint_schema_history.py`.
- **Class:** normal
- **Split:** server
- **Audit plan:** code
- **Base commit:** `c7b9a3b`
- **Session:** orchestrator

## Preflight numbers (at `c7b9a3b`)

```
emoji 0 | inline_css 285 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (hard maximum 11811) | i18n 0 | mypy baseline 89
```

No Postgres locally (no Docker, no psql; the KOMPAS cluster on 5433 is off
limits). The SQLite fast suite and the compiled SQL are the local proof; the
`tests-postgres` job is the Postgres proof.

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Brief written | orchestrator | — | done |
| 2 | Implement the two fixes | backend-implementer | ses_dc42b5680ffeCP16HefodBA104 | done — 2 files, app.py 3475 |
| 3 | Code audit | code-auditor | ses_dc425d5e4ffeMbRCjGf8LFcu4f | running |
| 4 | Final gate + tree hash + one commit | orchestrator | — | pending |
