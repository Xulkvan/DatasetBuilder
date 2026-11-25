// @ts-check
/**
 * Toolbar More menu and lossless overflow (shell Phase 2).
 *
 * Two jobs, one owner:
 *
 * 1. `#toolbarMoreBtn` + `#toolbarMoreMenu` — a `role="menu"` popover with
 *    pointer and keyboard control, one menu at a time, focus returned to the
 *    trigger. The menu lives inside `header.c-toolbar` because the global
 *    box-deselect in `js/main.js` ignores `.toolbar` (D20).
 * 2. Overflow — `[data-toolbar="optional"]` nodes (SAM, freeze, hard) move
 *    into `#toolbarMoreGroup` when the centre runs out of room and return to
 *    their `<!-- toolbar-slot:… -->` comment when it does not.
 *
 * Nodes are moved, never cloned: id, `data-action`, listeners and permission
 * attributes stay on the same element (inventory §7). Permanent centre items
 * (`data-toolbar="permanent"`) are tour targets and never move (D19).
 *
 * Installed at import time like `./w2a.js`; no globals.
 */

import { closeMenuPopovers } from './w2b/menus.js';

/** Below this viewport width the optional tools live in More (shell-spec §3.4). */
const NARROW_WIDTH = 1180;
const MENU_GAP = 6;
const EDGE_MARGIN = 8;
/** Restore/insert order for the optional centre tools. */
const OPTIONAL_ORDER = ['samBtn', 'freezeBtn', 'hardBtn'];
const MENU_ITEM_SELECTOR = '.c-toolbar__more-item';

/**
 * @param {Element} el
 * @param {string} key
 * @returns {(() => void) | null}
 */
function closerFn(el, key) {
  const value = /** @type {Record<string, unknown>} */ (
    /** @type {unknown} */ (el)
  )[key];
  return typeof value === 'function' ? /** @type {() => void} */ (value) : null;
}

