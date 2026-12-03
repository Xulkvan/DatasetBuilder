// Interpolation dialog contract (node --test), V16.1.0 plan §7.3–§7.4.
//
// `js/features/interpolation.js` has no imports, so — like
// `tests/js/i18n-format.test.mjs` — the source is read and imported through a
// `data:` URL (the repo is CommonJS to Node, so a bare `import()` of a `.js`
// module fails). `showChoice` is faked: the real one only owns `#dialogModal`
// focus/Escape (covered by `tests/js/dialog-choice.test.mjs`), and this flow only
// depends on `{ title, note, choices, render }` plus the resolved answer.
//
// Assertions are on the keys and parameters the module passes to `t()` and on
// the callbacks it invokes, never on translated copy: a wording change in
// `i18n.js` must not break this file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/* ------------------------------------------------------------------------- */
/* Minimal element tree: append/remove, attributes, listeners, checked state. */
/* ------------------------------------------------------------------------- */

class FakeNode {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.className = '';
    this.textContent = '';
    this.type = '';
    this.name = '';
    this.value = '';
    this.checked = false;
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.attrs = new Map();
  }

  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    if (child.parentNode === this) child.parentNode = null;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  setAttribute(name, value) { this.attrs.set(name, String(value)); }

  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }

  addEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  dispatch(type) {
    for (const fn of this.listeners.get(type) || []) fn({ type, target: this });
  }
}

globalThis.document = {
  createElement: (tag) => new FakeNode(tag),
  createTextNode: (text) => {
    const node = new FakeNode('#text');
    node.textContent = String(text);
    return node;
  },
};

const SOURCE = await readFile(
  new URL('../../js/features/interpolation.js', import.meta.url), 'utf8');
const { createInterpolation } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

/* ------------------------------------------------------------------------- */
/* Harness                                                                    */
/* ------------------------------------------------------------------------- */

const BOTH_DIRECTIONS = {
  annotation_id: 812,
  animal_id: 5,
  image_id: 940,
  frame_index: 42,
  prev: { from_frame: 39, to_frame: 42, count: 2, existing: 0 },
  next: { from_frame: 42, to_frame: 46, count: 3, existing: 0 },
  reason: null,
};

const WRITTEN = {
  direction: 'prev',
  from_frame: 39,
  to_frame: 42,
  created: 2,
  updated: 0,
  skipped: 0,
  interpolated_frames: 2,
  reason: null,
};

/** Let every pending microtask (the awaited save and API calls) run. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function makeHarness(overrides = {}) {
  const calls = {
    api: [],
    status: [],
    errors: [],
    haptics: [],
    saves: 0,
    refreshes: 0,
    dialogs: [],
    t: [],
  };
  let host = null;
  let resolveDialog = null;

  const box = 'box' in overrides ? overrides.box : { id: 812, animal_id: 5 };
  const ctx = {
    api: async (url, opts) => {
      calls.api.push({ url, opts });
      if (url.includes('/interpolate/candidates')) {
        if (overrides.previewError) throw overrides.previewError;
        return overrides.preview;
      }
      if (overrides.applyError) throw overrides.applyError;
      return overrides.applied ?? WRITTEN;
    },
    t: (key, params) => {
      calls.t.push({ key, params });
      return key;
    },
    showChoice: (options) => {
      calls.dialogs.push(options);
      host = new FakeNode('div');
      options.render(host, { setConfirmEnabled() {} });
      return new Promise((resolve) => { resolveDialog = resolve; });
    },
    haptic: (kind) => calls.haptics.push(kind),
    setStatus: (message) => calls.status.push(message),
    setError: (message) => calls.errors.push(message),
    requireImage: () => overrides.hasImage ?? true,
    save: async () => { calls.saves += 1; },
    getProjectId: () => ('projectId' in overrides ? overrides.projectId : 7),
    getSelectedBox: () => box,
    refresh: async () => { calls.refreshes += 1; },
  };

  const open = createInterpolation(ctx);
  return {
    calls,
    open,
    host: () => host,
    answer: (value) => resolveDialog(value),
    tCall: (key) => calls.t.find((call) => call.key === key),
  };
}

/** Run the flow until the dialog is open, then hand the fake host back. */
async function openDialog(harness) {
  const pending = harness.open();
  await flush();
  return { pending, host: harness.host() };
}

/* ------------------------------------------------------------------------- */
/* DOM queries over the fake tree                                             */
/* ------------------------------------------------------------------------- */

function findAll(root, predicate, out = []) {
  for (const child of root.children) {
    if (predicate(child)) out.push(child);
    findAll(child, predicate, out);
  }
  return out;
}

const byClass = (root, className) =>
  findAll(root, (node) => node.className === className);

