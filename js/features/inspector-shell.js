// @ts-check
/**
 * Inspector shell — Phase 4.
 *
 * The trailing inspector owns the live `#attrBar`, the live `#tagChipsBar` and
 * the empty state. This module is the only writer of the pane state (shell-spec
 * §2); it is imported for its side effects from `js/main.js` and adds no
 * globals:
 *
 * - `html[data-inspector-open]` (`1` / `0`) — the wide column, persisted in
 *   `pdb_inspector_open`;
 * - `html[data-inspector-overlay]` (`1` / `0`) — the transient overlay below
 *   1100px, never persisted;
 * - `html[data-resizing]` — while the divider is dragged (transition off);
 * - `--inspector-w` — the persisted column width, 240–380px.
 *
 * The pane never changes the attribute bar's own display logic: `main.js` hides
 * `#attrBar` when no image is open, and this module only mirrors that into the
 * empty state and the review section. Below 1100px the pane becomes a modal
 * overlay with the shared `trapFocus` from `js/ui.js`.
 */

/**
 * `js/ui.js` owns the project's focus trap, but it predates the strict
 * features typecheck and AGENTS.md §9 keeps that legacy out of the strict
 * program. A literal static import would drag the whole module into
 * `tsconfig.features.json`; resolving the specifier at runtime loads exactly
 * the same module (already in the module map because `main.js` imports it)
 * without widening the typechecked surface.
 */
const UI_MODULE = '../ui.js';

/** @type {((el: HTMLElement) => void) | null} */
let trapFocusImpl = null;

const WIDTH_KEY = 'pdb_inspector_width';
const OPEN_KEY = 'pdb_inspector_open';
const MIN_WIDTH = 240;
const MAX_WIDTH = 380;
const DEFAULT_WIDTH = 300;
const STEP = 8;
const NARROW_QUERY = '(width < 1100px)';

/** Backdrops that own Escape and focus while the overlay is open. */
const OVERLAY_SELECTOR = [
  '.modal-backdrop.open',
  '.c-modal-backdrop.is-open',
  '.c-modal-backdrop.is-legacy-stack.open',
  '.c-sheet-backdrop.open',
  '.c-sheet-backdrop.is-open',
  '.command-palette-backdrop.open',
].join(', ');

/**
 * Menus/popovers that own Escape before the overlay does. The behaviour select
 * is portaled to `<body>` by `upgradeSelect()`, so without this list an Escape
 * in the overlay would close the pane and leave the listbox floating.
 */
const MENU_SELECTOR = [
  '.custom-select.open',
  '.sort-menu.open',
  '.class-search-menu:not([hidden])',
  '.class-search.open',
  '.color-picker-menu.open',
  '.c-popover--menu:not([hidden])',
].join(', ');

/** Selectors that must not swallow the keyboard shortcut. */
const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/**
 * @param {unknown} value
 * @returns {number} a width inside 240–380 (default 300).
 */
function clampWidth(value) {
  const parsed = typeof value === 'string' ? Number.parseInt(value, 10) : Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_WIDTH;
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(parsed)));
}

/** @returns {number} */
function readWidth() {
  try {
    const stored = localStorage.getItem(WIDTH_KEY);
    if (stored === null) return DEFAULT_WIDTH;
    return clampWidth(stored);
  } catch (e) {
    return DEFAULT_WIDTH;
  }
}

/** @returns {boolean} */
function readOpen() {
  try {
    return localStorage.getItem(OPEN_KEY) !== '0';
  } catch (e) {
    return true;
  }
}

/** @param {number} value */
function writeWidth(value) {
  try {
    localStorage.setItem(WIDTH_KEY, String(clampWidth(value)));
  } catch (e) {
    /* private mode / quota: the in-memory width still works */
  }
}

/** @param {boolean} value */
function writeOpen(value) {
  try {
    localStorage.setItem(OPEN_KEY, value ? '1' : '0');
  } catch (e) {
    /* private mode / quota: the in-memory state still works */
  }
}

/** @returns {Promise<((el: HTMLElement) => void) | null>} */
function loadTrapFocus() {
  return import(UI_MODULE).then((mod) => {
    const fn = /** @type {{ trapFocus?: unknown }} */ (mod).trapFocus;
    if (typeof fn === 'function') trapFocusImpl = /** @type {(el: HTMLElement) => void} */ (fn);
    return trapFocusImpl;
  }).catch(() => null);
}

