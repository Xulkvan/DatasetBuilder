/**
 * Locale-aware plural and format helpers (W4).
 *
 * One module for every number, date, size and duration in the UI. Plurals use
 * full keys (`area.thing_one/_few/_many/_other`), never concatenated
 * translated fragments (docs/i18n-contract.md section 3).
 *
 * @typedef {'ru' | 'en'} Lang
 * @typedef {{ lang?: Lang, t?: (key: string, params?: Record<string, unknown>) => string }} PluralOptions
 */

const NBSP = '\u00a0';

/**
 * Active UI language. Browser-only; tests pass `lang` explicitly.
 * @returns {Lang}
 */
export function currentLang() {
  const host = hostWindow();
  if (host && typeof host.getLang === 'function') {
    try {
      return host.getLang() === 'en' ? 'en' : 'ru';
    } catch (err) {
      /* fall through to ru */
    }
  }
  return 'ru';
}

/**
 * The browser window plus the globals `main.js` publishes, typed for the
 * strict feature project. Returns null outside a browser (node tests).
 * @returns {{ getLang?: () => string, t?: (key: string, params?: Record<string, unknown>) => string } | null}
 */
function hostWindow() {
  if (typeof window === 'undefined') return null;
  return /** @type {any} */ (window);
}

/**
 * @param {Lang} lang
 * @returns {string}
 */
function intlLocale(lang) {
  return lang === 'en' ? 'en-US' : 'ru-RU';
}

/**
 * CLDR plural category for a number.
 * @param {Lang} lang
 * @param {number} n
 * @returns {Intl.LDMLPluralRule}
 */
export function pluralForm(lang, n) {
  return new Intl.PluralRules(intlLocale(lang)).select(Number(n));
}

/**
 * Resolve a plural family: `plural('images.count', 3)`.
 * @param {string} prefix
 * @param {number} n
 * @param {PluralOptions} [opts]
 * @returns {string}
 */
export function plural(prefix, n, opts = {}) {
  const lang = opts.lang || currentLang();
  const host = hostWindow();
  const translate = opts.t || host?.t;
  if (typeof translate !== 'function') return '';
  const suffix = pluralForm(lang, n);
  const key = `${prefix}_${suffix}`;
  const value = translate(key, { n });
  if (value !== key) return value;
  return translate(`${prefix}_other`, { n });
}

/**
 * @param {number} n
 * @param {Intl.NumberFormatOptions & { lang?: Lang }} [opts]
 * @returns {string}
 */
export function formatNumber(n, opts = {}) {
  const value = Number(n);
  if (n == null || Number.isNaN(value)) return '';
  const { lang, ...intl } = opts;
  const numberOpts = Object.keys(intl).length
    ? intl
    : { maximumFractionDigits: 2 };
  try {
    return new Intl.NumberFormat(intlLocale(lang || currentLang()), numberOpts)
      .format(value);
  } catch (err) {
    return String(n);
  }
}

/**
 * @param {string | number | Date} iso
 * @param {'short' | 'long' | 'time'} [style]
 * @param {Lang} [lang]
 * @returns {string}
 */
export function formatDate(iso, style = 'short', lang = currentLang()) {
  if (iso == null || iso === '') return '';
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  /** @type {Intl.DateTimeFormatOptions} */
  let opts;
  if (style === 'time') opts = { timeStyle: 'short' };
  else if (style === 'long') opts = { dateStyle: 'long' };
  else opts = { dateStyle: 'short' };
  try {
    return new Intl.DateTimeFormat(intlLocale(lang), opts).format(date);
  } catch (err) {
    return String(iso);
  }
}

/**
 * `1.2 MB` / `1.2 МБ` with a non-breaking space before the unit.
 * @param {number} bytes
 * @param {Lang} [lang]
 * @returns {string}
 */
export function formatBytes(bytes, lang = currentLang()) {
  const units = lang === 'en'
    ? ['B', 'KB', 'MB', 'GB', 'TB']
    : ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let value = Math.max(0, Number(bytes) || 0);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 ? 0 : (value < 10 ? 1 : 0);
  const text = value.toFixed(digits).replace(/\.0$/, '');
  return `${text}${NBSP}${units[unit]}`;
}

/**
 * `1:42` below an hour, `1 h 42 min` / `1 ч 42 мин` above.
 * @param {number} seconds
 * @param {Lang} [lang]
 * @returns {string}
 */
export function formatDuration(seconds, lang = currentLang()) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return lang === 'en'
      ? `${hours}${NBSP}h${NBSP}${minutes}${NBSP}min`
      : `${hours}${NBSP}ч${NBSP}${minutes}${NBSP}мин`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}
