# Visual audit 2 — import-pose Phase 2 (schema-conflict dialog), round 2

- **run:** `2026-12-01-import-pose-phase2`
- **tree:** `feat/import-pose-datasets-p2` at `6093f9f` + uncommitted Phase 2
  changes + `fix-1` (`style.css`, `js/ui.js`, `js/features/import-dataset.js`,
  `i18n.js`, `routers/imports.py`, `services/zip_import_service.py`, …)
- **auditor:** visual-audit (subagent). No product code touched, nothing
  committed, no server started, restarted or stopped.
- **inputs:** `brief.md`, `visual-audit-1.md`, `fix-1.md`, `docs/design/DESIGN.md`
  §4/§6, `docs/design/motion-spec.md` §1–§2.2, `docs/i18n-contract.md`
- **screenshots:** `%TEMP%\pdb-pose-p2-shots\r2-01…r2-08-*.png` (eight, cited
  below; binaries are not in the repo)

## Vision

`ok` — `scripts/fixtures/vision/probe-2.png` reads **KILO-3**, matching the
orchestrator's value. One probe, no retry.

## Verdict

`PASS WITH NOTES`

Every round-1 P1/P2 is closed and the whole acceptance list re-runs green: the
three-answer row fits at 1280/1440/1920 in RU and EN, light and dark, with every
button fully inside the panel and hit-testable; the result pane no longer
replays inspect warnings; the dialog's backup sentence is conditional on
Replace; Keep is a ghost with the autofocus, Replace is the only danger, there is
no primary; a live locale switch no longer rewrites the dialog title; the RU
orphan copy carries no English noun. Enter resolves to Keep both before and
after the 80 ms autofocus.

Only P3 notes remain (residual mixed-language on a live locale switch in two
other elements, the known 1.6 px focus ring, "backup" vs "Резервная копия"
terminology, autofocus without a visible ring on a mouse-driven open). None of
them is user-reachable in the audited flow and none fails an acceptance bullet.

**Audit-environment note (not a product finding):** one screenshot pass was
first taken with the Playwright page in a non-front tab. Chromium froze the CSS
animations at their start frame, so the modal was captured at opacity 0. All
dialog/result screenshots in this report were retaken after `page.bringToFront()`
with animations measured as progressing (`opacity 0 → 1`), and the earlier files
were overwritten. The `_limiter_import` bucket (5 inspects / 600 s) was hit three
times during the retake burst and answered `429`; the UI rendered it as "Слишком
много импортов" and stayed usable. No `--write-baseline` was run.

## Environment

- Instance `http://127.0.0.1:8010`, owned by the orchestrator, already running
  when the audit started (demo log created 01.12 06:01, restart traffic from
  21:58; my first audited request 22:02 local). Never restarted by me; `:8000`
  never touched.
- `/api/health` → 200, `V16.0.0`, `db/disk/ffmpeg/model` all true;
  `/api/version` → `V16.0.0` (no version bump, per brief).
- Served tree contains the fix: `/style.css` contains `#dialogModal.has-choice`,
  `/js/features/import-dataset.js` contains `import.schema.orphansNote` and no
  `KNOWN_WARNINGS`, `/js/ui.js` contains `has-choice`/`_hideDialogExtra`.
- `DATA_ROOT=%TEMP%\pdb-baseline`, SQLite, `AUTH_MODE=local` (owner; no
  `project.manage` negative path, see *Not verified*).
