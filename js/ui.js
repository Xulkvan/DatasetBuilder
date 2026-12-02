// @ts-check
// V11.6.0: Extracted UI Components (Modals, Dialogs, Tooltips)
import { haptic } from './utils.js';

/* ===== Modal stack ===== */
export const MODAL_STACK = [];
let _skipFocusReturnOnce = false;

// Stage 3.8: queue modals opened before auth has loaded.
const _pendingModals = [];
const _AUTH_BYPASS_MODALS = new Set([
  'loginModal', 'setupWizardModal', 'versionsModal', 'guideModal',
]);
window.addEventListener('pdb-auth-loaded', () => {
  const _queue = _pendingModals.splice(0);
  for (const _mid of _queue) {
    try { openModal(_mid); } catch (e) { console.warn('openModal(queue) failed:', _mid, e); }
  }
});

export function openModal(id) {
  if (window.AUTH_STATE && window.AUTH_STATE.loaded === false && !_AUTH_BYPASS_MODALS.has(id)) {
    _pendingModals.push(id);
    return;
  }
  if (window.AUTH_STATE && window.AUTH_STATE.mode === 'team' && !window.AUTH_STATE.is_authenticated) {
    if (!_AUTH_BYPASS_MODALS.has(id)) {
      if (window.setError) window.setError(window.t('error.unauthorized'));
      return;
    }
  }
  const el = document.getElementById(id);
  if (!el) {
    console.error(`[openModal] Element #${id} not found in DOM. DOM corrupted?`);
    return;
  }
  // Force cleanup of any stuck state
  if (el.classList.contains('closing')) {
    el.classList.remove('closing');
  }
  if (el.classList.contains('open') && !MODAL_STACK.includes(id)) {
    // Stuck: .open висит без MODAL_STACK — принудительно лечим
    console.warn(`[openModal] #${id} stuck in .open without MODAL_STACK — resetting`);
    el.classList.remove('open');
  }
  if (el.classList.contains('open')) return;
  if (el.__focusTimer) { clearTimeout(el.__focusTimer); el.__focusTimer = null; }
  el.__returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  el.classList.remove('closing');
  el.classList.add('open');
  MODAL_STACK.push(id);
  el.style.zIndex = String(1000 + MODAL_STACK.length * 10);
  trapFocus(el);
  const _isVisible = (n) => n && n.offsetParent !== null;
  const _candidates = [
    el.querySelector('[data-autofocus]:not([disabled])'),
    el.querySelector('[autofocus]:not([disabled])'),
    el.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled])'),
    el.querySelector('.btn-primary:not([disabled])'),
    el.querySelector('button:not([disabled])'),
  ];
  const target = _candidates.find(_isVisible) || null;
  if (target) {
    el.__focusTimer = setTimeout(() => {
      el.__focusTimer = null;
      if (!el.classList.contains('open')) return;
      try { target.focus({ preventScroll: true }); if (target.select) target.select(); }
      catch (e) {}
    }, 80);
  }
}

