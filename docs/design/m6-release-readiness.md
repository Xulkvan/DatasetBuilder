# 16.0.0 release readiness

> **Historical document (2026-11-24).** The numbers and the owner-action list
> below describe the state before the 2026-11-30 release audit. For the current
> HEAD, the fixed blockers and the gates actually run, see
> `docs/verification-16.0.0.md` and `docs/release-notes-16.0.0.md`. The tag is
> still withheld.

**Date:** 2026-11-24 · **Branch:** `V16-Beta` · **Version:** `V16.0.0`
**Question answered:** is `docs/16.0.0-plan.md` closed, and what is left before
the tag?

**Answer:** the plan's **code and documentation work is closed**; the release is
**mechanically ready and blocked only on owner actions** — a CI run on the
branch and the tag itself. The 32px row move (accepted as a separate PR with a
trace) and the four ADR-0020 items are post-release.

---

## 1. Plan §0 — global definition of done

| Item | State | Evidence |
|---|---|---|
| All automated gates green (`AGENTS.md` §7) | **local: yes; CI: not executed** | 486 backend, 54 JS, 9/9 e2e, ruff, mypy baseline, typecheck — §3 below |
| `check_ui_rules.py` at or below baseline | **yes** | every delta 0 (`cyrillic_html 0`, `main_js_lines 12420/12421`) |
| i18n legacy baseline = 0 and blocking | **yes** | `check_i18n.py` 0; CI step blocks; scanner covers `js/**` |
| No emoji in `index.html`, `js/**`, `i18n.js`, `changelog.js` | **yes** | `emoji 0` |
| Light/dark, 1280/1440/1920, RU/EN, reduced-motion checked | **widths/themes/languages: yes; reduced motion: e2e and M5** | 12-cell probe (§3), e2e P1-4, M5 matrix |
| Performance: 500-row scroll and drag | **yes** | p95 16.8 / 16.8 ms, idle 17.0, 0 frames > 33.4 ms |
| ADRs 0014–0017 accepted; docs current | **yes, plus 0018–0020** | ADR index |
| `version.py`, `package.json`, `changelog.js`, README | **yes** | `V16.0.0` in all four |

## 2. Plan §11 — release checklist

| # | Item | State |
|---|---|---|
| 1 | `version.py` → `V16.0.0`, `package.json` → `16.0.0` | done |
| 2 | changelog block `current: true`, previous `false`, no emoji, bilingual | done |
| 3 | README: screenshots, requirements, upgrade notes | done |
| 4 | ADR index updated; design docs current | done (ADR-0020 accepted 2026-11-24) |
| 5 | `ui_rules_baseline.json` regenerated after debt removal | done; `i18n_baseline.json` is `{}` |
| 6 | Full CI green, including the new UI jobs | **wired, not executed** — see §4 |
| 7 | Tag `V16.0.0`; release notes with migration | notes done (`docs/release-notes-16.0.0.md`); **tag withheld by owner** |

## 3. Gates run after the last code change (2026-11-24; historical)

| Gate | Command | Output |
|---|---|---|
| Fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | 486 passed, 3 skipped |
| JS contracts | `npm run test:js` | 54 passed |
| Strict types | `npm run typecheck:features` | clean |
| Lint | `py -3.13 -m ruff check .` | All checks passed |
| Types (legacy) | `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | 116 errors, unchanged |
| Ratchet | `python scripts/check_ui_rules.py` | deltas 0; `main_js_lines 12420` |
| i18n | `python scripts/check_i18n.py` | baseline 0 (blocking) |
| Drag/trash e2e | `node tests/e2e/drag-trash.mjs` | 9/9 |
| Performance | `node tests/e2e/perf-m4.mjs` | idle 17.0; scroll p95 16.8; drag p95 16.8; 0 frames > 33.4 |
| Layout matrix | chrome-devtools, 3 widths × 2 themes × 2 languages | 12/12 cells: no overflow, no horizontal scroll; settings modal 520×976/1032 fits |
| Console | chrome-devtools, RU and EN | 0 errors (one application log line) |
| Live i18n surfaces | focus tooltip, palette titles, file-ops dialog, setup keys, units | switch correctly RU ↔ EN |

## 4. What is left before the tag (owner actions)

1. **Push `V16-Beta` and let CI run.** The workflows trigger on `main` and
   `V16-Beta`; the branch is local-only today. Expected jobs: `quality`,
   `ui-checks`, `docker-build`, `tests-postgres`.
2. **Create the tag** (`git tag V16.0.0 && git push origin V16.0.0`) once CI is
   green. Deliberately not created by the agent.

## 5. Known gaps that do **not** block 16.0.0

| Gap | Why it waits | Owner |
|---|---|---|
| 32px rows | `DESIGN.md` §8: own PR with a 500-row trace + baseline refresh | accepted as separate PR |
| 28 legacy modals, inline-SVG tail | plan non-goal ("top 10") | ADR-0020 |
| mypy 116 | accepted baseline, target −20/release | ADR-0020 |
| `meta description` | outside 16.0, no owning workstream | ADR-0020 / 16.0.1 |
| Physical touch device | hardware-only manual QA | release checklist |
| `tests.yml` (Python 3.12 duplicate), `security-audit.yml` JSON guard, ignored `package-lock.json` | CI hygiene found in the audit; none affects the release gates above | follow-up |
| README screenshots were captured before the i18n migration | RU strings were preserved character-for-character (53/53 byte-identical check) and the live matrix re-verified; a pixel re-capture was not possible because `Page.captureScreenshot` timed out in this session | optional |
