// @ts-check
/**
 * Keyboard access for the two long lists.
 *
 * The legacy rows are `<div role="option">` with a click handler but no
 * `tabindex`, so keyboard users could not reach a project or an image at all.
 * Making every row tabbable would mean 500 Tab presses, so each list keeps one
 * tab stop: arrows move focus, Home/End jump to the rendered ends, Enter/Space
 * activates the row's own handler. Selection stays owned by `main.js`.
 */

/**
 * Install a roving tab stop on a list.
 *
 * One item is in the Tab order; arrows/Home/End move focus, Enter/Space click
 * the focused item. Used by the two sidebar lists and by the command palette
 * result list.
 *
 * @param {HTMLElement | null} container
 * @param {string} selector
 * @param {{ ariaSelected?: boolean }} [options]
 */
export function installRovingTabStop(container, selector, options = {}) {
  if (!container) return;
  const items = () => Array.from(container.querySelectorAll(selector));
  const syncAria = options.ariaSelected || selector.startsWith('.img-row');
  /** @param {Element | null} current @param {Element} fallback */
  const makeTabStop = (current, fallback) => {
    for (const item of items()) {
      const isStop = item === current || (!current && item === fallback);
      item.setAttribute('tabindex', isStop ? '0' : '-1');
      if (syncAria) {
        item.setAttribute('aria-selected', item.classList.contains('active') ? 'true' : 'false');
      }
    }
  };
  const ensureTabStop = () => {
    const rows = items();
    if (!rows.length) return;
    const active = rows.find((row) => row.classList.contains('active') || row.classList.contains('active-project')) || null;
    const current = rows.find((row) => row.getAttribute('tabindex') === '0') || null;
    if (current && (!active || current === active)) return;
    makeTabStop(active, current || /** @type {Element} */ (rows[0]));
  };

  makeTabStop(null, /** @type {Element} */ (items()[0] || container));
  ensureTabStop();

  container.addEventListener('focusin', (event) => {
    const row = /** @type {Element | null} */ (
      event.target instanceof Element ? event.target.closest(selector) : null
    );
    if (row && container.contains(row)) {
      makeTabStop(row, row);
      row.querySelectorAll('.img-action').forEach((el) => el.setAttribute('tabindex', '0'));
    }
  });
  container.addEventListener('focusout', (event) => {
    const row = /** @type {Element | null} */ (
      event.target instanceof Element ? event.target.closest(selector) : null
    );
    if (!row) return;
    const to = /** @type {Node | null} */ (event.relatedTarget);
    if (to && row.contains(to)) return;
    row.querySelectorAll('.img-action').forEach((el) => el.setAttribute('tabindex', '-1'));
  });

  new MutationObserver(() => {
    ensureTabStop();
    // Keep aria-selected in sync after `main.js` repaints the list.
    if (selector.startsWith('.img-row')) {
      for (const row of items()) {
        row.setAttribute('aria-selected', row.classList.contains('active') ? 'true' : 'false');
      }
    }
  }).observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  container.addEventListener('keydown', (event) => {
    const row = /** @type {HTMLElement | null} */ (
      event.target instanceof Element ? event.target.closest(selector) : null
    );
    if (!row || !container.contains(row)) return;
    const rows = items();
    const index = rows.indexOf(row);
    let next = -1;
    if (event.key === 'ArrowDown') next = Math.min(index + 1, rows.length - 1);
    else if (event.key === 'ArrowUp') next = Math.max(index - 1, 0);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = rows.length - 1;
    else if (event.key === 'Enter' || event.key === ' ') {
      // Space would scroll the sidebar; the row's own click handler decides.
      event.preventDefault();
      event.stopPropagation();
      row.click();
      return;
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const target = /** @type {HTMLElement | undefined} */ (rows[next]);
    if (!target || target === row) return;
    makeTabStop(target, target);
    target.focus({ preventScroll: false });
  });
}

export function installListKeyboard() {
  installRovingTabStop(document.getElementById('projects'), '#projects > div[data-project-id]');
  installRovingTabStop(document.getElementById('imageListInner'), '.img-row[data-image-id]');
}
