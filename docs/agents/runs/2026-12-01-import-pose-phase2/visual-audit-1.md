# Visual audit 1 — import-pose Phase 2 (schema-conflict dialog)

- **run:** `2026-12-01-import-pose-phase2`
- **branch / tree:** `feat/import-pose-datasets-p2` at `6093f9f` + uncommitted Phase 2
  changes (`js/ui.js`, `index.html`, `js/features/import-dataset.js`,
  `js/main.js`, `i18n.js`, `routers/imports.py`, `services/zip_import_service.py`, …)
- **auditor:** visual-audit (subagent), no product code touched
- **brief:** `docs/agents/runs/2026-12-01-import-pose-phase2/brief.md`, acceptance
  bullet 9 (browser checks) + bullets 1–5 as UX states
- **screenshots:** `%TEMP%\pdb-pose-p2-shots\` (binaries are not in the repo)

## Vision

`ok` — `scripts/fixtures/vision/probe-2.png` reads **KILO-3**; matches the
orchestrator's value. One probe, no retry.

## Verdict

`FAIL`

One P1: in every theme, locale and width the schema-conflict dialog pushes its
Cancel button out of the panel, where `.modal` clips it. RU loses the label at
1280 ("тмена"), and the visible part of the button is not hit-testable
(`elementFromPoint` returns `#dialogModal`). Bullet 9 requires "no clipped text
at 1280px", so the run cannot pass.

Everything else in the brief works: counts, three answers, replace/keep effects,
backup, orphans, cancel, keyboard trap, Enter/Escape, reduced motion, and the
plain confirm recovered after `showChoice`.

## Environment

- Instance `http://127.0.0.1:8010`, already running when the audit started
  (owned by the orchestrator, never restarted by me). `/api/health` → 200,
  `V16.0.0`, `db/disk/ffmpeg/model` all true.
- `DATA_ROOT=%TEMP%\pdb-baseline`, SQLite, `AUTH_MODE=local`, no login.
- Served tree contains the audited change: `/js/features/import-dataset.js` → 200.
- Projects created for the audit (not pre-existing data): **Audit A** (id 2),
  **Audit B** (id 3); fixtures from `%TEMP%\pdb-pose-p2-fixtures`.
