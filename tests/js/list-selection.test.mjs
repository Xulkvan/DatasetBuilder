// W7.1 select-all sync contract (node --test).
//
// The sidebar list repaints only when the visible window of rows changes
// (virtual scroll). While it does not, `renderImageList` syncs the rows it
// already painted — and that sync used to carry the `.active` class only, so
// "select all" checked the header and left every rendered row unchecked.
//
// `syncVisibleChecks` / `syncVisibleRows` are the fix and are pure DOM, so the
// behaviour is locked here with structural fakes; the real list is exercised by
// the select-all scenario in tests/e2e/v16-fixes.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/list-selection.js', import.meta.url), 'utf8');
const { syncVisibleChecks, syncVisibleRows } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

/**
 * A row shaped like the ones `renderImageList` builds, without a DOM library.
 * `writes` counts assignments to the checkbox, so a redundant write is visible.
 */
function row(imageId, { section = false, checkbox = true, checked = false, active = false } = {}) {
  const classes = new Set();
  if (section) classes.add('section-row');
  if (active) classes.add('active');
  const state = { writes: 0 };
  let value = checked;
  const input = {
    get checked() { return value; },
    set checked(next) { state.writes += 1; value = next; },
  };
  return {
    state,
    classes,
    dataset: imageId === null ? {} : { imageId: String(imageId) },
    classList: {
      contains: (token) => classes.has(token),
      toggle: (token, force) => {
        const on = force === undefined ? !classes.has(token) : force;
        if (on) classes.add(token); else classes.delete(token);
      },
    },
    querySelector: (selector) => (selector === '.img-check' && checkbox ? input : null),
    get checked() { return value; },
  };
}

function inner(rows) {
  return { querySelectorAll: (selector) => (selector === '.img-row' ? rows : []) };
}

test('select all checks every rendered row', () => {
  const rows = [row(1), row(2), row(3)];
  syncVisibleChecks(inner(rows), new Set([1, 2, 3]));
  assert.deepEqual(rows.map((r) => r.checked), [true, true, true]);
});

test('clearing the selection unchecks rows that were checked', () => {
  const rows = [row(1, { checked: true }), row(2, { checked: true })];
  syncVisibleChecks(inner(rows), new Set());
  assert.deepEqual(rows.map((r) => r.checked), [false, false]);
});

test('a partial selection checks only the selected rows', () => {
  const rows = [row(1), row(2), row(3, { checked: true })];
  syncVisibleChecks(inner(rows), new Set([1]));
  assert.deepEqual(rows.map((r) => r.checked), [true, false, false]);
});

test('ids compare as strings: the set holds numbers, dataset holds strings', () => {
  const rows = [row('7'), row('8')];
  syncVisibleChecks(inner(rows), new Set([7]));
  assert.deepEqual(rows.map((r) => r.checked), [true, false]);
});

test('section rows and checkbox-less project rows are skipped', () => {
  const section = row('sJan', { section: true, checkbox: false });
  const project = row('p4', { checkbox: false });
  const image = row(5);
  syncVisibleChecks(inner([section, project, image]), new Set([5]));
  assert.equal(image.checked, true);
  assert.equal(section.checked, false);
  assert.equal(project.checked, false);
});

test('an already-correct row is not written again', () => {
  const rows = [row(1, { checked: true }), row(2, { checked: true })];
  syncVisibleChecks(inner(rows), new Set([1]));
  assert.equal(rows[0].state.writes, 0, 'the checked row is left untouched');
  assert.equal(rows[1].state.writes, 1, 'the stale row is corrected once');
});

test('syncVisibleRows moves the active row and syncs the checks in one call', () => {
  const rows = [row(1, { active: true }), row(2), row(3)];
  syncVisibleRows(inner(rows), new Set([2, 3]), 2);
  assert.deepEqual(rows.map((r) => r.checked), [false, true, true]);
  assert.deepEqual(rows.map((r) => r.classes.has('active')), [false, true, false]);
});

test('syncVisibleRows with no open image leaves no active row', () => {
  const rows = [row(1, { active: true }), row(2)];
  syncVisibleRows(inner(rows), new Set(), null);
  assert.deepEqual(rows.map((r) => r.classes.has('active')), [false, false]);
});

test('a missing container is a no-op', () => {
  assert.doesNotThrow(() => syncVisibleRows(null, new Set([1]), 1));
  assert.doesNotThrow(() => syncVisibleChecks(undefined, new Set([1])));
});
