// @ts-check
/**
 * Canvas auto-fit (V16.1.0).
 *
 * The annotation viewport is the visible crop of the 640 storage space, drawn at
 * a base `fit` scale so the photo always fills the space left by the chrome.
 * `AppState.zoom` stays the user factor on top of fit; the effective scale that
 * feeds every 640-space mapping is `fit × zoom`. These helpers are pure and
 * DOM-free so the layout maths can be tested without a browser; `js/canvas.js`
 * owns the DOM, the observer and the pointer state.
 *
 * @typedef {import('../types.js').Crop} Crop
 */

/** Smallest fit we allow; guards a degenerate column from producing 0/NaN. */
export const FIT_MIN = 0.1;
/** Largest fit we allow; a 640 asset must not be blown up past 2× (D2). */
export const FIT_MAX = 2;

/**
 * @param {number} value
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

/**
 * Fit a crop into the available box.
 *
 * `availW/availH` are the CSS pixels the card may occupy, border and padding
 * already removed. A degenerate box (hidden host, zero column) returns a zero
 * fit so the caller can fall back instead of dividing by zero.
 *
 * @param {Crop} crop
 * @param {number} availW
 * @param {number} availH
 * @returns {{ fit: number, width: number, height: number }}
 */
export function fitForAvailable(crop, availW, availH) {
  if (availW <= 0 || availH <= 0 || crop.width <= 0 || crop.height <= 0) {
    return { fit: 0, width: 0, height: 0 };
  }
  const fit = clamp(Math.min(availW / crop.width, availH / crop.height), FIT_MIN, FIT_MAX);
  return { fit, width: crop.width * fit, height: crop.height * fit };
}

/**
 * The scale the 640-space maths uses: the fitted base scale times the user zoom.
 * @param {number} fit
 * @param {number} zoom
 * @returns {number}
 */
export function effectiveScale(fit, zoom) {
  return fit * zoom;
}

/**
 * The 640-space point that currently sits at the viewport centre.
 *
 * `scale` is the effective scale (`fit × zoom`), `panX/panY` are viewport CSS
 * pixels. The result is in the 640 storage space, padding included.
 *
 * @param {Crop} crop
 * @param {number} viewportW
 * @param {number} viewportH
 * @param {number} scale
 * @param {number} panX
 * @param {number} panY
 * @returns {{ x: number, y: number }}
 */
export function anchorFromPan(crop, viewportW, viewportH, scale, panX, panY) {
  const s = scale || 1;
  return {
    x: (viewportW / 2 - panX) / s + crop.padX,
    y: (viewportH / 2 - panY) / s + crop.padY,
  };
}

/**
 * The pan that puts a 640-space point at the viewport centre.
 *
 * Inverse of `anchorFromPan`: it is what keeps the same animal centred when the
 * fit changes (D5) or when the user zoom changes.
 *
 * @param {Crop} crop
 * @param {number} viewportW
 * @param {number} viewportH
 * @param {number} scale
 * @param {number} anchorX
 * @param {number} anchorY
 * @returns {{ x: number, y: number }}
 */
export function panForAnchor(crop, viewportW, viewportH, scale, anchorX, anchorY) {
  return {
    x: viewportW / 2 - (anchorX - crop.padX) * scale,
    y: viewportH / 2 - (anchorY - crop.padY) * scale,
  };
}
