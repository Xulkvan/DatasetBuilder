# behavior-v2-s1

- **Id:** 2026-12-13-behavior-v2-s1
- **Date:** 2026-12-13
- **Source:** plan `docs/behavior-v2-plan.md` §`S1`
- **Class:** planned
- **Split:** server
- **Audit plan:** code+security
- **ADR:** not required
- **Base commit:** `568e0c9` (V16.2-Beta: behavior engine v2 plan)

## Goal

One deterministic way to turn `(keypoints, bbox, motion)` into a fixed set of
scale- and shift-invariant numbers exists in `services/behavior_geometry.py`;
every behaviour HTTP endpoint lives in one domain router `routers/behavior.py`
with the same byte-identical paths; three shipped bugs are closed (bbox never
reaches the predictor, the calibration endpoint writes the wrong project's
settings from the UI's point of view, the annotation saver erases
`behavior_source`); and the server stores `manual` when a human changes a
label. Predictions themselves do not change (rules and the ML model are S2/S3),
but `scripts/behavior_eval.py` and the committed fixture
`tests/fixtures/behavior_project31.json` make the current accuracy measurable
offline, read-only, against project 31.

## Non-goals

Quoted from the plan's `S1 → Не-цели`:

- Не менять правила, пороги и `predict_behavior_from_keypoints`
  (это S2).
- Не менять набор ML-признаков — иначе старый `.pkl` перестанет
  загружаться раньше S3. Допустимо только добавить параметр
  `canonical_by_name` (задача 21).
- Не переносить чужие домены (`streams`, `validate_behavior`).

Additional non-goals stated by the orchestrator:

- No new HTTP path, no changed path string, no changed response body of a moved
  endpoint. `app.openapi()` must contain each moved path exactly once.
- No migration, no new dependency, no golden contract (`AGENTS.md` §2) touched.
- No UI, JS, CSS, `i18n.js` or `docs/design/**` change.
- Do not remove `services.behavior_service._get_stable_center`: it is still the
  documented centre helper and stays importable (it is currently called only by
  `services/motion_service.py`).
- Do not touch `services/pipeline_service.py`, `services/route_permissions.py`
  or `services/keypoint_schema_service.py` unless step 23 proves a moved path is
  unlisted; report instead of editing.

## Ownership

Every path below is `server`.

- `server` — `services/behavior_geometry.py` (create) — the measurement layer
- `server` — `services/motion_service.py` — `torso_center`, `dt_sec`
- `server` — `config.py` — the seven `BEHAVIOR_*` constants from the stage
- `server` — `scripts/behavior_eval.py` (create) — offline, read-only eval
- `server` — `routers/behavior.py` (create) — the moved endpoints
- `server` — `app.py` — delete the moved handler and the local duplicate schema,
  mount the router; the file must shrink
- `server` — `routers/ml.py` — delete `behavior_audit`, `calibrate` POST/DELETE,
  `thresholds`
- `server` — `routers/projects.py` — delete `train_classifier`,
  `classifier_meta`
- `server` — `schemas.py` — only if something is genuinely missing; the model it
  must be reused from is already correct
- `server` — `routers/images.py` — `behavior_source` derivation in
  `save_annotations`
- `server` — `services/behavior_service.py` — `canonical_by_name` in
  `_behavior_features` and `_try_classifier`; nothing else
- `server` — `services/route_permissions.py` — verify only (see non-goals)
- `server` — `tests/test_behavior_geometry.py` (create)
- `server` — `tests/test_motion_time.py` (create)
- `server` — `tests/test_behavior_api.py` (create)
- `server` — `tests/test_behavior_source.py` (create)
- `server` — `tests/fixtures/behavior_project31.json` (create, generated)
- `server` — `docs/agents/runs/2026-12-13-behavior-v2-s1/implement-backend.md`
  (create, your report)

Read-only for this task: `docs/behavior-v2-plan.md`, this brief,
`docs/design/**`, `docs/adr/**`, `tests/test_behavior.py`,
`tests/test_behavior_bbox.py`, `tests/test_behavior_aliases.py`,
`tests/test_keypoint_canonical.py`, `tests/test_motion_contract.py`,
`tests/test_idor.py` (they must stay green; if one must change, that is a
deviation to report, not an edit to make silently).

## Cross-layer contract

none — server only. The HTTP contract is frozen by the stage: same method, same
path, same response keys for every moved endpoint.

