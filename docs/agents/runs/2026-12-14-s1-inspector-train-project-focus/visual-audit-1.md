# visual-audit-1 — s1-inspector-train-project-focus

Round 1. Auditor: visual-auditor. Date: 2026-12-14.
Target: `http://127.0.0.1:8010` (`V16.2.0`, `DATA_ROOT=%TEMP%\pdb-baseline`, answering 200).
Brief: `docs/agents/runs/2026-12-14-s1-inspector-train-project-focus/brief.md`.
Implementer's report: `.../implement-frontend.md` — treated as a claim list, re-checked below.

## Vision

`ok`.

No probe image was named for this run, so the gate was taken on the running app itself:
screenshot `screens/r1-probe.png` shows, and I read back verbatim: `Dataset`, `BUILDER · V16.2.0`,
`create by Xulkvan`, `ПРОЕКТЫ`, `S3 ML demo 12`, `S2 demo beha… 24`, `S2 demo empty 0`,
`S3 recompute s… 3`, the empty-state line `Выбери изображение слева или перетащи файлы в это окно`
and the inspector counter `Сначала выберите изображение`. Those strings were confirmed against the
live DOM (`document.getElementById('attrCounter').textContent`), so the picture is the page.

## Verdict

`PASS WITH NOTES`

No P0, no P1. All nine states I was sent to check reproduce, including the two the implementer
could not show in a browser (zero-box message and the real dirty-save ordering). The four notes are
pre-existing defects outside the stage's stated surface; each is marked as such.

## Findings

### P0

none.

### P1

none.

### P2

1. **Training dialog — dataset warning does not follow a live language switch.**
   - Observed: with the dialog open in RU, `setLang('en')` translates the title, the task, the
     family and all five size labels, but the orange warning above the form stays Russian:
     `Размечено всего 2 из 3 фото. Минимум 30–50, лучше 100–300.` The mirror case is the same:
     reopen the dialog in EN (warning reads `Only 2 of 3 images annotated…`) and switch back to RU —
     the warning stays English while the size labels correctly return to `YOLO26n (nano — быстрая)`.
   - Why it matters: `AGENTS.md` §4.6 (both locales must render, no untranslated fragment) and the
     audit rule "RU and EN both render" — a Russian sentence in an English dialog is visible to the
     user and is the same class of bug this stage fixed for the size labels (`applyI18nToDOM()`
     rolls back what JS wrote).
   - Pre-existing, not a regression: `_refreshTrainDatasetWarn()` and `t('train.warnLow')` are the
     same at base `ed5b969` (`git show ed5b969:js/main.js`), the element carries no `data-i18n`, and
     `setLang()` never called it. The stage added `_updateTrainSelects()` to `setLang()` but not its
     sibling.
   - Correct fix: in `i18n.js::setLang()`, call `_refreshTrainDatasetWarn()` next to
     `_updateTrainSelects()` (it is already exported on `window`).
   - Screenshot: `screens/r1-train-v26-en-1280-light.png` — English dialog (`Model training`,
     `MODEL FAMILY YOLO26`, `MODEL SIZE YOLO26n (nano — fast)`, `Start training`) with the Russian
     orange warning in the middle of it.

### P3

2. **Toolbar status text never expires visually.** `setStatus()` removes `#status.visible` after its
   TTL but no CSS rule hides `#status` and no class clears the text, so the last message stays on
   screen indefinitely. The screenshot `screens/r1-list-focus-follow-arrowright-1440-light.png`
   shows `Вектор: нет рамок с animal_id` in the toolbar minutes after it was produced, next to an
   unrelated open frame. Pre-existing (not introduced by this stage; the stage only adds new
   callers of the same `report()`/`setStatus()`). No action requested for S1.
3. **`.attr-counter` declares `transition-property: all`** (duration `0s`) — measured under
   `prefers-reduced-motion: reduce`. `AGENTS.md` §4.5 forbids `transition: all`; the duration is
   zero, so nothing moves. Pre-existing; `style.css` was not in this stage's scope.
