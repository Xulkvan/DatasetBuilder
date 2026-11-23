// Changelog i18n contract (node --test).
//
// 16.0 closed the EN pass: every entry carries `changesEn`, not only the newest
// one (AGENTS §8, docs/i18n-contract.md §8). `changesFor()` keeps the RU
// fallback for any future import that omits the translation.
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

test('every entry ships RU and EN: the version history is bilingual end to end', () => {
  const missing = VERSION_HISTORY.filter((entry) => !Array.isArray(entry.changesEn));
  assert.deepEqual(
    missing.map((entry) => entry.version), [],
    `entries without changesEn: ${missing.map((entry) => entry.version).join(', ')}`,
  );
  for (const entry of VERSION_HISTORY) {
    assert.equal(
      entry.changesEn.length, entry.changes.length,
      `${entry.version}: ${entry.changesEn.length} EN lines for ${entry.changes.length} RU lines`,
    );
  }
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

test('the 16.0 entry groups its lines under category headings', () => {
  const entry = VERSION_HISTORY.find((item) => item.version === 'V16.0.0');
  const positions = (lines) => lines.reduce((acc, line, index) => {
    if (line.startsWith('# ')) acc.push(index);
    return acc;
  }, []);
  const ru = positions(entry.changes);
  const en = positions(entry.changesEn);
  assert.ok(ru.length >= 3, `expected category headings, found ${ru.length}`);
  assert.deepEqual(en, ru, 'RU and EN headings must sit at the same positions');
});

test('changesFor picks the locale and falls back to RU when an entry has no EN', () => {
  const newest = VERSION_HISTORY[0];
  assert.equal(changesFor(newest, 'en')[0], newest.changesEn[0]);
  assert.equal(changesFor(newest, 'ru')[0], newest.changes[0]);

  const legacy = { changes: ['RU only'] };
  assert.equal(changesFor(legacy, 'en'), legacy.changes);
});
