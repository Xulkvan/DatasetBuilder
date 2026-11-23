// Changelog i18n contract (node --test).
//
// `js/changelog.js` predates the EN pass: every legacy entry is RU-only. New
// entries must ship both languages (AGENTS §8, docs/i18n-contract.md §8), so the
// newest entry is required to carry `changesEn`, and `changesFor()` must fall
// back to RU for the legacy entries instead of rendering an empty list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/changelog.js', import.meta.url), 'utf8');
const { VERSION_HISTORY, changesFor } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

const CYRILLIC = /[\u0400-\u04FF]/;

test('the newest entry ships RU and EN in the same edit', () => {
  const newest = VERSION_HISTORY[0];
  assert.ok(newest, 'VERSION_HISTORY is empty');
  assert.ok(Array.isArray(newest.changes), `${newest.version}: changes missing`);
  assert.ok(Array.isArray(newest.changesEn), `${newest.version}: changesEn missing`);
  assert.equal(
    newest.changesEn.length, newest.changes.length,
    `${newest.version}: changesEn has ${newest.changesEn?.length} lines, RU has ${newest.changes.length}`,
  );
});

test('translated changelog lines are real EN, sentence by sentence', () => {
  for (const entry of VERSION_HISTORY) {
    if (!entry.changesEn) continue;
    assert.equal(entry.changesEn.length, entry.changes.length,
      `${entry.version}: RU/EN line count differs`);
    entry.changesEn.forEach((line, index) => {
      assert.ok(line.trim(), `${entry.version}: empty EN line ${index + 1}`);
      assert.doesNotMatch(line, CYRILLIC,
        `${entry.version}: EN line ${index + 1} still has Cyrillic: ${line}`);
    });
  }
});

test('changesFor picks the locale and falls back to RU for legacy entries', () => {
  const newest = VERSION_HISTORY[0];
  assert.equal(changesFor(newest, 'en')[0], newest.changesEn[0]);
  assert.equal(changesFor(newest, 'ru')[0], newest.changes[0]);

  const legacy = VERSION_HISTORY.find((entry) => !entry.changesEn);
  assert.ok(legacy, 'expected at least one legacy RU-only entry');
  assert.equal(changesFor(legacy, 'en'), legacy.changes);
});
