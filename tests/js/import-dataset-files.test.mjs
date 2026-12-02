// Manual COCO file choice in the import dialog (node --test).
//
// Phase 3.3 lets the user override the Phase 1 heuristic that picks the COCO
// JSONs out of an archive. The candidate list, the dialog options and the
// commit body are plain functions in js/features/import-dataset.js; the DOM
// wiring around them is thin and is exercised in the browser audit.
//
// The module reads window at load time and imports the locale helpers, so the
// harness provides an empty window and inlines i18n-format: the same data:
// URL idiom as tests/js/dialog-choice.test.mjs. Every expected string here is
// an i18n key, because the stubbed window has no t().
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/import-dataset.js', import.meta.url), 'utf8');
const I18N_IMPORT = "import { currentLang, plural, pluralForm } from '../i18n-format.js';";
assert.ok(SOURCE.includes(I18N_IMPORT),
  'import-dataset.js changed its i18n import: update the loader in this test');

globalThis.window = {};
const STUB = "const currentLang = () => 'ru'; "
  + "const plural = (prefix) => prefix + '_one'; "
  + "const pluralForm = () => 'one';";
const module = await import(`data:text/javascript,${encodeURIComponent(
  SOURCE.replace(I18N_IMPORT, STUB))}`);

const {
  buildCocoFileCandidates,
  buildCommitBody,
  buildImportChoice,
  shouldChooseCocoFiles,
} = module;

test('candidates list the heuristic picks first and keep its check state', () => {
  const candidates = buildCocoFileCandidates({
    selected: ['annotations/train.json', 'annotations/val.json'],
    skipped: ['annotations/train_old.json'],
  });
  assert.deepEqual(candidates, [
    { path: 'annotations/train.json', checked: true, group: 'selected' },
    { path: 'annotations/val.json', checked: true, group: 'selected' },
    { path: 'annotations/train_old.json', checked: false, group: 'skipped' },
  ]);
});

test('a path listed in both groups is shown once, checked', () => {
  const candidates = buildCocoFileCandidates({
    selected: ['a.json'],
    skipped: ['a.json', 'b.json'],
  });
  assert.deepEqual(candidates.map((item) => item.path), ['a.json', 'b.json']);
  assert.equal(candidates[0].checked, true);
  assert.equal(candidates[1].checked, false);
});

test('junk entries are ignored and paths are never rewritten', () => {
  const candidates = buildCocoFileCandidates({
    selected: ['  spaced/name.json  ', '', 42, null],
    skipped: null,
  });
  // The server rejects a path it did not report, so the raw string survives.
  assert.deepEqual(candidates, [
    { path: '  spaced/name.json  ', checked: true, group: 'selected' },
  ]);
  assert.deepEqual(buildCocoFileCandidates(undefined), []);
  assert.deepEqual(buildCocoFileCandidates(null), []);
});

test('the file choice opens only for a COCO archive with more than one candidate', () => {
  const two = { selected: ['train.json'], skipped: ['train_old.json'] };
  assert.equal(shouldChooseCocoFiles({ format: 'coco', files: two }), true);
  assert.equal(shouldChooseCocoFiles({
    format: 'coco', files: { selected: ['a.json'], skipped: ['b.json'] },
  }), true, 'one selected and one skipped is still two candidates');
  assert.equal(shouldChooseCocoFiles({ format: 'coco', files: { selected: ['a.json'] } }), false);
  assert.equal(shouldChooseCocoFiles({ format: 'yolo', files: two }), false);
  assert.equal(shouldChooseCocoFiles({ format: 'coco', files: null }), false);
  assert.equal(shouldChooseCocoFiles(null), false);
});

test('the dialog gains the list without changing the schema answers', () => {
  const inspect = {
    format: 'coco',
    needs_confirmation: true,
    can_replace: true,
    files: { selected: ['train.json'], skipped: ['old.json'] },
  };
  const options = buildImportChoice(inspect, {
    conflict: true,
    files: true,
    candidates: buildCocoFileCandidates(inspect.files),
    chosen: new Set(['train.json']),
  });
  assert.deepEqual(options.choices.map((choice) => choice.value), [null, 'keep', 'replace']);
  assert.equal(typeof options.render, 'function');

  const withoutFiles = buildImportChoice(inspect, {
    conflict: true, files: false, candidates: [], chosen: new Set(),
  });
  assert.equal('render' in withoutFiles, false,
    'a single-file archive keeps the Phase 2 dialog byte for byte');
});

