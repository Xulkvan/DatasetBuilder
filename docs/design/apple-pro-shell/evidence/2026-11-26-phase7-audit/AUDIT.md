# Phase 7 audit — 2026-11-26

- **Phase 7 commit:** `312b3bf9ce80e2b34497cbba8ba13543d5520ec7` —
  `chore(shell): complete phase 7 verification and docs` (2026-11-26 14:44:39 +0300).
  Parent `45e0aea` (`Audit phase 6`). Phase-7-only diff `45e0aea..312b3bf`:
  **18 files, +1010/−168**. `git show --stat 10e207a..312b3bf` also contains the
  Phase 6 audit evidence commit `45e0aea` (PNGs + AUDIT.md); that is not Phase 7 work.
- **Phase 6 final commit:** `10e207ae676d613bfc33c1c4d15cd9f4d08e3727` —
  `fix(shell): address phase 6 audit findings` (the last Phase 6 fix named in
  `evidence/2026-11-26-phase6-audit/AUDIT.md` §11). Phase 6 implementation `48d56c7`.
- **git status:** no staged entries, no modified/deleted tracked files. Untracked:
  11 executor PNGs under `evidence/2026-11-26-phase7/` and this audit folder.
  Nothing was staged, removed or committed by this audit.
- **Environment:** Windows 11, Python 3.13.1 (`C:\Program Files\Python313`),
  Node 24.21.0, npm 11.19.0, Chrome 158.0.8127.37 (headless, CDP `127.0.0.1:9222`,
  profile `%TEMP%\pdb-audit7-chrome`). App `http://127.0.0.1:8010`,
  `DATA_ROOT=%TEMP%\pdb-audit7` (copy of `%TEMP%\pdb-baseline`; 503 rows, 2 deleted,
  501 live), `DB_ENGINE=sqlite`, `AUTH_MODE=off`, `DEBUG=0`.
  The real `data/dataset.db` and the `.env` MySQL instance were not opened.
- **Verdict:** **PASS WITH FINDINGS** (P0 = 0, P1 = 2, P2 = 5).
- **V16.0.0 release readiness:** **нет как есть** — the shell implementation is
  ready (no P0, no new regression, every functional gate green except the
  pre-existing e2e scenario), but the release *record* is not: one red gate is
  reported as green, and P1-class items are marked owner-accepted without a
  recorded owner decision. Closing P1-01/P1-02 is documentation/decision work,
  not code.
- **Fix pass (2026-11-26):** **P1-01 and P1-02 FIXED** (see §11); the release
  record now matches the code and the e2e gate is 9/9. P7-01 is fixed
  test-only in `79e1dda`; the Phase 7 record/ADR is corrected in `16ddb4d`.

Evidence is diff, independent command output, computed styles,
`getBoundingClientRect`, real key/touch input, CDP screenshots and perf traces.
The executor's README, its PNGs and its debt register were treated as claims.

---

## 1. Сводка P0/P1/P2

| Severity | Count | Items |
|---|---|---|
| **P0** | 0 | No lost command, no golden/frozen regression, no page scroll, no broken core flow. |
| **P1** | 2 | **P1-01** release statement says «every gate is green» while `npm run test:e2e` is 8/9 (P7-01 open). **P1-02** P1-class items are recorded as «owner accepted» with no owner decision in `decisions.md`/ADR; the only evidence is the executor README. |
| **P2** | 5 | F-02 false FIXED (status bar still `top: 86px`); P6-P2-05 false NOT REPRODUCED (860 RU −11.1 px); P3-P2-05 false FIXED (rail background click); motion-spec still instructs FLIP; inspector perf exception unregistered. |

No golden contract (`AGENTS.md` §2) changed: `45e0aea..312b3bf` contains no
`services/`, `routers/`, `models.py`, `security.py`, `config.py`, `app.py`,
`requirements*`; no frozen module (`view-transition.js`, `drag-trash.js`,
`drag-geometry.js`, `w2a/*`, `w2b/trash-view.js`); no `index.html`, `css/` or
`style.css` change.

---

## 2. Находки

