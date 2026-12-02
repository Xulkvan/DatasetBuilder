// `kp_N -> canonical` mapping table (plan §7.6, ADR-0025).
//
// `saveBody` is the only thing between a click on "Save mapping" and the loss
// of schema points: the §7.2 route replaces the point set with the body's, so
// a body that omits a point deletes it. This file pins that rule and the four
// decisions around it — which points get a row, what "—" sends, that the save
// re-reads the schema and refreshes the canvas, and that a failed save reports
// itself. It also pins the two audit-1 P2 behaviours: the previous project's
// rows and result line are gone the moment a load for *another* project starts
// (its own save re-renders in place and keeps the keyboard focus, visual audit
// 2), and a project whose identity cannot be proven shows a line instead of
// vanishing.
//
// The focus rule itself is audit 3, P2: a save remembers the element it started
// from and restores the save button only when the re-render dropped focus to
// `<body>` after replacing that element. Focus the user moved meanwhile — inside
// the block or outside it — is never taken back, and a rebuilt row `<select>`
// whose focus really was lost still hands the ring to the save button rather
// than leaving it on `<body>`.
//
// The module has no imports (it reads `window` on call, never at load), so the
// data: URL idiom from tests/js/display-crop.test.mjs is enough. The stub `t()`
// returns the key, so every expected string is an i18n key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/keypoint-canonical-map.js', import.meta.url), 'utf8');
assert.equal(/^import\s/m.test(SOURCE), false,
  'keypoint-canonical-map.js must stay import-free: update the loader in this test');

const map = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);

const {
  MAP_BLOCK_SELECTOR,
  MAP_GROUP_ID,
  MAP_NOTE_SELECTOR,
  MAP_ROWS_SELECTOR,
  MAP_SAVE_SELECTOR,
  MAP_STATUS_SELECTOR,
  assignedCount,
  installKeypointCanonicalMap,
  isKpName,
  loadCanonicalMap,
  mapRows,
  resolveSettingsProjectId,
  saveBody,
  saveCanonicalMap,
  selectionValue,
} = map;

// ---------------------------------------------------------------------------
// fakes

class FakeEl {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.textContent = '';
    this.value = '';
    this.hidden = false;
    this.children = [];
    this.listeners = [];
    this.parentNode = null;
    this.__attached = false;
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
  /** `Node.isConnected`: the ancestor chain reaches the attached block. */
  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node.__attached === true;
  }
  appendChild(node) {
    node.parentNode = this;
    this.children.push(node);
    return node;
  }
  replaceChildren() { this.children = []; }
  addEventListener(type, fn) { this.listeners.push({ type, fn }); }
  focus() { if (this.onFocus) this.onFocus(this); }
  contains(node) {
    if (node === this) return true;
    return this.children.some((child) => (
      !!child && typeof child.contains === 'function' && child.contains(node)));
  }
}

const NAMES = ['nose', 'withers', 'hip'];

/**
 * The block, the rows container, the status line, the save button and the
 * explanation line, reachable the way the module reaches them.
 * @param {{ hook?: number | null, shownName?: string, withNote?: boolean }} [opts]
 */