test('a files-only dialog asks Import or Cancel', () => {
  const inspect = {
    format: 'coco',
    needs_confirmation: false,
    files: { selected: ['train.json'], skipped: ['old.json'] },
  };
  const options = buildImportChoice(inspect, {
    conflict: false,
    files: true,
    candidates: buildCocoFileCandidates(inspect.files),
    chosen: new Set(['train.json']),
  });
  assert.deepEqual(options.choices.map((choice) => choice.value), [null, 'import']);
  assert.equal(options.choices[1].kind, 'primary');
  assert.equal(options.choices[1].autofocus, true);
  assert.equal(typeof options.render, 'function');
});

test('coco_files is omitted unless the user answered the file list', () => {
  const heuristic = buildCommitBody('tok', 'keep', null);
  assert.deepEqual(heuristic, { token: 'tok', schema_policy: 'keep' });
  assert.equal('coco_files' in heuristic, false,
    'an omitted key is what keeps the server on its own heuristic');

  const chosen = ['annotations/train.json', 'annotations/val.json'];
  const explicit = buildCommitBody('tok', 'auto', chosen);
  assert.deepEqual(explicit.coco_files, chosen);
  assert.notEqual(explicit.coco_files, chosen, 'the body must not alias caller state');
  assert.equal(explicit.schema_policy, 'auto');
  assert.equal(explicit.token, 'tok');
});

// ---------------------------------------------------------------------------
// showChoice(render): the dialog body can gate its own answers.
//
// js/ui.js is loaded through the same data: URL trick, after a minimal DOM is
// installed (the dialog module talks to document on call, not at import).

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
    this.__attrs = new Map();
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
  }

  setAttribute(name, value) { this.__attrs.set(name, String(value)); }
  removeAttribute(name) { this.__attrs.delete(name); }
  hasAttribute(name) { return this.__attrs.has(name); }
  getAttribute(name) { return this.__attrs.has(name) ? this.__attrs.get(name) : null; }
  appendChild(node) { this.children.push(node); return node; }
  addEventListener() {}
  removeEventListener() {}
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

// The dialog body has no id (the shell's id set is frozen): `showChoice` finds
// its caller slot by class, so the harness answers that one selector.
const extras = new FakeEl('div');
extras.className = 'dialog-extras';

const fakeDocument = {
  body: new FakeEl('body', 'body'),
  getElementById: (id) => elements.get(id) || null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
  addEventListener() {},
  removeEventListener() {},
  contains: () => false,
  querySelector: (selector) =>
    (selector === '#dialogModal .dialog-extras' ? extras : null),
  querySelectorAll: () => [],
  activeElement: null,
};

window.t = (key) => key;
window.addEventListener = () => {};
window.removeEventListener = () => {};
globalThis.document = fakeDocument;
globalThis.HTMLElement = FakeEl;
globalThis.getComputedStyle = () => ({ visibility: 'visible' });

const UI_SOURCE = await readFile(new URL('../../js/ui.js', import.meta.url), 'utf8');
const HAPTIC_IMPORT = "import { haptic } from './utils.js';";
assert.ok(UI_SOURCE.includes(HAPTIC_IMPORT),
  'js/ui.js changed its imports: update the loader in this test');
const ui = await import(`data:text/javascript,${encodeURIComponent(
  UI_SOURCE.replace(HAPTIC_IMPORT, 'const haptic = () => {};'))}`);