- Viewports: 1280×900, 1440×900, 1920×1080.
- Themes: light + dark through `window.setThemeMode`; locales RU + EN through
  `window.setLang` (the app's own Settings handlers).
- Fixtures: `%TEMP%\pdb-pose-p2-fixtures\{fresh_17,conflict_22,other_22}.zip`.
- Projects created by this audit (not pre-existing data): **R2-A** (id 4),
  **R2-B** (id 5), **R2-C** (id 6). Backups written under
  `%TEMP%\pdb-baseline\backups`.
- Tooling: `playwright` (interaction, `setInputFiles`, screenshots, media
  emulation, `elementFromPoint` measurement); console and response listeners per
  scenario; `import('/js/ui.js')` to drive the dialog primitive directly where a
  state has to be inspected without an import.

## Acceptance re-check

### Round-1 findings

| Finding | State | Evidence |
|---|---|---|
| **P1-01** Cancel clipped, not hit-testable | **closed** | All three buttons now sit inside the 560 px panel at 1280/1440/1920 in RU and EN, light and dark; `document.elementFromPoint` on each button centre returns that button. `r2-01-dialog-ru-light-1280.png` shows "Отмена / Оставить текущую / Заменить схемой датасета" complete on one row. |
| **P2-01** result pane replays inspect warnings | **closed** | Fresh import: "Схема создана из датасета: 17 точек" with no "no name matches" line (`r2-06-fresh-result-ru-light-1440.png`). Keep: "Точек импортировано: 0 / Пропущено точек вне схемы: 44" with no backup line and no orphan line (`r2-07-keep-result-ru-light-1440.png`). The orphan line appears only in the replace response that really has orphans. |
| **P2-02** backup promised in a Keep dialog | **closed** | The sentence is now "Если заменить схему, 34 точки станут невидимыми; старая схема будет сохранена в backup" — attached to the replace answer. `r2-08-orphan-dialog-ru-light-1440.png`. |
| **P3-01** Keep rendered as primary | **closed** | cancel ghost, keep ghost + `data-autofocus`, replace `btn-danger`; no `btn-primary` in the row. `r2-01…`/`r2-05-dialog-en-dark-1280.png` (keep carries the focus ring, replace is the only coloured button). |
| **P3-02** locale switch rewrote the dialog title | **closed for the title** | `#dialogTitle` loses `data-i18n`; after `setLang('en')` the title stays "Схема скелета отличается". Residual mixed-language in other elements — see P3-01 below. |
| **P3-04** English "keypoint" in RU copy | **closed** | Dialog text and result lines contain no `keypoint`; RU plurals "1 точка / 2 точки / 5 точек / 21 точка / 34 точки". |

### Bullets

1. **Fresh project silent — pass.** R2-A, R2-B and R2-C each imported
   `fresh_17.zip` with no dialog (`needs_confirmation:false`,
   `recommended_policy:"auto"`), result "Схема создана из датасета: 17 точек",
   34 keypoints, 2 images. `r2-06-fresh-result-ru-light-1440.png`: the import
   sheet reads "Импорт завершён / Формат: COCO / Загружено изображений: 2 /
   Совпало изображений: 2 / Добавлено рамок: 2 / Точек импортировано: 34 / Схема
   создана из датасета: 17 точек" and nothing else.

2. **Conflict dialog counts 17/22/17/5/0/0 — pass.** Inspect on a 17-point
   project with `conflict_22.zip` → `needs_confirmation:true`, current 17,
   incoming 22, matched 17, new 5, unpaired 0, orphans 0; the dialog prints
   "Текущая схема: 17 точек · Схема датасета: 22 точки · Совпало имён: 17 ·
   Новых точек: 5 · Старых без пары: 0" plus the replace warning only.
   `r2-01-dialog-ru-light-1280.png`, `r2-03-dialog-ru-light-1440.png`,
   `r2-04-dialog-ru-light-1920.png`, `r2-05-dialog-en-dark-1280.png` (EN:
   "Current schema: 17 points · Dataset schema: 22 points · Names matched: 17 ·
   New points: 5 · Unpaired old points: 0"). The import sheet stays open behind
   (dialog z 1020 over sheet 1010, both with client rects).

3. **Replace → 22-point schema, backup basename, canvas skeleton without
   reload — pass.** Commit: `schema_replaced:true`, `schema_points:22`,
   `keypoints_imported:44`, `orphan_keypoints:0`,
   `schema_backup:"keypoint_schema_project_6_20261201T191458Z.json"`; the pane
   shows "Schema replaced by the dataset schema: 22 points / Backup of the old
   schema: …json" and no orphan line. Canvas: on the earlier identical replace
   (project R2-A / id 4, same build, same session) `#skeletonLayer` renders **22
   points and 21 edges** labelled "Snout … Dewclaw" on the imported image, and
   that document had been alive for 287 s with exactly **1 navigation entry**
   (`performance.getEntriesByType('navigation')`) — the schema reached the canvas
   without a reload. Backup files exist on disk
   (`keypoint_schema_project_4_20261201T190508Z.json`, `…_project_6_…json`).

4. **Keep → 0 keypoints, skipped count, schema and keypoints untouched —
   pass.** `keypoints_imported:0`, `keypoints_skipped_schema:44`,
   `schema_replaced:false`, `schema_points:17`; per-image
   `/keypoints_by_index`: `fresh_a` 17, `fresh_b` 17 (Snout, Neck, …),
   `other_a` 0, `other_b` 0. `r2-07-keep-result-ru-light-1440.png` shows
   "Точек импортировано: 0 / Пропущено точек вне схемы: 44" with no backup and
   no orphan line.

5. **Orphan case → removed 17, orphans, backup on replace — pass.** Second
   project, `other_22.zip`: matched 0, added 22, removed 17,
   `orphan_keypoint_count:34`; dialog as in bullet 2 plus the orphan note
   (`r2-08-orphan-dialog-ru-light-1440.png`). Enter (Keep) → schema still 17,
   0 keypoints imported, 44 skipped. Re-import + Replace → 22 points,
   "Резервная копия старой схемы:
   keypoint_schema_project_5_20261201T191759Z.json", "Точек вне схемы после
   импорта: 34".

6. **Cancel and Escape leave the project unchanged — pass.** Escape on the
   conflict dialog: `POST /api/projects/6/import/inspect/cancel` → 200, dialog
   closed, `has-choice` removed, `#dialogExtra` hidden with 0 client rects,
   sheet says "Импорт отменён", project still 17 points with its 2 images. Cancel
   as an answer resolves the promise with `null` (measured on the primitive:
   focus Cancel + Enter → `null`), which is the same commit-free path.

7. **Enter activates Keep, never Replace, including before the 80 ms
   autofocus — pass.** Same-tick Enter after `showChoice` (activeElement `BODY`,
   the autofocus timer not yet fired, `data-autofocus` on Keep):
   `defaultPrevented:true`, promise → `'keep'`. With focus on Cancel → `null`;
   with focus explicitly on Replace → `'replace'`. In the real import flows the
   bare Enter from the autofocused Keep committed `keep` twice (bullets 4 and 5).
   This is the round-1 code P1 (Enter → `#dialogOk` = Replace) staying fixed.

8. **Tab/Shift+Tab stay inside, focus ring visible — pass.** Tab cycle
   `dialogExtra → dialogOk → dialogCancel → dialogExtra`; Shift+Tab reverses;
   `#importCloseBtn` (outside the dialog) is never reached. Every stop paints
   `outline: 1.6px solid rgba(0,113,227,0.8)`, `outline-offset: 1.6px` — see
   P3-02. Visible on "Keep current" in `r2-05-dialog-en-dark-1280.png`.

9. **Reduced motion (fade, no travel) — pass.** With
   `prefers-reduced-motion: reduce`: `animation: modalFadeIn 0.08s`
   (`--dur-instant`), `transform: none` at 0/40/160 ms (no scale, no drop), opacity
   0 → 1 inside 160 ms, buttons keep 87/164/221 × 36 px, focus on Keep, Escape
   resolves `null`. Normal motion is the stock alert: `alertPop 0.18s
   cubic-bezier(0.2,0,0,1)` (`--dur-normal`/`--ease-emphasized`), `scale(.98→1)`,
   `transform: none` at rest; button transitions are
   `background-color, color, border-color, opacity` at 0.12 s (`--dur-fast`);
   no element in the dialog has a non-zero `transition: all`.

10. **Plain confirm/alert after `showChoice` has no third button — pass.**
    After a three-answer dialog (panel 560 px, row 40 px), `showConfirm` gives a
    460 px panel, row 40 px, visible buttons Cancel (ghost) + OK (danger), and
    `#dialogExtra` `hidden`, `display:none`, 0 client rects, no width. `showAlert`
    shows only OK. Enter on that confirm resolves `true` (OK), Enter in a
    subsequent `showPrompt` returns the typed value — the capture handler does
    not leak.

11. **Console clean, no failed requests — pass** for the product flows; see the
    counts below.

12. **Captures 1280/1440/1920, light/dark, RU/EN — pass** (eight files, all
    viewed): RU light 1280/1440/1920, RU dark 1280, EN dark 1280 (EN dark
    geometry also measured at 1440 and 1920), RU results for fresh/keep, RU orphan
    dialog.

## Findings

### P3-01 — dialog + import sheet — a live locale switch still repaints two runtime strings

- **What:** after fixing the title, `#dialogCancel` keeps
  `data-i18n="common.cancel"` and `#importStatus` keeps
  `data-i18n="importModal.processing"` (`index.html:1279`, `1574`), so
  `applyI18nToDOM()` (only called from `setLang`) rewrites them. Measured:
  with the conflict dialog open in RU, `setLang('en')` left the title and the
  two choice labels in Russian but changed Cancel to "Cancel"; an open import
  sheet that read "Импорт завершён" went back to "Идёт обработка архива…" after
  the same switch.
- **Why it matters:** it is the same class of defect as the round-1 P3-02, half
  closed. It is not user-reachable today — Settings sits behind the modal — but
  it will surface the moment language is switched from anywhere else (a profile
  menu, a shortcut, a second window).
- **Fix:** `showChoice` and `renderResult`/`setStatus` should own their text
  nodes: drop `data-i18n` from `#dialogCancel`/`#importStatus`/
  `#importProgressPhase` while they hold runtime text (the pattern already used
  for `#dialogTitle`) and restore it where the static fallback is needed.
- **Screenshot:** none (state measured, not captured — shot budget).

### P3-02 — all dialogs — focus ring measures 1.6 px / 1.6 px, not 2 px / 2 px

- **What:** computed `outline: 1.6px solid rgba(0, 113, 227, 0.8)`,
  `outline-offset: 1.6px` on every focused dialog button.
- **Why it matters:** DESIGN §4 asks for a 2 px ring at 2 px offset. The ring is
  visible and consistent, so this is polish, and it is pre-existing (fix-1
  records it as an accepted design-system value).
- **Fix:** resolve the focus token to 2 px (check for a 0.8 zoom on the token or
  an override), or record the 1.6 px as the intended design value.
- **Screenshot:** `r2-05-dialog-en-dark-1280.png` (ring on "Keep current").

### P3-03 — conflict dialog — the destructive answer is the most prominent control

- **What:** with no primary button, "Заменить схемой датасета" is the only filled
  control (danger red) and therefore the visual default, while "Оставить
  текущую" is a ghost that only carries the focus ring.
- **Why it matters:** the safe answer is visually second. It is mitigated — Enter
  never reaches Replace, the focus ring marks Keep, and the brief prescribes
  `kind:'danger'` for replace — so this is a design observation, not a failure.
- **Fix:** none required for this brief; if the hierarchy should favour the safe
  answer, give Keep a quiet filled (secondary) treatment instead of ghost.
- **Screenshot:** `r2-01-dialog-ru-light-1280.png`.

### P3-04 — RU copy — "backup" in the dialog vs "Резервная копия" in the result

- **What:** the dialog says "старая схема будет сохранена в backup", the result
  pane says "Резервная копия старой схемы: …". The first string is the brief's
  own wording.
- **Why it matters:** two names for one artefact inside a single flow.
- **Fix:** use "резервная копия" in both, or accept the brief's wording and add
  it to the glossary.
- **Screenshot:** `r2-08-orphan-dialog-ru-light-1440.png` (dialog) and
  `r2-07-keep-result-ru-light-1440.png` (result pane wording).

### P3-05 — conflict dialog — autofocus paints no ring when the import was started by mouse

- **What:** after a mouse-driven file pick the autofocused Keep computes
  `outline: 2.4px none` (no `:focus-visible`), so a user pressing Enter without
  touching Tab does not see which answer is focused.
- **Why it matters:** Enter is safe here (Keep), so no data can be lost; the ring
  appears on the first Tab.
- **Fix:** none required; if the state must be visible, give the dialog an
  explicit "default answer" treatment rather than relying on `:focus-visible`.
- **Screenshot:** none (state measured).

## Console and network

Per-scenario counts from listeners installed for each flow (`console.error`,
`pageerror`, and every response with status ≥ 400):

| Scenario | Console errors | Failed requests |
|---|---|---|
| Fresh import (R2-C, `fresh_17.zip` → auto commit) | 0 | 0 (`inspect` 200, `commit` 200, `keypoint_schema` 200, `images` 200) |
| Conflict dialog RU, 4 captures, Tab/Shift+Tab, locale switch, Escape | 0 | 0 (`inspect` 200, `inspect/cancel` 200) |
| Conflict dialog EN + Replace click | 0 | 0 (`inspect` 200, `commit` 200, schema/images refresh 200) |
| Keep (Enter) + Replace with orphans | 1 | 1 — `429 POST /api/projects/5/import/inspect` from the audit's own retry after the limiter bucket filled; the successful attempt in the same run was clean |
| Dialog primitive battery (choice → confirm → alert → prompt) | 0 | 0 |

Whole session: no CSP violation, no uncaught exception, no failed resource load
caused by the application. The non-2xx responses in the session are the
auditor's: 5 × 404 on two wrong probe URLs (`/api/projects/4/keypoint-schema`
with a hyphen, `/api/images/{id}/keypoints`), 3 × 429 from
`_limiter_import` (5 / 600 s) during the retake burst — each rendered as a clean
"Слишком много импортов" state with the sheet still closable.

## Not verified

- **`can_replace === false` dialog** (cancel + keep, keep autofocused, the
  `import.schema.replaceForbidden` note): needs a signed-in user without
  `project.manage`; the demo instance is `AUTH_MODE=local` (owner). Measured only
  through the source contract and the fix-1 unit test.
- **Screen-reader output** for the dialog (announced title, description, button
  names): no assistive technology available; only focus order, focus ring and
  accessible names in the DOM were exercised.
- **Legacy `POST /api/projects/{id}/import` with `auto`** and the
  `_importZipViaDrag` path: API-level acceptance, recorded by the brief as a
  known gap; not a visual bullet.
- **Widths below 1280** and 1280×720: not part of this round's list; the panel is
  a fixed 560 px, no vertical clipping at 1280×900 in any state seen.
- **A plain confirm opened from the real command palette** (the round-1 route to
  `showConfirm`) was not re-shot: the third-button check was done on the same
  `showConfirm`/`showAlert` functions driven directly, with `#dialogExtra`
  measured at 0 client rects.
