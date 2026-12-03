# Run journal — 2026-12-03-video-overlay-align

- **Task:** P2 F1 of `2026-12-03-interpolation-overlay-p2` — the player overlay is drawn ~4 % too wide because the canvas covers the wrapper's padding box while the bitmap is sized from the video box. Variant A: align the canvas box, leave `draw()` alone.
- **Class:** normal
- **Split:** ui
- **Audit plan:** code+visual
- **Base commit:** `6ddd50a`
- **Session:** orchestrator

## Preflight numbers (at `6ddd50a`)

```
emoji 0 | inline_css 286 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11811 | i18n 0
```

Hard maximums for this run: `inline_css <= 286`, `main_js_lines <= 11811`.
`:8010` healthy; demo video 2 (frames 0..3, `animal_id=5`) still seeded.

## Server starts

- 2026-12-03: `:8010` restarted for this stage's visual audit. The
  `scripts/demo_instance.ps1` wrapper hung on its health wait again; the first
  attempt's PowerShell was terminated by the shell timeout and took the uvicorn
  child with it, so the visual audit found the instance down (environmental P0,
  not a product finding). Re-launched detached
  (`Start-Process <venv python> run.py` with `DATA_ROOT=%TEMP%\pdb-baseline`,
  `DB_ENGINE=sqlite`, `PORT=8010`); `/api/health` 200. The auditor was re-run.
  `:8000` untouched.

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Brief written | orchestrator | — | done |
| 2 | Move the canvas to the video content box | frontend-implementer | ses_dc6e81f74ffeg9Yd6RMs34nOPK | done — 2 files, `inline_css` 285 |
| 3 | Restart :8010 for the visual audit | orchestrator | — | done — health 200 |
| 4 | Audit (code + visual, parallel) | code/visual auditors | ses_dc6dd6256ffeaPB3bFdjPiD1D2 / ses_dc6dd387cffeHtimMHL7Q21ueI | running |
| 5 | Final gate + commit | orchestrator | — | pending |
