// @ts-check
/**
 * `c-empty-state` — icon, one sentence, one action (DESIGN.md §6).
 *
 * @example
 * createEmptyState({ icon: 'i-image', titleKey: 'sidebar.images.empty' });
 */
import { getDocument, icon, setLabel } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} EmptyStateOptions
 * @property {string} [icon] sprite id
 * @property {string} [title]
 * @property {string} [titleKey]
 * @property {string} [description]
 * @property {string} [descriptionKey]
 * @property {HTMLElement} [action] a `createButton` result
 * @property {boolean} [compact] sidebar variant (no 40px icon)
 */

/**
 * @param {EmptyStateOptions} options
 * @param {Deps} [deps]
 * @returns {HTMLDivElement}
 */
export function createEmptyState(options, deps = {}) {
  const d = getDocument(deps);
  const root = d.createElement('div');
  root.className = 'c-empty-state' + (options.compact ? ' c-empty-state--compact' : '');
  if (options.icon) {
    const mark = d.createElement('div');
    mark.className = 'c-empty-state__icon';
    mark.appendChild(icon(deps, options.icon, options.compact ? 20 : 40));
    root.appendChild(mark);
  }
  const title = d.createElement('p');
  title.className = 'c-empty-state__title';
  setLabel(title, { text: options.title, textKey: options.titleKey }, deps);
  root.appendChild(title);
  if (options.description || options.descriptionKey) {
    const desc = d.createElement('p');
    desc.className = 'c-empty-state__description';
    setLabel(desc, { text: options.description, textKey: options.descriptionKey }, deps);
    root.appendChild(desc);
  }
  if (options.action) {
    const actions = d.createElement('div');
    actions.className = 'c-empty-state__actions';
    actions.appendChild(options.action);
    root.appendChild(actions);
  }
  return root;
}
