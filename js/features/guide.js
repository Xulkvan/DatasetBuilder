// @ts-check
/**
 * Guide steps — W11.2 (owner item 32).
 *
 * The guide is static markup: one `.guide-step[data-guide-step]` per section in
 * `#guideModal`, with `data-i18n` keys and English `data-guide-keywords`. The
 * only behaviour it needs is "open the guide at section N", which the command
 * palette's guide provider and any future deep link call through
 * `openGuideStep`.
 *
 * The modal is owned by the frozen monolith (`openGuide` → `openModal`), so the
 * module uses the existing `window.openGuide` bridge instead of importing
 * `js/main.js`. The scroll is instant (`behavior: 'auto'`): the section is a
 * target, not a transition, and a reduced-motion run must not travel.
 */

/** Read-only bridge to the legacy application. */
const app = /** @type {any} */ (window);

/**
 * Open the guide and bring step `index` into view.
 * @param {number} index 1-based `data-guide-step` value
 * @returns {boolean} whether such a step exists
 */
export function openGuideStep(index) {
  const step = document.querySelector(`#guideModal .guide-step[data-guide-step="${index}"]`);
  if (!(step instanceof HTMLElement)) return false;
  if (typeof app.openGuide === 'function') {
    try {
      app.openGuide();
    } catch (e) {
      return false;
    }
  }
  // `openModal` flips the backdrop from `display: none` in this same task; the
  // next frame is the first one where the step has a scroll offset.
  window.requestAnimationFrame(() => {
    if (!step.isConnected) return;
    try {
      step.scrollIntoView({ block: 'center', behavior: 'auto' });
    } catch (e) {
      /* jsdom-free environments have no scrollIntoView */
    }
  });
  return true;
}
