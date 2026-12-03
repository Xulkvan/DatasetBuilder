// Video overlay geometry (node --test).
//
// `package.json` is `"type": "commonjs"`, so the ES module is read as source and
// imported through a `data:text/javascript,` URL, exactly like the other
// contract tests in this directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/video-overlay.js', import.meta.url), 'utf8');
const mod = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);
const { pickKeyframes, lerpBox, indexByAnimalId } = mod;

test('pickKeyframes holds the last frame instead of extrapolating', () => {
  // Regression: frame 25 is past the last annotated frame (20); the overlay must
  // stay on 20, not jump to frame 0 or run past the data.
  assert.deepEqual(pickKeyframes([0, 10, 20], 25), { k1: 20, k2: 20, t: 0 });
});

test('pickKeyframes clamps below the first frame', () => {
  assert.deepEqual(pickKeyframes([0, 10, 20], -5), { k1: 0, k2: 0, t: 0 });
});

test('pickKeyframes on an exact key collapses to one frame', () => {
  const kf = pickKeyframes([0, 10, 20], 10);
  assert.equal(kf.k1, 10);
  assert.equal(kf.k2, 10);
  assert.equal(kf.t, 0);
});

test('pickKeyframes returns the midpoint between neighbours', () => {
  const kf = pickKeyframes([0, 10, 20], 5);
  assert.equal(kf.k1, 0);
  assert.equal(kf.k2, 10);
  assert.equal(kf.t, 0.5);
});

test('pickKeyframes with a single key never interpolates', () => {
  assert.deepEqual(pickKeyframes([7], 3), { k1: 7, k2: 7, t: 0 });
  assert.deepEqual(pickKeyframes([7], 7), { k1: 7, k2: 7, t: 0 });
  assert.deepEqual(pickKeyframes([7], 99), { k1: 7, k2: 7, t: 0 });
});

test('pickKeyframes returns null for an empty list', () => {
  assert.equal(pickKeyframes([], 0), null);
});

test('pickKeyframes never returns k2 below k1', () => {
  const keys = [0, 4, 9, 17, 30];
  for (let frame = -2; frame <= 32; frame += 0.5) {
    const kf = pickKeyframes(keys, frame);
    assert.ok(kf);
    assert.ok(kf.k2 >= kf.k1, `frame ${frame}: k2 ${kf.k2} < k1 ${kf.k1}`);
    assert.ok(kf.t >= 0 && kf.t <= 1, `frame ${frame}: t ${kf.t} outside 0..1`);
  }
});

test('indexByAnimalId skips missing ids and keeps the first duplicate', () => {
  const byId = indexByAnimalId([
    { animal_id: null, label: 'null' },
    { animal_id: undefined, label: 'undefined' },
    { animal_id: 3, label: 'first' },
    { animal_id: 3, label: 'second' },
    { animal_id: Number.NaN, label: 'nan' },
    { animal_id: Number.POSITIVE_INFINITY, label: 'infinity' },
    { label: 'absent' },
  ]);
  assert.equal(byId.size, 1);
  assert.equal(byId.get(3).label, 'first');
});

test('lerpBox interpolates every component at 0, 0.5 and 1', () => {
  const a = { x: 0, y: 1, w: 2, h: 4 };
  const b = { x: 1, y: 3, w: 4, h: 8 };
  assert.deepEqual(lerpBox(a, b, 0), a);
  assert.deepEqual(lerpBox(a, b, 0.5), { x: 0.5, y: 2, w: 3, h: 6 });
  assert.deepEqual(lerpBox(a, b, 1), b);
});