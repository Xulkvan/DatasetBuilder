/**
 * History / undo-redo e2e over the Chrome DevTools Protocol — no new dependency.
 *
 * Covers W2 of the 16.0 pre-release plan (items 11 and 22):
 *   1. a box is undone by Ctrl+Z, redone by Ctrl+Y and by Ctrl+Shift+Z;
 *   2. an empty stack reports `undo.nothing` instead of doing nothing;
 *   3. a drawn blur region is undone and redone, and the server list follows;
 *   4. deleting an image from the sidebar is undone by Ctrl+Z with focus in
 *      the image list (list scope, not annotation scope).
 *
 * Covers W3 (items 7, 9, 15, 16 and the frame hit target):
 *   5. a frame click selects and a Delete removes only the box;
 *   6. an interior click draws a new box instead of selecting the existing one;
 *   7. the behaviour menu keeps the box selected and applies the value;
 *   8. the delete control removes the selected box at 100% and 150% zoom;
 *   9. the Delete key removes a selected box and keeps the image; with no box
 *      selected the image row keeps its own Delete.
 *
 * Covers W5 (items 12, 13 and the Trash-view request):
 *  10. the bin stays in the Projects header (28px, visible);
 *  11. the open lid paints outside the icon box (no clipped lid);
 *  12. the Trash view hides the project rows but keeps the bin operable, the
 *      tour refuses to start there, and leaving Trash restores the rows and the
 *      active selection.
 *
 * Covers W6 (items 21, 23, 24):
 *  13. every dialog and the command palette are solid over a dim + 2px scrim
 *      (computed style, light and dark both pass because the check is neutral);
 *  14. a large dialog drops in as a sheet and mirrors on close (the kit
 *      dialogs included: the first rendered frame is the closed state, so they
 *      no longer snap open), the alert pops at 0.98, and the palette has no
 *      entrance;
 *  15. the settings download block carries a visible kit label per select and
 *      the Download/Train buttons are kit buttons on the modal grid.
 *
 * Covers W7 (items 25, 26):
 *  16. select all checks every rendered row and the header, a scroll repaint
 *      keeps them checked, unchecking one row makes the header indeterminate,
 *      and clearing leaves no stale marks even after a forced repaint (the list
 *      early-returns while its visible window is unchanged);
 *  17. local mode keeps Reset and Trash but hides Assign, while team mode shows
 *      it only for a user holding project.manage — in the bulk bar and in the
 *      More menu item that JavaScript creates after the visibility passes;
 *  18. a team boot without project.manage keeps both Assign controls hidden
 *      through the later auth sweeps, which run *after* the permission pass,
 *      and local mode still hides them (settled state, real timers);
 *
 * Covers W9 (item 28):
 *  19. the palette searches the whole app: an empty palette is grouped and
 *      deduped (no duplicate "Theme: dark", kind icons, footer hints), a typed
 *      query is one flat marked list, an image from the current project is
 *      found by name with a 48px thumbnail and Enter opens it, "threshold"
 *      reaches the project confidence slider, "skeleton" reaches the command
 *      and the pose guide step, dark theme renders, and no console error is
 *      logged while searching.
 *
 * Covers S2/W2 (P2-08):
 *  20. a rapid Ctrl+Z / Ctrl+Y / Ctrl+Z burst with the first blur write held
 *      back leaves the server blur list equal to the last UI state, and the
 *      burst throws nothing and logs no console error.
 *
 * Covers S2.1 (one blur writer, P2 from the S2 audit):
 *  21. a drawn region undone at once, with the draw write held back, leaves
 *      server == ui == 0 (no direct write overtakes the queue);
 *  22. a redo and "clear all" at once leave server == ui == 0;
 *  23. "blur selected" undone at once leaves server == ui == 0.
 *
 * S4 (W5) hardened the two undo presses this file has always used:
 *  - every undo/redo press is now routed through `pressRouted`, which proves the
 *    key reached the page and the intended entry point (`window.undo` /
 *    `window.undoListAction`) before any downstream wait can time out, so a
 *    swallowed press is reported as such instead of as a 12 s "timeout";
 *  - the blur block re-seeds the annotation history after clearing the list
 *    through the API, so an image that arrived with leftover regions from an
 *    aborted run can no longer make the first Ctrl+Z restore them;
 *  - both blocks register the state they owe and `main`'s `finally` restores it,
 *    so an abort cannot poison the next run.
 *
 * Prerequisites:
 *   - Chrome with `--remote-debugging-port=9222` (scripts/chrome-debug.ps1)
 *   - an isolated instance: `E2E_URL=http://127.0.0.1:8010/`
 *
 * The last scenario deletes and restores one image, so the instance must be
 * disposable: the guard below refuses anything but the 8010 instance.
 *
 * Run: node tests/e2e/v16-fixes.mjs
 */
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.E2E_URL || 'http://127.0.0.1:8010/';

if (!/^http:\/\/127\.0\.0\.1:8010\//.test(APP) && process.env.E2E_ALLOW_WRITES !== '1') {
  console.error(`refusing to run against ${APP}; set E2E_ALLOW_WRITES=1 if that instance is disposable`);
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CALL_TIMEOUT_MS = Number(process.env.E2E_CALL_TIMEOUT_MS || 20000);

async function fetchJson(url, init = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  return response.json();
}

async function connectPage() {
  const created = await fetchJson(`${CDP}/json/new?${encodeURIComponent(APP)}`, { method: 'PUT' });
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    } else {
      events.push(message);
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const send = (method, params = {}, ms = CALL_TIMEOUT_MS) => new Promise((resolve, reject) => {
    const mid = ++id;
    const timer = setTimeout(() => {
      pending.delete(mid);
      reject(new Error(`CDP ${method} did not answer in ${ms}ms`));
    }, ms);
    pending.set(mid, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text + ' ' + (result.exceptionDetails.exception?.description || ''));
    }
    return result.result.value;
  };
  const close = async () => {
    ws.close();
    try {
      await fetch(`${CDP}/json/close/${created.id}`, { signal: AbortSignal.timeout(5000) });
    } catch (error) { /* target already gone */ }
  };
  return { send, evaluate, close, events };
}

async function waitFor(page, expression, timeout = 8000, label = expression) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await page.evaluate(expression)) return;
    await sleep(50);
  }
  throw new Error(`timeout waiting for: ${label}`);
}

async function setWidth(page, width, height = 900) {
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  await sleep(300);
}

/**
 * Wait until the image-row count has held still for `hold` ms. The delete chain
 * repaints the list after `loadImages()`; a focus taken before that repaint is
 * dropped to `<body>` and the undo press would route to the canvas scope.
 */
async function waitForStableRows(page, { hold = 400, timeout = 8000 } = {}) {
  const started = Date.now();
  let last = -1;
  let since = Date.now();
  let count = -1;
  while (Date.now() - started < timeout) {
    count = await page.evaluate(
      "document.querySelectorAll('#imageListInner .img-row[data-image-id]').length");
    if (count !== last) {
      last = count;
      since = Date.now();
    } else if (Date.now() - since >= hold) {
      return count;
    }
    await sleep(100);
  }
  return count;
}

async function reload(page) {
  await page.send('Page.reload');
  await waitFor(page, "document.readyState === 'complete'", 15000, 'page load');
  await waitFor(page, "document.querySelectorAll('.img-row[data-image-id]').length > 0", 20000, 'image rows');
  await sleep(300);
}

const KEYS = {
  KeyZ: 90,
  KeyY: 89,
  KeyN: 78,
  Delete: 46,
  Enter: 13,
  Space: 32,
  Tab: 9,
};

/**
 * Dispatch a real key event through the browser input pipeline so the app's
 * delegated keydown handler sees code, ctrlKey and shiftKey. `settle: false`
 * skips the 150 ms tail, for a burst the app must see as rapid.
 */
async function press(page, code, { ctrl = false, shift = false, settle = true } = {}) {
  const letter = code.startsWith('Key') ? code.slice(3) : code;
  const key = code.startsWith('Key')
    ? (shift ? letter : letter.toLowerCase())
    : (code === 'Space' ? ' ' : code);
  const params = {
    modifiers: (ctrl ? 2 : 0) | (shift ? 8 : 0),
    key,
    code,
    windowsVirtualKeyCode: KEYS[code],
    nativeVirtualKeyCode: KEYS[code],
  };
  // Enter/Space activate a focused button only when the press carries text.
  if (code === 'Enter') { params.text = '\r'; params.unmodifiedText = '\r'; }
  if (code === 'Space') { params.text = ' '; params.unmodifiedText = ' '; }
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  if (settle) await sleep(150);
}

/**
 * Delivery/routing receipt for a key press.
 *
 * The two undo checks used to assert only on a downstream effect (the server
 * blur list, the restored row) with a bare `waitFor`, so an abort said
 * "timeout" and nothing else. Three different failures produce that: the key
 * never reaching the page, another handler consuming it, and a write that
 * lands late. Each needs a different fix, so the press is instrumented:
 *
 * - a capture `keydown` listener on the document counts what the page saw
 *   (capture on `document` runs for every key, before any app handler);
 * - `window.undo` / `window.undoListAction` — the two entry points
 *   `js/keyboard.js` calls — are wrapped for the duration of the press and
 *   report whether the intended branch ran. The wrappers delegate, and the
 *   original function is put back by `disarmReceipt`.
 */
async function installKeyBag(page) {
  return page.evaluate(`(() => {
    if (!window.__keyBag) window.__keyBag = { seen: 0, calls: {}, installed: false };
    if (!window.__keyBag.installed) {
      window.__keyBag.installed = true;
      document.addEventListener('keydown', () => { window.__keyBag.seen += 1; }, true);
    }
    return true;
  })()`);
}

async function armReceipt(page, name) {
  return page.evaluate(`(() => {
    const bag = window.__keyBag;
    const real = window[${JSON.stringify(name)}];
    if (typeof real !== 'function' || real.__receipt) return false;
    const wrapped = function () {
      bag.calls[${JSON.stringify(name)}] = (bag.calls[${JSON.stringify(name)}] || 0) + 1;
      return real.apply(this, arguments);
    };
    wrapped.__receipt = true;
    wrapped.__inner = real;
    window[${JSON.stringify(name)}] = wrapped;
    return true;
  })()`);
}

async function disarmReceipt(page, name) {
  return page.evaluate(`(() => {
    const fn = window[${JSON.stringify(name)}];
    if (fn && fn.__receipt) window[${JSON.stringify(name)}] = fn.__inner;
    if (window.__keyBag) delete window.__keyBag.calls[${JSON.stringify(name)}];
    return true;
  })()`);
}

/**
 * Press a shortcut and prove it reached the app: send the key, wait for the
 * document to have seen it, then read how many times `name` ran.
 *
 * A press the page never saw at all (`seen === 0`) is re-sent exactly once.
 * That is safe and cannot mask a broken undo: DOM event dispatch is
 * synchronous, so a key the document saw has already run every handler by the
 * time the next CDP evaluate returns, and a key it did not see ran nothing.
 * A key the page saw but that did not reach `name` was eaten by another
 * handler and is reported as `routed === false` instead of being re-sent.
 */
async function pressRouted(page, code, opts, name, { deliveryMs = 2500 } = {}) {
  await installKeyBag(page);
  await page.evaluate('(() => { window.__keyBag.seen = 0; window.__keyBag.calls = {}; return true; })()');
  await armReceipt(page, name);
  let sent = 1;
  await press(page, code, opts);
  let seen = 0;
  try {
    await waitFor(page, 'window.__keyBag.seen > 0', deliveryMs, `the ${code} press reached the page`);
  } catch (error) { /* measured below */ }
  seen = await page.evaluate('window.__keyBag.seen');
  if (seen === 0) {
    sent = 2;
    await press(page, code, opts);
    await waitFor(page, 'window.__keyBag.seen > 0', deliveryMs,
      `the ${code} press reached the page on the re-send`);
    seen = await page.evaluate('window.__keyBag.seen');
  }
  const calls = await page.evaluate(`window.__keyBag.calls[${JSON.stringify(name)}] || 0`);
  await disarmReceipt(page, name);
  return { code, sent, seen, calls, routed: calls > 0 };
}

/**
 * Cleanups for state a block leaves behind. A scenario that aborts must not
 * poison the next run: the 2026-11-28 report shows run 1 aborting on the list
 * undo and runs 2-4 then failing on the blur block, because the aborted run
 * left an image in the trash and a blur region on the open image. Each block
 * registers the restore it owes with `deferCleanup` and drops it again with
 * `undefer` once it has done the restore itself; `main`'s `finally` runs
 * whatever is still pending.
 */
const pendingCleanups = [];
function deferCleanup(fn) { pendingCleanups.push(fn); }
function undefer(fn) {
  const index = pendingCleanups.indexOf(fn);
  if (index >= 0) pendingCleanups.splice(index, 1);
}
async function runPendingCleanups() {
  while (pendingCleanups.length) {
    const fn = pendingCleanups.pop();
    try { await fn(); } catch (error) { /* the run is already failing */ }
  }
}

