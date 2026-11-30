// W8 confidence threshold contract (node --test, item 1).
//
// The module is pure: it resolves the active project's threshold, decides what
// a save may persist and what the debug layer may paint, and paints the project
// modal slider. package.json is CommonJS, so the browser ES module is loaded
// from a data URL (the pattern of tests/js/list-selection.test.mjs); its only
// static import (`../i18n-format.js`) is inlined the same way, because a data
// URL cannot resolve a relative specifier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const formatSource = await readFile(
  new URL('../../js/i18n-format.js', import.meta.url), 'utf8');
const formatUrl = `data:text/javascript,${encodeURIComponent(formatSource)}`;
const source = (await readFile(
  new URL('../../js/features/confidence-threshold.js', import.meta.url), 'utf8'))
  .replace("'../i18n-format.js'", JSON.stringify(formatUrl));
const {
  DEFAULT_THRESHOLD, clampPercent, debugDetections, droppedMessage,
  fillConfidenceSlider, filterForSave, getThreshold, bindConfidenceSlider,
  selectForSave,
} = await import(`data:text/javascript,${encodeURIComponent(source)}`);

/** A minimal window so `getThreshold()` / `t()` behave like the app. */
function setWindow(value) {
  globalThis.window = value;
}

/** Translate from a dictionary, leaving unknown keys visible. */
function makeT(dict) {
  return (key, params) => {
    const raw = dict[key] ?? key;
    return String(raw).split('{n}').join(String(params && params.n));
  };
}

test('the default threshold mirrors config.CONF_THRESHOLD', () => {
  assert.equal(DEFAULT_THRESHOLD, 0.25);
});

test('getThreshold reads the active project and inherits 0.25', () => {
  setWindow({ currentProjectMeta: { min_confidence: 0.6 } });
  assert.equal(getThreshold(), 0.6);

  setWindow({ currentProjectMeta: { min_confidence: null } });
  assert.equal(getThreshold(), DEFAULT_THRESHOLD);

  setWindow({ currentProjectMeta: {} });
  assert.equal(getThreshold(), DEFAULT_THRESHOLD);

  setWindow({ currentProjectMeta: null });
  assert.equal(getThreshold(), DEFAULT_THRESHOLD);

  // A junk value must not turn into NaN and silently stop filtering.
  setWindow({ currentProjectMeta: { min_confidence: 'oops' } });
  assert.equal(getThreshold(), DEFAULT_THRESHOLD);
});

test('filterForSave drops only boxes with a numeric confidence below the threshold', () => {
  const manual = { id: 1, confidence: null };
  const equal = { id: 2, confidence: 0.6 };
  const above = { id: 3, confidence: 0.9 };
  const below = { id: 4, confidence: 0.59 };
  const noField = { id: 5 };

  const result = filterForSave([manual, equal, above, below, noField], 0.6);
  assert.deepEqual(result.boxes.map((b) => b.id), [1, 2, 3, 5]);
  assert.equal(result.dropped, 1);
});

test('filterForSave keeps every manual box', () => {
  const boxes = [{ confidence: null }, { confidence: null }];
  const result = filterForSave(boxes, 0.95);
  assert.equal(result.boxes.length, 2);
  assert.equal(result.dropped, 0);
});

test('filterForSave never returns the caller array and tolerates junk', () => {
  const boxes = [{ confidence: 0.1 }];
  const result = filterForSave(boxes, 0.6);
  assert.notEqual(result.boxes, boxes);
  assert.deepEqual(filterForSave(null, 0.6), { boxes: [], dropped: 0 });
  assert.deepEqual(filterForSave(undefined), { boxes: [], dropped: 0 });
});

test('filterForSave defaults to the active project threshold', () => {
  setWindow({ currentProjectMeta: { min_confidence: 0.8 } });
  const result = filterForSave([{ confidence: 0.7 }, { confidence: 0.85 }]);
  assert.equal(result.dropped, 1);
});

test('selectForSave never drops a box that already exists on the server', () => {
  // POST /api/images/{id}/annotations deletes every annotation the payload
  // omits, so a saved box below the threshold must still be sent.
  const saved = { id: 11, confidence: 0.3 };
  const freshLow = { id: null, confidence: 0.3 };
  const freshHigh = { id: null, confidence: 0.9 };
  const manual = { id: null, confidence: null };

  const result = selectForSave([saved, freshLow, freshHigh, manual], 0.6);
  assert.deepEqual(result.boxes.map((b) => b), [saved, freshHigh, manual]);
  assert.equal(result.dropped, 1);
  assert.equal(result.boxes.includes(freshLow), false);
});

test('selectForSave keeps manual boxes and defaults to the project threshold', () => {
  setWindow({ currentProjectMeta: { min_confidence: 0.6 } });
  const manual = { id: null, confidence: null };
  const saved = { id: 3, confidence: 0.2 };
  const result = selectForSave([manual, saved]);
  assert.deepEqual(result.boxes, [saved, manual]);
  assert.equal(result.dropped, 0);
});

