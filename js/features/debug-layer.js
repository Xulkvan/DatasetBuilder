// @ts-check
/**
 * YOLO debug layer (`#debugBoxes`), extracted from `js/main.js` in W8.
 *
 * Debug mode paints the detections a normal autolabel does not turn into boxes:
 * every non-target class, plus (since W8) the target detections that fell below
 * the project's confidence threshold. Those never reach the annotation store —
 * they only explain why they were not saved, so they carry their confidence in
 * the label and the `is-below` modifier (dashed, dimmed, neutral).
 */

/**
 * @typedef {{
 *   x: number, y: number, w: number, h: number,
 *   label?: string,
 *   confidence?: number | null,
 *   below_threshold?: boolean,
 * }} DebugBox
 */

/** The model input is a letterboxed 640×640 frame (golden contract). */
const FRAME = 640;

/**
 * Empty the layer.
 * @param {Element | null | undefined} layer
 * @returns {void}
 */
export function clearDebugLayer(layer) {
  if (layer) layer.innerHTML = '';
}

/**
 * Paint one absolutely-positioned frame per detection.
 * @param {Element | null | undefined} layer
 * @param {ReadonlyArray<DebugBox> | null | undefined} detections
 * @returns {void}
 */
export function renderDebugBoxes(layer, detections) {
  if (!layer) return;
  layer.innerHTML = '';
  for (const detection of detections || []) {
    if (!detection) continue;
    const div = document.createElement('div');
    div.className = 'debug-box';
    if (detection.below_threshold) div.classList.add('is-below');
    div.style.left = (detection.x * FRAME) + 'px';
    div.style.top = (detection.y * FRAME) + 'px';
    div.style.width = (detection.w * FRAME) + 'px';
    div.style.height = (detection.h * FRAME) + 'px';
    if (detection.y * FRAME < 22) div.classList.add('label-below');
    const label = document.createElement('span');
    label.className = 'debug-box-label';
    const confidence = typeof detection.confidence === 'number'
      ? ' ' + detection.confidence.toFixed(2)
      : '';
    label.textContent = (detection.label || 'object') + confidence;
    div.appendChild(label);
    layer.appendChild(div);
  }
}
