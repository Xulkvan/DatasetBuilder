# Quality screen — implementation plan

**Target:** DatasetBuilder, V16 line. Feature lands as a minor release; the
version bump is the owner's decision, not a step in this plan.
**Status:** design approved by the owner (screen model B, golden set inside,
report as export, pilot = 40 frames). Visual contract approved as a clickable
mockup.
**Audience:** an implementing agent with fresh context, working alone or through
the repo's delivery pipeline.

---

## 0. Read this before you write anything

In this order, and do not skip:

1. `AGENTS.md` — the whole file. §2 golden contracts, §4 frontend rules, §6
   backend rules, §7 Definition of Done, §11 forbidden patterns.
2. `docs/design/DESIGN.md` (tokens, density, components), `docs/design/motion-spec.md`,
   `docs/i18n-contract.md`.
3. **The mockup:** `docs/design/mockups/quality-view.html` — open it in a
   browser from `file://`. It is the visual contract: layout, tabs, verdict
   card, charts, dialogs. You are re-implementing it in the app's own modules,
   not inventing a look.
4. The run folder `docs/agents/runs/2026-12-01-quality-view-mockup/` —
   `brief.md` (the mockup's contract), `audit-1.md` and `audit-2.md` (what was
   wrong in the mockup and how it was fixed), `gate.md`. The two deferred P3s
   at the end of §12 are yours to fix.
5. This plan, end to end. Then answer the questions in §9 before coding.

**Environment warning, verified on this machine:** `pytest` does not run.
`python` resolves to `C:\Python315` without `fastapi` (77 collection errors,
`ModuleNotFoundError: No module named 'fastapi'`), and `.venv-mcp` has no
`pytest`. Establish a working interpreter first and record which one you used;
do not install dependencies without the owner's agreement (`AGENTS.md` §6).

---

## 1. What this builds

A project-level **Quality** screen that answers three questions with numbers
instead of impressions:

1. **Before a full autolabel run** — "what will this cost me in manual fixes?"
   A pilot on 40 frames, reviewed by a human, extrapolated with a confidence
   interval.
2. **After a run** — "where is it bad?" A ranked review queue of frames, and
   per-block diagnostics for boxes, keypoints, behaviour and tracking.
3. **Before retraining** — "is a new model worth it?" A frozen golden set,
   real precision/recall/mAP against it, and an A/B of two models on the same
   frames.

It is a **full view**, not a modal: `viewMode = 'quality'` replaces the image
area, the project sidebar stays, the inspector is forced closed.

---

## 2. Locked decisions

| Decision | Value | Consequence |
|---|---|---|
| Carrier | dedicated project view | not a bigger modal; `viewMode` grows a third value |
| Ground truth | golden set grown from the pilot | 40 frames first; the pilot's frames become the first golden set |
| Export | report + CSV are an export of this screen | no separate report page |
| Pilot size | 40 frames (20/40/100 selectable) | stratified by video and by box density |
| Verdict | rule-based with visible reasons | never a single opaque score |
| Keypoints | 17 points, from `config.py:56-74` | bones and L/R pairs derived from `KEYPOINT_SCHEMA`, not hardcoded |
| Charts | hand-written inline SVG | no chart library, no CDN, CSP and offline rules |
| Provenance | ships first, before any metric that depends on it | S1 below |
| Precompute | snapshot table + background job | no heavy work in a request path |

---

## 3. Repo rules that will bite you

Every row below is a real trap found while planning. Read the file before you
touch it.