async function settle(promise) {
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

test('render is called once with the body host, before the answer is wired', async () => {
  const host = extras;
  const prose = elements.get('dialogText');
  let calls = 0;
  let marker = null;
  const pending = ui.showChoice({
    title: 't', text: 'body', note: 'note',
    choices: [CANCEL, { value: 'import', label: 'Import', kind: 'primary', autofocus: true }],
    render: (target, control) => {
      calls += 1;
      assert.equal(target, host);
      assert.equal(typeof control.setConfirmEnabled, 'function');
      marker = document.createElement('div');
      target.appendChild(marker);
    },
  });
  assert.equal(calls, 1);
  // The interactive checklist must not become the dialog's accessible
  // description: `#dialogText` is the `aria-describedby` target and keeps the
  // prose only (audit 1, P2: it used to receive the rows).
  assert.notEqual(host, prose, 'the render host must not be the described prose');
  assert.equal(prose.children.includes(marker), false,
    'nothing interactive may be appended to #dialogText');
  assert.equal(host.children.includes(marker), true);
  assert.equal(elements.get('dialogOk').hasAttribute('data-autofocus'), true);
  elements.get('dialogOk').click();
  assert.equal(await settle(pending), 'import');
});

test('a gated answer is aria-disabled and refuses to resolve; cancel still works', async () => {
  let control = null;
  const pending = ui.showChoice({
    title: 't', text: '', note: '',
    choices: [CANCEL, { value: 'import', label: 'Import', kind: 'primary', autofocus: true }],
    render: (_host, given) => { control = given; },
  });
  const confirm = elements.get('dialogOk');
  const cancel = elements.get('dialogCancel');

  control.setConfirmEnabled(false);
  assert.equal(confirm.classList.contains('is-disabled'), true);
  assert.equal(confirm.getAttribute('aria-disabled'), 'true');
  assert.equal(cancel.classList.contains('is-disabled'), false,
    'cancel is the null answer and is never gated');

  confirm.click();
  assert.equal(ui.isModalOpen('dialogModal'), true, 'a gated answer must not close');

  control.setConfirmEnabled(true);
  assert.equal(confirm.classList.contains('is-disabled'), false);
  assert.equal(confirm.hasAttribute('aria-disabled'), false);
  confirm.click();
  assert.equal(await settle(pending), 'import');
});

test('focus skips a gated answer and lands on a usable one', async () => {
  const pending = ui.showChoice({
    title: 't', text: '', note: '',
    choices: [CANCEL, { value: 'import', label: 'Import', kind: 'primary', autofocus: true }],
    render: (_host, control) => { control.setConfirmEnabled(false); },
  });
  assert.equal(elements.get('dialogOk').hasAttribute('data-autofocus'), false);
  assert.equal(elements.get('dialogCancel').hasAttribute('data-autofocus'), true);
  ui._closeDialog(null);
  assert.equal(await settle(pending), null);
});

test('a later decision dialog does not inherit the caller block', async () => {
  const slot = extras;
  const pending = ui.showChoice({
    title: 't', text: '', note: '',
    choices: [CANCEL, { value: 'import', label: 'Import', kind: 'primary' }],
    render: (host) => { host.textContent = 'a checklist lived here'; },
  });
  assert.equal(slot.textContent, 'a checklist lived here');
  ui._closeDialog(null);
  await settle(pending);

  // A dialog that paints the prose itself (showAlert, and the two `js/main.js`
  // dialogs) must not show the previous dialog's list under its text.
  const alert = ui.showAlert('t', 'body');
  assert.equal(slot.textContent, '',
    'showAlert must clear the block left by the previous showChoice');
  ui._closeDialog(true);
  await settle(alert);
});

test('the next dialog paints a clean answer', async () => {
  let control = null;
  const pending = ui.showChoice({
    title: 't', text: '', note: '',
    choices: [CANCEL, { value: 'import', label: 'Import', kind: 'primary' }],
    render: (_host, given) => { control = given; },
  });
  control.setConfirmEnabled(false);
  ui._closeDialog(null);
  await settle(pending);

  const confirm = elements.get('dialogOk');
  const alert = ui.showAlert('t', 'body');
  assert.equal(confirm.hasAttribute('aria-disabled'), false,
    'the alert must not inherit the gated state');
  ui._closeDialog(true);
  await settle(alert);

  const next = ui.showChoice({
    title: 't', text: '', note: '',
    choices: [CANCEL, { value: 'import', label: 'Import', kind: 'primary' }],
  });
  assert.equal(confirm.hasAttribute('aria-disabled'), false,
    'showChoice must clear the ARIA state before repainting the answer');
  ui._closeDialog(null);
  await settle(next);
});