4. **Pretraining select truncates with an ellipsis at every width**:
   `OpenImages V7 (601 класс, есть …` at 1280/1440/1920, light and dark. Pre-existing native-select
   behaviour of a long option label, unrelated to the size labels this stage rewrote; not counted
   against acceptance 12.

## State-by-state evidence

All measurements are from the running page (`window.State`, `#status` text, `performance`
resource entries, `page.on('request')`), not from reading code.

### 1. Open frame with boxes, nothing selected — PASS

Project 4 «S3 ML demo», image 28 (`s3-ml-00.jpg`): `State.boxes.length === 3`,
`selectedIndex === -1`, `multiSelected.size === 0`. Each button clicked once, `#status` read before
and after, and the resources it produced:

| Control | Status text actually seen | Request |
|---|---|---|
| `#attrPredictBehBtn` | dialog «Определить поведение / В рамках уже задано поведение: 3. / Только пустые · Перезаписать 3 · Отмена», Escape closed it (0 visible modals) | none |
| `#attrAuditBehBtn` | `Согласие: 3/3 (100.0%)` | `POST /api/images/28/behavior_audit` |
| `#attrVectorBtn` | `Вектор: нет рамок с animal_id` | `POST /api/images/28/motion_vectors` |
| `#attrLinkPrevBtn` | `Ошибка связывания: У этого изображения нет video_id / frame_index` | `POST /api/images/28/link_from_prev` → 400 |
| `#attrSmartCopyBtn` | `Похожих кадров с разметкой не найдено` | `GET /api/projects/4/similar/28` |
| `#attrValidateBehBtn` | dialog «Истинное поведение (Ground Truth)» with eat/walk/lie/drink/stand/active and «Проверить»; Escape closed it | none |

None of the six printed «Сначала выдели рамку» (`msg_dec384`). `#attrSkeletonPoseBtn` was **not**
clicked on this frame (ML rule).
Screenshot: `screens/r1-frame28-behaviour-dialog-1440-light.png` — the behaviour dialog over image
28 with three boxes and no selection, buttons «Только пустые», «Перезаписать 3», «Отмена».

### 2. Frame with zero boxes — PASS

Manufactured deliberately (see Environment notes): project 3, image 25, both boxes deleted and
saved (`POST /api/images/25/annotations` → `Сохранено рамок: 0`). `State.boxes.length === 0`,
no `.box` element in the DOM.
`#attrPredictBehBtn` → `На этом фото нет ни одной рамки`; `#attrSkeletonPoseBtn` → the same text;
0 `/api` requests during the two clicks and 0 visible dialogs (request log attached to the page via
`page.on('request')`; only `POST /api/images/25/annotations` from the earlier save appears).
Screenshot: `screens/r1-zero-box-noBoxes-message-1440-light.png` — the message in the toolbar over
the box-less frame 25, counter «выдели рамку».
Note: the scratch JPEG has a pink rectangle baked into the image itself (sampled pixels
`[195,121,130]` at the rectangle edge, `[114,114,114]` inside/outside), so this frame *looks* as if
it had a box; `State.boxes` and the DOM are empty.

### 3. Box-level actions still refuse without a selection — PASS

Same frame 28, `selectedIndex === -1`. MutationObserver on `#status` per click:
`#animalIdNewBtn`, `#animalIdClearBtn`, `#attrApplyAllBtn`, `#attrDeleteSkelBtn` and a
`change` on `#behaviorSelect` (`eat`) each produced `Сначала выдели рамку`;
`#attrInterpolateBtn` produced its own refusal `Выдели рамку` and opened no dialog.
`State.boxes.length` stayed 3 throughout, no request was sent.

### 4. Nothing open (fresh switch) — PASS

