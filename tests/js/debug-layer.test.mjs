// W1.1 debug autolabel contract (node --test).
//
// The debug endpoint saves server-side and returns `saved_boxes` with ids.
// Those ids must survive the trip through `State.boxes`: the next
// `POST /api/images/{id}/annotations` is an upsert that deletes every
// annotation the payload omits, so a row that arrives without its id is treated
// as new and the old annotation is lost when the project threshold rose.
//
// package.json is CommonJS, so the browser ES modules are loaded from data URLs
// (the pattern of tests/js/confidence-threshold.test.mjs). `debug-layer.js` has
// no imports; `confidence-threshold.js` statically imports
// `../i18n-format.js`, which a data URL cannot resolve, so that specifier is
// replaced by a second data URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const debugSource = await readFile(
  new URL('../../js/features/debug-layer.js', import.meta.url), 'utf8');
const { mapSavedBoxes } = await import(
  `data:text/javascript,${encodeURIComponent(debugSource)}`);

const formatSource = await readFile(
  new URL('../../js/i18n-format.js', import.meta.url), 'utf8');
const formatUrl = `data:text/javascript,${encodeURIComponent(formatSource)}`;
const thresholdSource = (await readFile(
  new URL('../../js/features/confidence-threshold.js', import.meta.url), 'utf8'))
  .replace("'../i18n-format.js'", JSON.stringify(formatUrl));
const { selectForSave } = await import(
  `data:text/javascript,${encodeURIComponent(thresholdSource)}`);

/** One `saved_boxes` row as the debug endpoint returns it. */
const SAVED = {
  id: 42, x: 0.1, y: 0.2, w: 0.3, h: 0.4,
  label: 'pig', confidence: 0.9, frozen: false,
  keypoints: [], behavior: null, animal_id: null,
};

/** One `snapshot()` row, i.e. what `State.boxes` held before the request. */
function prevBox(overrides) {
  return {
    id: 42, x: 0.1, y: 0.2, w: 0.3, h: 0.4,
    label: 'pig', confidence: 0.9, frozen: false,
    keypoints: [], behavior: null, animal_id: null,
    ...overrides,
  };
}

/** Set the active project threshold the way the app publishes it. */
function setProjectThreshold(value) {
  globalThis.window = { currentProjectMeta: { min_confidence: value } };
}

test('a saved box keeps its server id', () => {
  const [box] = mapSavedBoxes([{ ...SAVED }], [], 'pig');
  assert.equal(box.id, 42);
  assert.equal(box.x, 0.1);
  assert.equal(box.y, 0.2);
  assert.equal(box.w, 0.3);
  assert.equal(box.h, 0.4);
});

test('a row without an id stays null', () => {
  const [fromNull] = mapSavedBoxes([{ ...SAVED, id: null }], [], 'pig');
  assert.equal(fromNull.id, null);

  const [fromMissing] = mapSavedBoxes([{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }], [], 'pig');
  assert.equal(fromMissing.id, null);
});

test('mapSavedBoxes fills the row defaults the state expects', () => {
  const [box] = mapSavedBoxes([{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }], [], 'pig');
  assert.equal(box.label, 'pig');
  assert.equal(box.confidence, null);
  assert.equal(box.frozen, false);
  assert.deepEqual(box.keypoints, []);
  assert.equal(box.behavior, null);
  assert.equal(box.animal_id, null);
  assert.deepEqual(mapSavedBoxes(null, null, 'pig'), []);
});

test('a saved box below the threshold is still sent to the server', () => {
  // The regression behind W1.1: the debug run saves at the *debug* floor; the
  // owner raises the project threshold afterwards; the old mapping sent
  // `id: null`, `selectForSave` dropped the row and the upsert deleted it.
  setProjectThreshold(0.95);
  const rows = mapSavedBoxes([{ ...SAVED, confidence: 0.4 }], [], 'pig');
  const kept = selectForSave(rows);
  assert.deepEqual(kept.boxes.map((b) => b.id), [42]);
  assert.equal(kept.dropped, 0);

  // The same row without an id is genuinely new and may be dropped.
  const fresh = mapSavedBoxes([{ ...SAVED, id: null, confidence: 0.4 }], [], 'pig');
  const dropped = selectForSave(fresh);
  assert.deepEqual(dropped.boxes, []);
  assert.equal(dropped.dropped, 1);

  delete globalThis.window;
});

