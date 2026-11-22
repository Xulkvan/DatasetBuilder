// @ts-check
/**
 * Save indicator (`#saveIndicator`) — the single owner of its accessible text.
 *
 * The control is a live region whose visible content is one icon, so the
 * message must live in text: assistive tech announces label changes on a live
 * region unreliably. State arrives as the `clean` / `dirty` class from
 * `main.js`; this module derives both the `aria-label` and the hidden text from
 * it, in the current language, and re-derives them on a locale switch.
 */
import { tr } from './legacy.js';

export function installSaveIndicator() {
  const el = document.getElementById('saveIndicator');
  if (!el) return;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');

  const text = document.getElementById('saveIndicatorText');
  if (!text) return;

  const apply = () => {
    const label = tr(el.classList.contains('dirty') ? 'save.dirty' : 'save.clean');
    if (el.getAttribute('aria-label') !== label) {
      el.setAttribute('aria-label', label);
      el.setAttribute('title', label);
    }
    if (text.textContent !== label) text.textContent = label;
  };
  apply();
  // `class` carries the state; `aria-label` covers a legacy writer that
  // bypasses the class; `lang` re-renders the message on a locale switch.
  new MutationObserver(apply).observe(el, {
    attributes: true,
    attributeFilter: ['class', 'aria-label'],
  });
  new MutationObserver(apply).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
}