| Trap | Where | What to do |
|---|---|---|
| `js/main.js` has a ratchet, 373 lines of headroom (11933 now, baseline 12306) | `scripts/check_ui_rules.py`, `scripts/ui_rules_baseline.json` | wiring only: one import line + one install call. Move the view-mode ternaries out of `main.js` into your module. Net growth should be ≤ 0. |
| `viewMode` has exactly two values today; **~50 guards read `viewMode !== 'main'` meaning "we are in trash"** | `js/main.js:873`, `:1939-1980`, and the list of lines in the explore map (`:1155, 1249, 1271, 1273, 1371, 1429, 1692, 1848, 1870, 1892, 2295, 2522, 2550, 2616-2617, 2702, 2801, 2878, 2940-2941, 3195, 3230, 3247, 3257, 3264, 3284, 3299, 4287, 4679, 5007, 5404, 5503, 5878, 6716, 6732, 6894, 7580, 7712, 7724, 7736, 8433, 8443`) | replace the boolean with an explicit `viewMode` switch in `updateSectionUI`, then **walk every listed line** and decide its behaviour in `quality`. A blind third value breaks the trash view, selection, bulk bar and save guards. |
| Locale switch re-renders known views by name | `i18n.js:4107-4137` (`setLang` → `typeof updateSectionUI === 'function'` chain) | add your view to that chain, or the screen keeps Russian after a language switch. |
| RBAC is **fail-closed**: an unlisted route returns 403 | `services/route_permissions.py:349-361`, enforced in `app.py:878-891` | every new GET goes into `_READ_ANNOTATION_WRITE` (`route_permissions.py:203-278`); every new POST into `_RULES` (`:13-98`). Miss it and the feature 403s in team mode only — the bug your local `AUTH_MODE=local` tests will not show. |
| Schema changes use two lists, not Alembic | `app.py:250-295` (`_MIGRATIONS`, tuple `(table, column, ddl)`) and `app.py:402-407` (`_POST_CREATE_MIGRATIONS`, `(name, fn)`) | new columns → `_MIGRATIONS`; new tables/indexes → a `_migrate_*` function. Idempotency is `inspect(engine)` + skip-if-present + swallowed exceptions (`app.py:410-449`). There is **no precedent for `CREATE INDEX`** — write `CREATE INDEX IF NOT EXISTS` for SQLite/Postgres and let the `except` swallow the MySQL duplicate. |
| `confidence = null` currently means "manual", and three systems depend on it | `js/canvas.js:516-518`, `js/keyboard.js:274-281`, `services/image_service.py:449`, `services/export_service.py:527`, `routers/images.py:130` | do not silently change it. Add `origin` + `is_edited`, keep `confidence` as the model score, and migrate the three consumers in the same commit as the writers. |
| `inline_css` is at 286 of 300 | `scripts/check_ui_rules.py` | the new section in `index.html` gets a class, never `style="…"`. |
| `check_i18n.py` fails on any Cyrillic in `js/**` without `t('` on the same line | `scripts/check_i18n.py:87-107` | every string through `t()`; `quality.*` is a free namespace (0 keys today). |
| `pytest -m "not slow and not ml"` filters nothing — the markers are declared but unused | `pytest.ini`, `grep` over `tests/` | do not rely on markers to keep a test fast. Keep expensive tests out of the default run by file choice. |
| No job queue exists | `services/backup_jobs.py:5-25`, `services/pipeline_service.py:22-88` | copy that pattern: module dict + `Lock` + `Event` + daemon thread + SSE endpoint. Do not invent Celery. |
| `services/metrics.py` is Prometheus-only (5 infra counters, no histograms) | `services/metrics.py:42-64` | if you add counters, follow `_make()`; domain numbers do **not** belong there. |
| Legacy `/api/projects/{id}/validate` lives in `app.py:2947-3115`, not in a router | `app.py` | reuse its checks by calling the service, do not copy the code into a router. |

---

## 4. Current state — what exists, what is missing

### 4.1 Endpoints that already aggregate something

| Endpoint | Handler | Returns |
|---|---|---|
| `GET /api/projects/{id}/stats` | `routers/projects.py:271-295` → `services/image_service.py:438-497` | counts, `confidence{manual,low,mid,high}`, `top_suspicious[10]`, `behavior_dist`, `behavior_source_dist`, `track_stats`; 30 s TTL cache |
| `GET /api/projects/{id}/stats.csv` | `routers/exports_csv.py:68-123` | per-image CSV |
| `GET /api/projects/{id}/validate?deep=` | `app.py:2947-3115` | 8 issue types, `issues[:500]`, `unannotated[:200]` |
| `GET /api/projects/{id}/behavior_agreement` | `routers/projects.py:298-335` | Cohen's κ, `po`, `pe`, `labels`, `matrix` — **dead in the UI**, and it runs one keypoint query per annotation |
| `GET /api/projects/{id}/tracks/quality` | `routers/projects.py:338-371` | single-frame tracks, gaps > 3 |
| `GET /api/projects/{id}/skeletons_count` | `routers/ml.py:343-350` | skeleton coverage count |
| `GET /api/projects/{id}/duplicates` | `app.py:1980-2017` | phash duplicate groups |
| `GET /api/videos/{id}/track/metrics` | `app.py:3118-3160` | MOTA/IDF1 via `eval_tracker` — **reuse this, do not reimplement** |
| `GET /api/projects/{id}/agreement_score` | `routers/ml.py:412-450` | persisted `BehaviorValidation` aggregate — dead in the UI |

Also dead and useful to know: `assignment_stats`, `review_queue`,
`active_learning_queue` have no JS consumer. The "dataset quality" button
(`index.html:416-420` → `main.js:11161-11168`) is a shim that opens the
validator modal; `#dataQualityModal` exists with an empty body
(`index.html:2270-2289`).

### 4.2 The gap that gates everything

There is **no provenance**. `Annotation` has no `origin`, no `run_id`, no
`is_edited` (`models.py:66-80`). Autolabel writes boxes with no record of which
model or run produced them (`services/ml_service.py:219-227`,
`services/pipeline_service.py:184-193`, `routers/autolabel_batch.py:157-162`),
and run state is in-memory only (`BATCH_STATE`, `routers/autolabel_batch.py:30-35`;
`PIPELINE_STATE`, `services/pipeline_service.py:22-43`). A human edit erases the
model score (`js/canvas.js:516-518`, `js/keyboard.js:274-281`).