## Verified facts

All measured by the orchestrator at `568e0c9` on this machine, 2026-12-13.

**Runtime and data**

- `py -3.13` is 3.13.1 and has `sqlalchemy 2.1.4`, `fastapi`, `sklearn`,
  `pytest 9.2.0`, `ruff 0.17.6`, `dotenv`. Plain `python` on PATH is **3.15 and
  has no packages** — never use it.
- The application database is **MySQL** (`DB_ENGINE=mysql`, `DB_NAME=pig_dataset`,
  `localhost:3306`) loaded from `.env` by `database.py`. It is reachable
  read-only from this machine.
- Project 31 «Свиньи_практика» exists: 24 images, 24 labelled annotations —
  `stand` 13, `eat` 10, `walk` 1 — all with `behavior_source IS NULL`. This is
  exactly the plan's §1 dataset.
- `tests/conftest.py` forces `DB_ENGINE=sqlite` + a temp `DB_PATH` + `DATA_ROOT`,
  so pytest never touches MySQL.
- `models/behavior_clf_project_31.pkl` and its `.meta.json` already exist, so
  `predict_behavior_from_keypoints` currently prefers the classifier for project
  31. A `--engine legacy` evaluation must therefore call the **legacy heuristic**
  explicitly, not the public wrapper.

**Bug 1 — bbox never reaches the predictor**

- `app.py:1748-1751` declares a local `class PredictBehaviorIn(BaseModel)` with
  only `keypoints` and `animal_id`; it shadows `schemas.py:193-196`, which does
  have `bbox: Optional[dict]`. `app.py:1748` imports `BaseModel`/`Field`, so the
  shadow is real, not a stale comment.
- `app.py:1769` `_bbox = getattr(payload, "bbox", None)` is therefore always
  `None`, and `services/behavior_service.py:342-348` then sets
  `deprecated: true` + a `warning` and skips the bbox-relative thresholds at
  `128-138`.
- `services/behavior_service.py:324-326` and `346-348` already write
  `diag["bbox_provided"]`, so acceptance 17/18 are provable without touching the
  service.

**Moved handlers (exact current locations)**

| Handler | Location |
|---|---|
| `predict_behavior` | `app.py:1753-1776` |
| `behavior_audit` | `routers/ml.py:157-188` |
| `calibrate` POST | `routers/ml.py:191-195` |
| `calibrate` DELETE | `routers/ml.py:197-210` |
| `thresholds` GET | `routers/ml.py:212-229` |
| `train_classifier` | `routers/projects.py:1171-1184` |
| `classifier_meta` | `routers/projects.py:1211-1219` |

- Router mount block: `app.py:935-995` (`from routers import system, projects,
  tags, images, ml` at 935, one `include_router` per router below).
- `predict_behavior` currently has **no** `get_current_user` dependency and no
  `check_image_access`; its only guard is the RBAC middleware.
- `routers/ml.py:177` passes `db=db` and `bbox=bbox` to
  `predict_behavior_from_keypoints`; `app.py:1770` passes neither `db` nor
  `canonical_by_name`, which is why the ADR-0025 override map is skipped on the
  predict path.

**Bug 5 — `behavior_source` is erased**

- `routers/images.py:588` `save_annotations`. Update branch writes
  `ann.behavior_source = getattr(a, "behavior_source", None)` at `701`; create
  branch at `722-723`. The frontend does not send the field, so every save
  writes `NULL` over the stored source.
- `schemas.py:61-66` validates the value against
  `('heuristic', 'manual', 'classifier')`; anything else becomes `None`.
- `routers/images.py` `smart_copy_from` (`989-1067`) and `app.py`
  `copy_annotations` do not copy `behavior_source`. **Out of scope** — do not
  change them.

**Bug 6 — the classifier ignores canonical overrides**

- `services/behavior_service.py:418` `def _behavior_features(keypoints, bbox=None)`
  calls `_kp_lookup(keypoints)` at `424` without `canonical_by_name`.
- `services/behavior_service.py:488` `def _try_classifier(project_id, keypoints, bbox)`
  calls `_behavior_features(keypoints, bbox)` at `497`.
- `_kp_lookup(keypoints, canonical_by_name=None)` is at `93-102` and already
  forwards to `canonical_keypoints(..., canonical_by_name=...)`
  (`services/keypoint_aliases.py:133-181`, `dict[str, str]` raw name → canonical
  name).
