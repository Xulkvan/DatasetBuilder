// @ts-check
/**
 * Photo-row actions: one kebab, one menu (S3 / W9, finding N6).
 *
 * Three `.img-action` buttons (rename / reveal / delete) sat at the end of a
 * 221px row; on hover they took ~78px and squeezed the filename from 118px to
 * 92px. They are replaced by one 24px kebab (26px with its margin) that opens
 * the shared `.c-popover` menu — the same rounded glass surface the model list
 * and the toolbar menus use (DESIGN §4 "Select / Menu": radius 10, elev-2, 28px
 * rows).
 *
 * The menu is built on first open, not at row render: a 500-row project would
 * otherwise carry 500 detached menus. Only photo rows in the project list get
 * it (owner decision D3); trash rows keep their two buttons.
 *
 * Placement, outside-click, Escape and the flip above the anchor are owned by
 * `createPopover`; this module adds the menu keyboard model (ArrowUp/ArrowDown,
 * Home/End, Tab closes) and the three translated items.
 */
import { createPopover } from '../components/popover.js';
import { icon, nextId } from '../components/_shared.js';

/** Read-only bridge for the legacy popover helper this module closes first. */
const app = /** @type {any} */ (window);

/**
 * @typedef {Object} ImageRowActionsDeps
 * @property {() => void} rename
 * @property {() => void} reveal
 * @property {() => void} remove
 * @property {(key: string, params?: Record<string, unknown>) => string} t
 */

/**
 * @typedef {Object} MenuSpec
 * @property {string} key translated label
 * @property {string} icon sprite symbol id, e.g. `i-edit`
 * @property {() => void} run
 * @property {boolean} [danger]
 */

/**
 * One `role="menuitem"` button. Every item is `tabindex="-1"`: a menu is one
 * tab stop (the kebab), and the arrows move inside it.
 * @param {Document} doc
 * @param {MenuSpec} spec
 * @param {string} label
 * @returns {HTMLButtonElement}
 */
function menuItem(doc, spec, label) {
  const item = doc.createElement('button');
  item.type = 'button';
  item.className = spec.danger ? 'c-popover__item is-danger' : 'c-popover__item';
  item.setAttribute('role', 'menuitem');
  item.tabIndex = -1;
  item.appendChild(icon({ document: doc }, spec.icon, 14));
  const text = doc.createElement('span');
  text.textContent = label;
  item.appendChild(text);
  return item;
}

/**
 * Append the row's kebab and return it; the caller appends it to the row.
 *
 * @param {HTMLElement} row
 * @param {{ id: number, filename: string }} img
 * @param {ImageRowActionsDeps} deps
 * @returns {HTMLButtonElement}
 */
