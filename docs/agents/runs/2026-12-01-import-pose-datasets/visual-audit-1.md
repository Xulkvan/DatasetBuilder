# Visual audit — round 1 — `2026-12-01-import-pose-datasets`

Run date: 2026-12-01. Auditor: visual-auditor subagent (read-only browser audit of `:8010`).
Screens: `docs/agents/runs/2026-12-01-import-pose-datasets/screens/` (8 files, listed per claim).

## Vision

`ok` — `scripts/fixtures/vision/probe-2.png` reads **KILO-3**.

## Verdict

**PASS WITH NOTES**

Every acceptance bullet named for this audit passes: the imported 22-point COCO
schema is what the UI shows, boxes and keypoints sit on the animals with no
vertical shift, the skeleton is a proper `parent` tree rooted at `Neck` with no
stray lines, light/dark and RU/EN render at 1280/1440/1920 without overflow,
the keyboard path and reduced motion are complete, and the console/network are
clean.

Three P2 notes are recorded. All three are pre-existing UI behaviour that this
change did not introduce (`js/main.js` shows a 1-line diff in this worktree,
`style.css` none), but the imported dataset makes two of them the default
experience for this project.

## Environment

- Instance: `http://127.0.0.1:8010` serving worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import`, branch
  `feat/import-pose-datasets`, uncommitted on top of `23fb1e5`. Started by the
  orchestrator before this run; not restarted, stopped or touched by me.
- Data: project **2 — "Mendeley pose full"** — `194` images, `1737`
  annotations, `193/194` annotated, `object_class = pig`. Frame
  `pen_a_side_cluster_keyframes_merged_194.png` (id 45, 10 instances) used for
  the multi-pig checks; `medium_cluster_keyframes_merged_1344.png` (id 187, 2
  instances) as a second sample.
- Browser: Chromium via Playwright MCP, `devicePixelRatio = 1`.
  Viewports 1280×900, 1440×900, 1920×1080.
- Themes: `auto → light` and `dark`; languages RU and EN; `prefers-reduced-motion:
  reduce` emulated through the connector.
- Annotation data was never written: no save, no import, no delete, no schema
  edit. Verified after the run: project 2 still `194` images / `1737`
  annotations; image 45 still 10 instances × 22 keypoints.

## Acceptance re-check

### 1. Overlay on a multi-pig frame: boxes + 22-point skeleton, aligned, no grey letterbox bands — **PASS**

- `1-overlay-light-ru-1280.png` — project 2 loaded (RU, light, 1280), frame
  `pen_a_side_cluster_keyframes_merged_194.png` open, 10 red `pig` boxes
  rendered over the pig cluster at the left wall, no grey band anywhere in the
  canvas: the photo fills the canvas card, top and bottom rows of the picture
  are photo content.
- `1-overlay-closeup-light-ru.png` — 5× crop of that same screenshot: each red
  box encloses a pig body (head-to-tail), boxes are not offset up or down; the
  white circles are the selected box's resize handles.
- `1-skeleton-light-ru-1280.png` — skeleton mode on (toolbar button
  `aria-pressed="true"`), 156 %: the DOM contains **220** `.skeleton-point` and
  **210** `.skeleton-edge` nodes, i.e. 22 points and 21 lines for each of the 10
  instances, drawn in the imported coordinate space.
- Crop evidence for the letterbox bands: the served asset
  (`/api/images/45/file`, 640×640) has grey `(114,114,114)` rows 0–139 and
  500–639; in `1-overlay-light-ru-1280.png` the first visible row at x=700 is
  the first content row, so the canvas crops the bands rather than showing them.
- Cross-check via API (`/api/images/45/annotations`): all 10 instances have 22
  keypoints, all keypoints lie inside their own box (±0.02), and every y is in
  `0.389 … 0.605`, i.e. inside the `0.219 … 0.781` content band of a 640×360
  letterbox — no coordinate sits in a grey band and points and boxes agree, so
  there is no residual up/down shift.

### 2. The project schema in the UI is the imported one (22 named points, not the default 17) — **PASS**

- `1-schema-editor-ru-1280.png` — project settings → *СХЕМА СКЕЛЕТА*: table with
  `NAME / LABEL_RU / LABEL_EN / PARENT`, badge **CUSTOM**, counter **точек: 22**,
  rows `Snout → Neck`, `Neck → (parent empty = root)`, `Base left ear → Neck`,
  `Base right ear → Neck`, `Tip left ear → Base left ear`,
  `Tip right ear → Base right ear`, `Left shoulder → Neck`,
  `Right shoulder → Neck`, `Left elbow → Left shoulder`. Modal was opened and
  closed read-only.
- API corroboration: `GET /api/projects/2/keypoint_schema` →
  `source = custom`, 22 points, `Neck.parent = null`, `Snout.parent = "Neck"`;
  full name list equals the dataset names (Snout, Neck, Base left ear, Base right
  ear, Tip left ear, Tip right ear, Left shoulder, Right shoulder, Left elbow,
  Right elbow, Left hand, Right hand, Left flank, Right flank, Left hip, Right
  hip, Left knee, Right knee, Left foot, Right foot, Base tail, Tip tail).

### 3. Skeleton lines follow `parent`, `Neck` is the hub, no stray lines — **PASS**

- `1-skeleton-light-ru-1280.png` — each pig carries a closed skeleton drawing;
  no line crosses from one instance to another (each box is drawn from its own
  22 points).
- Structural check on `GET /api/keypoint_schema?project_id=2`: 22 points, 21
  edges (`N − components`), exactly one root (`Neck`), every non-root name
  appears exactly once as an edge child, no duplicated child, no self-loop, no
  edge referencing an unknown name. `Snout`, both ears, both shoulders, `Left
  flank` and `Right flank` are direct children of `Neck`, so `Neck` renders as
  the hub.
- Reading the labels in `1-skeleton-light-ru-1280.png`: only dataset names from
  the imported table appear on the canvas; nothing from the default 17-point
  schema.

### 4. Light and dark, 1280 / 1440 / 1920, RU and EN — **PASS**

- Light, RU: `1-overlay-light-ru-1280.png` (1280).
- Dark, RU: `1-dark-1440-ru.png` (1440) — same frame, canvas, sidebar, toolbar
  and inspector fully themed, boxes and labels legible on the dark surface.
- Dark, EN: `1-en-dark-1920.png` (1920) — all chrome translated
  (`Autolabel`, `Full pipeline`, `QUICK ACTIONS`, `Skeleton`, `Annotated
  193 / 194`), no untranslated key, no concatenated fragment, canvas centred.
- No horizontal overflow in any state measured: `documentElement.scrollWidth`
  equals `innerWidth` at 1280 (RU + EN), 1440 (RU) and 1920 (RU and EN).
- Keyboard-only: `1-keyboard-focus-en-1280.png` — focus ring visible on the
  `Mark as hard` toolbar button (1.6 px accent ring, computed
  `outline: rgb(10,132,255) solid 1.6px`).

### 5. Keyboard-only: tab order, focus ring, Escape — **PASS**

Tab order from the document start (recorded 26 stops then to the canvas):
skip link → `sidebarToggleBtn` → `Авторазметка` → *Сохранить* → *Режим скелета*
→ *SAM* → *Пометить как сложный* → *Экспорт* → *Полная разметка* → *Ещё* →
*Инспектор* → version badge → author link → command palette / shortcuts / guide
/ tour / settings → project list (row, project settings, delete) → create
project → upload buttons → select-all → image rows. Continuing with Tab reaches
the canvas instance list after 348 more stops and focuses `Рамка 1: pig, ручная`,
which selects it — so annotation boxes are reachable by keyboard, each has a
`role="listitem"` and an accessible name.

Focus is always visible: `2.4 px` accent outline plus a 3 px accent shadow ring
on the focused box (`:focus-visible` true), `1.6 px` accent outline on toolbar
and sidebar buttons (`1-keyboard-focus-en-1280.png`). The skip link slides to
`y = 0` and shows its ring when focused.

Escape: settings modal and project-settings modal both close and return focus to
their opener (`Настройки`, `Настройки проекта «Mendeley pose full»` verified via
`document.activeElement`).

### 6. `prefers-reduced-motion: reduce` — **PASS**

- `1-reduced-motion-en-1280.png` — with `prefers-reduced-motion: reduce`
  emulated (`matchMedia(...).matches === true`), the settings sheet opens
  completely: backdrop `opacity: 1`, all rows laid out, no half-open or
  translucent state. `style.css` reduce block makes modals/sheets fade at
  `--dur-instant` (no translate, no scale) and switches/menus land instantly.
- Duration sweep after the mode change: no element keeps a transform *travel*
  transition that changes value; the remaining transitions are 120 ms colour and
  opacity changes (`.status`, toolbar items, row actions). No running keyframe
  animation (`animation-duration > 0` count = 0).
- Skeleton mode toggling under reduce produces the complete state instantly
  (220 points appear in the same frame).

### 7. Console clean, no failed requests on load and after selecting an image — **PASS** (see counts below)

## Findings

### P2-1 — Canvas skeleton mode — 22 name labels per instance make the overlay unreadable on multi-pig frames — pre-existing renderer, now the default view of the imported schema

- Element: `#skeletonLayer` → `.skeleton-label` (one per point, always rendered by
  `_drawSkeletonForBox`), frame `pen_a_side_cluster_keyframes_merged_194.png`,
  10 instances, viewport 1280×900 and 1440×900.