function makeDoc({ hook = null, shownName = 'Annotated', withNote = true } = {}) {
  const block = new FakeEl('div');
  const rows = new FakeEl('div');
  const status = new FakeEl('p');
  const btn = new FakeEl('button');
  // The root of the fake tree stands in for the document: everything appended
  // below it reports `isConnected`, a replaced node does not.
  block.__attached = true;
  block.hidden = true;
  block.querySelector = (selector) => {
    if (selector === MAP_ROWS_SELECTOR) return rows;
    if (selector === MAP_SAVE_SELECTOR) return btn;
    if (selector === MAP_STATUS_SELECTOR) return status;
    return null;
  };
  const note = withNote ? new FakeEl('p') : null;
  if (note) note.hidden = true;
  const group = { dataset: hook ? { projectId: String(hook) } : {} };
  const nameInput = { value: shownName };
  // A live document always has a `<body>`, and it is where a browser puts focus
  // when the focused node is removed (see `detach` below).
  const body = new FakeEl('body');
  const doc = {
    activeElement: null,
    body,
    getElementById: (id) => {
      if (id === MAP_GROUP_ID) return group;
      if (id === 'projectNameInput') return nameInput;
      return null;
    },
    querySelector: (selector) => {
      if (selector === MAP_BLOCK_SELECTOR) return block;
      if (selector === MAP_NOTE_SELECTOR) return note;
      return null;
    },
    createElement: (tag) => {
      const node = new FakeEl(tag);
      node.onFocus = record;
      return node;
    },
  };
  // `document.activeElement` as the browser reports it: `focus()` moves it, and
  // a replaced node keeps it until something else takes the focus.
  const record = (node) => { doc.activeElement = node; };
  // A browser moves focus out of a subtree the moment it becomes hidden
  // (`activeElement` becomes `<body>`), which is exactly how the save used to
  // lose the button's focus. The fake mirrors that so "hidden and shown again"
  // cannot pass for "never hidden".
  let blockHidden = true;
  Object.defineProperty(block, 'hidden', {
    get: () => blockHidden,
    set: (value) => {
      blockHidden = !!value;
      const active = doc.activeElement;
      if (blockHidden && active && block.contains(active)) doc.activeElement = body;
    },
  });
  // The tree `contains()` walks; the closures above stand in for the selectors.
  block.appendChild(rows);
  block.appendChild(btn);
  block.appendChild(status);
  if (note) block.appendChild(note);
  for (const node of [block, rows, status, btn]) node.onFocus = record;
  // Removing a focused node also detaches it from the document and moves the
  // focus to `<body>`, which is what makes a replaced row `<select>` different
  // from a button that survives the re-render.
  const detach = (node) => {
    if (doc.activeElement && (doc.activeElement === node || node.contains(doc.activeElement))) {
      doc.activeElement = body;
    }
    node.parentNode = null;
    for (const child of node.children) detach(child);
  };
  rows.replaceChildren = () => {
    for (const child of rows.children) detach(child);
    rows.children = [];
  };
  return { doc, block, rows, status, btn, note, group, nameInput };
}

/**
 * The `window`-shaped host the module reads, with every call recorded.
 * @param {{ cached?: Array<{ id?: unknown, name?: unknown }> }} [opts]
 * @param {(url: string, method: string, opts?: any) => any} [handler]
 */
function makeHost({ cached = [{ id: 7, name: 'Annotated' }] } = {}, handler) {
  const calls = { api: [], schemaLoads: [], t: [], haptic: [] };
  const host = {
    _cachedProjectsList: cached,
    t: (key, params) => { calls.t.push([key, params]); return key; },
    api: async (url, opts) => {
      const method = (opts && opts.method) || 'GET';
      calls.api.push([url, method, opts && opts.body]);
      return handler ? await handler(url, method, opts) : {};
    },
    loadKeypointSchema: async (id, force) => { calls.schemaLoads.push([id, force]); },
    haptic: (kind) => { calls.haptic.push(kind); },
  };
  return { host, calls };
}

/** A GET response for the five-row YOLO case. */
function kpSchema(count) {
  return Array.from({ length: count }, (_, index) => ({ name: `kp_${index + 1}` }));
}

// ---------------------------------------------------------------------------
// the pure helpers

test('a row is a kp_N point or a point that already carries a canonical', () => {
  assert.equal(isKpName('kp_1'), true);
  assert.equal(isKpName('KP_12'), true, 'the placeholder is matched case-insensitively');
  assert.equal(isKpName(' kp_3 '), true);
  assert.equal(isKpName('kp_x'), false);
  assert.equal(isKpName('nose'), false);
  assert.equal(isKpName(null), false);

  const schema = [
    { name: 'kp_1' }, { name: 'kp_2' }, { name: 'kp_3' }, { name: 'kp_4' }, { name: 'kp_5' },
    { name: 'nose' },
    { name: 'left_front_joint', canonical: 'withers' },
    null,
    { name: '   ' },
    { canonical: 'hip' },
  ];
  assert.deepEqual(mapRows(schema).map((row) => row.name),
    ['kp_1', 'kp_2', 'kp_3', 'kp_4', 'kp_5', 'left_front_joint'],
    'stored order, and a plain named point without a canonical gets no row');

  assert.deepEqual(mapRows([{ name: 'nose' }, { name: 'neck' }]), [],
    'a literal schema has nothing to map');
  assert.deepEqual(mapRows(null), []);
});