export function buildImageRowActions(row, img, deps) {
  const doc = row.ownerDocument;
  const button = doc.createElement('button');
  button.type = 'button';
  // Names the `role="menu"` surface through `aria-labelledby` (a menu without a
  // name is announced as just "menu").
  button.id = nextId('img-actions');
  button.className = 'img-action img-more';
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', deps.t('images.actions.aria', { name: img.filename }));
  button.dataset.tooltip = deps.t('images.actions');
  button.appendChild(icon({ document: doc }, 'i-ellipsis', 14));

  /** @type {ReturnType<typeof createPopover> | null} */
  let popover = null;
  /** True while the menu owns the interaction. */
  let menuOpen = false;

  /**
   * `.img-row .img-action` is `visibility:hidden` unless the row is hovered or
   * focused (`style.css`), and a hidden button cannot take focus: `focus()`
   * silently does nothing and the browser drops focus to `<body>`. Focus moves
   * into the menu, which lives in `<body>`, so neither `:hover` nor
   * `:focus-within` keeps the kebab alive at that moment. Pin it while the menu
   * is open and while the kebab itself owns the focus, so Escape and Tab can
   * hand focus back to a visible control. The pin ends on the next blur.
   */
  const syncPinned = () => {
    button.classList.toggle('is-open', menuOpen || doc.activeElement === button);
  };
  button.addEventListener('focus', syncPinned);
  button.addEventListener('blur', syncPinned);

  /** The whole menu, built once on first open. */
  const buildMenu = () => {
    const content = doc.createElement('div');
    /** @type {MenuSpec[]} */
    const specs = [
      { key: 'common.rename', icon: 'i-edit', run: deps.rename },
      { key: 'images.reveal', icon: 'i-folder', run: deps.reveal },
      { key: 'common.delete', icon: 'i-trash', run: deps.remove, danger: true },
    ];
    for (const spec of specs) content.appendChild(menuItem(doc, spec, deps.t(spec.key)));

    /** @type {HTMLElement[]} */
    const items = Array.from(content.querySelectorAll('[role="menuitem"]'));

    /** @type {(() => void) | null} */
    let detachScroll = null;

    const created = createPopover(
      {
        anchor: button,
        content,
        role: 'menu',
        placement: 'bottom-end',
        className: 'c-popover--menu img-actions-menu',
        onOpen: () => {
          menuOpen = true;
          syncPinned();
          items[0]?.focus({ preventScroll: true });
          // The kebab sits in the scrolling sidebar body, so a scroll would leave
          // the menu floating away from its anchor: it closes instead. Capture,
          // because an inner scroller's `scroll` event does not bubble.
          const closeOnScroll = () => { created.close(); };
          doc.addEventListener('scroll', closeOnScroll, true);
          detachScroll = () => doc.removeEventListener('scroll', closeOnScroll, true);
        },
        onClose: () => {
          if (detachScroll) detachScroll();
          detachScroll = null;
          menuOpen = false;
          // One frame later, not now: on the Escape path `createPopover` focuses
          // the anchor *after* `close()` returns, and only that focus should keep
          // the kebab pinned. While the clock is throttled the pin simply lasts a
          // frame longer, which is the safe direction.
          requestAnimationFrame(syncPinned);
        },
      },
      { document: doc },
    );
    created.root.setAttribute('aria-labelledby', button.id);

    // A click on an item is a selection: hand focus back to the kebab, close,
    // then run the action. Focus first, because `focus()` only works on a
    // visible button, and the action's dialog captures the kebab as its return
    // target while it is still laid out.
    content.addEventListener('click', (event) => {
      const target = event.target;
      const item = target instanceof Element ? target.closest('[role="menuitem"]') : null;
      if (!item) return;
      const index = items.indexOf(/** @type {HTMLElement} */ (item));
      button.focus({ preventScroll: true });
      created.close();
      specs[index]?.run();
    }, true);

    created.root.addEventListener('keydown', (event) => {
      const active = doc.activeElement;
      const index = active instanceof HTMLElement ? items.indexOf(active) : -1;
      // The menu owns these keys while it is open: `js/keyboard.js` also maps
      // the arrows (image navigation) and would move focus out of the menu.
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        items[index < 0 ? 0 : (index + 1) % items.length]?.focus({ preventScroll: true });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        items[index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length]
          ?.focus({ preventScroll: true });
      } else if (event.key === 'Home') {
        event.preventDefault();
        event.stopPropagation();
        items[0]?.focus({ preventScroll: true });
      } else if (event.key === 'End') {
        event.preventDefault();
        event.stopPropagation();
        items[items.length - 1]?.focus({ preventScroll: true });
      } else if (event.key === 'Tab') {
        // Closing releases the menu; focus returns to the kebab first, so the
        // browser moves on from there and Tab is never swallowed.
        event.stopPropagation();
        button.focus({ preventScroll: true });
        created.close();
      }
    });

    return created;
  };

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    // The legacy menus (sort/filter/export/…) are `.sort-menu` toggles with
    // their own outside-click handlers; close them before opening this one.
    app.closeAllPopovers?.(null);
    if (!popover) popover = buildMenu();
    popover.toggle();
  });

  return button;
}
