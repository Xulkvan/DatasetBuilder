// Release contract (node --test).
//
// One release is named in four places: `version.py` (source of truth),
// `package.json`, the README badge and the changelog `current` entry. 16.0 also
// requires the README upgrade notes to name the derived-thumb cache and the
// display-crop flag (docs/16.0.0-plan.md §11), and the current changelog entry
// to be bilingual (tests/js/changelog.test.mjs guards the same rule from the
// rendering side).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (relative) =>
  readFile(new URL(`../../${relative}`, import.meta.url), 'utf8');

const [versionPy, packageJson, readme, changelogSource] = await Promise.all([
  read('version.py'),
  read('package.json'),
  read('README.md'),
  read('js/changelog.js'),
]);

const { VERSION_HISTORY } = await import(
  `data:text/javascript,${encodeURIComponent(changelogSource)}`);

const APP_VERSION = versionPy.match(/^\s*APP_VERSION\s*=\s*["']([^"']+)["']/m)?.[1];
const packageVersion = JSON.parse(packageJson).version;

test('version.py is the single source of truth for the release name', () => {
  assert.ok(APP_VERSION, 'APP_VERSION not found in version.py');
  assert.match(APP_VERSION, /^V\d+\.\d+\.\d+$/, `unexpected APP_VERSION ${APP_VERSION}`);
  assert.equal(packageVersion, APP_VERSION.slice(1),
    `package.json says ${packageVersion}, version.py says ${APP_VERSION}`);
});

test('the README badge names the same version', () => {
  const badge = readme.match(/version-(\d+\.\d+\.\d+)-0071e3/)?.[1];
  assert.ok(badge, 'README version badge not found');
  assert.equal(badge, packageVersion,
    `README badge says ${badge}, package.json says ${packageVersion}`);
});

test('exactly one changelog entry is current and it is the shipped version', () => {
  const current = VERSION_HISTORY.filter((entry) => entry.current);
  assert.equal(current.length, 1,
    `changelog has ${current.length} current entries: ${current.map((e) => e.version).join(', ')}`);
  assert.equal(current[0].version, APP_VERSION,
    `changelog marks ${current[0].version} current, version.py says ${APP_VERSION}`);
});

test('the current changelog entry ships RU and EN with the same line count', () => {
  const current = VERSION_HISTORY.find((entry) => entry.current);
  assert.ok(Array.isArray(current.changes) && current.changes.length > 0,
    `${current.version}: changes missing`);
  assert.ok(Array.isArray(current.changesEn),
    `${current.version}: changesEn missing — the shipped entry must be bilingual`);
  assert.equal(current.changesEn.length, current.changes.length,
    `${current.version}: ${current.changesEn.length} EN lines for ${current.changes.length} RU lines`);
});

test('README upgrade notes cover the 16.0 migration', () => {
  const section = readme.match(/^## [^\r\n]*Upgrade notes\r?\n([\s\S]*?)(?=^## )/m)?.[1];
  assert.ok(section, 'README has no Upgrade notes section');
  for (const required of ['16.0.0', 'UI_DISPLAY_CROP', '_v2', 'backfill_original_dims']) {
    assert.ok(section.includes(required),
      `README upgrade notes do not mention ${required}`);
  }
});
