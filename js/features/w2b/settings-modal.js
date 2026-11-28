// @ts-check
/**
 * Screen 4 — settings modal.
 *
 * The owner decision (2026-11-23) is that every dialog is centred, so the kit
 * shell is `createModal` (520), not a side sheet. The legacy dialog keeps a
 * real header, a body that owns its scroll and a footer that cannot be covered.
 * The appearance and model controls are rebuilt from the kit (`c-segmented`,
 * `c-switch`, `c-field`); every id the legacy controller reads is preserved, so
 * `openSettings` / `saveSettings` / `setThemeMode` keep working unchanged.
 *
 * Escape and focus return stay with `js/ui.js` (one stack). The keyboard fix
 * for Escape inside a field lives in `js/keyboard.js`.
 */
import { createField } from '../../components/field.js';
import { createModal } from '../../components/modal.js';
import { createSegmented } from '../../components/segmented.js';
import { createSelect } from '../../components/select.js';
import { createSwitch } from '../../components/switch.js';
import { mountLegacyDialog } from './dialog-shell.js';
import { app, getStorage, tr } from './legacy.js';

const deps = { t: tr };

/**
 * @typedef {Object} SegmentSpec
 * @property {string} id
 * @property {string} labelId
 * @property {Array<{ value: string, labelKey?: string, dataName: string }>} items
 * @property {string} value
 * @property {(value: string) => void} onChange
 */

/**
 * Replace a legacy `.segmented` group with the kit radiogroup, keeping the id
 * the legacy controller queries.
 * @param {SegmentSpec} spec
 * @returns {(value: string) => void}
 */
function upgradeSegmented(spec) {
  const old = document.getElementById(spec.id);
  const segmented = createSegmented(
    {
      items: spec.items.map((item) => ({
        value: item.value,
        ...(item.labelKey ? { labelKey: item.labelKey } : {}),
        data: { [item.dataName]: item.value },
      })),
      value: spec.value,
      onChange: spec.onChange,
    },
    deps,
  );
  segmented.root.id = spec.id;
  const label = document.getElementById(spec.labelId);
  if (label) {
    segmented.root.setAttribute('aria-labelledby', spec.labelId);
    segmented.root.removeAttribute('aria-label');
  }
  if (old) old.replaceWith(segmented.root);
  else document.body.appendChild(segmented.root);
  return (value) => segmented.setValue(value);
}

/**
 * Replace one legacy checkbox with the kit switch. The id is preserved so the
 * `change` listeners `main.js` installs keep targeting the same input.
 * @param {string} id
 * @param {string} fallbackLabelKey
 * @param {((checked: boolean, event: Event) => void) | undefined} onChange
 */
function upgradeSwitch(id, fallbackLabelKey, onChange) {
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById(id));
  if (!input) return;
  const row = input.closest('.form-row');
  const label = row?.querySelector(`label[for="${id}"]`);
  const labelKey = label?.getAttribute('data-i18n') || fallbackLabelKey;
  const sw = createSwitch(
    {
      id,
      labelKey,
      checked: input.checked,
      ...(onChange ? { onChange } : {}),
    },
    deps,
  );
  if (row) row.replaceWith(sw.root);
  else input.closest('.switch')?.replaceWith(sw.root);
}

/**
 * The trash TTL input keeps its id; the kit field gives it the 32px control,
 * numeric input mode and an error slot without touching the legacy save path.
 */
function upgradeTrashField() {
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById('trashTtlInput'));
  if (!input) return;
  const row = input.closest('.form-row');
  const suffix = row?.querySelector('.settings-modal__ttl-suffix')
    || row?.querySelector('span[data-i18n="settings.trash.days"]');
  const field = createField(
    {
      id: 'trashTtlInput',
      type: 'number',
      min: '0',
      max: '3650',
      step: '1',
      width: '80px',
    },
    deps,
  );
  input.replaceWith(field.root);
  if (row && suffix) {
    row.classList.add('settings-modal__ttl');
    row.appendChild(suffix);
  }
}

/**
 * Visible label for every download select (W6.3, owner decision 2026-11-26,
 * item 21). The kit renders it above the control, which is the accessible
 * name as well; the redundant `aria-label` is dropped where a label exists.
 * The static markup keeps its `aria-label` for the pre-upgrade state.
 * @type {Record<string, string>}
 */
const DOWNLOAD_LABEL_KEYS = {
  downloadFamily: 'models.family',
  downloadTask: 'train.task',
  downloadPretrain: 'train.pretrain',
  downloadSize: 'train.modelSize',
};

/**
 * Kit selects for the model download row. Every one becomes the shared custom
 * listbox (`createSelect` → `enhanceSelect`), so the popup is the same rounded
 * glass menu the inspector opens instead of the platform menu.
 */
