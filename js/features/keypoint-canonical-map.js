// @ts-check
/**
 * `kp_N -> canonical name` table for a schema imported without `kpt_names`
 * (plan §7.6, ADR-0025).
 *
 * A YOLO-pose dataset that ships no keypoint names produces points called
 * `kp_1 .. kp_N`. No behavior heuristic can read those, because they name no
 * anatomy. ADR-0025 added `"canonical": "<vocabulary name>"` to a schema point
 * and made the resolver prefer it, so this panel is the escape hatch: assign a
 * canonical name per point and the heuristics start working without renaming a
 * single annotation or keypoint row.
 *
 * Contract with the rest of the app:
 *  * the block lives inside `#projectKeypointSchemaGroup` but carries **no
 *    `id`** (the shell's id count is pinned at 537) and no `data-action`; the
 *    module finds it by its hook class and stays inert in a shell without it;
 *  * it fetches its **own** copy of `GET /api/projects/{id}/keypoint_schema`,
 *    which also serves `canonical_names` (the closed vocabulary, in the order
 *    the backend uses). Its save therefore never reads the editor's unsaved
 *    cells: the hint says so;
 *  * the save is the existing `PUT` from §7.2 and sends **every** stored point
 *    by name plus `canonical` on the rows. The route replaces the point set
 *    with the body's, so a subset would silently delete the points it omits;
 *    omitting `edges`, `label_ru`, `label_en` and `parent` is what makes the
 *    §7.1 merge keep them;
 *  * because that `PUT` replaces the whole point set, the module re-reads the
 *    schema immediately before writing and builds the body from that copy. The
 *    window in which another writer's point could be dropped is therefore
 *    narrow but **not closed**: a point added between that `GET` and the `PUT`
 *    is still lost, exactly as it is for the schema editor's own save. The
 *    replaced document is backed up first (§7.5 history restores it);
 *  * it publishes no global and imports no `main.js`.
 *
 * Which project? `openProjectEdit` renders the group for whichever project the
 * settings modal edits, including one that is not active, and `main.js` keeps
 * that id in a module-local. The block therefore reads, in order:
 *   1. `#projectKeypointSchemaGroup[data-project-id]` — the contract a follow-up
 *      one-line change in `openProjectEdit` can provide (no line growth);
 *   2. the project whose name is the one shown in `#projectNameInput`, when
 *      exactly one cached project carries that name.
 * Anything else hides the block — a save must not guess a project id — and
 * says why in the `.c-kpmap__note` line (project names are not unique), so the
 * feature is never silently absent.
 */

/** Hook class on the block (no `id`: the shell's id count is pinned). */
export const MAP_BLOCK_SELECTOR = '.c-kpmap';
/** Hook class on the rows container. */
export const MAP_ROWS_SELECTOR = '.c-kpmap__rows';
/** Hook class on the save button. */
export const MAP_SAVE_SELECTOR = '.c-kpmap__save';
/** Hook class on the status line under the button. */
export const MAP_STATUS_SELECTOR = '.c-kpmap__status';
/** Hook class on the static line that explains a hidden block. */
export const MAP_NOTE_SELECTOR = '.c-kpmap__note';
/** The existing settings group that holds the block. */
export const MAP_GROUP_ID = 'projectKeypointSchemaGroup';
/** The settings modal: its `.open` class is the "panel is shown again" signal. */
export const MAP_MODAL_ID = 'projectModal';
/** Placeholder names a YOLO-pose import writes without `kpt_names`. */
export const KP_NAME_RE = /^kp_\d+$/i;
/** Custom event `i18n.js::setLang` fires, so the generated option text follows. */
export const LANG_EVENT = 'pdb-lang-change';

/**
 * @typedef {{ name?: unknown, canonical?: unknown }} SchemaPoint
 * @typedef {{ id?: unknown, name?: unknown }} ProjectRow
 * @typedef {(key: string, params?: Record<string, unknown>) => string} Translate
 * @typedef {(url: string, opts?: {
 *   method?: string,
 *   headers?: Record<string, string>,
 *   body?: string,
 * }) => Promise<any>} ApiCall
 * @typedef {{
 *   currentProjectId?: number | null,
 *   currentProjectMeta?: { name?: unknown } | null,
 *   _cachedProjectsList?: ReadonlyArray<ProjectRow>,
 *   t?: Translate,
 *   api?: ApiCall,
 *   haptic?: (kind: string) => void,
 *   loadKeypointSchema?: (projectId?: number | null, force?: boolean) => Promise<unknown>,
 * }} MapWindow
 * @typedef {{ name: string, canonical: string }} MapRow
 * @typedef {{ name: string, canonical?: string }} SavePoint
 */

