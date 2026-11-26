// Annotation history store contract (W2.1, items 11 and 22).
//
// The store is pure: boxes and blur share one bounded per-image stack. These
// tests pin undo/redo, dedupe, the limit, redo-branch truncation, blur
// restoration and the "never hand out a live reference" rule. package.json is
// CommonJS, so the browser ES module is loaded from a data URL — the same
// pattern as tests/js/shell-title.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/annotation-history.js', import.meta.url), 'utf8');
const { createHistoryStore } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

const IMG = 'img-1';

const state = (id, blur = []) => ({
  boxes: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: 'pig', confidence: null, frozen: false, behavior: null, animal_id: null, keypoints: [], id }],
  blur,
});
const blurRegion = (x) => ({ x, y: 0.1, w: 0.2, h: 0.2 });

test('enter seeds one state; push/undo/redo walk it', () => {
  const store = createHistoryStore();
  store.enter(IMG, state(0));
  assert.equal(store.index(IMG), 0);
  assert.equal(store.canUndo(IMG), false);
  assert.equal(store.canRedo(IMG), false);
  assert.equal(store.undo(IMG), null);
  assert.equal(store.redo(IMG), null);

  store.push(IMG, state(1));
  store.push(IMG, state(2));
  assert.deepEqual([store.canUndo(IMG), store.canRedo(IMG)], [true, false]);

  const back = store.undo(IMG);
  assert.equal(back.boxes[0].id, 1);
  assert.equal(store.index(IMG), 1);
  assert.equal(store.canRedo(IMG), true);

  const forward = store.redo(IMG);
  assert.equal(forward.boxes[0].id, 2);
  assert.equal(store.canRedo(IMG), false);
});

test('unknown images have no stack', () => {
  const store = createHistoryStore();
  assert.equal(store.index('nope'), -1);
  assert.equal(store.canUndo('nope'), false);
  assert.equal(store.canRedo('nope'), false);
  assert.equal(store.undo('nope'), null);
  assert.equal(store.redo('nope'), null);
});

test('push dedupes by deep equality, ignoring key order', () => {
  const store = createHistoryStore();
  store.enter(IMG, { boxes: [{ b: 2, a: 1 }], blur: [] });
  store.push(IMG, { boxes: [{ a: 1, b: 2 }], blur: [] });
  assert.equal(store.index(IMG), 0);
  assert.equal(store.canUndo(IMG), false);
});

test('the limit drops the oldest states and keeps the newest', () => {
  const store = createHistoryStore({ limit: 3 });
  store.enter(IMG, state(0));
  for (let i = 1; i <= 5; i += 1) store.push(IMG, state(i));
  assert.equal(store.index(IMG), 2);
  assert.equal(store.undo(IMG).boxes[0].id, 4);
  assert.equal(store.undo(IMG).boxes[0].id, 3);
  assert.equal(store.undo(IMG), null);
});

test('a push after undo truncates the redo branch', () => {
  const store = createHistoryStore();
  store.enter(IMG, state(0));
  store.push(IMG, state(1));
  store.push(IMG, state(2));
  store.undo(IMG);
  store.push(IMG, state(9));
  assert.equal(store.canRedo(IMG), false);
  assert.equal(store.redo(IMG), null);
  assert.equal(store.undo(IMG).boxes[0].id, 1);
});

test('a blur-only change is its own undo step', () => {
  const store = createHistoryStore();
  store.enter(IMG, state(0));
  store.push(IMG, state(0, [blurRegion(0.1)]));
  store.push(IMG, state(1, [blurRegion(0.1)]));

  // Undo the box edit: the blur region added before it stays applied.
  const afterBoxUndo = store.undo(IMG);
  assert.equal(afterBoxUndo.boxes[0].id, 0);
  assert.deepEqual(afterBoxUndo.blur, [blurRegion(0.1)]);

  // Undo the blur edit: the region list is gone.
  const afterBlurUndo = store.undo(IMG);
  assert.equal(afterBlurUndo.boxes[0].id, 0);
  assert.deepEqual(afterBlurUndo.blur, []);

  const redoneBlur = store.redo(IMG);
  assert.equal(redoneBlur.boxes[0].id, 0);
  assert.deepEqual(redoneBlur.blur, [blurRegion(0.1)]);
});