Switched to project 3, so the frame of project 4 was closed first. Then every one of the six
frame-level buttons printed `Сначала выберите изображение` (confirmed in a second, clean pass with a
correct visible-modal predicate: `visibleModals: 0` for all six). The only `/api` request in that
window was the switch's own delayed `GET /api/projects/3/active_learning`, none came from a button.
No 404 and no console error (0 errors after the page reload that preceded this pass).

### 5. Training dialog labels — PASS (one P2 note)

`#trainBaseModel` option texts, read after each `change` on `#trainFamily`:

- `v8` → `YOLOv8n (nano — быстрая)`, `YOLOv8s (small)`, `YOLOv8m (medium)`, `YOLOv8l (large)`, `YOLOv8x (xlarge)`
- `v11` → `YOLO11n (nano — быстрая)`, … `YOLO11l (large)`, `YOLO11x (xlarge)`
- `v26` → `YOLO26n (nano — быстрая)`, … `YOLO26l (large)`, `YOLO26x (xlarge)`
- `__active__` → `n (nano — быстрая)`, `s (small)`, `m (medium)`, `l (large)`, `x (xlarge)` (no prefix)

Live switch to EN with the dialog open: `YOLO26n (nano — fast)`, `YOLO26s (small)` … `YOLO26x
(xlarge)`; switch back: `(nano — быстрая)` again. So every label comes from `t()` and none is a
leftover JS literal — the RU/EN difference shows only in the nano label, exactly as the dictionary
says. No clipping of the size control at 1280/1440/1920 (text 176 px in a ≈285 px control); the
dialog is 640 px wide at all three widths and no label overflows the modal box.
Screenshots: `screens/r1-train-v26-ru-1440-light.png` (RU, `РАЗМЕР МОДЕЛИ YOLO26n (nano — быстрая)`),
`screens/r1-train-v26-en-1280-light.png` (EN at 1280, nothing clipped).
Finding 1 above is the sibling element inside this dialog, not the size labels.

### 6. Project switch with a frame open — PASS

Image 28 open (3 boxes, 1 active row) → project 3 clicked. After the switch:
`currentImageId === null`, `#image.hasAttribute('src') === false`, `State.boxes.length === 0`,
`selectedIndex === -1`, `multiSelected.size === 0`, `.missing-image-placeholder` count 0,
`#emptyState` `display: flex`, `#attrCounter` = `Сначала выберите изображение`,
`.img-row.active` count 0, list re-rendered with 3 rows, `window.isDirty === false`, no first frame
auto-opened.
Screenshot: `screens/r1-after-project-switch-open-frame-1440-light.png` — empty canvas with
`Выбери изображение слева или перетащи файлы в это окно`, the 3 scratch rows with no highlight, and
the inspector counter `Сначала выберите изображение`.

### 7. Project switch with a dirty frame — PASS (first half); second half not verifiable

Image 26 open (1 box). Selected the box, nudged one step with ArrowRight:
`State.boxes[0].x` `0.0966041 → 0.1016041`, `window.isDirty === true`. Then project 4 clicked; the
request log with millisecond offsets from the click:

```
t=4    POST /api/images/26/annotations?revision=4
t=23   GET  /api/projects/4/tags
t=33   GET  /api/projects/4/images?limit=0&offset=0&sort=name_asc&filter=none&search=
t=50   GET  /api/projects/trash
…      thumbnails
```

The save goes out before any project-4 fetch; after the switch `currentImageId === null`,
`boxes === []`, 12 rows, `isDirty === false`. The nudge was undone afterwards (ArrowLeft, `Ctrl+S`)
and the server now returns the original `x = 0.0966041` for `GET /api/images/26/annotations`.
Second half (a rejected save cancels the switch) — **not verifiable in the browser**: provoking a
save failure needs either product-code change or a server fault injection, both out of scope.

### 8. Focus follows the open frame — PASS

