// @ts-check
/**
 * `.custom-select` — the app's one custom listbox.
 *
 * Moved from `js/main.js::upgradeSelect` in 16.0.0 S4/W5 (owner decision D2):
 * the inspector, the settings download row and the training row must all show
 * the same rounded glass menu instead of the platform popup for some controls
 * and the OS menu for others. The classes (`.custom-select`,
 * `.custom-select-trigger`, `.custom-select-menu`, `.custom-select-option`) and
 * their block in `style.css` are unchanged, so the inspector looks the same.
 *
 * Two entry points, one implementation:
 * - `js/main.js::upgradeSelect` delegates here with no `deps`; the haptic and
 *   the popover stack then come from the globals the monolith publishes, so the
 *   legacy selects keep working without a second code path.
 * - `createSelect()` passes explicit `deps` and owns the accessible name.
 *
 * Contract: the `<select>` stays in the DOM (`.value`, `change` events and
 * `.options` keep working) and is hidden by `.custom-select > select`; the
 * trigger is a real `<button role="combobox">` named by the select's own
 * `aria-label`, else by its associated `<label>` (live across a locale switch),
 * else by `common.select`; the menu is a portaled `role="listbox"` driven by
 * `aria-activedescendant`, so focus never leaves the trigger and there is still
 * only one focus trap in the app (AGENTS.md §4).
 */
import { getDocument, translate } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps & {
 *   haptic?: (kind: string) => void,
 *   closeAllPopovers?: (exceptEl?: Element | null) => void,
 * }} SelectDeps
 */

/**
 * The entry points the legacy monolith publishes for its own selects.
 * @typedef {Window & typeof globalThis & {
 *   haptic?: (kind: string) => void,
 *   closeAllPopovers?: (exceptEl?: Element | null) => void,
 * }} LegacyWindow
 */
const legacy = /** @type {LegacyWindow} */ (window);

/**
 * @typedef {HTMLDivElement & { __close?: () => void }} ClosableWrapper
 */

/**
 * Skin a `<select>` as the shared listbox.
 * @param {HTMLSelectElement | null | undefined} selectEl
 * @param {SelectDeps} [deps]
 * @returns {HTMLButtonElement | null} the trigger, or `null` when the select
 *   was already upgraded (the `dataset.customized` guard is authoritative) or
 *   is a native multi-select (see below)
 */