test('replaceAndPush reverts autolabel to the pre-autolabel boxes', () => {
  const store = createHistoryStore();
  const before = state(0, [blurRegion(0.5)]);
  store.enter(IMG, before);
  store.replaceAndPush(IMG, before, state(7, [blurRegion(0.5)]));
  assert.equal(store.canUndo(IMG), true);
  const back = store.undo(IMG);
  assert.equal(back.boxes[0].id, 0);
  assert.deepEqual(back.blur, [blurRegion(0.5)]);
  assert.equal(store.redo(IMG).boxes[0].id, 7);
});

test('replaceAndPush inserts the before state when the current one drifted', () => {
  const store = createHistoryStore();
  store.enter(IMG, state(0));
  store.replaceAndPush(IMG, state(0), state(4));
  assert.equal(store.undo(IMG).boxes[0].id, 0);
  assert.equal(store.undo(IMG), null);
});

test('re-entering keeps the stack and re-seeds the newest blur list', () => {
  const store = createHistoryStore();
  store.enter(IMG, state(0));
  store.push(IMG, state(1));
  store.undo(IMG);
  // The blur list loads after the annotations: the newest state must be
  // refreshed, not turned into a new undo step.
  store.enter(IMG, state(1, [blurRegion(0.2)]));
  assert.equal(store.index(IMG), 1);
  assert.equal(store.canUndo(IMG), true);
  assert.deepEqual(store.undo(IMG).blur, []);
  assert.deepEqual(store.redo(IMG).blur, [blurRegion(0.2)]);
  assert.equal(store.canRedo(IMG), false);
});

test('re-entering never rewrites a newest state whose boxes moved on', () => {
  const store = createHistoryStore();
  store.enter(IMG, state(0));
  store.push(IMG, state(1));
  store.enter(IMG, state(2));
  assert.equal(store.redo(IMG), null);
  assert.equal(store.undo(IMG).boxes[0].id, 0);
});

test('states are cloned in and out', () => {
  const store = createHistoryStore();
  const seed = state(0);
  store.enter(IMG, seed);
  seed.boxes[0].id = 99;
  assert.equal(store.undo(IMG), null);

  store.push(IMG, state(1));
  const back = store.undo(IMG);
  back.boxes[0].id = 42;
  back.blur.push(blurRegion(0.9));
  const forward = store.redo(IMG);
  assert.equal(forward.boxes[0].id, 1);
  assert.deepEqual(forward.blur, []);
});

test('drop forgets a permanently removed image', () => {
  const store = createHistoryStore();
  store.enter(IMG, state(0));
  store.push(IMG, state(1));
  assert.equal(store.drop(IMG), true);
  assert.equal(store.index(IMG), -1);
  assert.equal(store.canUndo(IMG), false);
  assert.equal(store.drop(IMG), false);
});

test('stacks are independent per image', () => {
  const store = createHistoryStore();
  store.enter('a', state(0));
  store.push('a', state(1));
  store.enter('b', state(5));
  assert.equal(store.canUndo('a'), true);
  assert.equal(store.canUndo('b'), false);
  assert.equal(store.index('a'), 1);
  assert.equal(store.index('b'), 0);
});

test('a custom clone is used for every state in and out', () => {
  let calls = 0;
  const clone = (value) => {
    calls += 1;
    return JSON.parse(JSON.stringify(value));
  };
  const store = createHistoryStore({ clone });
  store.enter(IMG, state(0));
  store.push(IMG, state(1));
  store.undo(IMG);
  store.redo(IMG);
  assert.equal(calls, 4);
});
