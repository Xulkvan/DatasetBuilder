// W3.3 behaviour icons contract (node --test).
//
// Behaviour left the colour legend: the canvas badge and the sidebar row now
// show a Lucide symbol, and the translated name travels in the tooltip and the
// accessible name. The mapping and the joined name are pure, so they are
// locked here; the sprite symbols themselves are guarded by
// tests/test_icon_contract.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/behavior-icons.js', import.meta.url), 'utf8');
const { behaviorIconId, behaviorNames, setBehaviorIcon } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

const RU = {
  'behavior.eat': 'Ест',
  'behavior.walk': 'Ходит',
  'behavior.lie': 'Лежит',
  'behavior.drink': 'Пьёт',
  'behavior.stand': 'Стоит',
  'behavior.active': 'Активность',
};
const t = (key) => RU[key] ?? key;

test('every behaviour maps to its own sprite symbol', () => {
  const expected = {
    eat: '#i-behavior-eat',
    walk: '#i-behavior-walk',
    lie: '#i-behavior-lie',
    drink: '#i-behavior-drink',
    stand: '#i-behavior-stand',
    active: '#i-behavior-active',
  };
  for (const [behavior, href] of Object.entries(expected)) {
    assert.equal(behaviorIconId(behavior), href);
  }
});

test('an unknown or missing behaviour has no icon', () => {
  assert.equal(behaviorIconId('sleeping'), null);
  assert.equal(behaviorIconId(''), null);
  assert.equal(behaviorIconId(null), null);
  assert.equal(behaviorIconId(undefined), null);
});

test('behaviorNames translates, dedupes and keeps the annotation order', () => {
  assert.equal(behaviorNames(['eat', 'walk'], t), 'Ест, Ходит');
  assert.equal(behaviorNames(['eat', 'eat', 'walk'], t), 'Ест, Ходит');
  assert.equal(behaviorNames([], t), '');
  assert.equal(behaviorNames(null, t), '');
  assert.equal(behaviorNames([undefined, 'lie'], t), 'Лежит');
});

test('setBehaviorIcon renders a decorative sprite reference', () => {
  const el = { innerHTML: '' };
  setBehaviorIcon(el, 'drink');
  assert.match(el.innerHTML, /<use href="#i-behavior-drink"/);
  assert.match(el.innerHTML, /aria-hidden="true"/);
});

test('setBehaviorIcon clears the icon for an unknown behaviour', () => {
  const el = { innerHTML: '', textContent: '' };
  setBehaviorIcon(el, 'sleeping');
  assert.equal(el.textContent, '');
  assert.equal(el.innerHTML, '');
});
