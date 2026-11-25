// @ts-check
/**
 * `.sort-menu` → `c-popover`.
 *
 * The five legacy menus (sort, filter, export, bulk tag, file operations) keep
 * their ids and their content nodes, so the controllers in `js/main.js` keep
 * finding the same buttons and checkboxes. Only the container and the open
 * contract change: `createPopover` owns placement, outside-click and Escape,
 * and the anchor click is intercepted before the legacy `.open` toggles.
 */
import { createPopover } from '../../components/popover.js';
import { app } from './legacy.js';

/**
 * @typedef {Object} MenuPair
 * @property {string} menuId
 * @property {string} anchorId
 */

/** @type {MenuPair[]} */
const MENUS = [
  { menuId: 'sortMenu', anchorId: 'sortBtn' },
  { menuId: 'filterMenu', anchorId: 'filterBtn' },
  { menuId: 'exportMenu', anchorId: 'exportBtn' },
  { menuId: 'bulkTagMenu', anchorId: 'bulkTagBtn' },
  { menuId: 'fileOpsMenu', anchorId: 'fileOpsBtn' },
];

/**
 * Popovers created by this module, so another menu can close them without
 * synthesising the pointerdown they listen for.
 * @type {{ popover: { isOpen: () => boolean, close: () => void } }[]}
 */
const menuPopovers = [];

/**
 * Close every migrated menu popover. Used by the toolbar More menu: a keyboard
 * activation produces no `pointerdown`, so the popover's own outside handler
 * never runs.
 */
export function closeMenuPopovers() {
  for (const entry of menuPopovers) {
    if (entry.popover.isOpen()) entry.popover.close();
  }
}

/**
 * @param {MenuPair} pair
 */
function migrateMenu(pair) {
  const menu = document.getElementById(pair.menuId);
  const anchor = document.getElementById(pair.anchorId);
  if (!menu || !anchor || menu.classList.contains('c-popover')) return;

  const content = document.createElement('div');
  content.className = 'c-popover__content';
  while (menu.firstChild) content.appendChild(menu.firstChild);

  const keepClass = menu.classList.contains('filter-menu') ? 'filter-menu' : '';
  const popover = createPopover({
    anchor,
    content,
    role: pair.menuId === 'filterMenu' ? 'dialog' : 'menu',
    placement: 'bottom-start',
    className: `c-popover--menu ${keepClass}`.trim(),
  });
  popover.root.id = pair.menuId;
  menuPopovers.push({ popover });
  for (const attr of ['aria-label', 'aria-labelledby']) {
    const value = menu.getAttribute(attr);
    if (value) popover.root.setAttribute(attr, value);
  }
  popover.root.querySelectorAll('button').forEach((button) => {
    button.classList.add('c-popover__item');
  });
  // Keep the scroll container in the document while closed: `main.js` binds
  // its buttons at boot and later looks the menu up by id.
  document.body.appendChild(popover.root);
  menu.remove();

  anchor.setAttribute('aria-haspopup', 'menu');
  anchor.setAttribute('aria-expanded', 'false');

  // Capture on the anchor: the legacy delegated/direct click handlers must not
  // also toggle `.open` on a menu that no longer uses that contract.
  anchor.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!popover.isOpen() && pair.menuId === 'bulkTagMenu') app.renderBulkTagMenu?.();
      popover.toggle();
    },
    true,
  );

  // Close after an action button, but keep the menu open for multi-select
  // controls (filter checkboxes, bulk tag toggles).
  popover.root.addEventListener(
    'click',
    (event) => {
      const target = /** @type {Element | null} */ (
        event.target instanceof Element ? event.target : null
      );
      const button = target?.closest('button');
      if (!button || button.classList.contains('bulk-tag-item')) return;
      queueMicrotask(() => popover.close());
    },
    true,
  );
}

export function installMenus() {
  for (const pair of MENUS) migrateMenu(pair);
}