export function installToolbarOverflow() {
  const toolbar = document.querySelector('.c-toolbar');
  const center = document.querySelector('.c-toolbar__center');
  const leading = document.querySelector('.c-toolbar__leading');
  const trailing = document.querySelector('.c-toolbar__trailing');
  const menu = document.getElementById('toolbarMoreMenu');
  const group = document.getElementById('toolbarMoreGroup');
  const trigger = document.getElementById('toolbarMoreBtn');

  if (!(toolbar instanceof HTMLElement)) return;
  if (!(center instanceof HTMLElement)) return;
  if (!(leading instanceof HTMLElement)) return;
  if (!(trailing instanceof HTMLElement)) return;
  if (!(menu instanceof HTMLElement)) return;
  if (!(group instanceof HTMLElement)) return;
  if (!(trigger instanceof HTMLButtonElement)) return;

  /* ---------------- state ---------------- */

  let isOpen = false;
  let pending = false;
  let frame = 0;
  let appliedSignature = '';

  /** @type {Map<HTMLButtonElement, Comment>} */
  const slots = new Map();

  const optionalNodes = Array.from(
    center.querySelectorAll('[data-toolbar="optional"]'),
  ).filter((el) => el instanceof HTMLButtonElement);

  /**
   * @param {HTMLButtonElement} node
   * @returns {number}
   */
  const orderIndex = (node) => {
    const index = OPTIONAL_ORDER.indexOf(node.id);
    return index === -1 ? OPTIONAL_ORDER.length : index;
  };
  optionalNodes.sort((a, b) => orderIndex(a) - orderIndex(b));

  /**
   * The `<!-- toolbar-slot:… -->` comment in front of an optional node.
   * @param {HTMLButtonElement} node
   * @returns {Comment | null}
   */
  const findSlot = (node) => {
    let prev = node.previousSibling;
    while (prev) {
      if (prev.nodeType === Node.COMMENT_NODE) {
        const text = (prev.textContent || '').trim();
        return text.startsWith('toolbar-slot:') ? /** @type {Comment} */ (prev) : null;
      }
      if (prev.nodeType === Node.TEXT_NODE && !(prev.textContent || '').trim()) {
        prev = prev.previousSibling;
        continue;
      }
      return null;
    }
    return null;
  };

  for (const node of optionalNodes) {
    let slot = findSlot(node);
    if (!slot) {
      // Defensive: the markup always ships the comment, but a missing slot
      // must never strand a command inside the menu.
      slot = document.createComment(`toolbar-slot:${node.id || 'optional'}`);
      const parent = node.parentNode;
      if (parent) parent.insertBefore(slot, node);
    }
    slots.set(node, slot);
  }

  /**
   * @param {Element} el
   * @returns {boolean}
   */
  const isRendered = (el) => el.getClientRects().length > 0;

  /**
   * The first static command in the menu. Overflowed tools are inserted in
   * front of it, in OPTIONAL_ORDER, so the menu keeps one stable order.
   */
  const firstStaticItem = /** @type {Element | null} */ (
    group.querySelector(`${MENU_ITEM_SELECTOR}:not(.optional)`)
  );

  /**
   * Every rendered command in the menu — the optional-tool group **and** the
   * chrome row (`#inspectorMoreBtn`) that sits after it. Roving focus and
   * open-focus must cover both, or the chrome row is pointer-only.
   * @returns {HTMLButtonElement[]}
   */
  const menuItems = () =>
    Array.from(menu.querySelectorAll(MENU_ITEM_SELECTOR))
      .filter((el) => el instanceof HTMLButtonElement)
      .filter((el) => !el.disabled && isRendered(el));

  /* ---------------- More menu ---------------- */

  const closeOtherPopovers = () => {
    // `#exportMenu` and the other migrated menus are `c-popover` roots owned by
    // `js/features/w2b/menus.js`; they close on pointerdown, which a keyboard
    // activation of More does not produce. Close them through their owner.
    closeMenuPopovers();
    document.querySelectorAll('.sort-menu.open').forEach((el) => {
      el.classList.remove('open');
      if (el.id === 'exportMenu') {
        const btn = document.getElementById('exportBtn');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    });
    document.querySelectorAll('.custom-select.open').forEach((el) => {
      const close = closerFn(el, '__close');
      if (close) close();
      else el.classList.remove('open');
    });
    document.querySelectorAll('.color-picker-menu.open').forEach((el) => {
      el.classList.remove('open');
    });
    document.querySelectorAll('.class-search.open').forEach((el) => {
      const api = /** @type {{ __classSearchApi?: { close?: () => void } }} */ (
        /** @type {unknown} */ (el)
      ).__classSearchApi;
      if (api && typeof api.close === 'function') api.close();
      else el.classList.remove('open');
    });
  };

  /**
   * Place the popover next to the trigger, clamped to the viewport; open
   * upwards when the space below is too small (shell-spec §3.3).
   */
  const positionMenu = () => {
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const box = menu.getBoundingClientRect();

    let left = rect.right - box.width;
    const maxLeft = viewportWidth - box.width - EDGE_MARGIN;
    left = Math.min(Math.max(left, EDGE_MARGIN), Math.max(EDGE_MARGIN, maxLeft));

    const spaceBelow = viewportHeight - rect.bottom - MENU_GAP - EDGE_MARGIN;
    const spaceAbove = rect.top - MENU_GAP - EDGE_MARGIN;
    const openUp = box.height > spaceBelow && spaceAbove > spaceBelow;

    let top = openUp ? rect.top - MENU_GAP - box.height : rect.bottom + MENU_GAP;
    const maxTop = viewportHeight - box.height - EDGE_MARGIN;
    top = Math.min(Math.max(top, EDGE_MARGIN), Math.max(EDGE_MARGIN, maxTop));

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
  };

  /**
   * @param {{ restoreFocus?: boolean }} [options]
   */
  const closeMenu = (options) => {
    if (!isOpen) return;
    isOpen = false;
    menu.classList.remove('is-open');
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (!options || options.restoreFocus !== false) trigger.focus();
    if (pending) {
      pending = false;
      schedule();
    }
  };

  const openMenu = () => {
    if (isOpen) return;
    closeOtherPopovers();
    syncMenuRows();
    menu.hidden = false;
    menu.classList.remove('is-open');
    positionMenu();
    // Force the closed style to be applied before the open one, so the
    // opacity/translate transition actually runs.
    void menu.offsetWidth;
    menu.classList.add('is-open');
    trigger.setAttribute('aria-expanded', 'true');
    isOpen = true;
    const items = menuItems();
    const first = items[0];
    if (first) first.focus();
  };

  trigger.addEventListener('click', (event) => {
    event.preventDefault();
    if (isOpen) closeMenu();
    else openMenu();
  });

  trigger.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!isOpen) openMenu();
  });

  // Bound to the menu, not to `#toolbarMoreGroup`: the chrome row (Inspector)
  // lives outside the group and must share the same roving order.
  menu.addEventListener('keydown', (event) => {
    const items = menuItems();
    if (!items.length) return;
    const current = /** @type {Element | null} */ (document.activeElement);
    const index = items.findIndex((item) => item === current);
    const last = items.length - 1;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key === 'Tab') {
      // Let the browser move focus first, then keep aria-expanded honest.
      window.setTimeout(() => closeMenu({ restoreFocus: false }), 0);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[index === last ? 0 : index + 1]?.focus();
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[index <= 0 ? last : index - 1]?.focus();
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      items[last]?.focus();
    }
  });

  group.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest(MENU_ITEM_SELECTOR)) return;
    // The event path is fixed at dispatch: hiding the menu here does not stop
    // the document-level `data-action` delegation from running the command.
    closeMenu({ restoreFocus: false });
    window.setTimeout(() => {
      syncMenuRows();
      const modal = document.querySelector('.modal-backdrop.open');
      if (!modal) trigger.focus();
    }, 0);
  });

  // Capture: the migrated menu anchors (`js/features/w2b/menus.js`) stop
  // click propagation, so a bubble listener would never see Export/Sort being
  // activated while More is open.
  document.addEventListener('click', (event) => {
    if (!isOpen) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (trigger.contains(target) || menu.contains(target)) return;
    // Activating another control: let focus follow the click, do not yank it
    // back to the More trigger (D3 still applies to plain outside clicks).
    const control = target instanceof Element
      ? target.closest('button, a[href], input, select, textarea, [role="menuitem"]')
      : null;
    closeMenu({ restoreFocus: !control });
  }, true);

  document.addEventListener('keydown', (event) => {
    if (!isOpen || event.key !== 'Escape') return;
    event.preventDefault();
    closeMenu();
  }, true);

  /* ---------------- overflow manager ---------------- */

  /**
   * @param {HTMLButtonElement} node
   * @param {boolean} inMenu
   */
  const setMenuRole = (node, inMenu) => {
    // A menuitem role is only valid inside the menu; in the toolbar the same
    // node must stay a plain button.
    if (!inMenu) {
      // `aria-pressed` belongs to the command owner (`main.js`, `theme.js`).
      // Only the menu mirror is dropped here: deriving the real state from
      // the mirror is what turned a stale `aria-checked` into a pressed
      // toolbar button after a resize.
      node.removeAttribute('role');
      node.removeAttribute('aria-checked');
      return;
    }

    const isToggle = node.hasAttribute('aria-pressed')
      || node.classList.contains('active')
      || node.getAttribute('role') === 'menuitemcheckbox';
    if (!isToggle) {
      node.setAttribute('role', 'menuitem');
      node.removeAttribute('aria-checked');
      return;
    }
    // Toggles (SAM, hard, focus) mirror their owner state into `aria-checked`,
    // the state attribute a menuitemcheckbox carries. The owner's
    // `aria-pressed` stays in place, so the mirror is always re-read from the
    // live value and never becomes a source of truth itself.
    const pressed = node.getAttribute('aria-pressed') === 'true'
      || node.classList.contains('active');
    node.setAttribute('aria-checked', pressed ? 'true' : 'false');
    node.setAttribute('role', 'menuitemcheckbox');
  };

  /** Normalise every row while the menu is visible. */
  const syncMenuRows = () => {
    group.querySelectorAll(MENU_ITEM_SELECTOR).forEach((el) => {
      if (el instanceof HTMLButtonElement) setMenuRole(el, true);
    });
  };

  const restoreAll = () => {
    for (const node of optionalNodes) {
      const slot = slots.get(node);
      if (!slot) continue;
      setMenuRole(node, false);
      const parent = slot.parentNode;
      if (parent === center) slot.after(node);
      else if (parent) parent.insertBefore(node, slot.nextSibling);
    }
  };

  /**
   * @param {HTMLButtonElement} node
   */
  const moveToMore = (node) => {
    if (node.contains(document.activeElement)) trigger.focus();
    setMenuRole(node, true);
    if (firstStaticItem && firstStaticItem.parentNode === group) {
      firstStaticItem.before(node);
      return;
    }
    group.prepend(node);
  };

  /**
   * @param {HTMLElement} a
   * @param {HTMLElement} b
   * @returns {boolean}
   */
  const zonesOverlap = (a, b) => {
    const first = a.getBoundingClientRect();
    const second = b.getBoundingClientRect();
    if (first.width === 0 || second.width === 0) return false;
    return first.right > second.left + 1 && second.right > first.left + 1;
  };

  /**
   * Overflow is measured, not guessed: a collapsed 1fr column keeps a zero
   * width, so its children show up as `scrollWidth > clientWidth`, and a
   * centre wider than its column shows up as a zone overlap.
   * @returns {boolean}
   */
  const overflows = () => {
    if (toolbar.scrollWidth > toolbar.clientWidth + 1) return true;
    for (const zone of [leading, center, trailing]) {
      if (zone.scrollWidth > zone.clientWidth + 1) return true;
    }
    return zonesOverlap(leading, center) || zonesOverlap(center, trailing);
  };

  const applyOverflow = () => {
    restoreAll();

    // The measured toolbar width, not `innerWidth`: on a resize these can
    // disagree for one frame, and the toolbar is what actually overflows.
    if (toolbar.clientWidth <= NARROW_WIDTH) {
      for (const node of optionalNodes) moveToMore(node);
      return;
    }
    // Keep SAM available longest: drop hard, then freeze, then SAM.
    for (let index = optionalNodes.length - 1; index >= 0; index -= 1) {
      if (!overflows()) break;
      const node = optionalNodes[index];
      if (node) moveToMore(node);
    }
  };

  const signature = () => {
    const placement = optionalNodes
      .map((node) => (node.parentElement === group ? 'm' : 'c'))
      .join('');
    return [
      window.innerWidth,
      toolbar.clientWidth,
      // Content width: a language switch changes label lengths without a
      // viewport resize, and the overflow check must still run.
      center.scrollWidth,
      placement,
      isOpen ? 'open' : 'closed',
    ].join('|');
  };

  function run() {
    frame = 0;
    if (isOpen) {
      // Never move nodes under an open menu: reposition it and queue the
      // reflow for the close handler.
      positionMenu();
      pending = true;
      return;
    }
    const before = signature();
    if (before === appliedSignature) return;
    applyOverflow();
    appliedSignature = signature();
  }

  function schedule() {
    if (frame) return;
    frame = window.requestAnimationFrame(run);
  }

  appliedSignature = '';
  applyOverflow();
  appliedSignature = signature();

  const observer = new ResizeObserver(schedule);
  observer.observe(toolbar);
  // The centre resizes on a language switch or an expert-mode toggle, when the
  // viewport does not change; observing it keeps the threshold honest.
  observer.observe(center);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', installToolbarOverflow, { once: true });
} else {
  installToolbarOverflow();
}