test('the select value is the stored canonical only when the vocabulary has it', () => {
  assert.equal(selectionValue('nose', NAMES), 'nose');
  assert.equal(selectionValue(' nose ', NAMES), 'nose');
  assert.equal(selectionValue('head_top', NAMES), '', 'outside the vocabulary: no override');
  assert.equal(selectionValue('', NAMES), '');
  assert.equal(selectionValue(null, NAMES), '');
});

test('the PUT body names every stored point and canonical only on the rows', () => {
  const schema = [
    { name: 'kp_1', label_ru: 'Точка', edges: [1] },
    { name: 'kp_2', parent: 'kp_1' },
    { name: 'nose' },
    { name: 'kp_4', canonical: 'hip' },
    { name: 'kp_5' },
  ];
  const selections = new Map([['kp_1', 'nose'], ['kp_2', 'withers'], ['kp_4', '']]);

  assert.deepEqual(saveBody(schema, selections), [
    { name: 'kp_1', canonical: 'nose' },
    { name: 'kp_2', canonical: 'withers' },
    { name: 'nose' },
    { name: 'kp_4', canonical: '' },
    { name: 'kp_5' },
  ], 'every point, stored order, "" for a cleared row, no key for an unmapped one');

  // The merge in §7.1 keeps whatever the body does not send, so the body must
  // never carry the graph, the labels or the parent.
  for (const point of saveBody(schema, selections)) {
    for (const key of Object.keys(point)) {
      assert.ok(key === 'name' || key === 'canonical', `unexpected key ${key}`);
    }
  }
  assert.equal(saveBody([], selections).length, 0);
  assert.equal(assignedCount(selections), 2, 'a cleared row is not an assignment');
});

// ---------------------------------------------------------------------------
// which project

test('the project comes from the hook id, else from a unique name — never a guess', () => {
  const hooked = makeDoc({ hook: 12, shownName: 'Anything' });
  assert.equal(resolveSettingsProjectId(hooked.group, hooked.doc, {
    _cachedProjectsList: [{ id: 7, name: 'Annotated' }],
  }), 12, 'the hook wins over the name');

  const named = makeDoc({ shownName: 'Annotated' });
  assert.equal(resolveSettingsProjectId(named.group, named.doc, {
    _cachedProjectsList: [{ id: 7, name: 'Annotated' }, { id: 9, name: 'Other' }],
  }), 7);

  const duplicate = makeDoc({ shownName: 'dup-map-76' });
  assert.equal(resolveSettingsProjectId(duplicate.group, duplicate.doc, {
    _cachedProjectsList: [{ id: 15, name: 'dup-map-76' }, { id: 16, name: 'dup-map-76' }],
  }), null, 'a duplicated name cannot identify a project');

  const blank = makeDoc({ shownName: '  ' });
  assert.equal(resolveSettingsProjectId(blank.group, blank.doc, { _cachedProjectsList: [] }), null);
  assert.equal(resolveSettingsProjectId(null, named.doc, null), null);
});

// ---------------------------------------------------------------------------
// render

test('a kp_1..kp_5 schema renders five rows in stored order with the vocabulary', async () => {
  const view = makeDoc({ hook: 12 });
  const { host, calls } = makeHost({}, () => ({ schema: kpSchema(5), canonical_names: NAMES }));

  await loadCanonicalMap(view.doc, host);

  assert.deepEqual(calls.api, [['/api/projects/12/keypoint_schema', 'GET', undefined]]);
  assert.equal(view.block.hidden, false);
  assert.equal(view.note.hidden, true, 'a proven project needs no explanation');
  assert.equal(view.rows.children.length, 5);
  assert.deepEqual(view.rows.children.map((row) => row.children[0].textContent),
    ['kp_1', 'kp_2', 'kp_3', 'kp_4', 'kp_5']);

  const select = view.rows.children[0].children[1];
  assert.equal(view.rows.children[0].className, 'c-kpmap__row');
  assert.deepEqual(select.children.map((option) => option.value), ['', 'nose', 'withers', 'hip']);
  assert.equal(select.children[0].textContent, 'kpschema.map.none');
  assert.equal(select.children[1].textContent, 'nose');
  assert.equal(select.value, '', 'nothing assigned yet');
});

