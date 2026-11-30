// @ts-check
/**
 * Attribute bar adapter: the blur toggle keeps a sprite icon.
 *
 * `window.toggleBlurMode()` rewrites `#attrBlurBtn.textContent`, which wipes
 * the icon and re-introduces the legacy emoji. The label is owned here and
 * re-rendered only when the legacy text differs, so it cannot loop.
 */
import { pdb } from './legacy.js';

export function installAttrBar() {
  const btn = document.getElementById('attrBlurBtn');
  if (!btn) return;
  const render = () => {
    const on = Boolean(/** @type {{ _blurDrawMode?: boolean }} */ (pdb)._blurDrawMode);
    const label = on ? 'blur ON' : 'blur mode';
    const iconName = on ? 'i-eye' : 'i-eye-off';
    const current = btn.querySelector('.c-icon use');
    const currentText = btn.querySelector('span:not(.c-icon)')?.textContent;
    if (current?.getAttribute('href') === `#${iconName}` && currentText === label) return;
    btn.textContent = '';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'c-icon c-icon--14');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#${iconName}`);
    svg.appendChild(use);
    const span = document.createElement('span');
    span.textContent = label;
    btn.append(svg, span);
    btn.classList.toggle('is-active', on);
  };
  render();
  new MutationObserver(render).observe(btn, { childList: true, characterData: true, subtree: true });
}
