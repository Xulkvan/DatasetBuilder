// @ts-check
/**
 * Per-project autolabel confidence (W8, owner item 1).
 *
 * `Project.min_confidence` is NULL for "inherit the global 0.25", so every
 * consumer needs one place that resolves NULL → 0.25 and one place that decides
 * which boxes may be persisted. This module is that place; it owns no state of
 * its own — the project modal keeps the edited value in `js/main.js` and the
 * active project's value lives in `window.currentProjectMeta`.
 *
 * Rules (plan section 6, binding):
 *   * an existing annotation below the threshold is **never** deleted — only the
 *     payload of a save is filtered;
 *   * a manual box (`confidence === null`) is always saved.
 *
 * The thresholds mirror the server: `config.CONF_THRESHOLD` (0.25) and the
 * project setting bounds 5–95 %.
 */

import { formatNumber, plural } from '../i18n-format.js';

/** Global default used when the project inherits (`config.CONF_THRESHOLD`). */
export const DEFAULT_THRESHOLD = 0.25;

/** Lowest value the project slider may express (`config.MIN_CONFIDENCE`). */
export const MIN_PERCENT = 5;

/** Highest value the project slider may express (`config.MAX_CONFIDENCE`). */
export const MAX_PERCENT = 95;

/**
 * @typedef {{ id?: number | null, confidence?: number | null, [key: string]: unknown }} ThresholdBox
 * @typedef {{ is_target?: boolean, confidence?: number | null, below_threshold?: boolean, [key: string]: unknown }} DebugDetection
 * @typedef {{ min_confidence?: number | null }} ProjectMeta
 * @typedef {(key: string, params?: Record<string, unknown>) => string} Translate
 */

/**
 * The browser window plus the globals `main.js` publishes, typed for the
 * strict feature project. Returns null outside a browser (node tests).
 * @returns {{ currentProjectMeta?: ProjectMeta | null, t?: Translate } | null}
 */
function hostWindow() {
  if (typeof window === 'undefined') return null;
  return /** @type {any} */ (window);
}

/**
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 * @returns {string}
 */
function translate(key, params) {
  const host = hostWindow();
  const t = host && typeof host.t === 'function' ? host.t : null;
  if (!t) return key;
  return params ? t(key, params) : t(key);
}

/**
 * The active project's threshold. A project without `min_confidence` inherits
 * `DEFAULT_THRESHOLD`.
 * @returns {number}
 */
export function getThreshold() {
  const host = hostWindow();
  const meta = host ? host.currentProjectMeta : null;
  const stored = meta && meta.min_confidence != null ? Number(meta.min_confidence) : NaN;
  if (!Number.isFinite(stored) || stored <= 0 || stored >= 1) return DEFAULT_THRESHOLD;
  return stored;
}

/**
 * The boxes that may be sent to the server. Only a box with a numeric
 * confidence below the threshold is dropped; a manual box (`null`) and every
 * box above the threshold stay.
 * @param {ReadonlyArray<ThresholdBox> | null | undefined} boxes
 * @param {number} [threshold] explicit override (tests); defaults to the project
 * @returns {{ boxes: ThresholdBox[], dropped: number }}
 */
export function filterForSave(boxes, threshold) {
  const list = Array.isArray(boxes) ? boxes : [];
  const limit = typeof threshold === 'number' ? threshold : getThreshold();
  /** @type {ThresholdBox[]} */
  const kept = [];
  let dropped = 0;
  for (const box of list) {
    const confidence = box ? box.confidence : null;
    if (typeof confidence === 'number' && confidence < limit) {
      dropped += 1;
      continue;
    }
    kept.push(box);
  }
  return { boxes: kept, dropped };
}

/**
 * The payload of one save. Same threshold rule as `filterForSave`, with one
 * guard the plan's risk section makes binding: a box that already exists on the
 * server (`id != null`) is always sent, because the upsert endpoint
 * `POST /api/images/{id}/annotations` **deletes every annotation the payload
 * omits**. Filtering such a box out would delete saved work instead of merely
 * refusing to persist a new one.
 * @param {ReadonlyArray<ThresholdBox> | null | undefined} boxes
 * @param {number} [threshold] explicit override (tests); defaults to the project
 * @returns {{ boxes: ThresholdBox[], dropped: number }}
 */
