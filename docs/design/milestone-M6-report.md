# Milestone M6 — release mechanics

**Date:** 2026-11-23 · **Branch:** `V16-Beta` · **Base:** `b179f7a`
**Scope:** `docs/16.0.0-plan.md` §9 (M6 row) and §11 (release checklist 1–7),
release mechanics only.

**Status: mechanics done; release not tagged.** `version.py`, `package.json`,
the README badge/badge test, the changelog `current` entry, the README upgrade
notes, the screenshot pair and `docs/release-notes-16.0.0.md` all name
`V16.0.0`. W4 batch 2 closed on 2026-11-24 (`check_i18n` 0, `cyrillic_html` 0,
changelog bilingual), so the §0 blocker is gone; the tag was **not** created
because it is an owner action, and the five plan-level findings are ADR-0020.
Audit follow-up evidence: `docs/design/m6-audit-followup.md`.

---

## 1. What changed

| File | Change |
|---|---|
| `version.py` | `APP_VERSION = "V16.0.0"` (source of truth). |
| `package.json` | `"version": "16.0.0"`. |
| `js/changelog.js` | `V16.0.0` → `current: true`, `V15.8.0` → `current: false`; header comment now says the flip follows `version.py` instead of describing a pending release. |
| `README.md` | badge `16.0.0`; new "Скриншоты" section with two committed PNGs; `Node.js 20+` listed as an optional dev requirement; new `15.8.0 → 16.0.0` upgrade notes (derived thumb cache, `UI_DISPLAY_CROP`, `backfill_original_dims.py`, font fallback). |
| `docs/screenshots/16-main-light-1280.png` | 1280×1024, light, RU, demo instance (501 images). 198 KB. |
| `docs/screenshots/16-main-dark-1920.png` | 1920×1080, dark, RU, demo instance. 215 KB. |
| `docs/release-notes-16.0.0.md` | RU + EN: highlights, migration, measured gates, deliberate omissions. |
| `tests/js/release-contract.test.mjs` | New contract: one release name across `version.py` / `package.json` / README badge / the single `current` changelog entry; that entry must be bilingual; upgrade notes must name `16.0.0`, `UI_DISPLAY_CROP`, `_v2` and `backfill_original_dims`. |
| `docs/16.0.0-plan.md` | §9 M6 row records the state (mechanics done, tag withheld, W4 blocker). |

Not touched: `js/main.js` (line count 12422, ratchet unchanged), `index.html`,
`style.css`, `css/components.css`, any golden contract from AGENTS §2, any
dependency.

## 2. Decisions

1. **No tag.** The owner chose "§11 without tag" and §0 is open. Cost if
   wrong: the release is not published now; the i18n batch must be followed by
   a second release commit (and the changelog will need its final line added).
2. **Screenshots come from the isolated demo instance.** The real MySQL
   instance is user data and the M5 method already uses the isolated 501-image
   instance. Cost if wrong: the README image shows generated placeholder
   artwork rather than real pig photos; the UI itself is the shipped one.
3. **The release guard is a JS test, not `tests/test_*.py`.** The contract
   spans `version.py`, `package.json`, `README.md` and `changelog.js`; only
   Node can import the changelog module while reading the other three.
   `npm run test:js` is already a §10 gate. Cost if wrong: the Python suite
   does not fail on a release-name drift; the JS suite does, and CI runs both.
4. **No `--write-baseline`.** No counter fell (all deltas 0), so
   `scripts/ui_rules_baseline.json` was left alone.
5. **The README "Скриншоты" heading has no emoji** while its neighbours do.
   §4.5 bans adding emoji; local style loses to the rule. Cost if wrong: one
   heading looks typographically different from the rest of the file.

## 3. Gates — command → output

Environment: Windows 11, Python 3.13.1 (`py -3.13`), node 24, Chrome 157 on
CDP 9222, isolated app on `127.0.0.1:8010`
(`DATA_ROOT=%TEMP%\pdb-baseline`, `DB_ENGINE=sqlite`, 501 images + 2 trashed).

