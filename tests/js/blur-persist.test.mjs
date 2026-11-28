// W2 (S2) blur-persist contract (node --test).
//
// `applyBlurState` keeps the local list and the overlay synchronous, but the
// `POST`/`DELETE /api/images/{id}/blur_regions` write goes through this queue.
// Without it two quick undo/redo presses raced on the network and the slower
// request could land last, leaving the server with the privacy state the user
// had already left.
//
// package.json is CommonJS, so the browser ES module is loaded from a data URL
// (the pattern of tests/js/debug-layer.test.mjs). `blur-persist.js` has no
// imports, so no specifier rewriting is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(
  new URL('../../js/features/blur-persist.js', import.meta.url), 'utf8');
const { createBlurQueue } = await import(
  `data:text/javascript,${encodeURIComponent(source)}`);

/** A promise plus its settle handles, so a test can hold a write open. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** Let every pending microtask run (chained `then` callbacks included). */
const flush = () => new Promise((resolve) => setImmediate(resolve));

const ids = (calls) => calls.map(([, regions]) => regions[0].id);

test('a deferred send runs one write at a time, in FIFO order', async () => {
  const calls = [];
  const gates = [];
  const queue = createBlurQueue({
    send: (imageId, regions) => {
      calls.push([imageId, regions]);
      const gate = deferred();
      gates.push(gate);
      return gate.promise;
    },
  });

  const done = [
    queue.enqueue(1, [{ id: 'a' }]),
    queue.enqueue(1, [{ id: 'b' }]),
    queue.enqueue(1, [{ id: 'c' }]),
  ];

  await flush();
  assert.deepEqual(ids(calls), ['a'], 'only the first write runs while it is open');

  gates[0].resolve();
  await flush();
  assert.deepEqual(ids(calls), ['a', 'b'], 'the second write waits for the first');

  gates[1].resolve();
  await flush();
  assert.deepEqual(ids(calls), ['a', 'b', 'c'], 'the third write waits for the second');

  gates[2].resolve();
  await Promise.all(done);
});

test('a rejected write does not break the chain', async () => {
  const calls = [];
  const queue = createBlurQueue({
    send: async (imageId, regions) => {
      calls.push(regions[0].id);
      if (regions[0].id === 'b') throw new Error('blur write failed');
    },
  });

  const first = queue.enqueue(1, [{ id: 'a' }]);
  const second = queue.enqueue(1, [{ id: 'b' }]);
  const third = queue.enqueue(1, [{ id: 'c' }]);

  await first;
  await assert.rejects(second, /blur write failed/);
  await third;
  assert.deepEqual(calls, ['a', 'b', 'c'], 'the write after the failure still runs');
});

test('the last enqueue is the last write, with the last regions', async () => {
  const calls = [];
  const queue = createBlurQueue({
    send: async (imageId, regions) => { calls.push([imageId, regions]); },
  });

  queue.enqueue(7, [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }]);
  queue.enqueue(7, [{ x: 0.2, y: 0.2, w: 0.2, h: 0.2 }, { x: 0.5, y: 0.5, w: 0.1, h: 0.1 }]);
  const last = queue.enqueue(7, [{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }]);
  await last;

  assert.deepEqual(calls.at(-1), [7, [{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }]]);
  assert.deepEqual(calls.map(([, regions]) => regions.length), [1, 2, 1]);
});