function upgradeDownloadSelects() {
  const row = document.querySelector('.settings-modal__selects');
  if (!row) return;
  for (const id of ['downloadFamily', 'downloadTask', 'downloadPretrain', 'downloadSize']) {
    const old = /** @type {HTMLSelectElement | null} */ (document.getElementById(id));
    if (!old) continue;
    const ariaLabel = old.getAttribute('aria-label');
    const labelKey = DOWNLOAD_LABEL_KEYS[id];
    const value = old.value;
    const options = Array.from(old.options).map((option) => {
      const optionLabelKey = option.getAttribute('data-i18n');
      return optionLabelKey
        ? { value: option.value, labelKey: optionLabelKey }
        : { value: option.value, label: option.textContent || option.value };
    });
    const select = createSelect(
      {
        id,
        options,
        value,
        ...(labelKey !== undefined ? { labelKey } : {}),
        ...(labelKey === undefined && ariaLabel ? { ariaLabel } : {}),
      },
      deps,
    );
    select.root.classList.add('settings-modal__select');
    old.replaceWith(select.root);
  }
}

/** @returns {{ theme: (v: string) => void, lang: (v: string) => void, uiMode: (v: string) => void } | null} */
function installControls() {  const themeOld = document.getElementById('themeSegment');
  if (!themeOld) return null;

  const setTheme = upgradeSegmented({
    id: 'themeSegment',
    labelId: 'themeLabel',
    items: [
      { value: 'auto', labelKey: 'settings.theme.auto', dataName: 'mode' },
      { value: 'light', labelKey: 'settings.theme.light', dataName: 'mode' },
      { value: 'dark', labelKey: 'settings.theme.dark', dataName: 'mode' },
    ],
    value: getStorage('pdb_theme') || 'auto',
    onChange: (value) => app.setThemeMode?.(value),
  });

  const setLang = upgradeSegmented({
    id: 'langSegment',
    labelId: 'langLabel',
    items: [
      { value: 'ru', dataName: 'lang' },
      { value: 'en', dataName: 'lang' },
    ],
    value: app.getLang?.() || 'ru',
    onChange: (value) => app.setLang?.(value),
  });
  // Language names stay native in every locale, so the RU and EN values of
  // these two keys are deliberately identical.
  const langButtons = document.querySelectorAll('#langSegment .c-segmented__item');
  if (langButtons[0]) langButtons[0].textContent = tr('settings.language.native.ru');
  if (langButtons[1]) langButtons[1].textContent = tr('settings.language.native.en');

  const setUIMode = upgradeSegmented({
    id: 'uiModeSegment',
    labelId: 'uiModeLabel',
    items: [
      { value: 'expert', labelKey: 'settings.ui_mode.expert', dataName: 'mode' },
      { value: 'simple', labelKey: 'settings.ui_mode.simple', dataName: 'mode' },
    ],
    value: getStorage('pdb_ui_mode') || 'expert',
    onChange: (value) => app.setUIMode?.(value),
  });

  upgradeSwitch('hideHintsToggle', 'settings.hideHints', (checked) => {
    app.setHideHints?.(checked);
  });
  upgradeSwitch('useSingleModelToggle', 'settings.models.single', undefined);
  upgradeSwitch('ttaToggle', 'settings.tta', undefined);
  upgradeSwitch('debugModeToggle', 'settings.debug.showAll', undefined);
  upgradeSwitch('developerModeToggle', 'settings.developerMode', undefined);
  upgradeTrashField();
  upgradeDownloadSelects();

  return { theme: setTheme, lang: setLang, uiMode: setUIMode };
}

export function installSettingsModal() {
  const previous = document.getElementById('settingsModal');
  if (!previous) return;
  const panel = previous.querySelector('.modal');
  const body = panel?.querySelector('.modal-body');
  const actions = panel?.querySelector('.modal-actions');
  if (!panel || !body || !actions) return;

  const content = document.createElement('div');
  content.className = 'settings-modal__content';
  while (body.firstChild) content.appendChild(body.firstChild);

  const footer = document.createElement('div');
  footer.className = 'settings-modal__footer';
  const footerActions = document.createElement('div');
  footerActions.className = 'settings-modal__footer-actions';
  while (actions.firstChild) footerActions.appendChild(actions.firstChild);
  footer.appendChild(footerActions);

  const modal = createModal(
    {
      id: 'settingsModal',
      size: 'md',
      titleKey: 'settings.title',
      content,
      footer,
      trapOwnedExternally: true,
      onDismiss: () => app.closeSettings?.(),
    },
    deps,
  );
  modal.panel.classList.add('c-modal--settings');
  mountLegacyDialog(modal, 'settingsModal', previous);

  const controls = installControls();

  /** Pull the current stored state into the kit controls. */
  const sync = () => {
    controls?.theme(getStorage('pdb_theme') || 'auto');
    controls?.lang(app.getLang?.() || 'ru');
    controls?.uiMode(getStorage('pdb_ui_mode') || 'expert');
    const hints = /** @type {HTMLInputElement | null} */ (document.getElementById('hideHintsToggle'));
    if (hints) hints.checked = app.getHideHints?.() ?? false;
    const tta = /** @type {HTMLInputElement | null} */ (document.getElementById('ttaToggle'));
    const getTta = app.getTta;
    if (tta && getTta) tta.checked = getTta();
    const debug = /** @type {HTMLInputElement | null} */ (document.getElementById('debugModeToggle'));
    const getDebugMode = app.getDebugMode;
    if (debug && getDebugMode) debug.checked = getDebugMode();
  };

  sync();
  new MutationObserver(() => {
    if (modal.root.classList.contains('open')) sync();
  }).observe(modal.root, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('pdb-lang-change', () => {
    controls?.lang(app.getLang?.() || 'ru');
  });
}
