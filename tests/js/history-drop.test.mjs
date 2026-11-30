// P2-053 — `historyStore.drop()` must be wired to the permanent delete.
//
// The store keeps one stack per image id. A permanently deleted image never
// comes back, but SQLite can hand its rowid to the next upload in the same
// session; without the drop, `enter()` would revive the deleted frame's stack
// and one Ctrl+Z would paint its boxes onto another photo.
//
// The store itself is covered by `annotation-history.test.mjs`; this file pins
// the helper that both delete paths call, and the wiring in `js/main.js`.
// package.json is CommonJS, so the browser ES modules load from data URLs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/annotation-history.js', import.meta.url), 'utf8');
const { createHistoryStore, dropImageHistory } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

const state = (id) => ({ boxes: [{ id }], blur: [] });

test('a single id forgets its stack and reports one entry', () => {
  const store = createHistoryStore();
  store.enter(7, state(0));
  store.enter(8, state(0));
  assert.equal(dropImageHistory(store, 7), 1);
  assert.equal(store.index(7), -1);
  assert.equal(store.index(8), 0, 'the other image keeps its stack');
});

test('a batch drops every id it was given', () => {
  const store = createHistoryStore();
  for (const id of [1, 2, 3]) store.enter(id, state(0));
  assert.equal(dropImageHistory(store, [1, 3]), 2);
  assert.deepEqual([1, 2, 3].map((id) => store.index(id)), [-1, 0, -1]);
});

test('unknown ids and null are harmless', () => {
  const store = createHistoryStore();
  store.enter(5, state(0));
  assert.equal(dropImageHistory(store, 99), 0);
  assert.equal(dropImageHistory(store, [null, 99]), 0);
  assert.equal(store.index(5), 0);
});

test('a numeric id also clears a stack entered under its string form', () => {
  // `State.currentImageId` is the numeric API id, but a caller may hold the id
  // as a string (`dataset.imageId`, a JSON round trip): both spellings address
  // the same image.
  const numeric = createHistoryStore();
  numeric.enter(7, state(0));
  assert.equal(dropImageHistory(numeric, '7'), 1);

  const textual = createHistoryStore();
  textual.enter('7', state(0));
  assert.equal(dropImageHistory(textual, 7), 1);

  // The image that came back with a reused id starts clean and Ctrl+Z cannot
  // resurrect the deleted frame's boxes.
  textual.enter(7, state(1));
  assert.equal(textual.canUndo(7), false);
  assert.equal(textual.undo(7), null);
});

test('both permanent-delete paths call the helper after a successful response', async () => {
  const main = await readFile(new URL('../../js/main.js', import.meta.url), 'utf8');
  const body = (name) => {
    const start = main.indexOf(`async function ${name}(`);
    assert.ok(start > 0, `${name} moved; update this guard`);
    const end = main.indexOf('\n}', start);
    return main.slice(start, end);
  };

  const single = body('permanentDelete');
  const apiCall = single.indexOf('/permanent`');
  const drop = single.indexOf('dropImageHistory(historyStore, id)');
  assert.ok(apiCall > 0, 'permanentDelete must call the permanent endpoint');
  assert.ok(drop > apiCall, 'the drop must follow the successful DELETE');
  assert.ok(drop < single.indexOf('catch'), 'the drop runs on success, not in catch');

  const batch = body('confirmBatchPermanentDelete');
  const batchCall = batch.indexOf('/batch_permanent_delete');
  const batchDrop = batch.indexOf('dropImageHistory(historyStore, Array.from(selectedForDelete))');
  assert.ok(batchCall > 0, 'the batch path must call the batch endpoint');
  assert.ok(batchDrop > batchCall, 'the drop must follow the successful batch DELETE');

  assert.ok(
    main.includes("import { createHistoryStore, dropImageHistory } from './features/annotation-history.js'"),
    'the helper must be imported on the existing import line (main.js does not grow)',
  );
});
