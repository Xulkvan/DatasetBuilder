// @ts-check
/**
 * Dataset import with the schema-conflict step (V16.1, import-pose Phase 2).
 *
 * `#importInput` used to post the archive straight to the legacy
 * `POST /api/projects/{id}/import` route. It now inspects the archive first:
 * when the dataset carries a skeleton the project does not have, the user is
 * told how the two differ and picks keep / replace / cancel before anything is
 * written. The legacy route stays in place for drag-and-drop and for the
 * external sources (`_importZipViaDrag`, `_runExternalImport`).
 *
 * The module owns the `#importModal` progress and result panes. It assigns no
 * global: everything it needs from the monolith is read through a typed
 * readonly bridge, exactly like `js/features/inspector-guards.js`. The conflict
 * dialog is passed in (`showChoice` from `js/ui.js`) so this file stays free of
 * the legacy DOM module and the strict project keeps checking only new code.
 *
 * Flow
 * ----
 * 1. `POST .../import/inspect` (multipart) keeps the archive on the server.
 * 2. `needs_confirmation === false` -> commit with `recommended_policy`.
 * 3. `needs_confirmation === true` -> `showChoice` over the schema diff; a
 *    cancelled dialog posts `.../import/inspect/cancel`.
 * 4. `POST .../import/commit` runs the import; the status poll and the toolbar
 *    cancel button behave as they did for the one-shot import.
 * 5. A COCO archive with more than one annotation file adds a checkbox per
 *    candidate to that dialog (and opens it when there is no schema conflict),
 *    so the commit sends `coco_files` instead of trusting the heuristic.
 */

import { currentLang, plural, pluralForm } from '../i18n-format.js';

/**
 * @typedef {Window & typeof globalThis & {
 *   t?: (key: string, params?: Record<string, string | number>) => string,
 *   setStatus?: (message: string, ttl?: number) => void,
 *   loadImages?: () => Promise<unknown>,
 *   loadKeypointSchema?: (projectId?: number | null, force?: boolean) => Promise<unknown>,
 *   startOperation?: (type: string, cancelFn: () => unknown) => void,
 *   endOperation?: () => void,
 *   openModal?: (id: string) => void,
 *   closeModal?: (id: string) => void,
 *   api?: (url: string, opts?: RequestInit) => Promise<any>,
 *   haptic?: (kind: string) => void,
 *   csrfHeaders?: (extra?: Record<string, string>) => Record<string, string>,
 *   loadProjects?: () => Promise<unknown>,
 * }} ImportWindow
 */

/** @type {ImportWindow} */
const w = /** @type {ImportWindow} */ (window);

/**
 * Translate through the legacy dictionary, falling back to the key.
 * @param {string} key
 * @param {Record<string, string | number>} [params]
 * @returns {string}
 */
function t(key, params) {
  try {
    const value = w.t?.(key, params);
    if (value) return value;
  } catch (e) {
    // ignore: the fallback below is deliberately the key
  }
  return key;
}

/**
 * Request headers with the CSRF double-submit token, whatever `api.js` exposes.
 * @param {Record<string, string>} [extra]
 * @returns {Record<string, string>}
 */
function csrf(extra) {
  try {
    const headers = w.csrfHeaders?.(extra);
    if (headers) return headers;
  } catch (e) {
    // fall through to the minimal header set the server also accepts
  }
  return Object.assign({ 'X-Requested-With': 'DatasetBuilder' }, extra || {});
}

/** @typedef {{ source?: string | null, names?: string[], edges?: number[][], points?: number }} SchemaInfo */

/**
 * @typedef {{
 *   current_names?: string[], incoming_names?: string[], names_equal?: boolean,
 *   order_changed?: boolean, incoming_superset?: boolean,
 *   added?: string[], removed?: string[], matching_names?: number,
 *   edges_changed?: boolean, existing_keypoints?: number,
 *   orphan_names?: string[], orphan_keypoint_count?: number,
 * }} SchemaDiff
 */

