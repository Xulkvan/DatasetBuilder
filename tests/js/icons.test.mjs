// W7 icons contract (node --test).
//
// The video play/pause control rewrites its icon, accessible name and i18n key
// on every state change. Its tooltip has to travel with them: `js/ui.js` reads
// `data-tooltip`, and a language pass rebuilds it from `data-i18n-tooltip`.
// A control named "Pause" that still shows "Play" is the bug this test locks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/icons.js', import.meta.url), 'utf8');
const { setIcon, setIconWithLabel, setMediaIcon } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

/** Minimal Element stand-in: attributes plus an `innerHTML` sink. */
function fakeElement() {
  const attrs = new Map();
  return {
    innerHTML: '',
    attrs,
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
  };
}

const t = (key) => ({ 'video.play': 'Play', 'video.pause': 'Pause' })[key] ?? key;

test('setMediaIcon keeps icon, name, i18n key and tooltip in one state', () => {
  const button = fakeElement();

  setMediaIcon(button, 'pause', t);
  assert.match(button.innerHTML, /<use href="#i-pause"/);
  assert.equal(button.getAttribute('aria-label'), 'Pause');
  assert.equal(button.getAttribute('data-i18n-aria-label'), 'video.pause');
  assert.equal(button.getAttribute('data-tooltip'), 'Pause');
  assert.equal(button.getAttribute('data-i18n-tooltip'), 'video.pause');

  setMediaIcon(button, 'play', t);
  assert.match(button.innerHTML, /<use href="#i-play"/);
  assert.equal(button.getAttribute('aria-label'), 'Play');
  assert.equal(button.getAttribute('data-i18n-aria-label'), 'video.play');
  assert.equal(button.getAttribute('data-tooltip'), 'Play');
  assert.equal(button.getAttribute('data-i18n-tooltip'), 'video.play');
});

test('setMediaIcon ignores a missing element', () => {
  assert.doesNotThrow(() => setMediaIcon(null, 'play', t));
});

test('setIcon renders a decorative sprite reference', () => {
  const button = fakeElement();
  setIcon(button, 'refresh');
  assert.match(button.innerHTML, /aria-hidden="true"/);
  assert.match(button.innerHTML, /<use href="#i-refresh"/);
});

test('setIconWithLabel also refreshes the visible tooltip', () => {
  const button = fakeElement();
  setIconWithLabel(button, 'refresh', 'Refresh');
  assert.equal(button.getAttribute('aria-label'), 'Refresh');
  assert.equal(button.getAttribute('data-tooltip'), 'Refresh');
});