const radios = (root) => findAll(
  root, (node) => node.tagName === 'INPUT' && node.type === 'radio');

const radio = (root, direction) =>
  radios(root).find((node) => node.value === direction);

const checkboxInput = (root) => {
  const row = byClass(root, 'checkbox-inline')[0];
  return row ? row.children.find((node) => node.type === 'checkbox') : null;
};

/* ------------------------------------------------------------------------- */
/* 1–2. Both directions: the dialog body and the exact POST body              */
/* ------------------------------------------------------------------------- */

test('both directions render a radio group with prev checked and autofocused', async () => {
  const harness = makeHarness({ preview: BOTH_DIRECTIONS });
  const { pending, host } = await openDialog(harness);

  const [group] = byClass(host, 'radio-group');
  assert.ok(group, 'expected a .radio-group fieldset');
  assert.equal(group.tagName, 'FIELDSET');
  assert.equal(radios(group).length, 2);

  const prev = radio(group, 'prev');
  const next = radio(group, 'next');
  assert.ok(prev && next, 'expected one radio per direction');
  assert.equal(prev.checked, true);
  assert.equal(prev.getAttribute('data-autofocus'), '');
  assert.equal(next.checked, false);
  assert.equal(next.getAttribute('data-autofocus'), null);

  // The occupied count comes from the preview and drives the option text.
  assert.deepEqual(harness.tCall('interpolate.prevOption').params, {
    from: 39, to: 42, n: 2, existing: 0,
  });
  assert.deepEqual(harness.tCall('interpolate.nextOption').params, {
    from: 42, to: 46, n: 3, existing: 0,
  });

  // existing === 0 on the default direction: no overwrite row at all.
  assert.equal(byClass(host, 'checkbox-inline').length, 0);

  harness.answer('apply');
  await pending;
});

test('apply posts exactly {annotation_id, direction, overwrite} and refreshes', async () => {
  const harness = makeHarness({ preview: BOTH_DIRECTIONS });
  const { pending } = await openDialog(harness);

  harness.answer('apply');
  await pending;

  assert.equal(harness.calls.api.length, 2);
  assert.equal(harness.calls.api[0].url,
    '/api/projects/7/interpolate/candidates?annotation_id=812');
  assert.equal(harness.calls.api[1].url, '/api/projects/7/interpolate');
  assert.equal(harness.calls.api[1].opts.method, 'POST');
  assert.equal(harness.calls.api[1].opts.headers['Content-Type'],
    'application/json');
  assert.deepEqual(JSON.parse(harness.calls.api[1].opts.body), {
    annotation_id: 812,
    direction: 'prev',
    overwrite: false,
  });

  // A written result reports the counts, haptics and refreshes the list.
  assert.deepEqual(harness.tCall('interpolate.result').params,
    { created: 2, updated: 0, skipped: 0 });
  assert.deepEqual(harness.calls.haptics, ['success']);
  assert.equal(harness.calls.refreshes, 1);
});

/* ------------------------------------------------------------------------- */
/* 3. Overwrite row: only for an occupied direction, last, resets on switch   */
/* ------------------------------------------------------------------------- */

test('the overwrite row follows an occupied direction and resets on switch', async () => {
  const preview = {
    ...BOTH_DIRECTIONS,
    prev: { from_frame: 39, to_frame: 42, count: 2, existing: 0 },
    next: { from_frame: 42, to_frame: 46, count: 3, existing: 2 },
  };
  const harness = makeHarness({ preview });
  const { pending, host } = await openDialog(harness);
  const group = byClass(host, 'radio-group')[0];

  // Default direction is prev (existing 0): no row.
  assert.equal(byClass(host, 'checkbox-inline').length, 0);

  // Switch to next (existing 2): the row is the last child and starts unchecked.
  const nextRadio = radio(group, 'next');
  nextRadio.checked = true;
  nextRadio.dispatch('change');
  let rows = byClass(host, 'checkbox-inline');
  assert.equal(rows.length, 1);
  assert.equal(host.children[host.children.length - 1], rows[0]);
  assert.equal(checkboxInput(host).checked, false);

  // Tick it, then go back to prev: the row is removed and overwrite resets.
  const checkbox = checkboxInput(host);
  checkbox.checked = true;
  checkbox.dispatch('change');

  const prevRadio = radio(group, 'prev');
  prevRadio.checked = true;
  prevRadio.dispatch('change');
  rows = byClass(host, 'checkbox-inline');
  assert.equal(rows.length, 0);

  harness.answer('apply');
  await pending;
  assert.equal(JSON.parse(harness.calls.api[1].opts.body).overwrite, false);
  assert.equal(JSON.parse(harness.calls.api[1].opts.body).direction, 'prev');
});

