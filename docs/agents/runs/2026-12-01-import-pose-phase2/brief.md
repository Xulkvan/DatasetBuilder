# Brief — import-pose-phase2 (Phase 2: schema-conflict UX)

- **id:** `2026-12-01-import-pose-phase2`
- **date:** 2026-12-01
- **source:** `docs/import-pose-datasets-plan.md` §6 (Phase 2), §0.1 Phase 2 list,
  §12 table "Phase 2", §9 items 11–12, §10, §14.
- **class:** planned
- **split:** parallel — `server` and `ui` paths are disjoint and the whole
  cross-layer contract is written below.
- **audit:** code + visual + security.
- **base:** `6093f9f` on branch `feat/import-pose-datasets-p2`, worktree
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import-p2`.

## Goal

Before a COCO / YOLO-pose import lands, show how the dataset schema differs from
the project schema and let the user choose: keep the current schema, replace it
with the dataset schema, or cancel. Old keypoints are never deleted or renamed.
A replaced schema is backed up to a file. The legacy `POST /api/projects/{id}/import`
keeps working with `auto`.

## Non-goals

- Do not change `ProjectKeypointSchema.schema_json` (Phase 3).
- Do not rework Phase 1 behaviour beyond what this brief names. `auto` keeps its
  Phase 1 / ADR-0022 meaning: with existing keypoints it never changes the
  schema.
- Do not delete or rename `Keypoint` rows.
- Do not touch `js/main.js`'s drag-and-drop zip path `_importZipViaDrag`: it
  stays on the legacy endpoint (`auto`). Recorded as a known gap.
- Do not add dependencies, `print`, inline styles, `!important`, raw hex,
  `window.*` assignments, emoji.
- Do not touch `docs/design/**`, golden contracts (`AGENTS.md` §2), migrations,
  `models.py`, `version.py`, `package.json`.
- No model inference, training, or downloads.

## Owner decisions already made

1. **`auto` = Phase 1 / ADR-0022** (owner answer, option A): when the project
   already has keypoints, `auto` never changes the schema. The conflict is
   resolved only by the dialog; `replace` only on an explicit user choice.
   `tests/test_keypoint_schema_service.py::test_auto_keeps_the_schema_when_the_project_has_keypoints`
   stays as it is.
2. **Permissions.** All three new routes are `annotation.write` in
   `services/route_permissions.py`. The schema is project configuration and its
   mutation stays guarded by `project.manage` (Phase 1 S-1, ADR-0022 §2.1):
   `commit` with `schema_policy="replace"` (and any request that would let
   `auto` change the schema) requires `project.manage` and answers 403
   `error.importSchemaForbidden` otherwise. `inspect` reports `can_replace`.
   This is not a weakening: the route permission is exactly what the owner
   asked for, the schema-mutating branch keeps the existing stricter gate.
3. **`needs_confirmation`** under decision 1:
   `project_has_keypoints and (bool(diff.added) or bool(diff.removed))`.
   `names_equal` (only order/edges differ) is `false`: no data can be lost.
4. **`recommended_policy`**: `auto` when `needs_confirmation` is false;
   otherwise `replace` when `diff.orphan_keypoint_count == 0`, else `keep`.
   The router downgrades `replace` to `keep` when the caller cannot replace.
5. **Inspect may read `.xml`** in addition to `.json`/`.yaml`/`.yml`/`.txt`:
   CVAT detection needs it. Images are never unpacked (see backend detail).
6. **No version bump.** Append the Phase 2 line to the existing `V16.1.0`
   changelog entry (RU + EN). `version.py`/`package.json` stay as they are.
7. **ADR-0023** records the dialog, the inspect/commit token flow, the
   permission split, the orphan policy and the `auto` decision.
8. **Cancel is one-shot.** A token is consumed by `commit` and `cancel` even
   when the import fails; the client re-uploads.

## Ownership

Every path below belongs to exactly one half. Do not edit a path owned by the
other half.

### `server` — backend-implementer

- `services/keypoint_schema_service.py` (add `count_orphan_keypoints`)
- `services/zip_import_service.py` (`schema_policy`, `inspect_dataset_zip`,
  `IMPORT_CANCELS`, response `orphan_keypoints`)
- `services/route_permissions.py` (3 rules + `can_manage_keypoint_schema`)
- `routers/imports.py` (**new**: inspect / commit / cancel, token store,
  startup cleanup)
- `app.py` (include_router, lifespan cleanup call, delegate `schema_policy`,
  `_can_manage_keypoint_schema` delegates to the shared helper)
- `tests/test_import_inspect_phase2.py` (**new**)
- `tests/test_keypoint_schema_service.py` (one new test)
- `docs/adr/0023-import-schema-conflict-ux.md` (**new**)
- `docs/adr/README.md` (one table row)
- `docs/agents/runs/2026-12-01-import-pose-phase2/implement-backend.md` (report)

### `ui` — frontend-implementer

- `js/ui.js` (`showChoice`; hide `#dialogExtra` in the existing dialogs)
- `index.html` (one `<button id="dialogExtra" hidden>` in `#dialogModal`)
- `js/features/import-dataset.js` (**new**)
- `js/main.js` (`handleImport` becomes a thin wrapper; `main.js` must shrink)
- `i18n.js` (RU + EN keys below)
- `js/changelog.js` (Phase 2 line in the existing `V16.1.0` entry)
- `docs/agents/runs/2026-12-01-import-pose-phase2/implement-frontend.md` (report)

## Cross-layer contract (frozen — do not invent alternatives)

### `POST /api/projects/{project_id}/import/inspect`

Multipart field `file` (zip). Permission: `annotation.write` + project access.
Rate-limited with the existing import limiter. Size-capped by
`config.MAX_IMPORT_BYTES` (content-length pre-check and a streaming cap).

200 response:

```json
{
  "token": "32 hex chars",
  "format": "coco|yolo|cvat|ls|images_only",
  "files": {"selected": ["relative/path.json"], "skipped": ["relative/path.json"]},
  "images": 194,
  "annotations": 1737,
  "incoming_schema": {"source": "coco", "names": ["Snout", "Neck"], "edges": [[0, 1]], "points": 22},
  "current_schema": {"source": "custom|default", "names": ["..."], "points": 17},
  "diff": {
    "current_names": ["..."], "incoming_names": ["..."],
    "names_equal": false, "order_changed": true, "incoming_superset": false,
    "added": ["..."], "removed": ["..."], "matching_names": 3,
    "edges_changed": true, "existing_keypoints": 0,
    "orphan_names": [], "orphan_keypoint_count": 0
  },
  "needs_confirmation": false,
  "recommended_policy": "auto|keep|replace",
  "can_replace": true,
  "unnamed_keypoints": false,
  "warnings": ["import.warn.orphans"]
}
```

`incoming_schema` is `{"source": null, "names": [], "edges": [], "points": 0}`
when the archive carries no schema. `edges` are index pairs derived from the
`parent` relation of the schema dicts.

`warnings` is a list of **i18n keys** (the UI translates known keys, ignores
unknown ones): `import.warn.noSchema`, `import.warn.unnamedKeypoints`,
`import.warn.noMatchingKeypoints`, `import.warn.orphans`,
`import.warn.cocoSkipped`.

Errors: 400 `error.invalidZip` (not a zip), 413 over the size cap, 403
`error.forbidden` (no project access).

### `POST /api/projects/{project_id}/import/commit`

JSON body: `{"token": "<hex>", "schema_policy": "auto|keep|replace"}`.
Permission: `annotation.write` + project access. `replace` additionally needs
`project.manage` (403 `error.importSchemaForbidden`).

- Validates the token: exists, `project_id` matches the path, `user_id` matches
  the caller (`int(user.get("id") or 0)`), not older than 1 hour.
- Unknown token / other project / other user → 404 `error.importInspectInvalid`.
- Expired → 410 `error.importInspectExpired`.
- Missing zip file on disk → 404 `error.importInspectInvalid`.
- Invalid policy → 400 `error.importInvalidPolicy`.
- Runs `_process_dataset_zip(..., can_manage_schema=..., schema_policy=policy)`.
- Deletes the token and the temp zip in `finally` (one-shot).
- 200 response = the Phase 1 response plus
  `"orphan_keypoints": <int>` (keypoints in the project whose name is not in
  the schema in effect after the import). `schema_backup` stays a basename.

### `POST /api/projects/{project_id}/import/inspect/cancel`

JSON `{"token": "<hex>"}`. Same token validation; deletes the token and the zip;
returns `{"status": "cancelled"}`. Unknown/foreign → 404
`error.importInspectInvalid`; expired → 410 `error.importInspectExpired`.

### Token store and cleanup

- `IMPORT_INSPECTIONS: dict[str, dict]` in `routers/imports.py`, entry
  `{"path": str, "project_id": int, "user_id": int, "created_at": float}`,
  guarded by a lock.
- TTL 3600 s; `_cleanup_inspections()` runs at the start of every endpoint and
  unlinks expired zips.
- `cleanup_stale_inspections()` deletes `IMPORT_DIR/_inspect_*.zip` older than
  24 h and clears the store; called once from `app.py` `lifespan`.
- The path is always built by the server as
  `os.path.join(IMPORT_DIR, f"_inspect_{token}.zip")`; the token from the
  request is never used as a path component. Before use, `realpath(path)` must
  start with `realpath(IMPORT_DIR)`.

### Behaviour inside `_process_dataset_zip`

```python
def _process_dataset_zip(zip_path, project_id, db, cancel_event=None,
                         source="upload", can_manage_schema=False,
                         schema_policy=None) -> dict
```

- `policy = schema_policy if schema_policy in ("auto", "keep", "replace") else "auto"`;
  `if not can_manage_schema: policy = "keep"` (fail closed).
- `ensure_project_schema(db, project_id, incoming if matched_stems else [], policy=policy)`.
- `auto` keeps Phase 1 semantics (no change to `ensure_project_schema`'s auto
  branch).
- After the final `db.commit()`, compute `orphan_keypoints` for the schema in
  effect and add it to the response. Keep every existing response field and its
  meaning (`schema_points` is the number of points in effect, not "created").
- `IMPORT_CANCELS: dict[int, threading.Event]` moves to
  `services/zip_import_service.py`; `app.py` imports the same object
  (`from app import IMPORT_CANCELS` must keep working) and the legacy
  `/api/import/cancel` iterates it. The commit route registers its
  `threading.Event` there and pops it in `finally`.

### Inspect implementation (`services/zip_import_service.py`)

`inspect_dataset_zip(zip_path: str, project_id: int, db) -> dict`:

- Reads the archive without unpacking image bytes. Extract into a temp dir under
  `IMPORT_DIR` only entries whose extension is `.json`, `.yaml`, `.yml`, `.txt`,
  `.xml`; apply the zip-slip checks of `_safe_extract_zip` (absolute path,
  drive letter, NUL, `..`, realpath containment) and a byte cap per entry and
  in total. For image entries create **0-byte placeholder files** with the same
  relative name so `_find_yolo_label_dirs` sees the YOLO layout; never write
  image bytes. Cap the placeholder count with the existing extracted-files
  limit.
- Detection and parsing reuse the existing functions (`_scan_coco_files`,
  `_select_coco_files`, `parse_coco_detailed`, `_merge_coco_categories`,
  `_select_dominant_category`, `schema_from_coco_category`,
  `parse_yolo_detailed`, `schema_from_yolo`, `detect_format`).
- `images`: COCO = sum of `len(images)` over the selected files; YOLO = number
  of image entries in the archive; CVAT/LS = 0 unless already known; images_only
  = number of image entries.
- `annotations`: number of parsed boxes (YOLO `meta["annotation_count"]`).
- Never writes to the database; never changes the project.
- Removes its temp dir in `finally`.
- An archive with no annotations returns `format="images_only"` and an empty
  schema, not an error.

## Backend detail

- `routers/imports.py` must be thin: auth, upload/size cap, token store, call the
  service, delete temp files. Business logic lives in the service.
- `services/route_permissions.py`: add, in the annotations-write block,
  ```
  ("POST", "/api/projects/{id}/import/inspect",        "annotation.write"),
  ("POST", "/api/projects/{id}/import/commit",         "annotation.write"),
  ("POST", "/api/projects/{id}/import/inspect/cancel", "annotation.write"),
  ```
  and `def can_manage_keypoint_schema(user) -> bool` (local owner → True;
  otherwise `"project.manage" in ROLE_PERMISSIONS.get(role, frozenset())`).
  `app.py::_can_manage_keypoint_schema` delegates to it; existing call sites
  stay.
- `app.py`: one `include_router` line, one `cleanup_stale_inspections()` call in
  `lifespan`, the delegate forwards `schema_policy`. `app.py` must not grow more
  than these lines.
- `services/keypoint_schema_service.py`: add
  `count_orphan_keypoints(db, project_id, valid_names) -> int` (Keypoint rows of
  non-deleted images whose name is not in `valid_names`; empty list → all rows).
  No other change.
- No new dependencies. No `print`; use `log`/`log_status`.

## Frontend detail

### `js/ui.js` — `showChoice`

```js
export function showChoice({ title, text, note, choices })
// choices: [{ value: string|null, label: string, kind: 'primary'|'ghost'|'danger', autofocus?: boolean }]
// 2 or 3 items, mapped left-to-right onto #dialogCancel, #dialogExtra, #dialogOk
// -> Promise<string|null>  (null on Escape, backdrop click or a null-valued choice)
```

- Reuses `_dialogResolver`/`_closeDialog`/`openModal('dialogModal')`, so focus
  trap and Escape keep working.
- Sets `#dialogTitle.textContent`, fills `#dialogText` with text nodes (`text`,
  then `<br>`, then `note` when present), resets `#dialogText.className = ''`,
  hides `#dialogInputWrap`, clears `data-autofocus` on all three buttons and sets
  it on the chosen one (default: the last non-ghost choice).
- Button classes: `btn btn-primary` / `btn btn-ghost` / `btn btn-danger`.
- Hides `#dialogExtra` when there are 2 choices.
- `_openDialog` and `_openCustomDialog` hide `#dialogExtra` at the start;
  `_closeDialog` hides it, so `showAlert`/`showConfirm`/`showPrompt` and every
  other `#dialogModal` user are unchanged after a `showChoice`.
- No `innerHTML` with data.

### `index.html`

Inside `#dialogModal .modal-actions`, between `#dialogCancel` and `#dialogOk`:

```html
<button class="btn btn-ghost" id="dialogExtra" hidden></button>
```

No `style=`, no `data-i18n` (the label is set at runtime).

### `js/features/import-dataset.js`

```js
export async function runDatasetImport({ file, projectId }) // -> commit response | null
```

- Imports `api`/`csrfHeaders` from `../api.js`, `showChoice`/`openModal`/
  `closeModal` from `../ui.js`, `plural` from `../i18n-format.js`, `haptic` from
  `../utils.js`. Legacy globals through a typed readonly bridge
  (`window.t`, `window.setStatus`, `window.loadImages`,
  `window.loadKeypointSchema`, `window.startOperation`, `window.endOperation`) —
  the `js/features/inspector-guards.js` pattern. No new `window.*` assignment.
- Owns the `#importModal` progress/result DOM (`importTitle`, `importStatus`,
  `importResult`, `importCloseBtn`, `importProgressWrap`, `importProgressFill`,
  `importProgressText`, `importProgressPhase`, `importProgressBar`) exactly like
  the old `handleImport`.
- Flow:
  1. Open `#importModal`, indeterminate progress, `startOperation('import', cancelFn)`.
  2. `POST .../import/inspect` with the file (`AbortController`,
     `csrfHeaders()`).
  3. `needs_confirmation === false` → `POST .../import/commit` with
     `schema_policy = recommended_policy`.
  4. `true` → `showChoice`:
     - body lines from `plural()` families: current, incoming, matching, added,
       removed, orphans; `note` = replace warning + (keep warning when
       `matching_names === 0`) + orphans note + (replace-forbidden note when
       `can_replace === false`);
     - choices: cancel (`ghost`), keep (`ghost`), replace (`danger`); when
       `can_replace === false` only cancel + keep (`keep` is `primary`);
     - `null` → `POST .../import/inspect/cancel` (ignore its errors) → return null;
     - `keep`/`replace` → `POST .../import/commit` with that policy.
  5. Commit: poll `/api/import/status?project_id=` every 500 ms like the old
     code; the cancel button aborts the request and posts `/api/import/cancel`.
  6. Render the result into `#importResult` with DOM nodes / `textContent`
     (format, images, annotations, keypoints imported, skipped outside the
     schema, schema created/replaced with points, backup basename,
     orphan keypoints, unnamed-keypoints warning). No `innerHTML` with server
     data.
  7. On success: `await loadKeypointSchema(projectId, true); await loadImages();`
     and `haptic('success')`.
  8. `finally`: clear the poll, `endOperation()`, show `#importCloseBtn`.
- Errors: 410 → `error.importInspectExpired`, 404 → `error.importInspectInvalid`,
  403 → `error.importSchemaForbidden`, 413 → show `err.detail`, otherwise
  `error.importFailed` + `err.detail`. Cancelled commit (`409` /
  `error.importCancelled` or `AbortError`) shows the existing
  `import.cancelled.text` state, not an error.
- `#importModal` stays open behind the conflict dialog; `openModal` stacks
  z-index, so the dialog is on top. Do not close `#importModal` before the
  choice.

### `js/main.js`

- One import line: `import { runDatasetImport } from './features/import-dataset.js';`
- `handleImport` becomes exactly the thin wrapper from plan §6.4.3 (read
  `#importInput`, clear it, `setStatus(t('toast.pickProject'))` when no project,
  `await runDatasetImport({ file, projectId: currentProjectId })`).
- Delete the old body (~130 lines). `main.js` must end **below 11 933 lines**.
- Leave `_importZipViaDrag` untouched.

### `i18n.js` — keys (RU and EN; no emoji)

Modal:

- `import.schema.title` — «Схема скелета отличается» / "The keypoint schema differs"
- `import.schema.body` — «Датасет приносит свою схему скелета. Выберите, что сделать с текущей схемой проекта.» / "The dataset brings its own skeleton. Choose what to do with the project schema."
- `import.schema.current_one/_few/_many/_other` — «Текущая схема: {n} точка/точки/точек»
- `import.schema.incoming_one/_few/_many/_other` — «Схема датасета: {n} …»
- `import.schema.matching_one/_few/_many/_other` — «Совпало имён: {n}»
- `import.schema.added_one/_few/_many/_other` — «Новых точек: {n}»
- `import.schema.removed_one/_few/_many/_other` — «Старых без пары: {n}»
- `import.schema.orphans_one/_few/_many/_other` — «{n} keypoint станут невидимыми»
- `import.schema.replaceWarning` — «Разметка на изображениях, которые есть в датасете, будет заменена импортом.»
- `import.schema.keepWarning` — «Будет импортировано 0 точек скелета; только рамки.»
- `import.schema.replaceForbidden` — «Заменять схему может только менеджер проекта.»
- `import.schema.keep` — «Оставить текущую» / "Keep current"
- `import.schema.replace` — «Заменить схемой датасета» / "Replace with dataset schema"
- `import.schema.cancel` — «Отмена» / "Cancel"

Result:

- `import.result.keypoints_one/_few/_many/_other` — «Точек импортировано: {n}»
- `import.result.skippedSchema_one/_few/_many/_other` — «Пропущено точек вне схемы: {n}»
- `import.result.schemaCreated_one/_few/_many/_other` — «Схема создана из датасета: {n} …»
- `import.result.schemaReplaced_one/_few/_many/_other` — «Схема заменена схемой датасета: {n} …»
- `import.result.orphans_one/_few/_many/_other` — «Точек вне схемы после импорта: {n}»
- `import.result.backup` — «Резервная копия старой схемы: {name}»
- `import.unnamedKeypoints` — «В датасете нет имён точек: используются kp_1…kp_N, определение поведения для них недоступно.»

Warnings:

- `import.warn.noSchema` — «В датасете нет схемы скелета: будут только рамки.»
- `import.warn.unnamedKeypoints` — same text as `import.unnamedKeypoints`
- `import.warn.noMatchingKeypoints` — «Ни одно имя точки датасета не совпадает с текущей схемой.»
- `import.warn.orphans` — «Часть старых точек станет невидимой; старая схема сохранена в backup.»
- `import.warn.cocoSkipped` — «Часть COCO-файлов пропущена как варианты одной разметки.»

Errors:

- `error.importInspectExpired` — «Временный архив истёк. Загрузите zip снова.»
- `error.importInspectInvalid` — «Загрузка не найдена или принадлежит другому проекту.»
- `error.importSchemaForbidden` — «Нет права менять схему проекта. Выберите «Оставить текущую» или обратитесь к менеджеру.»
- `error.importInvalidPolicy` — «Неизвестная политика схемы.»

RU needs `_one/_few/_many/_other`; EN needs `_one/_other` for every family (the
`t()` fallback would otherwise show RU). Literal `t('key')` calls must exist in
both locales (`tests/test_i18n_contract.py`).

## Acceptance

1. Fresh project (no keypoints): `needs_confirmation=false`, schema is created
   automatically, no dialog.
2. Project with 17 keypoints + a 22-point COCO archive: `needs_confirmation=true`
   and the dialog shows current/incoming/matching/added/removed/orphans counts.
3. `keep`: boxes imported, only names present in the current schema, existing
   keypoints untouched, result says how many were skipped.
4. `replace`: project schema becomes the 22-point dataset schema, all points
   imported, old keypoints remain in the DB (orphans), a backup file exists in
   `BACKUP_DIR`, the response carries `orphan_keypoints`, the result shows the
   backup basename.
5. `cancel`: project unchanged, temp zip and token deleted.
6. Token: foreign project, foreign user, expired token and unknown token are
   rejected; a consumed token cannot be replayed.
7. A Phase 1 Mendeley-style COCO/YOLO-pose import still imports as before
   (`tests/test_import_coco_keypoints.py`, `tests/test_import_yolo_pose.py`,
   `tests/test_import_schema_permission.py`, `tests/test_import_cancel.py`,
   `tests/test_import_cancel_409.py`, `tests/test_smart_import.py`,
   `tests/test_zip_bomb.py`, `tests/test_cvat_real.py` stay green).
8. The legacy `POST /api/projects/{id}/import` still works with `auto`.
9. Browser: light/dark, 1280/1440/1920, RU/EN, keyboard-only (Tab/Shift+Tab,
   Enter, Escape), `prefers-reduced-motion`; `showAlert`/`showConfirm`/
   `showPrompt` still work after `showChoice` (no stray third button).

## Verification (run from the worktree root)

```powershell
$py = 'C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe'
& $py -m pytest -q -m "not slow and not ml"
& $py -m pytest -q tests/test_import_inspect_phase2.py tests/test_keypoint_schema_service.py `
    tests/test_import_schema_permission.py tests/test_import_coco_keypoints.py `
    tests/test_import_yolo_pose.py tests/test_import_cancel.py tests/test_import_cancel_409.py `
    tests/test_smart_import.py tests/test_zip_bomb.py tests/test_cvat_real.py `
    tests/test_i18n_contract.py tests/test_ui_rules.py tests/test_design_tokens.py
& $py -m ruff check .
& $py -m mypy app.py services/ routers/ --ignore-missing-imports | mypy_baseline filter
& $py scripts/check_ui_rules.py
& $py scripts/check_i18n.py
& $py scripts/check_agent_roster.py
node C:\Users\shsak\PycharmProjects\PythonProject\pig_dataset_builder\node_modules\typescript\bin\tsc -p tsconfig.features.json
```

The worktree has no `node_modules`; use the absolute `tsc` above (exit 0).

## Environment

- Windows 11, Python 3.13.1 from
  `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`.
- Demo instance only on `:8010`
  (`powershell -ExecutionPolicy Bypass -File scripts/demo_instance.ps1 -Restart -Python <venv python>`).
  Never start, restart or stop `:8000`. The orchestrator owns the server; a
  child does not start it.
- `DATA_ROOT=%TEMP%\pdb-baseline`, `DB_ENGINE=sqlite`, `AUTH_MODE=local`.
- No model inference, training or downloads.
- Do not run `--write-baseline` for any script.

## Stop conditions

Stop and report `blocked` if: a golden contract would change; `main_js_lines`
would exceed 11 933; a new dependency is needed; a Phase 1 test other than the
one named in this brief must be edited; the two halves would need the same file;
a security decision outside this brief is required; `:8010` cannot start.

## Plan §6 verbatim

# PHASE 2 — UX конфликта схемы

## 6.1 Новые endpoints

**Новый файл:** `routers/imports.py` (не растить `app.py`).

Регистрация: одна строка `app.include_router(_imports_router.router)`
рядом с остальными (`app.py:909-965`).

Права в `services/route_permissions.py`:

```python
("POST", "/api/projects/{id}/import/inspect",        "annotation.write"),
("POST", "/api/projects/{id}/import/commit",         "annotation.write"),
("POST", "/api/projects/{id}/import/inspect/cancel", "annotation.write"),
```

### 6.1.1 `POST /api/projects/{project_id}/import/inspect`

Multipart `file`. Делает:

1. Сохраняет zip в `IMPORT_DIR/_inspect_<token>.zip` (не удаляет).
2. Читает **только** annotation-файлы из zip (JSON/YAML) с лимитом
   размера; изображения не распаковывает.
3. Определяет формат, схему датасета, counts.
4. Считает diff с текущей схемой проекта.
5. Кладёт `{token: {path, project_id, user_id, created_at}}` в
   in-memory store.
6. Возвращает:

```json
{
  "token": "uuid",
  "format": "coco",
  "files": {"selected": ["..."], "skipped": ["..."]},
  "images": 194,
  "annotations": 1737,
  "incoming_schema": {"source": "coco", "names": ["..."], "edges": [[0, 1]]},
  "current_schema": {"source": "custom|default", "names": ["..."]},
  "diff": {
    "names_equal": false,
    "order_changed": true,
    "incoming_superset": false,
    "added": ["..."],
    "removed": ["..."],
    "matching_names": 3,
    "edges_changed": true,
    "existing_keypoints": 0,
    "orphan_names": [],
    "orphan_keypoint_count": 0
  },
  "needs_confirmation": false,
  "recommended_policy": "auto",
  "unnamed_keypoints": false,
  "warnings": []
}
```

`needs_confirmation`:

- `false`, если нет входящей схемы (только рамки);
- `false`, если в проекте нет keypoints;
- `false`, если `incoming_superset` или `names_equal`;
- `true`, если есть существующие keypoints и есть `removed`
  (имена, которые исчезнут из схемы).

### 6.1.2 `POST /api/projects/{project_id}/import/commit`

JSON:

```json
{"token": "uuid", "schema_policy": "keep|replace|auto"}
```

- проверяет token: проект, пользователь, TTL;
- достаёт zip;
- вызывает `_process_dataset_zip` с `schema_policy`;
- удаляет temp zip и token;
- возвращает расширенный ответ Phase 1.

### 6.1.3 `POST /api/projects/{project_id}/import/inspect/cancel`

JSON `{"token": "..."}` → удаляет zip/token, ничего не импортирует.

### 6.1.4 Token store

- module-level `IMPORT_INSPECTIONS: dict[str, dict]`;
- TTL 1 час; при каждом inspect/commit — `_cleanup_inspections()`;
- при старте приложения — удалить `_inspect_*.zip` старше 24 часов;
- token — `uuid4().hex`; path строится сервером, не из запроса;
- при рестарте token теряется: UI показывает ошибку и просит повторить.

## 6.2 `schema_policy` в `_process_dataset_zip`

```python
def _process_dataset_zip(..., schema_policy: str = "auto") -> dict:
```

Перед вставкой keypoints:

```python
schema_state = ensure_project_schema(
    db, project_id, incoming_schema, policy=schema_policy
)
```

- `auto` — правила 5.7.3;
- `keep` — не менять; фильтр по текущей схеме;
- `replace` — заменить; backup; фильтр по новой схеме (все точки
  пройдут).

Старый прямой `POST /import` передаёт `auto`.

## 6.3 Старые точки при `replace`

Политика (D6):

1. **Не удалять** строки `Keypoint`.
2. **Не переименовывать**.
3. После смены схемы они не видны UI/training/export, потому что их
   имён нет в `get_keypoint_schema_for_project`.
4. Старую схему сохранить в backup-файл.
5. В ответе: `orphan_keypoints` — сколько строк осталось вне схемы.
6. В модалке: «Старые точки останутся в базе, но станут невидимыми.
   Их можно вернуть, восстановив схему из backup».

Почему не rename: `Left shoulder` + `Right shoulder` → `withers` —
many-to-one; `withers` уже может существовать; обратное преобразование
невозможно.

Почему не delete: необратимо; backup схемы не восстанавливает данные.

Опционально в Phase 3: явное действие «удалить keypoints, которых нет
в текущей схеме» с подтверждением.

## 6.4 UI

### 6.4.1 Примитив `showChoice`

`js/ui.js`:

```js
export function showChoice({ title, text, choices, danger })
// choices: [{ value, label, kind: "primary"|"ghost"|"danger" }]
// -> Promise<value|null>
```

- использует `#dialogModal`;
- в `index.html` добавить третью кнопку `#dialogExtra` рядом с
  `#dialogCancel`/`#dialogOk` (строки ~1267-1281);
- стили — существующие `.btn`, без inline style;
- focus trap/Escape — существующие `openModal`/`trapFocus`.

Альтернатива без нового примитива: два `showConfirm` (replace → confirm
danger → keep) — хуже UX, но меньше кода. Рекомендуется `showChoice`.

### 6.4.2 `js/features/import-dataset.js` (новый)

Экспорт:

```js
export async function runDatasetImport({ file, projectId, onProgress })
```

Поток:

1. `POST .../import/inspect` с файлом; прогресс загрузки.
2. Если `needs_confirmation === false` → `POST .../import/commit`
   с `schema_policy = recommended_policy`.
3. Если `true` → `showChoice`:
   - `keep` → commit `keep`;
   - `replace` → commit `replace`;
   - `null` → `POST .../inspect/cancel`.
4. Показать результат: images, annotations, keypoints, schema
   created/replaced, warnings.
5. Обновить `loadKeypointSchema(projectId, true)` и `loadImages()`.

Тексты модалки:

- заголовок: «Схема скелета отличается»;
- тело: текущая схема N точек / датасет M точек; совпало X; новых Y;
  старых без пары Z (K keypoints станут невидимыми);
- предупреждение: «Разметка на изображениях, которые есть в датасете,
  будет заменена импортом»;
- если пользователь выбирает `keep` и `matching_names == 0` —
  отдельное предупреждение: «Будет импортировано 0 точек скелета;
  только рамки»;
- кнопки: «Оставить текущую», «Заменить схемой датасета», «Отмена».

### 6.4.3 `js/main.js`

`handleImport` (строки 4713-4845) заменить на тонкую обёртку:

```js
import { runDatasetImport } from './features/import-dataset.js';
// ...
async function handleImport() {
  const input = document.getElementById('importInput');
  if (!input.files.length) return;
  const file = input.files[0];
  input.value = '';
  if (!currentProjectId) { setStatus(t('toast.pickProject')); return; }
  await runDatasetImport({ file, projectId: currentProjectId });
}
```

`main.js` уменьшается; новые фичи — в `js/features/`.

### 6.4.4 i18n

Добавить в `i18n.js` RU/EN:

```
import.schema.title
import.schema.body
import.schema.current
import.schema.incoming
import.schema.matching
import.schema.added
import.schema.removed
import.schema.orphans
import.schema.replaceWarning
import.schema.keep
import.schema.replace
import.schema.cancel
import.result.keypoints
import.result.schemaCreated
import.result.schemaReplaced
import.unnamedKeypoints
```

Без эмодзи; оба языка; `scripts/check_i18n.py` — 0.

## 6.5 Тесты Phase 2

Backend:

- `test_import_inspect_no_conflict_when_fresh`;
- `test_import_inspect_conflict_when_names_removed`;
- `test_import_commit_keep_skips_nonmatching`;
- `test_import_commit_replace_creates_orphans_and_backup`;
- `test_import_commit_token_ttl_and_project_scope`;
- `test_import_cancel_deletes_temp_zip`.

UI/ручное:

- модалка на 1280/1440/1920, light/dark, RU/EN;
- клавиатура: Tab/Shift+Tab, Enter, Escape;
- `prefers-reduced-motion`: без анимаций;
- после keep/replace схема в canvas обновляется без перезагрузки;
- отмена не меняет проект.

