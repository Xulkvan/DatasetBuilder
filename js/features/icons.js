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
 * Name, tooltip and their i18n keys belong to the same state. `js/ui.js` reads
 * `data-tooltip`; a language pass rewrites it from `data-i18n-tooltip`, so both
 * must describe the current action or the tooltip drifts one verb behind.
 * @param {Element} el
 * @param {string} label already translated
 * @param {string} [key] i18n key for the label, when the caller has one
 */
function applyLabel(el, label, key) {
  el.setAttribute('aria-label', label);
  el.setAttribute('data-tooltip', label);
  if (!key) return;
  el.setAttribute('data-i18n-aria-label', key);
  el.setAttribute('data-i18n-tooltip', key);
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
  applyLabel(el, label);
}

/**
 * Media play/pause toggle. The icon, the accessible name, the tooltip and the
 * i18n keys must change together, so the next language pass keeps the right
 * verb.
 * @param {Element | null} el
 * @param {'play' | 'pause'} state
 * @param {(key: string) => string} t
 */
export function setMediaIcon(el, state, t) {
  if (!el) return;
  const key = `video.${state}`;
  el.innerHTML = markup(state, 'vp-icon');
  applyLabel(el, t(key), key);
}
