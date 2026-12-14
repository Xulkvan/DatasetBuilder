// @ts-check
/**
 * Closing the open frame when the project changes (S1 step 4).
 *
 * Clicking another project used to keep the previous project's frame, its boxes
 * and its save target on screen: the next save would have posted annotations to
 * an image of a project the user had already left. The switch now commits the
 * open frame first — the same silent save `selectImage` uses — and closes it,
 * so the canvas falls back to the empty state until the new list is loaded.
 *
 * Two functions, both pure orchestration over the legacy window handles:
 *
 * - `commitOpenImageForSwitch()` answers `true` when there is nothing to lose
 *   (no image, or a clean image) and after a successful silent save. A rejected
 *   save answers `false`: `_performSave` has already shown the error, and the
 *   caller must not switch.
 * - `closeOpenImage()` clears the viewer state in a fixed order — state, the
 *   `<img>`, the debug layer, the canvas, the history, the dirty flag, the
 *   inspector counter and the tag chips.
 *
 * No imports (a unit test loads this source through `data:text/javascript`) and
 * no globals; `window`/`document` are optional parameters for such a test.
 */

/**
 * The reactive store: `window.AppState` and `window.State` point at the same
 * object (`js/main.js:863-864`).
 * @typedef {{
 *   currentImageId?: number | null,
 *   boxes?: unknown[],
 *   selectedIndex?: number,
 *   multiSelected?: { clear?: () => void },
 * }} SwitchState
 *
 * The legacy handles this module needs. Everything is optional: the real
 * `window` publishes them during `main.js` evaluation, and a test passes fakes.
 * @typedef {Window & typeof globalThis & {
 *   AppState?: SwitchState,
 *   State?: SwitchState,
 *   isDirty?: boolean,
 *   saveAnnotations?: (options?: { silent?: boolean }) => Promise<unknown> | unknown,
 *   _clearDebugBoxes?: () => void,
 *   renderBoxes?: () => void,
 *   showCanvas?: (show: boolean) => void,
 *   resetHistory?: () => void,
 *   markClean?: () => void,
 *   updateDelBoxBtn?: () => void,
 *   _refreshAttrBar?: () => void,
 *   renderTagChips?: () => void,
 * }} SwitchWindow
 */

/**
 * Save the open frame before the project switch, if it has unsaved edits.
 *
 * @param {SwitchWindow} [win]
 * @returns {Promise<boolean>} true when the caller may switch
 */
export async function commitOpenImageForSwitch(win = window) {
  const state = win.AppState || win.State;
  if (!state || state.currentImageId === null || state.currentImageId === undefined) return true;
  if (win.isDirty === false) return true;
  try {
    const save = win.saveAnnotations;
    if (!save) return true;
    await save({ silent: true });
    return true;
  } catch (e) {
    // `_performSave` has already reported the error to the user.
    return false;
  }
}

/**
 * Clear the viewer so no frame of the previous project stays on screen.
 *
 * The order is part of the contract: state first (so every render reads the new
 * state), then the `<img>` and its error placeholder, then the layers, history,
 * dirty flag, inspector counter and tags.
 *
 * @param {SwitchWindow} [win]
 * @param {Document} [doc]
 * @returns {void}
 */
export function closeOpenImage(win = window, doc = document) {
  const state = win.AppState || win.State;
  if (state) {
    state.currentImageId = null;
    state.boxes = [];
    state.selectedIndex = -1;
  }
  // `multiSelected` is reachable through `window.State` only (`js/main.js:864`).
  const store = win.State || win.AppState;
  store?.multiSelected?.clear?.();
  const img = doc.getElementById('image');
  if (img) {
    img.removeAttribute('src');
    const parent = img.parentNode;
    if (parent) parent.querySelectorAll('.missing-image-placeholder').forEach((el) => el.remove());
  }
  win._clearDebugBoxes?.();
  win.renderBoxes?.();
  win.showCanvas?.(false);
  win.resetHistory?.();
  win.markClean?.();
  win.updateDelBoxBtn?.();
  win._refreshAttrBar?.();
  win.renderTagChips?.();
}
