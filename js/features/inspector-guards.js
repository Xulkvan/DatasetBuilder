// @ts-check
/**
 * Inspector guards — W4.4 (item 29).
 *
 * The inspector is always visible: its sections, its quick actions and the tag
 * block exist without an open image or a selected box, so a click can no longer
 * be prevented by hiding the control. Each guarded handler asks this module
 * first; a guard that fails says why in the toolbar status and fires the warning
 * haptic, and the handler returns without touching its own state.
 *
 * The module owns no state and assigns no globals. It reads the same legacy
 * entry points `main.js` already exposes (`t`, `setStatus`, `haptic`,
 * `getSelectedIndices`, `window.currentImageId`, `window.AppState`) through a
 * typed readonly bridge, exactly like `js/features/w2a/legacy.js`.
 *
 * S1: some actions work on the whole frame (behaviour detection, pose) and only
 * need the frame to carry at least one box: `requireBoxesOnImage` is their gate.
 */

/**
 * @typedef {{ boxes?: unknown }} GuardState
 *
 * @typedef {Window & typeof globalThis & {
 *   t?: (key: string, vars?: Record<string, string | number>) => string,
 *   setStatus?: (message: string, ttl?: number) => void,
 *   haptic?: (kind: string) => void,
 *   getSelectedIndices?: () => number[],
 *   currentImageId?: unknown,
 *   AppState?: GuardState,
 * }} GuardWindow
 */

/** @type {GuardWindow} */
const w = /** @type {GuardWindow} */ (window);

/**
 * Translate through the legacy dictionary, falling back to the key.
 * @param {string} key
 * @returns {string}
 */
function tr(key) {
  try {
    const value = w.t?.(key);
    if (value) return value;
  } catch (e) {
    // ignore: the fallback below is deliberately the key
  }
  return key;
}

/**
 * Say why nothing happened: status text plus the warning haptic.
 * @param {string} message
 * @returns {void}
 */
function report(message) {
  try {
    w.setStatus?.(message, 2500);
  } catch (e) {
    // a status miss must not break the handler
  }
  try {
    w.haptic?.('warning');
  } catch (e) {
    // a haptic miss must not break the handler
  }
}

/** @returns {boolean} an image is open in the viewer */
export function hasImage() {
  return Boolean(w.currentImageId);
}

/** @returns {boolean} at least one annotation box is selected */
export function hasBox() {
  try {
    const selected = w.getSelectedIndices?.();
    return Array.isArray(selected) && selected.length > 0;
  } catch (e) {
    return false;
  }
}

/**
 * Require an open image.
 * @returns {boolean} true when the caller may continue
 */
export function requireImage() {
  if (hasImage()) return true;
  report(tr('inspector.selectImage'));
  return false;
}

/**
 * Require a selected box.
 *
 * A box implies an image, so the image guard answers first: the acceptance is
 * "no image -> select an image", "image without a box -> select a box".
 * @returns {boolean} true when the caller may continue
 */
export function requireBox() {
  if (!hasImage()) {
    report(tr('inspector.selectImage'));
    return false;
  }
  if (hasBox()) return true;
  report(tr('msg_dec384'));
  return false;
}

/**
 * @returns {boolean} the open image carries at least one annotation box
 */
export function hasBoxesOnImage() {
  const state = w.AppState;
  return Boolean(state && Array.isArray(state.boxes) && state.boxes.length > 0);
}

/**
 * Require an open image that has at least one box, without requiring a selection.
 *
 * S1: behaviour detection and pose work on every box of the frame, so a frame
 * with boxes and nothing selected must pass. The messages stay distinct:
 * no image -> "select an image", an empty frame -> "no boxes on this photo".
 * @returns {boolean} true when the caller may continue
 */
export function requireBoxesOnImage() {
  if (!hasImage()) {
    report(tr('inspector.selectImage'));
    return false;
  }
  if (hasBoxesOnImage()) return true;
  report(tr('inspector.noBoxes'));
  return false;
}