/**
 * @typedef {{
 *   token: string, format?: string, images?: number, annotations?: number,
 *   files?: { selected?: string[], skipped?: string[] } | null,
 *   incoming_schema?: SchemaInfo, current_schema?: SchemaInfo,
 *   diff?: SchemaDiff, needs_confirmation?: boolean,
 *   recommended_policy?: string, can_replace?: boolean,
 *   unnamed_keypoints?: boolean, warnings?: string[],
 * }} InspectResult
 */

/**
 * @typedef {{
 *   format?: string, imported_images?: number, skipped_duplicates?: number,
 *   failed_images?: number, matched_images?: number, added_annotations?: number,
 *   unmatched_count?: number, keypoints_imported?: number,
 *   keypoints_skipped_schema?: number, schema_created?: boolean,
 *   schema_replaced?: boolean, schema_points?: number,
 *   schema_backup?: string | null, orphan_keypoints?: number,
 *   unnamed_keypoints?: boolean,
 *   is_full_backup?: boolean, project_id?: number, project_name?: string,
 * }} ImportResult
 */

/** @typedef {{ value: string | null, label: string, kind: 'primary' | 'ghost' | 'danger', autofocus?: boolean }} Choice */

/**
 * One COCO annotation file of the inspected archive, as the dialog lists it.
 * @typedef {{ path: string, checked: boolean, group: 'selected' | 'skipped' }} CocoFileCandidate
 */

/**
 * The commit body. `coco_files` is optional: the key is absent unless the user
 * answered the file list, which keeps the server's Phase 1 heuristic.
 * @typedef {{ token: string, schema_policy: string, coco_files?: string[] }} CommitBody
 */

/**
 * The control `showChoice` hands to a body renderer: gate the answers that
 * would proceed (everything but cancel) without taking them out of the tab
 * order.
 * @typedef {{ setConfirmEnabled: (enabled: boolean) => void }} DialogBodyControl
 */

/**
 * The `showChoice` contract from `js/ui.js`, taken as a dependency so the
 * module can be driven by a fake dialog in a test.
 * @typedef {{
 *   title: string, text: string, note: string, choices: Choice[],
 *   render?: (host: HTMLElement, control: DialogBodyControl) => void,
 * }} ChoiceOptions
 */

/** @typedef {(options: ChoiceOptions) => Promise<string | null>} ChoiceAsker */

/**
 * Thrown when the user answers "cancel" in the schema dialog. It is a state,
 * not an error: the project was not touched.
 */
const CANCELLED_BY_CHOICE = new Error('import cancelled by choice');

/**
 * @param {string} id
 * @returns {HTMLElement | null}
 */
function byId(id) {
  return document.getElementById(id);
}

/**
 * The progress/result elements the module drives.
 * @typedef {{
 *   status: HTMLElement | null,
 *   result: HTMLElement | null,
 *   closeBtn: HTMLElement | null,
 *   wrap: HTMLElement | null,
 *   fill: HTMLElement | null,
 *   text: HTMLElement | null,
 *   phase: HTMLElement | null,
 *   bar: HTMLElement | null,
 *   title: HTMLElement | null,
 * }} ImportDom
 */

/** @returns {ImportDom} */
function readImportDom() {
  return {
    title: byId('importTitle'),
    status: byId('importStatus'),
    result: byId('importResult'),
    closeBtn: byId('importCloseBtn'),
    wrap: byId('importProgressWrap'),
    fill: byId('importProgressFill'),
    text: byId('importProgressText'),
    phase: byId('importProgressPhase'),
    bar: byId('importProgressBar'),
  };
}

/**
 * Read `status`/`detail`/`name` off whatever a request threw.
 *
 * The commit call records the raw `detail.key` as well, because the cancel
 * answer (409 `error.importCancelled`) is a state and not an error.
 * @param {unknown} err
 * @returns {{ status: number, detail: string, detailKey: string, name: string }}
 */
function readError(err) {
  const source = /** @type {{
   *   status?: unknown, detail?: unknown, detailKey?: unknown,
   *   name?: unknown, message?: unknown,
   * }} */ (err || {});
  return {
    status: typeof source.status === 'number' ? source.status : 0,
    detail: typeof source.detail === 'string' ? source.detail : '',
    detailKey: typeof source.detailKey === 'string' ? source.detailKey : '',
    name: typeof source.name === 'string' ? source.name : '',
  };
}