| ID | Severity | Area | Finding | Expected | Evidence | Fix sketch |
|---|---|---|---|---|---|---|
| **P1-01** | **P1** | release contract / report | `evidence/2026-11-26-phase7/README.md:383` says «every gate is green», but line 231 reports `npm run test:e2e → 8/9` and line 138 records P7-01 as **OPEN**. The same paragraph (line 384) says «Remaining items are P2 debt», while line 72 lists an ACCEPTED P1. | A release statement that matches the gate output: one gate is red and why. | My run: `8/9 scenarios passed`, `FAIL P1-8 touch survives the 220ms hold touch delete=false`, exit 1. `README.md:231,383,384`; `verification.md` requires the full set before release. | Replace «every gate is green» with the actual 8/9 + P7-01 reference; do not call the phase «done» on a red gate without an owner decision. |
| **P1-02** | **P1** | owner decisions | P7-01 (`README.md:138`: «owner accepted as a non-blocker») and P4-P1-02 canvas inner scroll (`README.md:72,139`: «Owner accepted in Phase 7», «Owner decision 2026-11-26») have no recorded decision. `decisions.md` 2026-11-26 addendum has exactly five items (400 ms, D13, F-01, aliases, P2 classification); neither item is there. ADR-0020 does not cover them (it expects touch 9/9, §4). ADR-0021 wording change also claims an unrecorded «owner approved» (`README.md:191`). | An ACCEPTED P1/P1-class defect carries an owner decision in `decisions.md` or an ADR. | `decisions.md:257-278`; `ADR-0020` §4; `README.md:72,138,191,364`; `git log -p` shows no such decision text. | Add a dated decision entry (owner + scope + expiry) for P7-01 and the P1→P2 reclassification, or fix/keep them open and say so. |
| **P2-01** | P2 | debt register / docs | F-02 is marked **FIXED** with «`.status-bar { position: sticky; top: 0 }` (`style.css:1937`)». Line 1937 is inside `@media (max-width: 720px)`. At every shell width the computed value is still `top: 86px` (`style.css:955-961`). `DESIGN.md:209` repeats «`position: sticky; top: 0`». | Status matches the code at 1024–1920, or the row stays DEFERRED. | Computed style at 860/980/1024/1099/1100/…/1920: `{"position":"sticky","top":"86px","height":0}`. `style.css:955-961`, `:1922`, `:1932-1938`; `DESIGN.md:209`; `README.md:82`. | Mark F-02 DEFERRED (no layout impact: height 0, `#status` is absolute) or change the base rule; correct DESIGN.md. |
| **P2-02** | P2 | debt register | P6-P2-05 is marked **NOT REPRODUCED** with «centerOffset = 0 at 860/980/…». In RU at 860 the offset is **−11.1 px** (leading 301.7, trailing 323.9). It is locale-dependent: EN gives 0 (leading 329.1, trailing 272.7). Phase 7 §7 says RU unless stated, and its own 860 screenshot is RU. | Status: reproduced/reclassified as accepted tolerance, not «not reproduced». | `browser7.json` widths/860: `centerOffset:-11.1`; `w860.mjs`: `ru -11.1`, `en 0`. `README.md:127`. The tolerance itself is already documented in `DESIGN.md` and `shell-spec.md`. | Change the status to **ACCEPTED (tolerance, locale-dependent)** with the measured numbers. |
| **P2-03** | P2 | debt register | P3-P2-05 is marked **FIXED** («Panel closes only for triggers; rail click closes by design»). The handler still returns for `.c-rail` (`workspace-shell.js:387`), so a pointerdown on the rail background leaves the panel open. Content click closes it. | Status matches behaviour, or the row stays DEFERRED/ACCEPTED with a decision. | 1024 rail, projects panel open → mousePressed/Released at rail x=26,y=620 → `data-rail-panel:"projects"`; same click at x=600,y=300 → `"none"`. `workspace-shell.js:382-392`; `README.md:100`. | Mark DEFERRED/ACCEPTED with the reason, or close on rail-background pointerdown. |
| **P2-04** | P2 | docs reconciliation (D2) | `docs/design/motion-spec.md` still contains FLIP instructions that contradict its own §2/§4/§7: line 81 «list reflow … now exist», line 194 «one ghost, one sheet, one list reflow», line 200 «Long lists use the existing virtual scroller + FLIP». Phase 5 removed the list FLIP and `renderImageList()` no longer imports it (`flip` is exported in `motion.js:256` but has no consumer). | No instruction may tell a future contributor to animate list rows with FLIP. | `motion-spec.md:50,55,163` vs `:81,194,200,228-231`; grep: only `motion.js:256` defines `flip`, no import. | Remove/replace the three stale bullets; keep the historical note in §7. |
| **P2-05** | P2 | perf / docs | `verification.md:189-194` documents only the pane toggle as the accepted structural-grid exception and claims «rail panel, inspector, More, drag, resize stay at p95 16.7–16.8». Independent run at 4× CPU / 17.8 ms floor: inspector close p95 **26.3** (2 frames >33.4), inspector open p95 **35.2** (8 frames >33.4), max 35.8; executor's own table (`README.md:344-345`) reports 35.4/34.7 with 3–4 frames >33.4. `motion-spec.md` §5 still states the absolute gate p95 ≤16.7 / 0 frames >33.4. | Either the inspector is documented as the same accepted grid-column exception, or investigated. | `perf7.txt` run: idle 18.3, pane 35.2/35.9, rail 18.0/18.3, inspector 26.3/35.2, More 32.6/18.6; `README.md:344-345`; `verification.md:184-194`. | Add inspector to the accepted exception with numbers, or record it as open P2 with an owner decision. |

**Notes (not findings):**

- `README.md:175` claims «main.js 12345 → 12306» in one place and the baseline
  `12421 → 12306` in §1; both are numerically true, but only the 39-line drop is
  this pass's cleanup (the rest was a stale baseline). No debt is hidden: actual
  lines fell 12345 → 12306.
- Untracked screenshots are not part of the commit (see §8/I2). This matches
  Phase 6 practice and the README's own «untracked, not committed» note.
- `mypy-baseline` is not installed; the README discloses this and compares by
  normalized line numbers. Python sources are untouched, so no new mypy error is
  possible from Phase 7.

---

## 3. Проверки A–I

