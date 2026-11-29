import fs from 'node:fs';

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.APP_URL || 'http://127.0.0.1:8010/';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect({ width = 1440, height = 900 } = {}) {
  const created = await (await fetch(`${CDP}/json/new?${encodeURIComponent(APP)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) reject(new Error(JSON.stringify(m.error)));
      else resolve(m.result);
    } else events.push(m);
  };
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}, ms = 30000) => new Promise((resolve, reject) => {
    const mid = ++id;
    const t = setTimeout(() => { pending.delete(mid); reject(new Error(`CDP ${method} timeout`)); }, ms);
    pending.set(mid, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
    return r.result.value;
  };
  const close = async () => {
    ws.close();
    try { await fetch(`${CDP}/json/close/${created.id}`, { signal: AbortSignal.timeout(5000) }); } catch {}
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  return { send, evaluate, close, events, created };
}

export async function waitFor(page, expression, timeout = 10000, label = expression) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.evaluate(expression)) return;
    await sleep(60);
  }
  throw new Error(`timeout waiting for ${label}`);
}

export async function reload(page) {
  await page.send('Page.reload', { ignoreCache: false });
  await waitFor(page, "document.readyState === 'complete'", 20000, 'load');
  await waitFor(page, "!!window.t && !!window.setThemeMode", 20000, 'app ready');
  await sleep(600);
}

export async function setViewport(page, width, height) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
}

export async function emulatedMedia(page, features) {
  await page.send('Emulation.setEmulatedMedia', { features });
  await sleep(300);
}

export async function shot(page, file) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
}

export async function clickAt(page, x, y) {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(250);
}

export async function clickSel(page, selector) {
  const p = await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null; const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!p) throw new Error(`no element ${selector}`);
  await clickAt(page, p.x, p.y);
}

const VK = { KeyZ: 90, KeyY: 89, KeyN: 78, KeyK: 75, KeyS: 83, Delete: 46, Enter: 13, Escape: 27, Space: 32, Tab: 9, Backslash: 220 };

export async function press(page, code, { ctrl = false, shift = false, alt = false, meta = false } = {}) {
  const letter = code.startsWith('Key') ? code.slice(3) : null;
  let key = code;
  if (letter) key = shift ? letter : letter.toLowerCase();
  if (code === 'Space') key = ' ';
  if (code === 'Escape') key = 'Escape';
  if (code === 'Enter') key = 'Enter';
  if (code === 'Tab') key = 'Tab';
  if (code === 'Backslash') key = '\\';
  const modifiers = (alt ? 1 : 0) | (ctrl ? 2 : 0) | (meta ? 4 : 0) | (shift ? 8 : 0);
  const params = { modifiers, key, code, windowsVirtualKeyCode: VK[code], nativeVirtualKeyCode: VK[code] };
  if (code === 'Enter') { params.text = '\r'; params.unmodifiedText = '\r'; }
  if (code === 'Space') { params.text = ' '; params.unmodifiedText = ' '; }
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  await sleep(200);
}

export function collectIssues(page) {
  const consoleErrors = [];
  const netErrors = [];
  const failed = [];
  for (const e of page.events) {
    if (e.method === 'Runtime.consoleAPICalled' && (e.params.type === 'error' || e.params.type === 'warning')) {
      consoleErrors.push({
        type: e.params.type,
        text: (e.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ').slice(0, 400),
      });
    }
    if (e.method === 'Runtime.exceptionThrown') {
      consoleErrors.push({ type: 'exception', text: (e.params.exceptionDetails?.exception?.description || e.params.exceptionDetails?.text || '').slice(0, 400) });
    }
    if (e.method === 'Log.entryAdded' && (e.params.entry.level === 'error' || e.params.entry.level === 'warning')) {
      consoleErrors.push({ type: 'log-' + e.params.entry.level, text: `${e.params.entry.source}: ${e.params.entry.text}`.slice(0, 400) });
    }
    if (e.method === 'Network.responseReceived') {
      const r = e.params.response;
      if (r.status >= 400) netErrors.push({ status: r.status, url: r.url.slice(0, 200) });
    }
    if (e.method === 'Network.loadingFailed' && !e.params.canceled) {
      failed.push({ url: (e.params.requestId || '') + ' ' + (e.params.errorText || '') });
    }
  }
  return { consoleErrors, netErrors, failed };
}

export function makeReporter(outJson) {
  const results = [];
  const check = (id, name, ok, detail = '') => {
    results.push({ id, name, ok: ok === true, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'} [${id}] ${name}${detail ? ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
  };
  const save = () => { fs.writeFileSync(outJson, JSON.stringify(results, null, 2)); return results; };
  return { results, check, save };
}
