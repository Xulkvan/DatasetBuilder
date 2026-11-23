// @ts-check
/**
 * List ↔ trash view change (W3 task 5).
 *
 * The two views share one container, so the swap is a crossfade, not a slide.
 * Where the browser supports the View Transitions API the snapshot of the old
 * view and the new one are crossfaded by CSS; otherwise the changed section
 * fades in from 45% opacity. Under reduced motion the swap is instant and the
 * legacy handler runs untouched.
 *
 * The bin click is intercepted in the capture phase so the legacy delegated
 * handler never flips the view before the transition starts.
 */
import { duration, prefersReducedMotion } from '../motion.js';

const SWITCHING_CLASS = 'is-view-switching';

/** `window.toggleTrash` is published by `main.js`; the module never writes it. */
const app = /** @type {Window & { toggleTrash?: () => Promise<void> }} */ (window);

/**
 * Opacity-only fallback for browsers without `startViewTransition`.
 * @param {HTMLElement | null} section
 */
function crossfade(section) {
  if (!section) return;
  section.classList.remove(SWITCHING_CLASS);
  // Restart the one-shot animation even when two swaps land in the same frame.
  void section.offsetWidth;
  section.classList.add(SWITCHING_CLASS);
  section.addEventListener('animationend', () => {
    section.classList.remove(SWITCHING_CLASS);
  }, { once: true });
}

/**
 * @returns {Promise<void>} resolves one frame after the list repaints
 */
function nextFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export function installViewTransition() {
  const btn = document.getElementById('trashToggleBtn');
  if (!btn) return;
  const section = document.getElementById('imagesSection');

  let swapping = false;

  btn.addEventListener('click', (event) => {
    if (swapping) return; // the re-dispatched legacy click
    if (prefersReducedMotion()) return; // instant swap is the reduced-motion mode
    // Resolved per click: `window.toggleTrash` is published by the legacy
    // module and must not make this wiring depend on script evaluation order.
    const toggle = app.toggleTrash;
    if (typeof toggle !== 'function') return;
    const start = /** @type {Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } }} */ (document).startViewTransition;
    if (typeof start !== 'function' && !section) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    swapping = true;
    const release = window.setTimeout(() => { swapping = false; }, duration('slow') * 6);

    const run = async () => {
      await toggle();
      if (typeof start !== 'function') {
        crossfade(section);
        // Two frames: the row list paints, then the fade starts on the result.
        await nextFrame();
      }
    };

    if (typeof start === 'function') {
      const transition = start.call(document, run);
      void transition.finished.catch(() => {}).finally(() => {
        window.clearTimeout(release);
        swapping = false;
      });
    } else {
      void run().catch(() => {}).finally(() => {
        window.clearTimeout(release);
        swapping = false;
      });
    }
  }, true);
}