| Check | Verdict | Evidence |
|---|---|---|
| **A1** only docs/tests/changelog/approved cleanup | **PASS** | `45e0aea..312b3bf`: `docs/**` (11 files), `js/changelog.js`, `js/main.js` (−39), `js/canvas.js` (dead-hook removal), `scripts/ui_rules_baseline.json`, `tests/test_shell_contract.py` (1 line), new `tests/test_shell_release_contract.py`. No product surface beyond the authorised dead-hook cleanup (`decisions.md` item 5). |
| **A2** no new function/layout/command change | **PASS** | `git diff --name-only … -- index.html css/ style.css js/features/` is empty. The toolbar/inspector/rail DOM and CSS are byte-identical to Phase 6. |
| **A3** inventory/manifest unchanged without owner approval | **PASS** | `action-manifest.json` SHA-256 = `84d2a517…6024f` (matches the pinned test); manifest version 1, counts 19/9/4/4/5/24/5/7; runtime toolbar unique `data-action` = **19** at every width. |
| **A4** main.js / window globals did not grow; lowered baseline proven | **PASS (note)** | `js/main.js` 12345 → **12306** lines (−39, `git diff --numstat` 17/56). `check_ui_rules`: `window_globals 516/516`, `main_js_lines 12306/12306`. Baseline was lowered to the actual value; 76 of the drop predates this pass (stale baseline), so the README's two numbers are both true but describe different ranges. Actual debt is not hidden. |
| **B1** all Phase 1–6 findings present | **PASS** | Register contains F-01…F-09, Phase 2 P2-01…05, Phase 3 P2-01…05 + P1-01, Phase 4 P1-01/P1-02 + P2-01…09, Phase 5 P1-01/P1-02 + P2-01…10, Phase 6 P2-01…10, plus P7-01…P7-04. Cross-checked against each audit's finding table; none dropped. |
| **B2** honest status + evidence | **PASS WITH FINDINGS** | Three statuses do not match measurement: P2-01 (F-02), P2-02 (P6-P2-05), P2-03 (P3-P2-05). Most other rows cite their audit or a commit. |
| **B3** no open P0/P1 | **FAIL** | **P7-01 is OPEN P1-class** (`README.md:138`, `touch delete=false`) and the Phase 4 P1 is only reclassified by assertion. No P0. |
| **B4** no P2 marked FIXED without reproduction/test | **FAIL** | P3-P2-05 is FIXED with no behavioural test and the behaviour is unchanged (P2-03). P6-P2-05 is NOT REPRODUCED, which is also unsupported (P2-02). |
| **B5** ACCEPTED/DEFERRED have a reason and owner decision where needed | **FAIL** | Reasons exist; the owner decision for P7-01 / P4-P1-02 / ADR wording is asserted only in the executor README (P1-02). |
| **B6** no «no debt» phrase while OPEN/DEFERRED exists | **PASS** | README explicitly lists OPEN/DEFERRED items and «no hidden cleanup is claimed». |
| **C1** removed animation hooks are unused | **PASS** | `just-updated`, `just-unflagged`, `img-fade-in`, `skeleton-pop`, `batch-processed`, `box-enter`, `settling`: zero runtime/CSS rules; only `style.css:1090` comment, the Phase-5 «must not animate» test and docs mention them. `js/main.js`/`js/canvas.js` contain none (release test parametrised over all six). |
| **C2** required reduced-motion / save / trash hooks kept | **PASS** | `prefersReducedMotion` remains: `main.js:85,7725,10382`, `drag-trash.js:734`, `view-transition.js:54`, `motion.js`. Save (`markSavedWithPulse`, `#saveIndicator`) and trash (`drag-trash.js`) files are not in the diff. |
| **C3** dead-class removal did not change DOM/selection/list/trash | **PASS** | 501 rows render; real mouse draw: `#boxes .box 0 → 1`, no `settling`/`box-enter`, zero exceptions. e2e drag/drop/undo 8/9 (only the pre-existing touch scenario fails); keyboard Delete → badge 2→3 + toast + undo → 2. |
| **C4** role=switch / focus return / tag transition match owner decision | **PASS** | 5 `[role=switch]` inputs rely on native `checked` (`aria-checked:null`), documented as deferred in both shell motion-spec and shell-spec §9. Focus returns verified (rail Escape → rail button; overlay Escape → toggle). `.tag-chip` has no transition. |
| **C5** legacy aliases kept and documented, or removed and provably unused | **PASS** | All six aliases present in `index.html` and still queried by `main.js` / frozen `drag-trash.js`; `decisions.md` item 4 and the release test document why they stay. |
| **C6** no mass PATCH/STAGE deletion | **PASS** | `check_ui_rules`: `patch_tags 267/267`. `style.css` still contains `[STAGE7:…]` anchors. |
| **D1** DESIGN.md matches the shipped shell | **PASS WITH FINDING** | Measured: toolbar 52 / one row / 3 zones; sidebar 248; rail 52; inspector 300, 260 band, overlay 300 <1100; `#attrBar`+`#tagChipsBar` inside `#inspector`; no bottom bar; solid shell (`backdrop-filter:none`); press `transform:none` + `brightness(.96)`; switch 180 ms `cubic-bezier(.2,0,0,1)`. Wrong: the `#statusBar … top: 0` value (P2-01). |
| **D2** motion-spec matches shell motion | **FAIL (minor)** | Pane 180 ms, rail panel/More 120 ms, switch emphasized no overshoot, per-component reduced motion, no global `0.001ms` override — all verified in CSS/computed styles. But three stale FLIP instructions remain (P2-04). |
| **D3** pack README no longer says «not started» | **PASS** | `README.md` = «implemented in V16.0.0» with commits; `implementation-plan.md` = «Status (2026-11-26): done.»; release test forbids the old phrase. |
| **D4** shell-spec §10 / verification §3 contain no save-only contradiction | **PASS** | Both now say permanent centre items (D19); the release test forbids «save-only» / «save only in center» / «title subtitle hidden». |
| **D5** 1100 boundary unambiguous | **PASS** | `width < 1100px` strict; exactly 1100 measured expanded + 260 column + resizer hidden; 1099 rail + overlay; documented in shell-spec, plan, agent-brief. |
| **D6** title subtitle N/A not turned into a feature | **PASS** | No subtitle element was added (`nextSibling:null` on `#toolbarTitle`); docs say N/A. |
| **D7** 400/420 resolved by an owner decision; frozen code untouched | **PASS** | `decisions.md:258-263` records the decision; `style.css` still `indicatorSaved 400ms`; frozen save CSS not in the diff. |
| **D8** ADR-0021 row/status in sync, no rewrite without a decision | **PASS (note)** | `docs/adr/README.md:27` = `Accepted (V16.0.0, implemented)`; ADR status matches and has an implementation table. Phase 7 row cites the commit message instead of a hash; the «owner approved the wording change» claim is unrecorded (folded into P1-02). |
| **D9** `#statusBar` described as a floating host, not a bottom bar | **PASS WITH FINDING** | It is inside `.c-content`, height 0, `#status` absolute; it is not a bottom bar. The quoted `top: 0` is wrong at shell widths (P2-01). |
| **D10** inventory/manifest match 19 commands and the DOM | **PASS** | Runtime toolbar actions = 19 unique; More = 12 rows at 1024; manifest hash/counts match; `index.html` unchanged. `attrBar` static = 20 buttons + 2 fields, matching the inventory; the 21st runtime button is dynamic (`_installAttrBar`), pre-existing. |
| **E1** version.py V16.0.0, package.json 16.0.0 | **PASS** | `version.py:2`; `package.json` 16.0.0; release test. |
| **E2** exactly one current V16.0.0 entry | **PASS** | `current: true` count = 1; it is the V16.0.0 block. |
| **E3** RU/EN line count and categories match | **PASS** | 30 quoted lines each, 5 category entries each, same positions. |
| **E4** lines cover toolbar/More, rail/panels, inspector/tags, responsive, motion/a11y | **PASS** | All six RU/EN pairs present (`changelog.js:29-52,65-88`). |
| **E5** no emoji / no extra release entry | **PASS** | `emoji 0/0`; one current entry. |
| **F** gates | **FAIL (one gate)** | `611 passed, 3 skipped`; contract+release `125 passed`; ui/design/i18n `18 passed`; ruff OK; mypy `116 errors` (unchanged sources); `check_ui_rules` all deltas 0; `check_i18n` OK; `typecheck:features` exit 0; `test:js 56/56`; **`test:e2e 8/9`**. |
| **G1** widths 1920→860 | **PASS** | §6 matrix; exact grid values; 19 actions; one row; page scroll 0 at all 11 widths. |
| **G2** light/dark, RU/EN, reduced motion/transparency/contrast | **PASS WITH FINDING** | Dark/light surfaces solid; EN rail labels «Home/Projects/Upload/Images/Expand sidebar»; `lang` follows; reduced motion: workspace `0s`, panel `none`, save `none`, no global kill switch; `prefers-contrast: more` light `--separator: rgba(0,0,0,0.28)`; transparency: no `backdrop-filter`. **Known P6-P2-04:** reduced-motion lid transition is still `0.18s` with `is-lid-open` (deferred). |
| **G3** one toolbar row, no page scroll, no clipped labels | **PASS** | `toolbarH 52`, `rows 1`, `pageScroll 0`, `toolbarScroll 0`, clipping scan `[]` in RU and EN; centre offset 0 at 980–1920 and −11.1 at 860 RU (documented tolerance). |
| **G4** rail panels, inspector overlay, More, tags, tour, save, trash | **PASS** | Rail projects panel 288 px fixed, focus inside, aria-expanded, Escape returns focus; trash click opens Images with `data-instant=1`; overlay 300 px role/aria/scrim/focus/Escape; More 12 rows and Escape returns focus; tour from rail expands to 248, 7 steps, finishes back to rail; attr/tags inside inspector; save 400 ms. |
| **G5** keyboard only: Tab/arrow/Escape/focus return; traps only sheets/overlay | **PASS** | Tab order traverses rail → content → toolbar → wrap with no trap (`bodyOverflow visible`, no modal open); overlay trap: 21 HTML focusables, Tab from last («+ Тег») → `inspectorCloseBtn`, Shift+Tab from first → last; empty state = one focusable, cannot escape. Rail/More Escape return focus. |
| **G6** trash drag/undo and keyboard Delete/Shift+Delete | **PASS WITH NOTE** | e2e: drag/drop/undo/magnet/reduced-motion 8/9 pass (the failure is touch, not mouse); my keyboard `Delete` → badge 2→3 + toast + undo → 2. `Shift+Delete` opened the confirm dialog in one run (cancel left badge 2); a repeat run did not show it — permanent flow **NOT VERIFIED** (see §8). |
| **G7** export metadata and ML coordinates regression | **PASS** | `pytest -q tests/ -k "letterbox or export or coordinate or pad"` → `33 passed`. |
| **G8** console clean, no failed requests | **PASS** | Load + widths + panels + overlay + More + draw + tour: `exceptions 0`, `console.error 0`, `Network.loadingFailed 0`, HTTP ≥400 `0`. |
| **H1** perf-m4 on isolated 500-row instance | **PASS** | Reproduced §8 numbers exactly: idle p50 17.8 / p95 18.7 / max 19.0; scroll 18.3–18.4; drag 4× 18.2; 0 frames >33.4. |
| **H2** pane, rail panel, inspector, More, drag | **PASS** | All five measured at 4× / 1280–1024; see §7. |
| **H3** p95 ≤16.7 / max ≤33.4 / 0 >33.4 or environment floor | **PASS WITH EXCEPTION** | Session floor 17.8 ms. Rail panel/More/drag at floor; pane 35.2/35.9 and inspector 26.3/35.2 with 2–8 frames >33.4. Pane is documented; inspector is not (P2-05). |
| **H4** no regression against Phase 0/5/6 | **PASS (unattributed)** | Same floor and same pane cost as Phase 6; Phase 7 touches no measured path (no CSS/grid change). Long 70–367 ms single-frame stalls appeared in idle/More too → session/OS noise, as the executor reported. |
| **I1** README commands/results match my run | **PASS WITH FINDINGS** | 611/3, 125, 18, ruff, 116 mypy, check scripts, tsc, 56 JS, 8/9 e2e, perf-m4 all match. Mismatches: P1-01, P2-02, P2-05. |
| **I2** screenshots match claimed widths/themes/locales | **PASS** | 11 PNGs: 1920×1080 (light/dark RU), 1440×900 (light/dark RU), 1280×900 (light RU, dark RU, dark EN), 1024×768 (rail, overlays, reduced panel). Opened 1280-dark-en, 1024-light-rail, 1024-light-inspector-overlay: content matches. |
| **I3** no staged PNG / `ui-*.html` | **PASS** | `git status --short` shows only `??` evidence; nothing staged. |
| **I4** no «release ready» claim while NOT VERIFIED | **FAIL** | §9 says «every gate is green» and «ready for chore(…)» with a red e2e gate and an OPEN P1-class item (P1-01/P1-02). |

