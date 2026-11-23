/**
 * M4 evidence capture — dpr 1, exact element crops, light/dark, RU/EN.
 *
 * The first M4 pass captured 1440/1920/dark at 125% zoom, so the sidebar's right
 * edge was clipped. This script forces `deviceScaleFactor: 1`, asserts the PNG
 * size matches the measured element, and refuses to write a clipped crop.
 *
 * Prerequisites: Chrome on 9222, isolated app on 8010. Run:
 *   node tests/e2e/capture-m4.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.E2E_URL || 'http://127.0.0.1:8010/';
const OUT = process.env.M4_OUT
  || join(dirname(fileURLToPath(import.meta.url)), '../../docs/design/baseline/2026-11-24-m4-fixed');

if (!/^http:\/\/127\.0\.0\.1:8010\//.test(APP)) {
  console.error(`refusing to capture ${APP}; point E2E_URL at the isolated instance`);
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function connectPage() {
  const created = await (await fetch(`${CDP}/json/new?${encodeURIComponent(APP)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    }
  };
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  return { send, evaluate, targetId: created.id, close: () => ws.close() };
}

async function waitFor(page, expression, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.evaluate(expression)) return;
    await sleep(50);
  }
  throw new Error(`timeout: ${expression}`);
}

async function setViewport(page, width, height) {
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  await page.evaluate("window.dispatchEvent(new Event('resize'))");
  await sleep(350);
}

async function shot(page, name, clip, scale = 1) {
  const params = { format: 'png', fromSurface: true };
  if (clip) params.clip = { ...clip, scale };
  const { data } = await page.send('Page.captureScreenshot', params);
  const buffer = Buffer.from(data, 'base64');
  const size = pngSize(buffer);
  if (clip && scale === 1) {
    const expectedWidth = Math.round(clip.width);
    if (Math.abs(size.width - expectedWidth) > 1) {
      throw new Error(`${name}: captured ${size.width}px, expected ${expectedWidth}px (dpr is not 1)`);
    }
  }
  writeFileSync(join(OUT, name), buffer);
  console.log(`${name} ${size.width}x${size.height}`);
  return size;
}

async function rect(page, selector) {
  return page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  })()`);
}

async function sidebar(page) {
  const box = await rect(page, '.sidebar');
  return { x: 0, y: 0, width: Math.round(box.width), height: Math.round(box.height) };
}

async function mouse(page, type, x, y, buttons) {
  await page.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons, clickCount: 1,
  });
}

async function armDrag(page) {
  const g = await page.evaluate(`(() => {
    const row = document.querySelector('.img-row[data-image-id]');
    const bin = document.getElementById('trashToggleBtn').getBoundingClientRect();
    const r = row.getBoundingClientRect();
    return {
      from: { x: r.left + 100, y: r.top + 16 },
      bin: { cx: bin.left + bin.width / 2, cy: bin.top + bin.height / 2 },
    };
  })()`);
  await mouse(page, 'mousePressed', g.from.x, g.from.y, 1);
  for (let i = 1; i <= 10; i++) {
    await mouse(page, 'mouseMoved',
      g.from.x + ((g.bin.cx - g.from.x) * i) / 10,
      g.from.y + ((g.bin.cy - g.from.y) * i) / 10, 1);
    await sleep(16);
  }
  await sleep(250);
  return g;
}

async function cancelDrag(page) {
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
  });
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
  });
  await sleep(400);
}

const page = await connectPage();
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Page.bringToFront');
// The first-run tour dims the page and its tooltip sits over the sidebar.
// Suppress it before the app boots so every surface is captured in its normal
// state, exactly like the baseline pass on a profile that had already seen it.
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
});
await page.send('Page.reload');
await waitFor(page, "document.readyState === 'complete'", 15000);
await waitFor(page, "document.querySelectorAll('.img-row[data-image-id]').length > 0", 20000);
await waitFor(page, "!document.querySelector('.tour-overlay.active')", 8000);
await sleep(400);

for (const [width, height] of [[1280, 1024], [1440, 1024], [1920, 1080]]) {
  await setViewport(page, width, height);
  await page.evaluate("window.setThemeMode?.('light')");
  await sleep(150);
  await shot(page, `m4-sidebar-light-${width}.png`, await sidebar(page));
}

await setViewport(page, 1280, 1024);
await page.evaluate("window.setThemeMode?.('dark')");
await sleep(200);
await shot(page, 'm4-sidebar-dark-1280.png', await sidebar(page));
await setViewport(page, 1920, 1080);
await shot(page, 'm4-sidebar-dark-1920.png', await sidebar(page));

await setViewport(page, 1280, 1024);
await page.evaluate("window.setThemeMode?.('dark')");
await armDrag(page);
await shot(page, 'm4-drag-armed-dark-1280.png');
await cancelDrag(page);
const darkDrop = await armDrag(page);
await page.send('Input.dispatchMouseEvent', {
  type: 'mouseReleased', x: darkDrop.bin.cx, y: darkDrop.bin.cy, button: 'left', buttons: 0, clickCount: 1,
});
await waitFor(page, "!!document.querySelector('.c-toast')", 8000);
await sleep(250);
await shot(page, 'm4-toast-undo-dark-1280.png', {
  x: 0, y: 1024 - 190, width: 560, height: 190,
});
await page.evaluate("document.querySelector('.c-toast__action')?.click()");
await sleep(1200);

await setViewport(page, 1280, 1024);
await page.evaluate("window.setThemeMode?.('light')");
await sleep(200);

// RU armed state: ghost under the bin, lid open, badge below the bin.
const armed = await armDrag(page);
await shot(page, 'm4-drag-armed-ru-light-1280.png');
await shot(page, 'm4-bin-lid-open-light-1280.png', {
  x: armed.bin.cx - 46, y: armed.bin.cy - 34, width: 92, height: 76,
}, 4);
await cancelDrag(page);

// EN: same state, English copy.
const langOk = await page.evaluate("typeof window.setLang === 'function'");
if (!langOk) throw new Error('window.setLang is missing');
await page.evaluate("window.setLang('en')");
await sleep(400);
await armDrag(page);
await shot(page, 'm4-drag-armed-en-light-1280.png');
await cancelDrag(page);
const enDrop = await armDrag(page);
await page.send('Input.dispatchMouseEvent', {
  type: 'mouseReleased', x: enDrop.bin.cx, y: enDrop.bin.cy, button: 'left', buttons: 0, clickCount: 1,
});
await waitFor(page, "!!document.querySelector('.c-toast')", 8000);
await sleep(250);
await shot(page, 'm4-toast-undo-en-light-1280.png', {
  x: 0, y: 1024 - 190, width: 560, height: 190,
});
await page.evaluate("document.querySelector('.c-toast__action')?.click()");
await sleep(1200);
await page.evaluate("window.setLang('ru')");
await sleep(400);

// Reduced motion: the ghost stays on the pointer instead of parking.
await page.send('Emulation.setEmulatedMedia', {
  features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
});
await sleep(150);
await armDrag(page);
await shot(page, 'm4-drag-reduced-light-1280.png');
await cancelDrag(page);
await page.send('Emulation.setEmulatedMedia', { features: [] });
await sleep(150);

// Toast with Undo after a real soft delete, then restore.
const before = await page.evaluate("document.querySelectorAll('.img-row[data-image-id]').length");
const ruDrop = await armDrag(page);
await page.send('Input.dispatchMouseEvent', {
  type: 'mouseReleased', x: ruDrop.bin.cx, y: ruDrop.bin.cy, button: 'left', buttons: 0, clickCount: 1,
});
await waitFor(page, "!!document.querySelector('.c-toast')", 8000);
await sleep(250);
await shot(page, 'm4-toast-undo-light-1280.png', {
  x: 0, y: 1024 - 190, width: 560, height: 190,
});
const toast = await page.evaluate("document.querySelector('.c-toast__message')?.textContent || ''");
console.log(`toast: ${toast}`);
await page.evaluate("document.querySelector('.c-toast__action')?.click()");
await sleep(1200);
const after = await page.evaluate("document.querySelectorAll('.img-row[data-image-id]').length");
console.log(`rows before/after undo: ${before}/${after}`);

// Trash view (the view-change destination), light and dark.
await page.send('Input.dispatchMouseEvent', {
  type: 'mouseMoved', x: 900, y: 600, button: 'none', buttons: 0,
});
await sleep(500);
await page.evaluate("document.getElementById('trashToggleBtn').click()");
await sleep(700);
await shot(page, 'm4-trash-light-1280.png', await sidebar(page));
await page.evaluate("window.setThemeMode?.('dark')");
await sleep(200);
await shot(page, 'm4-trash-dark-1280.png', await sidebar(page));

await page.close();
try { await fetch(`${CDP}/json/close/${page.targetId}`); } catch (error) { /* gone */ }
console.log(`\nwrote ${OUT}`);
