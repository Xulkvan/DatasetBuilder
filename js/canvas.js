// @ts-check

/**
 * @typedef {import('./types.js').BoxData} BoxData
 * @typedef {import('./types.js').AppState} AppState
 */

// V11.8.0: Extracted Canvas & Pointer logic
import { haptic } from './utils.js';
import { hideTooltip } from './ui.js';
import { clampPanFor, clampRectToCrop, cropFromOriginal, stageTranslate, toNormalized } from './features/display-crop.js';
import { nearestKeypointIndex } from './features/keypoint-hit.js';
import { effectiveScale, fitForAvailable, anchorFromPan, panForAnchor } from './features/canvas-fit.js';

export { cropFromOriginal };

// V16.1.0: `zoom` is the user factor on top of the fitted scale (D3).
const ZOOM_MIN = 1, ZOOM_MAX = 8;
const viewport = document.getElementById('canvasViewport');
const FULL_CROP = { padX: 0, padY: 0, width: 640, height: 640 };
// Which crop the stored `fit` belongs to; a new image must refit even if the
// host did not resize.
let _fitCropKey = '';
// The layout observer is installed once per page.
let _fitObserved = false;

/**
 * @returns {import('./types.js').Crop}
 */
function _crop() {
  return (window.AppState && window.AppState.crop) || FULL_CROP;
}

/** @param {string} value */
function _px(value) {
  return parseFloat(value) || 0;
}

/**
 * The card's padding+border in CSS px. Computed styles only: the card is
 * `display:none` at boot, so `offsetWidth` would read 0 and the fit would lie.
 * @returns {{ x: number, y: number }}
 */
function _cardChrome() {
  const card = document.getElementById('canvasCard');
  if (!card) return { x: 0, y: 0 };
  const cs = getComputedStyle(card);
  return {
    x: _px(cs.paddingLeft) + _px(cs.paddingRight)
      + _px(cs.borderLeftWidth) + _px(cs.borderRightWidth),
    y: _px(cs.paddingTop) + _px(cs.paddingBottom)
      + _px(cs.borderTopWidth) + _px(cs.borderBottomWidth),
  };
}

/**
 * Fit the visible crop into the space `#canvasHost` leaves after its own padding
 * and the card's chrome. Runs at boot while the card is hidden, so it never
 * reads the card's box.
 * @returns {number}
 */
function _computeFit() {
  const host = document.getElementById('canvasHost');
  const crop = _crop();
  _fitCropKey = `${crop.padX},${crop.padY},${crop.width},${crop.height}`;
  if (!host) { window.AppState.fit = 0; return 0; }
  const hs = getComputedStyle(host);
  const card = _cardChrome();
  const availW = host.clientWidth - _px(hs.paddingLeft) - _px(hs.paddingRight) - card.x;
  const availH = host.clientHeight - _px(hs.paddingTop) - _px(hs.paddingBottom) - card.y;
  window.AppState.fit = fitForAvailable(crop, availW, availH).fit;
  return window.AppState.fit;
}

/**
 * Make sure `AppState.fit` belongs to the current crop and a known layout.
 * Cheap: a four-number key comparison, no style reads unless it changed.
 */
function _ensureFit() {
  const crop = _crop();
  const key = `${crop.padX},${crop.padY},${crop.width},${crop.height}`;
  if (!window.AppState.fit || key !== _fitCropKey) _computeFit();
}

/**
 * Recompute `fit` after a layout change and keep the point at the viewport
 * centre where it was (D5). rAF-coalesced by the caller.
 */
function _refit() {
  const crop = _crop();
  const zoom = window.AppState.zoom;
  const oldFit = window.AppState.fit;
  const anchor = oldFit > 0
    ? anchorFromPan(crop, crop.width * oldFit, crop.height * oldFit,
      effectiveScale(oldFit, zoom), window.AppState.panX, window.AppState.panY)
    : { x: crop.padX + crop.width / 2, y: crop.padY + crop.height / 2 };
  const fit = _computeFit();
  if (!fit) { applyTransform(); return; }
  const vw = crop.width * fit;
  const vh = crop.height * fit;
  const pan = panForAnchor(crop, vw, vh, effectiveScale(fit, zoom), anchor.x, anchor.y);
  window.AppState.panX = pan.x;
  window.AppState.panY = pan.y;
  clampPan();
  applyTransform();
}

let preDragSnapshot = null;
const _activePointers = new Map();
let _pinchStart = null;