---

## 4. Debt register reconciliation

| Source | Register status | Independent result |
|---|---|---|
| F-01 title | DEFERRED (owner) | Agree — still static `Dataset Builder`, truncates (569/439 px ellipsis), no subtitle. |
| F-02 status bar | **FIXED** | **Wrong** — computed `top: 86px` at 1024–1920; `top:0` only inside `@media (max-width:720px)`. → P2-01 |
| F-03 toolbar role | FIXED | Agree — `header.c-toolbar[role="toolbar"]` at `index.html:132`, zones `role=group`. |
| F-04 hairline <3:1 | ACCEPTED | Agree — decorative; `prefers-contrast: more` → light `rgba(0,0,0,0.28)`. |
| F-05 tour resize TypeError | OPEN | Agree, pre-existing; not triggered in normal flow. |
| F-06 overlap ≤1180 | FIXED | Agree — no zone overlap at any width, page scroll 0. |
| F-07 EN legacy labels | FIXED | Agree — rail labels EN, no unnamed icon buttons. |
| F-08 coverage gaps | FIXED (partially) | Agree — see P6-P2-10 deferred. |
| F-09 pack «not started» | FIXED | Agree. |
| P2 Phase 2 01–05 | FIXED | Agree (tests green; `aria-checked` state, mojibake, inline inset, round-trip test). |
| P3-P2-01/02/03 | ACCEPTED | Agree, reasons stated. |
| P3-P2-04 lang | FIXED | Agree — `lang` follows `setLang`. |
| P3-P2-05 rail outside | **FIXED** | **Wrong** — rail-background pointerdown still leaves the panel open. → P2-03 |
| P4-P1-02 canvas | ACCEPTED (owner) | Behaviour confirmed (inner scroll 159 px at 1100, 0 page scroll); owner decision not recorded → P1-02 |
| P4-P2-05/06, 07 | DEFERRED | Not re-audited; registered. |
| P4-P2-08/09 | ACCEPTED | Agree, documented divergence. |
| P5-P2-01 pane perf | ACCEPTED | Agree — 35.2/35.9 at 17.8 floor; structural grid cost. |
| P5-P2-02/03 | DEFERRED | Not re-audited. |
| P5-P2-04 focus ring | DEFERRED (owner) | Confirmed 2 px `rgba(10,132,255,0.5)`; below 3:1 target, as stated. |
| P5-P2-05 400/420 | FIXED (owner) | Agree — docs 400 ms, CSS 400 ms, decision recorded. |
| P5-P2-06 dead hooks | FIXED | Agree — grep/CSS/test all clean; draw still works. |
| P5-P2-07 role=switch | DEFERRED (owner) | Agree — 5 switches, native `checked`, no `aria-checked`; documented. |
| P5-P2-08 tag transition | FIXED (already) | Agree — no `.tag-chip` transition. |
| P5-P2-09 changelog | FIXED | Agree — V16.0.0 RU/EN. |
| P5-P2-10 Lighthouse note | ACCEPTED | Not re-run; tooling-only. |
| P6-P2-01 pre-paint | DEFERRED | Agree — `index.html:2` hardcodes expanded; not re-measured. |
| P6-P2-02 tour spotlight | OPEN | Agree — open, pre-existing (not re-measured this pass). |
| P6-P2-03 ghost park | DEFERRED (frozen) | Agree — `drag-trash.js` untouched. |
| P6-P2-04 reduced lid | DEFERRED | Agree — reduced-motion lid still `0.18s` with `is-lid-open`. |
| P6-P2-05 860 centre | **NOT REPRODUCED** | **Wrong** in RU: −11.1 px at 860 (EN 0). → P2-02 |
| P6-P2-06 docs | FIXED | Agree for the four shell docs (test green); one motion-spec FLIP residue remains → P2-04. |
| P6-P2-07 F-01 | DEFERRED (owner) | Agree. |
| P6-P2-08 changelog | FIXED | Agree. |
| P6-P2-09 evidence accuracy | FIXED (by replacement) | Acceptable (history kept, new file measured); old README still contains the old numbers by design. |
| P6-P2-10 coverage | DEFERRED | Agree — storage-resize/pre-paint behavioural tests still absent. |
| P7-01 touch e2e | OPEN (pre-existing) | **Confirmed pre-existing** — see §6; but the owner decision is unrecorded → P1-02. |
| P7-02 canvas scroll | ACCEPTED (owner) | Behaviour confirmed; decision unrecorded → P1-02. |
| P7-03 synthetic pointer | NOT A FINDING | Agree (no reproduction in real input). |
| P7-04 tour resize | OPEN | Agree, pre-existing F-05. |

