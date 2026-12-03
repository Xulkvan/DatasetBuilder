// V16.1.0 canvas auto-fit contract (node --test).
//
// The viewport is the visible crop drawn at a base `fit` scale; the user zoom is
// a factor on top of it. These helpers are pure, so the invariants from the plan
// (§3) are checked without a DOM. Like display-crop.test.mjs, the source is
// loaded through a `data:` URL because package.json declares `"type": "commonjs"`
// and the app modules are ESM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/canvas-fit.js', import.meta.url), 'utf8');
const mod = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);
const { fitForAvailable, effectiveScale, anchorFromPan, panForAnchor } = mod;

const square = { padX: 0, padY: 0, width: 640, height: 640 };
const wide = { padX: 0, padY: 140, width: 640, height: 360 };
const tall = { padX: 140, padY: 0, width: 360, height: 640 };

test('fit fills the shorter axis', () => {
  assert.deepEqual(fitForAvailable(wide, 800, 800), { fit: 1.25, width: 800, height: 450 });
  assert.equal(fitForAvailable(square, 1000, 1000).fit, 1.5625);
  assert.deepEqual(fitForAvailable(tall, 800, 400), { fit: 0.625, width: 225, height: 400 });
});

test('fit never exceeds 2x', () => {
  assert.deepEqual(fitForAvailable(square, 4000, 4000), { fit: 2, width: 1280, height: 1280 });
});

test('fit floors at 0.1 and returns 0 for a degenerate area', () => {
  assert.equal(fitForAvailable(square, 64, 64).fit, 0.1);
  assert.deepEqual(fitForAvailable(square, 0, 800), { fit: 0, width: 0, height: 0 });
  assert.deepEqual(fitForAvailable(square, 800, 0), { fit: 0, width: 0, height: 0 });
  assert.deepEqual(fitForAvailable(square, -5, -5), { fit: 0, width: 0, height: 0 });
});

test('effective scale multiplies fit by the user zoom', () => {
  assert.equal(effectiveScale(0.75, 2), 1.5);
  assert.equal(effectiveScale(1.25, 1), 1.25);
});

test('anchor and pan are inverse at any fit', () => {
  const a = anchorFromPan(wide, 480, 270, 0.75, 0, 0);
  assert.deepEqual(a, { x: 320, y: 320 });           // crop centre in 640 space
  const p = panForAnchor(wide, 480, 270, 1.5, a.x, a.y);
  assert.deepEqual(p, { x: -240, y: -135 });          // centred at zoom 2
  const back = anchorFromPan(wide, 480, 270, 1.5, p.x, p.y);
  assert.ok(Math.abs(back.x - a.x) < 1e-9 && Math.abs(back.y - a.y) < 1e-9);
});