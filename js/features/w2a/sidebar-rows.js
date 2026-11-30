// @ts-check
/**
 * Sidebar rows: the `c-row` contract on top of the rows `main.js` renders.
 *
 * One class vocabulary (title, meta, actions), tooltips on titles, and row
 * actions that are not separate tab stops until the row has focus. The rows
 * themselves (and `ROW_H`) stay owned by the virtual scroller.
 */
import { attachTooltip } from '../../components/tooltip.js';

/**
 * @param {Element} row
 */
export function decorateRow(row) {
  if (!(row instanceof HTMLElement)) return;
  if (row.dataset.cRow === '1') return;
  row.dataset.cRow = '1';
  row.classList.add('c-row');

  const title = row.querySelector('.img-name, .proj-name');
  if (title) {
    title.classList.add('c-row__title');
    const text = (title.textContent || '').trim();
    if (text && !title.hasAttribute('data-tooltip')) {
      attachTooltip(/** @type {HTMLElement} */ (title), { text });
    }
  }
  const meta = row.querySelector('.proj-count, .img-days, .section-count');
  if (meta) meta.classList.add('c-row__meta');
  row.querySelectorAll('.proj-settings, .proj-del').forEach((el) => {
    el.classList.add('c-row__action');
  });
  const trashActions = row.querySelector('.trash-actions');
  if (trashActions) trashActions.classList.add('c-row__actions');
  row.querySelectorAll('.trash-act').forEach((el) => {
    el.classList.add('c-row__action');
  });
  // Row actions are invisible until the row is hovered/focused, so they must
  // not be tab stops of their own; `list-keyboard.js` opens them on row focus.
  row.querySelectorAll('.img-action').forEach((el) => el.setAttribute('tabindex', '-1'));
}

/**
 * @param {Element} root
 */
function decorateRowsIn(root) {
  if (!(root instanceof HTMLElement)) return;
  if (root.matches('.img-row, #projects > div[data-project-id]')) decorateRow(root);
  root.querySelectorAll('.img-row, #projects > div[data-project-id]').forEach(decorateRow);
}

export function installSidebarRows() {
  const targets = [document.getElementById('projects'), document.getElementById('imageListInner')];
  let queued = false;
  const flush = () => {
    queued = false;
    for (const target of targets) if (target) decorateRowsIn(target);
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(flush);
  };
  for (const target of targets) {
    if (target) decorateRowsIn(target);
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node instanceof HTMLElement) {
            if (node.matches('.img-row, [data-project-id]')) decorateRow(node);
            else if (node.querySelector?.('.img-row, [data-project-id]')) schedule();
          }
        });
      }
    }).observe(target || document.body, { childList: true, subtree: true });
  }
}