**No finding from Phase 1–6 is missing from the register.** The problem is
status honesty on three rows and the decision record, not completeness.

---

## 5. Docs/changelog/ADR reconciliation

- **DESIGN.md** matches the measured shell (D1): 52/248/52/300/260/overlay,
  attr+tags inside inspector, no bottom bar, solid chrome, press tint, switch
  180 ms emphasized. **One wrong value:** `#statusBar … top: 0` (computed 86 px;
  P2-01).
- **docs/design/motion-spec.md** matches tokens and behaviour (180/120,
  emphasized, per-component reduced, no global kill switch) but still instructs
  FLIP for list rows in §5/§7 (P2-04).
- **shell-spec / verification / implementation-plan / agent-brief:** strict
  `<1100`, 1180/1181 overflow, permanent centre (D19), 400 ms, subtitle N/A,
  overlay width, width table — all consistent with measurement. Release test
  forbids the old phrases and passes.
- **Pack README** reports implemented V16.0.0 with commits (D3).
- **ADR-0021:** status and `docs/adr/README.md` row are synchronized
  («Accepted (V16.0.0, implemented)»). The implementation table's Phase 7 row
  cites the commit subject instead of a hash; the «owner approved the wording
  change» claim has no artifact (folded into P1-02).
- **Changelog/version:** V16.0.0, package 16.0.0, exactly one `current:true`,
  RU/EN 30/30 lines and 5 categories, all six required topics, no emoji, one new
  entry.
