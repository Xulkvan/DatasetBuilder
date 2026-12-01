// `showChoice` keyboard contract (node --test).
//
// The schema-conflict dialog has three answers and the destructive one sits in
// the `#dialogOk` slot. `js/keyboard.js` resolves a bare Enter for
// `#dialogModal` to `#dialogOk` whatever has focus, so `showChoice` captures
// Enter itself and activates the focused answer (else the autofocused one).
// These tests pin that rule, the decision helper behind it and the button
// semantics of the import dialog.
//
// `js/ui.js` is loaded through a `data:` URL (the repo is CommonJS to Node, so a
// bare `import()` of a `.js` module fails; `tests/js/i18n-format.test.mjs` uses
// the same idiom). Its only import is `haptic` from `./utils.js`, untouched by
// the dialog, so the harness inlines a no-op and asserts the line it replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

class FakeEl {
  constructor(tag = 'div', id = '') {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.textContent = '';
    this.className = '';
    this.hidden = false;
    this.style = {};
    this.children = [];
    this.onclick = null;
    this.offsetParent = {};
    this.__eventListeners = [];
    const classes = new Set();
    this.classList = {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name, on) => {
        const wanted = on === undefined ? !classes.has(name) : !!on;
        if (wanted) classes.add(name); else classes.delete(name);
        return wanted;
      },
    };
    const attrs = new Map();
    this.__attrs = attrs;
  }

  setAttribute(name, value) { this.__attrs.set(name, String(value)); }
  removeAttribute(name) { this.__attrs.delete(name); }
  hasAttribute(name) { return this.__attrs.has(name); }
  getAttribute(name) { return this.__attrs.has(name) ? this.__attrs.get(name) : null; }
  appendChild(node) { this.children.push(node); return node; }
  addEventListener(type, fn) { this.__eventListeners.push([type, fn]); }
  removeEventListener(type, fn) {
    this.__eventListeners = this.__eventListeners.filter(([t, f]) => !(t === type && f === fn));
  }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  contains() { return false; }
  closest() { return null; }
  getClientRects() { return []; }
  blur() {}
  focus() {}
  click() { if (typeof this.onclick === 'function') this.onclick(); }
}

const ELEMENT_IDS = [
  'dialogModal', 'dialogTitle', 'dialogText', 'dialogInputWrap', 'dialogInput',
  'dialogHint', 'dialogCancel', 'dialogExtra', 'dialogOk', 'mainContent',
];
const elements = new Map(ELEMENT_IDS.map((id) => [id, new FakeEl('div', id)]));
elements.get('dialogModal').className = 'modal-backdrop';
elements.get('dialogOk').className = 'btn btn-primary';

/** @type {((e: any) => void)[]} */
const documentKeydown = [];
let activeElement = null;

const fakeDocument = {
  body: new FakeEl('body', 'body'),
  getElementById: (id) => elements.get(id) || null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
  addEventListener(type, fn) { if (type === 'keydown') documentKeydown.push(fn); },
  removeEventListener(type, fn) {
    if (type !== 'keydown') return;
    const index = documentKeydown.indexOf(fn);
    if (index >= 0) documentKeydown.splice(index, 1);
  },
  contains: () => false,
  querySelector: () => null,
  querySelectorAll: () => [],
  get activeElement() { return activeElement; },
  set activeElement(value) { activeElement = value; },
};

globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 900 };
globalThis.document = fakeDocument;
globalThis.HTMLElement = FakeEl;
globalThis.getComputedStyle = () => ({ visibility: 'visible' });

const UI_SOURCE = await readFile(new URL('../../js/ui.js', import.meta.url), 'utf8');
const HAPTIC_IMPORT = "import { haptic } from './utils.js';";
assert.ok(UI_SOURCE.includes(HAPTIC_IMPORT),
  'js/ui.js changed its imports: update the loader in this test');
