# Visual audit 1 — Behavior v2, S4 (release content and version string)

- **Run:** `2026-12-13-behavior-v2-s4`
- **Round:** 1
- **Date:** 2026-12-14
- **Brief:** `docs/agents/runs/2026-12-13-behavior-v2-s4/brief.md`
- **Scope:** what changed on screen — `js/changelog.js` (V16.2.0 entry, current flag, V16.1.0 flag removed)
  and the version string (`version.py` / `package.json` → `V16.2.0`). No layout, token, component or
  motion change was claimed, so this audit is hostile about clipping, wrapping, theme parity, focus and
  reduced motion rather than about new design.

## Vision

`ok` — `scripts/fixtures/vision/probe-1.png` reads **DELTA-7**. The task message named no probe path, so
I used the run convention (`scripts/fixtures/vision/probe-N.png`); `probe-1.png` was readable and its text
is unambiguous.

## Verdict

`PASS WITH NOTES` — no P0, no P1. Every state the brief names was captured and behaves as specified: the
V16.2.0 entry is the first entry, carries the only `current` marker, has 12 equal-length RU/EN lines under
three headings whose icons are real sprite symbols, the dialog scrolls with no horizontal overflow at
1280/1440/1920, the keyboard path opens from the version badge and Esc returns focus to it, and reduced
motion produces a complete state with no travel. Two P3s, both pre-existing surfaces this stage did not
edit: the `current` badge is 4.22:1 (light) / 3.85:1 (dark) at 11 px, below AA 4.5:1, and the tab title
drops the version once a project loads.

## Environment

- **Instance:** `http://127.0.0.1:8010` (isolated demo, `%TEMP%\pdb-baseline`). I did not start, restart or
  stop it and never touched `:8000`. `GET /api/version` → `{"version":"V16.2.0","author":"Xulkvan"}`;
  `GET /api/health` → `{"status":"ok","db":true,"disk":true,"ffmpeg":true,"model":true,"version":"V16.2.0"}`.
- **Tree-SHA256:** `sha256:2206ce2dba9553a76f3670d88cd1af72717143cd34174ee15ae52d4ef797d608` — computed with
  `py -3.13 scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/behavior-v2-plan.md` on
  this tree; **equals the hash the orchestrator supplied**. Working tree is the S4 diff on `0aee488`
  (`git diff --stat`: `AGENTS.md`, `README.md`, `docs/adr/README.md`, `js/changelog.js`, `package.json`,
  `tests/test_shell_release_contract.py`, `version.py` + the new ADR and run folder; **no** change to
  `style.css`, `index.html`, `i18n.js`, `js/main.js`, `js/features/**`).
- **Widths / themes / locales:** 1280×900, 1440×900, 1920×1080 CSS px (DPR 1); light and dark via
  `setThemeMode`; RU and EN via `setLang`. Chromium through `playwright`.
- **Demo data:** read-only. No annotation edit, no upload, no calibration, no recompute, no training.
  Only the changelog was opened, and language/theme were switched.
- **Screens (8):** `screens/1-changelog-ru-light-1280.png`, `2-changelog-ru-dark-1440.png`,
  `3-changelog-en-light-1920.png`, `4-version-shell-ru-light-1280.png`, `5-changelog-bottom-ru-light-1440.png`,
  `6-keyboard-esc-focus-ru-light-1280.png`, `7-reduced-motion-ru-light-1280.png`,
  `8-changelog-entry-bottom-ru-light-1280.png` (2× crop of a real 1280 RU light viewport, taken to make the
  14 px heading icons legible; no content changed).

## Acceptance re-check

