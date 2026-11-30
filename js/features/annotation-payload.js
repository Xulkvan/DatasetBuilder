// @ts-check
/**
 * The body of one annotation save (W3.4).
 *
 * `POST /api/images/{id}/annotations` is an upsert: a box that carries an `id`
 * is updated in place, a box without one is created, and every annotation the
 * payload omits is deleted. That makes two things binding:
 *
 *   * the payload must keep the server id of every saved box — the old
 *     `selectForSave()` reordered the list (persisted boxes first), so the
 *     payload position no longer matched the box and a created id could not be
 *     handed back;
 *   * after a save the client must adopt the ids the server created, otherwise
 *     a freshly drawn box is deleted and re-created on every save.
 *
 * Both live here so `js/main.js` keeps its wiring only, and both are pure
 * enough to test without a DOM.
 */

import { selectForSave } from './confidence-threshold.js';

/**
 * @typedef {import('../types.js').BoxData} BoxData
 * @typedef {{ name: string, x: number, y: number, visibility: number }} WireKeypoint
 * @typedef {{
 *   id: number | null, x: number, y: number, w: number, h: number, label: string,
 *   confidence: number | null, frozen: boolean, behavior: string | null,
 *   animal_id: number | null, keypoints: WireKeypoint[],
 * }} WireAnnotation
 * @typedef {{ payload: WireAnnotation[], refs: BoxData[], dropped: number }} BuiltPayload
 */

/**
 * One box in the wire format the endpoint accepts. Keypoints are sanitised the
 * way the endpoint expects: named, finite, in 0..1.
 * @param {BoxData} box
 * @returns {WireAnnotation}
 */
function toWire(box) {
  /** @type {WireKeypoint[]} */
  const keypoints = [];
  if (Array.isArray(box.keypoints)) {
    for (const point of box.keypoints) {
      if (!point || typeof point.x !== 'number' || typeof point.y !== 'number') continue;
      keypoints.push({
        name: String(point.name || ''),
        x: Number(point.x),
        y: Number(point.y),
        visibility: Number(point.visibility ?? 1),
      });
    }
  }
  return {
    id: box.id != null ? box.id : null,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    label: box.label,
    confidence: box.confidence,
    frozen: box.frozen,
    behavior: box.behavior || null,
    animal_id: box.animal_id ?? null,
    keypoints,
  };
}

/**
 * The payload of a save, in the same order as the boxes it came from.
 *
 * Which boxes are sent is decided by `selectForSave` (project threshold; a box
 * that already exists on the server is always sent, because the upsert deletes
 * omissions). `refs` is the box object behind each payload entry, in order, so
 * `adoptSavedIds()` can attach the created ids without relying on indices that
 * may have shifted while the request was in flight.
 * @param {ReadonlyArray<BoxData> | null | undefined} boxes
 * @returns {BuiltPayload}
 */
export function buildAnnotationPayload(boxes) {
  const list = Array.isArray(boxes) ? boxes : [];
  const { boxes: kept, dropped } = selectForSave(list);
  const keep = new Set(kept);
  /** @type {WireAnnotation[]} */
  const payload = [];
  /** @type {BoxData[]} */
  const refs = [];
  for (const box of list) {
    if (!keep.has(box)) continue;
    payload.push(toWire(box));
    refs.push(box);
  }
  return { payload, refs, dropped };
}

/**
 * Give freshly created annotations their ids.
 *
 * The server answers `ids` in payload order. A box adopts its id only if it is
 * still in the list (same object) and still has no id — a box deleted or
 * re-created while the request was in flight is left for the next save.
 * @param {ReadonlyArray<BoxData>} boxes the live box list
 * @param {ReadonlyArray<BoxData>} refs the boxes the payload was built from
 * @param {ReadonlyArray<number> | null | undefined} ids ids in payload order
 * @returns {number} how many boxes adopted an id
 */
export function adoptSavedIds(boxes, refs, ids) {
  if (!Array.isArray(boxes) || !Array.isArray(refs) || !Array.isArray(ids)) return 0;
  let adopted = 0;
  const count = Math.min(refs.length, ids.length);
  for (let i = 0; i < count; i += 1) {
    const ref = refs[i];
    const id = ids[i];
    if (!ref || typeof id !== 'number' || ref.id != null) continue;
    if (!boxes.includes(ref)) continue;
    ref.id = id;
    adopted += 1;
  }
  return adopted;
}

/**
 * Take the current server id of every box into an already built payload.
 *
 * A save snapshots its payload when it is scheduled. A coalesced follow-up can
 * therefore be built while an earlier save is still in flight, i.e. before the
 * ids that save creates are adopted: its wire entries still say `id: null`.
 * Posting that null would make the upsert delete the row the earlier save just
 * created and create another one, and the box would keep the dead id forever.
 * The id is identity, not geometry, so taking it from the box the payload was
 * built from keeps the upsert an update in place without re-reading the live
 * box list.
 * @param {BuiltPayload} built
 * @returns {number} how many payload entries took a box id
 */
export function syncPayloadIds(built) {
  if (!built || !Array.isArray(built.payload) || !Array.isArray(built.refs)) return 0;
  let synced = 0;
  const count = Math.min(built.payload.length, built.refs.length);
  for (let i = 0; i < count; i += 1) {
    const ref = built.refs[i];
    const entry = built.payload[i];
    if (!ref || !entry || ref.id == null || entry.id === ref.id) continue;
    entry.id = ref.id;
    synced += 1;
  }
  return synced;
}