- `predict_behavior_from_keypoints` resolves the overrides at `304-312` via
  `services.keypoint_schema_service.canonical_overrides_cached(db, project_id)`
  and passes them only to the heuristic (`315-317`).

**Motion**

- `services/motion_service.py:11-51` `_check_motion`: returns `None` for a
  non-int animal id, an image without `video_id`/`frame_index`, no current
  annotation for that animal id, or no previous frame within
  `max_frames_back=10`. Returns `delta`, `from`, `to`, `frame_gap`,
  `center_source`, `bbox_moved_ratio` (`44-51`).
- The centre comes from `behavior_service._get_stable_center`
  (`behavior_service.py:109-121`), whose name set is
  `{'nose','withers','mid_spine','hip','neck'}` — the head is inside the centre.
  That is the defect §3.3 fixes; the bbox fallback needs an `Annotation` row
  (`119-121`).
- `motion_service.py:8` imports `_get_stable_center` from `behavior_service`;
  `_check_motion_batch` (`54-132`) also uses it. `_check_motion_batch` is called
  by `routers/tracks.py:247`; do not change its contract.
- `ImageModel` has `timestamp_sec` and `frame_index`; `Video` has `fps`
  (`models.py:118`). `Annotation` has no timestamp.
- Callers of `_check_motion`: `app.py:1765`,
  `services/pipeline_service.py:337`, and a monkeypatched copy in
  `tests/test_pipeline_no_video.py:12-16` that only counts calls.
- `tests/test_behavior_bbox.py::TestCheckMotionBboxRatio` (`61-116`) has **no
  keypoints** in its annotations, so it exercises the bbox fallback only — a
  torso centre must keep that path working.

**Permissions**

- `services/route_permissions.py` already registers every S1 path: `47`
  (`POST /api/images/{id}/predict_behavior`), `48` (`train_classifier`), `49` +
  `191` (`calibrate` POST, duplicated — harmless, first match wins), `182`
  (`behavior_audit`), `192` (`calibrate` DELETE), `244-246` (GET
  `behavior_agreement`, `classifier_meta`, `thresholds` inside
  `_READ_ANNOTATION_WRITE` → `annotation.write`), `311` (duplicate of 47).
  `validate_behavior` is a different domain and is not moved.
- RBAC is **not** in `security.py`; it is `app.py`'s
  `@app.middleware("http") _global_auth_middleware` (`829-933`), which asks
  `match_permission(method, path)` (`904-909`) and fails closed with 403
  `Route not registered in RBAC` for any unlisted `/api/` path (`911-916`). So a
  new path would 403 **even in local mode** — this is why no path may change.
- `services/keypoint_schema_service.canonical_overrides_cached(db, project_id)`
  is the override map source and is already cached + invalidation-tested by
  `tests/test_keypoint_canonical.py`.

**Existing tests that constrain this change**

- `tests/test_behavior.py` imports `predict_behavior_from_keypoints` **from
  `app`** (`from app import ...`). Keep the module-level import in `app.py`.
- `tests/test_behavior_bbox.py` imports from `services.behavior_service` and
  asserts `diag.bbox_provided` behaviour for a 16:9 and a 1:1 frame.
- `tests/test_behavior_audit_thresholds.py` drives `TestClient(app)` against
  `POST /api/images/{id}/behavior_audit` and expects project thresholds to apply.
- `tests/test_motion_contract.py` is a **front-end motion-design** test (tokens,
  transitions), unrelated to `services/motion_service.py`. It must still pass.
- `tests/test_keypoint_canonical.py` covers ADR-0025 end to end, including that a
  prediction without a session opens no session.
- `tests/fixtures/` currently holds only `.gitkeep` and `sample_full_backup.zip`.

**Size**

- `app.py` 3475 lines, `js/main.js` 11803 (hard maximum 12306), `config.py` 344,
  `routers/ml.py` 462, `routers/images.py` 1067, `routers/projects.py` 1280,
  `schemas.py` 196, `services/behavior_service.py` 589,
  `services/motion_service.py` 132, `services/route_permissions.py` 405.

## Acceptance

Quoted from the plan's `S1 → Acceptance`, then the orchestrator's reading of
each:

1. Все тесты S1 зелёные: новые и существующие (`test_behavior*`,
   `test_keypoint_canonical`, `test_idor`).