export function getRel(e) {
  const vp = viewport.getBoundingClientRect();
  return toNormalized(
    e.clientX - vp.left, e.clientY - vp.top,
    _crop(), window.AppState.panX, window.AppState.panY, window.AppState.effective || 1,
  );
}

/**
 * Keep a point inside the visible photo, not in the letterbox padding the UI
 * crops away (W8 / D4). The draw paths use this for the corners of a new box.
 * @param {{ x: number, y: number }} p
 * @returns {{ x: number, y: number }}
 */
function _clampToCrop(p) {
  const c = _crop();
  const minX = c.padX / 640, maxX = (c.padX + c.width) / 640;
  const minY = c.padY / 640, maxY = (c.padY + c.height) / 640;
  return { x: Math.min(maxX, Math.max(minX, p.x)), y: Math.min(maxY, Math.max(minY, p.y)) };
}

/**
 * Normalise an edited box.
 *
 * Two things matter beyond 0..1 geometry:
 *   * the server `id` must survive every edit — it is what makes the save an
 *     upsert instead of delete+create, and losing it duplicated rows;
 *   * the whole box stays inside the visible photo (W3.2): move, resize and
 *     the keyboard nudge may not push a box into the cropped-away letterbox.
 *     A box that is larger than the crop is squeezed to the crop.
 * @param {BoxData} b
 * @returns {BoxData}
 */
export function clampBox(b) {
  const rect = clampRectToCrop({
    x: b.x,
    y: b.y,
    w: Math.min(Math.max(b.w, 0.005), 1),
    h: Math.min(Math.max(b.h, 0.005), 1),
  }, _crop());
  const out = {
    x: rect.x, y: rect.y, w: rect.w, h: rect.h,
    label: b.label || window.currentObjectClass(),
    confidence: (b.confidence ?? null),
    frozen: !!b.frozen,
    behavior: b.behavior || null,
    animal_id: (b.animal_id != null) ? b.animal_id : null,
    keypoints: Array.isArray(b.keypoints) ? b.keypoints : [],
  };
  // Only a saved box carries an id; omitting the key keeps a no-op drag from
  // looking like an edit to the history snapshot.
  if (b.id != null) out.id = b.id;
  return out;
}

export function applyTransform() {
  const stage = document.getElementById('canvasStage');
  const crop = _crop();
  // Boot: the card may be hidden and no fit exists yet. A new image has a new
  // crop, so its fit must be recomputed even if the host never resized.
  _ensureFit();
  const fit = window.AppState.fit || 1;               // a hidden host must not scale(0)
  const s = effectiveScale(fit, window.AppState.zoom);
  window.AppState.effective = s;
  const offset = stageTranslate(
    window.AppState.panX, window.AppState.panY, crop, s);
  viewport.style.width = crop.width * fit + 'px';
  viewport.style.height = crop.height * fit + 'px';
  stage.style.transform = `translate(${offset.x}px, ${offset.y}px) scale(${s})`;
  stage.style.setProperty('--inv-zoom', (1 / s).toFixed(4));
  // The badge shows the user factor, never the effective scale (D3).
  const badge = document.getElementById('zoomBadge');
  badge.textContent = Math.round(window.AppState.zoom * 100) + '%';
  badge.setAttribute('aria-label',
    `${window.t('canvas.zoom.badge')} ${Math.round(window.AppState.zoom * 100)}%`);
  _updateCanvasCursor();
}

function _updateCanvasCursor() {
  const vp = document.getElementById('canvasViewport');
  if (!vp) return;
  if (window.AppState.zoom > 1) vp.classList.add('can-pan');
  else vp.classList.remove('can-pan');
}

export function clampPan() {
  const crop = _crop();
  const fit = window.AppState.fit || 1;
  const next = clampPanFor(
    window.AppState.panX, window.AppState.panY,
    crop.width * fit, crop.height * fit, window.AppState.zoom);
  window.AppState.panX = next.x;
  window.AppState.panY = next.y;
}

export function zoomAt(vx, vy, factor) {
  const nz = Math.min(Math.max(window.AppState.zoom * factor, ZOOM_MIN), ZOOM_MAX);
  if (nz === window.AppState.zoom) return;
  // `fit` is constant during a zoom, so nz/old is also the effective-scale ratio.
  const k = nz / window.AppState.zoom;
  window.AppState.panX = vx - (vx - window.AppState.panX) * k;
  window.AppState.panY = vy - (vy - window.AppState.panY) * k;
  window.AppState.zoom = nz; clampPan(); applyTransform();
}