/**
 * The browser window plus the globals `main.js` publishes, typed for the strict
 * feature project. Null outside a browser (node tests).
 * @returns {MapWindow | null}
 */
function hostWindow() {
  if (typeof window === 'undefined') return null;
  return /** @type {any} */ (window);
}

/**
 * @param {MapWindow | null} host
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 * @returns {string}
 */
function translate(host, key, params) {
  const t = host && typeof host.t === 'function' ? host.t : null;
  if (!t) return key;
  return params ? t(key, params) : t(key);
}

/**
 * A bare `kp_N` placeholder (case-insensitive), the shape a YOLO import writes.
 * @param {unknown} name
 * @returns {boolean}
 */
export function isKpName(name) {
  return typeof name === 'string' && KP_NAME_RE.test(name.trim());
}

/**
 * The rows of the table, in stored order: a point that already carries a
 * `canonical` (so a stale override can be cleared) or whose name is a bare
 * `kp_N` placeholder. Pure; node tests pin both cases.
 * @param {ReadonlyArray<SchemaPoint>} schema
 * @returns {MapRow[]}
 */
export function mapRows(schema) {
  /** @type {MapRow[]} */
  const rows = [];
  if (!Array.isArray(schema)) return rows;
  for (const point of schema) {
    if (!point || typeof point !== 'object') continue;
    const name = typeof point.name === 'string' ? point.name.trim() : '';
    if (!name) continue;
    const canonical = typeof point.canonical === 'string' ? point.canonical.trim() : '';
    if (!canonical && !isKpName(name)) continue;
    rows.push({ name, canonical });
  }
  return rows;
}

/**
 * The `<select>` value for one stored point: its `canonical` when the
 * vocabulary has it, else `''` — the "no override" option.
 * @param {unknown} canonical
 * @param {ReadonlyArray<string>} names
 * @returns {string}
 */
export function selectionValue(canonical, names) {
  const value = typeof canonical === 'string' ? canonical.trim() : '';
  return value && names.includes(value) ? value : '';
}

/**
 * The `PUT` body: **every** stored point, by name, and `canonical` only on the
 * rows. `''` clears the override (§7.2 drops the field); a point the body names
 * without `canonical` keeps whatever is stored (§7.1 merge). `edges`,
 * `label_ru`, `label_en` and `parent` are never sent, so they survive the save.
 * @param {ReadonlyArray<SchemaPoint>} schema
 * @param {ReadonlyMap<string, string>} selections point name -> chosen name
 *   (`''` = no override)
 * @returns {SavePoint[]}
 */
export function saveBody(schema, selections) {
  /** @type {SavePoint[]} */
  const body = [];
  if (!Array.isArray(schema)) return body;
  for (const point of schema) {
    if (!point || typeof point !== 'object') continue;
    const name = typeof point.name === 'string' ? point.name.trim() : '';
    if (!name) continue;
    if (selections.has(name)) {
      const canonical = selections.get(name) || '';
      body.push({ name, canonical });
    } else {
      body.push({ name });
    }
  }
  return body;
}

/**
 * How many points the save actually maps — the count in the success line.
 * @param {ReadonlyMap<string, string>} selections
 * @returns {number}
 */
export function assignedCount(selections) {
  let assigned = 0;
  for (const value of selections.values()) {
    if (value) assigned += 1;
  }
  return assigned;
}

/**
 * The project the settings modal is editing, or null when that cannot be
 * proven. See the module header for the two accepted signals.
 * @param {Element | null} group
 * @param {Document} doc
 * @param {MapWindow | null} host
 * @returns {number | null}
 */
export function resolveSettingsProjectId(group, doc, host) {
  const hook = group ? Number(/** @type {HTMLElement} */ (group).dataset.projectId) : NaN;
  if (Number.isFinite(hook) && hook > 0) return hook;

  const input = /** @type {HTMLInputElement | null} */ (doc.getElementById('projectNameInput'));
  const shown = input ? String(input.value || '').trim() : '';
  if (!shown) return null;

  const list = host && Array.isArray(host._cachedProjectsList) ? host._cachedProjectsList : [];
  const sameName = list.filter((row) => row && typeof row.name === 'string'
    && row.name.trim() === shown);
  // A duplicated name cannot identify a project: hide instead of guessing.
  if (sameName.length !== 1) return null;
  const id = Number(sameName[0] ? sameName[0].id : NaN);
  return Number.isFinite(id) && id > 0 ? id : null;
}

// ---------------------------------------------------------------------------
// state

