// @ts-check
/**
 * Explicit removal of keypoints the live schema does not name (plan §7.4).
 *
 * A schema replace leaves the old rows in the database (ADR-0022 D6: they are
 * hidden, never destroyed on save). This module is the one manual, confirmed
 * escape hatch: `GET` the count, ask with a danger dialog, `DELETE` exactly
 * those rows. Nothing calls it from a schema save, an import or a timer.
 *
 * The button lives in `#projectKeypointSchemaGroup` and carries no
 * `data-action` and no `id`: the settings group is rendered for some shells
 * only, so the module finds it by its hook class (`js-orphan-cleanup`) and
 * stays inert when the node is absent. It publishes no global and imports no
 * `main.js`.
 *
 * Which project? The modal can edit a project that is not the active one, and
 * `js/main.js` keeps that id in a module-local (`_kpschemaProjectId`). The
 * module therefore reads, in order:
 *   1. `#projectKeypointSchemaGroup[data-project-id]` — the contract a follow-up
 *      one-line change in `openProjectEdit` can provide (no line growth);
 *   2. the active project, and only while the modal shows that project (its
 *      name input matches `window.currentProjectMeta.name`, and the name is
 *      unique in `window._cachedProjectsList`).
 * Anything else refuses: a destructive action must not guess a project id.
 */

import { currentLang, pluralForm } from '../i18n-format.js';

/** Hook class on the button (no `id`: the shell's id count is pinned). */
export const ORPHANS_BTN_SELECTOR = '.js-orphan-cleanup';
/** Hook class on the status line under the button. */
export const ORPHANS_HINT_SELECTOR = '.js-orphan-hint';
/** The existing settings group that scopes the action. */
export const ORPHANS_GROUP_ID = 'projectKeypointSchemaGroup';
/**
 * The settings modal. Its `.open` class is the only cross-module signal that
 * the panel is being shown again — for this project or for another one — and
 * the status line must not survive that (visual audit 1, P2).
 */
export const ORPHANS_MODAL_ID = 'projectModal';

/** How many keypoint names the confirm body lists before it elides. */
export const NAMES_PREVIEW = 5;

/**
 * @typedef {{ name?: unknown }} OrphanNameRow
 * @typedef {{ id?: unknown, name?: unknown }} ProjectRow
 * @typedef {{ name?: unknown }} ProjectMeta
 * @typedef {(key: string, params?: Record<string, unknown>) => string} Translate
 * @typedef {(url: string, opts?: { method?: string }) => Promise<any>} ApiCall
 * @typedef {{
 *   currentProjectId?: number | null,
 *   currentProjectMeta?: ProjectMeta | null,
 *   _cachedProjectsList?: ProjectRow[],
 *   t?: Translate,
 *   api?: ApiCall,
 *   showConfirm?: (
 *     title: string,
 *     text: string,
 *     opts?: { okText?: string, danger?: boolean, focusCancel?: boolean },
 *   ) => Promise<boolean>,
 *   setError?: (message: string, duration?: number) => void,
 *   haptic?: (kind: string) => void,
 * }} OrphansWindow
 * @typedef {'ru' | 'en'} Lang
 */

/**
 * The browser window plus the globals `main.js` publishes, typed for the
 * strict feature project. Returns null outside a browser (node tests).
 * @returns {OrphansWindow | null}
 */
function hostWindow() {
  if (typeof window === 'undefined') return null;
  return /** @type {any} */ (window);
}

/**
 * @param {OrphansWindow | null} host
 * @param {string} key
 * @returns {string}
 */
function translate(host, key) {
  const t = host && typeof host.t === 'function' ? host.t : null;
  return t ? t(key) : key;
}

/**
 * A plural family resolved from full keys (`prefix_one/_few/_many/_other`),
 * with `{n}` and any extra params. Missing forms fall back to `_other`
 * (`docs/i18n-contract.md` §3). Pure so node tests can pin both locales.
 * @param {string} prefix
 * @param {number} n
 * @param {Record<string, unknown>} params
 * @param {Translate} t
 * @param {Lang} lang
 * @returns {string}
 */