- **Inventory/manifest:** unchanged, hash matches, toolbar 19 verified at
  runtime.

---

## 6. Browser/e2e

### Width matrix (CDP `Emulation.setDeviceMetricsOverride`, RU, stored state expanded/inspector open/300, settled 500 ms)

| Width | Mode | Grid (sidebar/rail/content/inspector) | Inspector | Resizer | Page scroll | Rows | Actions | More | Centre offset |
|---|---|---|---|---|---|---|---|---|---|
| 1920 | expanded | 248 / 0 / 1372 / 300 | 300 | block | 0 | 1 | 19 | yes | 0 |
| 1440 | expanded | 248 / 0 / 892 / 300 | 300 | block | 0 | 1 | 19 | yes | 0 |
| 1280 | expanded | 248 / 0 / 732 / 300 | 300 | block | 0 | 1 | 19 | yes | 0 |
| 1279 | expanded | 248 / 0 / 771 / 260 | 260 | none | 0 | 1 | 19 | yes | 0 |
| 1180 | expanded | 248 / 0 / 672 / 260 | 260 | none | 0 | 1 | 19 | yes | 0 (optional in More) |
| 1101 | expanded | 248 / 0 / 593 / 260 | 260 | none | 0 | 1 | 19 | yes | 0 |
| 1100 | expanded | 248 / 0 / 592 / 260 | 260 | none | 0 | 1 | 19 | yes | 0 |
| 1099 | rail | 0 / 52 / 1047 / 0 | overlay | none | 0 | 1 | 19 | yes | 0 |
| 1024 | rail | 0 / 52 / 972 / 0 | overlay | none | 0 | 1 | 19 | yes | 0 |
| 980 | rail | 0 / 52 / 928 / 0 | overlay | none | 0 | 1 | 19 | yes | 0 |
| 860 | rail | 0 / 52 / 808 / 0 | overlay | none | 0 | 1 | 19 | yes | **−11.1 (RU) / 0 (EN)** |

Toolbar height 52, one band, zone overlap false, clipping `[]`, `toolbar.scrollWidth == clientWidth`.
`#attrBar` and `#tagChipsBar` are inside `#inspector` at every width.

### Behaviour

- **Rail panel (1024):** projects panel `role=dialog`, `aria-modal=false`,
  `position=fixed`, 288 px wide, top 84 / bottom 215, focus inside, trigger
  `aria-expanded=true`; Escape → `data-rail-panel=none`, focus back to the rail
  button.
- **Trash click in rail:** Images panel + `data-instant=1` + `#imagesSection`
  `display:flex` within 120 ms.
- **Inspector overlay (1099):** 300 px, `role=dialog`, `aria-modal=true`, scrim
  block, focus `inspectorCloseBtn`, grid unchanged `0 52 1047 0`; Escape →
  overlay 0, scrim none, focus `inspectorToggleBtn`. Trap: 21 focusables, wrap
  both directions; empty state = 1 focusable, cannot escape.
- **More (1024):** 12 rows, `aria-expanded=true`; Escape → hidden,
  `aria-expanded=false`, focus `toolbarMoreBtn`.
- **Tour from rail (1024):** expands sidebar to 248, 7 dots, «Завершить» ends,
  returns to rail (sidebar 0), zero exceptions.
- **Heading title:** long RU title 569 px inside 439 px → `text-overflow:
  ellipsis`, no sibling subtitle.
- **Console/network:** 0 exceptions, 0 console errors, 0 failed requests, 0
  HTTP ≥400 across load + all widths + panels + overlay + draw + tour.
- **e2e (`npm run test:e2e`):** `8/9`, only `P1-8 touch survives the 220ms hold`
  fails (`touch delete=false`). **Pre-existing verified:** the scenario was
  re-run with `js/main.js` and `js/canvas.js` from `45e0aea` served through CDP
  request interception (no repo write) → `deleted:false`, `badge:"2"`. The
  failure is not introduced by Phase 7.
- **Screenshots (this audit):** `1280-light-ru.png`, `1280-dark-ru.png`,
  `1440-light-ru.png`, `1024-light-rail-panel.png`,
  `1024-light-inspector-overlay.png`, `1024-dark-inspector-overlay.png`,
  `1024-light-en.png`, `860-light-ru.png` (same folder).

---

## 7. Perf

`node tests/e2e/perf-m4.mjs` (isolated 501-row instance, 1280×1024, session floor
17.8 ms — not 16.7):

```text
idle      p50 17.8  p95 18.7  max 19.0  n=119
scroll #1 p50 17.8  p95 18.4  max 18.7  >33.4 0  n=240
scroll #2 p50 17.8  p95 18.3  max 18.6  >33.4 0  n=240
scroll #3 p50 17.7  p95 18.3  max 19.0  >33.4 0  n=240
drag 4x   p50 17.8  p95 18.2  max 18.6  >33.4 0  n=94
```

Shell paths (rAF deltas, CPU throttle 4×, same instance):

