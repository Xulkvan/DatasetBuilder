// W4 i18n-format contract (node --test): RU and EN, plurals, numbers, units.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/i18n-format.js', import.meta.url), 'utf8');
const mod = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);
const {
  plural, pluralForm, formatNumber, formatDate, formatBytes, formatDuration,
} = mod;

const NBSP = '\u00a0';

test('pluralForm follows CLDR for ru and en', () => {
  assert.equal(pluralForm('ru', 1), 'one');
  assert.equal(pluralForm('ru', 3), 'few');
  assert.equal(pluralForm('ru', 5), 'many');
  assert.equal(pluralForm('ru', 11), 'many');
  assert.equal(pluralForm('ru', 21), 'one');
  assert.equal(pluralForm('en', 1), 'one');
  assert.equal(pluralForm('en', 2), 'other');
});

test('plural picks the full key and interpolates the number', () => {
  const dict = {
    'images.count_one': '{n} изображение',
    'images.count_few': '{n} изображения',
    'images.count_many': '{n} изображений',
    'images.count_other': '{n} images',
  };
  const t = (key, params) => {
    const s = dict[key] ?? key;
    return String(s).split('{n}').join(String(params && params.n));
  };
  assert.equal(plural('images.count', 1, { lang: 'ru', t }), '1 изображение');
  assert.equal(plural('images.count', 3, { lang: 'ru', t }), '3 изображения');
  assert.equal(plural('images.count', 5, { lang: 'ru', t }), '5 изображений');
  assert.equal(plural('images.count', 2, { lang: 'en', t }), '2 images');
});

test('plural falls back to _other when a form is missing', () => {
  const dict = { 'projects.count_other': '{n} projects' };
  const t = (key, params) => {
    const s = dict[key] ?? key;
    return String(s).split('{n}').join(String(params && params.n));
  };
  assert.equal(plural('projects.count', 1, { lang: 'en', t }), '1 projects');
});

test('formatNumber uses the locale group and decimal separators', () => {
  assert.equal(formatNumber(1234.5, { lang: 'en' }), '1,234.5');
  assert.equal(formatNumber(1234.5, { lang: 'ru' }), '1\u00a0234,5');
  assert.equal(formatNumber(0.7512, { lang: 'en', maximumFractionDigits: 1 }), '0.8');
});

test('formatBytes keeps a non-breaking space before the unit', () => {
  assert.equal(formatBytes(512, 'en'), `512${NBSP}B`);
  assert.equal(formatBytes(1536, 'en'), `1.5${NBSP}KB`);
  assert.equal(formatBytes(1024 * 1024 * 1.2, 'ru'), `1.2${NBSP}МБ`);
  assert.equal(formatBytes(1024 ** 3 * 2, 'en'), `2${NBSP}GB`);
});

test('formatDuration switches from m:ss to hours per locale', () => {
  assert.equal(formatDuration(42, 'en'), '0:42');
  assert.equal(formatDuration(102, 'ru'), '1:42');
  assert.equal(formatDuration(3600 + 42 * 60, 'en'), `1${NBSP}h${NBSP}42${NBSP}min`);
  assert.equal(formatDuration(3600 + 42 * 60, 'ru'), `1${NBSP}ч${NBSP}42${NBSP}мин`);
});

test('formatDate uses Intl for the active locale', () => {
  const iso = '2026-11-23T10:15:00Z';
  const en = formatDate(iso, 'short', 'en');
  const ru = formatDate(iso, 'short', 'ru');
  assert.match(en, /11\/23\/26|11\/23\/2026/);
  assert.match(ru, /23\.11\.(26|2026)/);
  assert.equal(formatDate('not-a-date', 'short', 'en'), 'not-a-date');
});