export function pluralText(prefix, n, params, t, lang) {
  const suffix = pluralForm(lang, n);
  const key = `${prefix}_${suffix}`;
  const args = { n, ...params };
  const text = t(key, args);
  if (text !== key) return text;
  return t(`${prefix}_other`, args);
}

/**
 * `nose, neck, tail…` — the first names, elided when the list is longer.
 * @param {ReadonlyArray<OrphanNameRow>} names
 * @param {number} [limit]
 * @returns {string}
 */
export function orphanNamesLine(names, limit = NAMES_PREVIEW) {
  const take = Math.max(0, limit);
  const labels = names
    .slice(0, take)
    .map(row => (row && typeof row.name === 'string' ? row.name.trim() : ''))
    .filter(Boolean);
  if (!labels.length) return '';
  const line = labels.join(', ');
  return names.length > take ? `${line}…` : line;
}

/**
 * The confirm body: the count (the truth) plus a preview of the names.
 * @param {number} count
 * @param {ReadonlyArray<OrphanNameRow>} names
 * @param {Translate} t
 * @param {Lang} lang
 * @returns {string}
 */
export function orphanBodyText(count, names, t, lang) {
  return pluralText('kpschema.orphans.body', count, {
    names: orphanNamesLine(names),
  }, t, lang);
}

/**
 * The project the settings modal is editing, or null when that cannot be
 * proven. See the module header for the two accepted signals.
 * @param {HTMLElement | null} group
 * @param {Document} doc
 * @param {OrphansWindow | null} [host]
 * @returns {number | null}
 */
export function resolveOrphanProjectId(group, doc, host = hostWindow()) {
  const fromGroup = group ? Number(group.dataset.projectId) : NaN;
  if (Number.isFinite(fromGroup) && fromGroup > 0) return fromGroup;

  const input = /** @type {HTMLInputElement | null} */ (doc.getElementById('projectNameInput'));
  const shown = input ? String(input.value || '').trim() : '';
  if (!shown) return null;

  const activeId = Number(host ? host.currentProjectId : NaN);
  const meta = host ? host.currentProjectMeta : null;
  const activeName = meta && typeof meta.name === 'string' ? meta.name.trim() : '';
  if (!Number.isFinite(activeId) || activeId <= 0) return null;
  if (!activeName || activeName !== shown) return null;

  const list = host && Array.isArray(host._cachedProjectsList) ? host._cachedProjectsList : [];
  const sameName = list.filter(row => row && typeof row.name === 'string'
    && row.name.trim() === shown);
  // A duplicated name cannot identify a project: refuse instead of guessing.
  return sameName.length > 1 ? null : activeId;
}

/**
 * @param {HTMLElement | null} hint
 * @param {string} text
 * @returns {void}
 */
function setHint(hint, text) {
  if (!hint || !text) return;
  if (hint.textContent !== text) hint.textContent = text;
}

/**
 * Put the status line back to its static explanation (`data-i18n` on the node).
 *
 * The line is `role="status"` and its default text is explanatory; a completed
 * destructive result ("Deleted 2 …") must not stay on screen for the next
 * project whose settings are opened.
 * @param {HTMLElement | null} hint
 * @param {OrphansWindow | null} host
 * @returns {void}
 */
function resetHint(hint, host) {
  const key = hint && hint.dataset ? hint.dataset.i18n : '';
  if (!key) return;
  setHint(hint, translate(host, key));
}

/**
 * Buttons with a request in flight. The button stays focusable on purpose: the
 * confirm dialog records `document.activeElement` as its return-focus target,
 * so disabling the trigger before `showConfirm` sends focus to the background
 * page while the settings modal is still open (visual audit 1, P1).
 * @type {WeakSet<Element>}
 */
const inFlight = new WeakSet();

