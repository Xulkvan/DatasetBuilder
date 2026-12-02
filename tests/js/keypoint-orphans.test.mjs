// Explicit cleanup of keypoints outside the live schema (plan §7.4).
//
// The destructive client flow has no browser-independent test otherwise: this
// file pins the decisions `runOrphanCleanup` makes — zero shows no dialog,
// cancel deletes nothing, only a confirm deletes, and a project that is not the
// active one is refused before any request. Since 16.1.0 the delete is pinned
// to the number the dialog showed, so this file also pins the request body and
// the `409 error.schemaChanged` answer that reports the fresh `detail.count`
// instead of removing a wider set. It keeps the focus contract from visual
// audit 1, P1 too: the trigger must not be `disabled` while the confirm is
// open, because the dialog records `document.activeElement` as its return
// target.
//
// The delete reads its own response body, which `window.api()` flattens into a
// message, so the module calls `fetch` for it (js/features/import-dataset.js
// precedent) and this harness stubs `host.fetch`.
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
// The real `Intl.PluralRules` selector is handed to the data: URL module (the
// RU category for a count is the whole point of the `changed_*` family). The
// helper module is loaded the same way as the feature: `js/` is not ESM to
// node.
const FORMAT_SOURCE = await readFile(
  new URL('../../js/i18n-format.js', import.meta.url), 'utf8');
globalThis.__pluralForm = (await import(
  `data:text/javascript,${encodeURIComponent(FORMAT_SOURCE)}`)).pluralForm;
const STUB = "const currentLang = () => 'ru'; "
  + "const pluralForm = globalThis.__pluralForm;";
const orphans = await import(`data:text/javascript,${encodeURIComponent(
  SOURCE.replace(I18N_IMPORT, STUB))}`);

/** The digest a preview returns; the delete must echo it back. */
const FINGERPRINT = 'a1b2c3d4'.repeat(8);