| Scenario | p50 | p95 | max | >33.4 | n | Assessment |
|---|---|---|---|---|---|---|
| idle 4× | 17.7 | 18.3 | 26.4 | 0 | 51 | floor |
| pane close | 17.6 | **35.2** | 367.7 | 4 | 71 | accepted pane cost + one OS stall |
| pane open | 17.7 | **35.9** | 69.6 | 18 | 140 | accepted pane cost |
| rail panel open | 17.6 | 18.0 | 21.9 | 0 | 46 | PASS |
| rail panel Esc | 17.6 | 18.3 | 18.6 | 0 | 91 | PASS |
| inspector close | 17.7 | **26.3** | 228.5 | 2 | 45 | 2-frame grid cost; not registered |
| inspector open | 17.7 | **35.2** | 35.8 | 8 | 103 | 2-frame grid cost; not registered |
| More open | 17.7 | 32.6 | 193.5 | 1 | 34 | p95 near 2 frames + one stall |
| More Esc | 17.7 | 18.6 | 157.7 | 1 | 36 | one stall |

The executor's table (`README.md:344-345`: inspector 35.4/34.7 with 3–4 frames
>33.4) reproduces in kind. **P2-05:** only the pane is documented as the accepted
grid-column exception; the inspector path has the same cost and
`verification.md:189-194` explicitly says the inspector stays at 16.7–16.8.
No Phase 7 code touches a measured path, so this is a documentation gap, not an
attributable regression.

---

## 8. Не проверено и почему

| Not verified | Why |
|---|---|
| Real screen reader (NVDA/JAWS) | No SR in this environment; DOM/ARIA/focus only. |
| Firefox / Safari / pywebview desktop build | Platform of record is Chrome 158. |
| MySQL / team mode / RBAC | Isolated `DB_ENGINE=sqlite`; `.env` MySQL not opened. |
| Real `data/dataset.db` | Not opened; used `%TEMP%\pdb-audit7` copy (501 live rows). |
| `Shift+Delete` permanent deletion end-to-end | Confirmed dialog + cancel once (badge unchanged); a repeat run did not surface the dialog, and no permanent deletion was executed. |
| Functional execution of all 19 commands | Presence/reachability only; handlers unchanged and audited in Phases 1–5. |
| Pre-paint flash <1100 (P6-P2-01) | Deferred; not re-measured. |
| Tour step-1 spotlight alignment (P6-P2-02) | Deferred; Phase 6 measured Δ69 px; not re-measured. |
| P5-P2-02/03, P4-P2-05/06/07 | Deferred in the register; outside the Phase 7 diff. |
| Lighthouse agentic/SEO/contrast recalculation | Not re-run; no colour/DOM change in Phase 7. |
| `mypy-baseline filter` | Binary not installed; compared 116 errors and verified Python sources unchanged. |
| Pointer drag at 1920/1440 | Drag exercised at 1280 (e2e) and 1024 rail. |
| Inspector perf on a 16.7 ms floor | This session's floor is 17.8 ms; absolute 16.7 is unreachable here. |

---

## 9. Принятые/отложенные долги

**Accepted (as recorded):** P5-P2-01 pane grid cost; F-04 hairline; P3-P2-01/02/03;
P4-P2-08/09; P5-P2-10 Lighthouse note; P7-02 canvas inner scroll (needs a
written decision — P1-02).

**Deferred:** F-01/P6-P2-07 project title; P6-P2-01 pre-paint; P6-P2-02 tour
spotlight; P6-P2-03 ghost park (frozen); P6-P2-04 reduced lid; P6-P2-10
behavioural coverage; P5-P2-02 close animations; P5-P2-03 legacy modal focus;
P5-P2-04 focus-ring alpha; P5-P2-07 `aria-checked`.

**Open (pre-existing):** F-05/P7-04 tour resize TypeError; P7-01 touch drag e2e;
plus the new documentation findings P2-01…P2-05.

---

## 10. Финальная рекомендация

The Phase 7 **code** is safe for V16.0.0: the scope is clean, `main.js` shrank,
the dead animation hooks are gone without changing lists/selection/drawing/trash,
the 19 commands, frozen save/trash and golden contracts are intact, the width
table and overlay boundary are exact, RU/EN + light/dark + reduced motion render
without clipping, the console is clean, and every Python/TS/JS gate except the
already-red pre-existing e2e scenario is green.

The Phase 7 **record** is not release-grade yet. Before tagging V16.0.0:

1. **P1-01** — replace «every gate is green» with the real 8/9 result and the
   P7-01 reference; do not claim phase completion on a red gate.
2. **P1-02** — record the owner decision for P7-01 (and the P4-P1-02 / ADR
   wording acceptances) in `decisions.md` or an ADR; otherwise keep them open.
3. **P2-01…P2-05** — correct the F-02 / P3-P2-05 / P6-P2-05 statuses, fix
   `DESIGN.md` `top: 0`, remove the stale FLIP bullets, and register the
   inspector grid cost in `verification.md`.

With those documentation/decision fixes (no product code required), V16.0.0
shell is release-ready. **Do not start Phase 8.**

**Verdict: PASS WITH FINDINGS (P0 = 0, P1 = 2, P2 = 5).**
**V16.0.0 release readiness: no as-is; yes after P1-01/P1-02 (docs/decisions only).**

---

## 11. Fix pass — 2026-11-26 (stopped)