Consequence: today it is impossible to compute "what share of auto boxes did a
human touch", and impossible to compare two models on the same frames. S1 fixes
this and nothing else.

---

## 5. Target architecture

### 5.1 Schema (all additive)

Five columns on `annotations`, four new tables. Nothing is dropped, nothing is
rewritten in place.

```python
# app.py — append to _MIGRATIONS (after line 294), before the closing bracket
    ("annotations", "origin",     "VARCHAR(8) NULL"),          # auto | manual | import
    ("annotations", "run_id",     "INTEGER NULL"),             # -> autolabel_runs.id, no FK
    ("annotations", "is_edited",  "TINYINT(1) NOT NULL DEFAULT 0"),
    ("annotations", "edited_at",  "DATETIME NULL"),
    ("annotations", "edited_by",  "INTEGER NULL"),
```

`run_id` gets **no foreign key**: adding one to an existing table is not
portable across SQLite/MySQL/Postgres through `ALTER TABLE`. Document that in a
comment and clean orphans in the rollback path instead.

```python
# app.py — new _migrate_* functions, registered in _POST_CREATE_MIGRATIONS (:402)
def _migrate_autolabel_runs():
    # id, project_id, kind('pipeline'|'batch'|'single'|'pilot'), model_name,
    # model_path, conf_threshold, iou_threshold, tta, mode, stages, status,
    # started_at, finished_at, created_by, images_total, images_with_boxes,
    # boxes_added, boxes_skipped_dup, error
    # CREATE TABLE IF NOT EXISTS ... ; CREATE INDEX IF NOT EXISTS ix_autolabel_runs_proj
    #   ON autolabel_runs(project_id, started_at)

def _migrate_autolabel_baselines():
    # image_id, run_id, boxes_json, keypoints_json, created_at,
    # reviewed_at, review_seconds   (review timing lives here, not in a 5th table)
    # UNIQUE(image_id, run_id)

def _migrate_gold_snapshots():
    # image_id PK, project_id, boxes_json, keypoints_json, behavior_json,
    # frozen_at, frozen_by, source_run_id

def _migrate_quality_snapshots():
    # id, project_id, computed_at, payload_json, duration_ms, error
    # CREATE INDEX IF NOT EXISTS ix_quality_snapshots_proj
    #   ON quality_snapshots(project_id, computed_at)
```

Follow the two-dialect shape of `_migrate_project_keypoint_schemas`
(`app.py:303-324`): one `if DB_ENGINE == "sqlite": … else: …` branch, wrapped in
`try/except` that logs and continues.

**Also add the ORM side** in `models.py` (new classes + the five columns on
`Annotation`) so tests and services can use the ORM, and extend
`tests/test_migrations.py:7-33` with the new column tuples.

**Backfill** (inside the same `_migrate_*`, once, guarded by
`origin IS NULL`): `confidence IS NULL → origin='manual'`, otherwise
`origin='auto'`. This is deterministic and safe; it does not rewrite
`confidence`.

### 5.2 Provenance write paths — every site, no exceptions

| Site | What to set |
|---|---|
| `services/ml_service.py:219-227` (`_save_autolabel_no_commit`) | `origin='auto'`, `run_id=<current>`, `is_edited=0` |
| `services/ml_service.py:271` (unique-box path) | same |
| `services/pipeline_service.py:184-193` (add + replace) | same, with the run row created before the stage |
| `routers/autolabel_batch.py:157-162` | same |
| SAM (`routers/ml.py` `sam_predict`) and pose application (`_apply_pose_detection_to_anns`) | `origin='auto'`, `run_id=NULL`; pose **adds keypoints**, it does not edit the box — leave `is_edited` alone |
| Manual creation: `POST /api/images/{id}/annotations` (`routers/images.py:586`) | new rows → `origin='manual'` |
| Backup restore (`services/backup_service.py`) and external import (`services/external_import_service.py`, `services/cvat_service.py`) | `origin='import'`; preserve `origin`/`is_edited`/`run_id` when the backup carries them |
| **Any** edit through `save_annotations` | server-side diff (below) |

**Server-side edit detection** in `save_annotations` (`routers/images.py:586`),
because a client flag alone is not trustworthy:

- For an incoming box that carries an existing `id`, compare geometry with the
  stored row: any change to `x/y/w/h/label` beyond `1e-6` → `is_edited=1`,
  `edited_at=utcnow()`, `edited_by=user["id"]`, **and keep `confidence`**.
- A new row created while the image already had auto boxes → `is_edited=1`,
  `origin='manual'`.
- Deleting an auto box is only observable through the baseline (§6.2); the
  deletion itself needs no flag.
- Keep `is_frozen` semantics exactly as they are.

**Frontend:** stop nulling `confidence` in `js/canvas.js:516-518` and
`js/keyboard.js:274-281`. The payload builder is
`js/features/annotation-payload.js` — send `edited: true` for a box the user
moved, resized or relabelled. The server diff is the authority; the flag only
saves work.