| Gate | Command | Output |
|---|---|---|
| Release contract, RED first | `node --test tests/js/release-contract.test.mjs` on HEAD | **2 failures**: `V15.8.0: changesEn missing`, `README upgrade notes do not mention 16.0.0` |
| Release contract, green | same after the edits | **5 pass, 0 fail** |
| Full fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | **484 passed, 3 skipped in 77.33s** |
| JS contracts | `npm run test:js` | **52 pass, 0 fail** (47 + 5 new) |
| Strict types | `npm run typecheck:features` | clean (no output) |
| Lint | `py -3.13 -m ruff check .` | **All checks passed!** |
| Types, legacy baseline | `py -3.13 -m mypy app.py services/ routers/ --ignore-missing-imports` | **116 errors in 20 files** — unchanged |
| Debt ratchet | `python scripts/check_ui_rules.py` | every delta 0, no baseline write |
| i18n legacy | `python scripts/check_i18n.py` | **OK: no new untranslated strings (legacy baseline: 309)** |
| Drag/trash e2e | `$env:E2E_URL="http://127.0.0.1:8010/"; node tests/e2e/drag-trash.mjs` | **9/9 scenarios passed** (incl. P1-9 crop round-trip) |
| Runtime version | `curl http://127.0.0.1:8010/api/version` | `{"version":"V16.0.0","author":"Xulkvan"}` |
| Shell version | browser probe `.version-badge` | `V16.0.0` |

The first `python -m pytest` attempt in this session used `python` =
C:\Python315 (no dependencies) and failed with 67 collection errors. That is
the documented interpreter trap in `baseline-report-2026-11-22.md`, not a
product failure; every Python gate above was re-run with `py -3.13`.

### 3.1 Browser run

`chrome-devtools` MCP on the isolated instance, `emulate` 1280×1024×1 and
1920×1080×1, `setThemeMode` light/dark:

- console: **0 errors, 0 warnings**; the only message is the application log
  `[video/capabilities] [object Object]` that the 2026-11-22 baseline already
  recorded;
- network: **112 requests, all 200**, no 4xx/5xx, `fonts/InterVariable.woff2`
  served from the app (offline contract intact);
- badge and API both report `V16.0.0`.

## 4. Screenshots

| File | Size | State |
|---|---|---|
| `docs/screenshots/16-main-light-1280.png` | 198 KB | light, RU, image `baseline_0001.jpg` selected, attribute bar pinned at 126px |
| `docs/screenshots/16-main-dark-1920.png` | 215 KB | dark, RU, one-row toolbar, same image |

Both are element-accurate viewport PNGs at dpr 1 (not `resize_page`, which
would give dpr 1.25), matching the capture rule in the 2026-11-22 baseline.

## 5. What is deliberately not done

| Item | Why | Owner |
|---|---|---|
| `git tag V16.0.0` / push | §0 DoD open; publishing is an owner action | owner, after W4 batch 2 |
| W4 batch 2 — 309 `main.js` + 162 `index.html` legacy lines, changelog categories | Separate workstream; the plan names it the M6 blocker | W4 |
| Legacy changelog entries in EN | Part of W4 batch 2; `changesFor()` falls back to RU by design | W4 |
| `--write-baseline` | Nothing fell | — |
| 28 legacy modals, inline-SVG tail, 32px row freeze, mypy baseline, `meta-description` | Plan non-goals / documented freezes | later |

## 6. Risks for the release owner

- **The release contract does not make the release complete.** It pins the
  name in four places and the bilingual current entry; it says nothing about
  the i18n baseline, which is still 309.
- **The screenshots age.** They are a snapshot of the demo instance; a later
  visual change must recapture them, and the release contract does not check
  pixels.
- **`V15.8.0` stays `current: false` in the changelog** while the README
  upgrade notes keep the `v14.2.2` entry — both are history and must not be
  "cleaned up".
