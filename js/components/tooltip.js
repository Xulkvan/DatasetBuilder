// @ts-check
/**
 * `c-tooltip` — declaration layer only.
 *
 * The rendered tooltip is `#global-tooltip` owned by `js/ui.js` and driven by
 * `data-tooltip` (400 ms open, 0 ms close, keyboard-hide on focus). This module
 * exists so new components declare a tooltip in one typed place instead of
 * hand-writing attributes, and so `title` never comes back as a fallback.
 *
 * @example
 * attachTooltip(btn, { textKey: 'toolbar.save.title', text: 'Сохранить (S)' });
 */
import { getDocument } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} TooltipSource
 * @property {string} [text]
 * @property {string} [textKey]
 * @property {'top' | 'bottom'} [side] reserved for the W3 tooltip layer
 */

/**
 * @param {HTMLElement} el
 * @param {TooltipSource} source
 * @param {Deps} [deps]
 */
export function attachTooltip(el, source, deps = {}) {
  if (source.textKey) {
    el.setAttribute('data-i18n-tooltip', source.textKey);
    el.setAttribute('data-tooltip', source.text || source.textKey);
  } else if (source.text) {
    el.setAttribute('data-tooltip', source.text);
  }
  // `title` would produce a second, unthemed tooltip and is banned in chrome.
  el.removeAttribute('title');
  if (source.side) el.dataset.tooltipSide = source.side;
  void getDocument(deps);
}

/**
 * @param {HTMLElement} el
 */
export function removeTooltip(el) {
  el.removeAttribute('data-tooltip');
  el.removeAttribute('data-i18n-tooltip');
  el.removeAttribute('data-tooltip-side');
}

/**
 * Ensure a control also has an accessible name. A tooltip alone is not a name
 * (axe `button-name`), so icon-only controls call both.
 * @param {HTMLElement} el
 * @param {string} name
 */
export function ensureName(el, name) {
  if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', name);
}