export function enhanceSelect(selectEl, deps = {}) {
  if (!selectEl || selectEl.dataset.customized === '1') return null;
  // P2-104: `#assignUserMulti` is a `multiple` select whose whole point is
  // Ctrl/Cmd+click ("Assign equally" takes several extra users). The listbox
  // below commits exactly one option (`select.value = opt.value`), so the row
  // is left as the native multi-select, which already has its base styling.
  if (selectEl.multiple) return null;
  if (selectEl.closest('.custom-select')) return null;
  const parent = selectEl.parentNode;
  if (!parent) return null;
  // One binding for the closures below: a captured parameter does not keep its
  // narrowing, and every handler reads `.options` / `.value` late.
  const select = selectEl;
  const d = getDocument(deps);
  /** @param {string} kind */
  const haptic = (kind) => { (deps.haptic || legacy.haptic)?.(kind); };
  /** @param {Element | null} exceptEl */
  const closeAllPopovers = (exceptEl) => {
    (deps.closeAllPopovers || legacy.closeAllPopovers)?.(exceptEl);
  };
  select.dataset.customized = '1';

  const wrap = d.createElement('div');
  wrap.className = 'custom-select';
  if (select.style.flex) wrap.style.flex = select.style.flex;
  if (select.style.width) wrap.style.width = select.style.width;
  if (select.style.minWidth) wrap.style.minWidth = select.style.minWidth;
  if (select.style.maxWidth) wrap.style.maxWidth = select.style.maxWidth;

  parent.insertBefore(wrap, select);
  wrap.appendChild(select);

  select.setAttribute('aria-hidden', 'true');
  select.setAttribute('tabindex', '-1');

  const menuId = 'custom-select-menu-' + Math.random().toString(36).slice(2, 9);
  // Accessible name of the trigger, highest priority first:
  //   1. an explicit `aria-label` on the `<select>` never had a better source;
  //   2. the label(s) HTML associates with the select (`<label for>` / nesting),
  //      which keeps the text live through `applyI18nToDOM()` on a locale switch;
  //   3. the generic `common.select` fallback for a select nobody named.
  const explicitName = select.getAttribute('aria-label');
  /** @type {HTMLLabelElement | null} */
  const nameLabel = explicitName
    ? null
    : Array.from(select.labels).find((el) => (el.textContent || '').trim() !== '') || null;

  const trigger = d.createElement('button');
  trigger.type = 'button';
  trigger.className = 'custom-select-trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', menuId);
  if (explicitName) {
    trigger.setAttribute('aria-label', explicitName);
  } else if (nameLabel) {
    if (!nameLabel.id) nameLabel.id = 'custom-select-label-' + Math.random().toString(36).slice(2, 9);
    trigger.setAttribute('aria-labelledby', nameLabel.id);
  } else {
    trigger.setAttribute('aria-label', translate(deps, 'common.select', 'Select'));
  }

  const triggerText = d.createElement('span');
  triggerText.className = 'custom-select-text';
  triggerText.id = menuId + '-value';
  trigger.appendChild(triggerText);

  const chev = d.createElement('span');
  chev.className = 'custom-select-chevron';
  chev.setAttribute('aria-hidden', 'true');
  chev.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
  trigger.appendChild(chev);
  wrap.appendChild(trigger);

  const menu = d.createElement('div');
  menu.className = 'custom-select-menu';
  menu.id = menuId;
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-labelledby', triggerText.id);
  menu.setAttribute('tabindex', '-1');
  // P2-100: `aria-controls` points at `menuId` from the moment the trigger
  // exists, so the id has to resolve before the first open. The menu is
  // `display: none` until `.open` (the block also ports it to <body>), so it is
  // mounted once here instead of on the first click.
  d.body.appendChild(menu);

  let activeIdx = -1;

  function rebuildMenu() {
    menu.innerHTML = '';
    Array.from(select.options).forEach((opt, idx) => {
      const item = d.createElement('div');
      item.className = 'custom-select-option';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', opt.value === select.value ? 'true' : 'false');
      item.setAttribute('aria-disabled', opt.disabled ? 'true' : 'false');
      item.dataset.value = opt.value;
      item.dataset.idx = String(idx);
      item.id = menuId + '-opt-' + idx;
      const check = d.createElement('span');
      check.className = 'custom-select-check';
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      item.appendChild(check);
      const label = d.createElement('span');
      label.textContent = opt.textContent;
      item.appendChild(label);
      if (opt.value === select.value) item.classList.add('selected');
      if (opt.disabled) item.classList.add('disabled');
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        if (opt.disabled) return;
        select.value = opt.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        close(); haptic('selection'); trigger.focus();
      });
      menu.appendChild(item);
    });
  }
  function updateTriggerLabel() {
    const cur = Array.from(select.options).find(o => o.value === select.value);
    triggerText.textContent = cur ? cur.textContent : '';
    menu.querySelectorAll('.custom-select-option').forEach((el) => {
      const isSel = /** @type {HTMLElement} */ (el).dataset.value === select.value;
      el.classList.toggle('selected', isSel);
      el.setAttribute('aria-selected', isSel ? 'true' : 'false');
    });
  }
  function positionMenu() {
    const r = trigger.getBoundingClientRect();
    menu.style.width = 'max-content'; menu.style.maxWidth = 'none';
    const naturalWidth = menu.scrollWidth;
    const roomRight = window.innerWidth - r.left - 12;
    const roomLeft = r.left + r.width - 12;
    let w = Math.max(r.width, Math.min(naturalWidth, 360, Math.max(roomRight, roomLeft)));
    let left = r.left;
    if (left + w > window.innerWidth - 8) left = Math.max(8, r.left + r.width - w);
    menu.style.left = left + 'px';
    menu.style.width = w + 'px';
    menu.style.top = (r.bottom + 6) + 'px';
    const menuH = menu.scrollHeight;
    const spaceBelow = window.innerHeight - r.bottom - 12;
    if (menuH > spaceBelow && r.top > menuH + 12) menu.style.top = (r.top - menuH - 6) + 'px';
  }
  function open() {
    closeAllPopovers(wrap);
    if (menu.parentNode !== d.body) d.body.appendChild(menu);
    wrap.classList.add('open');
    menu.style.display = 'block';
    trigger.setAttribute('aria-expanded', 'true');
    positionMenu();
    const curIdx = Array.from(select.options).findIndex(o => o.value === select.value);
    activeIdx = curIdx >= 0 ? curIdx : 0;
    _updateActiveDescendant();
    haptic('selection');
  }
  function close() {
    wrap.classList.remove('open');
    menu.style.display = '';
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
    activeIdx = -1;
  }
  function _updateActiveDescendant() {
    /** @type {HTMLElement[]} */
    const items = Array.from(menu.querySelectorAll('.custom-select-option'));
    items.forEach((el, i) => {
      el.classList.toggle('active', i === activeIdx);
    });
    const activeEl = items[activeIdx];
    if (activeEl) {
      trigger.setAttribute('aria-activedescendant', activeEl.id);
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }
  function _selectActive() {
    const opts = Array.from(select.options);
    if (activeIdx < 0 || activeIdx >= opts.length) return false;
    const opt = opts[activeIdx];
    if (!opt || opt.disabled) return false;
    select.value = opt.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    close(); haptic('selection'); trigger.focus();
    return true;
  }
  /** @type {ClosableWrapper} */ (wrap).__close = close;
  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    /** @type {NodeListOf<ClosableWrapper>} */
    const others = d.querySelectorAll('.custom-select.open');
    others.forEach((w) => {
      if (w !== wrap && w.__close) w.__close();
    });
    if (wrap.classList.contains('open')) {
      // `js/features/w2a/keyboard-guard.js` stops Enter/Space at the document
      // and hands the key back to the native activation, so a keyboard commit
      // arrives here as a click with `detail === 0` instead of a keydown.
      if (e.detail === 0) { if (!_selectActive()) close(); return; }
      close();
    } else open();
  });
  trigger.addEventListener('keydown', (e) => {
    const isOpen = wrap.classList.contains('open');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!isOpen) { open(); return; }
      if (e.key === 'Enter' || e.key === ' ') { _selectActive(); return; }
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      const opts = Array.from(select.options);
      let n = activeIdx;
      for (let i = 0; i < opts.length; i++) {
        n = (n + dir + opts.length) % opts.length;
        const candidate = opts[n];
        if (candidate && !candidate.disabled) break;
      }
      activeIdx = n; _updateActiveDescendant();
    } else if (e.key === 'Escape' && isOpen) {
      // The open listbox owns Escape. Without the stop the dialog-level
      // handler in `js/keyboard.js` closes the whole modal on the same key.
      e.preventDefault(); e.stopPropagation(); close(); trigger.focus();
    } else if (e.key === 'Home' && isOpen) {
      e.preventDefault(); activeIdx = 0; _updateActiveDescendant();
    } else if (e.key === 'End' && isOpen) {
      e.preventDefault(); activeIdx = select.options.length - 1; _updateActiveDescendant();
    } else if (e.key === 'Tab' && isOpen) {
      close();
    }
  });
  d.addEventListener('click', (e) => {
    const target = /** @type {Node | null} */ (e.target);
    if (target && !wrap.contains(target) && !menu.contains(target)) close();
  });
  window.addEventListener('resize', () => { if (wrap.classList.contains('open')) positionMenu(); });
  window.addEventListener('scroll', () => { if (wrap.classList.contains('open')) positionMenu(); }, true);
  select.addEventListener('change', updateTriggerLabel);
  const mo = new MutationObserver(() => { rebuildMenu(); updateTriggerLabel(); });
  mo.observe(select, { childList: true, subtree: true, characterData: true });
  rebuildMenu();
  updateTriggerLabel();
  return trigger;
}
