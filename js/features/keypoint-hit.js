// @ts-check
/**
 * Keypoint hit-test for the right-click delete (V16 release fix).
 *
 * Normalized space only: the caller maps the pointer with `toNormalized`, so
 * the display crop, pan and zoom are already applied. Comparing against
 * keypoints here keeps the geometry pure and testable, and stops a cropped
 * photo from deleting the wrong skeleton point (or the last one on a miss).
 */

/**
 * Index of the keypoint within `threshold` (normalized units) of `(x, y)`.
 * Ties keep the first point, like the old pixel-space loop.
 * @param {number} x
 * @param {number} y
 * @param {Array<{ x: number, y: number }>} keypoints
 * @param {number} threshold
 * @returns {number} index, or -1 when nothing is close enough
 */
export function nearestKeypointIndex(x, y, keypoints, threshold) {
  if (!Array.isArray(keypoints)) return -1;
  let bestIdx = -1;
  let bestDist = threshold;
  for (let i = 0; i < keypoints.length; i += 1) {
    const kp = keypoints[i];
    if (!kp) continue;
    const dist = Math.hypot(kp.x - x, kp.y - y);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}