export function closeModal(id) {
  const i = MODAL_STACK.indexOf(id);
  if (i >= 0) MODAL_STACK.splice(i, 1);

  const el = document.getElementById(id);
  if (!el) return;

  if (document.activeElement && el.contains(document.activeElement)) {
    document.activeElement.blur();
  }

  if (el.classList.contains('closing')) return;
  el.classList.add('closing');
  el.classList.remove('open');

  const returnFocus = el.__returnFocus;
  el.__returnFocus = null;

  if (_skipFocusReturnOnce) {
    _skipFocusReturnOnce = false;
    if (returnFocus && typeof returnFocus.blur === 'function') {
      try { returnFocus.blur(); } catch (e) {}
    }
  } else {
    setTimeout(() => {
      // The captured trigger can be hidden by the time the dialog closes (a rail
      // panel or the inspector overlay closed first, a photo row's kebab sitting
      // at the `.img-action` rest rule, or the dialog was opened from a shortcut
      // with focus on body). A hidden element cannot take focus, so fall back to
      // the workspace itself instead of dropping focus to body. `visibility:
      // hidden` keeps layout, so the layout checks above still pass for a
      // `visibility: hidden` trigger and `focus()` is a silent no-op; hence the
      // computed visibility test last.
      const visible = returnFocus
        && returnFocus !== document.body
        && document.contains(returnFocus)
        && !returnFocus.closest('.modal-backdrop:not(.open)')
        && (returnFocus.offsetParent !== null || returnFocus.getClientRects().length > 0)
        && getComputedStyle(returnFocus).visibility === 'visible';
      const target = visible ? returnFocus : document.getElementById('mainContent');
      if (target) {
        try { target.focus({ preventScroll: true }); } catch (e) {}
      }
    }, 60);
  }
  setTimeout(() => el.classList.remove('closing'), 220);
  // A caller's body block (the COCO file checklist) belongs to the dialog that
  // painted it. Clear it once the close has finished, so a dialog that paints
  // `#dialogText` itself (`js/main.js`) never inherits a list it did not ask
  // for. A dialog opened during the fade owns `.open` and is left alone.
  if (id === 'dialogModal') {
    setTimeout(() => {
      if (!el.classList.contains('open')) _clearDialogExtras();
    }, 220);
  }
}

export function isModalOpen(id) { return MODAL_STACK.includes(id); }

export function trapFocus(modalEl) {
  if (modalEl.__focusTrapped) return;
  modalEl.__focusTrapped = true;
  modalEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const focusables = Array.from(
      modalEl.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), ' +
        'select:not([disabled]), textarea:not([disabled]), ' +
        '[tabindex]:not([tabindex="-1"])'
      )
    // `[href]` also matches SVG <use>; for SVG offsetParent is undefined (not
    // null), which made a hidden icon the "last" focusable and let Tab escape.
    ).filter(el => el instanceof HTMLElement
      && (el.offsetParent !== null || el === document.activeElement));
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}

/* ===== Dialog ===== */
let _dialogResolver = null;

/**
 * Enter handler bound by `showChoice` only.
 *
 * `js/keyboard.js` owns `#dialogModal`: it resolves Enter to `#dialogOk` for
 * any focus outside a text field and returns before its generic
 * primary → danger → `[data-autofocus]` chain runs. With three answers the OK
 * slot holds the destructive one, so that default replaces a schema whatever
 * the dialog says "Keep current" is focused on. Capturing Enter here and
 * activating the answer that actually has focus (else the autofocused one)
 * keeps the keyboard on the button the user is looking at.
 *
 * Escape is not captured: `js/keyboard.js` already calls
 * `window._closeDialog(null)` for `#dialogModal`, which resolves the promise.
 * A second Escape listener would only duplicate it.
 * @type {((e: KeyboardEvent) => void) | null}
 */
let _dialogEnterHandler = null;

/**
 * The button a bare Enter must activate while a choice is pending.
 *
 * Pure, so the rule is testable without a browser: the focused answer wins,
 * else the one flagged as autofocus, else nothing (the dialog never invents an
 * answer the user did not see).
 *
 * @param {{ id: string, autofocus?: boolean }[]} buttons the answers on screen
 * @param {string | null} activeId `document.activeElement.id`, if any
 * @returns {string | null} the id to click, or null
 */
export function pickChoiceEnterTarget(buttons, activeId) {
  const list = Array.isArray(buttons) ? buttons : [];
  if (activeId) {
    for (const btn of list) {
      if (btn && btn.id === activeId) return btn.id;
    }
  }
  for (const btn of list) {
    if (btn && btn.autofocus === true) return btn.id;
  }
  return null;
}

