// Explicit cleanup of keypoints outside the live schema (plan §7.4).
//
// The destructive client flow has no browser-independent test otherwise: this
// file pins the four decisions `runOrphanCleanup` makes — zero shows no dialog,
// cancel deletes nothing, only a confirm deletes (with the module's own
// DELETE), and a project that is not the active one is refused before any
// request. It also pins the focus contract from visual audit 1, P1: the trigger
// must not be `disabled` while the confirm is open, because the dialog records
// `document.activeElement` as its return target.
//
// The module reads `window` and imports the locale helpers, so the harness
// provides a window and inlines i18n-format: the same data: URL idiom as
// tests/js/import-dataset-files.test.mjs. Every expected string is an i18n key,
// because the stubbed `t()` returns the key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/keypoint-orphans.js', import.meta.url), 'utf8');
const I18N_IMPORT = "import { currentLang, pluralForm } from '../i18n-format.js';";
assert.ok(SOURCE.includes(I18N_IMPORT),
  'keypoint-orphans.js changed its i18n import: update the loader in this test');

globalThis.window = {};
const STUB = "const currentLang = () => 'ru'; "
  + "const pluralForm = (lang, n) => (Number(n) === 1 ? 'one' : 'few');";
const orphans = await import(`data:text/javascript,${encodeURIComponent(
  SOURCE.replace(I18N_IMPORT, STUB))}`);

const {
  ORPHANS_BTN_SELECTOR,
  ORPHANS_GROUP_ID,
  ORPHANS_HINT_SELECTOR,
  installKeypointOrphans,
  orphanBodyText,
  orphanNamesLine,
  resolveOrphanProjectId,
  runOrphanCleanup,
} = orphans;

// ---------------------------------------------------------------------------
// fakes

class FakeButton {
  constructor() {
    this.disabled = false;
    this.listeners = 0;
    this.__attrs = new Map();
    const classes = new Set();
    this.classList = {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    };
  }

  setAttribute(name, value) { this.__attrs.set(name, String(value)); }
  removeAttribute(name) { this.__attrs.delete(name); }
  hasAttribute(name) { return this.__attrs.has(name); }
  getAttribute(name) { return this.__attrs.has(name) ? this.__attrs.get(name) : null; }
  addEventListener() { this.listeners += 1; }
}

function makeDoc({ projectId = '7', shownName = 'Annotated' } = {}) {
  const group = { dataset: projectId ? { projectId } : {} };
  const nameInput = { value: shownName };
  const btn = new FakeButton();
  const hint = { textContent: '', dataset: { i18n: 'kpschema.orphans.hint' } };
  const doc = {
    group,
    btn,
    hint,
    getElementById(id) {
      if (id === ORPHANS_GROUP_ID) return group;
      if (id === 'projectNameInput') return nameInput;
      return null; // no settings modal: the reset observer stays off
    },
    querySelector(selector) {
      if (selector === ORPHANS_BTN_SELECTOR) return btn;
      if (selector === ORPHANS_HINT_SELECTOR) return hint;
      return null;
    },
  };
  return doc;
}

function makeHost({ count = 2, deleted = 2, confirmAnswer = true } = {}) {
  const calls = { api: [], confirm: [], errors: [], t: [] };
  const host = {
    currentProjectId: 7,
    currentProjectMeta: { name: 'Annotated' },
    _cachedProjectsList: [{ id: 7, name: 'Annotated' }],
    t: (key) => { calls.t.push(key); return key; },
    api: async (url, opts) => {
      calls.api.push([url, (opts && opts.method) || 'GET']);
      if (opts && opts.method === 'DELETE') return { deleted, remaining: 0 };
      return { count, names: count ? [{ name: 'old_tail', count }] : [] };
    },
    showConfirm: async (title, text, opts) => {
      calls.confirm.push({ title, text, opts });
      return confirmAnswer;
    },
    setError: (message) => { calls.errors.push(message); },
    haptic: () => {},
  };
  return { host, calls };
}

// ---------------------------------------------------------------------------
// the pure helpers

