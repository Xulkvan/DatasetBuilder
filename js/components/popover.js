// @ts-check
/**
 * `c-popover` — anchored floating panel.
 *
 * Not a modal: no focus trap, but `Esc` closes and focus returns to the
 * anchor, click-outside closes, and the panel flips above the anchor when
 * there is no room below. For modal/sheet focus trapping the caller injects
 * `focusTrap` from `js/ui.js` into `<modal|sheet>.js`; this file never builds
 * a second stack.
 *
 * @example
 * const pop = createPopover({ anchor: exportBtn, content: menuEl, role: 'menu' });
 * exportBtn.addEventListener('click', () => pop.toggle());
 */
import { classes, getDocument } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} PopoverOptions
 * @property {HTMLElement} anchor
 * @property {HTMLElement} content
 * @property {'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'} [placement]
 * @property {'menu' | 'dialog' | 'listbox'} [role]
 * @property {string} [className]
 * @property {boolean} [matchAnchorWidth]
 * @property {() => void} [onOpen]
 * @property {() => void} [onClose]
 * @property {boolean} [startOpen]
 */

/**
 * @param {PopoverOptions} options
 * @param {Deps} [deps]
 * @returns {{ root: HTMLElement, open: () => void, close: () => void, toggle: () => void, isOpen: () => boolean }}
 */
export function createPopover(options, deps = {}) {
  const d = getDocument(deps);
  const root = d.createElement('div');
  root.className = classes('c-popover', [options.className]);
  root.setAttribute('role', options.role || 'dialog');
  root.hidden = true;
  root.appendChild(options.content);

  const anchor = options.anchor;
  let opened = false;

  const place = () => {
    const a = anchor.getBoundingClientRect();
    root.hidden = false;
    root.style.visibility = 'hidden';
    const panel = root.getBoundingClientRect();
    const wantTop = (options.placement || 'bottom-start').startsWith('top');
    const alignEnd = (options.placement || 'bottom-start').endsWith('end');
    const roomBelow = window.innerHeight - a.bottom - 8;
    const useTop = wantTop || (panel.height > roomBelow && a.top > panel.height + 8);
    let top = useTop ? a.top - panel.height - 6 : a.bottom + 6;
    top = Math.max(8, Math.min(top, window.innerHeight - panel.height - 8));
    let left = alignEnd ? a.right - panel.width : a.left;
    left = Math.max(8, Math.min(left, window.innerWidth - panel.width - 8));
    if (options.matchAnchorWidth) root.style.minWidth = `${a.width}px`;
    root.style.top = `${Math.round(top)}px`;
    root.style.left = `${Math.round(left)}px`;
    root.style.visibility = '';
    root.dataset.side = useTop ? 'top' : 'bottom';
  };

  const onPointerDown = (/** @type {MouseEvent} */ event) => {
    const target = /** @type {Node} */ (event.target);
    if (root.contains(target) || anchor.contains(target)) return;
    close();
  };
  const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
    if (event.key !== 'Escape' || !opened) return;
    event.preventDefault();
    close();
    anchor.focus({ preventScroll: true });
  };

  const open = () => {
    if (opened) return;
    opened = true;
    if (root.parentNode !== d.body) d.body.appendChild(root);
    place();
    root.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    d.addEventListener('pointerdown', onPointerDown, true);
    d.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', place);
    options.onOpen?.();
  };

  const close = () => {
    if (!opened) return;
    opened = false;
    root.hidden = true;
    anchor.setAttribute('aria-expanded', 'false');
    d.removeEventListener('pointerdown', onPointerDown, true);
    d.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', place);
    options.onClose?.();
  };

  if (options.startOpen) queueMicrotask(open);
  return {
    root,
    open,
    close,
    toggle: () => (opened ? close() : open()),
    isOpen: () => opened,
  };
}
