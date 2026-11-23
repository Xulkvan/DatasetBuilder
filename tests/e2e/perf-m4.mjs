/**
 * M4 performance evidence — same method as the 2026-11-22 baseline:
 * untraced, `scrollTop` stepped once per frame, 240 frames, 1280x1024,
 * the isolated 501-row instance, second pass after warm-ups.
 *
 * Also reports the same-session idle rAF cadence. A p95 that cannot go below
 * the idle floor is an environment floor, not a regression: compare the number
 * to the idle line printed next to it.
 *
 * Run: node tests/e2e/perf-m4.mjs
 */
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.E2E_URL || 'http://127.0.0.1:8010/';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect() {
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
  return { send, evaluate, created };
}

function stats(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return { p50: NaN, p95: NaN, max: NaN, over33: 0, n: 0 };
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  return {
    p50: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1],
    over33: sorted.filter((value) => value > 33.4).length,
    n: sorted.length,
  };
}

const page = await connect();
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Page.bringToFront');
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
});
await page.send('Emulation.setDeviceMetricsOverride', {
  width: 1280, height: 1024, deviceScaleFactor: 1, mobile: false,
});
await page.send('Page.reload');
const waitFor = async (expression, timeout = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.evaluate(expression)) return;
    await sleep(60);
  }
  throw new Error(`timeout: ${expression}`);
};
await waitFor("document.readyState === 'complete'");
await waitFor("document.querySelectorAll('.img-row[data-image-id]').length > 0");
await waitFor("!document.querySelector('.tour-overlay.active')");
await sleep(700);

const sampleIdle = (frames = 120) => page.evaluate(`new Promise((resolve) => {
  const values = []; let last = performance.now(); let i = 0;
  function step(now) {
    values.push(now - last); last = now;
    if (++i < ${frames}) requestAnimationFrame(step); else resolve(values.slice(1));
  }
  requestAnimationFrame(step);
})`);

const sampleScroll = (frames = 240) => page.evaluate(`new Promise((resolve) => {
  const el = document.querySelector('.sidebar-body');
  const max = Math.max(0, el.scrollHeight - el.clientHeight);
  el.scrollTop = 0;
  const values = []; let last = performance.now(); let i = 0;
  function step(now) {
    values.push(now - last); last = now;
    el.scrollTop = max * (i / ${frames});
    if (++i <= ${frames}) requestAnimationFrame(step); else resolve(values.slice(1));
  }
  requestAnimationFrame(step);
})`);

// Two warm-ups, then three measured passes (one stall in a pass is a Windows
// scheduling event, not a path cost: show each pass instead of hiding it).
await sampleScroll();
await sampleScroll();
const idle = stats(await sampleIdle());
console.log(`idle     p50 ${idle.p50.toFixed(1)}  p95 ${idle.p95.toFixed(1)}  max ${idle.max.toFixed(1)}  n=${idle.n}`);
for (let pass = 1; pass <= 3; pass++) {
  const scroll = stats(await sampleScroll());
  console.log(`scroll #${pass} p50 ${scroll.p50.toFixed(1)}  p95 ${scroll.p95.toFixed(1)}  max ${scroll.max.toFixed(1)}  >33.4 ${scroll.over33}  n=${scroll.n}`);
}

// 4x CPU: idle + a full drag that is cancelled with Escape (no delete).
await page.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await sleep(700);

const geometry = () => page.evaluate(`(() => {
  const row = document.querySelector('.img-row[data-image-id]');
  const bin = document.getElementById('trashToggleBtn').getBoundingClientRect();
  const r = row.getBoundingClientRect();
  return {
    from: { x: r.left + 100, y: r.top + 16 },
    bin: { cx: bin.left + bin.width / 2, cy: bin.top + bin.height / 2 },
  };
})()`);

const mouse = (type, x, y, buttons) => page.send('Input.dispatchMouseEvent', {
  type, x, y, button: 'left', buttons, clickCount: 1,
});

async function dragOnce() {
  const g = await geometry();
  await mouse('mousePressed', g.from.x, g.from.y, 1);
  for (let i = 1; i <= 12; i++) {
    await mouse('mouseMoved',
      g.from.x + ((g.bin.cx - g.from.x) * i) / 12,
      g.from.y + ((g.bin.cy - g.from.y) * i) / 12, 1);
    await sleep(16);
  }
  await sleep(600);
  await mouse('mouseMoved', 900, 500, 1);
  await sleep(300);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(400);
}

// Warm-up pays the ghost thumbnail decode and the first style/paint of the
// drag surface; the gate is the warm drag, as in the 2026-11-22 method.
await dragOnce();
await dragOnce();
const idle4 = stats(await sampleIdle());
console.log(`idle 4x  p50 ${idle4.p50.toFixed(1)}  p95 ${idle4.p95.toFixed(1)}  max ${idle4.max.toFixed(1)}`);

await page.evaluate(`(() => {
  window.__dragFrames = [];
  window.__dragOn = true;
  let last = performance.now();
  const step = (now) => {
    window.__dragFrames.push(now - last); last = now;
    if (window.__dragOn) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})()`);
await dragOnce();
await page.evaluate('window.__dragOn = false');
const drag = stats(await page.evaluate('window.__dragFrames.slice(1)'));
console.log(`drag 4x  p50 ${drag.p50.toFixed(1)}  p95 ${drag.p95.toFixed(1)}  max ${drag.max.toFixed(1)}  >33.4 ${drag.over33}  n=${drag.n}`);

await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
await fetch(`${CDP}/json/close/${page.created.id}`).catch(() => {});
process.exit(0);