/** @type {{ projectId: number, schema: SchemaPoint[], names: string[], selections: Map<string, string> }} */
const state = {
  projectId: 0,
  schema: [],
  names: [],
  selections: new Map(),
};

/** Guards an out-of-order `GET` when the user opens another project at once. */
let loadSeq = 0;

/**
 * The save button while its `PUT` is in flight. The busy look is a class, not
 * `disabled`: a disabled trigger drops focus to the background page.
 * @type {WeakSet<Element>}
 */
const inFlight = new WeakSet();

/**
 * @param {HTMLElement | null} node
 * @param {string} text
 * @param {boolean} isError
 * @returns {void}
 */
function setStatus(node, text, isError) {
  if (!node) return;
  node.classList.toggle('is-error', isError);
  // An error is assertive, a result is polite (DESIGN §6: error = role=alert).
  node.setAttribute('role', isError ? 'alert' : 'status');
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Busy look without `disabled`: `.is-disabled` + ARIA, so the button keeps
 * focus and the panel's own status line stays reachable (7.4 precedent).
 * @param {HTMLButtonElement} btn
 * @param {boolean} busy
 * @returns {void}
 */
function setBusy(btn, busy) {
  if (busy) {
    inFlight.add(btn);
    btn.classList.add('is-disabled');
    btn.setAttribute('aria-disabled', 'true');
    btn.setAttribute('aria-busy', 'true');
    return;
  }
  inFlight.delete(btn);
  btn.classList.remove('is-disabled');
  btn.removeAttribute('aria-disabled');
  btn.removeAttribute('aria-busy');
}

// ---------------------------------------------------------------------------
// render

/**
 * One `<label>` per row: the label carries the point name as text, so it is the
 * select's accessible name, and clicking the name focuses the select.
 * @param {Document} doc
 * @param {HTMLElement} rowsHost
 * @param {HTMLElement | null} status
 * @returns {void}
 */
function renderRows(doc, rowsHost, status) {
  rowsHost.replaceChildren();
  const noneLabel = translate(hostWindow(), 'kpschema.map.none');
  for (const [name, canonical] of state.selections) {
    const label = doc.createElement('label');
    label.className = 'c-kpmap__row';

    const nameEl = doc.createElement('span');
    nameEl.className = 'c-kpmap__name';
    nameEl.textContent = name;

    const select = doc.createElement('select');
    select.className = 'c-kpmap__select';

    const none = doc.createElement('option');
    none.value = '';
    none.textContent = noneLabel;
    select.appendChild(none);
    for (const candidate of state.names) {
      const option = doc.createElement('option');
      option.value = candidate;
      option.textContent = candidate;
      select.appendChild(option);
    }
    select.value = selectionValue(canonical, state.names);
    select.addEventListener('change', () => {
      state.selections.set(name, select.value);
      // An edit makes the previous result line untrue.
      setStatus(status, '', false);
    });

    label.appendChild(nameEl);
    label.appendChild(select);
    rowsHost.appendChild(label);
  }
}

/**
 * Show the block for the copy in `state`, or hide it when there is nothing to
 * map. Never throws on a shell that lacks a hook.
 * @param {Document} doc
 * @param {HTMLElement} block
 * @returns {void}
 */
function renderBlock(doc, block) {
  const rowsHost = /** @type {HTMLElement | null} */ (block.querySelector(MAP_ROWS_SELECTOR));
  const status = /** @type {HTMLElement | null} */ (block.querySelector(MAP_STATUS_SELECTOR));
  if (!rowsHost || !state.selections.size || !state.names.length) {
    block.hidden = true;
    return;
  }
  renderRows(doc, rowsHost, status);
  setStatus(status, '', false);
  block.hidden = false;
}

/**
 * Show or hide the static line that explains a hidden block. Its text is
 * `data-i18n`, so a locale switch needs nothing here.
 * @param {Document} doc
 * @param {HTMLElement} block
 * @param {boolean} blocked
 * @returns {void}
 */
function setBlocked(doc, block, blocked) {
  const note = /** @type {HTMLElement | null} */ (doc.querySelector(MAP_NOTE_SELECTOR));
  if (note) note.hidden = !blocked;
  if (blocked) block.hidden = true;
}

/**
 * Drop what the previous project left on screen and the state a save writes
 * from: rows, the result line and the project id. Opening project B must not
 * leave project A's rows clickable while B's schema is still in flight
 * (visual audit 1, P2).
 * @param {HTMLElement} block
 * @returns {void}
 */
function clearPanel(block) {
  const rowsHost = /** @type {HTMLElement | null} */ (block.querySelector(MAP_ROWS_SELECTOR));
  if (rowsHost) rowsHost.replaceChildren();
  setStatus(
    /** @type {HTMLElement | null} */ (block.querySelector(MAP_STATUS_SELECTOR)), '', false);
  state.projectId = 0;
  state.schema = [];
  state.names = [];
  state.selections = new Map();
  block.hidden = true;
}

// ---------------------------------------------------------------------------
// focus

/**
 * The element that had focus inside the block when a save started, or null.
 *
 * A save re-renders this panel in place, so a focused row `<select>` is replaced
 * and the browser drops the focus to `<body>`. Remembering the element *now*
 * — instead of asking "is focus inside the block?" after the response — is what
 * keeps a save from pulling focus back from wherever the user moved it while
 * the request was in flight (audit 3, P2).
 * @param {Document} doc
 * @param {HTMLElement} block
 * @returns {Element | null}
 */
function saveFocusAnchor(doc, block) {
  const active = doc.activeElement;
  if (!active || active === doc.body) return null;
  return block.contains(active) ? active : null;
}

/**
 * Put focus back on the save button after the in-place re-render, but only when
 * that re-render genuinely dropped it: the remembered element was replaced
 * **and** the document's active element is `<body>`, which is where a browser
 * puts focus when the focused node is removed. If the user moved focus anywhere
 * else while the request was in flight — inside the block or outside it — that
 * element is still the active one and focus is left exactly where the user put
 * it, even though the remembered anchor was a replaced row control.
 * @param {Document} doc
 * @param {HTMLElement} block
 * @param {Element | null} anchor the element remembered at save start
 * @returns {void}
 */
function restoreBlockFocus(doc, block, anchor) {
  if (!anchor || block.hidden) return;
  if (anchor.isConnected) return;
  // A real browser moves focus to `<body>` when the focused node is removed;
  // anything else is a place the user chose, so it wins over the restore.
  if (doc.activeElement !== doc.body) return;
  const btn = /** @type {HTMLElement | null} */ (block.querySelector(MAP_SAVE_SELECTOR));
  if (btn && typeof btn.focus === 'function') btn.focus();
}

// ---------------------------------------------------------------------------
// load and save

/**
 * Fetch this panel's own copy of the schema and render it. Inert when the block
 * is absent; a project whose identity cannot be proven hides the block and
 * explains itself instead of disappearing.
 * @param {Document} doc
 * @param {MapWindow | null} [host]
 * @param {Element | null} [anchor] element that had focus when a save started:
 *   the only case in which the re-render restores focus (see `saveFocusAnchor`)
 * @returns {Promise<void>}
 */
export async function loadCanonicalMap(doc, host = hostWindow(), anchor = null) {
  const block = /** @type {HTMLElement | null} */ (doc.querySelector(MAP_BLOCK_SELECTOR));
  if (!block) return;
  const call = host && typeof host.api === 'function' ? host.api : null;
  const projectId = resolveSettingsProjectId(doc.getElementById(MAP_GROUP_ID), doc, host);
  // The panel reloads itself after its own save: clearing it then would hide the
  // block the save button lives in and drop the keyboard focus to `<body>`
  // (visual audit 2, P2). Only another project's panel is cleared, and that
  // still happens before the await — a stale row must never be clickable in the
  // window between opening another project and its `GET` returning.
  const inPlace = !!projectId && projectId === state.projectId;
  if (!inPlace) clearPanel(block);
  if (!call || !projectId) {
    // No api is a broken shell (stay quiet); an unprovable project is a case
    // the user can act on (duplicate name), so it gets a line.
    setBlocked(doc, block, !projectId);
    return;
  }
  setBlocked(doc, block, false);
  const seq = ++loadSeq;
  try {
    const data = await call(`/api/projects/${projectId}/keypoint_schema`);
    if (seq !== loadSeq) return;
    const schema = Array.isArray(data && data.schema) ? data.schema : [];
    const names = Array.isArray(data && data.canonical_names)
      ? data.canonical_names.filter((/** @type {unknown} */ name) => (
        typeof name === 'string' && name !== ''))
      : [];
    state.projectId = projectId;
    state.schema = schema;
    state.names = names;
    state.selections = new Map(mapRows(schema).map((row) => (
      /** @type {[string, string]} */ ([row.name, selectionValue(row.canonical, names)])
    )));
    renderBlock(doc, block);
    restoreBlockFocus(doc, block, inPlace ? anchor : null);
  } catch (e) {
    if (seq !== loadSeq) return;
    // A panel that cannot read the schema shows nothing; the editor above still
    // reports its own load failure, so this stays quiet on purpose.
    block.hidden = true;
  }
}

/**
 * `PUT` the mapping rows, refresh the canvas schema and re-render this block.
 * The body names every stored point (see `saveBody`) and is rebuilt from a
 * schema read immediately before the write, so no point stored at that moment
 * is dropped; a point another writer adds after that read is still lost,
 * because the route treats the body as the complete point set.
 * @param {Document} doc
 * @param {MapWindow | null} [host]
 * @returns {Promise<void>}
 */
export async function saveCanonicalMap(doc, host = hostWindow()) {
  const block = /** @type {HTMLElement | null} */ (doc.querySelector(MAP_BLOCK_SELECTOR));
  if (!block) return;
  const btn = /** @type {HTMLButtonElement | null} */ (block.querySelector(MAP_SAVE_SELECTOR));
  const status = /** @type {HTMLElement | null} */ (block.querySelector(MAP_STATUS_SELECTOR));
  const call = host && typeof host.api === 'function' ? host.api : null;
  const projectId = state.projectId;
  if (!call || !btn || !projectId || inFlight.has(btn)) return;
  // Remember where the keyboard was when this save began. After the in-place
  // re-render the panel restores the save button only if that element was
  // replaced; focus the user moved while the request was in flight stays put
  // (audit 3, P2).
  const anchor = saveFocusAnchor(doc, block);
  // A new save makes the previous result line untrue the moment it starts
  // (visual audit 1, P2), so it goes before the request, not only on a change.
  setStatus(status, '', false);

  setBusy(btn, true);
  try {
    // Re-read the schema right before writing: the body must name every point
    // that is stored now, including one added since this panel loaded.
    const fresh = await call(`/api/projects/${projectId}/keypoint_schema`);
    const schema = Array.isArray(fresh && fresh.schema) ? fresh.schema : state.schema;
    const body = saveBody(schema, state.selections);
    if (!body.length) return;
    const assigned = assignedCount(state.selections);
    state.schema = schema;
    await call(`/api/projects/${projectId}/keypoint_schema`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schema: body }),
    });
    if (host && typeof host.loadKeypointSchema === 'function') {
      try {
        await host.loadKeypointSchema(projectId, true);
      } catch (e) {
        // The mapping is saved; a stale canvas schema is not this panel's error.
      }
    }
    await loadCanonicalMap(doc, host, anchor);
    setStatus(status, translate(host, 'kpschema.map.saved', { n: assigned }), false);
    if (host && typeof host.haptic === 'function') host.haptic('success');
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    setStatus(status, `${translate(host, 'kpschema.map.error')}: ${message}`.slice(0, 240), true);
  } finally {
    setBusy(btn, false);
  }
}

