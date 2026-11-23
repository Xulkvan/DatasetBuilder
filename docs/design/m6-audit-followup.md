# M6 audit follow-up — findings, causes, fixes, evidence

**Date:** 2026-11-24 · **Branch:** `V16-Beta` · **Base:** `60a3fdb`
**Scope:** the six findings raised against the M6 close: W4 batch 2 (i18n),
changelog categories and EN, 28 legacy modals / inline `<svg>`, the mypy
baseline, `meta description`, the 36px row freeze and physical touch.

**Status:** the three code findings are fixed and gated; the four plan-level
findings are recorded in **ADR-0020 (Accepted 2026-11-24)** and deliberately not
changed.

---

## 1. Reproduction (before any change)

| Finding | Reproduced as | Command |
|---|---|---|
| `index.html` i18n | **162** lines with Cyrillic and no `data-i18n*` (of 644 Cyrillic lines; 577 attributes already present) | `python scripts/check_ui_rules.py` |
| `js/main.js` i18n | baseline **309** (303 physical lines; 305 unique before two judgement fixes) | `python scripts/check_i18n.py` / `--all` |
| Changelog | **208** entries, **1056** lines, `changesEn` on **1** entry → **1032 lines untranslated**; `category` fields 0 | `node dump-changelog.mjs` |
| Legacy modals / SVG | **38** `*Modal` ids, **128** inline `<svg>` in `index.html`, 1382 across the repo | probe script |
| `ROW_H` | `36` desktop / `44` coarse pointer (`js/main.js:983`) | grep |
| mypy | **116** errors in 20 files | `mypy app.py services/ routers/` |
| `meta description` | absent from `<head>` | grep |

## 2. Findings, cause, fix, evidence

### 2.1 `index.html` — 162 lines (fixed)

**Cause.** The 16.0 screen migrations added `data-i18n*` to the surfaces they
touched (577 attributes) but left the long tail of legacy dialogs, guide steps,
shortcut list, log-category options and placeholder states as Russian literals.

**Fix.** 123 exact-match replacements cover 162 lines; 115 new keys exist in RU
and EN and all are referenced. Existing keys were reused where the text matched
(`common.close` covers 27 close buttons). Multi-line paragraphs were collapsed
onto the element so `data-i18n` sits on an element without inline children; the
settings backup hint is split in two around its `<code>backups/</code>`.

**Evidence.** `cyrillic_html 0` (baseline lowered), `test_i18n_contract` 4
passed, `test:js` 53 passed, fast suite 484 passed. Browser: the export modal,
settings hint and canvas switch fully between RU and EN with `<em>`/`<code>`
intact; console has one pre-existing application log line and no errors.

### 2.2 `js/main.js` — 309 lines (fixed)

**Cause.** `main.js` predates the i18n layer; strings were interpolated with
`+` or template literals, including plurals ("кадр/кадра/кадров") and
server-message comparisons.

**Fix.** Nine batches (trash → projects → filters → import → boxes → training →
settings → auth → export) route every user-facing string through `t(key, params)`
and add the keys to both locales. Non-UI literals were handled without
translating them:

- import cancellation compared the Russian server text; it now uses the
  structured `{key: 'error.importCancelled'}` the backend already sends;
- the RU "да" alias for the folder-import prompt and the `ы` keycode stay as
  `\u` escapes with a comment — they are typed input and a key code, not UI;
- the 409 user conflict is detected by `e.status === 409`, not by a translated
  message;
- a local `const t` in the training subscription shadowed the translator; it was
  renamed `tt` (TDZ would have thrown at runtime).

**Evidence.** `check_i18n.py --all` → 0, baseline file emptied; `main_js_lines`
12421 → 12419 (budget 12421); `window_globals` 517 unchanged; `node --check`
OK; `test:js` 53; fast suite 484 passed, 3 skipped; drag/trash e2e **9/9**
(the toast text is asserted in the e2e).

### 2.3 Changelog — EN and categories (fixed)

**Cause.** Every entry before V16 was written RU-only; the renderer had no
concept of a category, so the release history was one flat bullet list.

**Fix.** 1032 lines translated in three disjoint slices, merged by a generator
that round-trips the module and compares the data before writing (208 entries,
208 bilingual). The shipped V16.0.0 entry is regrouped into Interface /
Accessibility and languages / Photos / Motion and dragging / Fixes, at identical
positions in RU and EN. The renderer turns a `# ` line into a non-bulleted
`.version-category` item (one added line, `main.js` 12420 ≤ 12421); the style
uses existing type and colour tokens.

