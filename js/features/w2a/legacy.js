// @ts-check
/**
 * Typed read-only bridge to the legacy application.
 *
 * The W2a modules never assign a global; they read the handful of entry points
 * `main.js` already exposes (`t`, `State`, `selectImage`) and nothing else.
 * When the monolith is decomposed, this file is the only place to change.
 */

/** @typedef {{ currentImageId?: unknown }} PdbState */

/**
 * @typedef {Window & typeof globalThis & {
 *   t?: (key: string, vars?: Record<string, string | number>) => string,
 *   State?: PdbState,
 *   selectImage?: (id: string | number) => Promise<void>,
 * }} PdbWindow
 */

export const pdb = /** @type {PdbWindow} */ (window);

/**
 * Translate through the legacy dictionary, falling back to the key.
 * @param {string} key
 * @param {Record<string, string | number>} [vars]
 * @returns {string}
 */
export function tr(key, vars) {
  try {
    const value = pdb.t?.(key, vars);
    if (value) return value;
  } catch (e) {
    // ignore: the fallback below is deliberately the key
  }
  return key;
}