// ---------------------------------------------------------------------------
// wiring

/**
 * The settings modal's `.open` class is the only cross-module signal that the
 * panel is being shown again — for this project or for another one.
 * @param {Document} doc
 * @returns {void}
 */
function watchSettingsModal(doc) {
  const modal = doc.getElementById(MAP_MODAL_ID);
  if (!modal || typeof MutationObserver === 'undefined') return;
  const observer = new MutationObserver(() => {
    if (modal.classList.contains('open')) void loadCanonicalMap(doc);
  });
  observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
}

/** @type {boolean} */
let installed = false;

/**
 * Attach the listeners. Inert when the shell has no mapping block.
 * @param {Document} [doc]
 * @returns {void}
 */
export function installKeypointCanonicalMap(doc = document) {
  if (installed) return;
  const block = /** @type {HTMLElement | null} */ (doc.querySelector(MAP_BLOCK_SELECTOR));
  if (!block) return;
  installed = true;
  const btn = /** @type {HTMLButtonElement | null} */ (block.querySelector(MAP_SAVE_SELECTOR));
  if (btn) btn.addEventListener('click', () => { void saveCanonicalMap(doc); });
  watchSettingsModal(doc);
  const host = hostWindow();
  if (host && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    // The option text is generated with `t()`, so a live locale switch has to
    // rebuild the rows; the static parts carry `data-i18n` and update themselves.
    window.addEventListener(LANG_EVENT, () => {
      if (block.hidden) return;
      const rowsHost = /** @type {HTMLElement | null} */ (block.querySelector(MAP_ROWS_SELECTOR));
      if (!rowsHost) return;
      renderRows(doc, rowsHost,
        /** @type {HTMLElement | null} */ (block.querySelector(MAP_STATUS_SELECTOR)));
    });
  }
}

// Node imports the pure helpers for tests; the browser installs the feature.
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => installKeypointCanonicalMap(), { once: true });
  } else {
    installKeypointCanonicalMap();
  }
}