const UI_MODULE_URL = `data:text/javascript,${encodeURIComponent(
  UI_SOURCE.replace(HAPTIC_IMPORT, 'const haptic = () => {};'))}`;

const ui = await import(UI_MODULE_URL);
const { showChoice, pickChoiceEnterTarget, MODAL_STACK } = ui;

/**
 * Dispatch a keydown the way the browser would: every document listener, in
 * registration order (`showChoice` listens in the capture phase, so it runs
 * before the `js/keyboard.js` bubble listener).
 * @param {string} key
 * @param {string} code
 * @returns {{ defaultPrevented: boolean, propagationStopped: boolean }}
 */
function pressKey(key, code) {
  const event = {
    key,
    code,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; },
  };
  for (const fn of [...documentKeydown]) fn(event);
  return event;
}

/** Resolve a pending dialog or fail instead of hanging the suite. */
async function settle(promise) {
  /** @type {NodeJS.Timeout | undefined} */
  let handle;
  const timeout = new Promise((_, reject) => {
    handle = setTimeout(() => reject(new Error('showChoice never resolved')), 1000);
    handle.unref?.();
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(handle);
  }
}

const CANCEL = { value: null, label: 'Cancel', kind: 'ghost' };
const KEEP = { value: 'keep', label: 'Keep current', kind: 'ghost', autofocus: true };
const REPLACE = { value: 'replace', label: 'Replace with dataset schema', kind: 'danger' };

test('the focused answer wins over the autofocused one', () => {
  const buttons = [
    { id: 'dialogCancel' },
    { id: 'dialogExtra', autofocus: true },
    { id: 'dialogOk' },
  ];
  assert.equal(pickChoiceEnterTarget(buttons, 'dialogCancel'), 'dialogCancel');
  assert.equal(pickChoiceEnterTarget(buttons, 'dialogExtra'), 'dialogExtra');
  assert.equal(pickChoiceEnterTarget(buttons, 'dialogOk'), 'dialogOk');
});

test('without focus the autofocus answer wins, never the OK slot by position', () => {
  const buttons = [
    { id: 'dialogCancel' },
    { id: 'dialogExtra', autofocus: true },
    { id: 'dialogOk' },
  ];
  assert.equal(pickChoiceEnterTarget(buttons, null), 'dialogExtra');
  // Focus somewhere outside the dialog (the import sheet behind it).
  assert.equal(pickChoiceEnterTarget(buttons, 'importCloseBtn'), 'dialogExtra');
  // Nothing flagged: no answer is invented.
  assert.equal(pickChoiceEnterTarget([{ id: 'dialogCancel' }, { id: 'dialogOk' }], null), null);
  assert.equal(pickChoiceEnterTarget([], 'dialogOk'), null);
});

test('Enter activates the focused answer, not #dialogOk', async () => {
  const pending = showChoice({
    title: 'The keypoint schema differs', text: 'body', note: '',
    choices: [CANCEL, KEEP, REPLACE],
  });
  assert.ok(MODAL_STACK.includes('dialogModal'));
  assert.equal(elements.get('dialogExtra').getAttribute('data-autofocus') !== null, true);

  // Focus sits on "Keep current" once the autofocus timer has run.
  activeElement = elements.get('dialogExtra');
  const event = pressKey('Enter', 'Enter');
  assert.equal(event.defaultPrevented, true, 'Enter must not reach js/keyboard.js');
  assert.equal(event.propagationStopped, true);

  assert.equal(await settle(pending), 'keep');
  assert.equal(MODAL_STACK.includes('dialogModal'), false);
});

test('Enter before the autofocus lands still keeps, never replaces', async () => {
  const pending = showChoice({
    title: 'The keypoint schema differs', text: 'body', note: '',
    choices: [CANCEL, KEEP, REPLACE],
  });
  activeElement = null;
  pressKey('Enter', 'NumpadEnter');
  assert.equal(await settle(pending), 'keep');
});

test('Enter on Cancel answers null and Enter is unbound after the close', async () => {
  const pending = showChoice({
    title: 'The keypoint schema differs', text: 'body', note: '',
    choices: [CANCEL, KEEP, REPLACE],
  });
  activeElement = elements.get('dialogCancel');
  pressKey('Enter', 'Enter');
  assert.equal(await settle(pending), null);
  assert.equal(documentKeydown.length, 0, 'the capture listener must be removed');
  // A keypress after the dialog is gone must not be swallowed.
  const after = pressKey('Enter', 'Enter');
  assert.equal(after.defaultPrevented, false);
});

test('three answers widen the panel; two answers keep the narrow one', async () => {
  const modal = elements.get('dialogModal');
  const three = showChoice({
    title: 't', text: 'b', note: '', choices: [CANCEL, KEEP, REPLACE],
  });
  assert.equal(modal.classList.contains('has-choice'), true);
  pressKey('Enter', 'Enter');
  await settle(three);
  assert.equal(modal.classList.contains('has-choice'), false);

  const two = showChoice({ title: 't', text: 'b', note: '', choices: [CANCEL, KEEP] });
  assert.equal(modal.classList.contains('has-choice'), false);
  // A two-answer dialog puts the answers on Cancel and OK; the middle button
  // stays hidden so `showConfirm` after a `showChoice` is clean.
  assert.equal(elements.get('dialogExtra').hidden, true);
  ui._closeDialog(null);
  assert.equal(await settle(two), null);
});

test('the dialog title is detached from i18n so a locale switch cannot rewrite it', async () => {
  const pending = showChoice({
    title: 'The keypoint schema differs', text: 'body', note: '',
    choices: [CANCEL, KEEP, REPLACE],
  });
  const title = elements.get('dialogTitle');
  assert.equal(title.textContent, 'The keypoint schema differs');
  assert.equal(title.hasAttribute('data-i18n'), false);
  pressKey('Enter', 'Enter');
  await settle(pending);
});

test('the import dialog offers no primary answer and autofocuses Keep', async () => {
  const source = await readFile(
    new URL('../../js/features/import-dataset.js', import.meta.url), 'utf8');
  const start = source.indexOf('function buildSchemaChoice');
  const end = source.indexOf('function renderResult');
  assert.ok(start > 0 && end > start, 'buildSchemaChoice/renderResult moved');
  const dialog = source.slice(start, end);

  const keep = dialog.match(/value: 'keep',[\s\S]{0,160}?autofocus: true/);
  assert.ok(keep, 'the keep choice lost its autofocus');
  assert.match(keep[0], /kind: 'ghost'/);
  assert.match(dialog,
    /value: 'replace', label: t\('import\.schema\.replace'\), kind: 'danger'/);
  assert.doesNotMatch(dialog, /kind: 'primary'/,
    'the conflict dialog must not have a primary (Enter) answer');
  assert.doesNotMatch(dialog, /plural\('import\.schema\.orphans'/,
    'the unconditional orphan count is replaced by import.schema.orphansNote');
  assert.match(dialog, /plural\('import\.schema\.orphansNote'/);

  // The result pane renders the commit response only: the inspect warning list
  // (which contradicted the outcome) is no longer passed into it.
  assert.doesNotMatch(source, /KNOWN_WARNINGS/);
  assert.match(source, /renderResult\(dom\.result, result\);/);
});

test('the Russian orphan note carries no English noun', async () => {
  const source = await readFile(new URL('../../i18n.js', import.meta.url), 'utf8');
  const lines = source.split('\n')
    .filter((line) => line.includes("'import.schema.orphansNote_"));
  const russian = lines.filter((line) => /[\u0400-\u04FF]/.test(line));
  assert.equal(russian.length, 4, 'expected four RU plural forms (one/few/many/other)');
  for (const line of russian) {
    assert.doesNotMatch(line, /keypoint/i, `RU value mixes English: ${line.trim()}`);
  }
});