export function selectForSave(boxes, threshold) {
  const list = Array.isArray(boxes) ? boxes : [];
  const limit = typeof threshold === 'number' ? threshold : getThreshold();
  const persisted = list.filter((box) => box != null && box.id != null);
  const fresh = list.filter((box) => box == null || box.id == null);
  const result = filterForSave(fresh, limit);
  return { boxes: persisted.concat(result.boxes), dropped: result.dropped };
}

/**
 * What the debug layer should paint: every non-target detection (debug exists to
 * explain the model) plus the target detections **below** the threshold, which
 * are exactly the boxes the run refused to save. Above-threshold targets are
 * already painted as real boxes, so they are not repeated here.
 * @param {ReadonlyArray<DebugDetection> | null | undefined} detections
 * @param {number} [threshold] explicit override (tests); defaults to the project
 * @returns {DebugDetection[]}
 */
export function debugDetections(detections, threshold) {
  const list = Array.isArray(detections) ? detections : [];
  const limit = typeof threshold === 'number' ? threshold : getThreshold();
  return list.filter((detection) => {
    if (!detection || detection.is_target !== true) return true;
    const confidence = detection.confidence;
    return typeof confidence === 'number' && confidence < limit;
  });
}

/**
 * Status line for a save that dropped boxes: plural family `threshold.dropped`.
 * @param {number} n
 * @returns {string}
 */
export function droppedMessage(n) {
  return plural('threshold.dropped', n);
}

/**
 * Clamp a slider read-out to the server-accepted range.
 * @param {number} percent
 * @returns {number}
 */
export function clampPercent(percent) {
  if (!Number.isFinite(percent)) return Math.round(DEFAULT_THRESHOLD * 100);
  return Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, Math.round(percent)));
}

/**
 * Paint the project-modal slider from a stored value.
 * `null` means "inherit": the slider rests on the default and the reset button
 * is disabled, the output reads "25% (default)".
 * @param {Document} doc
 * @param {number | null | undefined} value 0..1, or null when inheriting
 * @returns {void}
 */
export function fillConfidenceSlider(doc, value) {
  const has = typeof value === 'number' && Number.isFinite(value) && value > 0;
  const percent = has
    ? clampPercent(/** @type {number} */ (value) * 100)
    : clampPercent(DEFAULT_THRESHOLD * 100);
  const slider = /** @type {HTMLInputElement | null} */ (doc.getElementById('projectMinConfInput'));
  if (slider) slider.value = String(percent);
  const output = doc.getElementById('projectMinConfValue');
  if (output) {
    output.textContent = has
      ? translate('projectModal.confidenceValue', { n: formatNumber(percent) })
      : translate('projectModal.confidenceDefault');
  }
  const reset = /** @type {HTMLButtonElement | null} */ (doc.getElementById('projectMinConfResetBtn'));
  if (reset) reset.disabled = !has;
}

/**
 * Wire the slider and the reset button once. `onChange` receives the new stored
 * value: a number 0..1, or `null` when the project inherits again.
 * @param {Document} doc
 * @param {(value: number | null) => void} onChange
 * @returns {void}
 */
export function bindConfidenceSlider(doc, onChange) {
  const slider = /** @type {HTMLInputElement | null} */ (doc.getElementById('projectMinConfInput'));
  if (slider) {
    slider.addEventListener('input', () => {
      const percent = clampPercent(parseInt(slider.value, 10));
      onChange(percent / 100);
      fillConfidenceSlider(doc, percent / 100);
    });
  }
  const reset = /** @type {HTMLButtonElement | null} */ (doc.getElementById('projectMinConfResetBtn'));
  if (reset) {
    reset.addEventListener('click', () => {
      onChange(null);
      fillConfidenceSlider(doc, null);
    });
  }
}