/**
 * The server error text: a plain string, or `{key, params, fallback}` translated
 * through the shared dictionary.
 * @param {any} data
 * @returns {string}
 */
function detailText(data) {
  const detail = data && data.detail;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object') {
    if (typeof detail.key === 'string') {
      /** @type {Record<string, string | number>} */
      const params = {};
      if (detail.params && typeof detail.params === 'object') {
        for (const name of Object.keys(detail.params)) {
          const value = detail.params[name];
          if (typeof value === 'string' || typeof value === 'number') params[name] = value;
        }
      }
      const translated = t(detail.key, params);
      if (translated !== detail.key) return translated;
      return typeof detail.fallback === 'string' ? detail.fallback : '';
    }
    if (typeof detail.msg === 'string') return detail.msg;
  }
  return '';
}

/**
 * POST a JSON body and keep the raw `detail.key` on the thrown error.
 * @param {string} url
 * @param {Record<string, unknown>} body
 * @param {AbortSignal} signal
 * @returns {Promise<any>}
 */
async function postJson(url, body, signal) {
  const res = await fetch(url, {
    method: 'POST',
    headers: csrf({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
    signal,
  });
  /** @type {any} */
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) {
    const detail = data && data.detail;
    /** @type {any} */
    const err = new Error('import request failed');
    err.status = res.status;
    err.detail = detailText(data);
    err.detailKey = (detail && typeof detail === 'object'
      && typeof detail.key === 'string') ? detail.key : '';
    throw err;
  }
  return data;
}

/**
 * @param {unknown} err
 * @returns {boolean} true when the request ended because the user cancelled it
 */
function isCancelledError(err) {
  const e = readError(err);
  if (e.name === 'AbortError') return true;
  if (e.status !== 409) return false;
  return e.detailKey === '' || e.detailKey === 'error.importCancelled';
}

/**
 * Drop the inspected archive without importing it.
 * @param {number} projectId
 * @param {string} token
 * @returns {Promise<void>} best effort: the dialog is already gone
 */
async function cancelInspection(projectId, token) {
  try {
    await fetch(`/api/projects/${projectId}/import/inspect/cancel`, {
      method: 'POST',
      headers: csrf({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ token }),
    });
  } catch (e) {
    // non-fatal: the server removes stale archives on its own TTL
  }
}

/**
 * @param {string} format
 * @returns {string}
 */
function formatLabel(format) {
  if (format === 'coco') return 'COCO';
  if (format === 'yolo') return 'YOLO';
  if (format === 'cvat') return 'CVAT XML';
  if (format === 'ls') return 'Label Studio';
  if (format === 'images_only') return t('import.format.imagesOnly');
  return format;
}

/**
 * `Label: value` on one line. Text nodes only: nothing from the server is
 * parsed as HTML.
 * @param {HTMLElement} host
 * @param {string} label
 * @param {string} value
 * @returns {void}
 */
function appendValueLine(host, label, value) {
  const row = document.createElement('div');
  row.textContent = label + ': ';
  const strong = document.createElement('b');
  strong.textContent = value;
  row.appendChild(strong);
  host.appendChild(row);
}

/**
 * A sentence line, skipped when it repeats one already shown.
 * @param {HTMLElement} host
 * @param {string} text
 * @param {Set<string>} seen
 * @returns {void}
 */
function appendTextLine(host, text, seen) {
  if (!text || seen.has(text)) return;
  seen.add(text);
  const row = document.createElement('div');
  row.textContent = text;
  host.appendChild(row);
}

/**
 * The conflict dialog: how the dataset skeleton differs from the project one.
 *
 * Neither the answer nor the body has a primary button: the destructive
 * `replace` is the only coloured answer, and the safe `keep` carries the
 * autofocus, so a bare Enter lands on the answer that cannot lose data.
 *
 * @param {InspectResult} inspect
 * @returns {{ title: string, text: string, note: string, choices: Choice[] }}
 */
function buildSchemaChoice(inspect) {
  const diff = inspect.diff || {};
  const currentPoints = Number(inspect.current_schema && inspect.current_schema.points) || 0;
  const incomingPoints = Number(inspect.incoming_schema && inspect.incoming_schema.points) || 0;
  const matching = Number(diff.matching_names) || 0;
  const added = Array.isArray(diff.added) ? diff.added.length : 0;
  const removed = Array.isArray(diff.removed) ? diff.removed.length : 0;
  const orphans = Number(diff.orphan_keypoint_count) || 0;
  const canReplace = inspect.can_replace !== false;

  const counts = [
    plural('import.schema.current', currentPoints),
    plural('import.schema.incoming', incomingPoints),
    plural('import.schema.matching', matching),
    plural('import.schema.added', added),
    plural('import.schema.removed', removed),
  ];

  const notes = [t('import.schema.replaceWarning')];
  if (matching === 0) notes.push(t('import.schema.keepWarning'));
  // "N points become invisible and the old schema is saved to backup" is only
  // true for the replace answer: promising a backup in a Keep dialog is a lie
  // at the decision point.
  if (orphans > 0 && canReplace) notes.push(plural('import.schema.orphansNote', orphans));
  if (!canReplace) notes.push(t('import.schema.replaceForbidden'));

  const text = [t('import.schema.body'), counts.filter(Boolean).join(' · ')]
    .filter(Boolean).join(' ');

  /** @type {Choice[]} */
  const choices = [
    { value: null, label: t('import.schema.cancel'), kind: 'ghost' },
    // Keeping the project schema is the answer that cannot lose data, so it
    // owns the focus: `Autofocus` is what Enter activates (`showChoice`), and
    // Enter must never replace a schema by accident.
    {
      value: 'keep',
      label: t('import.schema.keep'),
      kind: 'ghost',
      autofocus: true,
    },
  ];
  if (canReplace) {
    choices.push({ value: 'replace', label: t('import.schema.replace'), kind: 'danger' });
  }

  return {
    title: t('import.schema.title'),
    text,
    note: notes.join(' '),
    choices,
  };
}

/**
 * Paint the commit response into `#importResult`.
 *
 * Only facts the import reports: the inspect report's warnings described the
 * archive *before* the decision and then contradicted what actually happened
 * ("no name matches" under a schema that was just created, "saved to backup"
 * under `schema_replaced: false` with no backup file).
 *
 * @param {HTMLElement} host
 * @param {ImportResult} data
 * @returns {void}
 */
function renderResult(host, data) {
  host.textContent = '';
  /** @type {Set<string>} */
  const seen = new Set();

  appendValueLine(host, t('import.result.format'), formatLabel(String(data.format || '')));
  const images = Number(data.imported_images) || 0;
  if (images > 0) appendValueLine(host, t('import.result.images'), String(images));
  const duplicates = Number(data.skipped_duplicates) || 0;
  if (duplicates > 0) appendValueLine(host, t('import.result.duplicates'), String(duplicates));
  const failed = Number(data.failed_images) || 0;
  if (failed > 0) appendValueLine(host, t('import.result.unreadable'), String(failed));
  appendValueLine(host, t('import.result.matched'), String(Number(data.matched_images) || 0));
  appendValueLine(host, t('import.result.added'), String(Number(data.added_annotations) || 0));

  appendTextLine(host, plural('import.result.keypoints', Number(data.keypoints_imported) || 0), seen);
  const skipped = Number(data.keypoints_skipped_schema) || 0;
  if (skipped > 0) {
    appendTextLine(host, plural('import.result.skippedSchema', skipped), seen);
  }
  const schemaPoints = Number(data.schema_points) || 0;
  if (data.schema_created) {
    appendTextLine(host, plural('import.result.schemaCreated', schemaPoints), seen);
  }
  if (data.schema_replaced) {
    appendTextLine(host, plural('import.result.schemaReplaced', schemaPoints), seen);
  }
  if (data.schema_backup) {
    appendTextLine(host, t('import.result.backup', { name: String(data.schema_backup) }), seen);
  }
  const orphans = Number(data.orphan_keypoints) || 0;
  if (orphans > 0) appendTextLine(host, plural('import.result.orphans', orphans), seen);
  if (data.unnamed_keypoints === true) appendTextLine(host, t('import.unnamedKeypoints'), seen);
  const unmatched = Number(data.unmatched_count) || 0;
  if (unmatched > 0) {
    appendTextLine(host, t('import.result.unmatched') + ': ' + String(unmatched), seen);
  }
}

/**
 * The COCO annotation files the dialog may list, in the server's order: the
 * files the heuristic picked first, then the ones it skipped.
 *
 * Pure: no DOM and no i18n, so the ordering and the initial check state are
 * unit-testable. A path appears once; a file the heuristic both picked and
 * skipped counts as picked. Paths are returned exactly as received — they go
 * back to the server as `coco_files`, which only accepts what `inspect`
 * reported.
 *
 * @param {{ selected?: string[], skipped?: string[] } | null | undefined} files
 * @returns {CocoFileCandidate[]}
 */
export function buildCocoFileCandidates(files) {
  /** @type {CocoFileCandidate[]} */
  const candidates = [];
  /** @type {Set<string>} */
  const seen = new Set();
  const add = (/** @type {string[] | null | undefined} */ list,
               /** @type {'selected' | 'skipped'} */ group) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (typeof entry !== 'string' || entry.trim() === '') continue;
      if (seen.has(entry)) continue;
      seen.add(entry);
      candidates.push({ path: entry, checked: group === 'selected', group });
    }
  };
  add(files && files.selected, 'selected');
  add(files && files.skipped, 'skipped');
  return candidates;
}