export function installInspectorShell() {
  const html = document.documentElement;
  if (html.dataset.inspectorReady === '1') return;

  const inspector = document.getElementById('inspector');
  const scrim = document.getElementById('inspectorScrim');
  const resizer = document.getElementById('inspectorResizer');
  const closeBtn = document.getElementById('inspectorCloseBtn');
  const toolbarToggle = document.getElementById('inspectorToggleBtn');
  const attrBar = document.getElementById('attrBar');
  const empty = document.getElementById('inspectorEmpty');
  const reviewGroup = document.getElementById('reviewActionsGroup');
  const reviewSection = document.getElementById('reviewSection');

  if (!(inspector instanceof HTMLElement)) return;
  if (!(scrim instanceof HTMLElement)) return;
  if (!(attrBar instanceof HTMLElement)) return;

  // Non-null aliases: the guards above prove these, and closures keep the type.
  /** @type {HTMLElement} */
  const inspectorEl = inspector;
  /** @type {HTMLElement} */
  const scrimEl = scrim;
  /** @type {HTMLElement} */
  const attrBarEl = attrBar;
  /** @type {HTMLElement | null} */
  const emptyEl = empty instanceof HTMLElement ? empty : null;
  /** @type {HTMLElement | null} */
  const resizerEl = resizer instanceof HTMLElement ? resizer : null;
  /** @type {HTMLElement | null} */
  const closeBtnEl = closeBtn instanceof HTMLElement ? closeBtn : null;
  /** @type {HTMLElement | null} */
  const toolbarToggleEl = toolbarToggle instanceof HTMLElement ? toolbarToggle : null;
  /** @type {HTMLElement | null} */
  const reviewGroupEl = reviewGroup instanceof HTMLElement ? reviewGroup : null;
  /** @type {HTMLElement | null} */
  const reviewSectionEl = reviewSection instanceof HTMLElement ? reviewSection : null;

  /** @type {HTMLButtonElement[]} */
  const toggles = Array.from(document.querySelectorAll('[data-inspector-toggle]'))
    .filter((node) => node instanceof HTMLButtonElement);

  const media = window.matchMedia(NARROW_QUERY);

  /** @type {number} */
  let width = readWidth();
  /** @type {boolean} */
  let wideOpen = readOpen();
  /** @type {boolean} */
  let overlayOpen = false;
  /** @type {HTMLElement | null} */
  let overlayTrigger = null;
  let dragging = false;
  let dragStartX = 0;
  let dragStartWidth = DEFAULT_WIDTH;
  let pointerId = -1;
  let suppressEscape = false;

  /* ---------------- width ---------------- */

  /**
   * @param {number} next
   * @param {{ persist?: boolean }} [options]
   */
  function applyWidth(next, options = {}) {
    width = clampWidth(next);
    html.style.setProperty('--inspector-w', `${width}px`);
    if (resizerEl) resizerEl.setAttribute('aria-valuenow', String(width));
    if (options.persist) writeWidth(width);
  }

  /* ---------------- state ---------------- */

  /** @returns {HTMLElement | null} the first toggle the user can actually see */
  function visibleToggle() {
    if (toolbarToggleEl && toolbarToggleEl.offsetParent !== null) {
      return toolbarToggleEl;
    }
    for (const toggle of toggles) {
      if (toggle.isConnected && toggle.offsetParent !== null) return toggle;
    }
    return null;
  }

  /** @returns {boolean} */
  function isVisible() {
    return media.matches ? overlayOpen : wideOpen;
  }

  function sync() {
    const narrow = media.matches;
    const visible = isVisible();

    html.setAttribute('data-inspector-open', wideOpen ? '1' : '0');
    html.setAttribute('data-inspector-overlay', overlayOpen ? '1' : '0');

    // A closed pane must not keep focusable children in the tab order, and an
    // open column is not a dialog: the role is an overlay-only state.
    if (visible) {
      inspectorEl.removeAttribute('inert');
      inspectorEl.removeAttribute('aria-hidden');
    } else {
      inspectorEl.setAttribute('inert', '');
      inspectorEl.setAttribute('aria-hidden', 'true');
    }

    if (narrow && overlayOpen) {
      inspectorEl.setAttribute('role', 'dialog');
      inspectorEl.setAttribute('aria-modal', 'true');
      scrimEl.removeAttribute('hidden');
    } else {
      inspectorEl.removeAttribute('role');
      inspectorEl.removeAttribute('aria-modal');
      scrimEl.setAttribute('hidden', '');
    }

    for (const toggle of toggles) {
      toggle.setAttribute('aria-expanded', visible ? 'true' : 'false');
    }
  }

  /* ---------------- floating layers ---------------- */

  /**
   * Close a rail panel / the More menu through its own owner: both listen for
   * Escape on the document and close themselves, so Phase 3 state is never
   * written from here (shell-spec §12, "one layer at a time").
   */
  function closeFloatingLayers() {
    const panel = html.getAttribute('data-rail-panel');
    const moreOpen = document.getElementById('toolbarMoreMenu')?.classList.contains('is-open');
    if ((!panel || panel === 'none') && !moreOpen) return;
    suppressEscape = true;
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
      }));
    } finally {
      suppressEscape = false;
    }
  }

  /* ---------------- open / close ---------------- */

  /**
   * A dialog, sheet, palette or the tour owns the screen: the pane must not
   * open, close or steal focus while one of them is up.
   * @returns {boolean}
   */
  function layerOwnsScreen() {
    return Boolean(document.querySelector(OVERLAY_SELECTOR))
      || Boolean(document.querySelector('.tour-overlay.active'));
  }

  /**
   * @param {HTMLElement | null} trigger
   */
  function openOverlay(trigger) {
    if (!media.matches || overlayOpen) return;
    if (layerOwnsScreen()) return;
    closeFloatingLayers();
    overlayOpen = true;
    overlayTrigger = trigger;
    sync();
    ensureTrap();
    if (closeBtnEl) closeBtnEl.focus({ preventScroll: true });
  }

  /** Attach the shared `trapFocus` from `js/ui.js` to the modal overlay. */
  function ensureTrap() {
    const trap = trapFocusImpl;
    if (trap) {
      trap(inspectorEl);
      return;
    }
    void loadTrapFocus().then((fn) => {
      if (fn) fn(inspectorEl);
    });
  }

  /**
   * @param {{ returnFocus?: boolean }} [options]
   */
  function closeOverlay(options = {}) {
    if (!overlayOpen) return;
    const trigger = overlayTrigger;
    overlayOpen = false;
    overlayTrigger = null;
    sync();
    if (options.returnFocus === false) return;
    const target = trigger && trigger.isConnected && trigger.offsetParent !== null
      ? trigger
      : visibleToggle();
    if (target) target.focus({ preventScroll: true });
  }

  /**
   * @param {boolean} next
   * @param {{ persist?: boolean, returnFocus?: boolean }} [options]
   */
  function setWideOpen(next, options = {}) {
    if (wideOpen === next) return;
    wideOpen = next;
    if (options.persist) writeOpen(next);
    sync();
    if (next || options.returnFocus === false) return;
    const target = visibleToggle();
    if (target) target.focus({ preventScroll: true });
  }

  /**
   * @param {HTMLElement | null} trigger
   */
  function toggleInspector(trigger) {
    if (html.getAttribute('data-focus-mode') === '1') return;
    if (layerOwnsScreen()) return;
    if (media.matches) {
      if (overlayOpen) {
        closeOverlay({ returnFocus: true });
        return;
      }
      openOverlay(trigger);
      return;
    }
    setWideOpen(!wideOpen, { persist: true, returnFocus: true });
  }

  /* ---------------- toggles ---------------- */

  for (const toggle of toggles) {
    toggle.addEventListener('click', (event) => {
      event.preventDefault();
      // A More-menu row is a menu item: close the menu first so the focus
      // target is a visible control, not a row inside a hidden popup.
      if (toggle.closest('#toolbarMoreMenu')) closeFloatingLayers();
      toggleInspector(toggle);
    });
  }

  if (closeBtnEl) {
    closeBtnEl.addEventListener('click', () => {
      if (media.matches) closeOverlay({ returnFocus: true });
      else setWideOpen(false, { persist: true, returnFocus: true });
    });
  }

  /* `trapFocus` (js/ui.js) attaches a permanent listener with no teardown. A
     modal trap must not follow the pane back into the wide column: that would
     make the inspector a keyboard trap (WCAG 2.1.2), because it is the last
     region in the tab order. This guard is registered before the shared handler
     is attached and only releases Tab while the pane is a column; the overlay
     path is untouched. */
  inspectorEl.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    if (html.getAttribute('data-inspector-overlay') === '1') return;
    event.stopImmediatePropagation();
  });

  scrimEl.addEventListener('click', () => {
    closeOverlay({ returnFocus: true });
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (!event.altKey || event.shiftKey) return;
    if (!event.ctrlKey && !event.metaKey) return;
    const isI = event.code === 'KeyI' || event.key.toLowerCase() === 'i';
    if (!isI) return;
    const target = event.target;
    if (target instanceof Element && target.closest(EDITABLE_SELECTOR)) return;
    event.preventDefault();
    toggleInspector(visibleToggle());
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !overlayOpen || suppressEscape) return;
    if (event.defaultPrevented) return;
    // Let an open dropdown/popover consume its own Escape first.
    if (document.querySelector(MENU_SELECTOR)) return;
    if (document.querySelector(OVERLAY_SELECTOR)) return;
    event.stopPropagation();
    closeOverlay({ returnFocus: true });
  }, true);

  /* ---------------- resize ---------------- */

  if (resizerEl) {
    resizerEl.addEventListener('pointerdown', (event) => {
      if (!(event instanceof PointerEvent)) return;
      if (event.button !== 0 || media.matches || !wideOpen) return;
      dragging = true;
      pointerId = event.pointerId;
      dragStartX = event.clientX;
      dragStartWidth = width;
      html.setAttribute('data-resizing', '1');
      resizerEl.setPointerCapture(event.pointerId);
      event.preventDefault();
    });

    resizerEl.addEventListener('pointermove', (event) => {
      if (!dragging || event.pointerId !== pointerId) return;
      // The pane is on the right: moving the pointer left makes it wider.
      applyWidth(dragStartWidth + (dragStartX - event.clientX));
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      pointerId = -1;
      html.removeAttribute('data-resizing');
      applyWidth(width, { persist: true });
    };
    resizerEl.addEventListener('pointerup', endDrag);
    resizerEl.addEventListener('pointercancel', endDrag);
    resizerEl.addEventListener('lostpointercapture', endDrag);

    resizerEl.addEventListener('keydown', (event) => {
      if (media.matches || !wideOpen) return;
      let next = width;
      if (event.key === 'ArrowLeft') next = width + STEP;
      else if (event.key === 'ArrowRight') next = width - STEP;
      else if (event.key === 'Home') next = MIN_WIDTH;
      else if (event.key === 'End') next = MAX_WIDTH;
      else return;
      event.preventDefault();
      applyWidth(next);
    });
    resizerEl.addEventListener('keyup', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      applyWidth(width, { persist: true });
    });
  }

  /* ---------------- empty state / review section ---------------- */

  function syncEmpty() {
    if (!emptyEl) return;
    emptyEl.hidden = window.getComputedStyle(attrBarEl).display !== 'none';
  }

  if (emptyEl) {
    new MutationObserver(syncEmpty).observe(attrBarEl, {
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden'],
    });
    syncEmpty();
  }

  function syncReview() {
    if (!reviewSectionEl) return;
    if (!reviewGroupEl) {
      reviewSectionEl.hidden = true;
      return;
    }
    reviewSectionEl.hidden = window.getComputedStyle(reviewGroupEl).display === 'none';
  }

  if (reviewSectionEl) {
    if (reviewGroupEl) {
      new MutationObserver(syncReview).observe(reviewGroupEl, {
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden'],
      });
    }
    syncReview();
  }

  /* ---------------- responsive / focus mode ---------------- */

  media.addEventListener('change', () => {
    const wasOverlay = overlayOpen;
    if (!media.matches && wasOverlay) closeOverlay({ returnFocus: false });
    // The wide preference is read back from storage: it is never overwritten
    // by a narrow viewport (shell-spec §2, §10).
    wideOpen = readOpen();
    sync();
    if (wasOverlay) {
      const target = visibleToggle();
      if (target) target.focus({ preventScroll: true });
    }
  });

  new MutationObserver(() => {
    if (html.getAttribute('data-focus-mode') === '1') {
      if (overlayOpen) closeOverlay({ returnFocus: false });
      return;
    }
    // Leaving focus mode restores the persisted wide state and width.
    wideOpen = readOpen();
    applyWidth(readWidth());
    sync();
  }).observe(html, { attributes: true, attributeFilter: ['data-focus-mode'] });

  new MutationObserver(() => {
    if (!overlayOpen) return;
    if (!document.querySelector(OVERLAY_SELECTOR)) return;
    // A sheet/dialog takes its own trap: never leave two of them.
    closeOverlay({ returnFocus: false });
  }).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class'],
  });

  /* ---------------- initial state ---------------- */

  applyWidth(width);
  html.setAttribute('data-inspector-overlay', '0');
  sync();
  html.dataset.inspectorReady = '1';
  // Warm the shared trap so the first overlay open is synchronous.
  void loadTrapFocus();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', installInspectorShell, { once: true });
} else {
  installInspectorShell();
}