const {
  ORPHANS_BTN_SELECTOR,
  ORPHANS_GROUP_ID,
  ORPHANS_HINT_SELECTOR,
  installKeypointOrphans,
  orphanBodyText,
  orphanNamesLine,
  resolveOrphanProjectId,
  responseMessage,
  runOrphanCleanup,
  schemaChangedCount,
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

/**
 * The `window`-shaped host. The preview count and set fingerprint come from
 * `api`; the delete goes through `fetch` because the module reads the 409 body
 * (see the header), so both are recorded. `conflict` answers the delete with the
 * router's 409 envelope; otherwise it answers 200.
 */
function makeHost({ count = 2, deleted = 2, confirmAnswer = true, conflict = null,
                    fingerprint = FINGERPRINT } = {}) {
  const calls = { api: [], fetch: [], confirm: [], errors: [], t: [] };
  const host = {
    currentProjectId: 7,
    currentProjectMeta: { name: 'Annotated' },
    _cachedProjectsList: [{ id: 7, name: 'Annotated' }],
    t: (key, params) => { calls.t.push([key, params]); return key; },
    api: async (url, opts) => {
      calls.api.push([url, (opts && opts.method) || 'GET']);
      return {
        count,
        names: count ? [{ name: 'old_tail', count }] : [],
        ...(fingerprint === null ? {} : { fingerprint }),
      };
    },
    fetch: async (url, opts) => {
      calls.fetch.push({
        url,
        method: (opts && opts.method) || 'GET',
        headers: opts && opts.headers,
        body: opts && opts.body ? JSON.parse(opts.body) : null,
      });
      if (conflict) return { status: 409, json: async () => conflict };
      return { status: 200, json: async () => ({ deleted, remaining: 0 }) };
    },
    csrfHeaders: (extra) => Object.assign(
      { 'X-Requested-With': 'DatasetBuilder', 'X-CSRF-Token': 'csrf-test' }, extra || {}),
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

test('the fresh count is read from detail.count, never from the message text', () => {
  // The router raises HTTPException(409, {...}), so the fields sit in `detail`.
  assert.equal(schemaChangedCount({ detail: { count: 5 } }), 5);
  assert.equal(schemaChangedCount({ detail: { count: 5 }, count: 9 }), 5,
    'the envelope wins');
  assert.equal(schemaChangedCount({ count: 7 }), 7, 'a flat body is accepted too');
  assert.equal(schemaChangedCount({ detail: { count: '5' } }), null,
    'the contract says an int: a string is not parsed');
  assert.equal(schemaChangedCount({ detail: { count: -1 } }), null);
  assert.equal(schemaChangedCount({ detail: { count: 1.5 } }), null);
  assert.equal(schemaChangedCount({ detail: {} }), null);
  assert.equal(schemaChangedCount(null), null);
  assert.equal(schemaChangedCount('409'), null);
});

test('a failed response body reads like api.js reads it', () => {
  assert.equal(responseMessage({ detail: 'plain text' }, null), 'plain text');
  assert.equal(responseMessage({ detail: { key: 'error.schemaChanged', fallback: 'fb' } }, null),
    'fb', 'an untranslated key falls back to the server fallback');
  const translated = { t: (key) => (key === 'error.schemaChanged' ? 'translated' : key) };
  assert.equal(responseMessage({ detail: { key: 'error.schemaChanged' } }, translated),
    'translated');
  assert.equal(responseMessage({}, null), '');
  assert.equal(responseMessage(null, null), '');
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
  assert.equal(calls.fetch.length, 0, 'and nothing is deleted');
  assert.equal(doc.hint.textContent, 'kpschema.orphans.none');
});

test('cancel deletes nothing and leaves the trigger usable', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost({ confirmAnswer: false });

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.api.map((call) => call[1]), ['GET']);
  assert.equal(calls.fetch.length, 0);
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

test('confirm pins the delete to the previewed count and reports the result', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost({ count: 3, deleted: 3 });

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.api, [['/api/projects/7/keypoint_schema/orphans', 'GET']],
    'the count comes from the preview GET');
  assert.equal(calls.fetch.length, 1);
  assert.equal(calls.fetch[0].url, '/api/projects/7/keypoint_schema/orphans');
  assert.equal(calls.fetch[0].method, 'DELETE');
  assert.deepEqual(calls.fetch[0].body,
    { expected_count: 3, expected_fingerprint: FINGERPRINT },
    'the delete is pinned to the set and count the dialog showed');
  assert.equal(calls.fetch[0].headers['Content-Type'], 'application/json');
  assert.equal(calls.fetch[0].headers['X-CSRF-Token'], 'csrf-test',
    'the CSRF double-submit header api.js adds is kept');
  assert.equal(calls.confirm.length, 1);
  assert.equal(calls.confirm[0].opts.danger, true);
  assert.equal(calls.confirm[0].opts.focusCancel, true,
    'an irreversible delete focuses the safe answer');
  assert.equal(doc.hint.textContent, 'kpschema.orphans.done_other');
  assert.deepEqual(calls.errors, []);
});

test('a 409 from a changed preview shows the fresh count and deletes nothing', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost({
    count: 1, // what the dialog showed; the schema changed to 5 since
    conflict: {
      detail: {
        key: 'error.schemaChanged',
        fallback: 'The keypoint schema changed; nothing was deleted',
        expected: 1,
        count: 5,
      },
    },
  });

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.equal(calls.fetch.length, 1, 'one DELETE: no retry, no second dialog');
  assert.deepEqual(calls.fetch[0].body,
    { expected_count: 1, expected_fingerprint: FINGERPRINT });
  assert.equal(calls.confirm.length, 1, 'the dialog is not reopened');
  assert.deepEqual(calls.errors, ['kpschema.orphans.changed_other'],
    'the sentence goes through setError, resolved by the plural family');
  assert.deepEqual(
    calls.t.filter(([key]) => key.startsWith('kpschema.orphans.changed')),
    [['kpschema.orphans.changed_many', { n: 5 }],
      ['kpschema.orphans.changed_other', { n: 5 }]],
    'the number is detail.count, resolved through Intl plural rules');
  assert.equal(doc.hint.textContent, '', 'nothing was deleted, so no result line');
  assert.equal(doc.btn.classList.contains('is-disabled'), false,
    'the next click reads a fresh count');
  assert.equal(doc.btn.hasAttribute('aria-disabled'), false);
  assert.equal(doc.btn.hasAttribute('aria-busy'), false);
});