/* ------------------------------------------------------------------------- */
/* 4. One direction: no radio group, a single option line                    */
/* ------------------------------------------------------------------------- */

test('a single direction renders one option line and no radio group', async () => {
  const preview = {
    ...BOTH_DIRECTIONS,
    prev: { from_frame: 39, to_frame: 42, count: 2, existing: 0 },
    next: null,
  };
  const harness = makeHarness({ preview });
  const { pending, host } = await openDialog(harness);

  assert.equal(byClass(host, 'radio-group').length, 0);
  assert.equal(radios(host).length, 0);
  const lines = byClass(host, 'radio-sub');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].textContent, 'interpolate.prevOption');

  harness.answer('apply');
  await pending;
  assert.equal(JSON.parse(harness.calls.api[1].opts.body).direction, 'prev');
});

/* ------------------------------------------------------------------------- */
/* 5–6. Zero-write reasons and a missing annotation id                       */
/* ------------------------------------------------------------------------- */

test('no counterpart is a status line with the animal id, never a dialog', async () => {
  const harness = makeHarness({
    preview: {
      ...BOTH_DIRECTIONS,
      prev: null,
      next: null,
      reason: 'no_counterpart',
    },
  });

  await harness.open();

  assert.equal(harness.calls.dialogs.length, 0);
  assert.equal(harness.calls.api.length, 1);
  assert.deepEqual(harness.calls.status, ['interpolate.noCounterpart']);
  assert.deepEqual(harness.tCall('interpolate.noCounterpart').params, { id: 5 });
});

test('a box without an annotation id after save stops before the preview', async () => {
  const harness = makeHarness({ box: { animal_id: 5, id: null } });

  await harness.open();

  assert.equal(harness.calls.saves, 1);
  assert.equal(harness.calls.api.length, 0);
  assert.equal(harness.calls.dialogs.length, 0);
  assert.deepEqual(harness.calls.status, ['interpolate.noBox']);
});

/* ------------------------------------------------------------------------- */
/* 7–9. Apply results                                                        */
/* ------------------------------------------------------------------------- */

test('an all-skipped apply reports resultZero, not a success summary', async () => {
  const harness = makeHarness({
    preview: BOTH_DIRECTIONS,
    applied: {
      ...WRITTEN,
      created: 0,
      updated: 0,
      skipped: 2,
      interpolated_frames: 0,
    },
  });
  const { pending } = await openDialog(harness);

  harness.answer('apply');
  await pending;

  assert.deepEqual(harness.calls.status.slice(-1), ['interpolate.resultZero']);
  assert.equal(harness.tCall('interpolate.result'), undefined);
});

test('a null frame_index is not a video frame: status, no dialog', async () => {
  const harness = makeHarness({
    preview: { ...BOTH_DIRECTIONS, frame_index: null },
  });

  await harness.open();

  assert.equal(harness.calls.dialogs.length, 0);
  assert.deepEqual(harness.calls.status, ['interpolate.needVideo']);
});

test('an out_of_scope apply is a status line with no haptic and no refresh', async () => {
  const harness = makeHarness({
    preview: BOTH_DIRECTIONS,
    applied: {
      direction: 'prev',
      from_frame: null,
      to_frame: null,
      created: 0,
      updated: 0,
      skipped: 0,
      interpolated_frames: 0,
      reason: 'out_of_scope',
    },
  });
  const { pending } = await openDialog(harness);

  harness.answer('apply');
  await pending;

  assert.deepEqual(harness.calls.status.slice(-1), ['interpolate.outOfScope']);
  assert.deepEqual(harness.calls.haptics, []);
  assert.equal(harness.calls.refreshes, 0);
});

/* ------------------------------------------------------------------------- */
/* 10–12. Failures and guards                                                */
/* ------------------------------------------------------------------------- */

test('a thrown preview reports the message through setError, with no dialog', async () => {
  const harness = makeHarness({
    previewError: new Error('Annotation not found'),
  });

  await harness.open();

  assert.deepEqual(harness.calls.errors, ['Annotation not found']);
  assert.equal(harness.calls.dialogs.length, 0);
  assert.deepEqual(harness.calls.status, []);
});

test('a box without animal_id stops before the save', async () => {
  const harness = makeHarness({ box: { id: 812, animal_id: null } });

  await harness.open();

  assert.equal(harness.calls.saves, 0);
  assert.equal(harness.calls.api.length, 0);
  assert.deepEqual(harness.calls.status, ['interpolate.needAnimalId']);
});

test('no selected box asks for a selection before anything else', async () => {
  const harness = makeHarness({ box: null });

  await harness.open();

  assert.equal(harness.calls.saves, 0);
  assert.equal(harness.calls.api.length, 0);
  assert.deepEqual(harness.calls.status, ['interpolate.needBox']);
});