test('a stored canonical shows in its row; a literal schema hides the block', async () => {
  const view = makeDoc({ hook: 12 });
  const schema = [
    { name: 'nose' },
    { name: 'ear', canonical: 'hip' },
    { name: 'kp_2' },
  ];
  const { host } = makeHost({}, () => ({ schema, canonical_names: NAMES }));

  await loadCanonicalMap(view.doc, host);

  assert.equal(view.block.hidden, false);
  assert.deepEqual(view.rows.children.map((row) => row.children[0].textContent), ['ear', 'kp_2']);
  assert.equal(view.rows.children[0].children[1].value, 'hip');
  assert.equal(view.rows.children[1].children[1].value, '');

  const empty = makeDoc({ hook: 16 });
  const literal = makeHost({}, () => ({
    schema: [{ name: 'nose' }, { name: 'neck' }], canonical_names: NAMES }));
  await loadCanonicalMap(empty.doc, literal.host);
  assert.equal(empty.block.hidden, true, 'no rows: the block stays hidden');
  assert.equal(empty.rows.children.length, 0);
  assert.equal(empty.note.hidden, true);
});

test('a duplicated project name explains the hidden block instead of vanishing', async () => {
  const view = makeDoc({ shownName: 'dup-map-76' });
  const { host, calls } = makeHost({ cached: [
    { id: 15, name: 'dup-map-76' }, { id: 16, name: 'dup-map-76' }] });

  await loadCanonicalMap(view.doc, host);

  assert.deepEqual(calls.api, [], 'a save target must not be guessed');
  assert.equal(view.block.hidden, true);
  assert.equal(view.note.hidden, false, 'the line the user can act on');
});

// ---------------------------------------------------------------------------
// the stale-panel window (visual audit 1, P2; audit 1, P2-3)

test('a new project clears the previous rows, result line and save target first', async () => {
  const view = makeDoc({ hook: 12 });
  const { host } = makeHost({}, () => ({ schema: kpSchema(5), canonical_names: NAMES }));
  await loadCanonicalMap(view.doc, host);
  await saveCanonicalMap(view.doc, host);
  assert.equal(view.rows.children.length, 5);
  assert.equal(view.status.textContent, 'kpschema.map.saved');

  // The user picks another project in the modal: the hook id changes, the name
  // may not (duplicates are legal).
  view.group.dataset.projectId = '13';
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const slow = makeHost({}, () => gate.then(() => ({
    schema: [{ name: 'kp_9' }], canonical_names: NAMES })));

  const pending = loadCanonicalMap(view.doc, slow.host);
  assert.equal(view.block.hidden, true, 'hidden before the new GET returns');
  assert.equal(view.rows.children.length, 0, 'the previous project rows are gone');
  assert.equal(view.status.textContent, '', 'and so is the previous result line');

  // A click in this window must not PUT the previous project's mapping.
  await saveCanonicalMap(view.doc, slow.host);
  assert.deepEqual(slow.calls.api.filter((call) => call[1] === 'PUT'), []);

  release();
  await pending;
  assert.equal(view.block.hidden, false);
  assert.deepEqual(view.rows.children.map((row) => row.children[0].textContent), ['kp_9']);
});

// ---------------------------------------------------------------------------
// the save reloads this panel in place (visual audit 2, P2; audit 3, P2)

test('a save re-renders the rows in place and keeps focus on the save button', async () => {
  const view = makeDoc({ hook: 12 });
  const { host } = makeHost({}, () => ({ schema: kpSchema(3), canonical_names: NAMES }));
  await loadCanonicalMap(view.doc, host);
  assert.equal(view.rows.children.length, 3);

  // The keyboard path: Tab reaches "Save mapping", Enter activates it.
  view.btn.focus();
  assert.equal(view.doc.activeElement, view.btn);

  await saveCanonicalMap(view.doc, host);

  assert.equal(view.block.hidden, false,
    'the block the save button lives in is never hidden by its own save');
  assert.equal(view.rows.children.length, 3, 'rows re-rendered from the fresh read');
  assert.equal(view.doc.activeElement, view.btn, 'focus never leaves the block');
  assert.equal(view.status.textContent, 'kpschema.map.saved');
  assert.equal(view.status.getAttribute('role'), 'status', 'the result line is announced');
  assert.equal(view.status.getAttribute('aria-busy'), null);
});