**Consumers to migrate in the same commit as the writers:**

- `services/image_service.py:449` — `confidence IS NULL` → `origin='manual'`.
- `services/export_service.py:527` — emit `score` only when
  `origin='auto' and not is_edited`.
- `routers/images.py:130` — `low_conf_count` becomes "auto boxes below the
  project threshold".
- `js/main.js:5392-5396` — the stats modal badge reads `origin` first.

### 5.3 Services

```
services/autolabel_run_service.py   # lifecycle of a run row; no HTTP
services/quality_metrics.py         # pure functions, no DB  (unit-tested)
services/quality_service.py         # DB reads -> metric inputs -> snapshot payload
services/quality_eval.py            # golden matching, AP, edit classification, Wilson
services/quality_jobs.py            # recompute job: state + thread + snapshot (copy backup_jobs.py)
```

Rules: pure maths in `quality_metrics.py` (no `db`, no `Session`, no I/O) so it
is testable without FastAPI; every DB access in `quality_service.py`; routers
stay thin (`validate → check_project_access → service → response`).

### 5.4 API

All under `/api/projects/{project_id}/quality/…`. Register **every** route:

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/quality/overview` | `annotation.write` via `_READ_ANNOTATION_WRITE` | latest snapshot, or `{"status":"empty"}` |
| GET | `/quality/boxes` | same | histogram, sizes, density, duplicates |
| GET | `/quality/keypoints` | same | coverage, per-point visibility, jitter |
| GET | `/quality/behavior` | same | matrix, kappas, flip rate |
| GET | `/quality/tracks` | same | lengths, switches, gaps, coverage |
| GET | `/quality/queue?filter=&limit=&offset=` | same | ranked frames |
| GET | `/quality/runs` | same | run history |
| GET | `/quality/events` | same | SSE for the recompute job |
| GET | `/quality/export.csv` | same | report CSV |
| POST | `/quality/recompute` | `annotation.write` in `_RULES` | starts the job, 409 if running |
| POST | `/quality/pilot/start` | `model.inference` | creates a pilot run on a sample |
| POST | `/quality/pilot/{run_id}/rollback` | `pipeline.run` | deletes that run's annotations |
| POST | `/quality/frames/{image_id}/confirm` | `annotation.write` | marks the pilot frame reviewed; freezes the baseline diff |
| POST | `/quality/gold/{image_id}` / `DELETE` | `annotation.write` | freeze / unfreeze the golden snapshot |
| POST | `/quality/evaluate` | `annotation.write` | score a run against the golden set |

Every handler starts with `check_project_access(db, project_id, user)`
(`services/project_access.py:13`). Add assertions for each new route to
`tests/test_route_permissions_16.py`, and an IDOR case to the style of
`tests/test_idor.py:64`.

Response shape: the snapshot payload is one JSON object per block; the endpoints
return slices of the latest `quality_snapshots` row so the UI never waits on
maths. Include `computed_at` and `stale: true|false` (stale when annotations
changed after `computed_at`).

### 5.5 Recompute job

Copy `services/backup_jobs.py:5-25,117-126` and the SSE endpoint
`routers/backup.py:279-305`:

```python
QUALITY_STATE = {"status": "idle", "project_id": None, "progress": 0.0,
                 "message": "", "started_at": None, "finished_at": None,
                 "error": None, "requested_by": None}
QUALITY_LOCK = threading.Lock(); QUALITY_EVENT = threading.Event(); QUALITY_THREAD = None
```

- `start_quality_recompute(project_id, requested_by)` raises `RuntimeError`
  when a job is already running (same guard as `pipeline_service.py:449-451`).
- The worker opens its **own** `SessionLocal()` and closes it in `finally`.
- Progress is written per block (`boxes 1/6`, …) so the UI shows motion.
- The result is one `quality_snapshots` row; the worker never mutates
  annotations.
- One job at a time per process is enough. Document that two projects recompute
  sequentially; do not build a queue.

### 5.6 Frontend

```
js/features/quality/
  index.js        installQualityView(deps) — the only export main.js imports
  view.js         section mount, tab state, viewMode integration, locale re-render hook
  store.js        snapshot fetch, cache, invalidation on save
  verdict.js      verdict card + reasons dialog
  overview.js     six cards + pain list + video timeline
  boxes.js        threshold slider + worst frames
  keypoints.js    per-point table
  behaviour.js    confusion matrix + kappa cards
  tracks.js       lengths, switches, gaps
  queue.js        filters, ranked list, frame dialog
  golden.js       tiles, freeze, evaluate
  pilot.js        sample picker, run, review, rollback
js/components/chart.js   bar / histogram / line / heatmap / timeline / sparkline (inline SVG)
```

Wiring, in this order:

1. `js/main.js:873` — allow `'quality'` in `viewMode`.
2. `js/main.js:1939-1980` — replace `isTrash` with a `switch (viewMode)`; hide
   `#projects` (`:1956`), `#uploadSection` (`:1964`), `#imagesSection`, and show
   `#qualitySection`; force the inspector closed via
   `js/features/inspector-shell.js` (`data-inspector-open="0"`, `inert`,
   `aria-hidden` — the mechanism already exists, `:204-219`).
