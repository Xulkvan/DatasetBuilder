// @ts-check
/**
 * `c-switch` — 32×18 track with a spring thumb, backed by a checkbox with
 * `role="switch"` so the platform keeps the semantics.
 *
 * @example
 * const { root, input } = createSwitch({ labelKey: 'settings.hideHints', checked: true, onChange });
 */
import { getDocument, nextId, setLabel } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} SwitchOptions
 * @property {string} [id]
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {string} [description]
 * @property {string} [descriptionKey]
 * @property {boolean} [checked]
 * @property {boolean} [disabled]
 * @property {(checked: boolean, event: Event) => void} [onChange]
 */

/**
 * @param {SwitchOptions} options
 * @param {Deps} [deps]
 * @returns {{ root: HTMLLabelElement, input: HTMLInputElement }}
 */
export function createSwitch(options, deps = {}) {
  const d = getDocument(deps);
  const id = options.id || nextId('c-switch');
  const root = d.createElement('label');
  root.className = 'c-switch';
  root.htmlFor = id;

  const input = d.createElement('input');
  input.type = 'checkbox';
  input.id = id;
  input.className = 'c-switch__input';
  input.setAttribute('role', 'switch');
  input.checked = Boolean(options.checked);
  input.disabled = Boolean(options.disabled);
  if (options.onChange) {
    input.addEventListener('change', (e) => options.onChange?.(input.checked, e));
  }

  const track = d.createElement('span');
  track.className = 'c-switch__track';
  track.setAttribute('aria-hidden', 'true');
  const thumb = d.createElement('span');
  thumb.className = 'c-switch__thumb';
  track.appendChild(thumb);

  const text = d.createElement('span');
  text.className = 'c-switch__text';
  const label = d.createElement('span');
  label.className = 'c-switch__label';
  setLabel(label, { text: options.label, textKey: options.labelKey }, deps);
  text.appendChild(label);
  if (options.description || options.descriptionKey) {
    const desc = d.createElement('span');
    desc.className = 'c-switch__description';
    setLabel(desc, { text: options.description, textKey: options.descriptionKey }, deps);
    text.appendChild(desc);
  }

  root.append(input, track, text);
  return { root, input };
}
