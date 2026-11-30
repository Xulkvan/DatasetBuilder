// @ts-check
/**
 * `c-sheet` — right-side detail/edit panel (400px, slides with
 * `--ease-emphasized`). Same shell as the modal, so focus trapping stays
 * delegated to `js/ui.js` through the injected `focusTrap`.
 *
 * @example
 * const sheet = createSheet({ titleKey: 'settings.title', content, focusTrap });
 */
import { createDialogShell } from './modal.js';

/**
 * @typedef {import('./modal.js').DialogOptions} DialogOptions
 * @typedef {import('./_shared.js').Deps} Deps
 */

/**
 * @param {DialogOptions} options
 * @param {Deps} [deps]
 * @returns {{ root: HTMLElement, panel: HTMLElement, open: () => void, close: () => void, isOpen: () => boolean }}
 */
export function createSheet(options, deps = {}) {
  return createDialogShell(options, 'sheet', deps);
}