/**
 * Busy look without the `disabled` attribute: `.is-disabled` + ARIA (the same
 * pattern the 7.3 dialog uses for a gated answer).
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

/**
 * Watch the settings modal for the moment it is (re)opened and reset the status
 * line then. The feature owns no project-switch event: `js/main.js` renders the
 * group for whichever project the modal edits, and the modal's `.open` class is
 * the only signal both halves already share.
 * @param {Document} doc
 * @param {HTMLElement | null} hint
 * @returns {void}
 */
function watchProjectModal(doc, hint) {
  const modal = doc.getElementById(ORPHANS_MODAL_ID);
  if (!modal || typeof MutationObserver === 'undefined') return;
  const observer = new MutationObserver(() => {
    if (modal.classList.contains('open')) resetHint(hint, hostWindow());
  });
  observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
}

/**
 * GET the count, confirm with a danger dialog, DELETE. One click, one action.
 * @param {HTMLButtonElement} btn
 * @param {HTMLElement | null} hint
 * @param {Document} doc
 * @param {OrphansWindow | null} host
 * @returns {Promise<void>}
 */
export async function runOrphanCleanup(btn, hint, doc, host = hostWindow()) {
  if (!host || btn.disabled || inFlight.has(btn)) return;
  const group = /** @type {HTMLElement | null} */ (doc.getElementById(ORPHANS_GROUP_ID));
  const projectId = resolveOrphanProjectId(group, doc, host);
  const call = typeof host.api === 'function' ? host.api : null;
  const confirm = typeof host.showConfirm === 'function' ? host.showConfirm : null;
  const t = typeof host.t === 'function' ? host.t : null;
  if (!call || !confirm || !t) return;
  if (!projectId) {
    setHint(hint, translate(host, 'kpschema.orphans.otherProject'));
    return;
  }

  setBusy(btn, true);
  try {
    const summary = await call(`/api/projects/${projectId}/keypoint_schema/orphans`);
    const count = Number(summary && summary.count) || 0;
    if (count <= 0) {
      setHint(hint, translate(host, 'kpschema.orphans.none'));
      return;
    }
    const names = Array.isArray(summary.names) ? summary.names : [];
    const ok = await confirm(
      translate(host, 'kpschema.orphans.title'),
      orphanBodyText(count, names, t, currentLang()),
      {
        okText: translate(host, 'kpschema.orphans.btn'),
        danger: true,
        // An irreversible delete must not be one Enter away from the button
        // that opens: the safe answer takes the initial focus (visual audit 1).
        focusCancel: true,
      },
    );
    if (!ok) return;
    const result = await call(
      `/api/projects/${projectId}/keypoint_schema/orphans`, { method: 'DELETE' });
    const deleted = Number(result && result.deleted) || 0;
    setHint(hint, deleted > 0
      ? pluralText('kpschema.orphans.done', deleted, {}, t, currentLang())
      : translate(host, 'kpschema.orphans.none'));
    if (typeof host.haptic === 'function') host.haptic('success');
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (typeof host.setError === 'function') host.setError(message.slice(0, 160), 6000);
  } finally {
    setBusy(btn, false);
  }
}

/** @type {boolean} */
let installed = false;

/**
 * Attach the single click listener. Inert when the shell has no schema group.
 * @param {Document} [doc]
 * @returns {void}
 */
export function installKeypointOrphans(doc = document) {
  if (installed) return;
  const btn = /** @type {HTMLButtonElement | null} */ (doc.querySelector(ORPHANS_BTN_SELECTOR));
  if (!btn) return;
  const hint = /** @type {HTMLElement | null} */ (doc.querySelector(ORPHANS_HINT_SELECTOR));
  installed = true;
  btn.addEventListener('click', () => { void runOrphanCleanup(btn, hint, doc); });
  watchProjectModal(doc, hint);
}

// Node imports the pure helpers for tests; the browser installs the feature.
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => installKeypointOrphans(), { once: true });
  } else {
    installKeypointOrphans();
  }
}
