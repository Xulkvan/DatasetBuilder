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
 *
 * `size` is a viewport edge in CSS px (the fitted crop, not the crop itself) and
 * `zoom` is the **user** zoom, because `stage_screen = viewport × zoom` (V16.1.0:
 * the base fit already lives in the viewport size).
 * @param {number} panX
 * @param {number} panY
 * @param {number} viewportW
 * @param {number} viewportH
 * @param {number} zoom
 * @returns {{ x: number, y: number }}
 */
export function clampPanFor(panX, panY, viewportW, viewportH, zoom) {
  return {
    x: clampAxis(panX, viewportW, zoom),
    y: clampAxis(panY, viewportH, zoom),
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
 * Viewport drag -> a rectangle in the 640 storage space.
 *
 * `x1/y1` and `x2/y2` are viewport pixels relative to the viewport's top-left,
 * the same input `toNormalized` takes (so crop, pan and zoom are honoured). The
 * corners are ordered and the rectangle is clamped to the visible photo, so a
 * drag can never write into the cropped-away letterbox padding. A drag that
 * stays entirely in padding collapses to a zero-size rect at the edge.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {Crop} crop
 * @param {number} panX
 * @param {number} panY
 * @param {number} zoom
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function normalizedRectFromPoints(x1, y1, x2, y2, crop, panX, panY, zoom) {
  const a = toNormalized(x1, y1, crop, panX, panY, zoom);
  const b = toNormalized(x2, y2, crop, panX, panY, zoom);
  const minX = crop.padX / 640;
  const maxX = (crop.padX + crop.width) / 640;
  const minY = crop.padY / 640;
  const maxY = (crop.padY + crop.height) / 640;
  const left = clamp(Math.min(a.x, b.x), minX, maxX);
  const right = clamp(Math.max(a.x, b.x), minX, maxX);
  const top = clamp(Math.min(a.y, b.y), minY, maxY);
  const bottom = clamp(Math.max(a.y, b.y), minY, maxY);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * Keep a whole rectangle inside the visible photo (W3.2).
 *
 * Move, resize and the keyboard nudge all pass through here: the letterbox
 * padding the UI crops away is not a place a box may live, so a box is never
 * dragged or grown into it. A box larger than the crop (a legacy row, or an
 * auto-label that reached the letterbox edge) is squeezed to the crop instead
 * of keeping part of itself outside.
 *
 * @param {{ x: number, y: number, w: number, h: number }} rect
 * @param {Crop} crop
 * @param {number} [size] edge of the storage space; 640 by default
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function clampRectToCrop(rect, crop, size = 640) {
  const minX = crop.padX / size;
  const maxX = (crop.padX + crop.width) / size;
  const minY = crop.padY / size;
  const maxY = (crop.padY + crop.height) / size;
  const w = clamp(rect.w, 0, Math.max(0, maxX - minX));
  const h = clamp(rect.h, 0, Math.max(0, maxY - minY));
  return {
    x: clamp(rect.x, minX, Math.max(minX, maxX - w)),
    y: clamp(rect.y, minY, Math.max(minY, maxY - h)),
    w,
    h,
  };
}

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
 * @param {number} value
 * @returns {number}
 */
function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}
