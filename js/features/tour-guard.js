// @ts-check
/**
 * Tour guard — the onboarding tour must not start in the Trash view.
 *
 * `startTour()` renders step 0 against the Projects header, and the Trash view
 * hides the project rows (W5.4), so a tour started there would measure a
 * zero-size target and draw a tooltip with no spotlight. `startTour()` lives in
 * the frozen monolith (`js/main.js`), so the refusal is installed here as a
 * document capture listener: it owns the trigger click before the `#tourBtn`
 * listener in `main.js` can call `window.startTour()`.
 *
 * The message is the existing `toast.leaveTrash` (RU and EN, the same key the
 * project-row and tag actions use) and it goes out through the status channel
 * the inspector guards use. No globals, no copy of the tour, no change to
 * `TOUR_STEPS`, no DOM rebuild: only the refusal.
 *
 * Import order is load-bearing: `js/main.js` imports this module **before**
 * `./features/workspace-shell.js`. Both install a document capture `click`
 * listener, and only the first one runs before `stopImmediatePropagation()`
 * can take effect, so a later import lets the shell's rail-mode tour pre-hook
 * run first (it would set `html[data-tour-expanded="1"]`, expand the sidebar
 * and reparent the bin for a tour that never starts, and nothing ever clears
 * that state because no overlay exists for the shell to observe).
 */

const TOUR_TRIGGER = '#tourBtn';

/** Read-only bridge to the legacy application. */
const app = /** @type {any} */ (window);

/**
 * @param {string} key
 * @returns {string}
 */
function tr(key) {
  try {
    const value = app.t?.(key);
    if (typeof value === 'string' && value) return value;
  } catch (err) {
    // fall through to the key
  }
  return key;
}

/**
 * The rendered truth of the view: `updateSectionUI()` owns `trash-mode`.
 * @returns {boolean}
 */
function inTrashView() {
  const section = document.getElementById('imagesSection');
  return Boolean(section && section.classList.contains('trash-mode'));
}

/** @param {Event} event */
function refuseTourInTrash(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (!target.closest(TOUR_TRIGGER)) return;
  if (!inTrashView()) return;
  event.preventDefault();
  // Capture runs before the element's own listener, so this stops `main.js`
  // from reaching `startTour()` without editing the monolith.
  event.stopImmediatePropagation();
  try {
    app.setStatus?.(tr('toast.leaveTrash'));
    app.haptic?.('warning');
  } catch (err) {
    // the refusal itself must never throw
  }
}

export function installTourGuard() {
  if (document.body.dataset.tourGuard === '1') return;
  document.body.dataset.tourGuard = '1';
  document.addEventListener('click', refuseTourInTrash, true);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', installTourGuard, { once: true });
} else {
  installTourGuard();
}
