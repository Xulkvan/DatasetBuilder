// @ts-check
/**
 * Typed bridge to the legacy application for the W2b screen modules.
 *
 * W2b code never assigns a global. It reads only the entry points `main.js`
 * already publishes (`t`, setters, language) and the `#settingsModal` state
 * the legacy code owns. When the monolith is decomposed, this is the one file
 * to change.
 */

/**
 * @typedef {Window & typeof globalThis & {
 *   t?: (key: string, vars?: Record<string, string | number>) => string,
 *   setThemeMode?: (mode: string) => void,
 *   setHideHints?: (value: boolean) => void,
 *   getHideHints?: () => boolean,
 *   setUIMode?: (mode: string) => void,
 *   getUIMode?: () => string,
 *   setLang?: (lang: string) => void,
 *   getLang?: () => string,
 *   setTta?: (value: boolean) => void,
 *   getTta?: () => boolean,
 *   setDebugMode?: (value: boolean) => void,
 *   getDebugMode?: () => boolean,
 *   setModelMode?: (value: boolean) => Promise<void>,
 *   closeSettings?: () => void,
 *   closeExportModal?: () => void,
 *   closeImportSourceModal?: () => void,
 *   closeFullImportModal?: () => void,
 *   openValidateFromExport?: () => void,
 *   executeExport?: () => void,
 *   pickFullBackupFile?: () => void,
 *   startFullBackup?: () => void,
 *   renderBulkTagMenu?: () => void,
 *   getTrainTask?: () => string,
 *   setTrainTask?: (task: string) => void,
 *   closeCommandPalette?: () => void,
 * }} W2bWindow
 */

export const app = /** @type {W2bWindow} */ (window);

/**
 * Translate through the legacy dictionary, falling back to the key.
 * @param {string} key
 * @param {Record<string, string | number>} [vars]
 * @returns {string}
 */
export function tr(key, vars) {
  try {
    const value = app.t?.(key, vars);
    if (value) return value;
  } catch (e) {
    // ignore: the fallback below is deliberately the key
  }
  return key;
}

/**
 * @param {string} key
 * @returns {string}
 */
export function getStorage(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch (e) {
    return '';
  }
}
