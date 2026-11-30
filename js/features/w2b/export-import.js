// @ts-check
/**
 * Screen 6 — export / import dialogs.
 *
 * The export dialog is rebuilt from `createModal` + `createField` (the radio
 * and checkbox variants) so the two choice groups are real fieldsets with one
 * label per control; ids and `name` values are preserved for `executeExport`.
 * The import pickers adopt the kit shell and give the file input a real label.
 */
import { createButton } from '../../components/button.js';
import { createField } from '../../components/field.js';
import { createModal } from '../../components/modal.js';
import { mountLegacyDialog } from './dialog-shell.js';
import { app, tr } from './legacy.js';

const deps = { t: tr };

/**
 * @param {HTMLElement} root
 * @param {string} action
 * @param {string} labelKey
 * @param {'primary' | 'secondary' | 'ghost' | 'danger'} variant
 * @param {string} [icon]
 */
function actionButton(root, action, labelKey, variant, icon) {
  const button = createButton({ labelKey, variant, ...(icon ? { icon } : {}) }, deps);
  button.dataset.action = action;
  root.appendChild(button);
  return button;
}

/**
 * @param {string} legendKey
 * @param {string} name
 * @param {Array<{ value: string, titleKey: string, subKey: string, checked?: boolean }>} options
 */
function radioGroup(legendKey, name, options) {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'c-fieldset';
  const legend = document.createElement('legend');
  legend.className = 'c-fieldset__legend';
  legend.setAttribute('data-i18n', legendKey);
  legend.textContent = tr(legendKey);
  fieldset.appendChild(legend);
  const stack = document.createElement('div');
  stack.className = 'export-sheet__choices';
  for (const option of options) {
    const field = createField(
      {
        control: 'radio',
        name,
        value: option.value,
        labelKey: option.titleKey,
        descriptionKey: option.subKey,
        ...(option.checked ? { checked: true } : {}),
      },
      deps,
    );
    stack.appendChild(field.root);
  }
  fieldset.appendChild(stack);
  return fieldset;
}

function buildExportContent() {
  const content = document.createElement('div');
  content.className = 'export-sheet__stack';

  const description = document.createElement('p');
  description.className = 'c-ready';
  description.setAttribute('data-i18n', 'exportModal.desc');
  description.textContent = tr('exportModal.desc');
  content.appendChild(description);

  content.appendChild(
    radioGroup('exportModal.naming', 'export_naming', [
      {
        value: 'original',
        titleKey: 'exportModal.naming.original.title',
        subKey: 'exportModal.naming.original.sub',
      },
      {
        value: 'numbered',
        titleKey: 'exportModal.naming.numbered.title',
        subKey: 'exportModal.naming.numbered.sub',
        checked: true,
      },
    ]),
  );
  content.appendChild(
    radioGroup('exportModal.split', 'export_split', [
      {
        value: 'none',
        titleKey: 'exportModal.split.none.title',
        subKey: 'exportModal.split.none.sub',
        checked: true,
      },
      {
        value: '70,20,10',
        titleKey: 'exportModal.split.70.title',
        subKey: 'exportModal.split.70.sub',
      },
      {
        value: '80,20,0',
        titleKey: 'exportModal.split.80.title',
        subKey: 'exportModal.split.80.sub',
      },
      {
        value: '85,10,5',
        titleKey: 'exportModal.split.85.title',
        subKey: 'exportModal.split.85.sub',
      },
    ]),
  );

  const includeMeta = createField(
    {
      id: 'exportIncludeMeta',
      control: 'checkbox',
      checked: true,
      labelKey: 'exportModal.includeMeta',
    },
    deps,
  );
  content.appendChild(includeMeta.root);
  return content;
}

function buildExportFooter() {
  const footer = document.createElement('div');
  footer.className = 'export-sheet__footer';
  actionButton(footer, 'openValidateFromExport', 'exportModal.validate', 'ghost', 'i-check-circle');
  const end = document.createElement('div');
  end.className = 'export-sheet__footer-end';
  actionButton(end, 'closeExportModal', 'common.cancel', 'ghost');
  const ok = actionButton(end, 'executeExport', 'common.download', 'primary');
  ok.id = 'exportOkBtn';
  footer.appendChild(end);
  return footer;
}

function installExport() {
  const previous = document.getElementById('exportModal');
  if (!previous) return;
  const shell = createModal(
    {
      id: 'exportModal',
      size: 'md',
      titleKey: 'exportModal.title',
      content: buildExportContent(),
      footer: buildExportFooter(),
      trapOwnedExternally: true,
      onDismiss: () => app.closeExportModal?.(),
    },
    deps,
  );
  mountLegacyDialog(shell, 'exportModal', previous);
}

function installImportSource() {
  const previous = document.getElementById('importSourceModal');
  const panel = previous?.querySelector('.modal');
  const body = panel?.querySelector('.modal-body');
  if (!previous || !panel || !body) return;

  const content = document.createElement('div');
  while (body.firstChild) content.appendChild(body.firstChild);

  const shell = createModal(
    {
      id: 'importSourceModal',
      size: 'sm',
      titleKey: 'importSource.title',
      content,
      trapOwnedExternally: true,
      onDismiss: () => app.closeImportSourceModal?.(),
    },
    deps,
  );
  mountLegacyDialog(shell, 'importSourceModal', previous);
}

function installFullImport() {
  const previous = document.getElementById('fullImportModal');
  const panel = previous?.querySelector('.modal');
  if (!previous || !panel) return;
  const header = panel.firstElementChild;
  if (!header) return;

  const content = document.createElement('div');
  const children = Array.from(panel.children);
  for (const child of children) {
    if (child === header) continue;
    if (child.classList.contains('modal-actions')) continue;
    content.appendChild(child);
  }

  const fileInput = /** @type {HTMLInputElement | null} */ (content.querySelector('#fi_file'));
  if (fileInput) {
    content.querySelector('label[for="fi_file"].sr-only')?.remove();
    const field = createField(
      {
        id: 'fi_file',
        type: 'file',
        labelKey: 'backup.import.file',
        hintKey: 'backup.import.desc',
      },
      deps,
    );
    fileInput.replaceWith(field.root);
  }

  const previousActions = panel.querySelector('.modal-actions');
  const footer = document.createElement('div');
  if (previousActions) {
    while (previousActions.firstChild) footer.appendChild(previousActions.firstChild);
  }

  const shell = createModal(
    {
      id: 'fullImportModal',
      size: 'md',
      titleKey: 'backup.import.title',
      content,
      footer,
      trapOwnedExternally: true,
      onDismiss: () => app.closeFullImportModal?.(),
    },
    deps,
  );
  mountLegacyDialog(shell, 'fullImportModal', previous);
}

export function installExportImport() {
  installExport();
  installImportSource();
  installFullImport();
}