/** Leave the open image at 0 regions and no boxes (block 11's start state). */
async function settleBlurBlock(page) {
  return page.evaluate(`(async () => {
    const id = window.State.currentImageId;
    if ((window._currentBlurRegions || []).length) {
      await window.api('/api/images/' + id + '/blur_regions', { method: 'DELETE' });
      await window._loadBlurRegions();
    }
    window.State.boxes.length = 0;
    window.State.multiSelected.clear();
    window.State.selectedIndex = -1;
    window.renderBoxes();
    return (window._currentBlurRegions || []).length;
  })()`);
}

/** Put a trashed image back in the project list (block 5 / 14b cleanup). */
async function restoreImageRow(page, id) {
  return page.evaluate(`window.api('/api/images/batch_restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([${id}]),
  }).then(() => window.loadImages())`);
}

/**
 * Poll until the server's blur list for the open image equals the live UI list
 * (`window._currentBlurRegions`). Returns the last read either way, so the
 * caller can report the mismatch that survived the timeout.
 */
async function waitForBlurParity(page, timeout = 12000) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeout) {
    last = await page.evaluate(`(async () => {
      const id = window.State.currentImageId;
      const response = await fetch('/api/images/' + id + '/blur_regions');
      const server = await response.json();
      const ui = window._currentBlurRegions || [];
      const box = (r) => [r.x, r.y, r.w, r.h];
      const equal = Array.isArray(server) && server.length === ui.length
        && ui.every((r, i) => box(r).every((v, j) => Math.abs(v - box(server[i])[j]) < 1e-4));
      return { id, ui: ui.length, server: Array.isArray(server) ? server.length : -1, equal };
    })()`);
    if (last.equal) return last;
    await sleep(60);
  }
  return last;
}

/**
 * Hold the next blur writes in the page for the given delays (ms), so two user
 * actions overlap. `delays` is consumed in order; a missing entry means no
 * delay. `method` limits the delay to writes of that HTTP method, so a scenario
 * can hold the replace (`POST`) without accidentally holding a direct `DELETE`
 * that a buggy implementation issues first. Each write is recorded in
 * `window.__blurWrites` (method, delay, issued time, body length, UI list length
 * at issue time) and counted in `window.__blurPending` until it answers. The
 * real `fetch` is kept in `window.__blurRealFetch` for `restoreBlurFetch`.
 */
async function delayBlurWrites(page, delays, { method = null } = {}) {
  await page.evaluate(`(() => {
    const real = window.fetch;
    window.__blurRealFetch = real;
    const delays = ${JSON.stringify(delays)};
    const only = ${JSON.stringify(method)};
    window.__blurWrites = [];
    window.__blurPending = 0;
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const write = !!init && !!init.method && String(init.method).toUpperCase() !== 'GET';
      if (!write || !/\\/blur_regions(\\?|$)/.test(url)) return real(input, init);
      if (only && String(init.method).toUpperCase() !== only) {
        window.__blurWrites.push({
          method: init.method,
          delay: 0,
          at: Math.round(performance.now()),
          n: init.body ? JSON.parse(init.body).length : 0,
          ui: (window._currentBlurRegions || []).length,
        });
        window.__blurPending += 1;
        return real(input, init).finally(() => { window.__blurPending -= 1; });
      }
      const delay = delays.length ? delays.shift() : 0;
      window.__blurWrites.push({
        method: init.method,
        delay,
        at: Math.round(performance.now()),
        n: init.body ? JSON.parse(init.body).length : 0,
        ui: (window._currentBlurRegions || []).length,
      });
      window.__blurPending += 1;
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          real(input, init).then(resolve, reject).finally(() => { window.__blurPending -= 1; });
        }, delay);
      });
    };
    return true;
  })()`);
}

/** Put the page's real `fetch` back and drop the wrapper's counters. */
async function restoreBlurFetch(page) {
  await page.evaluate(`(() => {
    if (window.__blurRealFetch) {
      window.fetch = window.__blurRealFetch;
      delete window.__blurRealFetch;
    }
    delete window.__blurWrites;
    delete window.__blurPending;
    return true;
  })()`);
}

/**
 * Clear the open image's blur list through the API and reload the overlay.
 *
 * The delete goes through the API because the block must start from a known
 * server list even when the image arrived with leftover regions (an aborted
 * earlier run leaves them). That delete happens *behind the annotation
 * history's back*: `selectImage` seeded the history entry with the list the
 * image had when it opened, so the first Ctrl+Z would restore the deleted
 * regions and `server == 0` could never hold. Re-seeding through the app's own
 * `resetHistory()` makes the cleared list the baseline the undo returns to,
 * which is why the block is now independent of what a previous run left behind
 * (measured on :8010, 2026-11-28: with one leftover region on image 323 the
 * block timed out on "blur region undone on the server" — the undo restored the
 * stale baseline — and passes with this re-seed).
 */
async function normaliseBlurList(page) {
  return page.evaluate(`(async () => {
    const id = window.State.currentImageId;
    await window.api('/api/images/' + id + '/blur_regions', { method: 'DELETE' });
    await window._loadBlurRegions();
    window.resetHistory();
    return (window._currentBlurRegions || []).length;
  })()`);
}

/** Toggle blur mode on (if off), drag one region inside the viewport, off. */
async function drawBlurRegion(page, left = 0.3, top = 0.3, size = 0.12) {
  const wasOn = await page.evaluate('!!window._blurDrawMode');
  if (!wasOn) await page.evaluate('window.toggleBlurMode && window.toggleBlurMode()');
  const rect = await page.evaluate(`(() => {
    const vp = document.getElementById('canvasViewport');
    const b = vp.getBoundingClientRect();
    return {
      x: b.left + b.width * ${left}, y: b.top + b.height * ${top},
      dx: b.width * ${size}, dy: b.height * ${size},
    };
  })()`);
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: rect.x + rect.dx, y: rect.y + rect.dy, button: 'left', buttons: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: rect.x + rect.dx, y: rect.y + rect.dy, button: 'left', buttons: 0, clickCount: 1,
  });
  if (!wasOn) await page.evaluate('window.toggleBlurMode && window.toggleBlurMode()');
}

/** Move keyboard focus one step forward (real browser focus traversal). */
async function pressTab(page) {
  const params = {
    key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9,
  };
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...params });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  await sleep(150);
}

/** A real mouse click at viewport coordinates (pointer events included). */
async function clickAt(page, x, y) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(150);
}

/** A real drag from one viewport point to another. */
async function dragAt(page, from, to) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: to.x, y: to.y, button: 'left', buttons: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: to.x, y: to.y, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(200);
}