/**
 * The viewport centre in viewport CSS pixels (the fitted crop, not the crop).
 * @returns {{ x: number, y: number }}
 */
function _viewportCenter() {
  const crop = _crop();
  const fit = window.AppState.fit || 1;
  return { x: crop.width * fit / 2, y: crop.height * fit / 2 };
}

export function zoomToCenter(f) {
  const c = _viewportCenter();
  zoomAt(c.x, c.y, f);
}
export function zoomReset() { window.AppState.zoom = 1; window.AppState.panX = 0; window.AppState.panY = 0; clampPan(); applyTransform(); }
export function zoomFit() { zoomReset(); }

/**
 * Set the user zoom factor while keeping the point at the viewport centre (D5).
 * Used by the project's `default_zoom` at load and by any absolute zoom set.
 * @param {number} z
 */
export function zoomSet(z) {
  const crop = _crop();
  _ensureFit();                       // an image switch may have changed the crop
  const fit = window.AppState.fit || 1;
  const vw = crop.width * fit;
  const vh = crop.height * fit;
  const next = Math.min(Math.max(Number(z) || 1, ZOOM_MIN), ZOOM_MAX);
  const anchor = anchorFromPan(
    crop, vw, vh, effectiveScale(fit, window.AppState.zoom),
    window.AppState.panX, window.AppState.panY);
  window.AppState.zoom = next;
  const pan = panForAnchor(crop, vw, vh, effectiveScale(fit, next), anchor.x, anchor.y);
  window.AppState.panX = pan.x;
  window.AppState.panY = pan.y;
  clampPan();
  applyTransform();
}

export function zoomToSelection() {
  const indices = window.getSelectedIndices();
  if (!indices.length) { zoomReset(); window.setStatus(window.t('toast.nothingToZoom')); return; }
  let x1 = 1, y1 = 1, x2 = 0, y2 = 0;
  indices.forEach(i => {
    const b = window.AppState.boxes[i];
    if (!b) return;
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w);
    y2 = Math.max(y2, b.y + b.h);
  });
  const bboxW = x2 - x1;
  const bboxH = y2 - y1;
  if (bboxW <= 0 || bboxH <= 0) return;
  const PAD = 0.15;
  const crop = _crop();
  const fit = window.AppState.fit || 1;
  const vw = crop.width * fit;
  const vh = crop.height * fit;
  const targetW = bboxW * 640 * (1 + 2 * PAD);
  const targetH = bboxH * 640 * (1 + 2 * PAD);
  const targetS = Math.min(vw / targetW, vh / targetH);
  const newZoom = Math.min(Math.max(targetS / fit, ZOOM_MIN), ZOOM_MAX);
  const cx = ((x1 + x2) / 2) * 640;
  const cy = ((y1 + y2) / 2) * 640;
  window.AppState.zoom = newZoom;
  const pan = panForAnchor(crop, vw, vh, effectiveScale(fit, newZoom), cx, cy);
  window.AppState.panX = pan.x;
  window.AppState.panY = pan.y;
  clampPan();
  applyTransform();
  haptic('selection');
}

function _distTwoPointers() {
  const pts = Array.from(_activePointers.values());
  if (pts.length < 2) return 0;
  return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
}

function _midTwoPointers() {
  const pts = Array.from(_activePointers.values());
  if (pts.length < 2) return { x: 0, y: 0 };
  return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
}

function _handlePinch() {
  if (!_pinchStart || _activePointers.size < 2) return;
  const vp = viewport.getBoundingClientRect();
  const dist = _distTwoPointers();
  const mid = _midTwoPointers();
  const mx = mid.x - vp.left, my = mid.y - vp.top;
  const mxs = _pinchStart.midClientX - vp.left;
  const mys = _pinchStart.midClientY - vp.top;
  const factor = _pinchStart.distance > 0 ? dist / _pinchStart.distance : 1;
  const targetZoom = Math.min(Math.max(_pinchStart.zoom * factor, ZOOM_MIN), ZOOM_MAX);
  const k = targetZoom / _pinchStart.zoom;
  window.AppState.panX = mx - (mxs - _pinchStart.panX) * k;
  window.AppState.panY = my - (mys - _pinchStart.panY) * k;
  window.AppState.zoom = targetZoom;
  clampPan(); applyTransform();
}