- Viewports: 1280×900, 1280×720, 1440×900, 1920×1080.
- Themes: light + dark, switched through `window.setThemeMode`; locales RU + EN
  through `window.setLang` (the app's own Settings handlers).
- Tools: `playwright` (interaction, `setInputFiles`, screenshots, media
  emulation).
- **Audit-environment note:** `_limiter_import` allows 5 imports / 600 s; a
  burst of audit imports hit it and the UI showed "Слишком много импортов"
  cleanly (no stuck state). Scenario 4 was re-run after the window rolled over.

### Captured states

| File (in `%TEMP%\pdb-pose-p2-shots`) | State | Viewport | Theme | Locale |
|---|---|---|---|---|
| `01-fresh-result-ru-light-1440.png` | fresh project, import result | 1440×900 | light | RU |
| `02-dialog-ru-light-1440.png` | conflict dialog | 1440×900 | light | RU |
| `03-dialog-ru-light-1280.png` | conflict dialog | 1280×900 | light | RU |
| `04-dialog-ru-dark-1280.png` | conflict dialog | 1280×900 | dark | RU |
| `05-cancel-closed-ru-en-1280.png` | after Escape → cancelled state | 1280×900 | dark | EN |
| `06-dialog-en-light-1280.png` | conflict dialog | 1280×900 | light | EN |
| `07-dialog-en-dark-1280.png` | conflict dialog | 1280×900 | dark | EN |
| `08-dialog-ru-light-1920.png` | conflict dialog | 1920×1080 | light | RU |
| `09-replace-result-ru-light-1440.png` | replace result | 1440×900 | light | RU |
| `10-skeleton-22-on-canvas-ru-light-1440.png` | canvas after replace, no reload | 1440×900 | light | RU |
| `11-plain-confirm-after-choice-ru-light-1440.png` | `showConfirm` after `showChoice` | 1440×900 | light | RU |
| `12-dialog-reduced-motion-ru-light-1440.png` | dialog under `prefers-reduced-motion` | 1440×900 | light | RU |
| `13-dialog-keep-recommend-ru-light-1440.png` | dialog with keep recommended | 1440×900 | light | RU |
| `14-keep-result-ru-light-1440.png` | keep result | 1440×900 | light | RU |
| `15-replace-result-with-orphans-ru-light-1440.png` | replace-with-orphans result | 1440×900 | light | RU |
| `16-dialog-tall-ru-light-1280x720.png` | tallest dialog, small laptop | 1280×720 | light | RU |

Eight of these are cited as evidence below (one per claim); the rest are kept on
disk but not cited, per the eight-screenshot budget for a run.

## Acceptance re-check

1. **Fresh project → `fresh_17.zip`, no dialog, schema created with 17 points,
   keypoints imported — pass.**
   `/api/projects/2/import/inspect` → `needs_confirmation:false`,
   `recommended_policy:"auto"`; commit → `schema_created:true`,
   `schema_points:17`, `keypoints_imported:34`, `imported_images:2`, and
   `#dialogModal` never opened.
   `01-fresh-result-ru-light-1440.png`: the import sheet shows "Формат: COCO /
   Загружено изображений: 2 / Добавлено рамок: 2 / Точек импортировано: 34 /
   Схема создана из датасета: 17 точек", with the project's two images listed
   behind it.
   *Copy defect in the same pane, see P2-01.*

2. **Same project → `conflict_22.zip`: dialog with counts, three buttons,
   replace warning, above the import modal, import modal still open — FAIL
   (P1-01).**
   Inspect → `needs_confirmation:true`, `current 17 / incoming 22 / matching 17
   / added 5 / removed 0 / orphans 0`, `recommended_policy:"replace"`,
   `can_replace:true`. The dialog printed exactly those numbers plus "Разметка на
   изображениях, которые есть в датасете, будет заменена импортом."
   `#dialogModal` z-index 1020 over `#importModal` 1010, both with client rects
   (>0), so the sheet is genuinely still open behind.
   Failure: `03-dialog-ru-light-1280.png` — the Cancel button is pushed out of
   the panel and clipped, showing only "тмена"; the same happens at 1440
   (`02`) and 1920 (`08`). In EN (`06-dialog-en-light-1280.png`) the label
   survives but the button's left edge is still outside the panel.
   No horizontal page overflow: `scrollWidth == clientWidth` (1280/1280,
   1440/1440, 1920/1920). The tall variant also fits vertically at 1280×720.
   Dark theme is otherwise complete (`04-dialog-ru-dark-1280.png`: solid
   `--surface-1` panel, readable body, danger button legible).

3. **Replace → schema 22, canvas reflects it without a reload, result shows
   replaced + backup basename + no orphan line — pass.**
   Commit → `schema_replaced:true`, `schema_points:22`,
   `keypoints_imported:44`, `orphan_keypoints:0`,
   `schema_backup:"keypoint_schema_project_2_20261201T181111Z.json"`.
   `09-replace-result-ru-light-1440.png`: "Схема заменена схемой датасета:
   22 точки / Резервная копия старой схемы:
   keypoint_schema_project_2_20261201T181111Z.json", no orphan line, sidebar at
   4/4 without a reload.
   `10-skeleton-22-on-canvas-ru-light-1440.png`: the canvas draws the new
   skeleton on `conflict_a.jpg` with labels `Ear tip left/right`, `Jowl
   left/right`, `Dewclaw`; the overlay's schema edge count is 21 for that image
   (a 22-point chain), against 16 before the replace — the client picked the new
   schema up in place.

4. **Second project → `fresh_17.zip` (silent), then `other_22.zip`: removed 17,
   orphans 34, keep recommended; Keep imports boxes only; then `other_22.zip`
   again + Replace — pass.**
   Inspect → `matching 0 / added 22 / removed 17 / orphan_keypoint_count 34 /
   existing_keypoints 34`, `recommended_policy:"keep"`.
   `13-dialog-keep-recommend-ru-light-1440.png` (not cited in the eight):
   "Совпало имён: 0 · Новых точек: 22 · Старых без пары: 17 · 34 keypoint станут
   невидимыми" + keep warning.
   Keep commit → `keypoints_imported:0`, `keypoints_skipped_schema:44`,
   `schema_replaced:false`, `schema_points:17`, `orphan_keypoints:0`,
   `imported_images:2`; per-image check: `fresh_a/fresh_b` keep their 17
   keypoints (`Snout`, `Neck`, …), `other_a/other_b` have 1 box and 0 keypoints.
   `14-keep-result-ru-light-1440.png`: "Точек импортировано: 0 / Пропущено
   точек вне схемы: 44", sidebar 4/4.
   Second `other_22.zip` + Replace → `schema_replaced:true`, `schema_points:22`
   (`pt_01…pt_22`), `keypoints_imported:44`, `orphan_keypoints:34`,
   `schema_backup:"keypoint_schema_project_3_20261201T182026Z.json"`.
   `15-replace-result-with-orphans-ru-light-1440.png`: "Схема заменена схемой
   датасета: 22 точки / Резервная копия старой схемы: … /
   Точек вне схемы после импорта: 34".
   *Two copy defects in the result pane, see P2-01.*

5. **Cancel → dialog closes, project unchanged, nothing imported — pass.**
   Escape → `POST /api/projects/2/import/inspect/cancel` 200, `#dialogModal`
   closed, `#importModal` still open with "Импорт отменён", result "Import
   cancelled by the user…"; `/api/projects/2/images` still 2, keypoint schema
   still 17 points (`Snout`, `Neck`, `Base left ear`).
   `05-cancel-closed-ru-en-1280.png` shows that state (locale had been switched
   to EN for the next capture) and the two fixture images only.

6. **Keyboard-only → focus trap, focus ring, Enter on the safe answer, Escape =
   Cancel — pass.**
   With the keep-recommended dialog open: initial focus `#dialogExtra`
   ("Оставить текущую"); Tab cycles `dialogExtra → dialogOk → dialogCancel →
   dialogExtra` and Shift+Tab reverses it (never escapes the dialog); every stop
   paints `outline: 1.6px solid rgba(0,113,227,0.8)` with `outline-offset:1.6px`
   (see P3-03); Enter on the focused safe answer committed `keep` (P2-01 numbers
   above); Escape resolved `showChoice` with `null` on the primitive and posted
   `inspect/cancel` in the real flow; `#importCloseBtn` closed the sheet, no
   stuck state.
   Caveat: the Cancel button is only reachable by keyboard, because the visible
   part is not hit-testable (P1-01).

7. **`prefers-reduced-motion: reduce` — pass.**
   Emulated through Playwright. Dialog still appears, all three buttons keep
   their size, focus on `#dialogExtra`. Computed: `animation: modalFadeIn 0.08s`
   (`--dur-instant`), `transition-duration: 0s`, `transform: none`, opacity 1
   already 80 ms after open — a complete state change with no travel and no
   spring. `12-dialog-reduced-motion-ru-light-1440.png`.
   Normal motion is the stock alert: `alertPop 0.18s` (`--dur-normal`), backdrop
   `backdropIn`, `transform: none` at rest — the motion-spec §2 alert row.

8. **Existing dialogs after `showChoice` — pass.**
   Command palette → "Очистить всю разметку проекта" → real `showConfirm`:
   title "Очистить разметку?", body "Все рамки и скелеты текущего проекта будут
   удалены.", exactly two buttons (Отмена ghost / Очистить danger),
   `#dialogExtra` `hidden` + `display:none` + no client rects, and the layout is
   the old two-button row (both buttons inside the panel).
   `11-plain-confirm-after-choice-ru-light-1440.png`. Escaping it cancelled the
   confirm; the project's data was untouched.

9. **Console and network — pass.**
   See the section below: 0 application errors, 0 failed requests in every flow.

## Findings

### P1-01 — schema-conflict dialog (all themes/locales/widths) — Cancel is clipped and not hit-testable

- **What:** `.modal-actions` is `display:flex; gap:8px; justify-content:flex-end`
  with `flex-wrap: nowrap`, inside a `.modal` that is `max-width:460px;
  padding:24px 0; overflow:hidden`. With the new third button the row needs
  ~487 px in RU (Отмена 87 + Оставить текущую 163 + Заменить схемой датасета
  221 + 2 gaps) but has a 410 px content box. `justify-content:flex-end` pushes
  the overflow to the left, so `#dialogCancel` starts at x=359 while the panel
  starts at x=410: 51 px of the button sit outside the panel and
  `overflow:hidden` cuts the label to "тмена". EN is milder (Cancel 80 + Keep
  current 118.6 + Replace with dataset schema 227.6 = 442 px → 32 px overflow,
  left edge clipped) but still visibly hangs outside the panel.
- **Why it matters:** the dialog's third, safest answer (`cancel`) becomes
  unreadable at the 1280 width the brief names, and `document.elementFromPoint`
  at the button's centre returns `#dialogModal`, so the visible part of the
  control is a dead click. Clicking it lands on the backdrop, which resolves as
  Cancel (verified: a backdrop click resolves `showChoice` with `null`), so no
  data is lost — but a button that renders half-way
  outside its dialog and swallows clicks is a broken control, and it fails
  bullet 9 ("no clipped text at 1280px"). It is a Phase 2 regression: with two
  buttons the row was 316 px and fitted.
- **Correct fix:** keep the row inside the panel. Either let it wrap —
  `#dialogModal .modal-actions { flex-wrap: wrap; row-gap: 8px; }` (and keep the
  danger button last so the primary and the dangerous answer never share a
  visual line by accident) — or widen only the choice dialog, e.g.
  `#dialogModal .modal:has(#dialogExtra:not([hidden])) { max-width: 560px; }`,
  and re-check RU at 1280 that all three labels are fully inside the panel with
  `.modal { overflow: hidden }` still in place. Do not shrink the labels: they
  are the brief's copy.
- **Screenshot:** `03-dialog-ru-light-1280.png` (RU, 1280 — "Отмена" clipped to
  "тмена" at the panel's left edge); also `08-dialog-ru-light-1920.png` (same at
  1920, so it is not width-dependent) and `06-dialog-en-light-1280.png` (EN, left
  edge of "Cancel" outside the panel).

### P2-01 — import result pane — inspect warnings are replayed verbatim and contradict the outcome

- **What:** `renderResult()` renders `inspect.warnings` unchanged after the
  commit. Two visible consequences:
  1. A fresh import shows "Ни одно имя точки датасета не совпадает с текущей
     схемой." directly under "Схема создана из датасета: 17 точек" — the schema
     was just created from those very names.
  2. A `keep` import shows "Часть старых точек станет невидимой; старая схема
     сохранена в backup." although nothing was replaced
     (`schema_replaced:false`, `schema_backup:null`, `orphan_keypoints:0`) and no
     backup file was written.
- **Why it matters:** the result pane is the only place a user can confirm what
  the import did to their project; telling them a backup exists when none does
  undermines exactly the safety story Phase 2 is selling.
- **Correct fix:** derive the tail of the result from the commit response, not
  from the inspect warning list — show `import.warn.orphans` only when
  `schema_replaced` is true (and a different line, "схема не изменена", for
  keep), and skip `import.warn.noMatchingKeypoints` when `schema_created` is
  true. Keep `import.warn.cocoSkipped`/`unnamedKeypoints`, which are facts about
  the archive.
- **Screenshot:** `01-fresh-result-ru-light-1440.png` (created-schema line
  followed by "no name matches") and `14-keep-result-ru-light-1440.png`
  ("0 tochek imported / 44 skipped" followed by "the old schema was saved to
  backup").

### P2-02 — conflict dialog copy — the backup sentence is promised in a Keep dialog

- **What:** `buildSchemaChoice()` appends `import.warn.orphans` ("…старая схема
  сохранена в backup") whenever `orphan_keypoint_count > 0`, including in the
  keep-recommended dialog where Keep writes no backup.
- **Why it matters:** the dialog is where the user decides; promising a backup
  on the answer that will not create one is misleading at the decision point.
- **Correct fix:** split the string — keep the "N keypoints will become
  invisible" fact unconditionally, and attach the "saved to backup" clause to
  the replace option (e.g. a per-choice note, or a second sentence shown only
  when `can_replace` and the dialog is about a replace).
- **Screenshot:** `13-dialog-keep-recommend-ru-light-1440.png` (not among the
  eight cited; the sentence is the last line before the buttons).

### P3-01 — conflict dialog — Keep is rendered as the primary button while the recommendation is swap

- **What:** the brief's frontend detail maps `keep` to `ghost`; the
  implementation makes it `btn btn-primary` with `autofocus`. (The change looks
  deliberate — the code comment says Enter must never replace a schema — and the
  keyboard behaviour is the better one.)
- **Impact:** visual only, and defensible; recorded so the brief and the code
  stop disagreeing. Not a failure.
- **Fix:** either update the brief to "keep primary + autofocus", or render keep
  as ghost and give it `data-autofocus` so Enter still lands on the safe answer.

### P3-02 — conflict dialog — a locale change while the dialog is open rewrites the title

- **What:** `showChoice` sets `#dialogTitle.textContent` while the element keeps
  `data-i18n="dialog.title"`, so any `applyI18nToDOM()` (locale switch) replaces
  the title with the generic "Title"/"Заголовок" and leaves the body and the
  runtime button labels in the old language.
- **Impact:** not reachable by a normal user (Settings sits behind the modal),
  but the dialog is one locale change away from a mixed-language state.
- **Fix:** `#dialogTitle.removeAttribute('data-i18n')` during `showChoice` and
  restore it in `_closeDialog`, so the generic dialogs keep their i18n binding.

### P3-03 — all dialogs — focus ring measures 1.6px / 1.6px, not the 2px / 2px standard

- **What:** computed `outline: 1.6px solid rgba(0,113,227,0.8)`,
  `outline-offset: 1.6px` on every focused dialog button.
- **Impact:** the ring is clearly visible and consistent, just under the DESIGN
  §4 value; pre-existing, not introduced by this change.
- **Fix:** make the focus token resolve to 2px (check for a 0.8 zoom/scale on the
  token or a `--focus-ring` override).

### P3-04 — RU copy — "34 keypoint станут невидимыми" mixes English into Russian

- **What:** `import.schema.orphans_*` embeds the English noun.
- **Impact:** reads as an untranslated fragment even though the brief specifies
  exactly this text.
- **Fix:** "34 точки станут невидимыми" / "34 keypoints will become invisible",
  or the RU plural family for "точка".

### P3-05 — observation, not verified as a defect — re-importing the same archive duplicates image rows

- **What:** a second `other_22.zip` import into the same project created
  `other_a (1).jpg` / `other_b (1).jpg` with `skipped_duplicates:0`, and the
  result pane still says "Загружено изображений: 2".
- **Impact:** pre-existing importer behaviour, outside Phase 2; noted because it
  makes the replace flow look like it touched the old rows when it did not.
- **Fix:** none proposed here — needs the backend owner's decision on whether a
  same-name re-import should collide or duplicate.

## Console and network

- **Clean end-to-end flow** (reload → select project → `conflict_22.zip` →
  dialog → Replace → result): **0 console messages, 0 errors, 0 warnings, 0
  failed requests.** `inspect` 200, `commit` 200, `keypoint_schema` 200,
  `images` 200.
- **Whole session:** 165 non-static requests; the 9 non-2xx responses are all
  audit probes, not product traffic:
  - 5 × 404 — the auditor's own wrong probe URLs
    (`/api/keypoint-schema?project_id=…` with a hyphen, `/projects/3/annotations`);
  - 2 × 422 — the auditor's first project-create attempts sent as JSON instead
    of form data;
  - 2 × 429 — `_limiter_import` (5 / 600 s) answering the audit's import burst;
    the UI rendered it as "Ошибка импорта / Слишком много импортов" and stayed
    usable.
- No CSP violations, no uncaught exceptions, no failed resource loads from the
  application itself.

## Not verified

- **`can_replace === false` dialog** (cancel + keep, keep as primary, the
  forbidden note): needs a signed-in user without `project.manage`. The demo
  instance is `AUTH_MODE=local` (owner), so this path cannot be reached here.
- **Screen-reader behaviour** of the dialog (announced title/text, role, focus
  move): no assistive technology available in this environment; the a11y tree
  was not exercised beyond focus order and names.
- **Legacy `POST /api/projects/{id}/import` with `auto`** and the drag-and-drop
  `_importZipViaDrag` path: the brief records the drag path as a known gap and
  the legacy route is an API-level acceptance bullet, not a visual one, so it was
  not exercised.
- **Widths below 1280** (the dialog is a fixed 460 px panel so the P1 reproduces
  there, but the brief does not ask for them).
- **Second visual round on a fixed tree** — the P1 needs a re-audit after the fix.