| # | State | Result | Evidence |
|---|---|---|---|
| 1 | Changelog, RU, light, 1280 | **pass** | `1-changelog-ru-light-1280.png`: modal «История версий» with `V16.2.0` and the `ТЕКУЩАЯ` pill at the top, heading «Поведение» with its rendered target icon and five lines, all text inside the 548 px body (no clipping); `8-changelog-entry-bottom-ru-light-1280.png` (2×) shows the remaining lines under «Калибровка и модель» (sparkles glyph) and «Исправления» (bug glyph) — the three headings cannot be on screen at once because the entry is ~1150 px tall against a 660 px body, so the rest is shown by scrolling in the same state. Measured: first entry has **12** `li` lines + **3** `.version-category` headings; each icon `<svg class="icon-14">` is **14×14** with `href="#i-target" / "#i-sparkles" / "#i-bug"`, and all three symbols exist with real path content in `index.html:91,94,126`; **0** characters in emoji ranges in the RU entry; body `clientWidth 548 = scrollWidth 548` |
| 2 | Changelog, RU, dark, 1440 | **pass** | `2-changelog-ru-dark-1440.png`: same entry on `rgb(28,28,30)`, version `rgb(245,245,247)` at **15.63:1**, body text `rgb(161,161,166)` at **6.61:1**, heading icon `rgb(142,142,147)` at **5.22:1**, `ТЕКУЩАЯ` pill legible (see P3); body `548 / 548`, dialog 560×810 centred |
| 3 | Changelog, EN, light, 1920 | **pass** | `3-changelog-en-light-1920.png`: «Version history», `V16.2.0` + `CURRENT`, headings `Behaviour / Calibration and model / Fixes`, 12 English lines that wrap over 2–3 rows instead of clipping; measured **0** Cyrillic characters in the whole entry (title, headings, 12 lines), **0** raw-key-shaped strings, body `548 / 548` |
| 4 | Version string in the shell | **pass** | `4-version-shell-ru-light-1280.png`: the sidebar badge reads `V16.2.0` (63×19 px, visible) with its RU tooltip «История версий»; `document.title` on load is `Dataset Builder V16.2.0`; `/api/version` and `/api/health` both answer `V16.2.0` |
| 5 | Bottom of the list | **pass** | `5-changelog-bottom-ru-light-1440.png`: scrolled to `scrollTop 64023 / max 64024` in a body of `clientHeight 660 / scrollHeight 64684`; the oldest entries still render (V3.5 → V1.0, «Первый MVP: загрузка, letterbox 640×640»), and the list holds exactly **1** `.version-current`, on `V16.2.0` (V16.1.0 and V16.0.0 carry none) |
| 6 | Keyboard open, Esc, focus | **pass** | `6-keyboard-esc-focus-ru-light-1280.png`: 12 Tab presses from the document start land on `.version-badge` (stop 1 `skip-link`, … stop 12 the badge), focus ring `rgba(0,113,227,.8) solid 1.6px` at offset 1.6 px; `Enter` opens the dialog and focus moves to the `OK` button (`BUTTON.btn.btn-primary`); `Esc` closes it (`display:none`) and focus returns to `.version-badge`, **not** `body` (ring visible in the picture) |
| 7 | Reduced motion | **pass** | `7-reduced-motion-ru-light-1280.png`: with `prefers-reduced-motion: reduce` the dialog opens through `modalFadeIn` at **0.08 s** with `transform: none` on every sampled frame (x/y/height fixed at 360/45/810) — opacity only, no travel, no spring; final state complete and usable; close uses `modalFadeOut` **0.08 s**, `transform: none`, focus restored to the badge |
| 8 | Console clean | **pass** | `1 message, 0 errors, 0 warnings` — the single entry is `[LOG] [video/capabilities] {ffmpeg: true, …}` from `main.js:6611`; no `behavior.panel.counts`-style raw key anywhere in the dialog (entry-level scan: 0 matches) |
| 9 | RU and EN both complete | **pass** | RU 12/12 lines, EN 12/12 lines, both with 3 headings and both rendered in `1-…png`, `2-…png`, `3-…png`; `versions.current` = `текущая` / `current` and `versions.title` = «История версий» / `Version history` both exist in `i18n.js:821-822, 3072-3073` |
| 10 | No horizontal scrollbar in the dialog | **pass** | `.modal-body` is `clientWidth 548 / scrollWidth 548` at 1280 (RU), 1440 (RU dark) and 1920 (EN); `documentElement` has no horizontal overflow at any of the three widths |

## Findings

1. **P3 — Changelog dialog, «текущая»/«current» pill — the badge text is below AA contrast in both themes —
   a status word that a user may need to read at a glance is 4.22:1 on light and 3.85:1 on dark at 11 px/700
   (AA normal text = 4.5:1). It is pre-existing: `.version-current` lives in `style.css`, which this stage
   did not touch (`git diff --stat` vs `0aee488` has no `style.css`). A correct fix is a stronger pair —
   e.g. text `#0066CC` on a 14 % accent fill for light and `rgb(90,170,255)` on 20 % for dark — verified to
   ≥4.5:1 — done as its own change, not smuggled into a release-content stage. Evidence:
   `1-changelog-ru-light-1280.png`, `2-changelog-ru-dark-1440.png`; measured values above.**
2. **P3 — Shell title — the tab title drops the version as soon as a project/frame loads — `document.title`
   is `Dataset Builder V16.2.0` at load and `12/12 — Dataset Builder` afterwards, so anyone who checks the
   release from the tab after opening a frame sees no version. Pre-existing `js/main.js` behaviour, outside
   the S4 ownership list. A correct fix is to keep the `V16.2.0` segment in the title template that
   `main.js` rewrites. Evidence: `4-version-shell-ru-light-1280.png` is taken at exactly that moment (badge
   `V16.2.0`, title `12/12 — Dataset Builder`).**

## Console and network

- **Console:** 1 message, **0 errors, 0 warnings** for the whole session (RU/EN, light/dark, 1280/1440/1920,
  keyboard run and reduced-motion run) — only `[LOG] [video/capabilities]`.
- **Network:** **129** requests — **117 × 200**, **12 × 304**, **0 failed** (no 4xx, no 5xx); among them
  `GET /api/version` 200, `GET /api/health` 200, `GET /js/features/changelog.js` 200 and
  `GET /js/changelog.js` 200 (the module is imported lazily on first open, as designed).

## Not verified

- **"All three headings in one picture" is impossible by geometry, not by omission:** at 1280 the entry is
  ~1150 px tall and the dialog body is 660 px, so the three headings cannot share a viewport. Two headings
  are shown at 2× in `8-changelog-entry-bottom-ru-light-1280.png`, the first in `1-…png`, and all three are
  additionally proven by DOM measurement (14×14 SVG, `href` to a non-empty symbol, `elementFromPoint` on the
  bug glyph returns its `<use>`). At 1920 the body grows to 822 px and still cannot show the whole entry.
- **Screen-reader announcement** of the new entry (live region / focus order inside a 210-entry list) was not
  exercised with NVDA or Narrator; only the accessibility tree via refs and the focus assertions above.
- **Language switch with the dialog already open** leaves the list in the previous language until it is
  reopened (`renderVersions` runs on `openVersions`, `js/main.js:6730-6735`). Not reachable through the UI
  (the language switch lives in another modal), not changed by S4, and therefore recorded as an observation
  rather than a finding.
- No dark-theme capture at 1920 and no EN capture at 1440 (the brief asks for EN at one theme/width and RU
  dark at 1440; the dialog width is fixed at 560 px, so the width combination does not change any measured
  value).