/**
 * Whether the import dialog must offer the manual file choice: a COCO archive
 * with more than one candidate file. A single-file COCO archive, another
 * format or a full backup keeps the pre-Phase-3 dialog.
 *
 * @param {{ format?: string, files?: { selected?: string[], skipped?: string[] } | null } | null | undefined} inspect
 * @returns {boolean}
 */
export function shouldChooseCocoFiles(inspect) {
  if (!inspect || inspect.format !== 'coco') return false;
  return buildCocoFileCandidates(inspect.files).length > 1;
}

/**
 * "n of m files" through the plural family. `plural()` fills `{n}` only, and
 * the line needs `{total}` too, so the family is resolved here.
 * @param {number} n
 * @param {number} total
 * @returns {string}
 */
function cocoFileCountText(n, total) {
  const key = 'import.files.count_' + pluralForm(currentLang(), n);
  const text = t(key, { n, total });
  return text === key ? t('import.files.count_other', { n, total }) : text;
}

/**
 * Checkboxes for the COCO annotation files of one archive.
 *
 * `showChoice` calls the returned function with the dialog body before the
 * answers are wired, so the count line can gate them: zero checked files means
 * no import, and the line says why. Every row is a `<label>` around a real
 * `<input type="checkbox">` and the path as text, so Tab reaches each box and
 * Space toggles it.
 *
 * @param {CocoFileCandidate[]} candidates
 * @param {Set<string>} chosen checked paths; seeded from the heuristic and read
 *   back after the dialog resolves
 * @param {boolean} withTitle true when the dialog body also carries the schema
 *   text and needs its own heading for the list
 * @returns {(host: HTMLElement, control: DialogBodyControl) => void}
 */
