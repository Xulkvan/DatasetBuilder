// W6 drag geometry contract (node --test).
//
// The numbers that make a drag feel physical live in one pure module:
// the 6px threshold from `motion-spec.md` §3, the 24px magnetic snap, the 12px
// auto-scroll zone. Keeping them pure means the feel constants are reviewable
// and cannot drift between the pointer path and the keyboard path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/drag-geometry.js', import.meta.url), 'utf8');
const mod = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);
const {
  DRAG_THRESHOLD, SNAP_DISTANCE, EDGE_ZONE, MAX_TILT,
  exceedsThreshold, distanceToRect, isSnapTarget, snapPoint,
  edgeScrollSpeed, tiltForVelocity, ghostPoint,
} = mod;

test('the feel constants match motion-spec §3', () => {
  assert.equal(DRAG_THRESHOLD, 6);
  assert.equal(SNAP_DISTANCE, 24);
  assert.equal(EDGE_ZONE, 12);
  assert.equal(MAX_TILT, 1.5);
});

test('a press becomes a drag only past the 6px threshold', () => {
  assert.equal(exceedsThreshold(0, 0), false);
  assert.equal(exceedsThreshold(5, 0), false);
  assert.equal(exceedsThreshold(0, -5), false);
  assert.equal(exceedsThreshold(6, 0), true);
  assert.equal(exceedsThreshold(4, 4), false, 'Euclidean distance, not per-axis');
  assert.equal(exceedsThreshold(5, 5), true);
});

test('distanceToRect is zero inside and Euclidean outside', () => {
  const rect = { left: 10, top: 20, width: 100, height: 40 };
  assert.equal(distanceToRect(50, 40, rect), 0);
  assert.equal(distanceToRect(5, 40, rect), 5);
  assert.equal(distanceToRect(50, 15, rect), 5);
  assert.equal(distanceToRect(0, 0, rect), Math.hypot(10, 20));
});

test('the bin snaps within 24px of its centre, not its edge', () => {
  const rect = { left: 0, top: 0, width: 28, height: 28 };
  assert.equal(isSnapTarget(14, 14, rect), true);
  assert.equal(isSnapTarget(14, 14 + 23, rect), true);
  assert.equal(isSnapTarget(14, 14 + 25, rect), false);
});

test('snapPoint eases toward the bin by the remaining distance', () => {
  const centre = { x: 14, y: 14 };
  assert.deepEqual(snapPoint(20, 20, centre, 0.5), { x: 17, y: 17 });
  assert.deepEqual(snapPoint(14, 14, centre, 0.5), { x: 14, y: 14 });
});

test('auto-scroll starts in the 12px edge zone and is proportional', () => {
  // List from y=100 to y=500, pointer at the top edge.
  assert.equal(edgeScrollSpeed(250, 100, 500), 0, 'middle of the list does not scroll');
  assert.ok(edgeScrollSpeed(101, 100, 500) < 0, 'near the top scrolls up');
  assert.ok(edgeScrollSpeed(499, 100, 500) > 0, 'near the bottom scrolls down');
  const near = Math.abs(edgeScrollSpeed(103, 100, 500));
  const far = Math.abs(edgeScrollSpeed(110, 100, 500));
  assert.ok(near > far, 'closer to the edge scrolls faster');
  assert.ok(Math.abs(edgeScrollSpeed(100, 100, 500)) <= 18);
});

test('tilt is capped at 1.5 degrees in both directions', () => {
  assert.equal(tiltForVelocity(0), 0);
  assert.equal(tiltForVelocity(1000), MAX_TILT);
  assert.equal(tiltForVelocity(-1000), -MAX_TILT);
  assert.ok(tiltForVelocity(100) > 0 && tiltForVelocity(100) < MAX_TILT);
});

test('the ghost keeps the grab offset and never jumps to the cursor', () => {
  assert.deepEqual(ghostPoint({ x: 300, y: 200 }, { x: 40, y: 12 }), { x: 260, y: 188 });
});