/** @returns {{ id: string, autofocus: boolean }[]} the answers on screen */
function _visibleDialogButtons() {
  /** @type {{ id: string, autofocus: boolean }[]} */
  const buttons = [];
  for (const id of DIALOG_BUTTON_IDS) {
    const btn = document.getElementById(id);
    if (!btn || btn.hidden) continue;
    buttons.push({ id, autofocus: btn.hasAttribute('data-autofocus') });
  }
  return buttons;
}

/** @returns {HTMLElement | null} the button Enter must activate */
function _dialogEnterButton() {
  const active = document.activeElement;
  const activeId = active && typeof active.id === 'string' && active.id ? active.id : null;
  const target = pickChoiceEnterTarget(_visibleDialogButtons(), activeId);
  return target ? document.getElementById(target) : null;
}

function _bindDialogEnter() {
  if (_dialogEnterHandler) return;
  _dialogEnterHandler = (e) => {
    if (e.key !== 'Enter' && e.code !== 'NumpadEnter') return;
    if (!isModalOpen('dialogModal')) { _unbindDialogEnter(); return; }
    e.preventDefault();
    e.stopPropagation();
    const btn = _dialogEnterButton();
    if (btn && typeof btn.click === 'function') btn.click();
  };
  document.addEventListener('keydown', _dialogEnterHandler, true);
}

function _unbindDialogEnter() {
  if (!_dialogEnterHandler) return;
  document.removeEventListener('keydown', _dialogEnterHandler, true);
  _dialogEnterHandler = null;
}

/**
 * Drop the wide-panel layout flag of a three-answer dialog.
 *
 * `style.css` widens `#dialogModal` only while `.has-choice` is on it, so the
 * two-button alert/confirm keep their 460px panel.
 * @returns {void}
 */
function _clearChoiceLayout() {
  const modal = document.getElementById('dialogModal');
  if (modal) modal.classList.remove('has-choice');
}

/** The three `#dialogModal` action buttons, left to right. */
const DIALOG_BUTTON_IDS = ['dialogCancel', 'dialogExtra', 'dialogOk'];

/**
 * Hide the optional third button and drop its handler.
 *
 * `.btn { display: inline-flex }` outranks the UA `[hidden]` rule, so the
 * attribute alone would leave the button on screen. The attribute and the
 * display are kept in sync here and at every use site — the same idiom
 * `_openDialog` already uses for `#dialogCancel`. Exported for the two
 * `js/main.js` dialogs that paint `#dialogModal` themselves: they do not go
 * through `showChoice`/`_openDialog`, so they have to hide it too.
 * @returns {void}
 */
export function _hideDialogExtra() {
  const extra = document.getElementById('dialogExtra');
  if (!extra) return;
  extra.hidden = true;
  extra.style.display = 'none';
  extra.textContent = '';
  extra.onclick = null;
  extra.removeAttribute('data-autofocus');
}

/**
 * Empty the caller-supplied block of the dialog body.
 *
 * The dialog body holds the prose (`#dialogText`, the dialog's accessible
 * description, capped at 40vh) and this sibling slot for nodes a caller appends
 * through `showChoice`'s `render`. Because the block is not inside the prose
 * scroller, a long checklist cannot clip the count line below it.
 *
 * @returns {HTMLElement | null} the (now empty) slot, or null in a document
 *   without one (an older shell, a test double)
 */
function _clearDialogExtras() {
  const host = document.querySelector('#dialogModal .dialog-extras');
  if (!host) return null;
  host.textContent = '';
  return host;
}

/**
 * The one dialog renderer behind `showAlert`/`showConfirm`/`showPrompt`.
 *
 * `focusCancel` is the destructive-action option: the initial focus goes to the
 * safe answer and the confirm button stays one Tab away. It is off by default,
 * so every existing call keeps its current focus target.
 */
