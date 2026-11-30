// @ts-check
/**
 * Pure width contract for the trailing inspector (D13).
 *
 * Kept separate from `inspector-shell.js` so the clamp can be unit-tested
 * without a DOM and reused by future callers (boot normalisation, tests).
 */

export const MIN_WIDTH = 240;
export const MAX_WIDTH = 380;
export const DEFAULT_WIDTH = 300;

/**
 * @param {unknown} value a stored or dragged width
 * @returns {number} a width inside 240–380 (default 300).
 */
export function clampWidth(value) {
  if (value === null || value === undefined || value === '') return DEFAULT_WIDTH;
  const parsed = typeof value === 'string' ? Number.parseInt(value, 10) : Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_WIDTH;
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(parsed)));
}