2. `python scripts/behavior_eval.py --project 31 --engine legacy`
   печатает `agreement` в диапазоне 0.15–0.20 (зафиксировать точное
   число в gate).
3. `tests/fixtures/behavior_project31.json` содержит 24 записи,
   23 из них с `nose` и хотя бы одной точкой спины.
4. Предсказания не изменились: `predict_behavior_from_keypoints` не
   тронут, `git diff services/behavior_service.py` — только
   `canonical_by_name`.
5. `grep -c "def predict_behavior" app.py` → 0; `app.py` стал короче.
6. `grep -c "behavior/calibrate" routers/ml.py` → 0.
7. bbox-тест зелёный (баг 1 закрыт).
8. `behavior_source` пишется как `manual` при ручном изменении (баг 5).
9. `_try_classifier` видит канонические имена (баг 6).
10. Все маршруты доступны по прежним путям; дублей в OpenAPI нет.
11. `python scripts/check_agent_roster.py` зелёный.

Orchestrator's binding clarifications (these do not widen scope, they make the
bullets checkable):

- The eval script runs on `py -3.13`; the `python` in the acceptance text is
  the interpreter, not a different command. Printing `agree/total` and the
  fraction is required; `4/24 = 0.167` and `4/23 = 0.174` both satisfy the band.
  State in the report which denominator the script uses and why.
- `--engine legacy` means the pre-S2 heuristic
  (`services.behavior_service._predict_behavior_from_keypoints_orig`) fed the
  annotation `bbox` exactly as `services/pipeline_service.py` does, with motion
  taken the way `predict_behavior` takes it (only when `animal_id` is set and the
  image belongs to a video). Say explicitly in the report whether motion was
  included and what it did to the number.
- Acceptance 4's `git diff services/behavior_service.py` means: the only hunk
  changes the two signatures and their internal `_kp_lookup`/`_behavior_features`
  calls. No threshold, no rule, no order, no constant.
- Acceptance 5/6 are `grep`-checkable and the numbers are printed in the report.
- The fixture is generated by `scripts/behavior_eval.py --dump-fixture` from the
  live database, then committed. It is data, not a hand-written test file.

## Verification commands

Run from the repository root with `py -3.13`:

- `py -3.13 -m pytest -q tests/test_behavior_geometry.py tests/test_motion_time.py`
- `py -3.13 -m pytest -q tests/test_behavior_api.py tests/test_behavior_source.py`
- `py -3.13 -m pytest -q tests/test_behavior.py tests/test_behavior_bbox.py tests/test_behavior_aliases.py tests/test_keypoint_canonical.py tests/test_idor.py`
- `py -3.13 -m pytest -q -m "not slow and not ml"` (full fast suite — required,
  because `routers/` and `app.py` moved)
- `py -3.13 scripts/behavior_eval.py --project 31 --engine legacy`
- `py -3.13 -m ruff check .`
- `python scripts/check_agent_roster.py`
- `grep -c "def predict_behavior" app.py`, `grep -c "behavior/calibrate"
  routers/ml.py`, `(Get-Content app.py).Count`
- `python scripts/check_ui_rules.py` and `python scripts/check_i18n.py` — no
  counter may move even though only Python changed

## Preflight numbers (at `568e0c9`, orchestrator)

```
emoji 0 | inline_css 285 | important_css 64 | patch_tags 265
raw_hex_css 48 | cyrillic_html 0 | window_globals 513
main_js_lines 11803 (hard maximum 12306) | i18n 0
app.py 3475 lines (must shrink) | roster clean (8 agents, 7 subagents)
```

The plan's §0.2 block matches these numbers exactly.

## Environment

- `:8000` is the owner's instance and is never touched. `:8010` is not needed
  for this stage: there is no visual acceptance bullet, and no child starts,
  restarts or stops any server.
- Do not run model inference, training, the full pipeline or model downloads.
  Training a behaviour RandomForest is S3, not S1.
- The only database access allowed is **read-only SELECT** from
  `scripts/behavior_eval.py` against the application database (owner-approved in
  plan §0.4). No `commit()`; `rollback()` and `close()` at the end. `pytest`
  must keep using the sqlite temp database from `tests/conftest.py`.
- Never run `scripts/check_ui_rules.py --write-baseline`.
- Do not commit, amend, stash, rebase, reset or push. Leave the tree dirty.

## Owner decisions already made

From plan §4 (`Решения владельца, принятые в обсуждении (не переоткрывать)`) and
§0.4, as they apply to S1:

1. `:8000` is off limits; e2e only on `:8010`.
2. No YOLO inference, YOLO training or model download.
3. Reading the application DB from `scripts/behavior_eval.py` with `SELECT` only
   is approved; writing is not.
4. Golden contracts (`AGENTS.md` §2) must not change; stop and ask if a stage
   seems to need one.
5. No new dependencies — `scikit-learn` is already in `requirements.txt`.
6. The three bugs (bbox, `drink_thr`, foreign-project settings) are fixed in this
   stage, obligatorily. In S1 the observable parts of that are bug 1 (bbox) and
   bug 5 (`behavior_source`); `drink_thr` and the calibration rewrite are S2 and
   must not be started here.
7. `Annotation.behavior_source` keeps the DB vocabulary
   `heuristic | manual | classifier`; the API string `rules`/`classifier` is S2.
   Do not change the vocabulary.

## Stop conditions

The orchestrator's standing list, plus the stage's own:

- a golden contract from `AGENTS.md` §2 would have to change;
- the brief contradicts `AGENTS.md`, the code or the design docs;
- a non-additive migration, a new dependency, or a security weakening;
- a moved route would need a different path, method or response schema, or would
  break API v2;
- `_check_motion` cannot be made deterministic (video without `fps`, zero
  timestamps) — then record which fallback is used and leave the existing keys
  alone;
- `predict_behavior_from_keypoints` would have to change beyond
  `canonical_by_name`;
- `--engine legacy` measures outside 0.15–0.20 — report the per-frame table, the
  call path and both denominators; do not tune the engine, the thresholds or the
  eval definition to hit the number;
- `app.py` would grow, or `js/main.js` would grow (it must not);
- `tests/test_behavior.py`, `tests/test_behavior_bbox.py`,
  `tests/test_keypoint_canonical.py` or `tests/test_idor.py` would have to be
  edited — that is a design question for S2 and a report to the orchestrator;
- anything outside the file list is needed.

---

## Stage section — verbatim from `docs/behavior-v2-plan.md` §S1

### S1 — Фундамент и баги (измерения, роутер, три бага)

**Класс:** planned · **Split:** server · **Audit:** code+security · **ADR:** не нужен

#### Цель

Появляется один детерминированный способ превратить `(keypoints, bbox,
motion)` в набор чисел, все HTTP-точки поведения живут в одном доменном
роутере, три бага закрыты, сервер различает ручную и машинную метку.
Предсказания **не меняются** (правила и модель трогает S2/S3), но
видимый результат уже есть: bbox доходит до предикта, источник меток
пишется, «калибровка» больше не может уйти в чужой проект.

#### Не-цели

- Не менять правила, пороги и `predict_behavior_from_keypoints`
  (это S2).
- Не менять набор ML-признаков — иначе старый `.pkl` перестанет
  загружаться раньше S3. Допустимо только добавить параметр
  `canonical_by_name` (задача 21).
- Не переносить чужие домены (`streams`, `validate_behavior`).

#### Файлы

- Create: `services/behavior_geometry.py`
- Modify: `services/motion_service.py`
- Modify: `config.py` (константы ниже)
- Create: `scripts/behavior_eval.py`
- Create: `routers/behavior.py`
- Create: `tests/test_behavior_geometry.py`
- Create: `tests/test_motion_time.py`
- Create: `tests/test_behavior_api.py`
- Create: `tests/test_behavior_source.py`
- Create: `tests/fixtures/behavior_project31.json` (генерируется скриптом)
- Modify: `app.py` (удалить перенесённые блоки, локальный дубль
  `PredictBehaviorIn`, добавить `include_router`)
- Modify: `routers/ml.py` (удалить `behavior_audit`, `calibrate`,
  `thresholds`)
- Modify: `routers/projects.py` (удалить `train_classifier`,
  `classifier_meta`)
- Modify: `schemas.py` — переиспользовать существующий
  `PredictBehaviorIn` (в нём уже есть `bbox`, `schemas.py:193-196`)
- Modify: `routers/images.py` (логика `behavior_source`)
- Modify: `services/behavior_service.py` (`_behavior_features` и
  `_try_classifier` принимают `canonical_by_name`)
- Modify: `services/route_permissions.py` — только если перенос открыл
  путь, которого нет в списке (новых путей S1 не добавляет)

#### Константы (`config.py`)