| Step | `document.activeElement` | `.active` row | `currentImageId` | tabindex |
|---|---|---|---|---|
| frame 26 open, row 26 focused | row 26 | 26 | 26 | 25:-1 26:0 27:-1 |
| `ArrowRight` | row 27 | 27 | 27 | 25:-1 26:-1 27:0 |
| `ArrowLeft` | row 26 | 26 | 26 | 25:-1 26:0 27:-1 |
| `n` | row 25 | 25 | 25 | 25:0 26:-1 27:-1 |
| `p` (from 27) | row 25 | 25 | 25 | 25:0 26:-1 27:-1 |

`:focus-visible` is true on the focused row with `outline: solid 1.6px rgba(0,113,227,0.8)`, so the
ring sits on the open frame's row. The previous row always carries `tabindex="-1"`.

Negatives: focus on a row checkbox (`INPUT.img-check` of row 26) + `ArrowRight`/`ArrowLeft` → focus
stays on the checkbox, image unchanged. Focus on `#canvasViewport` + `ArrowRight` → image 25 → 26
opens, focus stays on `DIV.canvas-viewport`, no row steals it.
Screenshot: `screens/r1-list-focus-follow-arrowright-1440-light.png` — after `ArrowRight` the third
row (`s3-scratch-2.jpg`, image 27) carries the blue focus ring and is the open frame.

(Arrows move a *selected* box, not the frame — `js/keyboard.js:256-288`. My first attempt had a box
selected and nudged it by 0.005; that is correct product behaviour, I cleared the selection and
re-ran. See Environment notes for the restored value.)

### 9. Themes and widths — PASS

`documentElement.scrollWidth - clientWidth === 0` and no horizontal overflow of `body` at
1280/1440/1920 in light and dark; none of the nine inspector controls reports
`scrollWidth > clientWidth`; the training dialog stays 640 px with no child outside its box.
0 console errors, 0 failed requests (145 resource entries, none with `responseStatus ≥ 400`).
Screenshot: `screens/r1-frame27-inspector-1920-dark.png` — dark theme at 1920 with an open frame:
`с предыдущим`, `из похожего`, `интерполяция` and the counter render without clipping.

### Keyboard pass — PASS

Fresh reload, image 28 open. `Tab` from the skip-link: 76 stops to `#attrPredictBehBtn`, with a
visible ring (`:focus-visible` true, outline width > 0); `Enter` opened the behaviour dialog;
`Escape` closed it and focus returned to `#attrPredictBehBtn`. Continuing with `Tab` (4 stops)
reached `#attrVectorBtn`, `Enter` produced `Вектор: нет рамок с animal_id`. So the frame-level
controls are keyboard reachable and activatable, overlays close with Escape, and the opener regains
focus.

### Reduced motion — PASS

`prefers-reduced-motion: reduce` emulated (`matchMedia` true). Computed transitions on the touched
surfaces: inspector buttons `transition-property: none`, `.img-row` `none`, `.c-modal` `opacity`
0.08 s, `#status` `opacity` 0.12 s, `#trainBaseModel` `none` — no `transform` travel, no animation
on rows. Final states are complete: project switch reaches the empty state (12 rows, 0 active, no
`src`), and the behaviour dialog opens with all three choices and closes on Escape.

## Environment notes

**What I changed in the demo data (all deliberate, all recorded):**

- **Image 25 / project 3 «S3 recompute scratch» (`s3-scratch-0.jpg`)** — deleted both boxes (box
  selected via its edge, `D`, `Ctrl+S` → `POST /api/images/25/annotations?revision=5`,
  `Сохранено рамок: 0`). Project 3 is now 3 images / 2 annotations, «Размечено 2 / 3». This is the
  zero-box frame state 2 needs; I left it in place because it is the only zero-box frame in the
  demo data and the next round will want it. Restore by re-adding two boxes if the orchestrator
  prefers the original 4 annotations.
- **Image 26 / project 3 (`s3-scratch-1.jpg`)** — nudged 0.005 right for the dirty-save test, then
  0.005 left and saved again. `GET /api/images/26/annotations` returns the original
  `x = 0.0966041` (`y/w/h` untouched), so this image is back as found.
