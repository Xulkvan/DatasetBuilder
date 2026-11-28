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

/**
 * One row as `State.boxes` keeps it: the same shape the annotations GET returns.
 * `id` is what makes the next save an update instead of an insert.
 * @typedef {{
 *   id?: number | null,
 *   x: number, y: number, w: number, h: number,
 *   label: string,
 *   confidence: number | null,
 *   frozen: boolean,
 *   keypoints: ReadonlyArray<unknown>,
 *   behavior: string | null,
 *   animal_id: number | null,
 * }} AnnotationBox
 */

/**
 * A row accepted by `mapSavedBoxes`: the server's `saved_boxes` row or a
 * `snapshot()` row. Only the geometry is guaranteed; everything else is
 * inherited when present and defaulted otherwise.
 * @typedef {{
 *   id?: number | null,
 *   x: number, y: number, w: number, h: number,
 *   label?: string | null,
 *   confidence?: number | null,
 *   frozen?: boolean,
 *   keypoints?: ReadonlyArray<unknown> | null,
 *   behavior?: string | null,
 *   animal_id?: number | null,
 * }} SavedBox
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

/**
 * Turn the `saved_boxes` of `/autolabel_debug` into rows for `State.boxes`,
 * **keeping the server id**. The debug endpoint saves server-side, so the next
 * `saveAnnotations` must send the same ids: `POST /api/images/{id}/annotations`
 * is an upsert that deletes every annotation the payload omits, and a box
 * without an id is treated by `selectForSave` as a new one — raising the project
 * threshold in between would then delete annotations that already exist.
 *
 * Keypoints, behaviour and track are inherited from the box with the same id.
 * When no previous row carries that id — `mode=replace` deletes the rows and
 * recreates them, so the ids are new while the geometry is unchanged, and the
 * keypoints went with the deleted rows (FK `ondelete="CASCADE"`) — the old x/y
 * proximity rule still applies. The id match always keeps priority.
 * @param {ReadonlyArray<SavedBox> | null | undefined} saved saved_boxes from /autolabel_debug
 * @param {ReadonlyArray<SavedBox> | null | undefined} prev snapshot() taken before the request
 * @param {string} fallbackLabel
 * @returns {AnnotationBox[]} boxes for State.boxes, ids preserved
 */
export function mapSavedBoxes(saved, prev, fallbackLabel) {
  const previous = Array.isArray(prev) ? prev : [];
  return (saved || []).map((d) => {
    // Prefer the annotation with the same id; a replace-mode run has new ids
    // for the same boxes, so fall back to the old geometry rule.
    const byId = d.id != null ? previous.find((x) => x.id === d.id) : undefined;
    const ob = byId
      || previous.find((x) => Math.abs(x.x - d.x) < 0.1 && Math.abs(x.y - d.y) < 0.1);
    return {
      id: (d.id ?? null),
      x: d.x, y: d.y, w: d.w, h: d.h,
      label: d.label || fallbackLabel,
      confidence: (typeof d.confidence === 'number') ? d.confidence : null,
      frozen: !!d.frozen,
      keypoints: (ob && ob.keypoints) ? ob.keypoints : (Array.isArray(d.keypoints) ? d.keypoints : []),
      behavior: (ob && ob.behavior) ? ob.behavior : (d.behavior ?? null),
      animal_id: (ob && ob.animal_id) ? ob.animal_id : (d.animal_id ?? null),
    };
  });
}
