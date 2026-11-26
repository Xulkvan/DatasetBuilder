// @ts-check
/**
 * Toolbar title — the current project name, not a second brand (item 3).
 *
 * Imported for its side effects from `js/main.js`. The element carries no
 * `data-i18n` on purpose: a language switch must not overwrite the project
 * name. `Dataset Builder` is the product name used when no project is open,
 * not UI copy. The title reads the existing read-only
 * `window.currentProjectMeta` getter and writes no global.
 *
 * The sidebar's `#brandTitle` stays the app identity (owner decision).
 */

export const FALLBACK_SHELL_TITLE = 'Dataset Builder';

/**
 * @typedef {{ name?: unknown } | null | undefined} ProjectMeta
 * @typedef {Window & typeof globalThis & { currentProjectMeta?: ProjectMeta }} ShellTitleWindow
 */

/**
 * The visible title for a project meta value. Pure so the formatting is
 * covered without a DOM.
 * @param {ProjectMeta} meta
 * @returns {string}
 */
export function shellTitleText(meta) {
  if (!meta || typeof meta.name !== 'string') return FALLBACK_SHELL_TITLE;
  const name = meta.name.trim();
  return name || FALLBACK_SHELL_TITLE;
}

export function installShellTitle() {
  const title = document.getElementById('toolbarTitle');
  if (!(title instanceof HTMLElement)) return;
  const titleEl = title;

  const projects = document.getElementById('projects');
  const pdb = /** @type {ShellTitleWindow} */ (window);

  function update() {
    const meta = pdb.currentProjectMeta;
    const text = shellTitleText(meta);
    if (titleEl.textContent !== text) titleEl.textContent = text;

    const hasName = Boolean(meta && typeof meta.name === 'string' && meta.name.trim());
    if (hasName) titleEl.setAttribute('data-tooltip', text);
    else titleEl.removeAttribute('data-tooltip');
  }

  update();

  if (projects instanceof HTMLElement) {
    new MutationObserver(update).observe(projects, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', update, { once: true });
  }
  window.addEventListener('pdb-auth-loaded', update);
}

// Node imports the pure helper for tests; the browser installs the feature.
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installShellTitle, { once: true });
  } else {
    installShellTitle();
  }
}