3. `js/main.js` imports block (`:32-58`) — one line:
   `import { installQualityView } from './features/quality/index.js';` and one
   call next to `installBlurDraw(...)` (`:10432`). Nothing else in `main.js`.
4. `index.html` — one `<section class="section" id="qualitySection" hidden
   aria-labelledby="qualityTitle">` shell (a heading and an empty container;
   the module builds the rest) and one nav button with
   `data-i18n`/`data-i18n-tooltip`/`data-i18n-aria-label`. No inline styles.
5. `i18n.js:4107-4137` — add the view to the `setLang` re-render chain.
6. `style.css` — one block: `.c-chart*` primitives + `#qualitySection` layout,
   tokens only, dark values for every new surface.

Component contract for `js/components/chart.js`: pure render functions taking
`{ el, data, options }`, returning a cleanup function, no globals, no
`innerHTML` with data, `role="img"` + `aria-label` summarising the chart for
screen readers, and a `prefers-reduced-motion` path that renders the final
state without travel.

Dialogs: reuse the existing modal stack (`js/ui.js`, `js/components/modal.js`).
Do not build a second modal system. Focus must enter the dialog and return to
the opener — the mockup's `P2-3` finding is exactly this bug; do not ship it
again.

Tabs: `role="tablist"` / `role="tab"` / `role="tabpanel"`, roving `tabindex`,
`aria-selected`, arrow-key navigation.

### 5.7 Export

`GET /quality/export.csv` emits one row per metric with
`block, metric, value, unit, computed_at`, plus the queue as a second CSV
(`/quality/queue.csv`). The owner reads these in a spreadsheet; no HTML report
page is built.

---

## 6. Metric definitions

All shares are `0..1` internally, formatted with
`Intl.NumberFormat({maximumFractionDigits: 1})` in the UI (`js/i18n-format.js`).
Percentages never get a hand-typed `%` inside a sentence: use the plural/format
helpers (`docs/i18n-contract.md` §3).

### 6.1 Boxes — no ground truth needed

| Metric | Definition | Where |
|---|---|---|
| Confidence histogram | 18 bins of width 0.05 over `[0,1)`; below-threshold share = `count(confidence < project_conf) / total` | SQL |
| Boxes per frame | median, p10, p90 of per-image counts | SQL |
| Empty frames after a run | images of the run with 0 annotations | SQL |
| Density outlier | video: `count < 0.5 × rolling_median(±15 frames)` or `> 2 ×`; photos: `|z| > 2.5` on `ln(count+1)` | SQL + Python |
| Box size | `side_px = sqrt(w·h) × 640` (letterbox space); "small" = `< 32 px`; log histogram over 8…512 | Python |
| Aspect | `w/h` in letterbox space; flag outside `[0.3, 3.5]` | Python |
| Duplicates in a frame | pairwise `_is_duplicate_box(a, b)` — **reuse `services/ml_service.py:233`** (IoU 0.5 or centre distance 5%) | Python |
| Centre shift | `|Δcentre| / sqrt(w·h)` in % | Python |

### 6.2 Golden evaluation — needs the golden set

**Matching:** greedy by IoU descending, same `label`, IoU ≥ 0.5 (strict run at
0.75 as well). `TP` matched, `FP` unmatched prediction, `FN` unmatched golden
box.

- `precision = TP/(TP+FP)`, `recall = TP/(TP+FN)`, `F1`.
- `AP@0.5`: sweep confidence `0.05…0.95`, all-point interpolation (COCO style);
  state the method in the response so nobody assumes 11-point.
- `median IoU` of matched pairs; centre-shift distribution.
- **Edit classification** (prediction vs frozen baseline, per auto box):

| Class | Rule |
|---|---|
| kept untouched | `is_edited = 0` and matched to golden with IoU ≥ 0.9 |
| moved or resized | `is_edited = 1` and matched with IoU ≥ 0.5 |
| replaced | matched with IoU < 0.5 |
| deleted | no golden box matched |
| added | golden box with no baseline match |

`correction_rate = (moved + resized + replaced + deleted) / boxes_in_baseline`.
Report `added` separately — it is a recall signal, not a fix count.

- **Cost:** `median(review_seconds)` per frame from
  `autolabel_baselines.reviewed_at − created_at`, × frames; report hours.
- **Uncertainty:** Wilson score interval on `correction_rate` at 95 %. With
  n = 40 expect roughly ±7 pp — say so in the UI, do not hide it.

### 6.3 Keypoints

Bones come from `KEYPOINT_SCHEMA` parent→child (`config.py:56-74`, 16 edges);
L/R pairs from `KEYPOINT_FLIP_IDX` (`:78`) or by name suffix.

- Coverage: `annotations with ≥1 keypoint / total`.
- Per-point visibility mean (17 rows).
- Bone length normalised by bbox diagonal; outlier when `> 3 ×` the project
  median for that bone.