function createCocoFileRender(candidates, chosen, withTitle) {
  return (host, control) => {
    const section = document.createElement('div');
    section.className = 'c-import-files';

    if (withTitle) {
      const heading = document.createElement('div');
      heading.className = 'c-import-files__title';
      heading.textContent = t('import.files.title');
      section.appendChild(heading);
    }

    const hint = document.createElement('div');
    hint.className = 'c-import-files__hint';
    hint.textContent = t('import.files.hint');
    section.appendChild(hint);

    const list = document.createElement('div');
    list.className = 'c-import-files__list';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', t('import.files.title'));

    const count = document.createElement('div');
    count.className = 'c-import-files__count';
    // The line explains a blocked answer; announce it when it changes.
    count.setAttribute('role', 'status');

    const refresh = () => {
      let checked = 0;
      for (const candidate of candidates) {
        if (chosen.has(candidate.path)) checked += 1;
      }
      count.textContent = checked === 0
        ? t('import.files.empty')
        : cocoFileCountText(checked, candidates.length);
      count.classList.toggle('is-empty', checked === 0);
      control.setConfirmEnabled(checked > 0);
    };

    for (const candidate of candidates) {
      const row = document.createElement('label');
      row.className = 'c-import-files__row';

      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'c-import-files__check';
      box.checked = chosen.has(candidate.path);
      box.addEventListener('change', () => {
        if (box.checked) chosen.add(candidate.path);
        else chosen.delete(candidate.path);
        refresh();
      });

      const path = document.createElement('span');
      path.className = 'c-import-files__path';
      path.textContent = candidate.path;

      row.appendChild(box);
      row.appendChild(path);
      list.appendChild(row);
    }

    section.appendChild(list);
    section.appendChild(count);
    host.appendChild(section);
    refresh();
  };
}

