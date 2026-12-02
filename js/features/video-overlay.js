// @ts-check
/**
 * Pure geometry for the video player's annotation overlay.
 *
 * The player redraws on every animation frame while playing, so the maths that
 * decides "which frames surround this time" and "where does a box sit between
 * them" lives here, away from the canvas. Nothing in this module touches the DOM,
 * `window` or the legacy `main.js`: the caller owns the surface and the data.
 *
 * Frames are matched by `animal_id` only. `ann_id` identifies one row in one
 * frame, so it can never match across a pair of frames.
 */

/** @typedef {{x: number, y: number, w: number, h: number}} Box */
/** @typedef {{k1: number, k2: number, t: number}} Keyframes */
/** @typedef {{animal_id?: number | null}} AnimalBox */

/**
 * Pick the two annotated frames that surround `frame`, clamped at both edges so
 * the overlay holds the first/last geometry instead of extrapolating or jumping
 * back to frame 0.
 *
 * @param {number[]} keys ascending frame indexes
 * @param {number} frame
 * @returns {Keyframes | null} `null` for an empty list; the caller guards it
 */
export function pickKeyframes(keys, frame) {
  if (keys.length === 0) return null;
  const first = /** @type {number} */ (keys[0]);
  const last = /** @type {number} */ (keys[keys.length - 1]);
  if (frame <= first) return { k1: first, k2: first, t: 0 };
  if (frame >= last) return { k1: last, k2: last, t: 0 };

  let k1 = first;
  let k2 = last;
  for (let i = 0; i < keys.length; i += 1) {
    const key = /** @type {number} */ (keys[i]);
    if (key <= frame) k1 = key;
    if (key >= frame) { k2 = key; break; }
  }
  // `keys` is ascending, so k1 <= k2. An exact hit leaves k1 === k2.
  const t = k1 === k2 ? 0 : (frame - k1) / (k2 - k1);
  return { k1, k2, t };
}

/**
 * Linear interpolation of all four box components.
 *
 * @param {Box} a
 * @param {Box} b
 * @param {number} t 0..1
 * @returns {Box}
 */
export function lerpBox(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    w: a.w + (b.w - a.w) * t,
    h: a.h + (b.h - a.h) * t,
  };
}

/**
 * Index a frame's annotations by `animal_id` so the overlay can pair boxes
 * across two frames. Null, undefined and non-finite ids are skipped; the first
 * box wins on a duplicate id.
 *
 * @template {AnimalBox} T
 * @param {T[]} next
 * @returns {Map<number, T>}
 */
export function indexByAnimalId(next) {
  /** @type {Map<number, T>} */
  const byId = new Map();
  for (const item of next) {
    const id = item.animal_id;
    if (typeof id !== 'number' || !Number.isFinite(id)) continue;
    if (!byId.has(id)) byId.set(id, item);
  }
  return byId;
}
