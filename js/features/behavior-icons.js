// @ts-check
/**
 * Behaviour is a picture plus a name, never a colour (W3.3, items 15 and 16).
 *
 * The canvas badge and the sidebar row indicator used to be colour dots
 * (green "eat", blue "walk", …), which forced the user to remember a legend and
 * failed in dark mode. Here one behaviour maps to one Lucide symbol from the
 * `index.html` sprite (`#i-behavior-*`), and the translated name lives in the
 * tooltip and the accessible name.
 *
 * The module owns no state and no globals. `syncBehaviorIndicator` is the only
 * DOM helper: it keeps one `.img-beh-icon` in a sidebar row in sync with the
 * image's behaviour list without rebuilding the row.
 */

/** @typedef {(key: string) => string} Translate */

/** Lucide icon behind each behaviour key (`docs/design/icons.md`). */
const ICON_NAME = /** @type {Readonly<Record<string, string>>} */ ({
  eat: 'eat',
  walk: 'walk',
  lie: 'lie',
  drink: 'drink',
  stand: 'stand',
  active: 'active',
});

/**
 * The `<use href>` for a behaviour, or `null` when the value is unknown.
 * @param {string | null | undefined} behavior
 * @returns {string | null}
 */
export function behaviorIconId(behavior) {
  if (!behavior) return null;
  const name = ICON_NAME[behavior];
  return name ? `#i-behavior-${name}` : null;
}

/**
 * Every distinct behaviour translated and joined for a tooltip. The order is
 * the order the boxes were annotated in, so the first name matches the icon.
 * @param {ReadonlyArray<string> | null | undefined} behaviors
 * @param {Translate} t
 * @returns {string}
 */
export function behaviorNames(behaviors, t) {
  if (!Array.isArray(behaviors)) return '';
  const seen = new Set();
  const names = [];
  for (const behavior of behaviors) {
    if (!behavior || seen.has(behavior)) continue;
    seen.add(behavior);
    names.push(t(`behavior.${behavior}`));
  }
  return names.join(', ');
}

/**
 * Replace a node's content with the behaviour symbol. Decorative: the caller
 * owns the tooltip and the accessible name.
 * @param {Element | null} el
 * @param {string | null | undefined} behavior
 * @returns {void}
 */
export function setBehaviorIcon(el, behavior) {
  if (!el) return;
  const href = behaviorIconId(behavior);
  if (!href) {
    el.textContent = '';
    return;
  }
  // Static markup: the only variable is a symbol id from the fixed map above.
  el.innerHTML = `<svg class="c-icon c-icon--14" aria-hidden="true"><use href="${href}"/></svg>`;
}

/**
 * One `.img-beh-icon` per sidebar row: first behaviour's icon, every behaviour
 * in the tooltip and the accessible name. Reuses the node it finds so a row
 * update does not flash.
 * @param {HTMLElement} row
 * @param {ReadonlyArray<string> | null | undefined} behaviors
 * @param {Translate} t
 * @returns {void}
 */
export function syncBehaviorIndicator(row, behaviors, t) {
  const list = Array.isArray(behaviors) ? behaviors.filter((b) => !!b) : [];
  const existing = /** @type {HTMLElement | null} */ (row.querySelector('.img-beh-icon'));
  if (!list.length) {
    if (existing) existing.remove();
    return;
  }
  let el = existing;
  if (!el) {
    el = document.createElement('span');
    el.className = 'img-beh-icon';
  }
  const first = list[0];
  setBehaviorIcon(el, first);
  const names = behaviorNames(list, t);
  el.setAttribute('aria-label', names);
  el.dataset.tooltip = names;
  const nameEl = row.querySelector('.img-name');
  if (nameEl && el.nextSibling !== nameEl) row.insertBefore(el, nameEl);
  else if (!nameEl && el.parentNode !== row) row.appendChild(el);
}
