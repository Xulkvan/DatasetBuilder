// W9.1 palette search contract (node --test, item 28).
//
// The ranking module is pure: it folds case and diacritics, scores by match
// quality, dedupes by id and caps a typed query at 100 rows. package.json is
// CommonJS, so the browser ES module (which has no imports) is loaded from a
// data URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/command-search.js', import.meta.url), 'utf8');
const {
  MAX_RESULTS, SCORE_CATEGORY, SCORE_KEYWORDS, SCORE_PREFIX, SCORE_SUBSEQUENCE,
  SCORE_SUBSTRING, SCORE_WORD,
  highlightParts, normalizeQuery, rankEntries, scoreEntry,
} = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);

/** @param {string} id @param {string} title @param {object} [extra] */
function entry(id, title, extra = {}) {
  return { id, title, kind: 'command', ...extra };
}

/** The ids of a result list, in order. */
const ids = (list) => list.map((item) => item.id);

test('normalizeQuery folds case and strips diacritics', () => {
  assert.equal(normalizeQuery('CAFÉ'), 'cafe');
  assert.equal(normalizeQuery('  Тема: Тёмная  '), 'тема: темная');
  assert.equal(normalizeQuery(''), '');
  assert.equal(normalizeQuery(null), '');
  assert.equal(normalizeQuery(undefined), '');
});

test('the score ladder is prefix > word > substring > subsequence > keywords > category', () => {
  assert.equal(scoreEntry(entry('a', 'Theme: dark'), 'theme'), SCORE_PREFIX);
  assert.equal(scoreEntry(entry('b', 'Switch theme'), 'theme'), SCORE_WORD);
  assert.equal(scoreEntry(entry('c', 'Darktheme toggle'), 'theme'), SCORE_SUBSTRING);
  assert.equal(scoreEntry(entry('d', 'Toggle hidden menu'), 'theme'), SCORE_SUBSEQUENCE);
  assert.equal(
    scoreEntry(entry('e', 'Settings', { keywords: 'preferences theme' }), 'theme'),
    SCORE_KEYWORDS);
  assert.equal(
    scoreEntry(entry('f', 'Something else', { category: 'Theme section' }), 'theme'),
    SCORE_CATEGORY);
  assert.equal(scoreEntry(entry('g', 'Unrelated row'), 'theme'), 0);
});

test('ranking orders by score, then by kind and title length', () => {
  const list = [
    entry('cat', 'Something', { category: 'Theme' }),
    entry('keywords', 'Settings', { keywords: 'theme dark' }),
    entry('prefix', 'Theme: dark'),
    entry('word', 'Switch theme'),
    entry('sub', 'Darktheme toggle'),
  ];
  assert.deepEqual(ids(rankEntries(list, 'theme')), [
    'prefix', 'word', 'sub', 'keywords', 'cat',
  ]);

  const tie = [
    entry('doc', 'theme row', { kind: 'doc' }),
    entry('entity', 'theme row', { kind: 'entity' }),
    entry('command', 'theme row long title', { kind: 'command' }),
  ];
  assert.deepEqual(ids(rankEntries(tie, 'theme')), ['command', 'entity', 'doc'],
    'kind priority breaks a score tie before the title length does');
});

test('case and diacritics do not matter, in both scripts', () => {
  const list = [
    entry('cafe', 'Café rouge'),
    entry('theme', 'Тема: тёмная'),
  ];
  assert.deepEqual(ids(rankEntries(list, 'CAFE')), ['cafe']);
  assert.deepEqual(ids(rankEntries(list, 'café')), ['cafe']);
  assert.deepEqual(ids(rankEntries(list, 'ТЕМА')), ['theme']);
  assert.deepEqual(ids(rankEntries(list, 'темная')), ['theme']);
});

test('an empty query keeps the input order, dedupes and is not capped', () => {
  const list = Array.from({ length: 150 }, (_, i) => entry(`e${i}`, `Row ${i}`));
  list.push(entry('e5', 'Row 5 duplicate'));
  const ranked = rankEntries(list, '   ');
  assert.equal(ranked.length, 150);
  assert.deepEqual(ids(ranked).slice(0, 3), ['e0', 'e1', 'e2']);
  assert.equal(new Set(ids(ranked)).size, ranked.length);
});

test('duplicates collapse by id and the better-scoring copy wins', () => {
  const list = [
    entry('theme-dark', 'Dark', { category: 'Recent' }),
    entry('theme-dark', 'Theme: dark'),
  ];
  const ranked = rankEntries(list, 'theme');
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].title, 'Theme: dark');
  assert.equal(scoreEntry(ranked[0], 'theme'), SCORE_PREFIX);
});

test('a typed query is capped at 100 rows', () => {
  const list = Array.from({ length: 150 }, (_, i) => entry(`e${i}`, `Theme ${i}`));
  const ranked = rankEntries(list, 'theme');
  assert.equal(MAX_RESULTS, 100);
  assert.equal(ranked.length, 100);
  assert.equal(rankEntries(list, 'theme', 7).length, 7);
});

test('highlightParts marks the match and always rebuilds the title', () => {
  const parts = highlightParts('Theme: dark', 'theme');
  assert.deepEqual(parts, [
    { text: 'Theme', match: true },
    { text: ': dark', match: false },
  ]);
  assert.equal(parts.map((p) => p.text).join(''), 'Theme: dark');

  const accent = highlightParts('Café rouge', 'cafe');
  assert.equal(accent.map((p) => p.text).join(''), 'Café rouge');
  assert.equal(accent.find((p) => p.match)?.text, 'Café');

  const cyrillic = highlightParts('Тема: тёмная', 'тема');
  assert.equal(cyrillic.map((p) => p.text).join(''), 'Тема: тёмная');
  assert.equal(cyrillic[0]?.match, true);
});

test('a subsequence match highlights the matched characters only', () => {
  const parts = highlightParts('Trash bin history', 'tbh');
  assert.equal(parts.map((p) => p.text).join(''), 'Trash bin history');
  assert.deepEqual(parts.filter((p) => p.match).map((p) => p.text.toLowerCase()), ['t', 'b', 'h']);
});

test('no match and an empty query return the whole title unmarked', () => {
  assert.deepEqual(highlightParts('Trash bin', 'zzz'), [{ text: 'Trash bin', match: false }]);
  assert.deepEqual(highlightParts('Trash bin', ''), [{ text: 'Trash bin', match: false }]);
  assert.deepEqual(highlightParts('', 'x'), []);
});