Scope: attempt to fix the two P1 findings of §2. **No code, test, doc, i18n or
changelog file was changed; no commit was made.** The pass stopped on the
brief's own guards (`baseline-гейты красные до изменений` and `фикс требует …
owner decision`).

| ID | Status | Why | Evidence |
|---|---|---|---|
| **P1-01** | **DEFERRED (blocked)** | Reproduced again: the README still says «every gate is green» (line 383) while line 231 says 8/9 and line 138 records P7-01 as OPEN. The fix is a docs-only correction, but the pass cannot start: `npm run test:e2e` is **red at baseline** (8/9), and the brief orders a stop when baseline gates are red before changes. The corrected release record also has to name the owner's decision on P7-01, which is P1-02. | `README.md:138,231,383,384`; fresh run below. |
| **P1-02** | **DEFERRED (owner decision)** | Requires an owner decision: P7-01 acceptance, the P4-P1-02 reclassification and the ADR-0021 wording. Per the brief, no decision was invented and no `decisions.md`/ADR entry was written. | `decisions.md:257-278` still has five items (400 ms, D13, F-01, aliases, P2 classification), none of them P7-01/P4-P1-02; `ADR-0020` §4 still expects touch 9/9. |
| P2-01…P2-05 | **DEFERRED (no «fix now»)** | The brief allows P2 only with an explicit owner «fix now»; none was given. | §2 unchanged. |

**Baseline gates before any change (fresh):**

```text
pytest -q -m "not slow and not ml"                     611 passed, 3 skipped (76.23s)
pytest -q shell_contract + release_contract +
          ui_rules + design_tokens + i18n_contract      143 passed (7.91s)
ruff check .                                            All checks passed!
mypy app.py services/ routers/ --ignore-missing-imports 116 errors (unchanged baseline)
scripts/check_ui_rules.py                               all deltas 0; OK
scripts/check_i18n.py                                   OK, baseline 0
npm run typecheck:features                              exit 0
npm run test:js                                         56 pass, 0 fail
npm run test:e2e                                        8/9 — FAIL P1-8 touch (STOP)
```

**Stop condition reached:** `npm run test:e2e` exits 1 at `312b3bf` with the
pre-existing P7-01 touch failure (`touch delete=false`, badge unchanged).
Nothing was fixed on top of a red baseline gate, and no owner decision was
fabricated. To resume the pass, the owner must either record a decision for
P7-01 (accept/fix) and authorise the docs-only correction of the release
record, or authorise the correction while P7-01 stays open.

### 2026-11-26 — authorised follow-up (P7-01 + P4-P1-02)

These rows supersede the stopped-pass table above for P1-01/P1-02.

| ID | Status | Change | Evidence |
|---|---|---|---|
| **P7-01** | **FIXED (test-only)** | Root cause: on touch the row actions are always visible (`style.css:3994-3999`, `hover:none`); the e2e point `row.left + min(120, width/2)` = 118.5 lands on `BUTTON.img-action.img-rename` (cluster 117–209 in the 197px row), and `drag-trash.js:708` rightly ignores buttons. The fix is confined to `tests/e2e/drag-trash.mjs`: the touch scenario starts on the row thumbnail; the product and frozen `drag-trash.js` are untouched. | Diagnosis: same point headless and headed → `pointerdown` on `img-rename`, `is-dragging=false`, `batch_delete=0`; `row.left+70` → `DIV.img-row`, drag starts, delete + undo. After fix: `npm run test:e2e` **9/9**, `P1-8 touch delete=true`. |
| **P4-P1-02** | **ACCEPTED (owner decision)** | The owner accepted the inner horizontal scroll for V16.0.0 (ADR-0019 single-scroller model) and asked for a follow-up auto-fit task. Decision recorded in `docs/design/apple-pro-shell/decisions.md` (2026-11-26); implementation brief in `docs/design/apple-pro-shell/backlog/2026-11-26-canvas-autofit.md`. No code changed. | `decisions.md` new section; backlog spec with measured 158px@1100 / 18px@1280, mapping details (`toNormalized` divides by `zoom`), acceptance criteria and test plan. |
| **P1-01** | **FIXED (docs-only, `16ddb4d`)** | Phase 7 README §2.5/§6/§9 corrected: P7-01 is FIXED in `79e1dda` with e2e 9/9; P4-P1-02 is accepted with links to `decisions.md`/the backlog; the blanket «remaining items are P2 debt» is removed; the unrecorded «owner approved the wording change» phrase is removed. ADR-0021 now says overlay below 1100px (strict) and its Phase 7 table cites `312b3bf`/`79e1dda`. | `README.md` P7-01/P7-02/§6/§9; `docs/adr/0021-apple-pro-shell.md`; `16ddb4d`; `pytest test_shell_contract + release_contract + i18n_contract` → 129 passed. |
| **P1-02** | **FIXED** | P7-01 is fixed as a test-only geometry correction (`79e1dda`, e2e 9/9); P4-P1-02 is an owner-accepted limitation with its decision in `decisions.md` and an auto-fit brief in the backlog; the unrecorded ADR wording claim was removed instead of invented. No «owner accepted» assertion remains without a record. | `79e1dda`; `decisions.md` 2026-11-26 section; backlog spec; `16ddb4d`. |
| P2-01…P2-05 | unchanged | No «fix now» given. | §2 unchanged. |

**After-fix gates (2026-11-26):**

```text
pytest -q -m "not slow and not ml"                     611 passed, 3 skipped
shell_contract + release_contract + ui/design/i18n     143 passed
ruff check .                                            All checks passed!
scripts/check_ui_rules.py                               all deltas 0; OK
scripts/check_i18n.py                                   OK, baseline 0
npm run typecheck:features                              exit 0
npm run test:js                                         56 pass, 0 fail
npm run test:e2e                                        9/9
```

Committed: `79e1dda` (test + `decisions.md` + backlog spec) and `16ddb4d`
(Phase 7 README + ADR-0021) (AUDIT.md and PNGs are not committed).

---

### Audit evidence files (this folder)

`1280-light-ru.png`, `1280-dark-ru.png`, `1440-light-ru.png`,
`1024-light-rail-panel.png`, `1024-light-inspector-overlay.png`,
`1024-dark-inspector-overlay.png`, `1024-light-en.png`, `860-light-ru.png`.

Raw measurements are outside the repo in `%TEMP%\pdb-audit7-tools`
(`browser7.json`, `browser7b.txt`, `perf7.txt`, `touch-baseline.mjs`,
`w860.mjs`, `trap10.mjs`). No file outside this folder was created or modified.
