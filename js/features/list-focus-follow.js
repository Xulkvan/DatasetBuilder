// @ts-check
/**
 * The list focus ring follows the open frame (S1 step 5).
 *
 * `renderImageList` / `syncVisibleRows` move the `.active` class to the frame
 * that is now open, and `list-keyboard.js` (frozen) keeps the roving tab stop
 * on the row the user tabbed to. Paging with ArrowLeft/ArrowRight or N/P
 * therefore left the blue focus ring behind on the previous row: the tab stop
 * had already moved to the new row, but the focus did not.
 *
 * This module does one thing: when `.active` lands on a row while the focus is
 * on a row of that same list, the focus moves to the newly active row. Focus
 * that sits anywhere else — the canvas, a checkbox, a row action, another list
 * — is never touched, so keyboard input from the canvas and the command palette
 * keeps working exactly as before.
 *
 * No imports (a unit test loads this source through `data:text/javascript`) and
 * no globals; `document` is an optional parameter for such a test.
 */

/** @typedef {{ classList: { contains(token: string): boolean } }} FocusTarget */

/**
 * Should the frame change move the focus ring?
 *
 * Yes only when the focused element is itself a list row and the active row is
 * a different one. A checkbox, a row action button or the canvas keeps the
 * focus it has.
 *
 * @param {FocusTarget | null | undefined} focusedRow the element that has focus
 * @param {FocusTarget | null | undefined} activeRow the row that just became active
 * @returns {boolean}
 */
export function shouldMoveFocus(focusedRow, activeRow) {
  if (!focusedRow || !activeRow) return false;
  if (focusedRow === activeRow) return false;
  try {
    return focusedRow.classList.contains('img-row');
  } catch (e) {
    return false;
  }
}

/** Installed once per page; `boot()` runs on every locale-independent path. */
let installed = false;

/**
 * Move focus to the active row whenever `.active` changes under a focused row.
 *
 * @param {Document} [doc]
 * @returns {void}
 */
export function installListFocusFollow(doc = document) {
  if (installed) return;
  const inner = doc.getElementById('imageListInner');
  if (!inner) return;
  installed = true;
  /** @type {Element | null} */
  let tabStop = null;
  const follow = () => {
    const active = inner.querySelector('.img-row.active[data-image-id]');
    if (!active) return;
    if (!shouldMoveFocus(doc.activeElement, active)) return;
    if (tabStop && tabStop !== active && tabStop.isConnected) tabStop.setAttribute('tabindex', '-1');
    active.setAttribute('tabindex', '0');
    tabStop = active;
    /** @type {HTMLElement} */ (active).focus({ preventScroll: true });
  };
  new MutationObserver(follow).observe(inner, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class'],
  });
}
