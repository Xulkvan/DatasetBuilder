// @ts-check
/**
 * Screen — training dialog.
 *
 * The task radiogroup and the parameter rows are rebuilt from the kit. Ids and
 * values are preserved, so `setTrainTask`, `_updateTrainSelects`,
 * `startTraining` and `refreshTrainStatus` keep reading the same fields.
 * Progress uses the 4px track from DESIGN §6.
 */
import { createField } from '../../components/field.js';
import { createSegmented } from '../../components/segmented.js';
import { createSelect } from '../../components/select.js';
import { app, tr } from './legacy.js';

const deps = { t: tr };

/** @param {HTMLElement | null} old */
function labelKeyOf(old) {
  if (!old) return undefined;
  const direct = old.getAttribute('data-i18n');
  if (direct) return direct;
  const nested = old.querySelector('[data-i18n]');
  return nested?.getAttribute('data-i18n') || undefined;
}

function upgradeTaskSegment() {
  const old = document.getElementById('trainTaskSegment');
  if (!old) return;
  const segmented = createSegmented(
    {
      labelKey: 'train.task',
      value: app.getTrainTask?.() || 'detect',
      items: [
        { value: 'detect', labelKey: 'train.task.detect', data: { task: 'detect' } },
        { value: 'pose', labelKey: 'train.task.pose', data: { task: 'pose' } },
      ],
      onChange: (value) => app.setTrainTask?.(value),
    },
    deps,
  );
  segmented.root.id = 'trainTaskSegment';
  old.replaceWith(segmented.root);
}

/**
 * @param {string} id
 * @param {{ type?: 'text' | 'number', width?: string }} [options]
 */
function upgradeField(id, options = {}) {
  const old = /** @type {HTMLInputElement | null} */ (document.getElementById(id));
  if (!old) return;
  const row = old.closest('.form-row');
  const label = row?.querySelector(`label[for="${id}"]`);
  const labelKey = labelKeyOf(/** @type {HTMLElement | null} */ (label));
  const placeholderKey = old.getAttribute('data-i18n-placeholder') || undefined;
  const tooltip = label?.getAttribute('data-tooltip') || undefined;
  const field = createField(
    {
      id,
      type: options.type || (old.type === 'number' ? 'number' : 'text'),
      inline: true,
      ...(labelKey ? { labelKey } : {}),
      ...(placeholderKey ? { placeholderKey } : {}),
      ...(old.min ? { min: old.min } : {}),
      ...(old.max ? { max: old.max } : {}),
      ...(old.step ? { step: old.step } : {}),
      ...(old.value ? { value: old.value } : {}),
      ...(options.width ? { width: options.width } : {}),
    },
    deps,
  );
  if (tooltip) field.input.setAttribute('data-tooltip', tooltip);
  field.root.classList.add('training-field');
  if (row) row.replaceWith(field.root);
}

/** @param {string} id */
function upgradeSelectRow(id) {
  const old = /** @type {HTMLSelectElement | null} */ (document.getElementById(id));
  if (!old) return;
  const row = old.closest('.form-row');
  const label = row?.querySelector(`label[for="${id}"]`);
  const labelKey = labelKeyOf(/** @type {HTMLElement | null} */ (label));
  const options = Array.from(old.options).map((option) => {
    const key = option.getAttribute('data-i18n');
    const base = key
      ? { value: option.value, labelKey: key }
      : { value: option.value, label: option.textContent || option.value };
    return option.disabled ? { ...base, disabled: true } : base;
  });
  const select = createSelect(
    {
      id,
      inline: true,
      ...(labelKey ? { labelKey } : {}),
      options,
      value: old.value,
      width: '260px',
    },
    deps,
  );
  select.root.classList.add('training-field');
  if (row) row.replaceWith(select.root);
}

export function installTrainingView() {
  upgradeTaskSegment();
  upgradeSelectRow('trainFamily');
  upgradeSelectRow('trainPretrain');
  upgradeSelectRow('trainBaseModel');
  upgradeField('trainModelName', { type: 'text', width: '240px' });
  upgradeField('trainEpochs', { type: 'number', width: '96px' });
  upgradeField('trainImgsz', { type: 'number', width: '96px' });
  upgradeField('trainFreeze', { type: 'number', width: '96px' });
  upgradeField('trainLr0', { type: 'number', width: '96px' });
}
