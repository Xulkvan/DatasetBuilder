// @ts-check
/**
 * `c-select` — kit select: visible label + the app's one custom listbox.
 *
 * Not native: the `<select>` is still built (it owns the value, `.options`,
 * `change` and form submission) but hidden, and `enhanceSelect()` from
 * `./custom-select.js` skins it with the shared `.custom-select` trigger and
 * glass menu. A kit select and the legacy inspector select therefore open the
 * same popup — one listbox, one keyboard model (AGENTS.md §4, owner decision
 * D2). The root stays `.c-select`, so `.c-select--inline`,
 * `.settings-modal__select` and `.training-field` layout rules keep applying.
 *
 * Naming: the visible label names the trigger (`aria-labelledby`) and its `for`
 * points at the trigger id, never at the hidden select — the label activates
 * the listbox, and both Chrome's form-field audit and the native label click
 * stay intact.
 *
 * @example
 * const { select } = createSelect({ options: [{ value: 'eat', labelKey: 'behavior.eat' }] });
 */
import { getDocument, nextId, setLabel, translate } from './_shared.js';
import { enhanceSelect } from './custom-select.js';

/**
 * @typedef {import('./custom-select.js').SelectDeps} SelectDeps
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
 * @param {SelectDeps} [deps]
 * @returns {{ root: HTMLElement, select: HTMLSelectElement }}
 */
export function createSelect(options, deps = {}) {
  const d = getDocument(deps);
  const id = options.id || nextId('c-select');
  const root = d.createElement('div');
  root.className = 'c-select' + (options.inline ? ' c-select--inline' : '');

  /** @type {HTMLLabelElement | null} */
  let label = null;
  if (options.label || options.labelKey) {
    label = d.createElement('label');
    label.className = 'c-select__label';
    // `for` is set to the trigger below, once the listbox exists; the id is
    // here so the trigger can also be named by `aria-labelledby`.
    label.id = `${id}-label`;
    setLabel(label, { text: options.label, textKey: options.labelKey }, deps);
    root.appendChild(label);
  }

  const select = d.createElement('select');
  select.className = 'c-select__control';
  select.id = id;
  if (options.disabled) select.disabled = true;
  if (options.width) select.style.width = options.width;
  if (label && options.labelKey) {
    // The hidden select keeps a name of its own: the visible label points at the
    // trigger now, and Chrome's "No label associated with a form field" audit
    // reads the DOM, not the accessibility tree.
    select.setAttribute('data-i18n-aria-label', options.labelKey);
    select.setAttribute('aria-label', translate(deps, options.labelKey, options.label || ''));
  } else if (label && options.label) {
    select.setAttribute('aria-label', options.label);
  } else if (options.ariaLabelKey) {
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
  // The wrapper stays `.c-select`; `enhanceSelect` adds `.custom-select`
  // inside it, after copying an inline width onto the new wrapper.
  const trigger = enhanceSelect(select, deps);
  if (trigger) {
    trigger.id = `${id}-trigger`;
    if (label) {
      // The label names and activates the visible control (the trigger), never
      // the hidden select: `for` → trigger keeps the native label click and
      // Chrome's "a <label> isn't associated with a form field" audit clean.
      label.htmlFor = trigger.id;
      trigger.setAttribute('aria-labelledby', label.id);
    }
  }
  return { root, select };
}
