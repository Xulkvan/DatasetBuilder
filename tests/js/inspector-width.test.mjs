import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// package.json is CommonJS, so load the browser ES module from a data URL,
// the same pattern as tests/js/motion.test.mjs.
const SOURCE = await readFile(
  new URL('../../js/features/inspector-width.js', import.meta.url), 'utf8');
const {
  clampWidth, DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH,
} = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);

test('the inspector width stays inside 240-380', () => {
  assert.equal(clampWidth(240), MIN_WIDTH);
  assert.equal(clampWidth(380), MAX_WIDTH);
  assert.equal(clampWidth(300.7), 301); // stored values are integers; fractions round
  assert.equal(clampWidth(9999), MAX_WIDTH);
  assert.equal(clampWidth(-50), MIN_WIDTH);
  assert.equal(clampWidth(100), MIN_WIDTH);
});

test('an invalid stored width falls back to the default', () => {
  assert.equal(clampWidth('abc'), DEFAULT_WIDTH);
  assert.equal(clampWidth(null), DEFAULT_WIDTH);
  assert.equal(clampWidth(undefined), DEFAULT_WIDTH);
  assert.equal(clampWidth(''), DEFAULT_WIDTH);
});

test('a numeric string is parsed, not compared as text', () => {
  assert.equal(clampWidth('372'), 372);
  assert.equal(clampWidth('100'), MIN_WIDTH);
});