/**
 * A files-only question: the archive has several COCO JSONs and nothing to ask
 * about the schema. Cancel keeps the project untouched; Import commits the
 * checked files.
 * @returns {ChoiceOptions}
 */
function buildFilesOnlyChoice() {
  /** @type {Choice[]} */
  const choices = [
    { value: null, label: t('common.cancel'), kind: 'ghost' },
    { value: 'import', label: t('import.files.confirm'), kind: 'primary', autofocus: true },
  ];
  return { title: t('import.files.title'), text: '', note: '', choices };
}

/**
 * The dialog before an import: the schema conflict when there is one and the
 * COCO file list when the archive has several annotation files. Both can be
 * true at once; the answers keep their Phase 2 meaning, they only gain the
 * files the commit will use.
 *
 * @param {InspectResult} inspect
 * @param {{
 *   conflict: boolean, files: boolean,
 *   candidates: CocoFileCandidate[], chosen: Set<string>,
 * }} options
 * @returns {ChoiceOptions}
 */
export function buildImportChoice(inspect, options) {
  const base = options.conflict ? buildSchemaChoice(inspect) : buildFilesOnlyChoice();
  if (!options.files) return base;
  return {
    ...base,
    render: createCocoFileRender(options.candidates, options.chosen, options.conflict),
  };
}

/**
 * The commit body. `coco_files` is sent only when the user answered the file
 * list; without it the server applies its own Phase 1 heuristic.
 *
 * @param {string} token
 * @param {string} policy
 * @param {string[] | null} cocoFiles
 * @returns {CommitBody}
 */
export function buildCommitBody(token, policy, cocoFiles) {
  /** @type {CommitBody} */
  const body = { token, schema_policy: policy };
  if (Array.isArray(cocoFiles)) body.coco_files = cocoFiles.slice();
  return body;
}

/**
 * @param {ImportDom} dom
 * @param {string} message
 * @param {string} colour
 * @returns {void}
 */
function setStatus(dom, message, colour) {
  if (!dom.status) return;
  dom.status.textContent = message;
  dom.status.style.color = colour;
}

/**
 * The user stopped the import: a warning state, never an error.
 * @param {ImportDom} dom
 * @returns {void}
 */
function showCancelled(dom) {
  setStatus(dom, t('error.importCancelled'), 'var(--warning)');
  if (!dom.result) return;
  dom.result.style.display = 'block';
  dom.result.textContent = t('import.cancelled.text');
}

/**
 * Select the project a restored full backup created and close the import sheet,
 * the way the legacy branch did: the sidebar row is clicked so the workspace
 * follows the new project, then the modal goes away.
 * @param {unknown} projectId
 * @returns {void}
 */
function scheduleProjectSwitch(projectId) {
  if (typeof setTimeout !== 'function') return;
  setTimeout(() => {
    const wanted = String(projectId === null || projectId === undefined ? '' : projectId);
    const list = document.getElementById('projects');
    if (list && wanted) {
      for (const row of Array.from(list.children)) {
        if (row instanceof HTMLElement && row.dataset.projectId === wanted) {
          row.click();
          break;
        }
      }
    }
    w.closeModal?.('importModal');
  }, 1500);
}

