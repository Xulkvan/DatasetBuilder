// @ts-check
/**
 * `c-field` — label + control + hint/error, 32px tall by default.
 *
 * The label is a real `<label for>`; the hint is `aria-describedby`; the error
 * is announced through `role="alert"` and never colour alone (DESIGN.md §7).
 *
 * Controls: `input` (default), `textarea`, `checkbox`, `radio`. The choice
 * variants wrap the control in a single `<label>` so the text is both the
 * visible and the accessible name (no dead zone between box and text), and
 * draw a 16px box with a 24px hit area.
 *
 * @example
 * const { root, input } = createField({ labelKey: 'attr.animalId', type: 'number', min: 1 });
 * const choice = createField({ control: 'radio', name: 'split', value: '70,20,10', labelKey: 'export.split.70.title' });
 */
import { classes, getDocument, nextId, setLabel, translate } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {'text' | 'number' | 'search' | 'password' | 'email' | 'url' | 'tel' | 'file'} FieldType
 * @typedef {'input' | 'textarea' | 'checkbox' | 'radio'} FieldControl
 * @typedef {Object} FieldOptions
 * @property {string} [id]
 * @property {FieldType} [type]
 * @property {FieldControl} [control] default `input`
 * @property {string} [name]
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {string} [description] second line for a choice
 * @property {string} [descriptionKey]
 * @property {string} [value]
 * @property {boolean} [checked]
 * @property {number} [rows] textarea rows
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
 * @returns {{ root: HTMLDivElement, input: HTMLInputElement | HTMLTextAreaElement }}
 */
export function createField(options, deps = {}) {
  const d = getDocument(deps);
  const id = options.id || nextId('c-field');
  const control = options.control || 'input';
  const isChoice = control === 'checkbox' || control === 'radio';
  const root = d.createElement('div');
  root.className = classes('c-field', [
    options.inline && 'c-field--inline',
    isChoice && 'c-field--choice',
  ]);

  /** @type {HTMLLabelElement | null} */
  let label = null;
  if (!isChoice && (options.label || options.labelKey)) {
    label = d.createElement('label');
    label.className = 'c-field__label';
    label.htmlFor = id;
    setLabel(label, { text: options.label, textKey: options.labelKey }, deps);
    root.appendChild(label);
  }

  /** @type {HTMLInputElement | HTMLTextAreaElement} */
  let input;
  if (control === 'textarea') {
    const textarea = d.createElement('textarea');
    textarea.className = 'c-field__input c-field__textarea';
    if (options.rows != null) textarea.rows = options.rows;
    if (options.placeholderKey) {
      textarea.setAttribute('data-i18n-placeholder', options.placeholderKey);
      textarea.placeholder = translate(deps, options.placeholderKey, options.placeholder || '');
    } else if (options.placeholder) {
      textarea.placeholder = options.placeholder;
    }
    input = textarea;
  } else {
    const el = d.createElement('input');
    el.className = isChoice ? 'c-choice__input' : 'c-field__input';
    el.type = control === 'checkbox' || control === 'radio' ? control : options.type || 'text';
    if (options.name) el.name = options.name;
    if (options.value != null) el.value = options.value;
    if (options.checked != null) el.checked = options.checked;
    if (options.min != null) el.min = options.min;
    if (options.max != null) el.max = options.max;
    if (options.step != null) el.step = options.step;
    if (options.inputMode) el.inputMode = options.inputMode;
    if (options.autocomplete) {
      el.autocomplete = /** @type {AutoFill} */ (options.autocomplete);
    }
    if (options.placeholderKey) {
      el.setAttribute('data-i18n-placeholder', options.placeholderKey);
      el.placeholder = translate(deps, options.placeholderKey, options.placeholder || '');
    } else if (options.placeholder) {
      el.placeholder = options.placeholder;
    }
    input = el;
  }

  input.id = id;
  if (options.disabled) input.disabled = true;

  if (isChoice) {
    const choice = d.createElement('label');
    choice.className = 'c-choice';
    choice.htmlFor = id;
    const text = d.createElement('span');
    text.className = 'c-choice__text';
    const title = d.createElement('span');
    title.className = 'c-choice__label';
    setLabel(title, { text: options.label, textKey: options.labelKey }, deps);
    text.appendChild(title);
    if (options.description || options.descriptionKey) {
      const description = d.createElement('span');
      description.className = 'c-choice__description';
      setLabel(description, { text: options.description, textKey: options.descriptionKey }, deps);
      text.appendChild(description);
    }
    choice.append(input, text);
    root.appendChild(choice);
  } else {
    if (options.width) input.style.width = options.width;
    if (!label && (options.ariaLabel || options.ariaLabelKey)) {
      input.setAttribute(
        'aria-label',
        translate(deps, options.ariaLabelKey, options.ariaLabel || ''),
      );
    }
    root.appendChild(input);
  }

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