test('the confirm body is the count plus the names, elided past the preview', () => {
  assert.equal(orphanNamesLine([{ name: 'old_tail' }, { name: 'ears' }]), 'old_tail, ears');
  assert.equal(orphanNamesLine([{ name: 'a' }, { name: 'b' }, { name: 'c' }], 2), 'a, b…');
  assert.equal(orphanNamesLine([]), '');
  // The stub returns the key itself, so the family resolves through `_other`.
  assert.equal(
    orphanBodyText(2, [{ name: 'old_tail' }], (key) => key, 'ru'),
    'kpschema.orphans.body_other');
});

test('a project id is read from the group, never guessed from the name', () => {
  const doc = makeDoc();
  assert.equal(resolveOrphanProjectId(doc.group, doc, {
    currentProjectId: 7, currentProjectMeta: { name: 'Annotated' },
    _cachedProjectsList: [],
  }), 7);

  // No data hook: the active project is only accepted while the modal shows it.
  const noHook = makeDoc({ projectId: null, shownName: 'Other' });
  assert.equal(resolveOrphanProjectId(noHook.group, noHook, {
    currentProjectId: 7, currentProjectMeta: { name: 'Annotated' },
    _cachedProjectsList: [{ id: 7, name: 'Annotated' }],
  }), null);

  // A duplicated name cannot identify a project.
  const ambiguous = makeDoc({ projectId: null, shownName: 'Annotated' });
  assert.equal(resolveOrphanProjectId(ambiguous.group, ambiguous, {
    currentProjectId: 7, currentProjectMeta: { name: 'Annotated' },
    _cachedProjectsList: [{ id: 7, name: 'Annotated' }, { id: 9, name: 'Annotated' }],
  }), null);
});

// ---------------------------------------------------------------------------
// install: exactly one listener, and inert without the node

test('install is inert in a shell without the button', () => {
  // Nothing to wire: no throw, and `installed` stays false so a later call with
  // the real group still attaches (pinned by the next test).
  installKeypointOrphans({ querySelector: () => null, getElementById: () => null });
});

test('install attaches exactly one click listener', () => {
  const doc = makeDoc();
  installKeypointOrphans(doc);
  assert.equal(doc.btn.listeners, 1);
  installKeypointOrphans(doc);
  assert.equal(doc.btn.listeners, 1, 'a second call is a no-op');
});

// ---------------------------------------------------------------------------
// the destructive flow

test('zero orphans: one GET, no dialog, no DELETE', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost({ count: 0 });

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.api, [['/api/projects/7/keypoint_schema/orphans', 'GET']]);
  assert.equal(calls.confirm.length, 0, 'zero must not open the confirm');
  assert.equal(doc.hint.textContent, 'kpschema.orphans.none');
});

test('cancel deletes nothing and leaves the trigger usable', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost({ confirmAnswer: false });

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.api.map((call) => call[1]), ['GET']);
  assert.equal(calls.confirm.length, 1);
  assert.equal(doc.btn.disabled, false);
  assert.equal(doc.btn.classList.contains('is-disabled'), false);
  assert.equal(doc.btn.hasAttribute('aria-disabled'), false);
});

test('the trigger stays focusable and reads busy while the confirm is open', async () => {
  // Visual audit 1, P1: disabling the focused button before `showConfirm`
  // leaves `document.activeElement` on BODY, so the dialog returns focus to the
  // background page behind the still-open settings modal.
  const doc = makeDoc();
  const { host, calls } = makeHost();
  let seen = null;
  host.showConfirm = async (title, text, opts) => {
    calls.confirm.push({ title, text, opts });
    seen = {
      disabled: doc.btn.disabled,
      busy: doc.btn.classList.contains('is-disabled'),
      ariaDisabled: doc.btn.getAttribute('aria-disabled'),
      ariaBusy: doc.btn.getAttribute('aria-busy'),
    };
    return true;
  };

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(seen, {
    disabled: false,          // the root cause: never `disabled`
    busy: true,               // the busy look is a class
    ariaDisabled: 'true',
    ariaBusy: 'true',
  });
  assert.equal(doc.btn.disabled, false);
  assert.equal(doc.btn.classList.contains('is-disabled'), false);
  assert.equal(doc.btn.hasAttribute('aria-busy'), false);
});

