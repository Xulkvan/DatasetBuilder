// @ts-check
// V11.5.0: Extracted Utilities
export function haptic(type = 'light') {
  if (!('vibrate' in navigator)) return;
  try {
    const ua = navigator.userActivation;
    if (ua && typeof ua.hasBeenActive === 'boolean' && !ua.hasBeenActive) return;
  } catch (e) {}
  const patterns = {
    light: [8], medium: [15], selection: [5],
    success: [10, 40, 12], error: [22, 60, 22, 60, 22], warning: [15, 40, 15],
  };
  try { navigator.vibrate(patterns[type] || patterns.light); } catch (e) {}
}

// ============================================================================
// V11.12.0: Вынесено из main.js для очистки кода
// ============================================================================

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;'
  }[c]));
}

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if ([2, 3, 4].includes(m10) && ![12, 13, 14].includes(m100)) return few;
  return many;
}

export function pluralImages(n) {
  if (typeof window.getLang === 'function' && window.getLang() === 'en') return n === 1 ? window.t('units.image.one') : window.t('units.image.many');
  return plural(n, window.t('units.image.one'), window.t('units.image.few'), window.t('units.image.many'));
}

export function pluralProjects(n) {
  if (typeof window.getLang === 'function' && window.getLang() === 'en') return n === 1 ? window.t('units.project.one') : window.t('units.project.many');
  return plural(n, window.t('units.project.one'), window.t('units.project.few'), window.t('units.project.many'));
}

export function pluralGroups(n) {
  if (typeof window.getLang === 'function' && window.getLang() === 'en') return n === 1 ? window.t('units.group.one') : window.t('units.group.many');
  return plural(n, window.t('units.group.one'), window.t('units.group.few'), window.t('units.group.many'));
}

export function onActivate(el, handler, opts = {}) {
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (opts.stop) e.stopPropagation();
    handler(e);
  });
}

export function getExt(f) { const i = f.lastIndexOf('.'); return i >= 0 ? f.slice(i + 1).toLowerCase() : ''; }
export function getStem(f) { const i = f.lastIndexOf('.'); return i >= 0 ? f.slice(0, i) : f; }

export function fmtSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export function _fmtBytes(n) {
  if (!n || n < 1024) return (n || 0) + ' ' + window.t('units.bytes.b');
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' ' + window.t('units.bytes.kb');
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' ' + window.t('units.bytes.mb');
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' ' + window.t('units.bytes.gb');
}

export function animateNumber(el, newText) {
  if (!el || el.textContent === newText) return;
  el.style.transform = 'translateY(-4px)';
  el.style.opacity = '0.4';
  setTimeout(() => {
    el.textContent = newText;
    el.style.transform = 'translateY(0)';
    el.style.opacity = '1';
  }, 100);
}

/**
 * Locale-aware date formatting via Intl.DateTimeFormat.
 * @param {string|null|undefined} iso ISO-8601 / Date-парсибельная строка
 * @param {Intl.DateTimeFormatOptions} [opts]
 * @returns {string}
 */
export function fmtDate(iso, opts) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const lang = (typeof window.getLang === 'function') ? window.getLang() : 'ru';
    const dateOpts = opts || { year: 'numeric', month: '2-digit', day: '2-digit' };
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ru-RU', dateOpts).format(d);
  } catch (e) { return String(iso); }
}

/**
 * Locale-aware number formatting via Intl.NumberFormat.
 * @param {number|null|undefined} n
 * @param {Intl.NumberFormatOptions} [opts]
 * @returns {string}
 */
export function fmtNumber(n, opts) {
  if (n == null || (typeof n === 'number' && isNaN(n))) return '';
  try {
    const lang = (typeof window.getLang === 'function') ? window.getLang() : 'ru';
    const numOpts = opts || { maximumFractionDigits: 2 };
    return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'ru-RU', numOpts).format(n);
  } catch (e) { return String(n); }
}

