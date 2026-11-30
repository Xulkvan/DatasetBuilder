// @ts-check
/**
 * `c-modal` — centred decision/edit dialog.
 *
 * Focus trapping is *delegated*: the caller injects `focusTrap` from
 * `js/ui.js` (`trapFocus(el)`), so the app keeps one focus-trap implementation
 * and one modal stack during the migration (AGENTS.md §3, W2 risk note).
 * The shell does not push into `MODAL_STACK`; it is for new, self-contained
 * dialogs and is deliberately not wired to the legacy modals yet.
 *
 * @example
 * const confirm = createModal({
 *   titleKey: 'confirm.deleteImage.title', content: body,
 *   focusTrap: (el) => trapFocus(el), onClose: () => {},
 * });
 */
import { classes, getDocument, nextId, setLabel, translate } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} DialogOptions
 * @property {string} [id]
 * @property {string} [title]
 * @property {string} [titleKey]
 * @property {HTMLElement} [content]
 * @property {HTMLElement} [footer]
 * @property {'sm' | 'md' | 'lg'} [size]
 * @property {boolean} [dismissible] Esc / scrim closes; default true
 * @property {(root: HTMLElement) => void} [focusTrap] injected from js/ui.js
 * @property {boolean} [trapOwnedExternally] the host calls `trapFocus` (legacy stack)
 * @property {() => void} [onDismiss] X / Esc / scrim request; the host closes
 * @property {() => void} [onOpen]
 * @property {() => void} [onClose]
 * @property {string} [description] visually hidden description
 * @property {string} [descriptionKey]
 */

/**
 * @param {DialogOptions} options
 * @param {'modal' | 'sheet'} kind
 * @param {Deps} [deps]
 * @returns {{ root: HTMLElement, panel: HTMLElement, open: () => void, close: () => void, isOpen: () => boolean }}
 */
export function createDialogShell(options, kind, deps = {}) {
  const d = getDocument(deps);
  const titleId = options.id || nextId(`c-${kind}`);
  const root = d.createElement('div');
  root.className = classes(`c-${kind}-backdrop`, []);
  root.hidden = true;

  /** @type {() => void} */
  let requestClose = () => {};

  const panel = d.createElement('div');
  panel.className = classes(`c-${kind}`, [options.size && `c-${kind}--${options.size}`]);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', `${titleId}-title`);
  panel.tabIndex = -1;

  const header = d.createElement('div');
  header.className = `c-${kind}__header`;
  const title = d.createElement('h2');
  title.className = `c-${kind}__title`;
  title.id = `${titleId}-title`;
  setLabel(title, { text: options.title, textKey: options.titleKey }, deps);
  header.appendChild(title);

  const closeBtn = d.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'c-icon-button c-button--ghost c-button--sm';
  closeBtn.setAttribute('data-i18n-aria-label', 'common.close');
  closeBtn.setAttribute('aria-label', translate(deps, 'common.close', 'Close'));
  closeBtn.innerHTML = '<svg class="c-icon c-icon--16" aria-hidden="true"><use href="#i-close"/></svg>';
  closeBtn.addEventListener('click', () => requestClose());
  header.appendChild(closeBtn);
  panel.appendChild(header);

  if (options.description || options.descriptionKey) {
    const desc = d.createElement('p');
    desc.className = `c-${kind}__description`;
    setLabel(desc, { text: options.description, textKey: options.descriptionKey }, deps);
    panel.appendChild(desc);
  }

  const body = d.createElement('div');
  body.className = `c-${kind}__body`;
  if (options.content) body.appendChild(options.content);
  panel.appendChild(body);

  if (options.footer) {
    const footer = d.createElement('div');
    footer.className = `c-${kind}__footer`;
    footer.appendChild(options.footer);
    panel.appendChild(footer);
  }

  root.appendChild(panel);

  let lastFocus = /** @type {HTMLElement | null} */ (null);
  let opened = false;
  const dismissible = options.dismissible !== false;

  const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
    if (event.key !== 'Escape' || !dismissible) return;
    event.preventDefault();
    requestClose();
  };
  const onScrim = (/** @type {MouseEvent} */ event) => {
    if (event.target === root && dismissible) requestClose();
  };

  const open = () => {
    if (opened) return;
    opened = true;
    lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (root.parentNode !== d.body) d.body.appendChild(root);
    root.hidden = false;
    root.classList.add('is-open');
    d.addEventListener('keydown', onKeyDown);
    root.addEventListener('mousedown', onScrim);
    if (options.focusTrap) options.focusTrap(panel);
    const first = /** @type {HTMLElement | null} */ (
      panel.querySelector('[data-autofocus], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')
    );
    (first || panel).focus({ preventScroll: true });
    options.onOpen?.();
  };

  const close = () => {
    if (!opened) return;
    opened = false;
    root.classList.remove('is-open');
    root.hidden = true;
    d.removeEventListener('keydown', onKeyDown);
    root.removeEventListener('mousedown', onScrim);
    if (lastFocus && d.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    options.onClose?.();
  };

  if (!options.focusTrap && !options.trapOwnedExternally) {
    console.warn(`[c-${kind}] no focusTrap injected — focus is not trapped`);
  }

  requestClose = options.onDismiss || close;

  return { root, panel, open, close, isOpen: () => opened };
}

/**
 * @param {DialogOptions} options
 * @param {Deps} [deps]
 * @returns {{ root: HTMLElement, panel: HTMLElement, open: () => void, close: () => void, isOpen: () => boolean }}
 */
export function createModal(options, deps = {}) {
  return createDialogShell(options, 'modal', deps);
}
