// W5 canvas crop contract (node --test).
//
// The canvas keeps the 640 storage space; the crop is a viewport transform:
// the stage is shifted by -pad*zoom and the viewport is the visible rectangle.
// These functions are pure so the round trip can be tested without a DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/display-crop.js', import.meta.url), 'utf8');
const mod = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);
const { cropFromOriginal, toNormalized, clampPanFor, stageTranslate } = mod;

const wide = { padX: 0, padY: 140, width: 640, height: 360 };   // 16:9
const portrait = { padX: 140, padY: 0, width: 360, height: 640 }; // 9:16
const full = { padX: 0, padY: 0, width: 640, height: 640 };

test('cropFromOriginal mirrors the letterbox', () => {
  assert.deepEqual(cropFromOriginal(1920, 1080), wide);
  assert.deepEqual(cropFromOriginal(1080, 1920), portrait);
  assert.deepEqual(cropFromOriginal(640, 640), full);
  assert.deepEqual(cropFromOriginal(800, 600),
    { padX: 0, padY: 80, width: 640, height: 480 });
  assert.deepEqual(cropFromOriginal(100, 4000),
    { padX: 312, padY: 0, width: 16, height: 640 });
});

test('legacy rows without original dimensions show the full frame', () => {
  assert.deepEqual(cropFromOriginal(null, null), full);
  assert.deepEqual(cropFromOriginal(0, 1080), full);
  assert.deepEqual(cropFromOriginal(undefined, undefined), full);
});

test('viewport corners map to the stored 640 space', () => {
  const p = toNormalized(0, 0, wide, 0, 0, 1);
  assert.equal(p.x, 0);
  assert.ok(Math.abs(p.y - 140 / 640) < 1e-9);

  const q = toNormalized(640, 360, wide, 0, 0, 1);
  assert.equal(q.x, 1);
  assert.ok(Math.abs(q.y - 500 / 640) < 1e-9);

  const r = toNormalized(180, 0, portrait, 0, 0, 1);
  assert.ok(Math.abs(r.x - 320 / 640) < 1e-9);
  assert.equal(r.y, 0);
});

test('pan and zoom are honoured in the pointer mapping', () => {
  // zoom 2, panned so the crop top-left sits at (40, 20)
  const p = toNormalized(40, 20, wide, 40, 20, 2);
  assert.equal(p.x, 0);
  assert.ok(Math.abs(p.y - 140 / 640) < 1e-9);

  // one viewport pixel at zoom 2 is 1/2 of a 640-space pixel
  const q = toNormalized(42, 22, wide, 40, 20, 2);
  assert.ok(Math.abs(q.x - 1 / 640) < 1e-9);
});

test('clampPanFor centres small content and locks panned content', () => {
  assert.deepEqual(clampPanFor(0, 0, wide, 1), { x: 0, y: 0 });
  assert.deepEqual(clampPanFor(999, -999, wide, 0.5),
    { x: 160, y: 90 });
  assert.deepEqual(clampPanFor(999, -999, wide, 2),
    { x: 0, y: -360 });
  assert.deepEqual(clampPanFor(-9999, 9999, wide, 2),
    { x: -640, y: 0 });
});

test('stageTranslate removes the letterbox padding before scaling', () => {
  assert.deepEqual(stageTranslate(0, 0, wide, 1), { x: 0, y: -140 });
  assert.deepEqual(stageTranslate(10, 20, wide, 2), { x: 10, y: -260 });
  assert.deepEqual(stageTranslate(0, 0, full, 1), { x: 0, y: 0 });
});