export function _openDialog({ title, text, showInput, defaultValue, hint, okText, cancelText, danger, hideCancel, focusCancel }) {
  return new Promise((resolve) => {
    _dialogResolver = resolve;
    _hideDialogExtra();
    _unbindDialogEnter();
    _clearChoiceLayout();
    const titleEl = document.getElementById('dialogTitle');
    titleEl.textContent = title || '';
    // The runtime title wins; the static `data-i18n` value is only the
    // fallback for the very first paint.
    titleEl.removeAttribute('data-i18n');
    const textEl = document.getElementById('dialogText');
    // A decision dialog has no caller block: drop any list left by a previous
    // `showChoice` (the close path clears it too, this is the open-time guard).
    _clearDialogExtras();
    if (text) { textEl.textContent = text; textEl.style.display = ''; }
    else { textEl.textContent = ''; textEl.style.display = 'none'; }
    const inputWrap = document.getElementById('dialogInputWrap');
    const input = document.getElementById('dialogInput');
    const hintEl = document.getElementById('dialogHint');

    const okBtn = document.getElementById('dialogOk');
    const cancelBtn = document.getElementById('dialogCancel');

    if (showInput) {
      inputWrap.style.display = 'block';
      input.value = defaultValue || '';
      hintEl.textContent = hint || '';
      input.setAttribute('data-autofocus', '');
      okBtn.removeAttribute('data-autofocus');
      cancelBtn.removeAttribute('data-autofocus');
    } else {
      inputWrap.style.display = 'none';
      input.value = '';
      hintEl.textContent = '';
      input.removeAttribute('data-autofocus');
      if (focusCancel) {
        okBtn.removeAttribute('data-autofocus');
        cancelBtn.setAttribute('data-autofocus', '');
      } else {
        cancelBtn.removeAttribute('data-autofocus');
        okBtn.setAttribute('data-autofocus', '');
      }
    }

    okBtn.textContent = okText || window.t('dialog.okText');
    okBtn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
    okBtn.removeAttribute('aria-disabled');
    okBtn.onclick = () => _closeDialog(showInput ? input.value : true);

    const hide = hideCancel === true;
    cancelBtn.style.display = hide ? 'none' : '';
    // showChoice() paints this button with its own label and kind.
    cancelBtn.className = 'btn btn-ghost';
    cancelBtn.removeAttribute('aria-disabled');
    cancelBtn.textContent = cancelText || window.t('dialog.cancelText');
    cancelBtn.onclick = () => _closeDialog(null);

    input.onkeydown = (e) => {
      if (showInput && e.key === 'Enter') { e.preventDefault(); _closeDialog(input.value); }
    };
    openModal('dialogModal');
    if (showInput) setTimeout(() => { try { input.focus(); input.select(); } catch (e) {} }, 80);
  });
}

export function _closeDialog(value) {
  _hideDialogExtra();
  _unbindDialogEnter();
  _clearChoiceLayout();
  closeModal('dialogModal');
  const r = _dialogResolver; _dialogResolver = null;
  if (r) r(value);
}

export function showAlert(title, text) {
  return _openDialog({ title, text, showInput: false, okText: window.t('dialog.okText'), hideCancel: true });
}

export function showConfirm(title, text, opts = {}) {
  return _openDialog({
    title, text, showInput: false,
    okText: opts.okText || window.t('dialog.okText'),
    cancelText: window.t('dialog.cancelText'),
    danger: !!opts.danger,
    // Opt-in only: a caller of an irreversible action can put the safe answer
    // under the initial focus. Every existing dialog is untouched.
    focusCancel: opts.focusCancel === true,
  }).then(v => v === true);
}

export function showPrompt(title, opts = {}) {
  return _openDialog({
    title,
    text: opts.text || '',
    showInput: true,
    defaultValue: opts.defaultValue || '',
    hint: opts.hint || '',
    okText: opts.okText || window.t('dialog.okText'),
    cancelText: window.t('dialog.cancelText'),
  });
}