test('debugDetections keeps non-targets and only the target boxes below the threshold', () => {
  const detections = [
    { label: 'person', is_target: false, confidence: 0.9 },
    { label: 'person', is_target: false, confidence: 0.1 },
    { label: 'pig', is_target: true, confidence: 0.9 },
    { label: 'pig', is_target: true, confidence: 0.6 },
    { label: 'pig', is_target: true, confidence: 0.4 },
    { label: 'pig', is_target: true, confidence: 0.05 },
    { label: 'pig', is_target: true, confidence: null },
  ];
  const kept = debugDetections(detections, 0.6);
  assert.deepEqual(kept.map((d) => d.confidence), [0.9, 0.1, 0.4, 0.05]);
});

test('debugDetections tolerates junk and defaults to the project threshold', () => {
  setWindow({ currentProjectMeta: { min_confidence: 0.6 } });
  assert.deepEqual(debugDetections(null), []);
  assert.equal(
    debugDetections([{ is_target: true, confidence: 0.3 }]).length, 1);
});

test('droppedMessage resolves the plural family in RU and EN', () => {
  setWindow({
    getLang: () => 'ru',
    t: makeT({
      'threshold.dropped_one': '{n} box',
      'threshold.dropped_few': '{n} boxes-few',
      'threshold.dropped_many': '{n} boxes-many',
      'threshold.dropped_other': '{n} boxes-other',
    }),
  });
  assert.equal(droppedMessage(1), '1 box');
  assert.equal(droppedMessage(3), '3 boxes-few');
  assert.equal(droppedMessage(5), '5 boxes-many');

  setWindow({
    getLang: () => 'en',
    t: makeT({
      'threshold.dropped_one': '{n} box was not saved',
      'threshold.dropped_few': '{n} boxes were not saved',
      'threshold.dropped_other': '{n} boxes were not saved',
    }),
  });
  assert.equal(droppedMessage(1), '1 box was not saved');
  assert.equal(droppedMessage(2), '2 boxes were not saved');
});

test('clampPercent keeps the slider inside 5..95', () => {
  assert.equal(clampPercent(0), 5);
  assert.equal(clampPercent(4.4), 5);
  assert.equal(clampPercent(60), 60);
  assert.equal(clampPercent(99), 95);
  assert.equal(clampPercent(Number.NaN), 25);
});

/** The three nodes the slider helpers touch, without a DOM library. */
function fakeSliderDoc() {
  const handlers = { input: [], click: [] };
  const slider = {
    value: '',
    addEventListener: (type, fn) => handlers[type].push(fn),
  };
  const output = { textContent: '' };
  const reset = { disabled: false, addEventListener: (type, fn) => handlers[type].push(fn) };
  const byId = {
    projectMinConfInput: slider,
    projectMinConfValue: output,
    projectMinConfResetBtn: reset,
  };
  return {
    doc: { getElementById: (id) => byId[id] ?? null },
    handlers,
    output,
    reset,
    slider,
    fire: (type) => handlers[type].forEach((fn) => fn()),
  };
}

const sliderT = makeT({
  'projectModal.confidenceDefault': '25% (default)',
  'projectModal.confidenceValue': '{n}%',
});

test('fillConfidenceSlider paints the inherit state and disables reset', () => {
  setWindow({ t: sliderT });
  const { doc, output, reset, slider } = fakeSliderDoc();
  fillConfidenceSlider(doc, null);
  assert.equal(slider.value, '25');
  assert.equal(output.textContent, '25% (default)');
  assert.equal(reset.disabled, true);
});

test('fillConfidenceSlider paints a stored value and enables reset', () => {
  setWindow({ t: sliderT });
  const { doc, output, reset, slider } = fakeSliderDoc();
  fillConfidenceSlider(doc, 0.6);
  assert.equal(slider.value, '60');
  assert.equal(output.textContent, '60%');
  assert.equal(reset.disabled, false);
});

test('bindConfidenceSlider reports edits and repaints both controls', () => {
  setWindow({ t: sliderT });
  const { doc, fire, output, reset, slider } = fakeSliderDoc();
  const seen = [];
  bindConfidenceSlider(doc, (value) => seen.push(value));

  slider.value = '80';
  fire('input');
  assert.deepEqual(seen, [0.8]);
  assert.equal(output.textContent, '80%');
  assert.equal(reset.disabled, false);

  fire('click');
  assert.deepEqual(seen, [0.8, null]);
  assert.equal(slider.value, '25');
  assert.equal(output.textContent, '25% (default)');
  assert.equal(reset.disabled, true);
});

test('bindConfidenceSlider tolerates a document without the controls', () => {
  setWindow({ t: sliderT });
  const doc = { getElementById: () => null };
  bindConfidenceSlider(doc, () => {});
  fillConfidenceSlider(doc, 0.6);
});