- L/R asymmetry `|L−R| / ((L+R)/2)` for ear, knee, hoof, hock pairs.
- Jitter (video): `|Δpoint|` between consecutive frames of the same track,
  divided by the bbox diagonal; median and the share of steps `> 10 %`.
- **OKS with a uniform sigma** `0.05 × bbox diagonal`, plus `PCK@0.1`. Label it
  "OKS (uniform sigma)" in the API and the UI: it is **not** COCO-comparable and
  must not be presented as such.

### 6.4 Behaviour

- Distribution per class and per `behavior_source`.
- Cohen's κ for three pairs: heuristic × classifier, heuristic × manual,
  classifier × manual. Reuse the maths in `routers/projects.py:298-335` but
  **fix the N+1**: one join over `keypoints` for the whole project, not a query
  per annotation.
- Flip rate: share of consecutive frames in a track where the behaviour
  changes; episode-length distribution.
- With golden: per-class precision/recall + confusion matrix (manual × auto).

### 6.5 Tracking

- Track length histogram; single-frame share; share `< 5` frames.
- Gaps `> 3` frames (existing logic, `routers/projects.py:338-371`).
- **ID-switch proxy:** consecutive frames (same `video_id`, `frame_index` diff
  ≤ 2) where two boxes carry different `animal_id` and `IoU > 0.5`.
- Impossible co-occurrence: same frame, different `animal_id`, `IoU > 0.5`.
- Speed outlier: `|Δcentre| / bbox side > 1.0` per frame.
- Coverage: share of the video's frames with ≥ 1 tracked box.
- With golden: MOTA/IDF1 through the existing `eval_tracker`
  (`app.py:3118`), not a new implementation.

### 6.6 Dataset and the retraining verdict