/**
 * @typedef {{
 *   value: string | null,
 *   label: string,
 *   kind: 'primary' | 'ghost' | 'danger',
 *   autofocus?: boolean,
 * }} DialogChoice
 */

/**
 * Ask a question with two or three answers.
 *
 * Two choices sit on Cancel and OK; three fill the optional middle button too,
 * left to right. The promise resolves with the picked `value`, or `null` for a
 * `null`-valued choice, Escape or a backdrop click. It reuses the existing
 * button ids, so `showAlert`/`showConfirm`/`showPrompt` keep working afterwards
 * (each of them hides the middle button again).
 *
 * `render`, when given, is called once with the dialog body host (the
 * `.dialog-extras` slot beside the prose `#dialogText`) before the answers
 * respond to a click. The caller appends its own nodes there and may gate the
 * answers through the second argument: `setConfirmEnabled(false)` disables every
 * answer that is not the `null` cancel one — with `.is-disabled` and
 * `aria-disabled` rather than `disabled`, so Tab still reaches the button and
 * Escape still closes the dialog. Without `render` the dialog is identical to
 * what it always was.
 *
 * @param {{
 *   title: string, text?: string, note?: string, choices: DialogChoice[],
 *   render?: (host: HTMLElement,
 *     control: { setConfirmEnabled: (enabled: boolean) => void }) => void,
 * }} options
 * @returns {Promise<string | null>}
 */
export function showChoice({ title, text, note, choices, render }) {
  return new Promise((resolve) => {
    _dialogResolver = resolve;

    const titleEl = document.getElementById('dialogTitle');
    titleEl.textContent = title || '';
    // A live locale switch must not repaint a runtime title with the generic
    // one: after this the element is owned by the dialog, not by `data-i18n`.
    titleEl.removeAttribute('data-i18n');

    const textEl = document.getElementById('dialogText');
    textEl.className = '';
    textEl.style.display = '';
    textEl.textContent = '';
    if (text) textEl.appendChild(document.createTextNode(text));
    if (note) {
      if (text) textEl.appendChild(document.createElement('br'));
      textEl.appendChild(document.createTextNode(note));
    }
    // The caller's nodes never enter the prose host: `#dialogText` is the
    // dialog's accessible description and a 40vh scroller, so a checklist in
    // there would be announced as prose and clipped by the cap.
    const extrasEl = document.querySelector('#dialogModal .dialog-extras');
    if (extrasEl) extrasEl.textContent = '';

    const inputWrap = document.getElementById('dialogInputWrap');
    if (inputWrap) inputWrap.style.display = 'none';
    const input = document.getElementById('dialogInput');
    if (input) {
      input.value = '';
      input.removeAttribute('data-autofocus');
    }
    const hintEl = document.getElementById('dialogHint');
    if (hintEl) hintEl.textContent = '';

    const buttons = DIALOG_BUTTON_IDS.map((id) => document.getElementById(id));
    for (const btn of buttons) {
      if (!btn) continue;
      btn.hidden = true;
      btn.style.display = 'none';
      btn.removeAttribute('data-autofocus');
      // A previous dialog may have gated this button (`is-disabled` is cleared
      // by the className rewrite below; the ARIA state is not).
      btn.removeAttribute('aria-disabled');
      btn.onclick = null;
    }

    const picked = choices.slice(0, 3);
    const slots = picked.length === 3 ? [0, 1, 2] : [0, 2];
    /** @type {{ choice: DialogChoice, btn: HTMLElement }[]} */
    const bound = [];
    picked.forEach((choice, index) => {
      const slot = slots[index];
      const btn = slot === undefined ? null : buttons[slot];
      if (!btn) return;
      btn.hidden = false;
      btn.style.display = '';
      btn.textContent = choice.label;
      btn.className = 'btn btn-' + choice.kind;
      bound.push({ choice, btn });
    });

    // Every answer that would proceed is gated together: a caller may need to
    // block the dialog until it can be answered (an import needs one file).
    // `.is-disabled` + aria-disabled keep the button focusable, so Tab still
    // reaches the answer and Escape still closes the dialog (design rule: a
    // disabled control that must stay in the tab order is not `disabled`).
    let answersEnabled = true;
    const setConfirmEnabled = (enabled) => {
      answersEnabled = enabled !== false;
      for (const item of bound) {
        if (item.choice.value === null) continue;
        item.btn.classList.toggle('is-disabled', !answersEnabled);
        if (answersEnabled) item.btn.removeAttribute('aria-disabled');
        else item.btn.setAttribute('aria-disabled', 'true');
      }
    };

    // The caller's body nodes go in before the answers are wired: a checkbox
    // list can therefore gate its own answer from the moment it is painted.
    // They land in the `.dialog-extras` slot beside the prose, so the 40vh cap
    // on `#dialogText` cannot clip them. A document without that slot (an older
    // shell, a test double) falls back to the prose host.
    if (typeof render === 'function') {
      render(extrasEl || textEl, { setConfirmEnabled });
    }

    for (const item of bound) {
      item.btn.onclick = () => {
        if (item.choice.value !== null && !answersEnabled) return;
        _closeDialog(item.choice.value);
      };
    }

    // Default focus is the caller's explicit `autofocus`, else the last
    // non-ghost answer (a caller that offers a destructive answer next to a
    // safe one asks for the safe one itself). A gated answer is skipped: focus
    // must land on something the user can act on right now.
    let focusBtn = null;
    for (const item of bound) {
      if (item.choice.autofocus === true
          && !item.btn.classList.contains('is-disabled')) focusBtn = item.btn;
    }
    if (!focusBtn) {
      for (const item of bound) {
        if (item.choice.kind !== 'ghost'
            && !item.btn.classList.contains('is-disabled')) focusBtn = item.btn;
      }
    }
    if (!focusBtn && bound.length) {
      for (let i = bound.length - 1; i >= 0; i -= 1) {
        const item = bound[i];
        if (!item || item.btn.classList.contains('is-disabled')) continue;
        focusBtn = item.btn;
        break;
      }
    }
    if (focusBtn) focusBtn.setAttribute('data-autofocus', '');

    // Three answers need the wider panel (`style.css #dialogModal.has-choice`).
    const modalEl = document.getElementById('dialogModal');
    if (modalEl) modalEl.classList.toggle('has-choice', picked.length === 3);

    _bindDialogEnter();
    openModal('dialogModal');
  });
}