```python
BEHAVIOR_FEATURE_SCHEMA_VERSION = 1   # services/behavior_geometry re-exports it
BEHAVIOR_HEAD_DOWN = 1.0
BEHAVIOR_LIE_HOOF = 0.35
BEHAVIOR_LIE_EXTENT = 1.10
BEHAVIOR_WALK_SPEED = 0.25
BEHAVIOR_ACTIVE_SPEED = 1.00
BEHAVIOR_ACTIVE_DISPLACEMENT = 0.60
```

(все — в единицах «длины торса» и «длины торса/сек», см. §3.2)

#### Задачи

##### A. Измерения и время

1. **Тест: масштаб.** В `tests/test_behavior_geometry.py` фикстура
   `stand_rig` (все якоря, pig стоит). `measure()` на исходных точках и
   на точках, умноженных на 0.5 (и bbox тоже), даёт одинаковые
   `nose_drop`, `hoof_offset`, `body_extent` с точностью `1e-9`.
2. **Тест: сдвиг.** Вычесть `0.1` из всех `x,y` и из bbox → те же
   относительные величины.
3. **Тест: потеря `withers`.** `withers` с `visibility=0.0`;
   `missing` содержит `"withers"`; `body_len` считается по `bbox`;
   `nose_drop` не `None` (есть `hip`).
4. **Тест: пустой вход.** `measure([], None, None)` → все величины
   `None`, `quality == 0.0`; `feature_vector` состоит из `nan`.
5. **Тест: видимость.** Точка с `visibility=0.4` игнорируется.
6. **Тест: канонические имена.** `p1/p2/p3` + `canonical_by_name` →
   измерения считаются как `nose/withers/hip`.
7. **Тест: время.** `motion={"delta":0.1,"frame_gap":2,"dt_sec":2.0}`,
   `body_len=0.2` → `speed == 0.25`; без `dt_sec`, `fps=2.0`,
   `frame_gap=2` → `dt_sec=1.0` → `speed == 0.5`.
8. **Тест: дегенеративная рамка.** `bbox.w==bbox.h==0` не делит на
   ноль.
9. **Тест: порядок признаков.** `len(feature_vector(m)) ==
   len(feature_names())`, значения по индексам соответствуют именам.
10. **Тест: motion по секундам.** В `tests/test_motion_time.py`:
    два кадра с `timestamp_sec` 0.0 и 3.0 → `dt_sec == 3.0`; без
    таймстемпов, `video.fps=2.0`, `frame_gap=2` → `dt_sec == 1.0`;
    `bbox_moved_ratio` по-прежнему присутствует.
11. **Тест: центр без головы.** Кадр с `nose` и `hip`; движение только
    носа (нос сдвинулся, hip нет) → `delta`/`speed` ≈ 0.
12. **Скрипт `scripts/behavior_eval.py`.**
    `--project 31 --engine legacy` печатает: всего рамок, размечено,
    по классам, согласие, матрицу ошибок. `legacy` обязан передавать
    `bbox` аннотации (как это делает pipeline) — иначе число не
    сравнить с «до». `--json` — тот же вывод машиночитаемо.
    `--dump-fixture PATH` сохраняет
    `{annotation_id, image_id, group, behavior, bbox, points:[{name,x,y,visibility}]}`
    для кадров с меткой. Скрипт только читает БД: никаких `commit()`,
    в конце `rollback()` и `close()`.
13. Сгенерировать `tests/fixtures/behavior_project31.json` и закоммитить.
14. **Регрессия:** `pytest -q tests/test_behavior.py tests/test_behavior_bbox.py
    tests/test_behavior_aliases.py tests/test_keypoint_canonical.py` — зелёные.

##### B. Роутер, баги, источник меток

15. **Перенос.** Создать `routers/behavior.py`; перенести
    `predict_behavior` (`app.py:1748-1776`), `behavior_audit`
    (`routers/ml.py:157-188`), `calibrate` POST/DELETE
    (`routers/ml.py:191-210`), `thresholds` GET
    (`routers/ml.py:212-229`), `train_classifier`
    (`routers/projects.py:1171-1184`), `classifier_meta`
    (`routers/projects.py:1211-1219`). Пути — байт-в-байт прежние.
    `app.include_router(behavior.router)`; `app.py` должен уменьшиться.
    Локальный `class PredictBehaviorIn` в `app.py:1748` удалить и
    импортировать `schemas.PredictBehaviorIn` (там уже есть `bbox`).
    У `predict_behavior` добавить `user: dict = Depends(get_current_user)`
    и `check_image_access(db, image_id, user)` — сейчас у точки нет
    явной зависимости, она полагается только на middleware.
