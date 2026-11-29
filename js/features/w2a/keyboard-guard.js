// @ts-check
/**
 * Enter/Space on a focused control must activate that control, not the canvas.
 *
 * `keyboard.js` binds Enter to "accept and next" and Space to pan on the whole
 * window and calls `preventDefault()`, so a toolbar button never receives its
 * native click. Stopping propagation for elements that have a native
 * activation default hands the key back to the platform; `stopPropagation`
 * does not cancel that default. Rows and `role="button"` spans keep their own
 * handlers (they call `stopPropagation` themselves), so they are not listed.
 *
 * W7 exception — Enter while a SAM preview is pending. The canvas cancels
 * `pointerdown` (`js/canvas.js`), so clicking a pig never moves the focus: it
 * stays on the SAM toggle the user pressed a moment ago. Fired at a button,
 * this key would activate it and toggle SAM mode off, throwing the preview
 * away. The key must instead reach the single router in `keyboard.js`, which
 * confirms the preview and cancels the default. The exception is kept narrow:
 * an open dialog still owns Enter (targets inside it take today's path), and
 * Space keeps activating the focused control in every case.
 *
 * The pending preview is read from the rendered `#samPreview` node — the same
 * single truth `keyboard.js` uses. No new `window.*` global: the repaint in
 * `renderBoxes()` re-appends the node, so the DOM cannot go stale.
 */
const ACTIVATABLE = 'button, a[href], summary, input[type="checkbox"], input[type="radio"]';

/**
 * A dialog owns the keyboard while it is on top of the stack.
 * @returns {boolean}
 */
function _modalOpen() {
  const app = /** @type {any} */ (window);
  return Array.isArray(app.MODAL_STACK) && app.MODAL_STACK.length > 0;
}

export function installKeyboardGuard() {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest(ACTIVATABLE)) return;
    if (event.key === 'Enter' && !_modalOpen() && document.getElementById('samPreview')) return;
    event.stopPropagation();
  }, true);
}
