// @ts-check
/**
 * Sprite icons for controls that used to carry a text glyph (W7).
 *
 * `▶`, `◀`, `II`, `↻` and `×` were icons written as characters: they ignore the
 * icon grid, inherit the font's optical size, and are announced as text. This
 * module is the one place that turns a control into a sprite reference
 * (`docs/design/icons.md`); the symbols live in the `index.html` sprite.
 *
 * Markup is a static string with no interpolated data, so `innerHTML` cannot
 * carry user input here — the only variable is the symbol name from the caller.
 */

/**
 * @param {string} name sprite id without the `i-` prefix
 * @param {string} cls
 * @returns {string}
 */
function markup(name, cls) {
  return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

/**
 * Replace a control's content with a sprite icon. Decorative only: the control
 * must already have an accessible name.
 * @param {Element | null} el
 * @param {string} name
 * @param {string} [cls]
 */
export function setIcon(el, name, cls = 'icon-14') {
  if (!el) return;
  el.innerHTML = markup(name, cls);
}

/**
 * Replace the content and set the accessible name plus tooltip text.
 * @param {Element | null} el
 * @param {string} name
 * @param {string} label already translated
 * @param {string} [cls]
 */
export function setIconWithLabel(el, name, label, cls = 'icon-14') {
  if (!el) return;
  el.innerHTML = markup(name, cls);
  el.setAttribute('aria-label', label);
  if (el instanceof HTMLElement) el.dataset.tooltip = label;
}

/**
 * Media play/pause toggle. The icon and the accessible name must change
 * together, and the `data-i18n-aria-label` key must follow the state so a later
 * language pass does not reset the name to the wrong verb.
 * @param {Element | null} el
 * @param {'play' | 'pause'} state
 * @param {(key: string) => string} t
 */
export function setMediaIcon(el, state, t) {
  if (!el) return;
  el.innerHTML = markup(state, 'vp-icon');
  el.setAttribute('aria-label', t(`video.${state}`));
  if (el instanceof HTMLElement) el.dataset.i18nAriaLabel = `video.${state}`;
}