test('keypoints, behaviour and track are inherited from the box with the same id', () => {
  const keypoints = [{ name: 'head', x: 0.2, y: 0.3, visibility: 1 }];
  const prev = [prevBox({ keypoints, behavior: 'standing', animal_id: 7 })];
  const [box] = mapSavedBoxes(
    [{ ...SAVED, x: 0.11, y: 0.12, keypoints: [] }], prev, 'pig');
  assert.deepEqual(box.keypoints, keypoints);
  assert.equal(box.behavior, 'standing');
  assert.equal(box.animal_id, 7);
});

test('a replace-mode run inherits from the box at the same place despite new ids', () => {
  // `mode=replace` (app.py) deletes the annotations and recreates them, so the
  // ids the endpoint returns are new while the geometry is unchanged. The old
  // keypoints/behaviour went with the deleted rows (FK ondelete CASCADE), so the
  // geometry fallback is the only way they come back.
  const keypoints = [{ name: 'head', x: 0.2, y: 0.3, visibility: 1 }];
  const prev = [prevBox({
    id: 1, x: 0.1, y: 0.2, keypoints, behavior: 'standing', animal_id: 7,
  })];
  const [box] = mapSavedBoxes(
    [{ ...SAVED, id: 10, x: 0.1, y: 0.2 }], prev, 'pig');
  assert.equal(box.id, 10);
  assert.deepEqual(box.keypoints, keypoints);
  assert.equal(box.behavior, 'standing');
  assert.equal(box.animal_id, 7);
});

test('an id match wins over the x/y proximity fallback when the geometry agrees', () => {
  const near = prevBox({ id: 1, x: 0.3, y: 0.4, behavior: 'near', animal_id: 1 });
  const far = prevBox({ id: 2, x: 0.31, y: 0.41, behavior: 'far', animal_id: 2 });
  const [box] = mapSavedBoxes([{ ...SAVED, id: 2, x: 0.3, y: 0.4 }], [near, far], 'pig');
  assert.equal(box.id, 2);
  assert.equal(box.behavior, 'far');
  assert.equal(box.animal_id, 2);
});

test('a reused id with a different geometry inherits nothing (P2-089)', () => {
  // `mode=replace` deletes the editable rows; SQLite hands the freed rowid to a
  // new detection, which may be a different pig. The id alone must never carry
  // the old skeleton, behaviour or animal onto the new box.
  const keypoints = [{ name: 'nose', x: 0.2, y: 0.3, visibility: 1 }];
  const prev = [prevBox({
    id: 42, x: 0.7, y: 0.7, keypoints, behavior: 'standing', animal_id: 7,
  })];
  const [box] = mapSavedBoxes([{ ...SAVED, id: 42, x: 0.1, y: 0.2 }], prev, 'pig');
  assert.equal(box.id, 42);
  assert.deepEqual(box.keypoints, []);
  assert.equal(box.behavior, null);
  assert.equal(box.animal_id, null);
});

test('a reused id falls back to the geometric match, not to the id row (P2-089)', () => {
  const reused = prevBox({
    id: 42, x: 0.7, y: 0.7, keypoints: [{ name: 'nose' }],
    behavior: 'standing', animal_id: 7,
  });
  const sameBox = prevBox({
    id: 9, x: 0.11, y: 0.21, keypoints: [{ name: 'tail_base' }],
    behavior: 'walking', animal_id: 3,
  });
  const [box] = mapSavedBoxes([{ ...SAVED, id: 42, x: 0.1, y: 0.2 }], [reused, sameBox], 'pig');
  assert.equal(box.id, 42);
  assert.deepEqual(box.keypoints, [{ name: 'tail_base' }]);
  assert.equal(box.behavior, 'walking');
  assert.equal(box.animal_id, 3);
});

test('a row without an id still inherits from the nearby previous box', () => {
  const keypoints = [{ name: 'tail', x: 0.1, y: 0.1, visibility: 1 }];
  const prev = [prevBox({
    id: 9, x: 0.3, y: 0.4, keypoints, behavior: 'walking', animal_id: 3,
  })];
  const [box] = mapSavedBoxes(
    [{ ...SAVED, id: null, x: 0.32, y: 0.41 }], prev, 'pig');
  assert.equal(box.id, null);
  assert.deepEqual(box.keypoints, keypoints);
  assert.equal(box.behavior, 'walking');
  assert.equal(box.animal_id, 3);
});
