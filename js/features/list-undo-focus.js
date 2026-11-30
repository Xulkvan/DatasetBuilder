// @ts-check
/**
 * Keyboard scope for the sidebar image list.
 *
 * `undoListAction()` / `redoListAction()` re-render `#imageListInner`. Rows
 * added by that repaint have no tab-stop yet (`list-keyboard.js::ensureTabStop`
 * only promotes a row when the current stop is stale), and a `div` without
 * `tabindex` cannot take focus, so the focused row is lost to `<body>` and the
 * next Ctrl+Z / Ctrl+Y would undo the canvas instead of the list.
 *
 * `keepListScope` waits for the list action, then puts the focus back — on a
 * restored row when the action carries ids, otherwise on the first surviving
 * row, otherwise on the list container. It only reclaims a focus that is still
 * ours (or `force`d by an explicit click on the toast Undo), so a user who
 * clicked a field, a dialog or the project list in the meantime keeps their
 * place. `preventScroll` keeps a long list where the user left it.
 */

/**
 * @param {unknown} action Promise returned by the list undo/redo (or undefined)
 * @param {number[] | undefined} ids Image ids the action touched
 * @param {{ doc?: Document, force?: boolean }} [options]
 */
export function keepListScope(action, ids, options = {}) {
  const doc = options.doc || document;
  const force = options.force === true;
  // A rejected action must not surface here: the caller owns its own error UI.
  Promise.resolve(action).then(() => undefined, () => undefined).then(() => {
    const list = doc.getElementById('imageListInner');
    if (!list) return;
    const active = doc.activeElement;
    const ours = !active || active === doc.body || list.contains(active);
    if (!force && !ours) return;
    /** @type {Element | null} */
    let row = null;
    for (const id of ids || []) {
      row = list.querySelector(`.img-row[data-image-id="${id}"]`);
      if (row) break;
    }
    if (!row) row = list.querySelector('.img-row[data-image-id]');
    const target = row || list;
    if (target instanceof HTMLElement) {
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
  });
}
