// @ts-check
/**
 * Accessible names where the visible text is not the whole story.
 *
 * - version badge: `"V15.8.0 — История версий"` (visible text first, so the
 *   label-content-name rule is satisfied);
 * - trash toggle: the count is a pluralised sentence and the badge itself is
 *   `aria-hidden`, so the number never appears twice and 1000+ stays readable
 *   ("Корзина, 1234 объекта" → plural rules, not string concatenation).
 *
 * Both are re-applied when the visible text, the count or the language
 * changes: `applyI18nToDOM()` overwrites `data-i18n-aria-label`.
 */
import { tr } from './legacy.js';

/**
 * @param {number} count
 * @returns {string}
 */
function trashName(count) {
  if (!count) return tr('sidebar.trash.aria');
  const lang = document.documentElement.lang || 'ru';
  /** @type {Intl.LDMLPluralRule | 'other'} */
  let form = 'other';
  try {
    form = new Intl.PluralRules(lang).select(count);
  } catch (e) {
    form = 'other';
  }
  if (form === 'one') return tr('trash.aria_one', { n: count });
  if (form === 'few') return tr('trash.aria_few', { n: count });
  return tr('trash.aria_many', { n: count });
}

export function installAccessibleNames() {
  const badge = /** @type {HTMLElement | null} */ (document.querySelector('.version-badge'));
  const trashBtn = document.getElementById('trashToggleBtn');
  const trashBadge = document.getElementById('trashBadge');

  const nameVersion = () => {
    if (!badge) return;
    const visible = (badge.textContent || '').trim();
    if (!visible) return;
    const name = `${visible} — ${tr('versions.title')}`;
    if (badge.getAttribute('aria-label') !== name) badge.setAttribute('aria-label', name);
  };

  const nameTrash = () => {
    if (!trashBtn || !trashBadge) return;
    const visible = trashBadge.style.display === 'none'
      ? 0
      : Number.parseInt((trashBadge.textContent || '0').trim(), 10) || 0;
    const name = trashName(visible);
    if (trashBtn.getAttribute('aria-label') !== name) trashBtn.setAttribute('aria-label', name);
  };

  if (badge) {
    nameVersion();
    new MutationObserver(nameVersion).observe(badge, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }
  if (trashBtn && trashBadge) {
    nameTrash();
    new MutationObserver(nameTrash).observe(trashBadge, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style'],
    });
    new MutationObserver(nameTrash).observe(trashBtn, {
      attributes: true,
      attributeFilter: ['aria-pressed'],
    });
  }
  // Locale switch re-applies data-i18n-aria-label; restore the composed name.
  new MutationObserver(() => {
    nameVersion();
    nameTrash();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
}
