// Toolbar title contract (W1.2).
//
// The title is the current project name; the fallback is the product name,
// not a translated string. The DOM wiring is covered by the shell contract;
// this test pins the pure formatting so the two names cannot drift.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// package.json is CommonJS, so load the browser ES module from a data URL,
// the same pattern as tests/js/inspector-width.test.mjs.
const SOURCE = await readFile(
  new URL('../../js/features/shell-title.js', import.meta.url), 'utf8');
const { FALLBACK_SHELL_TITLE, shellTitleText } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

test('the no-project fallback is the product name', () => {
  assert.equal(FALLBACK_SHELL_TITLE, 'Dataset Builder');
  assert.equal(shellTitleText(null), 'Dataset Builder');
  assert.equal(shellTitleText(undefined), 'Dataset Builder');
  assert.equal(shellTitleText({}), 'Dataset Builder');
  assert.equal(shellTitleText({ name: null }), 'Dataset Builder');
  assert.equal(shellTitleText({ name: 42 }), 'Dataset Builder');
  assert.equal(shellTitleText({ name: '   ' }), 'Dataset Builder');
});

test('the project name is shown as text, trimmed', () => {
  assert.equal(shellTitleText({ name: 'Первый проект' }), 'Первый проект');
  assert.equal(shellTitleText({ name: '  Pig farm  ' }), 'Pig farm');
});

test('a project literally named like the brand keeps its own tooltip', () => {
  // The fallback is decided by the meta, not by comparing the strings: the
  // title still belongs to a project called "Dataset Builder".
  assert.equal(shellTitleText({ name: 'Dataset Builder' }), 'Dataset Builder');
});

test('long and non-Latin names pass through unchanged for CSS ellipsis', () => {
  const long = 'Проект с очень длинным названием для проверки многоточия';
  assert.equal(shellTitleText({ name: long }), long);
  assert.equal(shellTitleText({ name: '豚舎 2026' }), '豚舎 2026');
});