test('a preview without a fingerprint still sends the count alone', async () => {
  // One release of compatibility: a server that predates the fingerprint answers
  // the preview without one, and the client must not invent a digest.
  const doc = makeDoc();
  const { host, calls } = makeHost({ count: 2, fingerprint: null });

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.equal(calls.fetch.length, 1);
  assert.deepEqual(calls.fetch[0].body, { expected_count: 2 });
});

test('a 409 without a usable count still says nothing was deleted', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost({
    count: 2,
    conflict: { detail: { key: 'error.schemaChanged' } },
  });

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.errors, ['error.schemaChanged'],
    'the router sentence, not a sentence with the preview count');
  assert.equal(calls.fetch.length, 1);
});

test('a delete refused with 400 reports the server sentence', async () => {
  const doc = makeDoc();
  const { host, calls } = makeHost({ count: 2 });
  let deletes = 0;
  host.fetch = async () => {
    deletes += 1;
    return {
      status: 400,
      json: async () => ({ detail: { key: 'error.schemaCountInvalid' } }),
    };
  };

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.equal(deletes, 1);
  assert.deepEqual(calls.errors, ['error.schemaCountInvalid']);
  assert.equal(doc.btn.classList.contains('is-disabled'), false);
});

test('a project that is not the active one is refused before any request', async () => {
  const doc = makeDoc({ projectId: null, shownName: 'Other' });
  const { host, calls } = makeHost();

  await runOrphanCleanup(doc.btn, doc.hint, doc, host);

  assert.deepEqual(calls.api, [], 'a destructive action must not guess a project');
  assert.equal(calls.confirm.length, 0);
  assert.equal(calls.fetch.length, 0);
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
// the dictionary: the sentences this flow prints exist in RU and EN

test('the changed sentence and the new error keys exist in both locales', async () => {
  const dict = await readFile(new URL('../../i18n.js', import.meta.url), 'utf8');
  const lines = dict.split('\n');
  const changed = lines.filter((line) => line.includes("'kpschema.orphans.changed_"));
  assert.equal(changed.length, 8, 'four plural forms in each locale');
  for (const line of changed) {
    assert.ok(line.includes('{n}'), 'the count is a placeholder, not a literal');
  }
  assert.ok(changed.some((line) => line.includes('Ничего не удалено')), 'RU sentence');
  assert.ok(changed.some((line) => line.includes('Nothing was deleted')), 'EN sentence');
  for (const form of ['one', 'few', 'many', 'other']) {
    const hits = lines.filter((line) => line.includes(`'kpschema.orphans.changed_${form}'`));
    assert.equal(hits.length, 2, `kpschema.orphans.changed_${form} exists in RU and EN`);
  }
  // RU agreement: the noun follows the numeral (1 точка, 2-4 точки, 5+ точек).
  const ru = (form) => changed.find((line) => line.includes(
    `'kpschema.orphans.changed_${form}'`));
  assert.ok(ru('one').includes('точка'), '1 -> точка');
  assert.ok(ru('few').includes('точки'), '2-4 -> точки');
  assert.ok(ru('many').includes('точек'), '5+ -> точек');
  assert.ok(ru('other').includes('точки'), 'a fraction -> точки');

  for (const key of ['error.schemaChanged', 'error.schemaCountInvalid',
    'error.schemaFingerprintInvalid']) {
    const hits = lines.filter((line) => line.includes(`'${key}'`));
    assert.equal(hits.length, 2, `${key} exists in RU and EN`);
  }
});

test('the changed sentence resolves the RU plural category for 1, 2-4 and 5+', () => {
  // 1 -> one, 2-4 -> few, 5+ -> many, 21 -> one (the 21-24 rule), a fraction ->
  // other. `pluralText` is the module's resolver; `pluralForm` here is Intl.
  const cases = [[1, 'one'], [2, 'few'], [4, 'few'], [5, 'many'], [21, 'one'],
    [1.5, 'other']];
  for (const [n, form] of cases) {
    const asked = [];
    orphans.pluralText('kpschema.orphans.changed', n, {},
      (key, params) => { asked.push([key, params]); return key; }, 'ru');
    assert.equal(asked[0][0], `kpschema.orphans.changed_${form}`, `n=${n}`);
    assert.equal(asked[0][1].n, n);
  }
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