export function installCanvasListeners() {
  // V11.8.3: dblclick listener (через elementFromPoint, т.к. pointer capture)
  viewport.addEventListener('dblclick', (e) => {
    if (!window.skeletonMode) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const dot = el && el.closest ? el.closest('.skeleton-point') : null;
    if (!dot) return;
    e.preventDefault();
    e.stopPropagation();
    const i = parseInt(dot.dataset.kpIdx, 10);
    if (!isNaN(i) && typeof window._toggleKeypointVisibility === 'function') {
      window._toggleKeypointVisibility(i);
    }
  });

  viewport.addEventListener('pointerdown', e => {
    if (!window.currentImageId) return;
    if (e.target.closest && e.target.closest('.zoom-controls')) return;
    if (e.target.closest && e.target.closest('.zoom-badge')) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    // W3.1: the delete control and the behaviour chip own their clicks. Bailing
    // before preventDefault() lets the native click fire; the chip is a
    // tooltip-only target and must not select or move the box.
    const t = e.target;
    if (t.closest && (t.closest('.box-delete') || t.closest('.box-beh-badge'))) return;
    e.preventDefault();
    _activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (_activePointers.size === 2) {
      if (window.dragState) { window.dragState = null; const dp = document.getElementById('drawPreview'); if (dp) dp.remove(); }
      if (window.isPanning) { window.isPanning = false; viewport.classList.remove('panning'); }
      const mid = _midTwoPointers();
      _pinchStart = { distance: _distTwoPointers(), midClientX: mid.x, midClientY: mid.y, zoom: window.AppState.zoom, panX: window.AppState.panX, panY: window.AppState.panY };
      return;
    }
    if (_activePointers.size > 2) return;

    if (window.samMode) {
      const p = getRel(e);
      window._samClickAt(p.x, p.y);
      return;
    }

    if (window.skeletonMode) {
      const _skelEmpty = !t.closest || !t.closest('.box');
      // pan при zoom > 1 и клике по пустому
      const _wantPan = window.spacePressed || e.button === 1
                       || (window.AppState.zoom > 1 && _skelEmpty && !e.shiftKey
                           && !(t.classList && t.classList.contains('skeleton-point')));
      if (_wantPan) {
        window.isPanning = true;
        window.panStart = { x: e.clientX - window.AppState.panX, y: e.clientY - window.AppState.panY };
        viewport.classList.add('panning');
        try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
        return;
      }
      const _isKp = t.classList && t.classList.contains('skeleton-point');
      if (_isKp) {
        window.keypointDragIdx = parseInt(t.dataset.kpIdx, 10);
        try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
        return;
      }
      const _boxEl = t.closest ? t.closest('.box') : null;
      const _hasSel = window._targetAnnotationId() >= 0;
      if (_boxEl) {
        const _bi = +_boxEl.dataset.idx;
        if (window.State.selectedIndex !== _bi) {
          window.State.selectedIndex = _bi;
          window.State.multiSelected.clear();
          window.updateSelectionClasses();
          return;
        }
        // Если рамка уже выделена, не ставим точку, а позволяем её двигать
        // Если рамка уже выделена, позволяем её двигать/ресайзить, проваливаясь ниже
      } else if (e.button === 0) {
        if (!_hasSel) {
          window.setStatus(window.t('skeleton.status.selectFirst'), 2000);
          haptic('warning');
          return;
        }
        const p = getRel(e);
        window._placeNextKeypoint(p.x, p.y, e.shiftKey ? 0.0 : 1.0);
        return;
      }
    }

    const isHandle = t.classList && t.classList.contains('handle') && !!t.dataset.handle;
    const isEdge = t.classList && t.classList.contains('box-edge');
    const boxEl = t.closest ? t.closest('.box') : null;
    const isEmpty = !boxEl;
    // W3.1: a frame or handle click moves keyboard focus to the viewport, so
    // the image row in the sidebar stops owning the key events. No visible
    // ring: pointer focus on a scroll container is not a keyboard affordance.
    if (isHandle || isEdge) {
      try { viewport.focus({ preventScroll: true }); } catch (_) {}
    }

    const shouldPan = window.spacePressed || e.button === 1 || (window.AppState.zoom > 1 && isEmpty && !e.shiftKey);
    // V11.10.19: deselect on pan — при zoom>1 клик по пустому месту (не space, не middle, не shift)
    // снимает выделение до старта pan. Иначе оно «залипает» на увеличенном холсте.
    if (shouldPan && !window.spacePressed && e.button !== 1 && !e.shiftKey && isEmpty) {
      try {
        if (typeof window.clearSelection === 'function') window.clearSelection();
      } catch (_e) {}
    }
    if (shouldPan) {
      window.isPanning = true;
      window.panStart = { x: e.clientX - window.AppState.panX, y: e.clientY - window.AppState.panY };
      viewport.classList.add('panning');
      try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    preDragSnapshot = window.snapshot();
    if (isHandle && boxEl) {
      const idx = +boxEl.dataset.idx;
      if (window.AppState.boxes[idx].frozen) return;
      if (e.ctrlKey || e.metaKey) {
        if (window.State.selectedIndex >= 0 && window.State.selectedIndex !== idx) window.State.multiSelected.add(window.State.selectedIndex);
        if (window.State.multiSelected.has(idx)) window.State.multiSelected.delete(idx);
        else window.State.multiSelected.add(idx);
        window.State.selectedIndex = idx;
      } else {
        window.State.selectedIndex = idx;
        window.State.multiSelected.clear();
      }
      const p = getRel(e);
      const o = window.AppState.boxes[idx];
      window.dragState = { mode: 'resize', handle: t.dataset.handle, idx, startX: p.x, startY: p.y, orig: { x: o.x, y: o.y, w: o.w, h: o.h } };
      try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
      window.updateSelectionClasses();
      return;
    }
    if (isEdge && boxEl) {
      const idx = +boxEl.dataset.idx;
      if (e.shiftKey) { if (typeof window.toggleMultiSelect === 'function') window.toggleMultiSelect(idx); }
      else { window.State.selectedIndex = idx; window.State.multiSelected.clear(); }  // V11.10.16: use State, not bare window prop
      if (window.AppState.boxes[idx].frozen) { window.updateSelectionClasses(); return; }
      const p = getRel(e);
      const o = window.AppState.boxes[idx];
      window.dragState = { mode: 'move', idx, startX: p.x, startY: p.y, orig: { x: o.x, y: o.y, w: o.w, h: o.h }, moveAll: window.State.multiSelected.size > 0 };
      try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
      window.updateSelectionClasses();
      return;
    }
    // V11.10.16: bulletproof deselect
    try {
      if (typeof window.clearSelection === 'function') {
        window.clearSelection();
      } else {
        if (window.State) {
          window.State.selectedIndex = -1;
          if (window.State.multiSelected) window.State.multiSelected.clear();
        }
        if (typeof window.updateSelectionClasses === 'function') {
          window.updateSelectionClasses();
        }
      }
    } catch (_e) {
      console.warn('[deselect] clearSelection threw:', _e);
    }
    // Прямая очистка DOM — гарантирует визуальный деселект даже если
    // updateSelectionClasses не отработал (например, из-за ошибки в _refreshAttrBar).
    document.querySelectorAll('#boxes .box').forEach(el => {
      el.classList.remove('selected', 'multi-selected');
    });
    try {
      const _ae = document.activeElement;
      if (_ae && _ae.classList && _ae.classList.contains('box')) _ae.blur();
    } catch (_e) {}
    const p = getRel(e);
    window.dragState = { mode: 'draw', startX: p.x, startY: p.y };
    const prev = document.createElement('div');
    prev.id = 'drawPreview';
    prev.className = 'box preview';
    prev.setAttribute('aria-hidden', 'true');
    document.getElementById('boxes').appendChild(prev);
    window.dragState.previewEl = prev;
    try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
  });

  // V11.9.0: rAF Throttling для плавного рендеринга (120Hz)
  let _rafPending = false;
  let _lastMoveEvent = null;

  function _processMove(e) {
    _rafPending = false;
    if (!e) return;
    const p = getRel(e);

    if (window.keypointDragIdx >= 0 && window.keypointDragIdx < window.keypoints.length) {
      window.keypoints[window.keypointDragIdx].x = p.x;
      window.keypoints[window.keypointDragIdx].y = p.y;
      window._syncKeypointsToBox();
      window.renderSkeleton();
      return;
    }
    if (!window.dragState) return;

    if (window.dragState.mode === 'move') {
      const o = window.dragState.orig;
      const dx = p.x - window.dragState.startX, dy = p.y - window.dragState.startY;
      if (window.dragState.moveAll) {
        const indices = window.getSelectedIndices().filter(i => !window.AppState.boxes[i].frozen);
        const snap = preDragSnapshot;
        indices.forEach(i => {
          const so = snap[i];
          window.AppState.boxes[i] = clampBox({
            id: so.id,
            x: so.x + dx, y: so.y + dy, w: so.w, h: so.h,
            label: so.label, confidence: so.confidence, frozen: so.frozen,
            behavior: so.behavior || null, animal_id: (so.animal_id != null) ? so.animal_id : null,
            keypoints: so.keypoints,
          });
          window.updateBoxInPlace(i);
        });
      } else {
        const b = window.AppState.boxes[window.dragState.idx];
        window.AppState.boxes[window.dragState.idx] = clampBox({
          id: b.id,
          x: o.x + dx, y: o.y + dy, w: o.w, h: o.h,
          label: b.label, confidence: b.confidence, frozen: b.frozen,
          behavior: b.behavior || null, animal_id: (b.animal_id != null) ? b.animal_id : null,
          keypoints: b.keypoints,
        });
        window.updateBoxInPlace(window.dragState.idx);
      }
      return;
    }
    if (window.dragState.mode === 'resize') {
      const o = window.dragState.orig;
      const dx = p.x - window.dragState.startX, dy = p.y - window.dragState.startY;
      let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
      const h = window.dragState.handle;
      if (h.includes('w')) x1 = o.x + dx;
      if (h.includes('e')) x2 = o.x + o.w + dx;
      if (h.includes('n')) y1 = o.y + dy;
      if (h.includes('s')) y2 = o.y + o.h + dy;
      if (x1 > x2) { const t = x1; x1 = x2; x2 = t; }
      if (y1 > y2) { const t = y1; y1 = y2; y2 = t; }
      // W3.2: the whole frame stops at the visible photo, never in the letterbox.
      const rect = clampRectToCrop(
        { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, _crop());
      const b = window.AppState.boxes[window.dragState.idx];
      const resized = {
        x: rect.x, y: rect.y, w: rect.w, h: rect.h,
        label: b.label, confidence: b.confidence, frozen: b.frozen,
        behavior: b.behavior || null, animal_id: (b.animal_id != null) ? b.animal_id : null,
        keypoints: Array.isArray(b.keypoints) ? b.keypoints : [],
      };
      if (b.id != null) resized.id = b.id;
      window.AppState.boxes[window.dragState.idx] = resized;
      window.updateBoxInPlace(window.dragState.idx);
      return;
    }
    if (window.dragState.mode === 'draw') {
      const prev = window.dragState.previewEl;
      if (!prev) return;
      const start = _clampToCrop({ x: window.dragState.startX, y: window.dragState.startY });
      const end = _clampToCrop(p);
      const x = Math.min(start.x, end.x);
      const y = Math.min(start.y, end.y);
      const w = Math.abs(end.x - start.x);
      const h = Math.abs(end.y - start.y);
      prev.style.transform = `translate(${x * 640}px, ${y * 640}px)`;
      prev.style.width = (w * 640) + 'px';
      prev.style.height = (h * 640) + 'px';
    }
  }

  window.addEventListener('pointermove', e => {
    if (_activePointers.has(e.pointerId)) _activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Синхронные операции (без задержек)
    if (_pinchStart && _activePointers.size >= 2) { e.preventDefault(); _handlePinch(); return; }
    if (window.isPanning) {
      window.AppState.panX = e.clientX - window.panStart.x;
      window.AppState.panY = e.clientY - window.panStart.y;
      clampPan(); applyTransform();
      return;
    }

    // Асинхронные операции (перетаскивание) — через rAF
    if (window.dragState || (window.keypointDragIdx >= 0)) {
      if (e.cancelable) e.preventDefault(); // предотвращаем выделение текста
      _lastMoveEvent = e;
      if (!_rafPending) {
        _rafPending = true;
        requestAnimationFrame(() => _processMove(_lastMoveEvent));
      }
    }
  }, { passive: false });

  function _endPointer(e) {
    if (window.keypointDragIdx >= 0) {
      window.keypointDragIdx = -1;
      window.pushHistory();
      window.markDirty();
      haptic('selection');
    }
    _activePointers.delete(e.pointerId);
    if (_activePointers.size < 2) _pinchStart = null;
    if (window.isPanning) { window.isPanning = false; viewport.classList.remove('panning'); return; }
    if (!window.dragState) return;
    let changed = false;
    if (window.dragState.mode === 'draw') {
      if (window.dragState.previewEl) { window.dragState.previewEl.remove(); window.dragState.previewEl = null; }
      const start = _clampToCrop({ x: window.dragState.startX, y: window.dragState.startY });
      const end = _clampToCrop(getRel(e));
      const x = Math.min(start.x, end.x);
      const y = Math.min(start.y, end.y);
      const w = Math.abs(end.x - start.x);
      const h = Math.abs(end.y - start.y);
      if (w > 0.01 && h > 0.01) {
        window.AppState.boxes.push({ x, y, w, h, label: window.currentObjectClass(), confidence: null, frozen: false, behavior: null, animal_id: null, keypoints: [] });
        window.State.selectedIndex = window.AppState.boxes.length - 1;
        window.State.multiSelected.clear();
        changed = true;
        const layer = document.getElementById('boxes');
        const newBoxEl = window._createBoxElement(window.AppState.boxes[window.AppState.boxes.length - 1], window.AppState.boxes.length - 1);
        layer.appendChild(newBoxEl);
        window.updateSelectionClasses(); window.updateDelBoxBtn(); window.updateFreezeBtn();
      }
    } else if (window.dragState.mode === 'move' || window.dragState.mode === 'resize') {
      if (preDragSnapshot && JSON.stringify(preDragSnapshot) !== JSON.stringify(window.AppState.boxes)) {
        changed = true;
        if (window.dragState.mode === 'move' && window.dragState.moveAll) {
          window.getSelectedIndices().forEach(i => { if (window.AppState.boxes[i] && !window.AppState.boxes[i].frozen) { window.AppState.boxes[i].confidence = null; window.updateBoxInPlace(i); } });
        } else if (window.AppState.boxes[window.dragState.idx]) {
          window.AppState.boxes[window.dragState.idx].confidence = null;
          window.updateBoxInPlace(window.dragState.idx);
        }
      }
    }
    window.dragState = null;
    preDragSnapshot = null;
    if (changed) { window.pushHistory(); window.markDirty(); }
  }

  window.addEventListener('pointerup', _endPointer);
  window.addEventListener('pointercancel', _endPointer);

  viewport.addEventListener('wheel', (e) => {
    if (!window.currentImageId) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const vp = viewport.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomAt(e.clientX - vp.left, e.clientY - vp.top, factor);
  }, { passive: false });

  // V11.8.4: RMB-логика скелета — по ЯВНОЙ ГЕОМЕТРИИ, а не elementFromPoint.
  // elementFromPoint мог ложно возвращать .skeleton-point, если курсор
  // попадал в CSS-рамку точки (12×12 px) — из-за этого удалялась не та
  // точка, по которой визуально кликнули (например, холка вместо носа).
  viewport.addEventListener('contextmenu', (e) => {
    if (!window.skeletonMode || !window.currentImageId) return;
    e.preventDefault();

    const kps = Array.isArray(window.keypoints) ? window.keypoints : [];
    const scale = window.AppState.effective || 1;

    // Click point in the 640 space through the same crop/pan/zoom mapping the
    // drawing uses. The old (vx - panX) / zoom ignored crop.padX/padY, so a
    // non-square photo deleted the wrong keypoint (V16 release fix).
    const click = getRel(e);

    // Threshold 12px on screen; on a zoomed-in photo it is easier to hit.
    const threshold = (12 / scale) / 640;

    const bestIdx = nearestKeypointIndex(click.x, click.y, kps, threshold);

    if (bestIdx >= 0 && typeof window._removeKeypoint === 'function') {
      window._removeKeypoint(bestIdx);
    } else if (typeof window._removeLastKeypoint === 'function') {
      window._removeLastKeypoint();
    }
  });

  // V16.1.0 (D1): one observer covers window resize, sidebar/rail mode, inspector
  // open/close/drag, focus mode and hints shown/hidden. Observe the host only —
  // the card's size follows the viewport, so observing it would loop. Refits are
  // rAF-coalesced: the inspector's grid transition deliberately refits per frame.
  const host = document.getElementById('canvasHost');
  if (host && !_fitObserved) {
    _fitObserved = true;
    let raf = 0;
    new ResizeObserver(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; _refit(); });
    }).observe(host);
  }
}