/**
 * Import a dataset archive into a project, asking first when it changes the
 * project skeleton.
 *
 * @param {{
 *   file: File,
 *   projectId: number,
 *   showChoice?: ChoiceAsker,
 * }} input `showChoice` is `showChoice` from `js/ui.js`; see the module doc.
 * @returns {Promise<ImportResult | null>} the commit response, or null when the
 *   user cancelled
 */
export async function runDatasetImport({ file, projectId, showChoice }) {
  const dom = readImportDom();
  const ask = typeof showChoice === 'function' ? showChoice : null;

  if (dom.title) dom.title.textContent = t('importModal.title');
  setStatus(dom, t('importModal.loading'), '');
  if (dom.result) {
    dom.result.textContent = '';
    dom.result.style.display = 'none';
  }
  if (dom.closeBtn) dom.closeBtn.style.display = 'none';
  if (dom.wrap) dom.wrap.style.display = 'block';
  if (dom.fill) dom.fill.style.width = '0%';
  if (dom.text) dom.text.textContent = '0%';
  if (dom.phase) dom.phase.textContent = t('import.uploading');
  if (dom.bar) dom.bar.setAttribute('aria-valuenow', '0');
  w.openModal?.('importModal');

  // The server answers in one response, so no byte-level progress exists: show
  // an indeterminate bar, then let the status poll refine it.
  if (dom.phase) dom.phase.textContent = t('importModal.working');
  if (dom.fill) dom.fill.style.width = '30%';
  if (dom.text) dom.text.textContent = '…';
  if (dom.bar) dom.bar.setAttribute('aria-valuenow', '30');

  /** @type {AbortController | null} */
  let requestAc = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let poll = null;
  let cancelled = false;

  const stopPoll = () => {
    if (poll !== null) { clearInterval(poll); poll = null; }
  };

  const startPoll = () => {
    stopPoll();
    poll = setInterval(() => {
      void (async () => {
        try {
          const status = await w.api?.(`/api/import/status?project_id=${projectId}`);
          if (!status || status.stage === 'idle') return;
          const total = Number(status.total) || 0;
          const done = Number(status.done) || 0;
          const pct = total > 0 ? Math.round(done / total * 100) : 0;
          const stageKey = 'import.' + String(status.stage);
          const stageLabel = t(stageKey);
          if (dom.phase) {
            const stage = stageLabel === stageKey ? String(status.stage) : stageLabel;
            dom.phase.textContent = stage + ' (' + done + '/' + total + ')';
          }
          if (dom.fill) dom.fill.style.width = pct + '%';
          if (dom.text) dom.text.textContent = pct + '%';
          if (dom.bar) dom.bar.setAttribute('aria-valuenow', String(pct));
        } catch (e) {
          // the status feed is advisory; the import itself decides the outcome
        }
      })();
    }, 500);
  };

  const cancelImport = async () => {
    cancelled = true;
    stopPoll();
    try {
      await fetch('/api/import/cancel', { method: 'POST', headers: csrf() });
    } catch (e) {
      // best effort: the abort below is the user-visible part
    }
    try { requestAc?.abort(); } catch (e) { /* already finished */ }
  };

  w.startOperation?.('import', cancelImport);

  /** @type {ImportResult | null} */
  let outcome = null;

  try {
    const inspectAc = new AbortController();
    requestAc = inspectAc;
    const form = new FormData();
    form.append('file', file);
    const inspectRes = await fetch(`/api/projects/${projectId}/import/inspect`, {
      method: 'POST',
      body: form,
      headers: csrf(),
      signal: inspectAc.signal,
    });
    /** @type {any} */
    let inspectData = null;
    try { inspectData = await inspectRes.json(); } catch (e) { inspectData = null; }
    if (!inspectRes.ok) {
      /** @type {any} */
      const err = new Error('import inspect failed');
      err.status = inspectRes.status;
      err.detail = detailText(inspectData);
      throw err;
    }
    requestAc = null;
    /** @type {InspectResult} */
    const inspect = inspectData;

    if (cancelled) {
      await cancelInspection(projectId, inspect.token);
      throw CANCELLED_BY_CHOICE;
    }

    // A DatasetBuilder full backup carries no dataset schema: it restores a
    // whole project, so the schema dialog never applies.
    const fullBackup = inspect.format === 'full_backup';
    const schemaConflict = !fullBackup && inspect.needs_confirmation === true;
    // The heuristic picked the COCO JSONs; a second candidate means the user
    // may override it, with or without a schema conflict to decide as well.
    const askFiles = !fullBackup && shouldChooseCocoFiles(inspect);
    const candidates = askFiles ? buildCocoFileCandidates(inspect.files) : [];
    /** @type {Set<string>} */
    const chosen = new Set(candidates.filter((item) => item.checked).map((item) => item.path));
    /** @type {string[] | null} */
    let cocoFiles = null;

    /** @type {string} */
    let policy = 'auto';
    if (!schemaConflict && !fullBackup && (inspect.recommended_policy === 'keep'
      || inspect.recommended_policy === 'replace')) {
      policy = inspect.recommended_policy;
    }

    if ((schemaConflict || askFiles) && ask) {
      const answer = await ask(buildImportChoice(inspect, {
        conflict: schemaConflict, files: askFiles, candidates, chosen,
      }));
      if (cancelled || answer === null) {
        await cancelInspection(projectId, inspect.token);
        throw CANCELLED_BY_CHOICE;
      }
      if (askFiles) {
        // Only paths `inspect` reported: the server rejects anything else.
        cocoFiles = candidates.filter((item) => chosen.has(item.path))
          .map((item) => item.path);
      }
      if (schemaConflict) policy = answer === 'replace' ? 'replace' : 'keep';
    } else if (schemaConflict) {
      // No dialog available: never replace a schema without an answer.
      policy = 'keep';
    }

    const commitAc = new AbortController();
    requestAc = commitAc;
    startPoll();
    /** @type {ImportResult} */
    const result = await postJson(
      `/api/projects/${projectId}/import/commit`,
      buildCommitBody(inspect.token, policy, cocoFiles),
      commitAc.signal,
    );
    requestAc = null;
    outcome = result;

    if (result.is_full_backup === true) {
      // The commit created a new project instead of importing into this one.
      setStatus(dom, t('import.fullBackup.success'), 'var(--success)');
      if (dom.result) {
        dom.result.style.display = 'block';
        dom.result.textContent = t('import.fullBackup.createdText', {
          name: String(result.project_name || ''),
        });
      }
      w.haptic?.('success');
      try {
        await w.loadProjects?.();
      } catch (e) {
        // a stale sidebar is one refresh away
      }
      scheduleProjectSwitch(result.project_id);
      return result;
    }

    setStatus(dom, t('import.done'), 'var(--success)');
    if (dom.result) {
      dom.result.style.display = 'block';
      renderResult(dom.result, result);
    }
    try {
      await w.loadKeypointSchema?.(projectId, true);
      await w.loadImages?.();
    } catch (e) {
      // the import already landed; a stale list is one refresh away
    }
    w.haptic?.('success');
  } catch (err) {
    if (err === CANCELLED_BY_CHOICE) {
      showCancelled(dom);
    } else if (isCancelledError(err)) {
      showCancelled(dom);
      try { await w.loadImages?.(); } catch (e) { /* refresh is best effort */ }
    } else {
      const failure = readError(err);
      const message = failure.status === 410 ? t('error.importInspectExpired')
        : failure.status === 404 ? t('error.importInspectInvalid')
          : failure.status === 403 ? t('error.importSchemaForbidden')
            : failure.status === 413 ? (failure.detail || t('import.failed'))
              : t('error.importFailed');
      setStatus(dom, message, 'var(--danger)');
      if (dom.result) {
        dom.result.style.display = 'block';
        dom.result.textContent = failure.status === 413 ? ''
          : (failure.detail
            || (failure.status === 400 ? t('error.importInvalidPolicy') : t('import.failed')));
      }
    }
  } finally {
    stopPoll();
    requestAc = null;
    if (dom.wrap) dom.wrap.style.display = 'none';
    w.endOperation?.();
    if (dom.closeBtn) dom.closeBtn.style.display = 'inline-flex';
  }

  return outcome;
}
