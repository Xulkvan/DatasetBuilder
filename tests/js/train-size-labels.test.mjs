// S1 step 3 — training-dialog size labels (node --test).
//
// `_updateTrainSelects` used to build the five labels by concatenation with two
// brand names hardcoded in `js/main.js`, so YOLO26 rendered as "YOLOv8", the `l`
// and `x` options kept whatever the markup said, and a live RU/EN switch left
// English literals inside a Russian dialog.
//
// The family name and every size label are data now: `trainFamilyLabel` maps the
// select value to the product name and `trainSizeLabels` asks the dictionary once
// per size, so both locales come from `i18n.js` and nothing is concatenated in
// `main.js`. The module is pure and takes the lookup as an argument, so these
// tests pass their own `t`; the real templates are checked by
// `tests/test_i18n_contract.py`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/train-size-labels.js', import.meta.url), 'utf8');
const { trainFamilyLabel, trainSizeLabels } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

// The five keys of the contract, with an ASCII body on purpose: the module must
// not care what a locale writes inside the template.
const TEMPLATES = {
  nanoFamily: '{family}n (nano)',
  smallFamily: '{family}s (small)',
  mediumFamily: '{family}m (medium)',
  largeFamily: '{family}l (large)',
  xlargeFamily: '{family}x (xlarge)',
};

const SIZES = ['n', 's', 'm', 'l', 'x'];

/**
 * A dictionary lookup shaped like `window.t`: substitute every `{name}`.
 * @param {string} key
 * @param {Record<string, string | number>} [vars]
 * @returns {string}
 */
function translate(key, vars = {}) {
  const template = TEMPLATES[String(key).replace('train.size.', '')];
  assert.ok(template, `the dialog asked for an unknown key: ${key}`);
  return template.replace(/\{(\w+)\}/g, (match, name) => (
    name in vars ? String(vars[name]) : match));
}

// Four select values cover the whole contract: the three model families and the
// family-less "fine-tune the active model" value.
const FAMILIES = [
  ['v8', 'YOLOv8'],
  ['v11', 'YOLO11'],
  ['v26', 'YOLO26'],
  ['__active__', ''],
];

for (const [value, name] of FAMILIES) {
  test(`all five sizes of ${value} carry "${name}"`, () => {
    assert.equal(trainFamilyLabel(value), name);
    const labels = trainSizeLabels(value, translate);
    assert.deepEqual(Object.keys(labels), SIZES, 'the dialog renders n, s, m, l, x');
    assert.deepEqual(labels, {
      n: `${name}n (nano)`,
      s: `${name}s (small)`,
      m: `${name}m (medium)`,
      l: `${name}l (large)`,
      x: `${name}x (xlarge)`,
    });
  });
}

test('an unknown value renders the same prefix-less labels as __active__', () => {
  const empty = trainSizeLabels('', translate);
  assert.deepEqual(empty, {
    n: 'n (nano)',
    s: 's (small)',
    m: 'm (medium)',
    l: 'l (large)',
    x: 'x (xlarge)',
  });
  for (const value of ['__active__', 'unknown', 'v5']) {
    assert.equal(trainFamilyLabel(value), '', `${value} has no family name`);
    assert.deepEqual(trainSizeLabels(value, translate), empty);
  }
});

test('a prefix-less label never names a family', () => {
  const labels = trainSizeLabels('__active__', translate);
  for (const size of SIZES) {
    assert.equal(labels[size].includes('YOLO'), false, `${size}: ${labels[size]}`);
  }
});

test('every label is one dictionary lookup per size, in n s m l x order', () => {
  const calls = [];
  /** @type {(key: string, vars?: Record<string, string>) => string} */
  const spy = (key, vars = {}) => {
    calls.push([key, vars.family]);
    return `${key}::${vars.family}`;
  };
  const labels = trainSizeLabels('v26', spy);
  assert.deepEqual(calls, [
    ['train.size.nanoFamily', 'YOLO26'],
    ['train.size.smallFamily', 'YOLO26'],
    ['train.size.mediumFamily', 'YOLO26'],
    ['train.size.largeFamily', 'YOLO26'],
    ['train.size.xlargeFamily', 'YOLO26'],
  ]);
  // A literal word in the module would show up here: every value is dictionary text.
  assert.deepEqual(labels, {
    n: 'train.size.nanoFamily::YOLO26',
    s: 'train.size.smallFamily::YOLO26',
    m: 'train.size.mediumFamily::YOLO26',
    l: 'train.size.largeFamily::YOLO26',
    x: 'train.size.xlargeFamily::YOLO26',
  });
});
