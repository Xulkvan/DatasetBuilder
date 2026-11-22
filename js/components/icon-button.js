// @ts-check
/**
 * `c-icon-button` — square icon-only control.
 *
 * Contract (AGENTS.md §4.2, task 4 of W2): icon-only means `aria-label` AND a
 * tooltip. The tooltip is the legacy `data-tooltip` layer; `title` is never
 * used, so the same string cannot appear twice to assistive tech.
 *
 * @example
 * createIconButton({ icon: 'i-trash', ariaLabelKey: 'sidebar.trash.aria', tooltipKey: 'sidebar.trash.title', onClick });
 */
import { createButton } from './button.js';

/**
 * @typedef {import('./button.js').ButtonOptions} ButtonOptions
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Omit<ButtonOptions, 'label' | 'labelKey' | 'icon'> & { icon: string, size?: 'sm' | 'md' | 'lg' }} IconButtonOptions
 */

/**
 * @param {IconButtonOptions} options
 * @param {Deps} [deps]
 * @returns {HTMLButtonElement}
 */
export function createIconButton(options, deps = {}) {
  const hasName = Boolean(options.ariaLabel || options.ariaLabelKey);
  if (!hasName) {
    // Fail loudly in development: an unnamed icon button is an axe violation
    // and, unlike a missing tooltip, invisible until someone audits the page.
    throw new Error('createIconButton: ariaLabel or ariaLabelKey is required');
  }
  const btn = createButton(
    {
      ...options,
      variant: options.variant || 'ghost',
      size: options.size || 'md',
    },
    deps,
  );
  btn.classList.add('c-icon-button');
  return btn;
}

/**
 * Keep a counter badge inside an icon button readable as one name.
 * `aria-label` becomes `"<name> (<n>)"` so the visible number is part of the
 * accessible name (fixes label-content-name-mismatch).
 * @param {HTMLButtonElement} btn
 * @param {string} name
 * @param {number} count
 */
export function setIconButtonCount(btn, name, count) {
  const badge = btn.querySelector('.c-icon-button__badge');
  if (badge) badge.textContent = count > 99 ? '99+' : String(count);
  const visible = count > 0 ? ` (${count})` : '';
  btn.setAttribute('aria-label', `${name}${visible}`);
  btn.classList.toggle('has-badge', count > 0);
}