Inputs: class balance, small-object share, per-video spread, phash duplicates
(`/duplicates`), `is_hard` count, `corrected_since_model` (annotations with
`is_edited` and `edited_at >` the active model's training date),
`golden_frames`, `review_coverage`.

Rule, in order, each reason rendered with its number:

1. `recall_on_golden < 0.80` → "model is weak on this domain".
2. `corrected_since_model ≥ 200` → "there is data to learn from".
3. best candidate beats the active model by `> 5 pp` recall at comparable
   precision → "switching is justified".

If (1) is false, the verdict is "no retraining needed" **even if** (2) is true.
If (2) is false, the verdict is "not enough data" regardless of (1). All three
thresholds are constants in `config.py`, named, with a comment saying they are
policy defaults the owner can change.

### 6.7 Queue score

```
score = 100 × ( 0.35·(1 − min_conf)
              + 0.15·is_duplicate
              + 0.25·is_empty
              + 0.10·jitter_norm
              + 0.10·id_switch
              + 0.05·behaviour_disagree )      # clamped to 0…100
```

Weights live in `config.py`. The UI must show **which term fired** as chips
(the mockup does this), so the ranking is explainable. A frame can carry
several chips; the chip counts overlap by design and the screen says so.

---

## 7. Stages

Each stage is a shippable slice: it compiles, passes the gate, and can be
released alone. Do not start a stage before the previous one is merged.

### S1 — Provenance (no UI)

**Goal:** make "what did the model produce, and did a human touch it" a fact in
the database.

**Files:** `app.py` (migrations), `models.py`, `services/ml_service.py`,
`services/pipeline_service.py`, `services/autolabel_run_service.py` (new),
`routers/autolabel_batch.py`, `routers/images.py`, `services/export_service.py`,
`services/image_service.py`, `services/backup_service.py`,
`services/external_import_service.py`, `services/cvat_service.py`,
`js/canvas.js`, `js/keyboard.js`, `js/features/annotation-payload.js`,
`tests/test_annotations_provenance.py` (new), `tests/test_migrations.py`.

**Steps:**
1. Migrations + ORM + backfill; extend `tests/test_migrations.py`.
2. `autolabel_run_service.start_run(...)` / `finish_run(...)`; create the run row
   in `_stage_autolabel` and in the batch worker before the first image.
3. Set `origin`/`run_id` at every write site in §5.2.
4. Server-side diff in `save_annotations`; keep `confidence`.
5. Stop nulling `confidence` in the two legacy files; add `edited` to the
   payload builder.
6. Migrate the three consumers (`image_service`, `export_service`,
   `routers/images.py:130`) and the stats modal badge.
7. Backup/import carry the new fields.

**Tests:** origin is `auto` for autolabel, `manual` for a drawn box, `import`
for a restore; moving a box sets `is_edited` and **keeps** `confidence`;
export omits `score` for edited auto boxes; a second `ensure_schema()` is a
no-op.

**Acceptance:** after one autolabel run, `SELECT origin, count(*) FROM
annotations GROUP BY origin` matches reality; `autolabel_runs` has exactly one
row with plausible counters.

### S2 — Overview (visible value, no ground truth)

**Goal:** the screen answers "where is it bad" the day after a run.

**Files:** `services/quality_metrics.py`, `services/quality_service.py`,
`services/quality_jobs.py`, `routers/quality.py` (new),
`services/route_permissions.py`, `js/features/quality/{index,view,store,verdict,overview,boxes,behaviour,tracks,queue}.js`,
`js/components/chart.js`, `index.html`, `style.css`, `i18n.js`,
`js/main.js` (wiring only), `tests/test_quality_metrics.py`,
`tests/test_quality_api.py`, `tests/test_route_permissions_16.py`.

**Steps:**
1. Pure metrics + unit tests (histogram, density outlier, duplicates, track
   switch proxy, queue score).
2. Service that turns DB rows into the snapshot payload; one row per compute.
3. Job + SSE, guarded against a second run.
4. Routes + permission registration + IDOR test.
5. Chart components (SVG, a11y labels, reduced motion).
6. View, tabs, six cards, pain list, timeline; inspector forced closed.
7. i18n keys in both locales; `setLang` re-render chain.
8. Repoint `openDataQualityModal` (`main.js:11161-11168`) to open the view and
   delete the empty `#dataQualityModal` in the same commit.

**Acceptance:** on a project with a finished run the screen renders all six
cards, the queue filters work, every chart has an accessible summary, RU/EN
both render at 1280 without clipping, and `viewMode` round-trips
`main → quality → main` without losing selection or dirty state.

### S3 — Pilot (the "before" answer)

**Goal:** "how much will I fix by hand" before committing to a full run.

**Files:** `services/quality_service.py` (sample selection),
`routers/quality.py` (start/rollback/confirm), `services/autolabel_baseline.py`
or a section of `quality_eval.py`, `js/features/quality/pilot.js`,
`js/features/quality/golden.js` (tiles), `tests/test_pilot.py`.

**Steps:**
1. Sample selection: stratified by `video_id` and by box-density decile, seeded
   with `Project.random_seed` (`models.py:22`), deterministic and reproducible.
2. `start`: create a `kind='pilot'` run, autolabel only those images, write a
   baseline row per frame (`boxes_json`), never touch other frames.
3. Review: opening a pilot frame sets `created_at`; "confirm" sets
   `reviewed_at` and computes the diff (§6.2), storing the classification.
4. Rollback: delete annotations of that `run_id` (and their keypoints) in
   chunks, `commit`, then nothing on disk — the rule "DB first, disk second"
   has nothing to delete here. Refuse to roll back a run that already has
   confirmed frames unless the caller passes `force=true`.
5. Estimate: correction rate + Wilson interval + hours, rendered in the verdict
   card with the sample size visible.

**Acceptance:** a pilot on 40 frames produces a verdict card with a range, and
"Откатить пилот" leaves the project's annotation count exactly as before
(assert in a test).

### S4 — Golden set and real scores

**Goal:** precision/recall/mAP/OKS against frozen human truth.

**Files:** `services/quality_eval.py`, `routers/quality.py`
(freeze/unfreeze/evaluate), `js/features/quality/golden.js`,
`tests/test_golden_eval.py`.

**Steps:**
1. Freeze: snapshot boxes + keypoints + behaviour into `gold_snapshots`;
   unfreeze deletes the row.
2. Evaluate a run against the snapshots: matching, PR/AP, median IoU, centre
   shift, OKS (uniform sigma), per-class confusion.
3. Store the result on the run (`quality_snapshots` or a `run_metrics` JSON
   column — pick one, do not duplicate).
4. Golden tab: tiles, freeze/unfreeze, evaluation table, "Оценить прогон".
5. Guard: editing a frame that has a golden snapshot does **not** change the
   snapshot; the UI shows "эталон заморожен 01.12.2026" and offers
   "перезаморозить".

**Acceptance:** two runs of the same model on the same golden set give the same
numbers; a deliberately corrupted run (boxes shifted by 5 %) shows a lower
median IoU and recall.

### S5 — Model comparison and the retraining verdict

**Goal:** "should I retrain", with evidence.

**Files:** `services/quality_eval.py` (A/B), `routers/quality.py` (compare),
`js/features/quality/pilot.js` or a new `models.js`,
`js/features/quality/verdict.js`, `routers/models.py` (show the project score
next to a model), `tests/test_model_compare.py`, `tests/test_quality_verdict.py`.

**Steps:**
1. Compare two runs on the golden set: recall, precision, median IoU,
   correction rate, per-block delta.
2. Verdict rules from §6.6 with thresholds in `config.py`.
3. Model list gains "оценка на этом проекте" (from the latest evaluation), next
   to the training mAP from `results.csv` — and a one-line note that val mAP is
   not this number.
4. "Сделать активной" stays where it is (`routers/models.py:88`); the screen
   only links to it.

**Acceptance:** a project with two evaluated runs shows both and highlights the
better one; the verdict text names the rule that fired.

---

## 8. Non-goals

- No new chart library, no CDN, no build step.
- No change to the model contract: 640×640 letterbox, normalised coordinates
  (`AGENTS.md` §2). Nothing here reads or writes `original_*`.
- No change to `letterbox`, export metadata, trash semantics, RBAC rules or CSP.
- No ML inference, training or dataset re-encoding inside this feature — the
  pilot calls the existing autolabel service, nothing new.
- No dashboard for the sake of it: **a chart that does not end in a decision
  (a verdict line or a "show me these frames" action) does not ship.**
- No reimplementation of `/validate`, `/duplicates`, MOTA/IDF1 or the existing
  κ maths.

---

## 9. Stop conditions — ask the owner, do not guess

1. A golden contract from `AGENTS.md` §2 would have to change.
2. `main_js_lines` would exceed the baseline, or the `viewMode` audit finds a
   guard whose `quality` behaviour changes user-visible semantics in the editor.
3. A new dependency, a non-additive migration, or a security relaxation is
   needed.
4. The pilot rollback would have to delete files (it should not).
5. `pytest` cannot be made to run and the owner has not agreed to install
   dependencies.
6. A metric cannot be computed without ground truth but the UI would imply it
   can.

---

## 10. Definition of done (per stage)

```powershell
python scripts/check_ui_rules.py        # no counter above baseline
python scripts/check_i18n.py            # 0
npm run typecheck:features              # when js/features/** or js/components/** moved
ruff check .                            # when Python moved
pytest -q -m "not slow and not ml"      # or the repo's working interpreter
pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
python scripts/check_agent_roster.py    # unchanged, but it is in the list
```

Plus, for anything visible: browser check at 1280/1440/1920, light and dark,
keyboard-only pass, `prefers-reduced-motion`, RU and EN, and the regression
test for the behaviour.

---

## 11. Open decisions, with recommended defaults

| Question | Default I recommend |
|---|---|
| Where does the run's evaluation live — `quality_snapshots` or a column on `autolabel_runs`? | a `metrics_json` column on `autolabel_runs`: one row per run, no join |
| Does "confirm frame" need a separate table? | no — `reviewed_at`/`review_seconds` on `autolabel_baselines` |
| Threshold defaults (recall 0.80, 200 corrected frames, 5 pp) | ship them as `config.py` constants with a comment; the owner can change one number |
| What happens to the existing stats modal? | keep it, add one link to the new view |
| Should the queue be able to bulk-select frames? | not in S2; the editor already has selection and bulk actions |
| Do we keep `/behavior_agreement`? | keep the route, fix its N+1, and have the new screen call the fixed service instead of the route |

---

## 12. Appendix

### 12.1 Mockup fixture (for comparing the real screen against the approved one)

Project «Загон-2 · камера 3», 1 video, 2 400 frames, 26 118 boxes, active model
`yolov8s-pig-v3.pt` (18.11.2026), run 29.11.2026 14:12 (conf 0.45, IoU 0.5,
TTA off): 214 frames without boxes, 88 duplicates dropped, 6.2 % below
threshold. Pilot 40 frames: +482 boxes, 96 % frames with objects, 2.1 s/frame,
22 % of boxes touched (13 shift / 4 resize / 3 delete / 2 add), interval
19–27 %, ≈1.4 h for 2 400 frames. Golden 40 frames: precision 0.91, recall
0.48, F1 0.63, mAP@0.5 0.52, median IoU 0.78, centre shift 4.2 %. Tracks: 187,
21 single-frame, 34 % shorter than 5, 41 gaps, 14 ID-switch suspicions, 87 %
coverage. Skeletons: 61 % coverage, jitter 3.1 % of diagonal, 7.8 % frames with
a jump > 10 %. Behaviour: lie 46 / stand 27 / walk 12 / eat 9 / drink 6,
κ 0.62 and 0.71, flip 9.4 %. Queue 312 = 96 empty + 88 duplicates + 121 low
conf + 34 jumps + 14 ID switches + 27 behaviour (overlaps allowed).

Real numbers will differ; the **relationships** must hold (queue chips overlap,
`kept + below = 100` on the threshold slider, matrix rows sum to the class
totals).

### 12.2 Two deferred findings from the mockup audit

Fix them while you implement, they are both in the mockup's own code and in
`docs/agents/runs/2026-12-01-quality-view-mockup/audit-2.md`:

1. `quality-view.html:2097` closes a `<th>` with `</td>` — invalid markup in the
   queue row template. In the real implementation this becomes a real table
   with correct cells.
2. The row-wide `::after { inset: 0 }` overlay makes the score and chip cells
   unselectable by drag. In the real implementation use a stretched button
   (`position: absolute; inset: 0`) on the *action* cell only, or make the whole
   row a `<button>` — but keep the filename selectable.

### 12.3 What the reviewer will check first

The verdict card's numbers against the tabs behind it, the queue's chips against
the frame dialog they open, and whether the screen survives `viewMode`
round-trips without losing the editor's unsaved state. Build those three before
polishing anything else.