**Evidence.** `test:js` 54 passed (new: every entry bilingual, headings aligned);
`emoji 0`; browser: the versions modal renders five headings with
`list-style: none`, weight 600, and the localised labels in RU and EN; console
clean. Spot-check of V15.8.0, V15.0.0, V12.4.2, V8.1.0 and V1.0 shows meaning,
tokens and technical identifiers preserved.

### 2.4 Findings that contradict the plan (not changed)

`docs/adr/0020-audit-followup-scope.md` (Accepted 2026-11-24) records why these are
decisions, not defects:

| Finding | Plan authority | Ruling |
|---|---|---|
| 28 legacy modals + inline-SVG tail | plan §0 non-goal: "migrate the top 10" | out of 16.0.x; per-screen migration |
| mypy 116 errors | `AGENTS.md` §7, `mypy-baseline.txt`; README target ≤50 by release 4 | accepted baseline, not a 16.0 regression |
| `meta description` | baseline 2026-11-22: outside 16.0, no owning workstream | proposed for 16.0.1 by owner decision |
| physical touch | M4 report: manual QA | not automatable; protocol-level e2e is the ceiling |
| `ROW_H` 32px | `DESIGN.md` §8: one PR with a 500-row trace + baseline refresh | stays 36px; own PR with the trace |

**Cause for each:** they are scope decisions written into the plan and the
design contract; changing them silently would contradict `AGENTS.md` §12.
**Evidence:** the ADR plus the reproduction numbers in §1. No code was changed
for these items.

## 3. Gates (this session)

| Gate | Command | Output |
|---|---|---|
| i18n legacy | `python scripts/check_i18n.py` | **OK, baseline 0** |
| HTML Cyrillic | `python scripts/check_ui_rules.py` | **cyrillic_html 0/0**, every other delta 0 |
| i18n contract | `pytest -q tests/test_i18n_contract.py` | 4 passed |
| i18n placeholders | `pytest -q tests/test_i18n_placeholders.py` | 1 passed (RED before the fix) |
| JS contracts | `npm run test:js` | **54 passed** |
| Fast suite | `py -3.13 -m pytest -q -m "not slow and not ml"` | **485 passed, 3 skipped** |
| Drag/trash e2e | `node tests/e2e/drag-trash.mjs` on 8010 | **9/9** |
| Syntax | `node --check` on main.js (as .mjs) and i18n.js | OK |
| Browser | chrome-devtools, RU + EN, 1280×1024 | 0 console errors, all probes localised |
| mypy / ruff | unchanged from M6 | 116 errors / clean |

## 4. Additional defect found by verification (fixed)

The static audit of the migration found two toasts that call a key with an
`{error}` placeholder without passing it (`Pipeline: {error}`, `Async
autolabel: {error}`), so the literal placeholder reached the screen. Both now
pass `s.message` / `st.message` with `common.error` as the fallback.
`tests/test_i18n_placeholders.py` fails on any bare call of a parameterised key;
it was watched failing on the old line and passing after the fix.

Duplicate dictionary keys (`versions.diff.*`, `skeleton.hint.next`) are
pre-existing legacy entries where the later definition wins; the migration added
none and the text difference is not user-visible, so they are recorded here
rather than rewritten.

## 5. What is still open

- **`ROW_H` 32px** — needs its own PR with the 500-row trace and a baseline
  refresh (DESIGN §8); doing it in this batch would make the trace
  unattributable.
- **28 modals, inline-SVG tail, mypy baseline, `meta description`, physical
  touch** — ADR-0020, owner decision.
- **`rowAria` on `.img-row`** — the row's accessible name is built from the
  title text; the probe returned `null` for `aria-label`, which is the intended
  pattern (visible text is the name), not a regression.

## 6. Rulings made

1. **Server-message comparison is replaced by structured data**, not translated.
   Cost if wrong: an older backend that sends only `fallback` would show the
   error as a generic failure instead of the cancel message.
2. **The default project name is localised** (`project.defaultName`), so an EN
   user's auto-created project is named "First project" while a RU user's is
   "Первый проект". Cost if wrong: mixed-locale project names across a team.
3. **Only the shipped entry is categorised.** Grouping 207 historical entries
   into categories would rewrite release history without a reader benefit.
4. **`main.js` gains one line for the category renderer** but stays under the
   recorded 12421 (12420) after the i18n migration freed three lines; no
   baseline was raised.
