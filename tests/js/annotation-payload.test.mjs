// W3.4 annotation save payload contract (node --test).
//
// The endpoint is an upsert keyed by `Annotation.id`: a box with an id is
// updated in place, a box without one is created, and every annotation the
// payload omits is deleted. The payload must therefore (a) keep the id of every
// saved box and (b) stay in the same order as the boxes, so the ids the server
// creates can be handed back to the right box.
//
// The module imports `selectForSave` from the confidence threshold; a data URL
// cannot resolve a relative specifier, so that module is inlined the same way
// `tests/js/confidence-threshold.test.mjs` does it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const formatUrl = `data:text/javascript,${encodeURIComponent(await readFile(
  new URL('../../js/i18n-format.js', import.meta.url), 'utf8'))}`;
const thresholdUrl = `data:text/javascript,${encodeURIComponent((await readFile(
  new URL('../../js/features/confidence-threshold.js', import.meta.url), 'utf8'))
  .replace("'../i18n-format.js'", JSON.stringify(formatUrl)))}`;
const source = (await readFile(
  new URL('../../js/features/annotation-payload.js', import.meta.url), 'utf8'))
  .replace("'./confidence-threshold.js'", JSON.stringify(thresholdUrl));
const { adoptSavedIds, buildAnnotationPayload, syncPayloadIds } = await import(
  `data:text/javascript,${encodeURIComponent(source)}`);

/** A manual box: no confidence, so the threshold never drops it. */
function box(overrides = {}) {
  return {
    x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: 'pig', confidence: null,
    frozen: false, behavior: null, animal_id: null, keypoints: [],
    ...overrides,
  };
}

test('the payload keeps the server id and the wire shape', () => {
  const { payload } = buildAnnotationPayload([box({ id: 2651 })]);
  assert.equal(payload.length, 1);
  assert.equal(payload[0].id, 2651);
  assert.deepEqual(Object.keys(payload[0]).sort(), [
    'animal_id', 'behavior', 'confidence', 'frozen', 'h', 'id', 'keypoints',
    'label', 'w', 'x', 'y',
  ]);
  assert.equal(payload[0].x, 0.1);
  assert.equal(payload[0].label, 'pig');
});

test('an unsaved box sends id: null, never undefined', () => {
  const { payload } = buildAnnotationPayload([box()]);
  assert.equal(payload[0].id, null);
});

test('payload order follows the box order, saved or not', () => {
  // The old code put persisted boxes first, so a created id could not be
  // matched back to the box that produced it.
  const saved = box({ id: 7, x: 0.5, y: 0.5 });
  const fresh = box({ x: 0.1, y: 0.1 });
  const { payload, refs } = buildAnnotationPayload([fresh, saved]);
  assert.deepEqual(payload.map((entry) => entry.id), [null, 7]);
  assert.deepEqual(refs, [fresh, saved]);
  assert.equal(refs[0], fresh, 'refs are the very box objects');
});

test('keypoints are sanitised for the endpoint', () => {
  const { payload } = buildAnnotationPayload([box({
    keypoints: [
      { name: 'nose', x: 0.12, y: 0.13, visibility: 1 },
      { name: '', x: 0.2, y: 0.2, visibility: 0 },
      { name: 'broken', x: '0.3', y: 0.3, visibility: 1 },
      null,
      { name: 'withers', x: 0.4, y: 0.5 },
    ],
  })]);
  assert.deepEqual(payload[0].keypoints, [
    { name: 'nose', x: 0.12, y: 0.13, visibility: 1 },
    { name: '', x: 0.2, y: 0.2, visibility: 0 },
    { name: 'withers', x: 0.4, y: 0.5, visibility: 1 },
  ]);
});

test('a new box below the project threshold is not persisted', () => {
  const low = box({ confidence: 0.05 });
  const kept = box({ id: 11, confidence: 0.05 });
  const { payload, dropped } = buildAnnotationPayload([low, kept]);
  assert.equal(dropped, 1);
  // A saved box is always sent: the upsert deletes what the payload omits.
  assert.deepEqual(payload.map((entry) => entry.id), [11]);
});

test('an empty or missing list builds an empty payload', () => {
  assert.deepEqual(buildAnnotationPayload([]).payload, []);
  assert.deepEqual(buildAnnotationPayload(null).payload, []);
  assert.deepEqual(buildAnnotationPayload(undefined).payload, []);
});

// --- adopting the ids the server created ------------------------------------

test('created ids are attached to the boxes that produced them', () => {
  const a = box();
  const b = box({ id: 5 });
  const c = box();
  const boxes = [a, b, c];
  const { refs } = buildAnnotationPayload(boxes);
  const adopted = adoptSavedIds(boxes, refs, [101, 5, 102]);
  assert.equal(adopted, 2);
  assert.equal(a.id, 101);
  assert.equal(b.id, 5, 'a saved box keeps its id');
  assert.equal(c.id, 102);
});

test('a box deleted while the save was in flight is left alone', () => {
  const gone = box();
  const stays = box();
  const boxes = [gone, stays];
  const { refs } = buildAnnotationPayload(boxes);
  boxes.splice(0, 1);
  const adopted = adoptSavedIds(boxes, refs, [201, 202]);
  assert.equal(adopted, 1);
  assert.equal(stays.id, 202);
  assert.equal(gone.id, undefined, 'the deleted box does not resurrect');
});

test('ids are ignored when the server did not send them', () => {
  const a = box();
  const boxes = [a];
  const { refs } = buildAnnotationPayload(boxes);
  assert.equal(adoptSavedIds(boxes, refs, undefined), 0);
  assert.equal(adoptSavedIds(boxes, refs, null), 0);
  assert.equal(a.id, undefined);
});

// --- ids an earlier run created while the follow-up was queued --------------

test('a queued payload takes the id an earlier run created for the same box', () => {
  const fresh = box();
  const built = buildAnnotationPayload([fresh]);
  assert.equal(built.payload[0].id, null);

  // The previous run created the row and adopted its id while this follow-up
  // was already built: posting `id: null` would delete that row and create
  // another one.
  fresh.id = 301;
  assert.equal(syncPayloadIds(built), 1);
  assert.equal(built.payload[0].id, 301);
  assert.equal(syncPayloadIds(built), 0, 'nothing left to sync');
});

test('syncing ids never re-reads the box geometry', () => {
  const b = box({ x: 0.1 });
  const built = buildAnnotationPayload([b]);
  b.x = 0.9;
  b.id = 42;
  syncPayloadIds(built);
  assert.equal(built.payload[0].x, 0.1, 'the snapshot keeps its geometry');
  assert.equal(built.payload[0].id, 42);
});
