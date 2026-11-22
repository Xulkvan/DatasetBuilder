// @ts-check
/**
 * Shared helpers for the `c-*` component kit.
 *
 * Dependencies are always explicit: a factory receives a `deps` object, never
 * reads new globals. The only defaults are `document` and the identity
 * translator, both of which are legal because they exist in every browser and
 * keep the factories usable from tests.
 *
 * @typedef {Object} Deps
 * @property {(key: string, vars?: Record<string, string | number>) => string} [t]
 * @property {Document} [document]
 */

/** @param {Deps} [deps] @returns {Document} */
export function getDocument(deps = {}) {
  return deps.document || document;
}

/**
 * Translate a key, or fall back to the key itself so a missing locale shows
 * up in the UI instead of throwing.
 * @param {Deps} deps
 * @param {string | undefined} key
 * @param {string} [fallback]
 * @returns {string}
 */
export function translate(deps, key, fallback = '') {
  if (!key) return fallback;
  if (typeof deps.t === 'function') {
    try {
      const value = deps.t(key);
      if (value) return value;
    } catch (e) {
      // fall through to the fallback
    }
  }
  return fallback || key;
}

/**
 * Write a visible label, keeping the i18n attribute so `applyI18nToDOM()` can
 * refresh it on a locale switch.
 * @param {HTMLElement} el
 * @param {{ text?: string | undefined, textKey?: string | undefined }} source
 * @param {Deps} deps
 */
export function setLabel(el, source, deps) {
  if (source.textKey) {
    el.setAttribute('data-i18n', source.textKey);
    el.textContent = translate(deps, source.textKey, source.text || '');
  } else if (source.text != null) {
    el.textContent = source.text;
  }
}

/**
 * Attach a tooltip through the legacy layer in `js/ui.js` (it renders
 * `#global-tooltip` from `data-tooltip`). Never uses `title`.
 * @param {HTMLElement} el
 * @param {{ tooltip?: string | undefined, tooltipKey?: string | undefined }} source
 */
export function setTooltip(el, source) {
  if (source.tooltipKey) {
    el.setAttribute('data-i18n-tooltip', source.tooltipKey);
    el.setAttribute('data-tooltip', source.tooltip || source.tooltipKey);
  } else if (source.tooltip) {
    el.setAttribute('data-tooltip', source.tooltip);
  }
}

/**
 * Accessible name for a control. Visible text must stay part of the name
 * (label-content-name-mismatch), so a caller that has visible text should pass
 * the same string here rather than a different one.
 * @param {HTMLElement} el
 * @param {{ ariaLabel?: string | undefined, ariaLabelKey?: string | undefined }} source
 * @param {Deps} deps
 */
export function setAriaLabel(el, source, deps) {
  if (source.ariaLabelKey) {
    el.setAttribute('data-i18n-aria-label', source.ariaLabelKey);
    el.setAttribute('aria-label', translate(deps, source.ariaLabelKey, source.ariaLabel || ''));
  } else if (source.ariaLabel) {
    el.setAttribute('aria-label', source.ariaLabel);
  }
}

/**
 * Sprite icon. Decorative by contract: the control carries the name.
 * @param {Deps} deps
 * @param {string} name sprite id, e.g. `i-save`
 * @param {14 | 16 | 20 | 24 | 40} [size]
 * @returns {SVGSVGElement}
 */
export function icon(deps, name, size = 16) {
  const d = getDocument(deps);
  const svg = d.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `c-icon c-icon--${size}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = d.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${name}`);
  svg.appendChild(use);
  return svg;
}

let _seq = 0;
/**
 * Monotonic id for elements that need a label/`for` pair.
 * @param {string} prefix
 * @returns {string}
 */
export function nextId(prefix) {
  _seq += 1;
  return `${prefix}-${_seq}`;
}

/**
 * @param {string} base
 * @param {Array<string | false | null | undefined>} modifiers
 * @returns {string}
 */
export function classes(base, modifiers) {
  return [base, ...modifiers.filter(Boolean)].join(' ');
}
