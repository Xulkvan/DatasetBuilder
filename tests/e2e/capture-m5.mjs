/**
 * M5 evidence capture — the cells the first pass was missing.
 *
 * The M5 report claimed a 1280/1440/1920 × light/dark matrix, but the folder
 * held no main view at 1920 dark and no EN view below 1440. This script fills
 * exactly the missing cells instead of re-shooting the whole set:
 *
 *   main    RU dark 1920; EN light 1280/1920, EN dark 1280/1440/1920
 *   palette RU light/dark 1920; EN light/dark 1280/1440/1920
 *
 * Prerequisites: Chrome on 9222, isolated app on 8010 (501 images). Run:
 *   node tests/e2e/capture-m5.mjs
 *
 * It never overwrites an existing file and refuses any URL but 8010.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.E2E_URL || 'http://127.0.0.1:8010/';
const OUT = process.env.M5_OUT
  || join(dirname(fileURLToPath(import.meta.url)), '../../docs/design/baseline/2026-11-23-m5');

if (!/^http:\/\/127\.0\.0\.1:8010\//.test(APP)) {
  console.error(`refusing to capture ${APP}; point E2E_URL at the isolated instance`);
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    const timer = setTimeout(() => reject(new Error(`CDP ${method} timed out`)), 20000);
    pending.set(mid, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  return { send, evaluate, targetId: created.id, close: () => ws.close() };
}

async function waitFor(page, expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.evaluate(expression)) return;
    await sleep(50);
  }
  throw new Error(`timeout: ${expression}`);
}

async function shot(page, name) {
  if (existsSync(join(OUT, name))) {
    console.log(`${name} exists, skipped`);
    return;
  }
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(join(OUT, name), Buffer.from(data, 'base64'));
  console.log(`${name} written`);
}

async function setViewport(page, width, height) {
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  await page.evaluate("window.dispatchEvent(new Event('resize'))");
  await sleep(300);
}

async function setTheme(page, theme) {
  await page.evaluate(`window.setThemeMode?.(${JSON.stringify(theme)})`);
  await sleep(200);
}

async function setLang(page, lang) {
  await page.evaluate(`window.setLang(${JSON.stringify(lang)})`);
  await sleep(350);
}

const page = await connectPage();
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Page.bringToFront');
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
});
await page.send('Page.reload');
await waitFor(page, "document.readyState === 'complete'", 15000);
await waitFor(page, "document.querySelectorAll('.img-row[data-image-id]').length > 0", 20000);
await waitFor(page, "!document.querySelector('.tour-overlay.active')", 8000);
await sleep(500);

// Same state as the first pass: image 1 selected, canvas 640×640.
await page.evaluate("document.querySelector('.img-row[data-image-id]').click()");
await sleep(700);

const mainCells = [
  { lang: 'en', theme: 'light', width: 1280, height: 1024, name: 'main-en-light-1280.png' },
  { lang: 'ru', theme: 'dark', width: 1920, height: 1080, name: 'main-dark-1920.png' },
  { lang: 'en', theme: 'dark', width: 1280, height: 1024, name: 'main-en-dark-1280.png' },
  { lang: 'en', theme: 'dark', width: 1440, height: 1024, name: 'main-en-dark-1440.png' },
  { lang: 'en', theme: 'light', width: 1920, height: 1080, name: 'main-en-light-1920.png' },
  { lang: 'en', theme: 'dark', width: 1920, height: 1080, name: 'main-en-dark-1920.png' },
];

for (const cell of mainCells) {
  await setViewport(page, cell.width, cell.height);
  await setLang(page, cell.lang);
  await setTheme(page, cell.theme);
  await shot(page, cell.name);
}

const paletteCells = [
  { lang: 'ru', theme: 'light', width: 1920, height: 1080, name: 'palette-light-1920.png' },
  { lang: 'ru', theme: 'dark', width: 1920, height: 1080, name: 'palette-dark-1920.png' },
  { lang: 'en', theme: 'light', width: 1280, height: 1024, name: 'palette-en-light-1280.png' },
  { lang: 'en', theme: 'dark', width: 1280, height: 1024, name: 'palette-en-dark-1280.png' },
  { lang: 'en', theme: 'light', width: 1440, height: 1024, name: 'palette-en-light-1440.png' },
  { lang: 'en', theme: 'dark', width: 1440, height: 1024, name: 'palette-en-dark-1440.png' },
  { lang: 'en', theme: 'light', width: 1920, height: 1080, name: 'palette-en-light-1920.png' },
  { lang: 'en', theme: 'dark', width: 1920, height: 1080, name: 'palette-en-dark-1920.png' },
];

for (const cell of paletteCells) {
  await setViewport(page, cell.width, cell.height);
  await setLang(page, cell.lang);
  await setTheme(page, cell.theme);
  await page.evaluate('window.openCommandPalette()');
  await waitFor(page, "!!document.querySelector('.command-palette')", 5000);
  await sleep(250);
  const size = await page.evaluate(`(() => {
    const r = document.querySelector('.command-palette').getBoundingClientRect();
    return { width: Math.round(r.width), height: Math.round(r.height) };
  })()`);
  console.log(`${cell.name} palette ${size.width}x${size.height}`);
  await shot(page, cell.name);
  await page.evaluate('window.closeCommandPalette()');
  await sleep(250);
}

await page.evaluate("window.setLang('ru'); window.setThemeMode?.('light')");
await page.close();
try { await fetch(`${CDP}/json/close/${page.targetId}`); } catch (error) { /* gone */ }
console.log(`\nwrote missing cells into ${OUT}`);
