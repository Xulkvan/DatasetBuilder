// @ts-check
/**
 * Version history renderer.
 *
 * Lives in `js/features/` so `js/main.js` stays frozen: `openVersions()` only
 * imports this module on demand and opens the modal. Categories are objects in
 * `js/changelog.js` (`{ category, icon }`); the icon is a sprite id resolved
 * through `setIcon`, so a heading cannot paste a path or an emoji
 * (`docs/design/icons.md`).
 */

import { VERSION_HISTORY, changesFor } from '../changelog.js';
import { setIcon } from './icons.js';
import { app } from './w2b/legacy.js';

/** @typedef {import('../changelog.js').ChangeCategory} ChangeCategory */
/** @typedef {import('../changelog.js').ChangeLine} ChangeLine */

/**
 * @param {ChangeLine} line
 * @returns {line is ChangeCategory}
 */
function isCategory(line) {
  return typeof line === 'object' && line !== null && 'category' in line;
}

/**
 * Render every version into `#versionsList`. Content is built with DOM nodes,
 * never `innerHTML`; only the icon module writes the static sprite markup.
 */
export function renderVersions() {
  const list = document.getElementById('versionsList');
  if (!list) return;
  const lang = app.getLang?.() || 'ru';
  const frag = document.createDocumentFragment();

  for (const entry of VERSION_HISTORY) {
    const block = document.createElement('div');
    block.className = 'version-entry';

    const header = document.createElement('div');
    header.className = 'version-header';
    const num = document.createElement('span');
    num.className = 'version-num';
    num.textContent = entry.version;
    header.appendChild(num);
    if (entry.current) {
      const current = document.createElement('span');
      current.className = 'version-current';
      current.textContent = app.t ? app.t('versions.current') : '';
      header.appendChild(current);
    }
    block.appendChild(header);

    const ul = document.createElement('ul');
    ul.className = 'version-changes';
    /** @type {HTMLLIElement | null} */
    let currentLi = null;

    for (const line of changesFor(entry, lang)) {
      if (isCategory(line)) {
        const category = document.createElement('li');
        category.className = 'version-category';
        const icon = document.createElement('span');
        icon.className = 'version-category-icon';
        setIcon(icon, line.icon, 'icon-14');
        const label = document.createElement('span');
        label.textContent = line.category;
        category.append(icon, label);
        ul.appendChild(category);
        currentLi = category;
        continue;
      }

      if (/^\s/.test(line) && currentLi) {
        currentLi.appendChild(document.createElement('br'));
        currentLi.appendChild(document.createTextNode(line.replace(/^\s+/, '')));
        continue;
      }

      const item = document.createElement('li');
      item.textContent = line;
      ul.appendChild(item);
      currentLi = item;
    }

    block.appendChild(ul);
    frag.appendChild(block);
  }

  list.innerHTML = '';
  list.appendChild(frag);
}
