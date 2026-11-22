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
 */
export function installKeyboardGuard() {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('button, a[href], summary, input[type="checkbox"], input[type="radio"]')) {
      event.stopPropagation();
    }
  }, true);
}