- No other data change; no product file, test, brief, journal or report was touched.

**State I left the instance in:** project 4 «S3 ML demo», no frame open (`currentImageId === null`,
`boxes === []`, 12 rows, 0 `.active`), theme `light`, language `ru`, viewport 1440×900,
`window.isDirty === false` — the same state the `ui` implementer left.

**Matrix actually covered:** 1280×800, 1440×900, 1920×1080; `light` and `dark`; RU and EN;
`prefers-reduced-motion: reduce` and `no-preference`; keyboard-only Tab/Enter/Escape pass.

**ML rule respected:** `#attrSkeletonPoseBtn` was pressed only on the zero-box frame (guard fires
before the request); the behaviour dialog was opened and dismissed with Escape, never confirmed; no
model download, no training, no pose run.

**Console summary by scenario:** frame-28 frame-level actions → 2 console errors, both
`Failed to load resource: 400 (Bad Request) @ /api/images/28/link_from_prev` (I clicked twice; the
server refuses because image 28 has no `video_id`); 1 failed request of the same kind. Everything
after the reload → 0 console errors, 0 failed requests, 145 resources, `responseStatus < 400` for
all. The single warning at the very end (`Canvas2D: Multiple readback operations…`) came from my own
`getImageData` sampling of the JPEG, not from the app.

## Not verified

- **Acceptance 4** (`_autoDetectBehaviorQuiet()` uses `requireImage()` only) — the browser path
  needs behaviour inference, which is forbidden here. Static check only: `js/main.js:3497`
  `if (!requireImage()) return;`. The contract test owns it.
- **Acceptance 7, rejected save** — cannot be provoked without changing product code or injecting a
  server fault; `not verifiable in the browser`.
- **`#attrSkeletonPoseBtn` on a frame with boxes** — deliberately not pressed (ML rule), so the
  "works as before on a frame with boxes" half of acceptance 3 is covered only by the zero-box run
  and the code contract.
- **Ratchet / test gates** (`main_js_lines`, `check_ui_rules`, `check_i18n`, pytest, `npm run
  test:js`, `typecheck:features`) — code auditor's scope, not a visual claim.

## Tree-SHA256

```
python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude docs/16.2.0-interaction-fixes-plan.md
sha256:bb30ddbd31949e0c12b3cd1ab05727ec4dfe23b2e128030c72b51d199f1eaa0c
```

Matches the orchestrator's recorded `sha256:bb30ddbd…f1eaa0c`. The hash did not move: my
screenshots and this report live under the excluded `docs/agents/runs`.

## Screenshots (8)

| File | What it shows |
|---|---|
| `screens/r1-probe.png` | vision gate — the shell at 1440, RU, project 4, no frame |
| `screens/r1-frame28-behaviour-dialog-1440-light.png` | state 1 — behaviour dialog on a 3-box frame with no selection |
| `screens/r1-zero-box-noBoxes-message-1440-light.png` | state 2 — `На этом фото нет ни одной рамки` on the zero-box frame |
| `screens/r1-after-project-switch-open-frame-1440-light.png` | state 6 — empty canvas, no active row, counter «Сначала выберите изображение» |
| `screens/r1-train-v26-ru-1440-light.png` | state 5 — RU training dialog, `РАЗМЕР МОДЕЛИ YOLO26n (nano — быстрая)` |
| `screens/r1-train-v26-en-1280-light.png` | state 5/9 — EN at 1280, no clipped size label; shows finding 1 (RU warning in EN dialog) |
| `screens/r1-list-focus-follow-arrowright-1440-light.png` | state 8 — focus ring on the newly open row after ArrowRight; also shows finding 2 (stale status text) |
| `screens/r1-frame27-inspector-1920-dark.png` | state 9 — dark theme at 1920, inspector labels uncut |