- What is wrong: 220 opaque black labels (`Snout`, `Neck`, `Base left ear`, …)
  are painted on top of each other and over the animals; on the 10-pig frame the
  label stack covers the pigs entirely and hides the skeleton lines. It is not a
  zoom artefact — it is the same at 100 %, 156 % and 244 %.
- Why it matters: the whole point of the imported 22-point schema is to inspect
  pose quality; an annotator cannot see a single joint on a realistic frame. The
  audit could only verify "lines on the animal" for isolated instances.
- Correct fix: render the label only for the hovered/focused point or the
  selected instance (or behind a modifier key), and never more than N labels at
  once. Rendering code is untouched by this change (`js/main.js` diff = 1 line),
  so this is debt the dataset exposes, not a regression.
- Evidence: `1-skeleton-light-ru-1280.png`.

### P2-2 — Project settings → *Схема скелета*: helper text claims the 17-point default is in use — copy contradicts the visible 22-point custom schema

- Element: `#projectKeypointSchemaGroup` help paragraph, project settings modal,
  RU and EN, 1280.
- What is wrong: the text reads *"Отредактируйте ключевые точки для этого
  проекта. Если не сохранять — используется дефолтная 17-точечная."* while the
  same block shows badge `CUSTOM`, `точек: 22` and the imported names. The
  project does **not** fall back to 17 points when the editor is closed.
