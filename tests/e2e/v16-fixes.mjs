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
};

/**
 * Dispatch a real key event through the browser input pipeline so the app's
 * delegated keydown handler sees code, ctrlKey and shiftKey.
 */
async function press(page, code, { ctrl = false, shift = false } = {}) {
  const letter = code.replace('Key', '');
  const key = shift ? letter : letter.toLowerCase();
  const params = {
    modifiers: (ctrl ? 2 : 0) | (shift ? 8 : 0),
    key,
    code,
    windowsVirtualKeyCode: KEYS[code],
    nativeVirtualKeyCode: KEYS[code],
  };
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  await sleep(150);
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

    // 4. Blur: draw one region, undo it, redo it. The server list is the
    //    source of truth for the check because undo persists immediately.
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

    await page.evaluate('document.activeElement && document.activeElement.blur()');
    await press(page, 'KeyZ', { ctrl: true });
    await waitFor(page, `fetch('/api/images/' + window.State.currentImageId + '/blur_regions')
      .then((r) => r.json()).then((a) => Array.isArray(a) && a.length === ${blurBefore})`, 8000, 'blur region undone on the server');
    check('Ctrl+Z removes the blur region on the server', true, `regions -> ${blurBefore}`);

    await press(page, 'KeyY', { ctrl: true });
    await waitFor(page, `fetch('/api/images/' + window.State.currentImageId + '/blur_regions')
      .then((r) => r.json()).then((a) => Array.isArray(a) && a.length === ${blurBefore + 1})`, 8000, 'blur region redone on the server');
    check('Ctrl+Y restores the blur region on the server', true, `regions -> ${blurBefore + 1}`);

    // Back to the original list for the next scenarios.
    await page.evaluate('document.activeElement && document.activeElement.blur()');
    await press(page, 'KeyZ', { ctrl: true });
    await waitFor(page, `fetch('/api/images/' + window.State.currentImageId + '/blur_regions')
      .then((r) => r.json()).then((a) => Array.isArray(a) && a.length === ${blurBefore})`, 8000, 'blur restored');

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
    await page.evaluate(`void window.deleteImage(${target.id}, ${JSON.stringify(target.filename)})`);
    await waitFor(page, "document.getElementById('dialogModal').classList.contains('open')", 8000, 'delete confirm');
    await page.evaluate("document.getElementById('dialogOk').click()");
    await waitFor(page, `!document.querySelector('#imageListInner .img-row[data-image-id="${target.id}"]')`, 10000, 'image row removed');

    const focused = await page.evaluate(`(() => {
      const row = document.querySelector('#imageListInner .img-row[data-image-id]');
      if (!row) return null;
      row.focus();
      return document.activeElement === row;
    })()`);
    check('a list row takes focus for keyboard undo', focused === true, `focused=${focused}`);
    await press(page, 'KeyZ', { ctrl: true });
    await waitFor(page, `!!document.querySelector('#imageListInner .img-row[data-image-id="${target.id}"]')`, 12000, 'image restored');
    check('Ctrl+Z in the sidebar list restores the deleted image', true, `image ${target.id} is back`);
  } finally {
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