export function _openCustomDialog({ title, bodyText, selectorEl, okText }) {
  return new Promise((resolve) => {
    _dialogResolver = (v) => resolve(v);
    _hideDialogExtra();
    _unbindDialogEnter();
    _clearChoiceLayout();
    const titleEl = document.getElementById('dialogTitle');
    titleEl.textContent = title || '';
    titleEl.removeAttribute('data-i18n');
    const textEl = document.getElementById('dialogText');
    _clearDialogExtras();
    textEl.textContent = '';
    textEl.style.display = '';
    textEl.className = '';
    textEl.innerHTML = '';
    if (bodyText) {
      const p = document.createElement('div');
      p.style.marginBottom = '10px';
      p.textContent = bodyText;
      textEl.appendChild(p);
    }
    if (selectorEl) textEl.appendChild(selectorEl);
    document.getElementById('dialogInputWrap').style.display = 'none';
    const okBtn = document.getElementById('dialogOk');
    okBtn.textContent = okText || 'OK';
    okBtn.className = 'btn btn-primary';
    okBtn.removeAttribute('aria-disabled');
    okBtn.onclick = () => _closeDialog(true);
    const cancelBtn = document.getElementById('dialogCancel');
    cancelBtn.style.display = '';
    cancelBtn.className = 'btn btn-ghost';
    cancelBtn.removeAttribute('aria-disabled');
    cancelBtn.textContent = window.t('common.cancel');
    cancelBtn.onclick = () => _closeDialog(null);
    openModal('dialogModal');
  });
}