test('a save with the focus in a row moves it to the save button, never to <body>', async () => {
  const view = makeDoc({ hook: 12 });
  const { host } = makeHost({}, () => ({ schema: kpSchema(2), canonical_names: NAMES }));
  await loadCanonicalMap(view.doc, host);
  const select = view.rows.children[0].children[1];
  select.focus();
  assert.equal(view.doc.activeElement, select);

  await saveCanonicalMap(view.doc, host);

  assert.equal(view.block.hidden, false);
  assert.equal(select.isConnected, false,
    'the re-render replaced it: that is why the button takes the focus');
  assert.notEqual(view.doc.activeElement, select, 'the replaced select cannot keep focus');
  assert.equal(view.doc.activeElement, view.btn, 'the ring lands on the save button');
});

test('a save never pulls focus back from the search field the user moved to', async () => {
  // Audit 3, P2: the restore used to ask "is focus inside the block now?" and
  // so took focus back from wherever the user had moved it while the reload was
  // in flight. The rule is "was the element the save started from replaced?";
  // the save button survives, so the focus is left alone.
  const view = makeDoc({ hook: 12 });
  let gets = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let reloadStarted;
  const reloading = new Promise((resolve) => { reloadStarted = resolve; });
  const { host } = makeHost({}, async (url, method) => {
    if (method === 'PUT') return { count: 2 };
    gets += 1;
    if (gets === 3) {
      // The panel reloads the project it just wrote: the user tabs away here.
      reloadStarted();
      await gate;
    }
    return { schema: kpSchema(2), canonical_names: NAMES };
  });

  await loadCanonicalMap(view.doc, host);
  view.btn.focus();
  const pending = saveCanonicalMap(view.doc, host);
  await reloading;
  const search = new FakeEl('input');
  view.doc.activeElement = search;
  release();
  await pending;

  assert.equal(gets, 3, 'one load, the re-read before the PUT, one reload after');
  assert.equal(view.block.hidden, false);
  assert.equal(view.rows.children.length, 2, 'the rows were re-rendered in place');
  assert.equal(view.doc.activeElement, search,
    'a save does not take focus back from another field');
  assert.equal(view.btn.classList.contains('is-disabled'), false);
});

test('a save keeps the focus the user moved to even when a row control was replaced', async () => {
  // Audit 1, P2: a replaced anchor alone is not enough. The restore also needs
  // the re-render to have dropped focus to `<body>`; a user who moved to another
  // field while the reload was in flight keeps that field even though the row
  // `<select>` the save started from is gone.
  const view = makeDoc({ hook: 12 });
  let gets = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let reloadStarted;
  const reloading = new Promise((resolve) => { reloadStarted = resolve; });
  const { host } = makeHost({}, async (url, method) => {
    if (method === 'PUT') return { count: 2 };
    gets += 1;
    if (gets === 3) {
      // The post-save reload: the user moves on before it renders.
      reloadStarted();
      await gate;
    }
    return { schema: kpSchema(2), canonical_names: NAMES };
  });

  await loadCanonicalMap(view.doc, host);
  const select = view.rows.children[0].children[1];
  select.focus();
  assert.equal(view.doc.activeElement, select, 'the save starts in a row control');
  const pending = saveCanonicalMap(view.doc, host);
  await reloading;
  const search = new FakeEl('input');
  view.doc.activeElement = search;
  release();
  await pending;

  assert.equal(select.isConnected, false, 'the re-render did replace the anchor');
  assert.equal(view.doc.activeElement, search,
    'focus stays where the user moved it, even though the remembered control was replaced');
  assert.equal(view.rows.children.length, 2, 'the rows were re-rendered in place');
});

// ---------------------------------------------------------------------------
// save

