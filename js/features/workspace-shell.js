// @ts-check
/**
 * Workspace shell — Phase 3: expanded sidebar ↔ 52px rail, non-modal floating
 * panels, the trash placement and the tour override.
 *
 * One owner for the shell state, imported for its side effects from
 * `js/main.js` (one line, no growth of the monolith, no globals):
 *
 * - `html[data-shell-mode]` (`expanded` / `rail`) with `pdb_shell_mode`;
 * - `html[data-rail-panel]` (`none` / `home` / `projects` / `upload` / `images`);
 * - `html[data-instant]` for the trash pre-hook;
 * - `html[data-tour-expanded]` only while the onboarding tour is active.
 *
 * The panels are the live `.brand` / `.sidebar-body` nodes, never clones. The
 * trash wrapper is moved between the Projects header and the rail slot; the
 * button, badge, lid and listeners stay the same node.
 *
 * Below 1100px the rail is forced by width: `pdb_shell_mode` is read but never
 * rewritten, so the user's wide preference returns when there is room.
 */

/** @typedef {'expanded' | 'rail'} ShellMode */
/** @typedef {'home' | 'projects' | 'upload' | 'images'} PanelName */
/** @typedef {'none' | PanelName} RailPanel */

/**
 * @typedef {Object} OpenPanelOptions
 * @property {boolean} [instant] No panel animation (trash pre-hook).
 * @property {boolean} [focus] Focus the first interactive element (default true).
 * @property {HTMLElement} [trigger] Panel trigger; defaults to the rail button.
 */

/**
 * @typedef {Object} ClosePanelOptions
 * @property {boolean} [returnFocus] Return focus to the trigger (Escape, repeat click).
 */

const STORAGE_KEY = 'pdb_shell_mode';
const NARROW_QUERY = '(width < 1100px)';

/** @type {Record<PanelName, string>} */
const PANEL_LABELLED_BY = {
  home: 'brandTitle',
  projects: 'sectionProjects',
  upload: 'sectionUpload',
  images: 'sectionTitle',
};

/** Menus/popovers that live outside the panel and must not close it. */
const OWN_MENU_SELECTOR = [
  '.sort-menu.open',
  '.custom-select.open',
  '.class-search-menu:not([hidden])',
  '.c-popover--menu:not([hidden])',
].join(', ');

/** Backdrops that must close the panel (sheet/modal/palette). */
const OVERLAY_SELECTOR = [
  '.modal-backdrop.open',
  '.c-modal-backdrop.is-open',
  // Settings/export/import are mounted by the kit shell with is-legacy-stack
  // and opened with the legacy `.open` class, not `.is-open`.
  '.c-modal-backdrop.is-legacy-stack.open',
  '.c-sheet-backdrop.open',
  '.c-sheet-backdrop.is-open',
  '.command-palette-backdrop.open',
].join(', ');

/** @returns {ShellMode} */
function readStoredMode() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'rail' ? 'rail' : 'expanded';
  } catch (e) {
    return 'expanded';
  }
}

/** @param {ShellMode} value */
function writeStoredMode(value) {
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch (e) {
    /* private mode / quota: the in-memory mode still works */
  }
}

/**
 * @param {string | undefined} value
 * @returns {value is PanelName}
 */
function isPanelName(value) {
  return value === 'home' || value === 'projects' || value === 'upload' || value === 'images';
}