/* ===== Tooltip ===== */
let _tooltipEl = null, _tooltipTimer = null, _tooltipCurrentEl = null, _tooltipConverting = false;
// _lastMouseX/_lastMouseY удалены.

function _getTooltipEl() {
  if (_tooltipEl) return _tooltipEl;
  _tooltipEl = document.createElement('div');
  _tooltipEl.id = 'global-tooltip';
  _tooltipEl.setAttribute('role', 'tooltip');
  _tooltipEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(_tooltipEl);
  return _tooltipEl;
}

function convertTitleToTooltip(el) {
  if (!el || el.nodeType !== 1) return;
  const t = el.getAttribute('title');
  if (!t || _tooltipConverting) return;
  _tooltipConverting = true;
  el.removeAttribute('title');
  if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', t);
  el.setAttribute('data-tooltip', t);
  _tooltipConverting = false;
}

export function convertTitlesIn(root) {
  if (!root) return;
  if (root.nodeType === 1) convertTitleToTooltip(root);
  if (root.querySelectorAll) root.querySelectorAll('[title]').forEach(convertTitleToTooltip);
}

function showTooltip(el) {
  const text = el.getAttribute('data-tooltip');
  if (!text) return;
  const t = _getTooltipEl();
  t.textContent = text;
  t.classList.add('visible');
  t.removeAttribute('aria-hidden');
  const r = el.getBoundingClientRect();
  t.style.left = '0px'; t.style.top = '0px';
  const tr = t.getBoundingClientRect();
  let left = r.left + r.width / 2 - tr.width / 2;
  let top = r.bottom + 8;
  if (top + tr.height > window.innerHeight - 8) {
    top = r.top - tr.height - 8;
    if (top < 8) top = 8;
  }
  if (left < 8) left = 8;
  if (left + tr.width > window.innerWidth - 8) left = window.innerWidth - tr.width - 8;
  t.style.left = left + 'px';
  t.style.top = top + 'px';
}

export function hideTooltip() {
  if (_tooltipTimer) { clearTimeout(_tooltipTimer); _tooltipTimer = null; }
  _tooltipCurrentEl = null;
  if (_tooltipEl) {
    _tooltipEl.classList.remove('visible');
    _tooltipEl.setAttribute('aria-hidden', 'true');
  }
}

export function _installTooltipObserver() {
  _getTooltipEl();
  // Eager title→tooltip conversion отключён: статические data-tooltip
  // проставляются в HTML напрямую. MutationObserver остаётся как
  // fallback для динамически добавляемых элементов.
  const obs = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'childList') m.addedNodes.forEach(node => convertTitlesIn(node));
      else if (m.type === 'attributes' && m.attributeName === 'title') convertTitleToTooltip(m.target);
    }
  });
  obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
}

document.addEventListener('mouseover', (e) => {
  const el = e.target.closest && e.target.closest('[data-tooltip]');
  if (!el || _tooltipCurrentEl === el) return;
  hideTooltip();
  _tooltipCurrentEl = el;
  _tooltipTimer = setTimeout(() => {
    if (_tooltipCurrentEl === el) showTooltip(el);
  }, 400);
}, true);
document.addEventListener('mouseout', (e) => {
  const el = e.target.closest && e.target.closest('[data-tooltip]');
  if (!el) return;
  const to = e.relatedTarget;
  if (to && el.contains(to)) return;
  if (_tooltipCurrentEl === el) hideTooltip();
}, true);
document.addEventListener('mousedown', () => hideTooltip(), true);
document.addEventListener('focusin', () => hideTooltip(), true);
window.addEventListener('scroll', hideTooltip, true);
window.addEventListener('resize', hideTooltip);
// pointermove listener удалён.