- Why it matters: a user (or a reviewer) reading that line will conclude the
  imported schema is inactive, and might re-save the table unnecessarily; on a
  project whose schema was imported automatically this is actively misleading.
- Correct fix: make the sentence conditional — keep the 17-point fallback text
  only when no custom schema exists, and use e.g. "сохранённая схема проекта"
  otherwise (string change only; no new key required if reworded).
- Evidence: `1-schema-editor-ru-1280.png`.

### P2-3 — Canvas boxes: invisible 24×24 delete chip accepts clicks in a dense cluster — a plain click can drop an annotation

- Element: `.box-delete` (`position:absolute; top:-12px; right:-12px; 24×24;
  opacity:0; pointer-events:auto`), frame `pen_a_side_…_194.png`, 1280, boxes
  34×40 px at 100 %.
- What is wrong: at `opacity: 0` the chip still receives pointer events, and it
  overlaps the neighbouring boxes of a tight cluster. A single click inside what
  looks like a box body removed one of the 10 instances and flipped the editor to
  *«Есть несохранённые изменения»*, with no confirmation dialog.
- Why it matters: one unnoticed click plus Ctrl+S silently loses an imported
  annotation. This run lost nothing because the change was never saved (DB
  verified unchanged), but the target is invisible and adjacent to a legitimate
  click area.
- Correct fix: `pointer-events: none` on `.box-delete` until the instance is
  hovered or selected (same rule that fades it in), or move the chip outside the
  box hit area with a small offset and keep it visible while the box is selected.
- Evidence: not screenshot-able by nature (the control is only visible on
  hover); reproduced twice on the same frame. Box geometry visible in
  `1-overlay-closeup-light-ru.png`.

## Console and network

- Initial page load (default project 1, both projects listed):
  **0 console errors, 0 warnings, 1 info log** (`[video/capabilities] …` from
  `js/main.js:6707`). API calls on load: `/api/auth/status`,
  `/api/object_classes`, `/api/version`, `/api/keypoint_schema`,
  `/api/sam/status`, `/api/video/capabilities`, `/api/projects`,
  `/api/train/status`, `/api/autolabel/batch/status`, `/api/projects/1/tags`,
  `/api/projects/trash`, `/api/projects/1/trash`,
  `/api/projects/1/images?…`, `/api/models`,
  `/api/projects/1/active_learning` — all `200`.
- After switching to project 2 and selecting
  `pen_a_side_cluster_keyframes_merged_194.png`: **0 console errors, 0 warnings**;
  `/api/keypoint_schema?project_id=2`, `/api/projects/2/images?…`,
  `/api/images/45/annotations`, `/api/images/45/blur_regions` — all `200`.
- Whole session (page load + project switch + 8 frames + settings/schema/theme/
  language/reduced-motion): **448 requests — 425 × 200, 23 × 304 (cached
  thumbnails, `Not Modified`), 0 failures** (no 4xx, no 5xx, no aborted
  requests).
- No CSP violations, no `Mixed Content`, no failed font/icon requests.

## Not verified

- The import itself (zip upload, response fields, `coco_files_selected/skipped`,
  pHash behaviour): the orchestrator ran it; I verified only its result in the
  UI and API. The import modal/flow was not re-run.
- `prepare_training_dataset_pose` output (`kpt_shape: [22, 3]`, `flip_idx`,
  `kpt_names`) and `predict_behavior_from_keypoints` — no UI surface for these in
  this project; the "Поведение / Behavior" selector shows `Не задано` for all 10
  instances because `behavior` is `null` in the data, so acceptance bullets 7 and
  8 are backend checks, not visual ones.
- The COCO/YOLO round-trip (bullet 10) — export side, not reachable from this
  screen without producing files.
- RBAC / annotator-vs-manager schema behaviour (Round 2 delta): this instance has
  no sign-in (`/api/auth/status` returns single-user), so the permission split is
  not observable in the UI.
- Drag interactions (pointer threshold, ghost, keyboard equivalent for a move):
  not part of this brief, not exercised.
- Enter/Space activation on a canvas box: focusing a box already selects it; I
  did not assert what Enter does (it is bound to "accept and next" in this app)
  because pressing it risks committing an annotation on shared data.
- Widths below 1280 and above 1920 — out of scope for this round.
- The `.env`-related findings from `audit-1.md` are irrelevant here (environment
  artifact, already resolved by the orchestrator).
