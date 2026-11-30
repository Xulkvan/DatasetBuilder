// W3 motion contract (node --test).
//
// `js/motion.js` is the single source for duration, curve, reduced-motion and
// FLIP in the new modules. It reads the CSS tokens instead of holding a second
// copy of the design system, so these tests drive it with a fake `getComputedStyle`
// and assert the fallbacks match `docs/design/motion-spec.md`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/motion.js', import.meta.url), 'utf8');
const mod = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);
const {
  duration, ease, prefersReducedMotion, animate, flip,
} = mod;

/** Minimal stand-in for `document` with the token values of style.css. */
function fakeDoc(tokens = {}) {
  return {
    defaultView: null,
    documentElement: {
      style: {
        getPropertyValue(name) {
          return tokens[name] || '';
        },
      },
    },
  };
}

function fakeWindow(reduce) {
  return {
    matchMedia(query) {
      assert.equal(query, '(prefers-reduced-motion: reduce)');
      return { matches: reduce };
    },
  };
}

function fakeElement(rect) {
  const calls = [];
  return {
    calls,
    isConnected: true,
    getBoundingClientRect: () => rect,
    animate(keyframes, options) {
      calls.push({ keyframes, options });
      return { finished: Promise.resolve() };
    },
  };
}

test('duration reads the CSS token in milliseconds', () => {
  const doc = fakeDoc({ '--dur-normal': '180ms', '--dur-lift': '0.24s' });
  assert.equal(duration('normal', doc), 180);
  assert.equal(duration('lift', doc), 240);
});

test('duration falls back to the motion-spec value when the token is missing', () => {
  const doc = fakeDoc();
  assert.equal(duration('instant', doc), 80);
  assert.equal(duration('fast', doc), 120);
  assert.equal(duration('normal', doc), 180);
  assert.equal(duration('lift', doc), 240);
  assert.equal(duration('slow', doc), 320);
  assert.equal(duration('story', doc), 480);
  // Unknown names never produce NaN in a `el.animate()` options object.
  assert.equal(duration('nope', doc), 180);
});

test('ease returns the token curve and a documented fallback', () => {
  const doc = fakeDoc({ '--ease-out': 'cubic-bezier(0, 0, 0.2, 1)' });
  assert.equal(ease('out', doc), 'cubic-bezier(0, 0, 0.2, 1)');
  assert.equal(ease('emphasized', fakeDoc()), 'cubic-bezier(0.2, 0, 0, 1)');
  assert.equal(ease('unknown', fakeDoc()), 'cubic-bezier(0, 0, 0.2, 1)');
});

test('prefersReducedMotion asks the media query and degrades to false', () => {
  assert.equal(prefersReducedMotion(fakeWindow(true)), true);
  assert.equal(prefersReducedMotion(fakeWindow(false)), false);
  assert.equal(prefersReducedMotion({}), false);
});

test('animate passes tokens through to the Web Animations API', () => {
  const doc = fakeDoc({ '--dur-fast': '120ms', '--ease-out': 'cubic-bezier(0, 0, 0.2, 1)' });
  const el = fakeElement({});
  animate(el, [{ opacity: 0 }, { opacity: 1 }], {
    duration: 'fast', ease: 'out', doc, win: fakeWindow(false),
  });
  assert.equal(el.calls.length, 1);
  assert.equal(el.calls[0].options.duration, 120);
  assert.equal(el.calls[0].options.easing, 'cubic-bezier(0, 0, 0.2, 1)');
  assert.deepEqual(el.calls[0].keyframes, [{ opacity: 0 }, { opacity: 1 }]);
});

test('animate under reduced motion keeps opacity and drops travel', () => {
  const doc = fakeDoc({ '--dur-lift': '240ms' });
  const el = fakeElement({});
  animate(el, [
    { opacity: 0, transform: 'translateY(8px) scale(.98)' },
    { opacity: 1, transform: 'translateY(0) scale(1)' },
  ], { duration: 'lift', doc, win: fakeWindow(true) });
  const call = el.calls[0];
  assert.ok(call.options.duration <= 80, 'reduced motion must not wait for the full duration');
  for (const frame of call.keyframes) {
    assert.deepEqual(Object.keys(frame), ['opacity']);
  }
});

test('animate with reduced:"none" does not touch the element', () => {
  const el = fakeElement({});
  const result = animate(el, [{ opacity: 0 }, { opacity: 1 }], {
    duration: 'normal', reduced: 'none', doc: fakeDoc(), win: fakeWindow(true),
  });
  assert.equal(result, null);
  assert.equal(el.calls.length, 0);
});

test('flip inverts the delta between the recorded and current rects', () => {
  const doc = fakeDoc();
  const moved = fakeElement({ left: 10, top: 80, width: 200, height: 36 });
  const still = fakeElement({ left: 10, top: 44, width: 200, height: 36 });
  const fromRects = new Map([
    [moved, { left: 10, top: 44 }],
    [still, { left: 10, top: 44 }],
  ]);
  flip(fromRects, { duration: 'lift', doc, win: fakeWindow(false) });
  assert.equal(moved.calls.length, 1, 'a moved row animates');
  assert.equal(still.calls.length, 0, 'a row that did not move is left alone');
  assert.deepEqual(moved.calls[0].keyframes, [
    { transform: 'translate(0px, -36px)' },
    { transform: 'translate(0px, 0px)' },
  ]);
  assert.equal(moved.calls[0].options.duration, 240);
});

test('flip skips elements that left the document', () => {
  const gone = fakeElement({ left: 0, top: 0 });
  gone.isConnected = false;
  flip(new Map([[gone, { left: 0, top: 0 }]]), { doc: fakeDoc(), win: fakeWindow(false) });
  assert.equal(gone.calls.length, 0);
});