test('the save rebuilds its body from a fresh read and refreshes the canvas', async () => {
  const view = makeDoc({ hook: 12 });
  const initial = [{ name: 'kp_1' }, { name: 'kp_2' }, { name: 'kp_3' }];
  const grown = [...initial, { name: 'added_between' }];
  const reads = [];
  const { host, calls } = makeHost({}, (url, method) => {
    if (method === 'PUT') return { count: 4 };
    reads.push(url);
    // The panel's own load, then the re-read made right before the PUT, where
    // another writer has already added a point.
    return { schema: reads.length === 1 ? initial : grown, canonical_names: NAMES };
  });

  await loadCanonicalMap(view.doc, host);
  const first = view.rows.children[0].children[1];
  first.value = 'nose';
  first.listeners[0].fn();

  await saveCanonicalMap(view.doc, host);

  const puts = calls.api.filter((call) => call[1] === 'PUT');
  assert.equal(puts.length, 1);
  assert.equal(puts[0][0], '/api/projects/12/keypoint_schema');
  assert.deepEqual(JSON.parse(puts[0][2]), { schema: [
    { name: 'kp_1', canonical: 'nose' },
    { name: 'kp_2', canonical: '' },
    { name: 'kp_3', canonical: '' },
    { name: 'added_between' },
  ] }, 'every point stored at save time, and only the chosen mapping');

  assert.deepEqual(calls.schemaLoads, [[12, true]], 'the canvas schema is reloaded, forced');
  assert.equal(view.status.textContent, 'kpschema.map.saved');
  assert.equal(view.status.getAttribute('role'), 'status');
  assert.deepEqual(calls.t.filter(([key]) => key === 'kpschema.map.saved'), [
    ['kpschema.map.saved', { n: 1 }],
  ]);
  assert.deepEqual(calls.haptic, ['success']);
  assert.equal(view.btn.classList.contains('is-disabled'), false);
});

test('a cleared row sends "" and the result line goes before the request', async () => {
  const view = makeDoc({ hook: 12 });
  const schema = [{ name: 'kp_1', canonical: 'nose' }, { name: 'kp_2' }];
  const { host, calls } = makeHost({}, () => ({ schema, canonical_names: NAMES }));

  await loadCanonicalMap(view.doc, host);
  const select = view.rows.children[0].children[1];
  assert.equal(select.value, 'nose');
  select.value = '';
  select.listeners[0].fn();

  await saveCanonicalMap(view.doc, host);

  const put = calls.api.find((call) => call[1] === 'PUT');
  assert.deepEqual(JSON.parse(put[2]), { schema: [
    { name: 'kp_1', canonical: '' },
    { name: 'kp_2', canonical: '' },
  ] }, 'the cleared row is "", the other row keeps the "no override" it shows');
  assert.equal(view.status.textContent, 'kpschema.map.saved');
  assert.deepEqual(view.status.getAttribute('role'), 'status');
});

test('a second save clears the previous result line and reports a failure', async () => {
  const view = makeDoc({ hook: 12 });
  const schema = [{ name: 'kp_1' }];
  const host = makeHost({}, () => ({ schema, canonical_names: NAMES }));

  await loadCanonicalMap(view.doc, host.host);
  await saveCanonicalMap(view.doc, host.host);
  assert.equal(view.status.textContent, 'kpschema.map.saved');

  let failNext = true;
  host.host.api = async (url, opts) => {
    const method = (opts && opts.method) || 'GET';
    host.calls.api.push([url, method, opts && opts.body]);
    if (method === 'PUT' && failNext) {
      failNext = false;
      throw new Error('schema rejected');
    }
    return { schema, canonical_names: NAMES };
  };

  const pending = saveCanonicalMap(view.doc, host.host);
  assert.equal(view.status.textContent, '',
    'the stale "saved" line is not shown next to a busy button');
  assert.equal(view.btn.classList.contains('is-disabled'), true);
  assert.equal(view.btn.getAttribute('aria-busy'), 'true');
  assert.equal(view.btn.hasAttribute('disabled'), false,
    'never the disabled attribute: the button keeps focus');

  await pending;
  assert.equal(view.status.textContent, 'kpschema.map.error: schema rejected');
  assert.equal(view.status.getAttribute('role'), 'alert');
  assert.equal(view.btn.classList.contains('is-disabled'), false);
  assert.equal(view.btn.hasAttribute('aria-busy'), false);
});

// ---------------------------------------------------------------------------
// install

test('install is inert in a shell without the block and attaches one listener', () => {
  installKeypointCanonicalMap({ querySelector: () => null });

  const view = makeDoc({ hook: 12 });
  installKeypointCanonicalMap(view.doc);
  assert.equal(view.btn.listeners.length, 1);
  installKeypointCanonicalMap(view.doc);
  assert.equal(view.btn.listeners.length, 1, 'a second call is a no-op');
  assert.equal(view.btn.listeners[0].type, 'click');

  // Nothing is drawn before the modal opens; the click handler is the only seam.
  assert.equal(view.rows.children.length, 0);
});
