// W3.5 schedule-time snapshot contract (node --test).
//
// The defect this guards: `saveAnnotations()` handed the queue the image id but
// built the payload when the run started. `selectImage(..., {skipDirtyCheck:
// true})` (N/P/Enter and some other paths) replaces `boxes` without saving, so a
// queued follow-up for image A could run after the switch and POST image B's
// boxes to A's endpoint. The coordinator snapshots the payload when the save is
// scheduled; the run only ever sees that snapshot.
//
// The feature modules import each other, and a data URL cannot resolve a
// relative specifier, so each dependency is inlined the same way
// `tests/js/annotation-payload.test.mjs` does it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (relative) => readFile(new URL(relative, import.meta.url), 'utf8');
const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;

const formatUrl = dataUrl(await read('../../js/i18n-format.js'));
const thresholdUrl = dataUrl((await read('../../js/features/confidence-threshold.js'))
  .replace("'../i18n-format.js'", JSON.stringify(formatUrl)));
const payloadUrl = dataUrl((await read('../../js/features/annotation-payload.js'))
  .replace("'./confidence-threshold.js'", JSON.stringify(thresholdUrl)));
const queueUrl = dataUrl(await read('../../js/features/save-queue.js'));
const coordinatorUrl = dataUrl((await read('../../js/features/save-coordinator.js'))
  .replace("'./annotation-payload.js'", JSON.stringify(payloadUrl))
  .replace("'./save-queue.js'", JSON.stringify(queueUrl)));
const { createSaveCoordinator, isCurrentSave } = await import(coordinatorUrl);

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A manual box: no confidence, so the threshold never drops it. */
function box(overrides = {}) {
  return {
    x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: 'pig', confidence: null,
    frozen: false, behavior: null, animal_id: null, keypoints: [],
    ...overrides,
  };
}

/** A promise plus its settle handles, so a test can hold a run open. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A runner that records every call and stays open until the test settles it. */
function recorder() {
  const calls = [];
  const run = (imageId, input) => {
    const gate = deferred();
    calls.push({ imageId, input, gate });
    return gate.promise;
  };
  return { run, calls };
}

test('the payload is captured when the save is scheduled, not when it runs', async () => {
  const rec = recorder();
  const coordinator = createSaveCoordinator({ run: rec.run });

  // Image A is on screen with one box.
  const boxes = [box({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 })];
  const pending = coordinator.schedule(11, boxes, { silent: true });
  await tick();

  // `selectImage(..., { skipDirtyCheck: true })` swaps the live box list while
  // the POST is still in flight.
  boxes.length = 0;
  boxes.push(box({ x: 0.7, y: 0.7, w: 0.2, h: 0.2 }));

  rec.calls[0].gate.resolve({ saved: true });
  await pending;

  assert.equal(rec.calls.length, 1, 'one run, for the image that scheduled it');
  assert.equal(rec.calls[0].imageId, 11);
  assert.equal(rec.calls[0].input.built.payload.length, 1);
  assert.equal(
    rec.calls[0].input.built.payload[0].x, 0.1,
    'image B boxes must never be POSTed to image A',
  );
});

test('a payload already built is not changed by editing the boxes afterwards', async () => {
  const rec = recorder();
  const coordinator = createSaveCoordinator({ run: rec.run });
  const live = [box({ x: 0.25 })];
  const pending = coordinator.schedule(3, live, { silent: false });
  live[0].x = 0.95;
  await tick();
  rec.calls[0].gate.resolve({ saved: true });
  await pending;
  assert.equal(rec.calls[0].input.built.payload[0].x, 0.25);
});

test('a coalesced follow-up keeps the newer snapshot and only stays silent if both were', async () => {
  const rec = recorder();
  const coordinator = createSaveCoordinator({ run: rec.run });

  const first = coordinator.schedule(7, [box({ x: 0.1 })], { silent: true });
  const second = coordinator.schedule(7, [box({ x: 0.4 })], { silent: false });
  await tick();
  assert.equal(rec.calls.length, 1, 'one POST on the wire');

  rec.calls[0].gate.resolve({ saved: true });
  await first;
  await tick();
  assert.equal(rec.calls.length, 2);
  assert.equal(rec.calls[1].input.built.payload[0].x, 0.4, 'the newer state wins');
  assert.equal(rec.calls[1].input.silent, false, 'a loud save is never folded into silence');

  rec.calls[1].gate.resolve({ saved: true });
  assert.deepEqual(await second, { saved: true });
});

test('a save without an image is a no-op', async () => {
  const coordinator = createSaveCoordinator({
    run: () => { throw new Error('must not run'); },
  });
  assert.equal(await coordinator.schedule(null, [box()]), undefined);
  assert.equal(await coordinator.schedule(undefined, [box()]), undefined);
});

test('isCurrentSave only matches the image on screen', () => {
  assert.equal(isCurrentSave(11, 11), true);
  assert.equal(isCurrentSave(11, 12), false, 'a background save is not the current one');
  assert.equal(isCurrentSave(11, null), false);
  assert.equal(isCurrentSave(null, null), false, 'no image is never a current save');
  assert.equal(isCurrentSave(undefined, undefined), false);
});

test('a dropped follow-up is settled without running', async () => {
  const rec = recorder();
  const coordinator = createSaveCoordinator({ run: rec.run });

  const first = coordinator.schedule(5, [box()], { silent: true });
  const second = coordinator.schedule(5, [box()], { silent: true });
  await tick();
  assert.equal(coordinator.pending(), 1);

  const dropped = { saved: false, conflict: true };
  assert.equal(coordinator.drop(5, dropped), true);
  rec.calls[0].gate.resolve(dropped);
  assert.deepEqual(await first, dropped);
  assert.deepEqual(await second, dropped);
  await tick();
  assert.equal(rec.calls.length, 1, 'the stale follow-up never POSTs');
});

test('a follow-up takes the id an earlier run created before it POSTs', async () => {
  const rec = recorder();
  const coordinator = createSaveCoordinator({ run: rec.run });
  const fresh = box();

  const first = coordinator.schedule(9, [fresh], { silent: true });
  // Built while the first POST is in flight: still `id: null`.
  const second = coordinator.schedule(9, [fresh], { silent: true });
  await tick();
  assert.equal(rec.calls[0].input.built.payload[0].id, null);

  // The first run created the row and adopted its id.
  fresh.id = 77;
  rec.calls[0].gate.resolve({ saved: true, ids: [77] });
  await first;
  await tick();

  assert.equal(rec.calls[1].input.built.payload[0].id, 77, 'update in place, not delete+create');
  rec.calls[1].gate.resolve({ saved: true });
  assert.deepEqual(await second, { saved: true });
});
