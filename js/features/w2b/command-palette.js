// @ts-check
/**
 * Screen — command palette list.
 *
 * The result list is the `c-popover` block in its inline variant (the palette
 * dialog owns the surface). Keyboard access uses the shared roving-tab-stop
 * module: typing keeps focus in the field and the active option is the single
 * Tab stop; Tab enters the list, arrows/Home/End move, Enter/Space run.
 *
 * Rendering stays in `js/command_palette.js`; this module only applies the
 * keyboard/ARIA contract after every re-render.
 */
import { installRovingTabStop } from '../w2a/list-keyboard.js';
import { app } from './legacy.js';

export function installCommandPaletteList() {
  const list = document.getElementById('commandList');
  if (!list) return;

  const decorate = () => {
    for (const group of list.querySelectorAll('.command-group')) {
      group.setAttribute('role', 'group');
      const title = group.querySelector('.command-group-title');
      if (title?.textContent && !group.hasAttribute('aria-label')) {
        group.setAttribute('aria-label', title.textContent);
      }
      if (title) title.setAttribute('role', 'presentation');
    }
    const empty = list.querySelector('.command-empty');
    if (empty) empty.setAttribute('role', 'presentation');
  };

  decorate();
  new MutationObserver(decorate).observe(list, { childList: true });
  installRovingTabStop(list, '[role="option"]', { ariaSelected: true });
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    app.closeCommandPalette?.();
  });
}
