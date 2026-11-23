/**
 * Canvas display crop (W5).
 *
 * The stored model asset is a 640x640 letterbox. Annotations live in that
 * 640 space; the UI shows only the visible rectangle. These helpers keep that
 * mapping pure and testable; `js/canvas.js` owns the DOM and pointer state.
 *
 * @typedef {import('../types.js').Crop} Crop
 */

/**
 * @param {number | null | undefined} orgW
 * @param {number | null | undefined} orgH
 * @param {number} [size]
 * @returns {Crop}
 */
export function cropFromOriginal(orgW, orgH, size = 640) {
  if (!orgW || !orgH || orgW <= 0 || orgH <= 0) {
    return { padX: 0, padY: 0, width: size, height: size };
  }
  const scale = Math.min(size / orgW, size / orgH);
  const width = Math.max(1, Math.round(orgW * scale));
  const height = Math.max(1, Math.round(orgH * scale));
  return {
    padX: Math.floor((size - width) / 2),
    padY: Math.floor((size - height) / 2),
    width,
    height,
  };
}

/**
 * Viewport pixel -> normalized coordinate in the 640 storage space.
 * @param {number} x
 * @param {number} y
 * @param {Crop} crop
 * @param {number} panX
 * @param {number} panY
 * @param {number} zoom
 * @returns {{ x: number, y: number }}
 */
export function toNormalized(x, y, crop, panX, panY, zoom) {
  const stageX = (x - panX) / zoom + crop.padX;
  const stageY = (y - panY) / zoom + crop.padY;
  return {
    x: clamp01(stageX / 640),
    y: clamp01(stageY / 640),
  };
}

/**
 * Keep the stage covering the viewport (or centred when it is smaller).
 * @param {number} panX
 * @param {number} panY
 * @param {Crop} crop
 * @param {number} zoom
 * @returns {{ x: number, y: number }}
 */
export function clampPanFor(panX, panY, crop, zoom) {
  return {
    x: clampAxis(panX, crop.width, zoom),
    y: clampAxis(panY, crop.height, zoom),
  };
}

/**
 * CSS transform offset for the 640 stage: crop padding is removed before zoom.
 * @param {number} panX
 * @param {number} panY
 * @param {Crop} crop
 * @param {number} zoom
 * @returns {{ x: number, y: number }}
 */
export function stageTranslate(panX, panY, crop, zoom) {
  return {
    x: panX - crop.padX * zoom,
    y: panY - crop.padY * zoom,
  };
}

/**
 * @param {number} pan
 * @param {number} size
 * @param {number} zoom
 * @returns {number}
 */
function clampAxis(pan, size, zoom) {
  const stage = size * zoom;
  if (stage <= size) return (size - stage) / 2;
  return Math.min(0, Math.max(size - stage, pan));
}

/**
 * @param {number} value
 * @returns {number}
 */
function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}
