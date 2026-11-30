// Right-click keypoint hit-test (V16 release fix).
//
// The pointer is mapped with `toNormalized` (crop + pan + zoom), then compared
// to keypoints in the same normalized space. Before the fix the hit-test used
// `(vx - panX) / zoom` in pixels, so on a cropped photo it deleted the wrong
// point — or the last point on a miss.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const cropSource = await readFile(
  new URL('../../js/features/display-crop.js', import.meta.url), 'utf8');
const hitSource = await readFile(
  new URL('../../js/features/keypoint-hit.js', import.meta.url), 'utf8');
const cropMod = await import(`data:text/javascript,${encodeURIComponent(cropSource)}`);
const hitMod = await import(`data:text/javascript,${encodeURIComponent(hitSource)}`);
const { toNormalized } = cropMod;
const { nearestKeypointIndex } = hitMod;

const wide = { padX: 0, padY: 140, width: 640, height: 360 };   // 16:9
const portrait = { padX: 140, padY: 0, width: 360, height: 640 }; // 9:16
const THRESHOLD = 12 / 640;                                    // zoom 1

/** Viewport pixel (what the pointer event gives) -> normalized click. */
function click(vx, vy, crop, panX, panY, zoom) {
  return toNormalized(vx, vy, crop, panX, panY, zoom);
}

test('landscape: the keypoint under the pointer is found, not last', () => {
  const kps = [
    { x: 0.5, y: 140 / 640 },   // where the visible top of the photo is
    { x: 0.9, y: 0.9 },
  ];
  const p = click(320, 0, wide, 0, 0, 1);      // viewport top centre
  assert.equal(nearestKeypointIndex(p.x, p.y, kps, THRESHOLD), 0);
});

test('portrait: the crop offset is applied before the comparison', () => {
  const kps = [
    { x: 140 / 640, y: 0.5 },   // photo left edge at the middle height
    { x: 0.5, y: 0.5 },
  ];
  const p = click(0, 320, portrait, 0, 0, 1);
  assert.equal(nearestKeypointIndex(p.x, p.y, kps, THRESHOLD), 0);
});

test('zoom 2 and a pan offset still pick the right point', () => {
  const kps = [
    { x: 0.1, y: 140 / 640 },
    { x: 0.5, y: 0.5 },
  ];
  // Panned and zoomed so normalized (0.1, 140/640) sits under (168, 20).
  const panX = 40, panY = 20, zoom = 2;
  const p = click(168, 20, wide, panX, panY, zoom);
  assert.ok(Math.abs(p.x - 0.1) < 1e-9, p);
  assert.equal(nearestKeypointIndex(p.x, p.y, kps, (12 / zoom) / 640), 0);
});

test('a far click returns -1 so the miss keeps its old last-point behaviour', () => {
  const kps = [{ x: 0.1, y: 0.1 }];
  const p = click(600, 350, wide, 0, 0, 1);
  assert.equal(nearestKeypointIndex(p.x, p.y, kps, THRESHOLD), -1);
});

test('the nearest of two close points wins', () => {
  const kps = [{ x: 0.5, y: 0.5 }, { x: 0.5005, y: 0.5 }];
  assert.equal(nearestKeypointIndex(0.5004, 0.5, kps, THRESHOLD), 1);
});