16. **Тест: маршруты не задвоены.** `tests/test_behavior_api.py`:
    `TestClient(app)` отвечает 200/400/403 на каждом пути; в
    `app.openapi()["paths"]` каждая точка встречается один раз.
17. **Тест: bbox доходит.** POST `/api/images/{id}/predict_behavior` с
    `bbox` → ответ `diag.bbox_provided is True` и `deprecated`
    отсутствует. (Регрессия бага 1.)
18. **Тест: без bbox.** Тот же запрос без `bbox` → `deprecated is True`,
    `diag.bbox_provided is False`.
19. **Тест: проект берётся из изображения.** Предикт для изображения
    проекта A при активном проекте B использует пороги A (monkeypatch
    `_get_thresholds_cached`, проверить id).
20. **Тест: источник при сохранении.** `tests/test_behavior_source.py`:
    - изменение `behavior` без `behavior_source` → в БД `manual`;
    - изменение `behavior` с `behavior_source="manual"` → `manual`;
    - сохранение без изменения `behavior` → прежний `source` сохранён;
    - создание аннотации с `behavior` → `manual`;
    - `behavior=None` → `source` не выставляется.
21. **Тест: канонические имена в классификаторе.** `_behavior_features` и
    `_try_classifier` принимают `canonical_by_name` и передают его в
    `_kp_lookup`; тест с `{"p1":"nose"}` и подменённым загрузчиком
    возвращает `source="classifier"`.
22. **Тест: доступ.** POST `/api/images/{id}/predict_behavior` без сессии
    → 401/403 (middleware); пользователь без доступа к проекту → 403
    (как в `tests/test_idor.py`).
23. **Права.** Перенесённые пути уже есть в `route_permissions.py`;
    проверить, что middleware не отдаёт 403 на них и что новых
    незарегистрированных `/api/` путей не появилось
    (`grep -n "behavior" services/route_permissions.py`).
24. **Регрессия:** все прежние тесты поведения и `tests/test_idor.py`
    зелёные.

#### Acceptance

1. Все тесты S1 зелёные: новые и существующие (`test_behavior*`,
   `test_keypoint_canonical`, `test_idor`).
2. `python scripts/behavior_eval.py --project 31 --engine legacy`
   печатает `agreement` в диапазоне 0.15–0.20 (зафиксировать точное
   число в gate).
3. `tests/fixtures/behavior_project31.json` содержит 24 записи,
   23 из них с `nose` и хотя бы одной точкой спины.
4. Предсказания не изменились: `predict_behavior_from_keypoints` не
   тронут, `git diff services/behavior_service.py` — только
   `canonical_by_name`.
5. `grep -c "def predict_behavior" app.py` → 0; `app.py` стал короче.
6. `grep -c "behavior/calibrate" routers/ml.py` → 0.
7. bbox-тест зелёный (баг 1 закрыт).
8. `behavior_source` пишется как `manual` при ручном изменении (баг 5).
9. `_try_classifier` видит канонические имена (баг 6).
10. Все маршруты доступны по прежним путям; дублей в OpenAPI нет.
11. `python scripts/check_agent_roster.py` зелёный.

#### Verification

```
pytest -q tests/test_behavior_geometry.py tests/test_motion_time.py
pytest -q tests/test_behavior_api.py tests/test_behavior_source.py
pytest -q tests/test_behavior.py tests/test_behavior_bbox.py \
         tests/test_behavior_aliases.py tests/test_keypoint_canonical.py \
         tests/test_idor.py
python scripts/behavior_eval.py --project 31 --engine legacy
python scripts/check_agent_roster.py
ruff check services/behavior_geometry.py services/motion_service.py \
           scripts/behavior_eval.py routers/behavior.py routers/images.py
```

#### Stop

- Если `_check_motion` нельзя сделать детерминированным (нет `fps` у
  видео, таймстемпы нулевые) — зафиксировать, какой фолбэк используется,
  и не менять существующие поля.
- Если перенос маршрута меняет схему ответа или ломает API v2 —
  остановиться и отчитаться: путь и тело ответа обязаны остаться
  совместимыми.
