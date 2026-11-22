// @ts-check
/**
 * `c-field` — label + control + hint/error, 32px tall by default.
 *
 * The label is a real `<label for>`; the hint is `aria-describedby`; the error
 * is announced through `role="alert"` and never colour alone (DESIGN.md §7).
 *
 * @example
 * const { root, input } = createField({ labelKey: 'attr.animalId', type: 'number', min: 1 });
 */
import { classes, getDocument, nextId, setLabel, translate } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} FieldOptions
 * @property {string} [id]
 * @property {'text' | 'number' | 'search' | 'password' | 'email' | 'url' | 'tel'} [type]
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {string} [value]
 * @property {string} [placeholder]
 * @property {string} [placeholderKey]
 * @property {string} [hint]
 * @property {string} [hintKey]
 * @property {string} [error]
 * @property {string} [errorKey]
 * @property {string} [ariaLabel]
 * @property {string} [ariaLabelKey]
 * @property {string} [min]
 * @property {string} [max]
 * @property {string} [step]
 * @property {string} [inputMode]
 * @property {string} [autocomplete]
 * @property {boolean} [disabled]
 * @property {boolean} [inline] label sits on the same line (attribute bar)
 * @property {string} [width] CSS length for the control, e.g. `140px`
 * @property {(value: string, event: Event) => void} [onInput]
 * @property {(value: string, event: Event) => void} [onChange]
 */

/**
 * @param {FieldOptions} options
 * @param {Deps} [deps]
 * @returns {{ root: HTMLDivElement, input: HTMLInputElement }}
 */
export function createField(options, deps = {}) {
  const d = getDocument(deps);
  const id = options.id || nextId('c-field');
  const root = d.createElement('div');
  root.className = classes('c-field', [options.inline && 'c-field--inline']);

  /** @type {HTMLLabelElement | null} */
  let label = null;
  if (options.label || options.labelKey) {
    label = d.createElement('label');
    label.className = 'c-field__label';
    label.htmlFor = id;
    setLabel(label, { text: options.label, textKey: options.labelKey }, deps);
    root.appendChild(label);
  }

  const input = d.createElement('input');
  input.className = 'c-field__input';
  input.id = id;
  input.type = options.type || 'text';
  if (options.value != null) input.value = options.value;
  if (options.min != null) input.min = options.min;
  if (options.max != null) input.max = options.max;
  if (options.step != null) input.step = options.step;
  if (options.inputMode) input.inputMode = options.inputMode;
  if (options.autocomplete) {
    input.autocomplete = /** @type {AutoFill} */ (options.autocomplete);
  }
  if (options.disabled) input.disabled = true;
  if (options.width) input.style.width = options.width;
  if (!label && (options.ariaLabel || options.ariaLabelKey)) {
    input.setAttribute(
      'aria-label',
      translate(deps, options.ariaLabelKey, options.ariaLabel || ''),
    );
  }
  if (options.placeholderKey) {
    input.setAttribute('data-i18n-placeholder', options.placeholderKey);
    input.placeholder = translate(deps, options.placeholderKey, options.placeholder || '');
  } else if (options.placeholder) {
    input.placeholder = options.placeholder;
  }
  root.appendChild(input);

  const hintId = `${id}-hint`;
  const hint = d.createElement('span');
  hint.className = 'c-field__hint';
  hint.id = hintId;
  hint.hidden = true;
  root.appendChild(hint);

  const error = d.createElement('span');
  error.className = 'c-field__error';
  error.setAttribute('role', 'alert');
  error.hidden = true;
  root.appendChild(error);

  const setHint = (/** @type {string} */ text) => {
    hint.textContent = text;
    hint.hidden = !text;
    if (text) input.setAttribute('aria-describedby', hintId);
    else input.removeAttribute('aria-describedby');
  };
  const setError = (/** @type {string} */ text) => {
    error.textContent = text;
    error.hidden = !text;
    root.classList.toggle('is-invalid', Boolean(text));
    input.setAttribute('aria-invalid', String(Boolean(text)));
    if (text) input.setAttribute('aria-describedby', error.id);
    else if (!hint.hidden) input.setAttribute('aria-describedby', hintId);
    else input.removeAttribute('aria-describedby');
  };
  error.id = `${id}-error`;

  if (options.hintKey) setHint(translate(deps, options.hintKey, options.hint || ''));
  else if (options.hint) setHint(options.hint);
  if (options.errorKey) setError(translate(deps, options.errorKey, options.error || ''));
  else if (options.error) setError(options.error);

  if (options.onInput) input.addEventListener('input', (e) => options.onInput?.(input.value, e));
  if (options.onChange) input.addEventListener('change', (e) => options.onChange?.(input.value, e));

  return { root, input };
}
