// @ts-check
/**
 * Training-dialog size labels (S1 step 3).
 *
 * `_updateTrainSelects` used to hardcode two brand names and two English size
 * words (`${famName}s (small)`), so YOLO26 rendered as "YOLOv8", `l` and `x`
 * kept whatever the markup said, and a live RU/EN switch left English literals
 * inside a Russian dialog. The family name and every size label are now data:
 * `trainFamilyLabel` maps the select value to the product name, and
 * `trainSizeLabels` asks the dictionary once per size, so both locales come
 * from `i18n.js` and nothing is concatenated in `main.js`.
 *
 * `__active__` (fine-tune the active model) and any unknown value have no
 * family, so every label keeps its size letter and loses the prefix.
 *
 * Pure, no state, no globals, no imports.
 */

/** @typedef {(key: string, vars?: Record<string, string | number>) => string} Translate */

/** @typedef {{ n: string, s: string, m: string, l: string, x: string }} TrainSizeLabels */

/**
 * Product names as the training form spells them. `v8` keeps the historical
 * `YOLOv8` spelling; `v11`/`v26` follow the names the vendor uses finally.
 * @type {Record<string, string>}
 */
const FAMILY_LABELS = { v8: 'YOLOv8', v11: 'YOLO11', v26: 'YOLO26' };

/**
 * The family name shown in front of a size, or `''` when the value carries no
 * family (`__active__`, an empty or an unknown value).
 * @param {string} family
 * @returns {string}
 */
export function trainFamilyLabel(family) {
  return FAMILY_LABELS[String(family)] || '';
}

/**
 * The five size labels of the training dialog, in the current locale.
 * @param {string} family select value: `v8`, `v11`, `v26`, `__active__`, …
 * @param {Translate} t dictionary lookup (`window.t`)
 * @returns {TrainSizeLabels}
 */
export function trainSizeLabels(family, t) {
  const name = trainFamilyLabel(family);
  return {
    n: t('train.size.nanoFamily', { family: name }),
    s: t('train.size.smallFamily', { family: name }),
    m: t('train.size.mediumFamily', { family: name }),
    l: t('train.size.largeFamily', { family: name }),
    x: t('train.size.xlargeFamily', { family: name }),
  };
}