export function installWorkspaceShell() {
  const html = document.documentElement;
  if (html.dataset.shellReady === '1') return;

  const rail = document.getElementById('shellRail');
  const sidebar = document.getElementById('projectSidebar');
  const brand = document.getElementById('brandPanel');
  const sidebarBody = document.getElementById('sidebarBodyPanel');
  const projectsTitle = document.getElementById('projectsSectionTitle');
  const trashSlot = rail instanceof HTMLElement ? rail.querySelector('[data-rail-slot="trash"]') : null;
  const trashWrapper = document.querySelector('.sidebar-trash');
  const toggle = document.getElementById('sidebarToggleBtn');
  const expand = document.getElementById('railExpandBtn');
  const moreMenu = document.getElementById('toolbarMoreMenu');

  if (
    !(rail instanceof HTMLElement)
    || !(sidebar instanceof HTMLElement)
    || !(brand instanceof HTMLElement)
    || !(sidebarBody instanceof HTMLElement)
    || !(projectsTitle instanceof HTMLElement)
    || !(trashSlot instanceof HTMLElement)
    || !(trashWrapper instanceof HTMLElement)
    || !(toggle instanceof HTMLButtonElement)
  ) {
    return;
  }

  /** @type {Map<PanelName, HTMLButtonElement>} */
  const railButtonByPanel = new Map();
  for (const node of rail.querySelectorAll('[data-rail-target]')) {
    if (!(node instanceof HTMLButtonElement)) continue;
    const name = node.dataset.railTarget;
    if (isPanelName(name)) railButtonByPanel.set(name, node);
  }

  // Non-null aliases: the guard above proves these, and closures keep the type.
  /** @type {HTMLElement} */
  const railEl = rail;
  /** @type {HTMLElement} */
  const sidebarEl = sidebar;
  /** @type {HTMLElement} */
  const brandEl = brand;
  /** @type {HTMLElement} */
  const sidebarBodyEl = sidebarBody;
  /** @type {HTMLElement} */
  const projectsTitleEl = projectsTitle;
  /** @type {HTMLElement} */
  const trashSlotEl = trashSlot;
  /** @type {HTMLElement} */
  const trashWrapperEl = trashWrapper;
  /** @type {HTMLButtonElement} */
  const toggleEl = toggle;

  const media = window.matchMedia(NARROW_QUERY);

  /**
   * A breakpoint change caused by a window resize must land instantly: the
   * 180ms column transition exists for a user pane toggle, not for dragging the
   * window edge (Phase 6 task 2.6). The attribute is dropped after two frames,
   * when the new grid is committed, so the next user toggle animates again.
   */
  let instantFrames = 0;
  function markBreakpointShift() {
    html.setAttribute('data-pane-instant', '1');
    if (instantFrames) window.cancelAnimationFrame(instantFrames);
    instantFrames = window.requestAnimationFrame(() => {
      instantFrames = window.requestAnimationFrame(() => {
        instantFrames = 0;
        html.removeAttribute('data-pane-instant');
      });
    });
  }

  // The 260px band boundary is CSS-only, so no other listener fires at 1280.
  const bandMedia = window.matchMedia('(width < 1280px)');
  bandMedia.addEventListener('change', markBreakpointShift);

  /** @type {ShellMode} */
  let storedMode = readStoredMode();
  /** @type {ShellMode} */
  let mode = media.matches ? 'rail' : storedMode;
  /** @type {RailPanel} */
  let panel = 'none';
  /** @type {HTMLElement | null} */
  let panelTrigger = null;

  /** @returns {HTMLElement | null} */
  function panelNode() {
    if (panel === 'none') return null;
    return panel === 'home' ? brandEl : sidebarBodyEl;
  }

  /** @returns {boolean} */
  function panelHasFocus() {
    const node = panelNode();
    return Boolean(node && node.contains(document.activeElement));
  }

  function syncAria() {
    for (const [name, button] of railButtonByPanel) {
      button.setAttribute('aria-expanded', panel === name ? 'true' : 'false');
    }
    if (media.matches) {
      // Below 1100 the toolbar toggle opens the home panel, not a width mode.
      toggleEl.setAttribute('aria-controls', 'brandPanel');
      toggleEl.setAttribute('aria-expanded', panel === 'home' ? 'true' : 'false');
    } else {
      const tourExpanded = html.getAttribute('data-tour-expanded') === '1';
      toggleEl.setAttribute('aria-controls', 'projectSidebar');
      toggleEl.setAttribute('aria-expanded', mode === 'expanded' || tourExpanded ? 'true' : 'false');
    }
  }

  /** Move the one `.sidebar-trash` wrapper; never clone it. @param {ShellMode} next */
  function moveTrash(next) {
    if (next === 'rail') {
      if (trashWrapperEl.parentElement !== trashSlotEl) {
        trashSlotEl.appendChild(trashWrapperEl);
      }
      return;
    }
    const header = projectsTitleEl.parentElement;
    if (!header) return;
    if (
      trashWrapperEl.parentElement !== header
      || trashWrapperEl.previousElementSibling !== projectsTitleEl
    ) {
      header.insertBefore(trashWrapperEl, projectsTitleEl.nextSibling);
    }
  }

  /** @param {HTMLElement} node */
  function focusFirst(node) {
    const selector = [
      'button:not(:disabled)',
      '[href]',
      'input:not([type="hidden"]):not(:disabled)',
      'select:not(:disabled)',
      'textarea:not(:disabled)',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');
    const first = node.querySelectorAll(selector);
    for (const candidate of first) {
      if (candidate instanceof HTMLElement && candidate.offsetParent !== null) {
        candidate.focus({ preventScroll: true });
        return;
      }
    }
    node.setAttribute('tabindex', '-1');
    node.focus({ preventScroll: true });
  }

  /** @param {HTMLElement} trigger */
  function positionPanel(trigger) {
    const rect = trigger.getBoundingClientRect();
    const viewport = window.innerHeight;
    const panelMax = Math.min(viewport * 0.7, 520);
    const top = Math.round(
      Math.min(Math.max(rect.top - 8, 52), Math.max(52, viewport - panelMax - 8)),
    );
    const arrowTop = Math.round(
      Math.min(
        Math.max(rect.top + rect.height / 2 - 4.5, top + 8),
        top + panelMax - 12,
      ),
    );
    html.style.setProperty('--rail-panel-top', `${top}px`);
    html.style.setProperty('--rail-panel-arrow-y', `${arrowTop}px`);
  }

  /**
   * @param {PanelName} name
   * @param {OpenPanelOptions} [options]
   */
  function openPanel(name, options = {}) {
    if (mode !== 'rail') return;
    const trigger = options.trigger || railButtonByPanel.get(name) || toggleEl;
    if (panel === name) {
      syncAria();
      return;
    }
    closePanel({ returnFocus: false });

    panel = name;
    panelTrigger = trigger;
    html.setAttribute('data-rail-panel', name);
    if (options.instant) html.setAttribute('data-instant', '1');
    else html.removeAttribute('data-instant');

    const node = panelNode();
    if (node) {
      node.setAttribute('role', 'dialog');
      node.setAttribute('aria-modal', 'false');
      node.setAttribute('aria-labelledby', PANEL_LABELLED_BY[name]);
      positionPanel(trigger);
    }
    syncAria();
    if (node && options.focus !== false) focusFirst(node);
  }

  /** @param {ClosePanelOptions} [options] */
  function closePanel(options = {}) {
    const node = panelNode();
    const trigger = panelTrigger;
    const wasOpen = panel !== 'none';

    html.setAttribute('data-rail-panel', 'none');
    html.removeAttribute('data-instant');
    html.style.removeProperty('--rail-panel-top');
    html.style.removeProperty('--rail-panel-arrow-y');

    if (node) {
      node.removeAttribute('role');
      node.removeAttribute('aria-modal');
      node.removeAttribute('aria-labelledby');
      if (node.getAttribute('tabindex') === '-1') node.removeAttribute('tabindex');
    }

    panel = 'none';
    panelTrigger = null;
    syncAria();

    if (!wasOpen || !options.returnFocus) return;
    const target = trigger && trigger.isConnected && trigger.offsetParent !== null
      ? trigger
      : toggleEl;
    target.focus({ preventScroll: true });
  }

  /**
   * @param {ShellMode} next
   * @param {{ persist?: boolean }} [options]
   */
  function applyMode(next, options = {}) {
    const hadFocus = panelHasFocus();
    mode = next;
    if (options.persist) {
      storedMode = next;
      writeStoredMode(next);
    }
    html.setAttribute('data-shell-mode', next);
    moveTrash(next);
    syncAria();
    if (panel !== 'none') closePanel({ returnFocus: hadFocus });
  }

  /* ---------------- initial state ---------------- */
  html.setAttribute('data-shell-mode', mode);
  html.setAttribute('data-rail-panel', 'none');
  moveTrash(mode);
  syncAria();

  /* ---------------- rail buttons / toolbar toggle ---------------- */
  railEl.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest('[data-rail-target]');
    if (!(button instanceof HTMLButtonElement)) return;
    const name = button.dataset.railTarget;
    if (!isPanelName(name)) return;
    if (panel === name) {
      closePanel({ returnFocus: true });
      return;
    }
    openPanel(name, { focus: true, trigger: button });
  });

  toggleEl.addEventListener('click', () => {
    if (media.matches) {
      if (panel === 'home') closePanel({ returnFocus: true });
      else openPanel('home', { focus: true, trigger: toggleEl });
      return;
    }
    applyMode(mode === 'expanded' ? 'rail' : 'expanded', { persist: true });
  });

  if (expand instanceof HTMLButtonElement) {
    expand.addEventListener('click', () => {
      if (media.matches) return; // hidden by CSS below 1100
      applyMode('expanded', { persist: true });
      // The expand button disappears with the rail; do not lose focus.
      toggleEl.focus({ preventScroll: true });
    });
  }

  /* ---------------- closing rules ---------------- */
  document.addEventListener('pointerdown', (event) => {
    if (panel === 'none') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (document.body.classList.contains('is-dragging')) return;
    if (target.closest('#sidebarToggleBtn, #trashToggleBtn, .c-rail')) return;
    const node = panelNode();
    if (node && node.contains(target)) return;
    if (target.closest(`${OWN_MENU_SELECTOR}, ${OVERLAY_SELECTOR}, #global-tooltip, .tour-overlay`)) return;
    closePanel({ returnFocus: false });
  }, true);

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || panel === 'none') return;
    // A drag owns Escape: drag-trash.js cancels the gesture. Closing the panel
    // here would swallow that cancel and a release over the bin could still
    // delete (Phase 6 audit P1-01).
    if (document.body.classList.contains('is-dragging')) return;
    if (document.querySelector(OVERLAY_SELECTOR)) return;
    if (document.querySelector(OWN_MENU_SELECTOR)) return;
    if (moreMenu && moreMenu.classList.contains('is-open')) return;
    event.stopPropagation();
    closePanel({ returnFocus: true });
  }, true);

  const overlayObserver = new MutationObserver(() => {
    if (panel === 'none') return;
    if (document.querySelector(OVERLAY_SELECTOR)) closePanel({ returnFocus: false });
  });
  overlayObserver.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class'],
  });

  if (moreMenu instanceof HTMLElement) {
    new MutationObserver(() => {
      if (panel === 'none') return;
      if (moreMenu.classList.contains('is-open')) closePanel({ returnFocus: false });
    }).observe(moreMenu, { attributes: true, attributeFilter: ['class'] });
  }

  new MutationObserver(() => {
    if (html.getAttribute('data-focus-mode') !== '1' || panel === 'none') return;
    closePanel({ returnFocus: panelHasFocus() });
  }).observe(html, { attributes: true, attributeFilter: ['data-focus-mode'] });

  /* ---------------- forced rail / stored mode ---------------- */
  media.addEventListener('change', () => {
    markBreakpointShift();
    const active = document.activeElement;
    const hadPanelFocus = panelHasFocus();
    const activeIsTrash = active instanceof Element && trashWrapperEl.contains(active);
    const focusInSidebar = active instanceof HTMLElement && sidebarEl.contains(active);
    const focusInRail = active instanceof HTMLElement && railEl.contains(active);

    mode = media.matches ? 'rail' : storedMode;
    html.setAttribute('data-shell-mode', mode);
    moveTrash(mode);
    syncAria();
    // Close after the mode attribute: a trigger hidden by the new layout must
    // hand focus to the toolbar toggle, never to an invisible button.
    if (panel !== 'none') {
      closePanel({ returnFocus: hadPanelFocus });
      return;
    }
    // Reparenting the focused trash button blurs it; restore the same node.
    if (activeIsTrash) {
      document.getElementById('trashToggleBtn')?.focus({ preventScroll: true });
      return;
    }
    // A row/rail button whose region just disappeared must not take focus with it.
    if (
      (mode === 'rail' && focusInSidebar)
      || (mode === 'expanded' && focusInRail)
    ) {
      toggleEl.focus({ preventScroll: true });
    }
  });

  /* ---------------- trash pre-hook (document capture) ---------------- */
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest('#trashToggleBtn')) return;
    if (mode !== 'rail' || panel === 'images') return;
    openPanel('images', { instant: true, focus: false });
  }, true);

  /* ---------------- onboarding tour override ---------------- */
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest('#tourBtn')) return;
    if (mode !== 'rail') return;
    html.setAttribute('data-tour-expanded', '1');
    moveTrash('expanded');
    if (panel !== 'none') closePanel({ returnFocus: false });
    syncAria();
  }, true);

  /** @type {HTMLElement | null} */
  let tourOverlay = null;

  function syncTour() {
    if (!tourOverlay) return;
    if (tourOverlay.classList.contains('active')) {
      if (mode !== 'rail') return;
      html.setAttribute('data-tour-expanded', '1');
      // The tour shows the 248px sidebar; the trash is a visible target there.
      moveTrash('expanded');
      if (panel !== 'none') closePanel({ returnFocus: false });
      syncAria();
      // `_tourRender` already ran on the railed layout; let it re-measure the
      // expanded sidebar after the frame (TOUR_STEPS itself is untouched).
      window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
      return;
    }
    html.removeAttribute('data-tour-expanded');
    moveTrash(mode);
    syncAria();
  }

  const tourObserver = new MutationObserver(syncTour);
  const bodyObserver = new MutationObserver(() => {
    const node = document.querySelector('.tour-overlay');
    if (!(node instanceof HTMLElement) || node === tourOverlay) return;
    tourOverlay = node;
    tourObserver.observe(node, { attributes: true, attributeFilter: ['class'] });
    syncTour();
  });
  bodyObserver.observe(document.body, { childList: true });

  const existingTour = document.querySelector('.tour-overlay');
  if (existingTour instanceof HTMLElement) {
    tourOverlay = existingTour;
    tourObserver.observe(existingTour, { attributes: true, attributeFilter: ['class'] });
    syncTour();
  }

  html.dataset.shellReady = '1';
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', installWorkspaceShell, { once: true });
} else {
  installWorkspaceShell();
}
