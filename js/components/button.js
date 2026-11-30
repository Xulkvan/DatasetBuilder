// @ts-check
/**
 * `c-button` — the single text/action button.
 *
 * Tiers follow DESIGN.md §7: primary (accent fill, 98% press), secondary
 * (accent outline), ghost (neutral outline), danger. Hover is a tint; only the
 * primary presses with scale, and only for `--dur-instant`.
 *
 * @example
 * createButton({ labelKey: 'toolbar.export', variant: 'ghost', icon: 'i-download', onClick });
 */
import { classes, getDocument, icon, setAriaLabel, setLabel, setTooltip, translate } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} ButtonOptions
 * @property {string} [label] visible text (already translated)
 * @property {string} [labelKey] i18n key for the visible text
 * @property {string} [icon] sprite id rendered before the label
 * @property {14 | 16 | 20 | 24} [iconSize]
 * @property {'primary' | 'secondary' | 'ghost' | 'danger'} [variant] default `secondary`
 * @property {'sm' | 'md' | 'lg'} [size] default `md` (32px)
 * @property {boolean} [block] full width
 * @property {boolean} [pressed] initial toggle state (`aria-pressed`)
 * @property {boolean} [disabled]
 * @property {string} [kbd] shortcut hint rendered in a `<kbd>`
 * @property {'button' | 'submit' | 'reset'} [type]
 * @property {string} [ariaLabel]
 * @property {string} [ariaLabelKey]
 * @property {string} [tooltip]
 * @property {string} [tooltipKey]
 * @property {boolean} [hasPopup]
 * @property {boolean} [expanded]
 * @property {(event: MouseEvent) => void} [onClick]
 */

/**
 * @param {ButtonOptions} options
 * @param {Deps} [deps]
 * @returns {HTMLButtonElement}
 */
export function createButton(options, deps = {}) {
  const d = getDocument(deps);
  const variant = options.variant || 'secondary';
  const size = options.size || 'md';
  const btn = d.createElement('button');
  btn.type = options.type || 'button';
  btn.className = classes('c-button', [
    `c-button--${variant}`,
    `c-button--${size}`,
    options.block && 'c-button--block',
    options.pressed && 'is-active',
  ]);

  if (options.icon) btn.appendChild(icon(deps, options.icon, options.iconSize || 16));
  // The label lives in its own span: `setLabel` assigns `textContent`, which
  // would otherwise wipe the icon and the shortcut hint.
  if (options.label || options.labelKey) {
    const label = d.createElement('span');
    label.className = 'c-button__label';
    setLabel(label, { text: options.label, textKey: options.labelKey }, deps);
    btn.appendChild(label);
  }
  if (options.kbd) {
    const kbd = d.createElement('kbd');
    kbd.className = 'c-button__kbd';
    kbd.textContent = options.kbd;
    btn.appendChild(kbd);
  }

  if (options.pressed != null) btn.setAttribute('aria-pressed', String(options.pressed));
  if (options.disabled) btn.disabled = true;
  if (options.hasPopup) btn.setAttribute('aria-haspopup', 'menu');
  if (options.expanded != null) btn.setAttribute('aria-expanded', String(options.expanded));
  setAriaLabel(btn, options, deps);
  setTooltip(btn, options);

  // An icon-only button must never ship unnamed. Visible text is the name.
  if (!btn.getAttribute('aria-label') && !btn.textContent?.trim()) {
    const fallback = translate(deps, options.tooltipKey, options.tooltip || '');
    if (fallback) btn.setAttribute('aria-label', fallback);
  }
  if (!btn.getAttribute('aria-label') && !btn.textContent?.trim()) {
    throw new Error('createButton: a button needs visible text or an aria-label');
  }

  if (options.onClick) btn.addEventListener('click', options.onClick);
  return btn;
}

/**
 * Set the toggle state without losing the pressed semantics.
 * @param {HTMLButtonElement} btn
 * @param {boolean} pressed
 */
export function setPressed(btn, pressed) {
  btn.classList.toggle('is-active', pressed);
  btn.setAttribute('aria-pressed', String(pressed));
}

/**
 * Busy state: disables the control and keeps its width (DESIGN.md §7).
 * @param {HTMLButtonElement} btn
 * @param {boolean} busy
 */
export function setBusy(btn, busy) {
  btn.classList.toggle('is-busy', busy);
  btn.setAttribute('aria-busy', String(busy));
  btn.disabled = busy;
}