/** Open the behaviour menu in the attribute bar and pick a value. */
async function chooseBehavior(page, value) {
  const trigger = await page.evaluate(`(() => {
    const sel = document.getElementById('behaviorSelect');
    const button = sel && sel.closest('.custom-select')?.querySelector('.custom-select-trigger');
    if (!button) return null;
    const r = button.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!trigger) return false;
  await clickAt(page, trigger.x, trigger.y);
  await waitFor(page, `(() => {
    const menu = Array.from(document.querySelectorAll('.custom-select-menu'))
      .find((m) => getComputedStyle(m).display !== 'none');
    return !!menu && menu.querySelectorAll('.custom-select-option').length > 0;
  })()`, 5000, 'behaviour menu open');
  const option = await page.evaluate(`(() => {
    const menu = Array.from(document.querySelectorAll('.custom-select-menu'))
      .find((m) => getComputedStyle(m).display !== 'none');
    const item = menu && Array.from(menu.querySelectorAll('.custom-select-option'))
      .find((o) => o.dataset.value === ${JSON.stringify(value)});
    if (!item) return null;
    const r = item.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!option) return false;
  await clickAt(page, option.x, option.y);
  await sleep(150);
  return true;
}

/** Seed exactly one 0.24 box on the open image and return its rect. */
async function seedOneBox(page) {
  return page.evaluate(`(() => {
    document.getElementById('canvasViewport').scrollIntoView({ block: 'center' });
    window.zoomReset();
    window.State.boxes.length = 0;
    window.State.multiSelected.clear();
    window.State.selectedIndex = -1;
    window.State.boxes.push({ x: 0.34, y: 0.34, w: 0.24, h: 0.24, label: 'pig', confidence: 0.9, frozen: false, behavior: 'eat', animal_id: null, keypoints: [] });
    window.renderBoxes();
    const r = document.querySelector('#boxes .box[data-idx="0"]').getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
  })()`);
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  const page = await connectPage();
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Network.enable');

  // Suppress the first-run tour before any app code runs.
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('pdb_tour_done', '1'); } catch (e) {}",
  });

  // The image block 14b moves to the trash; restored in `finally` so an abort
  // anywhere after it cannot leave the disposable instance short of an image.
  let trashed = null;

  try {
    await setWidth(page, 1440, 900);
    await reload(page);

    // Open the first image and let selectImage seed the history (blur load is
    // awaited before resetHistory).
    await page.evaluate("document.querySelector('#imageListInner .img-row[data-image-id]').click()");
    await waitFor(page, '!!window.State.currentImageId', 10000, 'active image');
    await sleep(700);

    // 1. Empty stack reports instead of doing nothing.
    await page.evaluate('document.activeElement && document.activeElement.blur()');
    await press(page, 'KeyZ', { ctrl: true });
    const emptyStatus = await page.evaluate("document.getElementById('status').textContent");
    const emptyKey = await page.evaluate("window.t('undo.nothing')");
    check('Ctrl+Z on an empty stack reports undo.nothing', emptyStatus === emptyKey,
      `status=${JSON.stringify(emptyStatus)} expected=${JSON.stringify(emptyKey)}`);

    // 2. Box: Shift+N creates one, Ctrl+Z removes, Ctrl+Y restores.
    const before = await page.evaluate('window.State.boxes.length');
    await press(page, 'KeyN', { shift: true });
    await waitFor(page, `window.State.boxes.length === ${before + 1}`, 5000, 'box added');
    await press(page, 'KeyZ', { ctrl: true });
    await waitFor(page, `window.State.boxes.length === ${before}`, 5000, 'box undone');
    check('Ctrl+Z removes the new box', true, `boxes ${before + 1} -> ${before}`);

    await press(page, 'KeyY', { ctrl: true });
    await waitFor(page, `window.State.boxes.length === ${before + 1}`, 5000, 'box redone with Ctrl+Y');
    check('Ctrl+Y restores the box', true, `boxes -> ${before + 1}`);

    // 3. Ctrl+Shift+Z is the same redo (the old early branch broke it).
    await press(page, 'KeyZ', { ctrl: true });
    await waitFor(page, `window.State.boxes.length === ${before}`, 5000, 'box undone again');
    await press(page, 'KeyZ', { ctrl: true, shift: true });
    await waitFor(page, `window.State.boxes.length === ${before + 1}`, 5000, 'box redone with Ctrl+Shift+Z');
    check('Ctrl+Shift+Z restores the box', true, `boxes -> ${before + 1}`);

    // Leave the annotation state as it was.
    await press(page, 'KeyZ', { ctrl: true });
    await waitFor(page, `window.State.boxes.length === ${before}`, 5000, 'box removed again');

    // 4. W3.1: the frame line owns selection; the interior starts a new box.
    let boxRect = await seedOneBox(page);
    await clickAt(page, boxRect.left, boxRect.top + boxRect.h * 0.25);
    let frameSel = await page.evaluate('window.State.selectedIndex');
    check('a click on the frame line selects the box', frameSel === 0,
      `selectedIndex=${frameSel}`);
    const frameFocus = await page.evaluate(`({
      active: document.activeElement && document.activeElement.id,
      outline: getComputedStyle(document.getElementById('canvasViewport')).outlineStyle,
      focusVisible: document.getElementById('canvasViewport').matches(':focus-visible'),
    })`);
    check('the frame click focuses the viewport without a pointer focus ring',
      frameFocus.active === 'canvasViewport' && frameFocus.outline === 'none',
      JSON.stringify(frameFocus));

    await clickAt(page, boxRect.left + boxRect.w / 2, boxRect.top + boxRect.h / 2);
    const interior = await page.evaluate(`({
      sel: window.State.selectedIndex,
      boxes: window.State.boxes.length,
      selected: document.querySelectorAll('#boxes .box.selected').length,
    })`);
    check('a click inside the box does not select it',
      interior.sel === -1 && interior.selected === 0 && interior.boxes === 1,
      JSON.stringify(interior));

    // 4b. W3.3: the behaviour chip is a tooltip target only.
    const chipPoint = await page.evaluate(`(() => {
      const el = document.querySelector('#boxes .box[data-idx="0"] .box-beh-badge');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!chipPoint) throw new Error('the seeded box has no behaviour chip');
    await clickAt(page, chipPoint.x, chipPoint.y);
    const afterChip = await page.evaluate(
      '({ sel: window.State.selectedIndex, boxes: window.State.boxes.length })');
    check('the behaviour chip does not select or move the box',
      afterChip.sel === -1 && afterChip.boxes === 1, JSON.stringify(afterChip));

    // 5. W3.1: drawing inside the selected box nests a second one.
    await dragAt(page,
      { x: boxRect.left + boxRect.w / 2, y: boxRect.top + boxRect.h / 2 },
      { x: boxRect.left + boxRect.w / 2 + 60, y: boxRect.top + boxRect.h / 2 + 50 });
    const nested = await page.evaluate(`(() => {
      const a = document.querySelector('#boxes .box[data-idx="0"]');
      const b = document.querySelector('#boxes .box[data-idx="1"]');
      if (!a || !b) return { boxes: window.State.boxes.length, sel: window.State.selectedIndex };
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const overlaps = rb.left >= ra.left && rb.right <= ra.right
        && rb.top >= ra.top && rb.bottom <= ra.bottom;
      return { boxes: window.State.boxes.length, sel: window.State.selectedIndex, overlaps };
    })()`);
    check('a drag inside the box draws a nested box', nested.boxes === 2 && nested.overlaps === true,
      JSON.stringify(nested));

    // 6. W3.2: choosing a behaviour from the portalled menu keeps the selection.
    const picked = await chooseBehavior(page, 'walk');
    if (!picked) throw new Error('the behaviour menu did not offer walk');
    const behaviour = await page.evaluate(`({
      sel: window.State.selectedIndex,
      behavior: window.State.boxes[1] && window.State.boxes[1].behavior,
      status: document.getElementById('status').textContent,
      expected: window.t('attr.behavior') + ': ' + window.t('behavior.walk'),
      selectValue: (document.getElementById('behaviorSelect') || {}).value,
    })`);
    check('choosing a behaviour keeps the box selected and applies it',
      behaviour.sel === 1 && behaviour.behavior === 'walk' && behaviour.status === behaviour.expected,
      JSON.stringify(behaviour));

    // 6b. W3.2: with no box the menu still reports and the select snaps back.
    await page.evaluate(`(() => {
      window.State.selectedIndex = -1;
      window.State.multiSelected.clear();
      window.updateSelectionClasses();
    })()`);
    const orphan = await chooseBehavior(page, 'eat');
    if (!orphan) throw new Error('the behaviour menu did not offer eat');
    const noTarget = await page.evaluate(`({
      status: document.getElementById('status').textContent,
      expected: window.t('msg_dec384'),
      selectValue: (document.getElementById('behaviorSelect') || {}).value,
      boxBehavior: window.State.boxes[1] && window.State.boxes[1].behavior,
      sel: window.State.selectedIndex,
    })`);
    check('choosing a behaviour with no box reports and resets the select',
      noTarget.status === noTarget.expected && noTarget.selectValue === ''
        && noTarget.boxBehavior === 'walk' && noTarget.sel === -1,
      JSON.stringify(noTarget));

    // 7. W3.1: the delete control removes the selected box, not the image.
    const reselect = await page.evaluate(`(() => {
      const r = document.querySelector('#boxes .box[data-idx="1"]').getBoundingClientRect();
      return { left: r.left, top: r.top, h: r.height };
    })()`);
    await clickAt(page, reselect.left, reselect.top + reselect.h * 0.25);
    const reselected = await page.evaluate('window.State.selectedIndex');
    check('the frame click re-selects the nested box', reselected === 1, `selectedIndex=${reselected}`);
    const imageBeforeDelete = await page.evaluate('window.State.currentImageId');
    const rowsBeforeDelete = await page.evaluate(
      "document.querySelectorAll('#imageListInner .img-row[data-image-id]').length");
    const trashPoint = await page.evaluate(`(() => {
      const el = document.querySelector('#boxes .box[data-idx="1"]');
      const r = el.getBoundingClientRect();
      return { x: r.right, y: r.top };
    })()`);
    await clickAt(page, trashPoint.x, trashPoint.y);
    const afterDelete = await page.evaluate(`({
      boxes: window.State.boxes.length,
      image: window.State.currentImageId,
      rows: document.querySelectorAll('#imageListInner .img-row[data-image-id]').length,
    })`);
    check('the delete control removes only the box',
      afterDelete.boxes === 1 && afterDelete.image === imageBeforeDelete
        && afterDelete.rows === rowsBeforeDelete,
      JSON.stringify(afterDelete));

    // 8. W3.1: the same control is reliable at 150% zoom.
    boxRect = await seedOneBox(page);
    await page.evaluate('window.zoomToCenter(1.5)');
    await sleep(350);
    const zoomed = await page.evaluate(`(() => {
      const el = document.querySelector('#boxes .box[data-idx="0"]');
      const r = el.getBoundingClientRect();
      const vp = document.getElementById('canvasViewport').getBoundingClientRect();
      return {
        left: r.left, top: r.top, right: r.right, h: r.height,
        visible: r.left >= vp.left && r.right <= vp.right && r.top >= vp.top && r.top <= vp.bottom,
        zoom: window.AppState.zoom,
      };
    })()`);
    await clickAt(page, zoomed.left, zoomed.top + zoomed.h * 0.25);
    const zoomSel = await page.evaluate('window.State.selectedIndex');
    await clickAt(page, zoomed.right, zoomed.top);
    const zoomLeft = await page.evaluate('window.State.boxes.length');
    check('the delete control works at 150% zoom',
      zoomed.visible === true && zoomed.zoom === 1.5 && zoomSel === 0 && zoomLeft === 0,
      JSON.stringify({ zoomed: { visible: zoomed.visible, zoom: zoomed.zoom }, zoomSel, zoomLeft }));
    await page.evaluate('window.zoomReset()');
    await sleep(250);

    // 9. W3.1: the Delete key prefers the selected box over the image row.
    boxRect = await seedOneBox(page);
    await clickAt(page, boxRect.left, boxRect.top + boxRect.h * 0.25);
    const rowsForKey = await page.evaluate(
      "document.querySelectorAll('#imageListInner .img-row[data-image-id]').length");
    const imageForKey = await page.evaluate('window.State.currentImageId');
    await page.evaluate(`(() => {
      const row = document.querySelector('#imageListInner .img-row[data-image-id]');
      row.focus();
      return document.activeElement === row;
    })()`);
    await press(page, 'Delete');
    await waitFor(page, 'window.State.boxes.length === 0', 4000, 'Delete removed the box');
    const afterKey = await page.evaluate(`({
      rows: document.querySelectorAll('#imageListInner .img-row[data-image-id]').length,
      image: window.State.currentImageId,
    })`);
    check('Delete with a selected box removes the box and keeps the image',
      afterKey.rows === rowsForKey && afterKey.image === imageForKey,
      JSON.stringify(afterKey));

    // 10. W3.1: with no box selected the image row keeps its own Delete.
    const victim = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'));
      const row = rows.find((r) => Number(r.dataset.imageId) !== window.State.currentImageId);
      if (!row) return null;
      row.focus();
      return { id: Number(row.dataset.imageId), focused: document.activeElement === row };
    })()`);
    if (!victim) throw new Error('no non-active image row for the Delete-key check');
    await press(page, 'Delete');
    await waitFor(page,
      `!document.querySelector('#imageListInner .img-row[data-image-id="${victim.id}"]')`,
      10000, 'image row moved to trash by Delete');
    check('Delete with no box selected moves the image to trash', true, `image ${victim.id}`);

    await page.evaluate(`(() => {
      const row = document.querySelector('#imageListInner .img-row[data-image-id]');
      if (row) row.focus();
      return !!row;
    })()`);
    await press(page, 'KeyZ', { ctrl: true });
    await waitFor(page,
      `!!document.querySelector('#imageListInner .img-row[data-image-id="${victim.id}"]')`,
      12000, 'image restored after the keyboard delete');
    check('Ctrl+Z restores the image removed by the Delete key', true, `image ${victim.id} is back`);

    // 11. W3.1: where two frames cross, the topmost frame wins.
    const crossing = await page.evaluate(`(() => {
      window.State.boxes.length = 0;
      window.State.multiSelected.clear();
      window.State.selectedIndex = -1;
      window.State.boxes.push({ x: 0.30, y: 0.30, w: 0.20, h: 0.20, label: 'pig', confidence: 0.8, frozen: false, behavior: null, animal_id: null, keypoints: [] });
      window.State.boxes.push({ x: 0.40, y: 0.40, w: 0.20, h: 0.20, label: 'pig', confidence: 0.8, frozen: false, behavior: null, animal_id: null, keypoints: [] });
      window.renderBoxes();
      const a = document.querySelector('#boxes .box[data-idx="0"]').getBoundingClientRect();
      const b = document.querySelector('#boxes .box[data-idx="1"]').getBoundingClientRect();
      return { x: a.right, y: b.top };
    })()`);
    await clickAt(page, crossing.x, crossing.y);
    const crossSel = await page.evaluate('window.State.selectedIndex');
    check('where two frames cross the topmost frame wins', crossSel === 1,
      `selectedIndex=${crossSel}`);

    // 12. W3.1: the frame line moves the box, the corner handle resizes it.
    boxRect = await seedOneBox(page);
    await clickAt(page, boxRect.left, boxRect.top + boxRect.h * 0.25);
    const beforeMove = await page.evaluate(
      '({ x: window.State.boxes[0].x, y: window.State.boxes[0].y, w: window.State.boxes[0].w, h: window.State.boxes[0].h })');
    await dragAt(page,
      { x: boxRect.left, y: boxRect.top + boxRect.h * 0.25 },
      { x: boxRect.left + 24, y: boxRect.top + boxRect.h * 0.25 + 12 });
    const afterMove = await page.evaluate(
      '({ x: window.State.boxes[0].x, y: window.State.boxes[0].y, w: window.State.boxes[0].w, h: window.State.boxes[0].h })');
    check('dragging the frame moves the box',
      afterMove.x > beforeMove.x && afterMove.y > beforeMove.y
        && afterMove.w === beforeMove.w && afterMove.h === beforeMove.h,
      JSON.stringify({ beforeMove, afterMove }));

    const beforeResize = afterMove;
    await dragAt(page, { x: boxRect.right + 24, y: boxRect.bottom + 12 },
      { x: boxRect.right + 44, y: boxRect.bottom + 32 });
    const afterResize = await page.evaluate(
      '({ x: window.State.boxes[0].x, y: window.State.boxes[0].y, w: window.State.boxes[0].w, h: window.State.boxes[0].h })');
    check('dragging a corner handle resizes the box',
      afterResize.w > beforeResize.w && afterResize.h > beforeResize.h,
      JSON.stringify({ beforeResize, afterResize }));

    // 13. W3.1 (owner decision 2026-11-27): the delete control is a real
    //     button — i18n name/tooltip, keyboard activation, visible ring.
    boxRect = await seedOneBox(page);
    const deleteMeta = await page.evaluate(`(() => {
      const d = document.querySelector('#boxes .box[data-idx="0"] .box-delete');
      return {
        tag: d.tagName,
        type: d.getAttribute('type'),
        role: d.getAttribute('role'),
        tabindex: d.getAttribute('tabindex'),
        label: d.getAttribute('aria-label'),
        tip: d.getAttribute('data-tooltip'),
        labelKey: d.getAttribute('data-i18n-aria-label'),
        tipKey: d.getAttribute('data-i18n-tooltip'),
        expectedLabel: window.t('boxes.delete.box'),
        expectedTip: window.t('common.delete'),
      };
    })()`);
    check('the delete control is a native button with an i18n name and tooltip',
      deleteMeta.tag === 'BUTTON' && deleteMeta.type === 'button'
        && deleteMeta.role === null && deleteMeta.tabindex === null
        && deleteMeta.label === deleteMeta.expectedLabel
        && deleteMeta.tip === deleteMeta.expectedTip
        && deleteMeta.labelKey === 'boxes.delete.box'
        && deleteMeta.tipKey === 'common.delete',
      JSON.stringify(deleteMeta));

    await page.evaluate("window.setLang('ru')");
    const ruName = await page.evaluate(`(() => {
      const d = document.querySelector('#boxes .box[data-idx="0"] .box-delete');
      return { label: d.getAttribute('aria-label'), tip: d.getAttribute('data-tooltip') };
    })()`);
    await page.evaluate("window.setLang('en')");
    const enName = await page.evaluate(`(() => {
      const d = document.querySelector('#boxes .box[data-idx="0"] .box-delete');
      return { label: d.getAttribute('aria-label'), tip: d.getAttribute('data-tooltip'),
        expectedLabel: window.t('boxes.delete.box'), expectedTip: window.t('common.delete') };
    })()`);
    await page.evaluate("window.setLang('ru')");
    check('the delete name and tooltip follow RU and EN',
      ruName.label === 'Удалить рамку' && ruName.tip === 'Удалить'
        && enName.label === 'Delete box' && enName.tip === 'Delete',
      JSON.stringify({ ruName, enName: { label: enName.label, tip: enName.tip } }));

    await page.evaluate(`document.querySelector('#boxes .box[data-idx="0"]').focus()`);
    await pressTab(page);
    // The reveal is a 120 ms fade; under load the renderer can still be
    // mid-transition at the 150 ms tail (measured 0.983–0.9997), so the check
    // waits for the settled value instead of sampling it once.
    try {
      await waitFor(page, "getComputedStyle(document.activeElement).opacity === '1'",
        2000, 'delete control revealed');
    } catch (error) { /* the check below reports the failure */ }
    const focusState = await page.evaluate(`(() => {
      const el = document.activeElement;
      const s = getComputedStyle(el);
      return {
        tag: el.tagName, cls: el.className,
        focusVisible: el.matches(':focus-visible'),
        outlineWidth: s.outlineWidth, outlineStyle: s.outlineStyle,
        opacity: s.opacity, pointer: s.pointerEvents,
      };
    })()`);
    check('Tab reaches the delete button, reveals it and paints the focus ring',
      focusState.tag === 'BUTTON' && focusState.cls === 'box-delete'
        && focusState.focusVisible === true && focusState.opacity === '1'
        && focusState.outlineStyle !== 'none' && parseFloat(focusState.outlineWidth) > 0,
      JSON.stringify(focusState));

    const imageBeforeEnter = await page.evaluate('window.State.currentImageId');
    await press(page, 'Enter');
    await waitFor(page, 'window.State.boxes.length === 0', 4000, 'Enter activated the delete button');
    const afterEnter = await page.evaluate(
      '({ image: window.State.currentImageId, space: !!window.spacePressed })');
    check('Enter activates only the delete button',
      afterEnter.image === imageBeforeEnter && afterEnter.space === false,
      JSON.stringify(afterEnter));

    boxRect = await seedOneBox(page);
    await page.evaluate(`document.querySelector('#boxes .box[data-idx="0"]').focus()`);
    await pressTab(page);
    const imageBeforeSpace = await page.evaluate('window.State.currentImageId');
    await press(page, 'Space');
    await waitFor(page, 'window.State.boxes.length === 0', 4000, 'Space activated the delete button');
    const afterSpace = await page.evaluate(
      '({ image: window.State.currentImageId, space: !!window.spacePressed })');
    check('Space activates only the delete button (no pan, no navigation)',
      afterSpace.image === imageBeforeSpace && afterSpace.space === false,
      JSON.stringify(afterSpace));

    // Back to an empty annotation state for the blur scenarios.
    await page.evaluate(`(() => {
      window.State.boxes.length = 0;
      window.State.multiSelected.clear();
      window.State.selectedIndex = -1;
      window.renderBoxes();
      document.activeElement && document.activeElement.blur();
    })()`);

    // 11. Blur: draw one region, undo it, redo it. The server list is the
    //    source of truth for the check because undo persists immediately.
    //    S2.1: start from 0 through the API DELETE, so the ordering scenarios
    //    below have a known list on the open image.
    const blurBlockCleanup = () => settleBlurBlock(page);
    deferCleanup(blurBlockCleanup);
    const normalised = await normaliseBlurList(page);
    check('the blur list of the open image starts at 0', normalised === 0,
      `regions -> ${normalised}`);
    const blurCount = () => page.evaluate(`fetch('/api/images/' + window.State.currentImageId + '/blur_regions')
      .then((r) => r.json())
      .then((a) => Array.isArray(a) ? a.length : -1)`);
    const blurBefore = await blurCount();
    await page.evaluate('window.toggleBlurMode && window.toggleBlurMode()');
    const rect = await page.evaluate(`(() => {
      const vp = document.getElementById('canvasViewport');
      const b = vp.getBoundingClientRect();
      return { x: b.left + b.width * 0.3, y: b.top + b.height * 0.3, dx: b.width * 0.12, dy: b.height * 0.12 };
    })()`);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', buttons: 1, clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + rect.dx, y: rect.y + rect.dy, button: 'left', buttons: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + rect.dx, y: rect.y + rect.dy, button: 'left', buttons: 0, clickCount: 1 });
    await waitFor(page, `fetch('/api/images/' + window.State.currentImageId + '/blur_regions')
      .then((r) => r.json()).then((a) => Array.isArray(a) && a.length === ${blurBefore + 1})`, 8000, 'blur region posted');
    await page.evaluate('window.toggleBlurMode && window.toggleBlurMode()');
    check('a drawn blur region reaches the server', true, `regions -> ${blurBefore + 1}`);

    // Press only when the app is in a state where Ctrl+Z must reach
    // `window.undo()`: the drawn list is the live UI state (the draw's queued
    // write and its history step have landed), no modal owns the keyboard, and
    // focus is not inside a list (which would scope the key to the list undo).
    await page.evaluate('document.activeElement && document.activeElement.blur()');
    await waitFor(page, `(() => {
      const active = document.activeElement;
      return (window._currentBlurRegions || []).length === ${blurBefore + 1}
        && !(window.MODAL_STACK || []).length
        && !document.getElementById('dialogModal').classList.contains('open')
        && (!active || !active.closest || !active.closest('#imageListInner, #projects'));
    })()`, 4000, 'the app is ready for an annotation undo');
    const blurUndoPress = await pressRouted(page, 'KeyZ', { ctrl: true }, 'undo');
    check('Ctrl+Z reaches the annotation undo (canvas scope)',
      blurUndoPress.routed === true, JSON.stringify(blurUndoPress));
    // Split the two failures the old single wait conflated: the list the user
    // sees must flip first, the server write may land later.
    await waitFor(page, `(window._currentBlurRegions || []).length === ${blurBefore}`,
      4000, 'the blur list flipped in the UI');
    await waitFor(page, `fetch('/api/images/' + window.State.currentImageId + '/blur_regions')
      .then((r) => r.json()).then((a) => Array.isArray(a) && a.length === ${blurBefore})`, 8000, 'blur region undone on the server');
    check('Ctrl+Z removes the blur region on the server', true, `regions -> ${blurBefore}`);

    const blurRedoPress = await pressRouted(page, 'KeyY', { ctrl: true }, 'redo');
    check('Ctrl+Y reaches the annotation redo (canvas scope)',
      blurRedoPress.routed === true, JSON.stringify(blurRedoPress));
    await waitFor(page, `(window._currentBlurRegions || []).length === ${blurBefore + 1}`,
      4000, 'the blur list restored in the UI');
    await waitFor(page, `fetch('/api/images/' + window.State.currentImageId + '/blur_regions')
      .then((r) => r.json()).then((a) => Array.isArray(a) && a.length === ${blurBefore + 1})`, 8000, 'blur region redone on the server');
    check('Ctrl+Y restores the blur region on the server', true, `regions -> ${blurBefore + 1}`);

    // 11b. S2/W2 (P2-08): rapid Ctrl+Z / Ctrl+Y / Ctrl+Z. Three writes are
    //      issued within a few milliseconds; the redo's write is held back
    //      250 ms in the page, so unqueued it lands after the last undo and the
    //      server keeps a region the user has already removed. The last UI
    //      state must still be the server's list, which also leaves this image
    //      on its original list for the next scenarios.
    const burstMark = page.events.length;
    await delayBlurWrites(page, [0, 250, 0]);
    let burstParity = null;
    let burstWrites = [];
    let burstSettled = false;
    try {
      await page.evaluate('document.activeElement && document.activeElement.blur()');
      await press(page, 'KeyZ', { ctrl: true, settle: false });
      await press(page, 'KeyY', { ctrl: true, settle: false });
      await press(page, 'KeyZ', { ctrl: true, settle: false });
      // Compare only after every issued write has answered: an eager read can
      // see the server match while a stale write is still on its way.
      try {
        await waitFor(page, 'window.__blurWrites.length === 3 && window.__blurPending === 0',
          8000, 'blur writes settled');
        burstSettled = true;
      } catch (error) {
        burstSettled = false;
      }
      burstWrites = await page.evaluate('window.__blurWrites || []');
      burstParity = await waitForBlurParity(page, 12000);
    } finally {
      await restoreBlurFetch(page);
    }
    check('rapid undo/redo leaves the server blur list equal to the last UI state',
      burstSettled === true && burstParity !== null && burstParity.equal === true
        && burstParity.server === burstParity.ui && burstParity.ui === blurBefore,
      JSON.stringify({ ...burstParity, writes: burstWrites }));

    // Unhandled rejections surface as Runtime.exceptionThrown; console errors
    // are only counted when js/main.js, js/api.js or the queue logged them. An
    // unrelated background poll may log its own.
    const blurSource = /\/js\/(main\.js|api\.js|features\/blur-persist\.js)/;
    const burstProblems = page.events.slice(burstMark).filter((event) => {
      if (event.method === 'Runtime.exceptionThrown') return true;
      if (event.method === 'Runtime.consoleAPICalled') {
        return ['error', 'assert'].includes(event.params?.type)
          && (event.params?.stackTrace?.callFrames || [])
            .some((frame) => blurSource.test(frame.url || ''));
      }
      return false;
    });
    check('the rapid blur burst throws nothing and logs no console error',
      burstProblems.length === 0,
      burstProblems.map((event) => event.params?.exceptionDetails?.text
        || event.params?.args?.map((a) => a.value || a.description).join(' ')).join(' | '));

    // 11c. S2.1: draw a region, then Ctrl+Z at once with the draw's write held
    //      back 250 ms. While the draw wrote the endpoint directly, that POST
    //      landed after the queued undo and the server kept the region the user
    //      had already removed.
    const writerMark = page.events.length;
    await delayBlurWrites(page, [250]);
    let drawUndoParity = null;
    let drawUndoWrites = [];
    try {
      await drawBlurRegion(page);
      await page.evaluate('document.activeElement && document.activeElement.blur()');
      await press(page, 'KeyZ', { ctrl: true, settle: false });
      try {
        await waitFor(page, 'window.__blurWrites.length === 2 && window.__blurPending === 0',
          8000, 'draw and undo writes settled');
      } catch (error) { /* the parity check below reports the failure */ }
      drawUndoWrites = await page.evaluate('window.__blurWrites || []');
      drawUndoParity = await waitForBlurParity(page, 12000);
    } finally {
      await restoreBlurFetch(page);
    }
    check('draw then immediate Ctrl+Z leaves server == ui == 0',
      drawUndoParity !== null && drawUndoParity.equal === true
        && drawUndoParity.ui === 0 && drawUndoParity.server === 0,
      JSON.stringify({ ...drawUndoParity, writes: drawUndoWrites }));

    // 11d. S2.1: reach parity 1, then Ctrl+Z, Ctrl+Y and "clear all" at once
    //      with the redo's replace held back 250 ms. Undo restores [] (a
    //      DELETE), redo restores the region (a queued POST [r]). While clear
    //      wrote the endpoint directly, its DELETE answered before the delayed
    //      POST and the region came back: the server kept a privacy state the
    //      user had cleared. (Undo of a draw is a second DELETE, so that pair
    //      could not show it.) The delay is keyed to the POST: a direct DELETE
    //      issued by the buggy clear is recorded but not held, so the held write
    //      is the redo whichever order the two are issued in.
    let redoClearParity = null;
    let redoClearWrites = [];
    try {
      await drawBlurRegion(page, 0.5, 0.5, 0.1);
      await waitForBlurParity(page, 8000);
      await delayBlurWrites(page, [250], { method: 'POST' });
      await page.evaluate('document.activeElement && document.activeElement.blur()');
      await press(page, 'KeyZ', { ctrl: true, settle: false });
      await press(page, 'KeyY', { ctrl: true, settle: false });
      await page.evaluate("document.getElementById('attrClearBlurBtn').click()");
      try {
        await waitFor(page, 'window.__blurWrites.length >= 3 && window.__blurPending === 0',
          8000, 'undo, redo and clear writes settled');
      } catch (error) { /* the parity check below reports the failure */ }
      redoClearWrites = await page.evaluate('window.__blurWrites || []');
      redoClearParity = await waitForBlurParity(page, 12000);
    } finally {
      await restoreBlurFetch(page);
    }
    check('redo then clear-all at once leaves server == ui == 0',
      redoClearParity !== null && redoClearParity.equal === true
        && redoClearParity.ui === 0 && redoClearParity.server === 0,
      JSON.stringify({ ...redoClearParity, writes: redoClearWrites }));

    // 11e. S2.1: "Blur selected" then Ctrl+Z at once. index.html carries no
    //      data-action="blurSelectedRegions", so the global is called directly.
    await seedOneBox(page);
    await page.evaluate(`(() => {
      window.State.selectedIndex = -1;
      window.State.multiSelected.clear();
      window.State.multiSelected.add(0);
      window.blurSelectedRegions();
      return true;
    })()`);
    const blurSelectedUi = await page.evaluate('(window._currentBlurRegions || []).length');
    await page.evaluate('document.activeElement && document.activeElement.blur()');
    await press(page, 'KeyZ', { ctrl: true, settle: false });
    const selectUndoParity = await waitForBlurParity(page, 12000);
    check('blur selected then immediate Ctrl+Z leaves server == ui == 0',
      blurSelectedUi === 1 && selectUndoParity !== null && selectUndoParity.equal === true
        && selectUndoParity.ui === 0 && selectUndoParity.server === 0,
      JSON.stringify({ ...selectUndoParity, afterBlurSelected: blurSelectedUi }));

    // At most one console error per burst, none for a successful sequence: the
    // three S2.1 scenarios above log nothing from the blur modules.
    const writerProblems = page.events.slice(writerMark).filter((event) => {
      if (event.method === 'Runtime.exceptionThrown') return true;
      if (event.method === 'Runtime.consoleAPICalled') {
        return ['error', 'assert'].includes(event.params?.type)
          && (event.params?.stackTrace?.callFrames || [])
            .some((frame) => blurSource.test(frame.url || ''));
      }
      return false;
    });
    check('the S2.1 blur scenarios throw nothing and log no console error',
      writerProblems.length === 0,
      writerProblems.map((event) => event.params?.exceptionDetails?.text
        || event.params?.args?.map((a) => a.value || a.description).join(' ')).join(' | '));

    // Leave the open image at 0 regions and no boxes, as the block started.
    const afterBlurBlock = await settleBlurBlock(page);
    undefer(blurBlockCleanup);
    check('the blur block leaves the open image at 0 regions',
      afterBlurBlock === 0, `regions -> ${afterBlurBlock}`);

    // 5. List scope: delete an image, focus the sidebar list, Ctrl+Z restores.
    const target = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
        .filter((row) => row.offsetParent !== null);
      const row = rows[rows.length - 1];
      if (!row) return null;
      const name = row.querySelector('.img-name');
      return { id: Number(row.dataset.imageId), filename: name ? name.textContent : '' };
    })()`);
    if (!target) throw new Error('no image row to delete');
    const listBlockCleanup = () => restoreImageRow(page, target.id);
    deferCleanup(listBlockCleanup);
    await page.evaluate(`void window.deleteImage(${target.id}, ${JSON.stringify(target.filename)})`);
    await waitFor(page, "document.getElementById('dialogModal').classList.contains('open')", 8000, 'delete confirm');
    await page.evaluate("document.getElementById('dialogOk').click()");
    await waitFor(page, `!document.querySelector('#imageListInner .img-row[data-image-id="${target.id}"]')`, 10000, 'image row removed');

    // The delete is an async chain (confirm → DELETE → loadImages → paint).
    // Synchronise on the app's own undo step, not on the DOM: the press is only
    // meaningful once `_listUndoStack` holds this delete as its newest entry.
    await waitFor(page, `(() => {
      const stack = window._listUndoStack || [];
      const top = stack[stack.length - 1];
      return !!top && top.type === 'delete' && top.ids.includes(${target.id});
    })()`, 8000, 'the delete is the newest list undo step');

    const focused = await page.evaluate(`(() => {
      const row = document.querySelector('#imageListInner .img-row[data-image-id]');
      if (!row) return null;
      if (!row.hasAttribute('tabindex')) row.setAttribute('tabindex', '-1');
      row.focus();
      return document.activeElement === row;
    })()`);
    check('a list row takes focus for keyboard undo', focused === true, `focused=${focused}`);
    // The delete chain repaints the list after `loadImages()`. Wait until the row
    // count has held still, so no repaint can steal the focus between `focus()`
    // and the press (the old 2 s gate flaked exactly there).
    await waitForStableRows(page);
    await page.evaluate(`(() => {
      const row = document.querySelector('#imageListInner .img-row[data-image-id]');
      if (!row) return false;
      if (!row.hasAttribute('tabindex')) row.setAttribute('tabindex', '-1');
      row.focus();
      return document.activeElement === row;
    })()`);
    const listStackBefore = await page.evaluate('(window._listUndoStack || []).length');
    const listUndoPress = await pressRouted(page, 'KeyZ', { ctrl: true }, 'undoListAction');
    check('Ctrl+Z in the sidebar list reaches the list undo',
      listUndoPress.routed === true, JSON.stringify(listUndoPress));
    await waitFor(page, `(window._listUndoStack || []).length === ${listStackBefore - 1}`,
      4000, 'the list undo step was consumed');
    await waitFor(page, `!!document.querySelector('#imageListInner .img-row[data-image-id="${target.id}"]')`, 12000, 'image restored');
    check('Ctrl+Z in the sidebar list restores the deleted image', true, `image ${target.id} is back`);
    undefer(listBlockCleanup);

    // 14. W5 (items 12, 13 + the Trash-view request): the bin stays in the
    //     Projects header, its open lid is not clipped, the Trash view hides the
    //     rows but keeps the bin operable, and the tour refuses to start there.
    const bin = await page.evaluate(`(() => {
      const button = document.getElementById('trashToggleBtn');
      const header = document.getElementById('sectionProjects');
      const section = document.getElementById('projectsSection');
      const brand = document.getElementById('brandPanel');
      const svg = button.querySelector('svg');
      const box = button.getBoundingClientRect();
      return {
        inProjectsHeader: !!header && header.contains(button) && section.contains(button),
        keptOutOfBrand: !brand.contains(button),
        staticAnchor: !!button.closest('.sidebar-trash'),
        visible: box.width > 0 && box.height > 0 && button.offsetParent !== null,
        size: [Math.round(box.width), Math.round(box.height)],
        overflow: getComputedStyle(svg).overflow,
      };
    })()`);
    check('the bin sits in the Projects header and is visible',
      bin.inProjectsHeader && bin.keptOutOfBrand && bin.staticAnchor && bin.visible
        && bin.size[0] === 28 && bin.size[1] === 28,
      JSON.stringify(bin));

    // Every read below is synchronous on purpose. This CDP target is opened in
    // the background and never paints, so `requestAnimationFrame` never fires and
    // an awaited rAF promise hung until `CALL_TIMEOUT_MS` (20s) aborted the run
    // before the Trash-view assertions could execute. `getBoundingClientRect()`
    // flushes style, and the transition is disabled while the class is toggled,
    // so the open/closed rects are read directly with no frame wait.
    const lid = await page.evaluate(`(() => {
      const button = document.getElementById('trashToggleBtn');
      const use = button.querySelector('.c-trash-target__lid');
      const svg = button.querySelector('svg');
      const badge = document.getElementById('trashBadge');
      const badgeDisplay = badge ? badge.style.display : null;
      const badgeText = badge ? badge.textContent : null;
      if (badge) {
        // The badge is normally hidden on an empty trash; show it with a wide
        // count so the "the open lid does not cover it" check is a real
        // measurement and not a vacuous one. Restored before returning.
        badge.style.display = '';
        badge.textContent = '99';
      }
      const before = svg.getBoundingClientRect();
      const lidBefore = use.getBoundingClientRect();
      use.style.transition = 'none';
      button.classList.add('is-lid-open');
      void svg.getBoundingClientRect();
      const open = use.getBoundingClientRect();
      button.classList.remove('is-lid-open');
      void svg.getBoundingClientRect();
      const closed = use.getBoundingClientRect();
      use.style.transition = '';
      const box = button.getBoundingClientRect();
      const badgeBox = badge ? badge.getBoundingClientRect() : null;
      if (badge) {
        badge.style.display = badgeDisplay;
        badge.textContent = badgeText;
      }
      const badgeCleared = !badgeBox || badgeBox.width === 0 || badgeBox.height === 0
        || open.right <= badgeBox.left + 0.5 || open.left >= badgeBox.right + 0.5
        || open.bottom <= badgeBox.top + 0.5 || open.top >= badgeBox.bottom + 0.5;
      return {
        overflow: getComputedStyle(svg).overflow,
        outside: open.top < before.top - 0.5 || open.left < before.left - 0.5
          || open.bottom > before.bottom + 0.5 || open.right > before.right + 0.5,
        insideButton: open.left >= box.left - 0.5 && open.right <= box.right + 0.5
          && open.top >= box.top - 0.5 && open.bottom <= box.bottom + 0.5,
        badgeCleared,
        closedRestored: Math.abs(closed.left - lidBefore.left) < 0.5
          && Math.abs(closed.top - lidBefore.top) < 0.5,
        closed: button.classList.contains('is-lid-open'),
      };
    })()`);
    check('the open lid paints outside the icon box and is not clipped',
      lid.overflow === 'visible' && lid.outside === true && lid.closed === false
        && lid.insideButton === true && lid.badgeCleared === true
        && lid.closedRestored === true,
      JSON.stringify(lid));

    // 14b. Move one image to the trash, then open the Trash view.
    const projectRowsBefore = await page.evaluate(`(() => ({
      rows: document.querySelectorAll('#projects [data-project-id]').length,
      active: document.querySelectorAll('#projects .active-project').length,
    }))()`);
    const trashedTarget = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
        .filter((row) => row.offsetParent !== null);
      const row = rows[rows.length - 1];
      if (!row) return null;
      const name = row.querySelector('.img-name');
      return { id: Number(row.dataset.imageId), filename: name ? name.textContent : '' };
    })()`);
    if (!trashedTarget) throw new Error('no image row to move to the trash');
    trashed = trashedTarget;
    await page.evaluate(`void window.deleteImage(${trashed.id}, ${JSON.stringify(trashed.filename)})`);
    await waitFor(page, "document.getElementById('dialogModal').classList.contains('open')", 8000, 'delete confirm');
    await page.evaluate("document.getElementById('dialogOk').click()");
    await waitFor(page, `!document.querySelector('#imageListInner .img-row[data-image-id="${trashed.id}"]')`, 10000, 'row moved to trash');

    await page.evaluate("document.getElementById('trashToggleBtn').click()");
    await waitFor(page, "document.getElementById('imagesSection').classList.contains('trash-mode')", 10000, 'trash view');
    await waitFor(page, "document.querySelectorAll('#imagesSection .trash-row').length > 0", 15000, 'trash rows');
    const trashView = await page.evaluate(`(() => {
      const list = document.getElementById('projects');
      const header = document.getElementById('sectionProjects');
      const button = document.getElementById('trashToggleBtn');
      const box = button.getBoundingClientRect();
      return {
        rowsDisplay: getComputedStyle(list).display,
        rowsOnScreen: Array.from(document.querySelectorAll('#projects [data-project-id]'))
          .filter((row) => row.offsetParent !== null).length,
        headerVisible: !!header && header.offsetParent !== null,
        binVisible: box.width > 0 && box.height > 0 && button.offsetParent !== null,
        binClickable: button.disabled !== true,
        trashRows: document.querySelectorAll('#imagesSection .trash-row').length,
        actions: getComputedStyle(document.getElementById('trashActionsBar')).display,
      };
    })()`);
    check('the Trash view hides the project rows but keeps the bin operable',
      trashView.rowsDisplay === 'none' && trashView.rowsOnScreen === 0
        && trashView.headerVisible && trashView.binVisible && trashView.binClickable
        && trashView.trashRows >= 1 && trashView.actions === 'flex',
      JSON.stringify(trashView));

    // 14c. The tour must refuse in Trash: step 0 targets the Projects header and
    //      would spotlight a zero-size element.
    await page.evaluate("document.getElementById('tourBtn').click()");
    await sleep(500);
    const tourGuard = await page.evaluate(`(() => {
      const overlay = document.querySelector('.tour-overlay');
      return {
        active: !!overlay && overlay.classList.contains('active'),
        status: document.getElementById('status').textContent,
        expected: window.t('toast.leaveTrash'),
      };
    })()`);
    check('the tour refuses to start in Trash and says why',
      tourGuard.active === false && tourGuard.status === tourGuard.expected,
      JSON.stringify(tourGuard));

    await page.evaluate("document.getElementById('trashToggleBtn').click()");
    await waitFor(page, "!document.getElementById('imagesSection').classList.contains('trash-mode')", 10000, 'back to the project list');
    // Exiting Trash re-renders the project list asynchronously: wait for the rows
    // themselves, not just the view class, before comparing counts.
    await waitFor(page,
      `document.querySelectorAll('#projects [data-project-id]').length === ${projectRowsBefore.rows}`,
      10000, 'project rows restored');
    const backView = await page.evaluate(`(() => ({
      rowsDisplay: getComputedStyle(document.getElementById('projects')).display,
      rows: document.querySelectorAll('#projects [data-project-id]').length,
      active: document.querySelectorAll('#projects .active-project').length,
    }))()`);
    check('leaving Trash restores the project rows and its selection',
      backView.rowsDisplay !== 'none' && backView.rows === projectRowsBefore.rows
        && backView.active === projectRowsBefore.active,
      JSON.stringify({ before: projectRowsBefore, after: backView }));

    // 15. W6 (items 21, 23, 24): every dialog is opaque in both themes, the
    //     scrim is dim + 2px, a large dialog drops in from the top, the alert
    //     pops, and the download block carries visible labels.
    const opaqueRgb = '^rgb\\(\\d+, \\d+, \\d+\\)$';
    await page.evaluate('void window.openSettings()');
    await waitFor(page,
      "document.getElementById('settingsModal').classList.contains('open')",
      8000, 'settings modal open');
    const settings = await page.evaluate(`(() => {
      const backdrop = document.getElementById('settingsModal');
      const panel = backdrop.querySelector('.c-modal');
      const cs = getComputedStyle(panel);
      const download = document.getElementById('downloadBtn');
      const train = panel.querySelector('[data-action="openTrainModal"]');
      const selects = Array.from(panel.querySelectorAll('.settings-modal__select'));
      return {
        background: cs.backgroundColor,
        image: cs.backgroundImage,
        filter: cs.backdropFilter || cs.webkitBackdropFilter || 'none',
        shadow: cs.boxShadow !== 'none',
        animation: cs.animationName,
        duration: cs.transitionDuration,
        scrim: getComputedStyle(backdrop).backdropFilter,
        labels: selects.map((root) => {
          const label = root.querySelector('.c-select__label');
          const select = root.querySelector('select');
          const trigger = root.querySelector('.custom-select-trigger');
          const named = trigger && trigger.getAttribute('aria-labelledby')
            ? document.getElementById(trigger.getAttribute('aria-labelledby')) : null;
          return {
            id: select ? select.id : '',
            visible: label ? label.textContent.trim() : '',
            name: named ? named.textContent.trim() : '',
            owns: Boolean(label && trigger && label.getAttribute('for') === trigger.id),
            aria: select ? (select.getAttribute('aria-label') || '') : '',
          };
        }),
        downloadClass: download.className,
        downloadHeight: Math.round(download.getBoundingClientRect().height),
        downloadSpan: [
          getComputedStyle(download).gridColumnStart,
          getComputedStyle(download).gridColumnEnd,
        ].join(' / '),
        trainClass: train ? train.className : '',
      };
    })()`);
    // S4/W5: the kit select is the shared custom listbox now. The visible
    // label owns and names the trigger (`for` → trigger, `aria-labelledby`);
    // the hidden select repeats the name so Chrome's form-field audit is clean.
    const labelsOk = settings.labels.length === 4 && settings.labels.every(
      (item) => item.id && item.visible && item.visible === item.name
        && item.owns && item.aria === item.visible);
    check('settings modal is a solid surface with a 2px scrim',
      new RegExp(opaqueRgb).test(settings.background) && settings.image === 'none'
        && settings.filter === 'none' && settings.shadow === true
        && settings.animation === 'none' && settings.duration.includes('0.18s')
        && settings.scrim === 'blur(2px)',
      JSON.stringify({ bg: settings.background, image: settings.image,
        filter: settings.filter, shadow: settings.shadow,
        animation: settings.animation, duration: settings.duration,
        scrim: settings.scrim }));
    check('every download select has a visible kit label as its accessible name',
      labelsOk, JSON.stringify(settings.labels));
    check('the download row is a kit grid: Download spans both columns, Train is a block button',
      settings.downloadClass.includes('c-button--secondary')
        && settings.downloadClass.includes('c-button--sm')
        && settings.downloadClass.includes('settings-modal__download-btn')
        && settings.downloadHeight === 28 && settings.downloadSpan === '1 / -1'
        && settings.trainClass.includes('c-button--primary')
        && settings.trainClass.includes('c-button--block'),
      JSON.stringify({ download: settings.downloadClass, height: settings.downloadHeight,
        span: settings.downloadSpan, train: settings.trainClass }));

    // 15a. The kit dialog has to animate its entrance. `js/ui.js` flips the
    //      backdrop from `display: none` to visible and adds `.open` in the
    //      same task, so a bare transition never runs: the closed frame only
    //      exists because of `@starting-style`. Read the computed style
    //      synchronously after the open (a transition that started sits at its
    //      start value) and list the running transitions. Before the fix this
    //      read `matrix(1, 0, 0, 1, 0, 0)` / `1` with no transition at all.
    const kitEnter = await page.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const backdrop = document.getElementById('settingsModal');
      const panel = backdrop.querySelector('.c-modal');
      window.closeSettings();
      await sleep(400);                       // the closing class is dropped at 220ms
      const closed = getComputedStyle(backdrop).display;
      window.openSettings();
      const first = (() => {
        const cs = getComputedStyle(panel);
        return { tr: cs.transform, op: cs.opacity };
      })();
      const animations = panel.getAnimations()
        .map((a) => a.transitionProperty).sort();
      const scrimStart = getComputedStyle(backdrop).opacity;
      await sleep(400);
      const settled = (() => {
        const cs = getComputedStyle(panel);
        return { tr: cs.transform, op: cs.opacity };
      })();
      const scrimEnd = getComputedStyle(backdrop).opacity;
      return { closed, first, animations, scrimStart, settled, scrimEnd,
        open: backdrop.className };
    })()`);
    check('the kit dialog starts from a rendered closed frame and drops in',
      kitEnter.closed === 'none'
        && kitEnter.first.op === '0'
        && kitEnter.first.tr === 'matrix(0.995, 0, 0, 0.995, 0, -12)'
        && kitEnter.animations.join(',') === 'opacity,transform'
        && kitEnter.scrimStart === '0'
        && kitEnter.settled.op === '1'
        && kitEnter.settled.tr === 'matrix(1, 0, 0, 1, 0, 0)'
        && kitEnter.scrimEnd === '1',
      JSON.stringify(kitEnter));

    await page.evaluate('void window.closeSettings()');
    await waitFor(page,
      "!document.getElementById('settingsModal').classList.contains('open')",
      8000, 'settings modal closed');
    await page.evaluate('void window.openShortcuts()');
    await waitFor(page, "document.getElementById('shortcutsModal').classList.contains('open')",
      8000, 'legacy sheet open');
    const sheetIn = await page.evaluate(`(() => {
      const backdrop = document.getElementById('shortcutsModal');
      const panel = backdrop.querySelector('.modal');
      const cs = getComputedStyle(panel);
      return {
        background: cs.backgroundColor,
        image: cs.backgroundImage,
        filter: cs.backdropFilter || cs.webkitBackdropFilter || 'none',
        shadow: cs.boxShadow !== 'none',
        animation: cs.animationName,
        duration: cs.animationDuration,
        scrim: getComputedStyle(backdrop).backdropFilter,
      };
    })()`);
    check('a legacy large dialog is a solid top-drop sheet over a 2px scrim',
      new RegExp(opaqueRgb).test(sheetIn.background) && sheetIn.image === 'none'
        && sheetIn.filter === 'none' && sheetIn.shadow === true
        && sheetIn.animation === 'sheetDropIn' && sheetIn.duration === '0.18s'
        && sheetIn.scrim === 'blur(2px)',
      JSON.stringify(sheetIn));
    const sheetOut = await page.evaluate(`(() => {
      const backdrop = document.getElementById('shortcutsModal');
      window.closeModal('shortcutsModal');
      const cs = getComputedStyle(backdrop.querySelector('.modal'));
      return {
        animation: cs.animationName,
        fill: cs.animationFillMode,
        closing: backdrop.classList.contains('closing'),
      };
    })()`);
    check('closing the sheet mirrors the enter instead of freezing a visible panel',
      sheetOut.animation === 'sheetDropOut' && sheetOut.fill === 'forwards'
        && sheetOut.closing === true,
      JSON.stringify(sheetOut));
    await waitFor(page, "!document.getElementById('shortcutsModal').classList.contains('closing')",
      8000, 'legacy sheet removed');

    await page.evaluate("void window.showConfirm('W6 check', 'alert motion')");
    await waitFor(page, "document.getElementById('dialogModal').classList.contains('open')",
      8000, 'alert open');
    const alert = await page.evaluate(`(() => {
      const backdrop = document.getElementById('dialogModal');
      const panel = backdrop.querySelector('.modal');
      const cs = getComputedStyle(panel);
      const open = {
        background: cs.backgroundColor,
        image: cs.backgroundImage,
        filter: cs.backdropFilter || 'none',
        animation: cs.animationName,
        duration: cs.animationDuration,
      };
      window._closeDialog(false);
      const closing = getComputedStyle(panel);
      return {
        ...open,
        closingAnimation: closing.animationName,
        closing: backdrop.classList.contains('closing'),
      };
    })()`);
    check('the confirmation dialog scales subtly (0.98) and animates out',
      new RegExp(opaqueRgb).test(alert.background) && alert.image === 'none'
        && alert.filter === 'none' && alert.animation === 'alertPop'
        && alert.duration === '0.18s' && alert.closingAnimation === 'alertDismiss'
        && alert.closing === true,
      JSON.stringify(alert));
    await waitFor(page, "!document.getElementById('dialogModal').classList.contains('closing')",
      8000, 'alert removed');

    await page.evaluate('void window.openCommandPalette()');
    await waitFor(page,
      "document.getElementById('commandPaletteModal').classList.contains('open')",
      8000, 'palette open');
    const paletteLook = await page.evaluate(`(() => {
      const backdrop = document.getElementById('commandPaletteModal');
      const panel = backdrop.querySelector('.command-palette');
      const cs = getComputedStyle(panel);
      return {
        background: cs.backgroundColor,
        image: cs.backgroundImage,
        filter: cs.backdropFilter || 'none',
        shadow: cs.boxShadow !== 'none',
        animation: cs.animationName,
        scrim: getComputedStyle(backdrop).backdropFilter,
      };
    })()`);
    check('the command palette is solid with no entrance animation',
      new RegExp(opaqueRgb).test(paletteLook.background) && paletteLook.image === 'none'
        && paletteLook.filter === 'none' && paletteLook.shadow === true
        && paletteLook.animation === 'none' && paletteLook.scrim === 'blur(2px)',
      JSON.stringify(paletteLook));
    await page.evaluate("window.closeModal('commandPaletteModal')");
    await waitFor(page,
      "!document.getElementById('commandPaletteModal').classList.contains('closing')",
      8000, 'palette removed');

    // 15b. W9 (item 28): the palette searches the app, not only its commands.
    const eventMark = page.events.length;
    await page.evaluate('void window.openCommandPalette()');
    await waitFor(page,
      "document.getElementById('commandPaletteModal').classList.contains('open')",
      8000, 'palette open for search');
    await waitFor(page, "document.querySelectorAll('#commandList .command-item').length > 20",
      8000, 'palette rows');

    const emptyPalette = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#commandList .command-item'));
      const ids = rows.map((row) => row.dataset.id);
      const icons = rows.map((row) => row.querySelector('.command-item__icon use')?.getAttribute('href'));
      const footer = document.querySelector('#commandPaletteModal .command-footer');
      return {
        rows: rows.length,
        uniqueIds: new Set(ids).size,
        groups: document.querySelectorAll('#commandList .command-group-title').length,
        themeDark: ids.filter((id) => id === 'theme-dark').length,
        iconless: icons.filter((href) => !href || !href.startsWith('#i-')).length,
        footerHints: footer ? footer.querySelectorAll('.command-footer__hint').length : 0,
        actives: document.querySelectorAll('#commandList .command-item.active').length,
      };
    })()`);
    check('the empty palette shows deduped groups with kind icons and the footer hints',
      emptyPalette.rows > 20 && emptyPalette.uniqueIds === emptyPalette.rows
        && emptyPalette.groups >= 5 && emptyPalette.themeDark === 1
        && emptyPalette.iconless === 0 && emptyPalette.footerHints === 3,
      JSON.stringify(emptyPalette));

    const typeInPalette = async (value) => {
      await page.evaluate(`(() => {
        const input = document.getElementById('commandInput');
        input.focus();
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await sleep(150);
    };

    // "theme": one flat ranked list and no duplicated command (the empty
    // palette used to show "Theme: dark" twice through the history copy).
    await typeInPalette('theme');
    const themeHits = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#commandList .command-item'));
      const ids = rows.map((row) => row.dataset.id);
      return {
        rows: rows.length,
        themeDark: ids.filter((id) => id === 'theme-dark').length,
        groups: document.querySelectorAll('#commandList .command-group-title').length,
        kinds: document.querySelectorAll('#commandList .command-item__kind').length,
      };
    })()`);
    check('typing "theme" gives one flat ranked list and one Theme: dark',
      themeHits.rows > 0 && themeHits.themeDark === 1
        && themeHits.groups === 0 && themeHits.kinds === 0,
      JSON.stringify(themeHits));

    // "pose" is in the title in both locales, so the match is marked.
    await typeInPalette('pose');
    const marks = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#commandList .command-item'));
      const marked = rows
        .map((row) => row.querySelector('.command-item__title mark'))
        .filter(Boolean)
        .map((mark) => mark.textContent.toLowerCase());
      return {
        rows: rows.length,
        marked: marked.length,
        texts: Array.from(new Set(marked)),
        skeleton: rows.some((row) => row.dataset.id === 'act-skeleton'),
      };
    })()`);
    check('a typed query highlights the matched characters with <mark>',
      marks.rows > 0 && marks.marked > 0 && marks.texts.includes('pose') && marks.skeleton,
      JSON.stringify({ rows: marks.rows, marked: marks.marked, texts: marks.texts }));

    // An image from the current project: thumbnail, then Enter opens it.
    // The target is an image that is not open yet, so the open is observable.
    const targetImage = await page.evaluate(`(() => {
      const current = window.State.currentImageId;
      const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'));
      const row = rows.find((r) => Number(r.dataset.imageId) !== Number(current)) || rows[0];
      if (!row) return null;
      const name = row.querySelector('.img-name');
      return { id: Number(row.dataset.imageId), name: name ? name.textContent : '' };
    })()`);
    if (!targetImage) throw new Error('the image list is empty');
    // The image list is fetched when the palette opens; a slow or failed first
    // fetch is retried by reopening, so the scenario never flakes on timing.
    const imageRowExpr =
      `!!document.querySelector('#commandList .command-item[data-id="img-${targetImage.id}"]')`;
    let imageRowReady = false;
    for (let attempt = 0; attempt < 3 && !imageRowReady; attempt += 1) {
      const isOpen = await page.evaluate(
        "document.getElementById('commandPaletteModal').classList.contains('open')");
      if (!isOpen) {
        await page.evaluate('void window.openCommandPalette()');
        await waitFor(page,
          "document.getElementById('commandPaletteModal').classList.contains('open')",
          8000, 'palette reopened for images');
      }
      await typeInPalette(targetImage.name);
      try {
        await waitFor(page, imageRowExpr, 6000, 'image palette row');
        imageRowReady = true;
      } catch (error) {
        await page.evaluate('window.closeCommandPalette()');
        await sleep(400);
      }
    }
    if (!imageRowReady) throw new Error('the palette never listed the current project image');
    const imageRow = await page.evaluate(`(() => {
      const row = document.querySelector('#commandList .command-item[data-id="img-${targetImage.id}"]');
      const thumb = row.querySelector('.command-item__thumb');
      const sub = row.querySelector('.command-item__sub');
      const kind = row.querySelector('.command-item__kind');
      return {
        thumb: thumb ? thumb.getAttribute('src') : null,
        thumbSize: thumb ? getComputedStyle(thumb).width : null,
        sub: sub ? sub.textContent : '',
        kind: kind ? kind.textContent : '',
      };
    })()`);
    check('an image row carries a 48px-source thumbnail, a status subtitle and a kind label',
      imageRow.thumb === `/api/images/${targetImage.id}/thumb?v=2&size=48`
        && imageRow.thumbSize === '24px' && imageRow.sub.length > 0 && imageRow.kind.length > 0,
      JSON.stringify(imageRow));
    // Move the highlight with the real arrow-key path until the image row wins.
    for (let i = 0; i < 40; i += 1) {
      const current = await page.evaluate(
        "document.querySelector('#commandList .command-item.active')?.dataset.id");
      if (current === `img-${targetImage.id}`) break;
      await page.send('Input.dispatchKeyEvent', {
        type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown',
        windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40,
      });
      await page.send('Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown',
        windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40,
      });
      await sleep(40);
    }
    const highlighted = await page.evaluate(
      "document.querySelector('#commandList .command-item.active')?.dataset.id");
    check('ArrowDown moves the palette highlight onto the image row',
      highlighted === `img-${targetImage.id}`, `active=${highlighted}`);
    await press(page, 'Enter');
    await waitFor(page,
      `window.State.currentImageId === ${targetImage.id}`,
      10000, 'image opened from the palette');
    check('Enter on an image row opens that image',
      true, `currentImageId=${targetImage.id}`);

    // "threshold": the project confidence slider is reachable.
    await page.evaluate('void window.openCommandPalette()');
    await waitFor(page,
      "document.getElementById('commandPaletteModal').classList.contains('open')",
      8000, 'palette reopened');
    await typeInPalette('threshold');
    const threshold = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#commandList .command-item'));
      return {
        ids: rows.map((row) => row.dataset.id),
        titles: rows.map((row) => row.querySelector('.command-item__title')?.textContent || ''),
      };
    })()`);
    check('typing "threshold" offers the project confidence entry',
      threshold.ids.includes('proj-confidence') || threshold.titles.some((title) => /уверен|confidence/i.test(title)),
      JSON.stringify(threshold.ids.slice(0, 6)));

    // "skeleton": a command and the pose guide step.
    await typeInPalette('skeleton');
    const skeleton = await page.evaluate(`(() => {
      const ids = Array.from(document.querySelectorAll('#commandList .command-item')).map((row) => row.dataset.id);
      return {
        ids,
        command: ids.includes('act-skeleton'),
        guide: ids.some((id) => id.startsWith('guide-')),
      };
    })()`);
    check('typing "skeleton" finds the command and the pose guide step',
      skeleton.command && skeleton.guide, JSON.stringify(skeleton.ids.slice(0, 8)));

    // Dark theme: the same rows, the match tint follows the theme. The first
    // row is the active one (accent fill in both themes), so compare a plain
    // row's mark. The remembered theme is restored afterwards.
    const originalTheme = await page.evaluate('window.getThemeMode()');
    await page.evaluate("window.setThemeMode('light')");
    await sleep(300);
    await typeInPalette('pose');
    const markSelector = '#commandList .command-item:not(.active) mark';
    const lightMark = await page.evaluate(
      `getComputedStyle(document.querySelector('${markSelector}')).backgroundColor`);
    await page.evaluate("window.setThemeMode('dark')");
    await sleep(250);
    const darkMark = await page.evaluate(`(() => {
      const mark = document.querySelector('${markSelector}');
      return {
        background: mark ? getComputedStyle(mark).backgroundColor : null,
        rows: document.querySelectorAll('#commandList .command-item').length,
      };
    })()`);
    check('the palette and its highlight render in the dark theme',
      darkMark.rows > 0 && darkMark.background && darkMark.background !== 'rgba(0, 0, 0, 0)'
        && darkMark.background !== lightMark,
      `light=${lightMark} dark=${darkMark.background}`);
    await page.evaluate(`window.setThemeMode(${JSON.stringify(originalTheme)})`);
    await sleep(150);

    // Palette code only: an unrelated background poll may log its own error,
    // and a palette bug always carries a frame from one of its three modules.
    const paletteSource = /\/js\/(command_palette\.js|features\/command-(search|providers)\.js)/;
    const fromPalette = (frames) => Array.isArray(frames)
      && frames.some((frame) => paletteSource.test(frame.url || ''));
    const paletteProblems = page.events.slice(eventMark).filter((event) => {
      // Every uncaught exception matters, wherever it came from.
      if (event.method === 'Runtime.exceptionThrown') return true;
      if (event.method === 'Runtime.consoleAPICalled') {
        return ['error', 'assert'].includes(event.params?.type)
          && fromPalette(event.params?.stackTrace?.callFrames);
      }
      return false;
    });
    check('the palette search throws nothing and logs no error from its modules',
      paletteProblems.length === 0,
      paletteProblems.map((event) => event.params?.exceptionDetails?.text
        || event.params?.args?.map((a) => a.value || a.description).join(' ')).join(' | '));

    await page.evaluate("window.closeCommandPalette && window.closeCommandPalette()");
    await waitFor(page,
      "!document.getElementById('commandPaletteModal').classList.contains('closing')",
      8000, 'palette closed after search');

    // 16. W7.2 (item 26): assign is a team operation. In local mode the bulk
    //     bar keeps Reset and Trash and drops Assign; in team mode the button
    //     follows project.manage. `pdb-auth-loaded` is the real dispatch path
    //     for both visibility passes (main.js, then permissions.js).
    const assignModes = await page.evaluate(`(() => {
      const assign = document.querySelector('#bulkBar [data-action="openAssignModal"]');
      const reset = document.querySelector('#bulkBar [data-action="clearListSelection"]');
      const trash = document.querySelector('#bulkBar [data-action="confirmBatchDelete"]');
      const st = window.AUTH_STATE;
      const saved = { mode: st.mode, user: st.user, permissions: (st.permissions || []).slice() };
      const display = (el) => getComputedStyle(el).display;
      const fire = () => window.dispatchEvent(new Event('pdb-auth-loaded'));
      const read = () => ({ assign: display(assign), reset: display(reset), trash: display(trash) });
      const local = read();
      st.mode = 'team';
      st.user = { username: 'w7-check', role: 'annotator' };
      st.permissions = ['project.manage'];
      fire();
      const teamManage = read();
      st.permissions = [];
      fire();
      const teamNoManage = read();
      st.mode = saved.mode; st.user = saved.user; st.permissions = saved.permissions;
      fire();
      // permissions.js hides a data-hide-in-local element without clearing the
      // disabled flag: put that back by hand, the button is hidden, not gone.
      assign.disabled = false;
      const restored = read();
      return { local, teamManage, teamNoManage, restored };
    })()`);
    check('local mode keeps Reset and Trash but hides Assign',
      assignModes.local.assign === 'none' && assignModes.local.reset !== 'none'
        && assignModes.local.trash !== 'none' && assignModes.restored.assign === 'none',
      JSON.stringify(assignModes));
    check('team mode shows Assign with project.manage and hides it without',
      assignModes.teamManage.assign !== 'none' && assignModes.teamNoManage.assign === 'none',
      JSON.stringify({ teamManage: assignModes.teamManage, teamNoManage: assignModes.teamNoManage }));

    // 16b. The bulk bar is not the only Assign: the More menu builds its own
    //      item 900 ms after DOM ready, i.e. after the visibility passes ran.
    const moreAssign = await page.evaluate(`(() => {
      const item = document.querySelector('#fileOpsMenu [data-action="openAssignModal"]');
      const st = window.AUTH_STATE;
      const saved = { mode: st.mode, user: st.user, permissions: (st.permissions || []).slice() };
      const display = () => (item ? getComputedStyle(item).display : 'missing');
      const fire = () => window.dispatchEvent(new Event('pdb-auth-loaded'));
      const local = display();
      st.mode = 'team';
      st.user = { username: 'w7-check', role: 'annotator' };
      st.permissions = ['project.manage'];
      fire();
      const teamManage = display();
      st.mode = saved.mode; st.user = saved.user; st.permissions = saved.permissions;
      fire();
      return { created: !!item, hideAttr: item ? item.getAttribute('data-hide-in-local') : null,
        local, teamManage, restored: display() };
    })()`);
    check('the More menu hides its Assign item in local mode and shows it with project.manage',
      moreAssign.created === true && moreAssign.hideAttr === '1'
        && moreAssign.local === 'none' && moreAssign.teamManage !== 'none'
        && moreAssign.restored === 'none',
      JSON.stringify(moreAssign));

    // 17. W7.1 (item 25): select all must reach every rendered row. The list
    //     repaints only when its visible window of rows moves; while it does
    //     not, `renderImageList` returns early and used to sync the active class
    //     only, so the header said "all selected" and the rows stayed unchecked.
    const selectionStart = await page.evaluate(`(() => {
      window.clearListSelection();
      const list = document.getElementById('imageList');
      const scroller = list.closest('.sidebar-body') || list;
      scroller.scrollTop = 0;
      list.scrollTop = 0;
      window.renderImageList({ force: true });
      const rows = () => Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
        .filter((row) => !row.classList.contains('section-row'));
      return {
        rows: rows().length,
        checked: rows().filter((row) => row.querySelector('.img-check').checked).length,
        header: document.getElementById('selectAllCheck').checked,
      };
    })()`);
    check('the list starts with nothing selected',
      selectionStart.rows >= 1 && selectionStart.checked === 0
        && selectionStart.header === false,
      JSON.stringify(selectionStart));

    await page.evaluate("document.getElementById('selectAllCheck').click()");
    const selectAll = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
        .filter((row) => !row.classList.contains('section-row'));
      const header = document.getElementById('selectAllCheck');
      return {
        rows: rows.length,
        unchecked: rows.filter((row) => !row.querySelector('.img-check').checked)
          .map((row) => row.dataset.imageId),
        header: header.checked,
        indeterminate: header.indeterminate,
        barOpen: document.getElementById('bulkBar').classList.contains('open'),
        count: document.getElementById('bulkCount').textContent,
      };
    })()`);
    check('select all checks every rendered row and the header',
      selectAll.rows === selectionStart.rows && selectAll.unchecked.length === 0
        && selectAll.header === true && selectAll.indeterminate === false
        && selectAll.barOpen === true,
      JSON.stringify(selectAll));

    const partial = await page.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
        .filter((row) => !row.classList.contains('section-row'));
      const victim = rows[rows.length - 1];
      victim.querySelector('.img-check').click();
      const header = document.getElementById('selectAllCheck');
      return {
        rows: rows.length,
        victim: victim.dataset.imageId,
        checked: victim.querySelector('.img-check').checked,
        header: header.checked,
        indeterminate: header.indeterminate,
        othersUnchecked: rows.filter((row) => row !== victim
          && !row.querySelector('.img-check').checked).length,
      };
    })()`);
    check('unchecking one row makes the header indeterminate',
      partial.rows > 1 && partial.checked === false && partial.header === false
        && partial.indeterminate === true && partial.othersUnchecked === 0,
      JSON.stringify(partial));

    // New rows are built from the same selection when the window moves.
    const afterScroll = await page.evaluate(`(() => {
      const list = document.getElementById('imageList');
      const scroller = list.closest('.sidebar-body') || list;
      const rows = () => Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
        .filter((row) => !row.classList.contains('section-row'));
      const before = rows().map((row) => row.dataset.imageId);
      scroller.scrollTop = scroller.scrollTop + 600;
      window.renderImageList();
      const painted = rows();
      const after = painted.map((row) => row.dataset.imageId);
      return {
        scrollTop: Math.round(scroller.scrollTop),
        arrived: after.filter((id) => !before.includes(id)),
        rows: painted.length,
        unchecked: painted.filter((row) => !row.querySelector('.img-check').checked)
          .map((row) => row.dataset.imageId),
      };
    })()`);
    check('rows painted after a scroll are checked',
      afterScroll.scrollTop > 0 && afterScroll.arrived.length > 0 && afterScroll.rows >= 1
        && afterScroll.unchecked.every((id) => id === partial.victim),
      JSON.stringify(afterScroll));

    // Indeterminate -> checked selects all again; checked -> unchecked clears.
    await page.evaluate("document.getElementById('selectAllCheck').click()");
    await sleep(150);
    await page.evaluate("document.getElementById('selectAllCheck').click()");
    const cleared = await page.evaluate(`(() => {
      const rows = () => Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
        .filter((row) => !row.classList.contains('section-row'));
      const header = document.getElementById('selectAllCheck');
      const stale = rows().filter((row) => row.querySelector('.img-check').checked).length;
      window.renderImageList({ force: true });
      const rebuilt = rows().filter((row) => row.querySelector('.img-check').checked).length;
      const result = {
        stale, rebuilt, header: header.checked, indeterminate: header.indeterminate,
        barOpen: document.getElementById('bulkBar').classList.contains('open'),
      };
      const list = document.getElementById('imageList');
      const scroller = list.closest('.sidebar-body') || list;
      scroller.scrollTop = 0;
      window.renderImageList({ force: true });
      return result;
    })()`);
    check('clearing select all leaves no stale marks, even after a repaint',
      cleared.stale === 0 && cleared.rebuilt === 0 && cleared.header === false
        && cleared.indeterminate === false && cleared.barOpen === false,
      JSON.stringify(cleared));

    // 18. W7.2 settled state: every later auth sweep must be harmless. The
    //     permission pass runs at ~400 ms and the More-menu Assign item is built
    //     at ~900 ms after it, so `_applyAuthVisibility` executes *after*
    //     `applyPermissionsToDOM`. For a team user without project.manage it may
    //     hide, never resurrect. The stubbed /api/auth/status keeps the real
    //     boot order, the real timers and the real listeners.
    //
    //     The witness is driven by the app's own entry points, not by a timer.
    //     Chrome throttles setInterval to ~1 Hz in a backgrounded tab, and this
    //     tab is backgrounded whenever another tab holds the focus, so a 20 ms
    //     sampler collected 2 readings in 2 s instead of 100 and the check
    //     flaked. Instead: the first AUTH_STATE assignment carrying mode team
    //     runs the real permission pass and opens the window; every dispatch of
    //     `pdb-auth-loaded` (both late passes listen to it), every style write to
    //     an Assign control and the late insertion of the More-menu item are
    //     witnessed sweeps, and each is read back in a microtask right after it,
    //     with a timestamp.
    const stub = await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const real = window.fetch;
        window.fetch = function (input, init) {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (url.indexOf('/api/auth/status') === -1) return real.call(this, input, init);
          return Promise.resolve(new Response(JSON.stringify({
            mode: 'team',
            user: { id: 1, username: 'w7-nomgmt', role: 'annotator', full_name: 'W7 no manage' },
            permissions: [],
            is_authenticated: true,
            needs_setup: false,
          }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        };
        const now = () => Math.round(performance.now());
        const W = window.__w7LateUnhide = {
          armed: false, armedAt: null, armSource: null, hiddenAfterPass: null,
          samples: 0, visible: 0, visibleAt: [], lastSampleAt: null,
          sweeps: {}, firstAuthSweepAt: null, menuCreatedAt: null,
        };
        const controls = () => ({
          bulk: document.querySelector('#bulkBar [data-action="openAssignModal"]'),
          menu: document.querySelector('#fileOpsMenu [data-action="openAssignModal"]'),
        });
        const display = (el) => (el ? getComputedStyle(el).display : 'absent');
        const sample = (kind) => {
          if (!W.armed) return;
          const { bulk, menu } = controls();
          const visible = [];
          if (bulk && display(bulk) !== 'none') visible.push('bulk');
          if (menu && display(menu) !== 'none') visible.push('menu');
          W.samples += 1;
          W.lastSampleAt = now();
          W.sweeps[kind] = (W.sweeps[kind] || 0) + 1;
          if (kind === 'auth-loaded' && W.firstAuthSweepAt === null) {
            W.firstAuthSweepAt = W.lastSampleAt;
          }
          if (visible.length) {
            W.visible += 1;
            W.visibleAt.push({ kind, at: W.lastSampleAt, controls: visible });
          }
        };
        const sampleSoon = (kind) => queueMicrotask(() => sample(kind));
        // The permission pass itself: every call through the window export is
        // read back right after it ran.
        let applyFn = null;
        const applyWrapped = function () {
          const result = applyFn.apply(this, arguments);
          sampleSoon('apply-permissions');
          return result;
        };
        Object.defineProperty(window, 'applyPermissionsToDOM', {
          configurable: true,
          get() { return applyFn ? applyWrapped : undefined; },
          set(fn) { applyFn = fn; },
        });
        const arm = (source) => {
          if (W.armed) return;
          const st = window.AUTH_STATE;
          if (!st || st.mode !== 'team' || !applyFn) return;
          W.armed = true;
          W.armedAt = now();
          W.armSource = source;
          window.applyPermissionsToDOM();
          W.hiddenAfterPass = { bulk: display(controls().bulk), menu: display(controls().menu) };
        };
        // The boot gate and auth.js both assign the auth state; the first
        // assignment that already carries mode team opens the window.
        let authState;
        Object.defineProperty(window, 'AUTH_STATE', {
          configurable: true,
          get() { return authState; },
          set(value) { authState = value; arm('auth-state'); },
        });
        window.addEventListener('pdb-auth-loaded', () => {
          arm('pdb-auth-loaded');
          sampleSoon('auth-loaded');
        }, true);
        // Style writes and the late insertion of the More-menu item.
        const styleWatched = new WeakSet();
        const watchStyles = (root) => {
          if (!root || styleWatched.has(root)) return;
          styleWatched.add(root);
          new MutationObserver((records) => {
            if (records.some((r) => r.target && r.target.getAttribute
              && r.target.getAttribute('data-action') === 'openAssignModal')) {
              sampleSoon('assign-style');
            }
          }).observe(root, { subtree: true, attributes: true, attributeFilter: ['style'] });
        };
        new MutationObserver(() => {
          watchStyles(document.getElementById('bulkBar'));
          watchStyles(document.getElementById('fileOpsMenu'));
          if (W.menuCreatedAt === null
            && document.querySelector('#fileOpsMenu [data-action="openAssignModal"]')) {
            W.menuCreatedAt = now();
            sampleSoon('assign-created');
          }
        }).observe(document, { subtree: true, childList: true });
      })();`,
    });
    try {
      await reload(page);
      // Waiting for the app's own sweeps to happen is not a retry: a
      // resurrection would already be recorded in `visibleAt`, never retried
      // away. In a backgrounded tab the app's 400/900 ms timers are throttled
      // too, hence the generous ceiling.
      await waitFor(page,
        "(() => { const w = window.__w7LateUnhide; return !!w && w.armed === true"
          + " && w.sweeps['auth-loaded'] >= 1 && w.menuCreatedAt !== null; })()",
        12000, 'late auth sweeps witnessed');
      await sleep(200); // settle the creation's own pass before the state read
      const settled = await page.evaluate(`(() => {
        const read = (sel) => {
          const el = document.querySelector(sel);
          return el ? { inline: el.style.display, computed: getComputedStyle(el).display } : null;
        };
        const item = document.querySelector('#fileOpsMenu [data-action="openAssignModal"]');
        const w = window.__w7LateUnhide;
        return {
          mode: window.AUTH_STATE.mode,
          manage: window.can('project.manage'),
          bulk: read('#bulkBar [data-action="openAssignModal"]'),
          menu: read('#fileOpsMenu [data-action="openAssignModal"]'),
          menuRequires: item ? item.getAttribute('data-requires') : null,
          lateUnhide: {
            armed: w.armed, armedAt: w.armedAt, armSource: w.armSource,
            hiddenAfterPass: w.hiddenAfterPass, sweeps: w.sweeps,
            firstAuthSweepAt: w.firstAuthSweepAt, menuCreatedAt: w.menuCreatedAt,
            samples: w.samples, visible: w.visible, visibleAt: w.visibleAt,
            windowMs: w.lastSampleAt === null ? null : w.lastSampleAt - w.armedAt,
          },
        };
      })()`);
      const witness = settled.lateUnhide;
      check('a team user without project.manage keeps both Assign controls hidden after the late auth sweep',
        settled.mode === 'team' && settled.manage === false
          && settled.bulk && settled.bulk.computed === 'none'
          && settled.menu && settled.menu.computed === 'none'
          && settled.menuRequires === 'project.manage'
          // The permission pass hid the bulk control first; the app's own auth
          // sweep (~450 ms) and the More-menu build (~900 ms) were both read back
          // inside the window afterwards, and no read taken right after a write
          // saw either Assign control.
          && witness.armed === true
          && witness.hiddenAfterPass && witness.hiddenAfterPass.bulk === 'none'
          && witness.sweeps && witness.sweeps['auth-loaded'] >= 1
          && typeof witness.firstAuthSweepAt === 'number' && witness.firstAuthSweepAt > witness.armedAt
          && typeof witness.menuCreatedAt === 'number' && witness.menuCreatedAt > witness.armedAt
          && witness.sweeps['assign-created'] >= 1
          && witness.samples >= 3 && witness.visible === 0,
        JSON.stringify(settled));

      // The same late sweep in local mode still hides both, and keeps Reset.
      await page.evaluate(`(() => {
        window.AUTH_STATE.mode = 'local';
        window.dispatchEvent(new Event('pdb-auth-loaded'));
      })()`);
      const localSettled = await page.evaluate(`(() => {
        const read = (sel) => {
          const el = document.querySelector(sel);
          return el ? getComputedStyle(el).display : 'missing';
        };
        return {
          bulk: read('#bulkBar [data-action="openAssignModal"]'),
          menu: read('#fileOpsMenu [data-action="openAssignModal"]'),
          reset: read('#bulkBar [data-action="clearListSelection"]'),
        };
      })()`);
      check('local mode still hides both Assign controls and keeps Reset after the late auth sweep',
        localSettled.bulk === 'none' && localSettled.menu === 'none'
          && localSettled.reset !== 'none',
        JSON.stringify(localSettled));
    } finally {
      await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: stub.identifier });
      await reload(page);
    }

    // Put the disposable instance back the way it was.
    await page.evaluate(`window.api('/api/images/batch_restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([${trashed.id}]),
    }).then(() => window.loadImages())`);
    await waitFor(page, `!!document.querySelector('#imageListInner .img-row[data-image-id="${trashed.id}"]')`, 12000, 'trashed image restored');
  } finally {
    // Every block that changed state on the disposable instance registers the
    // restore it owes; run whatever is left before the tab goes away, so an
    // aborted scenario cannot poison the next run (2026-11-28: an abort on the
    // list undo left an image in the trash and a blur region on the open image,
    // and the following runs then failed on the blur block).
    await runPendingCleanups();
    if (trashed) {
      // Success path already restored it above; only touch the API when the row
      // is still missing.
      const restored = await page.evaluate(
        `!!document.querySelector('#imageListInner .img-row[data-image-id="${trashed.id}"]')`)
        .catch(() => true);
      if (!restored) await restoreImageRow(page, trashed.id).catch(() => {});
    }
    await page.close();
  }

  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} scenarios passed`);
  if (failed.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