test('confirm sends GET then the module DELETE and reports the count', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost({ count: 3, deleted: 3 });

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.api, [
    ['/api/projects/7/keypoint_schema/orphans', 'GET'],
    ['/api/projects/7/keypoint_schema/orphans', 'DELETE'],
  ]);
  assert.equal(calls.confirm.length, 1);
  assert.equal(calls.confirm[0].opts.danger, true);
  assert.equal(calls.confirm[0].opts.focusCancel, true,
    'an irreversible delete focuses the safe answer');
  assert.equal(doc.hint.textContent, 'kpschema.orphans.done_other');
});

test('a project that is not the active one is refused before any request', async () => {
  const doc = makeDoc({ projectId: null, shownName: 'Other' });
  const { host, calls } = makeHost();

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.api, [], 'a destructive action must not guess a project');
  assert.equal(calls.confirm.length, 0);
  assert.equal(doc.hint.textContent, 'kpschema.orphans.otherProject');
});

test('a failed request surfaces the message and clears the busy state', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost();
  host.api = async () => { throw new Error('schema cannot be read'); };

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.errors, ['schema cannot be read']);
  assert.equal(doc.btn.classList.contains('is-disabled'), false);
  assert.equal(doc.btn.hasAttribute('aria-disabled'), false);
});

// ---------------------------------------------------------------------------
// js/ui.js: the additive `focusCancel` option (no other dialog changes)
//
// ui.js is loaded through the same data: URL trick, after a minimal DOM is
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
}

const ELEMENT_IDS = [
  'dialogModal', 'dialogTitle', 'dialogText', 'dialogInputWrap', 'dialogInput',
  'dialogHint', 'dialogCancel', 'dialogExtra', 'dialogOk', 'mainContent',
];
const elements = new Map(ELEMENT_IDS.map((id) => [id, new FakeEl('div', id)]));
elements.get('dialogModal').className = 'modal-backdrop';
elements.get('dialogOk').className = 'btn btn-primary';

window.t = (key) => key;
window.addEventListener = () => {};
window.removeEventListener = () => {};
globalThis.document = {
  body: new FakeEl('body', 'body'),
  getElementById: (id) => elements.get(id) || null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
  addEventListener() {},
  removeEventListener() {},
  contains: () => false,
  querySelector: () => null,
  querySelectorAll: () => [],
  activeElement: null,
};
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
    handle = setTimeout(() => reject(new Error('showConfirm never resolved')), 1000);
    handle.unref?.();
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(handle);
  }
}

test('focusCancel puts the initial focus on the safe answer', async () => {
  const pending = ui.showConfirm('title', 'body', { danger: true, focusCancel: true });
  assert.equal(elements.get('dialogCancel').hasAttribute('data-autofocus'), true);
  assert.equal(elements.get('dialogOk').hasAttribute('data-autofocus'), false);
  assert.equal(elements.get('dialogOk').className, 'btn btn-danger');
  ui._closeDialog(null);
  assert.equal(await settle(pending), false, 'the safe answer resolves false');
});

test('without the option every confirm keeps its old focus target', async () => {
  const pending = ui.showConfirm('title', 'body');
  assert.equal(elements.get('dialogOk').hasAttribute('data-autofocus'), true);
  assert.equal(elements.get('dialogCancel').hasAttribute('data-autofocus'), false);
  // A later alert must not inherit the safe-focus attribute from before.
  ui._closeDialog(true);
  assert.equal(await settle(pending), true);
  const alert = ui.showAlert('title', 'body');
  assert.equal(elements.get('dialogCancel').hasAttribute('data-autofocus'), false);
  assert.equal(elements.get('dialogOk').hasAttribute('data-autofocus'), true);
  ui._closeDialog(true);
  await settle(alert);
});
