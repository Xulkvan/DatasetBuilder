# Run journal — 2026-12-02-video-overlay-c (Task 2)

- **Task:** plan `docs/16.1.0-interpolation-plan.md`, Task 2 — video player "Smooth boxes" (Stage C), one commit.
- **Class:** planned
- **Split:** ui
- **Audit plan:** code+visual
- **ADR:** not required
- **Base commit:** `6fcd9b6` (Task 1 — interpolation end to end)

## Preflight numbers (before Task 2, after commit 1)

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

Hard maximum for this stage: `main_js_lines <= 11811`. `scripts/check_i18n.py`: 0.
`scripts/demo_instance.ps1 -Status`: `:8010` healthy (restarted for Task 1's
visual audit; restart again before this stage's visual audit).

## Server starts

- 2026-12-02: `:8010` restarted for this stage's visual audit with
  `scripts/demo_instance.ps1 -Restart -Python <venv python>`; the script's
  PowerShell wrapper overlapped with the previous background start and the
  instance was briefly down, then `-Start` brought it back (`/api/health` 200,
  `GET /api/videos/2/stream` 206). The visual auditor was told and repeated its
  key checks afterwards. `:8000` untouched.
- Demo data seeded for the audit (no ML, ffmpeg only): a 4 s 640×640 test video
  as `videos.id=2`, four frames (`images.id` 516–519, `frame_index` 0..3) and two
  annotations with `animal_id=5` on frames 0 and 3 (x 0.15→0.62). The throwaway
  seed script was removed after use; the demo root is disposable.

## Steps

| # | Step | Agent | Session | Status |
|---|---|---|---|---|
| 1 | Brief written | orchestrator | — | done |
| 2 | Implement Stage C | frontend-implementer | — | pending |
| 3 | Restart :8010 | orchestrator | — | pending |
| 4 | Audit (code + visual, parallel) | code/visual auditors | — | pending |
| 5 | Fix loop (max 2 rounds) | fixer | — | pending |
| 6 | Final gate | orchestrator | — | pending |
| 7 | Tree hash recheck + commit 2 | orchestrator | — | pending |
