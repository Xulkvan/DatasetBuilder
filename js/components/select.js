// @ts-check
/**
 * `c-select` — native `<select>` with the kit's skin.
 *
 * Deliberately native: the platform menu already has keyboard behaviour, type
 * ahead and screen-reader support. The legacy `upgradeSelect()` in `main.js`
 * may still wrap it (attrBar migration); a custom listbox is not duplicated
 * here on purpose (one popover stack, AGENTS.md §4).
 *
 * @example
 * const { select } = createSelect({ options: [{ value: 'eat', labelKey: 'behavior.eat' }] });
 */
import { getDocument, nextId, setLabel, translate } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} SelectOption
 * @property {string} value
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {boolean} [disabled]
 * @typedef {Object} SelectOptions
 * @property {string} [id]
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {string} [value]
 * @property {Array<SelectOption>} options
 * @property {string} [ariaLabel]
 * @property {string} [ariaLabelKey]
 * @property {boolean} [inline]
 * @property {string} [width] CSS length for the control
 * @property {boolean} [disabled]
 * @property {(value: string, event: Event) => void} [onChange]
 */

/**
 * @param {SelectOptions} options
 * @param {Deps} [deps]
 * @returns {{ root: HTMLElement, select: HTMLSelectElement }}
 */
export function createSelect(options, deps = {}) {
  const d = getDocument(deps);
  const id = options.id || nextId('c-select');
  const root = d.createElement('div');
  root.className = 'c-select' + (options.inline ? ' c-select--inline' : '');

  if (options.label || options.labelKey) {
    const label = d.createElement('label');
    label.className = 'c-select__label';
    label.htmlFor = id;
    setLabel(label, { text: options.label, textKey: options.labelKey }, deps);
    root.appendChild(label);
  }

  const select = d.createElement('select');
  select.className = 'c-select__control';
  select.id = id;
  if (options.disabled) select.disabled = true;
  if (options.width) select.style.width = options.width;
  if (options.ariaLabelKey) {
    select.setAttribute('data-i18n-aria-label', options.ariaLabelKey);
    select.setAttribute('aria-label', translate(deps, options.ariaLabelKey, options.ariaLabel || ''));
  } else if (options.ariaLabel) {
    select.setAttribute('aria-label', options.ariaLabel);
  }

  for (const option of options.options) {
    const el = d.createElement('option');
    el.value = option.value;
    if (option.labelKey) {
      el.setAttribute('data-i18n', option.labelKey);
      el.textContent = translate(deps, option.labelKey, option.label || '');
    } else {
      el.textContent = option.label || option.value;
    }
    if (option.disabled) el.disabled = true;
    select.appendChild(el);
  }
  if (options.value != null) select.value = options.value;
  if (options.onChange) select.addEventListener('change', (e) => options.onChange?.(select.value, e));
  root.appendChild(select);
  return { root, select };
}
