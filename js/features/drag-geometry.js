// @ts-check
/**
 * Drag physics constants and pure geometry (W6).
 *
 * No imports on purpose: `node --test` loads this module through a data URL, so
 * the numbers that decide how the gesture feels are testable without a DOM.
 * Values come from `docs/design/motion-spec.md` §3.
 */

/** Pointer travel before a press becomes a drag. */
export const DRAG_THRESHOLD = 6;
/** Distance from the bin centre at which the ghost is pulled in. */
export const SNAP_DISTANCE = 24;
/** Height of the auto-scroll zone at each end of the list. */
export const EDGE_ZONE = 12;
/** Maximum ghost tilt in degrees. */
export const MAX_TILT = 1.5;
/** Fastest auto-scroll step per frame, in px. */
export const MAX_SCROLL_SPEED = 18;

/**
 * @typedef {{ left: number, top: number, width: number, height: number }} Box
 * @typedef {{ x: number, y: number }} Point
 */

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Euclidean travel is what the user feels; per-axis checks let a slow diagonal
 * creep past a threshold and start a drag that looks like a click.
 * @param {number} dx
 * @param {number} dy
 * @param {number} [threshold]
 * @returns {boolean}
 */
export function exceedsThreshold(dx, dy, threshold = DRAG_THRESHOLD) {
  return Math.hypot(dx, dy) >= threshold;
}

/**
 * @param {number} x
 * @param {number} y
 * @param {Box} box
 * @returns {number} px from the point to the nearest edge; 0 inside
 */
export function distanceToRect(x, y, box) {
  const dx = Math.max(box.left - x, 0, x - (box.left + box.width));
  const dy = Math.max(box.top - y, 0, y - (box.top + box.height));
  return Math.hypot(dx, dy);
}

/**
 * @param {Box} box
 * @returns {Point}
 */
export function rectCentre(box) {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/**
 * The bin is magnetic around its centre, not its outline.
 * @param {number} x
 * @param {number} y
 * @param {Box} box
 * @param {number} [snap]
 * @returns {boolean}
 */
export function isSnapTarget(x, y, box, snap = SNAP_DISTANCE) {
  const centre = rectCentre(box);
  return Math.hypot(x - centre.x, y - centre.y) <= snap;
}

/**
 * Ease the ghost toward the bin: `amount` is the fraction of the distance to
 * cover in this frame (0 keeps the ghost under the pointer, 1 snaps it).
 * @param {number} x
 * @param {number} y
 * @param {Point} centre
 * @param {number} amount
 * @returns {Point}
 */
export function snapPoint(x, y, centre, amount) {
  return {
    x: x + (centre.x - x) * amount,
    y: y + (centre.y - y) * amount,
  };
}

/**
 * Auto-scroll speed for a pointer near a list edge. Negative scrolls up,
 * positive scrolls down, 0 outside the zone.
 * @param {number} pointerY
 * @param {number} top viewport y of the scroll container
 * @param {number} bottom
 * @param {number} [zone]
 * @param {number} [maxSpeed]
 * @returns {number}
 */
export function edgeScrollSpeed(pointerY, top, bottom, zone = EDGE_ZONE, maxSpeed = MAX_SCROLL_SPEED) {
  if (pointerY < top) return -maxSpeed;
  if (pointerY > bottom) return maxSpeed;
  if (pointerY - top < zone) {
    return -maxSpeed * (1 - (pointerY - top) / zone);
  }
  if (bottom - pointerY < zone) {
    return maxSpeed * (1 - (bottom - pointerY) / zone);
  }
  return 0;
}

/**
 * Tilt from horizontal velocity, capped so the ghost never spins.
 * @param {number} vx px/s
 * @param {number} [max]
 * @returns {number} degrees
 */
export function tiltForVelocity(vx, max = MAX_TILT) {
  return clamp(vx / 400, -max, max);
}

/**
 * Ghost position = pointer minus the offset where the user grabbed the row.
 * @param {Point} pointer
 * @param {Point} grabOffset
 * @returns {Point}
 */
export function ghostPoint(pointer, grabOffset) {
  return { x: pointer.x - grabOffset.x, y: pointer.y - grabOffset.y };
}
