// S1 step 4 — switching project closes the frame of the previous project.
//
// Clicking another project used to keep the previous project's frame, its boxes
// and its save target on screen, so the next save posted annotations to an image
// of a project the user had already left.
//
// `commitOpenImageForSwitch` saves a dirty frame first and answers whether the
// caller may switch; `closeOpenImage` clears the viewer in a fixed order. The
// module has no imports and takes `window`/`document` as parameters, so the real
// source is loaded here and driven by hand-written fakes; one call log shared by
// both fakes makes the clear order a single assertion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = await readFile(
  new URL('../../js/features/project-switch.js', import.meta.url), 'utf8');
const { commitOpenImageForSwitch, closeOpenImage } = await import(
  `data:text/javascript,${encodeURIComponent(SOURCE)}`);

/**
 * A window fake plus the document fake, sharing one ordered call log.
 * `state` is the store the module reads as `win.AppState || win.State`.
 */
function scenario({ imageId = 28, dirty = false, save, placeholders = 1 } = {}) {
  const calls = [];
  const placeholdersToRemove = Array.from({ length: placeholders }, () => ({
    remove: () => calls.push('placeholder.remove'),
  }));
  const img = {
    attributes: { src: '/api/images/28/display' },
    removeAttribute(name) {
      delete this.attributes[name];
      calls.push(`removeAttribute(${name})`);
    },
    parentNode: {
      querySelectorAll(selector) {
        calls.push(`querySelectorAll(${selector})`);
        return placeholdersToRemove;
      },
    },
  };
  const state = {
    currentImageId: imageId,
    boxes: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.5, y: 0.5, w: 0.25, h: 0.25 }],
    selectedIndex: 1,
    // `window.State.multiSelected` is the only handle the module may use.
    multiSelected: {
      size: 2,
      clear() {
        calls.push('multiSelected.clear');
        this.size = 0;
      },
    },
  };
  const win = {
    calls,
    State: state,
    AppState: state,
    isDirty: dirty,
    saveAnnotations: async (options) => {
      calls.push(`saveAnnotations(${JSON.stringify(options)})`);
      if (save) await save(options);
    },
    _clearDebugBoxes: () => calls.push('_clearDebugBoxes'),
    renderBoxes: () => calls.push('renderBoxes'),
    showCanvas: (show) => calls.push(`showCanvas(${show})`),
    resetHistory: () => calls.push('resetHistory'),
    markClean: () => calls.push('markClean'),
    updateDelBoxBtn: () => calls.push('updateDelBoxBtn'),
    _refreshAttrBar: () => calls.push('_refreshAttrBar'),
    renderTagChips: () => calls.push('renderTagChips'),
  };
  const doc = { getElementById: (id) => (id === 'image' ? img : null) };
  return { calls, win, doc, state, img };
}

test('no open frame: nothing to save and the switch may proceed', async () => {
  const { win, calls, state } = scenario({ imageId: null, dirty: true });
  assert.equal(await commitOpenImageForSwitch(win), true);
  assert.deepEqual(calls, [], 'no frame means no save and no state change');
  assert.equal(state.currentImageId, null);
});

test('a clean frame is not saved', async () => {
  const { win, calls, state } = scenario({ imageId: 28, dirty: false });
  assert.equal(await commitOpenImageForSwitch(win), true);
  assert.deepEqual(calls, [], 'isDirty === false skips the save');
  assert.equal(state.currentImageId, 28, 'the commit itself never closes the frame');
});

test('a dirty frame is saved silently and the switch waits for the save', async () => {
  let settled = false;
  const { win, calls, state } = scenario({
    imageId: 28,
    dirty: true,
    save: async () => { await Promise.resolve(); settled = true; },
  });
  assert.equal(await commitOpenImageForSwitch(win), true);
  assert.equal(settled, true, 'the answer comes after the save settled');
  assert.deepEqual(calls, ['saveAnnotations({"silent":true})']);
  assert.equal(state.currentImageId, 28, 'the commit does not clear the frame');
  assert.equal(state.boxes.length, 2, 'the boxes stay until closeOpenImage');
  assert.equal(state.selectedIndex, 1);
});

test('a rejected save cancels the switch and leaves the frame open', async () => {
  const { win, calls, state } = scenario({
    imageId: 28,
    dirty: true,
    save: async () => { throw new Error('POST /api/images/28/annotations -> 500'); },
  });
  assert.equal(await commitOpenImageForSwitch(win), false);
  assert.deepEqual(calls, ['saveAnnotations({"silent":true})'], 'one attempt, no retry');
  assert.equal(state.currentImageId, 28, 'a failed save keeps the frame on screen');
  assert.equal(state.boxes.length, 2, 'the unsaved boxes are not thrown away');
  assert.equal(state.selectedIndex, 1);
});

test('only an explicit clean flag skips the save', async () => {
  const { win, calls } = scenario({ imageId: 28, dirty: true });
  delete win.isDirty;
  assert.equal(await commitOpenImageForSwitch(win), true);
  assert.deepEqual(calls, ['saveAnnotations({"silent":true})'], (
    'an unknown dirty flag means "may be dirty": the save is attempted'));
});

test('closing the frame clears state, image, layers, history and inspector in order', () => {
  const { win, doc, state, img, calls } = scenario({ imageId: 28, placeholders: 2 });
  closeOpenImage(win, doc);
  assert.equal(state.currentImageId, null);
  assert.deepEqual(state.boxes, [], 'the previous project boxes are gone');
  assert.equal(state.selectedIndex, -1);
  assert.equal(state.multiSelected.size, 0, 'multiSelected is cleared through State');
  assert.equal('src' in img.attributes, false, 'the <img> keeps its element, loses its src');
  assert.deepEqual(calls, [
    'multiSelected.clear',
    'removeAttribute(src)',
    'querySelectorAll(.missing-image-placeholder)',
    'placeholder.remove',
    'placeholder.remove',
    '_clearDebugBoxes',
    'renderBoxes',
    'showCanvas(false)',
    'resetHistory',
    'markClean',
    'updateDelBoxBtn',
    '_refreshAttrBar',
    'renderTagChips',
  ]);
});

test('closing a frame without an <img> still clears the state', () => {
  const { win, state, calls } = scenario({ imageId: 28 });
  const doc = { getElementById: () => null };
  assert.doesNotThrow(() => closeOpenImage(win, doc));
  assert.equal(state.currentImageId, null);
  assert.deepEqual(state.boxes, []);
  assert.deepEqual(calls, [
    'multiSelected.clear',
    '_clearDebugBoxes',
    'renderBoxes',
    'showCanvas(false)',
    'resetHistory',
    'markClean',
    'updateDelBoxBtn',
    '_refreshAttrBar',
    'renderTagChips',
  ]);
});
