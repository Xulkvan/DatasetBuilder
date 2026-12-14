// S1 step 5 — the list focus ring follows the frame that is now open.
//
// `renderImageList` / `syncVisibleRows` move `.active` to the frame that `←`/`→`
// or N/P just opened, while the frozen `js/features/w2a/list-keyboard.js` keeps
// the roving tab stop where the user left it. The blue focus ring therefore
// stayed on the previous row.
//
// `shouldMoveFocus` is the whole decision, and it has to be conservative: focus
// that sits on the canvas, on a row checkbox or on a row action belongs to the
// user and must never be taken away. The module has no imports, so the real
// source is loaded here and the predicate is exercised with row-shaped fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/list-focus-follow.js', import.meta.url), 'utf8');
const { shouldMoveFocus } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

/** A list row shaped like the ones `renderImageList` builds. */
function row(imageId, { active = false } = {}) {
  const classes = new Set(['img-row']);
  if (active) classes.add('active');
  return {
    id: imageId,
    classList: { contains: (token) => classes.has(token) },
  };
}

/** A control inside a row, or any other element that is not a row. */
function control(...tokens) {
  return { classList: { contains: (token) => tokens.includes(token) } };
}

test('no focus at all: the ring does not move', () => {
  const active = row(2, { active: true });
  assert.equal(shouldMoveFocus(null, active), false);
  assert.equal(shouldMoveFocus(undefined, active), false);
  assert.equal(shouldMoveFocus(row(1), null), false, 'no active row, nothing to follow');
});

test('focus on the canvas or anywhere outside a row is left alone', () => {
  const active = row(2, { active: true });
  assert.equal(shouldMoveFocus(control('canvas'), active), false);
  assert.equal(shouldMoveFocus(control('toolbar'), active), false);
});

test('focus on a row checkbox is not taken away', () => {
  const active = row(2, { active: true });
  assert.equal(shouldMoveFocus(control('img-check'), active), false);
});

test('focus on a row action button is not taken away', () => {
  const active = row(2, { active: true });
  assert.equal(shouldMoveFocus(control('img-row-action'), active), false);
});

test('focus on the row that is already active: nothing to move', () => {
  const same = row(2, { active: true });
  assert.equal(shouldMoveFocus(same, same), false);
});

test('focus on another row: the ring follows the open frame', () => {
  const active = row(2, { active: true });
  assert.equal(shouldMoveFocus(row(1), active), true);
});

test('an element without a classList is never treated as a row', () => {
  assert.equal(shouldMoveFocus({}, row(2, { active: true })), false);
});
