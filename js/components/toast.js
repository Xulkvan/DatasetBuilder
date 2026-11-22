// @ts-check
/**
 * `c-toast` — bottom-left transient message with an optional single action.
 *
 * One live region per host (`role="status"`, polite). The legacy `#status`
 * pill is still the app-wide channel until W2b/W3 wires this host; creating
 * both on the same screen would announce twice, so `createToaster` is inert
 * until the caller mounts it.
 *
 * @example
 * const toaster = createToaster({ container: document.body });
 * toaster.show({ messageKey: 'toast.movedToTrash', action: { labelKey: 'common.undo', onClick: undo } });
 */
import { classes, getDocument, setLabel, translate } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} ToastAction
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {() => void} onClick
 * @typedef {Object} ToastOptions
 * @property {string} [message]
 * @property {string} [messageKey]
 * @property {'info' | 'success' | 'error'} [tone]
 * @property {number} [duration] ms, default 4000
 * @property {ToastAction} [action]
 * @typedef {Object} ToasterOptions
 * @property {HTMLElement} [container]
 * @property {number} [limit] max visible toasts, default 3
 */

/**
 * @param {ToasterOptions} options
 * @param {Deps} [deps]
 * @returns {{ root: HTMLElement, show: (toast: ToastOptions) => () => void }}
 */
export function createToaster(options = {}, deps = {}) {
  const d = getDocument(deps);
  const root = d.createElement('div');
  root.className = 'c-toaster';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.setAttribute('aria-atomic', 'false');
  (options.container || d.body).appendChild(root);
  const limit = options.limit || 3;

  /** @param {ToastOptions} toast */
  const show = (toast) => {
    const el = d.createElement('div');
    el.className = classes('c-toast', [toast.tone && `c-toast--${toast.tone}`]);

    const text = d.createElement('span');
    text.className = 'c-toast__message';
    setLabel(text, { text: toast.message, textKey: toast.messageKey }, deps);
    el.appendChild(text);

    let timer = 0;
    const dismiss = () => {
      window.clearTimeout(timer);
      el.classList.add('is-leaving');
      window.setTimeout(() => el.remove(), 160);
    };

    if (toast.action) {
      const action = d.createElement('button');
      action.type = 'button';
      action.className = 'c-toast__action';
      setLabel(action, { text: toast.action.label, textKey: toast.action.labelKey }, deps);
      action.addEventListener('click', () => {
        toast.action?.onClick();
        dismiss();
      });
      el.appendChild(action);
    }

    const closeBtn = d.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'c-icon-button c-button--ghost c-button--sm c-toast__close';
    closeBtn.setAttribute('data-i18n-aria-label', 'common.close');
    closeBtn.setAttribute('aria-label', translate(deps, 'common.close', 'Close'));
    closeBtn.innerHTML = '<svg class="c-icon c-icon--14" aria-hidden="true"><use href="#i-close"/></svg>';
    closeBtn.addEventListener('click', dismiss);
    el.appendChild(closeBtn);

    root.appendChild(el);
    while (root.children.length > limit) root.firstElementChild?.remove();
    // Pause the timer while the pointer or focus is inside (never steal an
    // undo target from under the user).
    const duration = toast.duration ?? 4000;
    if (duration > 0) timer = window.setTimeout(dismiss, duration);
    el.addEventListener('pointerenter', () => window.clearTimeout(timer));
    el.addEventListener('focusin', () => window.clearTimeout(timer));
    return dismiss;
  };

  return { root, show };
}
