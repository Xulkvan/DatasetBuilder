// @ts-check
/**
 * Manual blur-region drawing (V16 W7, release fix).
 *
 * A drag in the viewport becomes a region in the 640 storage space, clamped to
 * the visible photo so it can never write into the letterbox padding the
 * display crop hides. The on-screen preview deliberately stays in viewport
 * percentages: it is screen space and must stay pixel-aligned with the drag.
 *
 * The module owns no new globals and no state of its own. It reads the same
 * legacy entries `main.js` already exposes (`window.AppState`, the blur globals,
 * `pushHistory`, `t`, `setStatus`, `haptic`); the single writer
 * `applyBlurState` is passed in because it is module-scoped in `main.js`.
 */
import { normalizedRectFromPoints } from './display-crop.js';

/**
 * @typedef {{ x: number, y: number, w: number, h: number }} BlurRect
 * @typedef {(regions: BlurRect[], options?: { persist?: boolean }) => void} ApplyBlurState
 * @typedef {Window & typeof globalThis & {
 *   AppState?: { crop?: import('../types.js').Crop, panX?: number, panY?: number, effective?: number },
 *   _blurDrawMode?: boolean,
 *   _blurDrawing?: { startX: number, startY: number, curX: number, curY: number } | null,
 *   _currentBlurRegions?: BlurRect[],
 *   currentImageId?: unknown,
 *   pushHistory?: () => void,
 *   setStatus?: (message: string, ttl?: number) => void,
 *   haptic?: (kind: string) => void,
 *   t?: (key: string, vars?: Record<string, string | number>) => string,
 * }} BlurWindow
 */

/** @type {BlurWindow} */
const w = /** @type {BlurWindow} */ (window);

const FULL_CROP = { padX: 0, padY: 0, width: 640, height: 640 };

/** @returns {import('../types.js').Crop} */
function currentCrop() {
  return (w.AppState && w.AppState.crop) || FULL_CROP;
}

/** @returns {number} */
function currentPanX() {
  return (w.AppState && w.AppState.panX) || 0;
}

/** @returns {number} */
function currentPanY() {
  return (w.AppState && w.AppState.panY) || 0;
}

/** @returns {number} effective scale (fit × zoom) */
function currentZoom() {
  return (w.AppState && w.AppState.effective) || 1;
}

/**
 * Wire the pointer handlers that draw blur regions.
 * @param {{ applyBlurState: ApplyBlurState }} options
 * @returns {void}
 */
export function installBlurDraw(options) {
  const applyBlurState = options && options.applyBlurState;
  if (typeof applyBlurState !== 'function') {
    throw new TypeError('installBlurDraw requires applyBlurState');
  }
  const vp = /** @type {HTMLElement & { __blurBound?: boolean } | null} */ (
    document.getElementById('canvasViewport'));
  if (!vp || vp.__blurBound) return;
  vp.__blurBound = true;

  vp.addEventListener('pointerdown', (e) => {
    if (!w._blurDrawMode) return;
    if (e.button !== 0) return;
    if (!w.currentImageId) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = vp.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    w._blurDrawing = { startX: x, startY: y, curX: x, curY: y };
    let preview = document.getElementById('blurPreview');
    if (!preview) {
      preview = document.createElement('div');
      preview.id = 'blurPreview';
      preview.style.cssText =
        'position:absolute;background:rgba(0,0,0,0.55);border:2px dashed #fff;' +
        'pointer-events:none;z-index:9999;border-radius:4px;';
      vp.appendChild(preview);
    }
    preview.style.display = 'block';
    preview.style.left = (x / rect.width) * 100 + '%';
    preview.style.top = (y / rect.height) * 100 + '%';
    preview.style.width = '0';
    preview.style.height = '0';
  }, { capture: true });

  vp.addEventListener('pointermove', (e) => {
    if (!w._blurDrawing) return;
    const rect = vp.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    w._blurDrawing.curX = x;
    w._blurDrawing.curY = y;
    const x1 = Math.min(w._blurDrawing.startX, x);
    const y1 = Math.min(w._blurDrawing.startY, y);
    const x2 = Math.max(w._blurDrawing.startX, x);
    const y2 = Math.max(w._blurDrawing.startY, y);
    const p = document.getElementById('blurPreview');
    if (p) {
      p.style.left = (x1 / rect.width) * 100 + '%';
      p.style.top = (y1 / rect.height) * 100 + '%';
      p.style.width = ((x2 - x1) / rect.width) * 100 + '%';
      p.style.height = ((y2 - y1) / rect.height) * 100 + '%';
    }
  }, { capture: true });

  vp.addEventListener('pointerup', () => {
    if (!w._blurDrawing) return;
    const d = w._blurDrawing;
    w._blurDrawing = null;
    const p = document.getElementById('blurPreview');
    if (p) p.style.display = 'none';
    // Convert viewport pixels to the 640 space *at release time*, so a pan or
    // zoom the user did without moving the pointer cannot land the region in
    // the wrong place, and clamp it to the visible photo.
    const region = normalizedRectFromPoints(
      d.startX, d.startY, d.curX, d.curY,
      currentCrop(), currentPanX(), currentPanY(), currentZoom(),
    );
    if (region.w < 0.01 || region.h < 0.01) return;
    // V16 S2.1: same single writer as undo/redo; no server read-modify-write.
    const merged = (w._currentBlurRegions || []).concat([region]);
    // V16 W2.1: the drawn region becomes an undo step.
    applyBlurState(merged, { persist: true });
    if (w.pushHistory) w.pushHistory();
    const message = w.t ? w.t('msg_86e795') : '';
    if (w.setStatus) w.setStatus(message);
    if (w.haptic) w.haptic('success');
  }, { capture: true });
}
