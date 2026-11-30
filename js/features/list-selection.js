// @ts-check
/**
 * Sidebar list selection sync (W7.1, item 25).
 *
 * `renderImageList` virtualises the image list: it repaints only when the
 * visible window of rows changes. While the window is unchanged it returns
 * early after touching the rows already in the DOM — which used to be the
 * `.active` class only. Select all, clear, batch delete and every other
 * external mutation of `selectedForDelete` therefore left the rendered
 * checkboxes stale: the header said "all selected" and no row agreed.
 *
 * `syncVisibleChecks` is the missing half of that in-place sync. It writes the
 * `checked` **property** of every rendered `.img-check` input (setting the
 * attribute would not move the input state) and skips section and project rows
 * that own no checkbox. `syncVisibleRows` is the one call `renderImageList`
 * makes when the window is unchanged: the checkboxes plus the active row.
 *
 * Pure DOM, no state of its own, no globals. Imported by `js/main.js`.
 */

/**
 * Anything with membership and iteration: a `Set` of image ids on the page, or
 * the ids as a plain array in a test.
 * @typedef {{ has(value: unknown): boolean, [Symbol.iterator](): Iterator<unknown> }} SelectionSource
 */

/**
 * The part of an `<input type="checkbox">` this module writes.
 * @typedef {{ checked: boolean }} Checkbox
 */

/**
 * The rectangle of a row and of the container that holds it. Declared
 * structurally so the helpers stay testable without a DOM implementation.
 * @typedef {{
 *   classList: { contains(token: string): boolean, toggle(token: string, force?: boolean): void },
 *   dataset: { [key: string]: string | undefined },
 *   querySelector(selector: string): Element | null,
 * }} Row
 */

/** @typedef {{ querySelectorAll(selector: string): Iterable<Row> }} RowHost */

/**
 * The ids of a selection source as comparable strings. `dataset.imageId` is
 * always a string, while `selectedForDelete` holds numbers, so the two sets can
 * only be compared after normalising.
 * @param {SelectionSource} selected
 * @returns {Set<string>}
 */
function selectionKeys(selected) {
  /** @type {Set<string>} */
  const keys = new Set();
  for (const id of selected) keys.add(String(id));
  return keys;
}

/**
 * Write the rendered checkboxes from the selection. Rows whose id is selected
 * get a checkmark, every other rendered row is cleared. Section rows (no image
 * id of their own) and trash project rows (no checkbox) are skipped.
 * @param {RowHost | null | undefined} inner
 * @param {SelectionSource} selected
 * @returns {void}
 */
export function syncVisibleChecks(inner, selected) {
  if (!inner || !selected) return;
  const keys = selectionKeys(selected);
  for (const row of inner.querySelectorAll('.img-row')) {
    if (row.classList.contains('section-row')) continue;
    const key = row.dataset.imageId;
    if (!key) continue;
    const cb = /** @type {Checkbox | null} */ (row.querySelector('.img-check'));
    if (!cb) continue;
    const next = keys.has(String(key));
    if (cb.checked !== next) cb.checked = next;
  }
}

/**
 * Sync the rows the list already has: checkbox state and the active row. This
 * is what `renderImageList` calls when the visible window did not change.
 * @param {RowHost | null | undefined} inner
 * @param {SelectionSource} selected
 * @param {number | string | null | undefined} currentId
 * @returns {void}
 */
export function syncVisibleRows(inner, selected, currentId) {
  if (!inner) return;
  syncVisibleChecks(inner, selected);
  const current = currentId === null || currentId === undefined ? '' : String(currentId);
  for (const row of inner.querySelectorAll('.img-row')) {
    if (row.classList.contains('section-row')) continue;
    const isActive = row.dataset.imageId === current;
    if (isActive !== row.classList.contains('active')) row.classList.toggle('active', isActive);
  }
}
