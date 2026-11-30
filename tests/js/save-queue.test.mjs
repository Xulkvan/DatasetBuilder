// W3.3 save queue contract (node --test).
//
// Two `saveAnnotations()` calls could overlap: a double-clicked Save, a held
// Ctrl+S, or two quick image switches (each runs its own autosave). Both POSTs
// carried the same revision and each created a row for a box that had lost its
// id, so the image ended with two identical annotations. The queue allows one
// run at a time and folds a call that arrives mid-run into a single follow-up.
//
// The module has no imports, so it loads straight from a data URL. The runner is
// started in a microtask (so a synchronous throw still becomes a rejection),
// hence `tick()` before asserting on the recorded calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/save-queue.js', import.meta.url), 'utf8');
const { createSaveQueue } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

const tick = () => new Promise((resolve) => setImmediate(resolve));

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
  let inFlight = 0;
  let maxInFlight = 0;
  const run = (key, input) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const gate = deferred();
    calls.push({ key, input, gate });
    return gate.promise.finally(() => { inFlight -= 1; });
  };
  return { run, calls, maxInFlight: () => maxInFlight };
}

test('one save runs at a time, even when two are requested at once', async () => {
  const rec = recorder();
  const queue = createSaveQueue({ run: rec.run });

  const first = queue.schedule(1, { silent: true });
  const second = queue.schedule(1, { silent: true });
  assert.equal(queue.pending(), 1, 'the second call is queued, not started');
  await tick();
  assert.equal(rec.calls.length, 1, 'only one POST is on the wire');

  rec.calls[0].gate.resolve({ revision: 2 });
  await first;
  await tick();
  assert.equal(rec.calls.length, 2, 'the queued call becomes one follow-up');

  rec.calls[1].gate.resolve({ revision: 3 });
  await second;
  assert.equal(rec.maxInFlight(), 1, 'never two POSTs in flight');
});

test('rapid calls coalesce into at most one follow-up with the latest input', async () => {
  const rec = recorder();
  const queue = createSaveQueue({ run: rec.run });

  const first = queue.schedule(1, { silent: false });
  const second = queue.schedule(1, { silent: false });
  const third = queue.schedule(1, { silent: false });
  assert.equal(queue.pending(), 1, 'three calls, one queued follow-up');

  await tick();
  rec.calls[0].gate.resolve('first-result');
  assert.equal(await first, 'first-result');

  await tick();
  assert.equal(rec.calls.length, 2, 'two runs in total, not three');
  assert.equal(queue.pending(), 0);

  rec.calls[1].gate.resolve('second-result');
  // Every caller gets the result of the save that includes its state.
  assert.equal(await second, 'second-result');
  assert.equal(await third, 'second-result');
});

test('the merge hook decides which input the follow-up carries', async () => {
  const rec = recorder();
  const queue = createSaveQueue({
    run: rec.run,
    merge: (previous, next) => ({ silent: previous.silent && next.silent }),
  });

  const first = queue.schedule(7, { silent: true });
  const second = queue.schedule(7, { silent: false });
  await tick();
  assert.deepEqual(rec.calls[0].input, { silent: true });

  rec.calls[0].gate.resolve(1);
  await first;
  await tick();
  // A non-silent Save clicked while an autosave runs must still report back.
  assert.deepEqual(rec.calls[1].input, { silent: false });

  rec.calls[1].gate.resolve(2);
  assert.equal(await second, 2);
});

test('a failed run rejects its caller and does not strand the queue', async () => {
  const rec = recorder();
  const queue = createSaveQueue({ run: rec.run });
  const boom = new Error('409 conflict');

  const first = queue.schedule(1, { silent: true });
  const second = queue.schedule(1, { silent: true });
  await tick();
  rec.calls[0].gate.reject(boom);
  await assert.rejects(first, /409 conflict/);

  await tick();
  assert.equal(rec.calls.length, 2, 'the follow-up still runs');
  rec.calls[1].gate.reject(boom);
  await assert.rejects(second, /409 conflict/);
  assert.equal(queue.busy(), false);

  // And the queue is usable again.
  const third = queue.schedule(1, { silent: true });
  await tick();
  rec.calls[2].gate.resolve('ok');
  assert.equal(await third, 'ok');
});

test('a synchronous throw from the runner becomes a rejection', async () => {
  const queue = createSaveQueue({
    run: () => { throw new Error('sync boom'); },
  });
  await assert.rejects(queue.schedule(1, {}), /sync boom/);
  assert.equal(queue.busy(), false);
});

test('different images are queued in order and never merged', async () => {
  const rec = recorder();
  const queue = createSaveQueue({ run: rec.run });

  const a = queue.schedule(1, { silent: true });
  const b = queue.schedule(2, { silent: true });
  const a2 = queue.schedule(1, { silent: false });
  assert.equal(queue.pending(), 2, 'one follow-up per image');

  await tick();
  rec.calls[0].gate.resolve('a1');
  assert.equal(await a, 'a1');
  await tick();
  assert.equal(rec.calls.length, 2);
  assert.equal(rec.calls[1].key, 2, 'image 2 saves before image 1 repeats');

  rec.calls[1].gate.resolve('b1');
  assert.equal(await b, 'b1');
  await tick();
  assert.equal(rec.calls[2].key, 1);
  assert.deepEqual(rec.calls[2].input, { silent: false });

  rec.calls[2].gate.resolve('a2');
  assert.equal(await a2, 'a2');
  assert.equal(rec.maxInFlight(), 1);
});

test('a caller that arrives after the run settled starts a fresh run', async () => {
  const rec = recorder();
  const queue = createSaveQueue({ run: rec.run });

  const first = queue.schedule(1, { silent: true });
  await tick();
  rec.calls[0].gate.resolve('one');
  await first;
  await tick();
  assert.equal(queue.busy(), false);
  assert.equal(queue.pending(), 0);

  const second = queue.schedule(1, { silent: true });
  await tick();
  assert.equal(rec.calls.length, 2);
  rec.calls[1].gate.resolve('two');
  assert.equal(await second, 'two');
});

test('drop settles a queued follow-up with the given result and never runs it', async () => {
  const rec = recorder();
  const queue = createSaveQueue({ run: rec.run });

  const first = queue.schedule(1, { silent: true });
  const second = queue.schedule(1, { silent: true });
  await tick();
  assert.equal(queue.pending(), 1);

  // The run it followed lost a revision race; replaying the snapshot would
  // overwrite the save that won.
  assert.equal(queue.drop(1, 'conflict'), true);
  assert.equal(queue.drop(1, 'conflict'), false, 'nothing left to drop');

  rec.calls[0].gate.resolve('first');
  assert.equal(await first, 'first');
  assert.equal(await second, 'conflict');
  await tick();
  assert.equal(rec.calls.length, 1, 'the dropped follow-up never ran');
});
