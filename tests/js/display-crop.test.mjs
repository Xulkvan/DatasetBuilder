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
const { cropFromOriginal, toNormalized, clampPanFor, stageTranslate,
  normalizedRectFromPoints } = mod;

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

// --- manual blur drawing: viewport drag -> 640 space (V16 release fix) ------

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('a drag on a landscape photo starts at the visible top, not y=0', () => {
  // Viewport is 640x360; the photo starts 140 storage-pixels down.
  const r = normalizedRectFromPoints(0, 0, 640, 100, wide, 0, 0, 1);
  assert.ok(near(r.x, 0), r);
  assert.ok(near(r.y, 140 / 640), r);
  assert.ok(near(r.w, 1), r);
  assert.ok(near(r.h, 100 / 640), r);
});

test('a full-viewport drag yields exactly the content rectangle', () => {
  const r = normalizedRectFromPoints(0, 0, 640, 360, wide, 0, 0, 1);
  assert.deepEqual(r, { x: 0, y: 140 / 640, w: 640 / 640, h: 360 / 640 });
});

test('a portrait drag maps through the horizontal padding', () => {
  const r = normalizedRectFromPoints(0, 0, 100, 640, portrait, 0, 0, 1);
  assert.ok(near(r.x, 140 / 640), r);
  assert.ok(near(r.y, 0), r);
  assert.ok(near(r.w, 100 / 640), r);
  assert.ok(near(r.h, 1), r);
});

test('corner order is normalised: dragging up-left is the same rect', () => {
  const a = normalizedRectFromPoints(100, 200, 10, 50, wide, 0, 0, 1);
  const b = normalizedRectFromPoints(10, 50, 100, 200, wide, 0, 0, 1);
  assert.deepEqual(a, b);
});

test('zoom 2 and a pan offset still land in the 640 space', () => {
  // Panned so the visible top-left is the photo's corner.
  const r = normalizedRectFromPoints(40, 20, 42, 22, wide, 40, 20, 2);
  assert.ok(near(r.x, 0), r);
  assert.ok(near(r.y, 140 / 640), r);
  assert.ok(near(r.w, 1 / 640), r);
  assert.ok(near(r.h, 1 / 640), r);
});

test('a drag entirely inside the padding collapses to a zero-width rect', () => {
  // At zoom 0.5 the portrait stage is 180px wide, centred: panX=90 puts the
  // photo edge at viewport x=90, so a drag at x 0..80 is pure letterbox fill.
  const r = normalizedRectFromPoints(0, 200, 80, 300, portrait, 90, 160, 0.5);
  assert.equal(r.w, 0);
  assert.ok(near(r.x, 140 / 640), r);
  assert.ok(r.h > 0, r);
});
