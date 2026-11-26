/**
 * W6 drag-to-trash e2e over the Chrome DevTools Protocol — no new dependency.
 *
 * Why CDP and not Playwright: AGENTS §7 forbids adding a dependency without the
 * owner, and this repo has none. The protocol is the same one Playwright drives,
 * so the drag is deterministic: real `Input.dispatchMouseEvent` /
 * `Input.dispatchTouchEvent`, not synthetic PointerEvent objects.
 *
 * Prerequisites:
 *   - Chrome with `--remote-debugging-port=9222` (scripts/chrome-debug.ps1)
 *   - an isolated instance: `E2E_URL=http://127.0.0.1:8010/`
 *
 * The run soft-deletes an image and restores it through the toast; it refuses
 * to touch any URL other than the isolated 8010 instance unless
 * `E2E_ALLOW_WRITES=1` is set explicitly.
 *
 * Run: npm run test:e2e
 */
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.E2E_URL || 'http://127.0.0.1:8010/';

if (!/^http:\/\/127\.0\.0\.1:8010\//.test(APP) && process.env.E2E_ALLOW_WRITES !== '1') {
  console.error(`refusing to run against ${APP}; set E2E_ALLOW_WRITES=1 if that instance is disposable`);
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A stalled CDP call used to hang the whole run: the touch scenario waited
// indefinitely on a throttled tab and the harness printed nothing. Every call
// now has a deadline, so a stall fails the scenario with the method name.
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
  return { send, evaluate, close, events, targetId: created.id };
}

async function waitFor(page, expression, timeout = 8000, label = expression) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await page.evaluate(expression)) return;
    await sleep(50);
  }
  throw new Error(`timeout waiting for: ${label}`);
}

async function openApp() {
  const page = await connectPage();
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Network.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 1024, deviceScaleFactor: 1, mobile: false,
  });
  // Deterministic: the first-run tour dims the page and its tooltip can sit
  // over the bin. Suppress it before the app boots, then reload into that state.
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
  });
  await page.send('Page.reload');
  await waitFor(page, "document.readyState === 'complete'", 15000, 'page load');
  await waitFor(page, "document.querySelectorAll('.img-row[data-image-id]').length > 0", 20000, 'image rows');
  await sleep(300);
  return page;
}

function count(page, needle) {
  return page.events.filter(
    (event) => event.method === 'Network.requestWillBeSent'
      && event.params.request.url.includes(needle)
      && event.params.request.method === 'POST',
  ).length;
}

/**
 * Pick the start point. `rowBody` starts on the row thumbnail instead of the
 * generic 120px point. Touch has no hover, so the row actions are always
 * visible (`@media (hover: none)`); at the 248px shell sidebar the action
 * cluster starts ~97px into the 197px row. The old 120px point landed on the
 * rename button, and drag-trash correctly ignores presses on buttons, so the
 * touch scenario never started a drag (Phase 7 audit P7-01). The thumbnail is
 * part of the row, not an interactive control.
 */
async function geometry(page, rowBody = false) {
  return page.evaluate(`(() => {
    const row = document.querySelector('.img-row[data-image-id]');
    const bin = document.getElementById('trashToggleBtn');
    const r = row.getBoundingClientRect();
    const b = bin.getBoundingClientRect();
    const thumb = row.querySelector('.img-thumb');
    const t = thumb ? thumb.getBoundingClientRect() : null;
    const from = ${rowBody} && t
      ? { x: t.left + t.width / 2, y: t.top + t.height / 2 }
      : { x: r.left + Math.min(120, r.width / 2), y: r.top + Math.min(16, r.height / 2) };
    return {
      from,
      bin: { left: b.left, top: b.top, width: b.width, height: b.height,
             cx: b.left + b.width / 2, cy: b.top + b.height / 2 },
    };
  })()`);
}

async function mousePress(page, point) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1,
  });
}

async function mouseMove(page, from, to, steps = 10) {
  for (let i = 1; i <= steps; i++) {
    await page.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: from.x + ((to.x - from.x) * i) / steps,
      y: from.y + ((to.y - from.y) * i) / steps,
      button: 'left',
      buttons: 1,
    });
    await sleep(16);
  }
}

async function mouseRelease(page, point) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1,
  });
}

async function mouseDrag(page, from, to, { steps = 10 } = {}) {
  await mousePress(page, from);
  await mouseMove(page, from, to, steps);
  await mouseRelease(page, to);
}

async function escape(page) {
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
  });
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
  });
}

async function waitForToast(page) {
  await waitFor(page, "!!document.querySelector('.c-toast__message')", 6000, 'toast');
}

async function undo(page) {
  const before = count(page, 'batch_restore');
  await waitFor(page, "!!document.querySelector('.c-toast__action')", 5000, 'toast undo');
  await page.evaluate("document.querySelector('.c-toast__action').click()");
  const started = Date.now();
  while (count(page, 'batch_restore') === before && Date.now() - started < 8000) await sleep(50);
  if (count(page, 'batch_restore') === before) throw new Error('undo did not issue batch_restore');
  await sleep(500);
}

const scenarios = [
  {
    name: 'P1-1 magnet ring is a drop zone',
    async run(page) {
      const g = await geometry(page);
      const target = { x: g.bin.cx + 20, y: g.bin.cy }; // inside 24px, outside the 28px button
      const before = count(page, 'batch_delete');
      await mousePress(page, g.from);
      await mouseMove(page, g.from, target);
      await sleep(150);
      const armed = await page.evaluate("document.getElementById('trashToggleBtn').classList.contains('is-lid-open')");
      await mouseRelease(page, target);
      await waitForToast(page);
      const deleted = count(page, 'batch_delete') > before;
      if (deleted) await undo(page); else await escape(page);
      return { ok: armed && deleted, detail: `armed=${armed} delete=${deleted}` };
    },
  },
  {
    name: 'P1-3 one announcement channel',
    async run(page) {
      const g = await geometry(page);
      await mouseDrag(page, g.from, { x: g.bin.cx, y: g.bin.cy });
      await waitForToast(page);
      const result = await page.evaluate(`(() => ({
        toast: document.querySelector('.c-toast__message')?.textContent || '',
        live: document.querySelector('.c-live-region')?.textContent || '',
      }))()`);
      await undo(page);
      return {
        ok: !!result.toast && result.live !== result.toast,
        detail: `toast="${result.toast}" live="${result.live}"`,
      };
    },
  },
  {
    name: 'P1-4 reduced motion does not park the ghost',
    async run(page) {
      await page.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      const g = await geometry(page);
      const target = { x: g.bin.cx + 20, y: g.bin.cy };
      await mousePress(page, g.from);
      await mouseMove(page, g.from, target);
      await sleep(80);
      const first = await page.evaluate(`(() => {
        const r = document.querySelector('.c-drag-ghost').getBoundingClientRect();
        return { left: r.left, top: r.top };
      })()`);
      await sleep(350);
      const second = await page.evaluate(`(() => {
        const r = document.querySelector('.c-drag-ghost').getBoundingClientRect();
        return { left: r.left, top: r.top };
      })()`);
      await escape(page);
      await sleep(400);
      await page.send('Emulation.setEmulatedMedia', { features: [] });
      const travel = Math.hypot(second.left - first.left, second.top - first.top);
      return {
        ok: travel < 1.5,
        detail: `travel=${travel.toFixed(2)}px first=(${first.left.toFixed(1)},${first.top.toFixed(1)}) second=(${second.left.toFixed(1)},${second.top.toFixed(1)})`,
      };
    },
  },
  {
    name: 'P1-6 the badge does not cover the lid',
    async run(page) {
      const g = await geometry(page);
      await mousePress(page, g.from);
      await mouseMove(page, g.from, { x: g.bin.cx, y: g.bin.cy });
      await sleep(150);
      const rects = await page.evaluate(`(() => {
        const lid = document.querySelector('#trashToggleBtn .c-trash-target__lid').getBoundingClientRect();
        const badge = document.getElementById('trashBadge').getBoundingClientRect();
        const overlap = !(lid.right <= badge.left || lid.left >= badge.right
          || lid.bottom <= badge.top || lid.top >= badge.bottom);
        return { lid: {l:lid.left,t:lid.top,r:lid.right,b:lid.bottom},
                 badge: {l:badge.left,t:badge.top,r:badge.right,b:badge.bottom}, overlap };
      })()`);
      await escape(page);
      await sleep(350);
      return {
        ok: !rects.overlap,
        detail: `overlap=${rects.overlap} lid=${JSON.stringify(rects.lid)} badge=${JSON.stringify(rects.badge)}`,
      };
    },
  },
  {
    name: 'P2 the parked ghost clears the bin badge',
    async run(page) {
      const g = await geometry(page);
      await mousePress(page, g.from);
      await mouseMove(page, g.from, { x: g.bin.cx, y: g.bin.cy });
      await sleep(450);
      const rects = await page.evaluate(`(() => {
        const ghost = document.querySelector('.c-drag-ghost').getBoundingClientRect();
        const badge = document.getElementById('trashBadge').getBoundingClientRect();
        const overlap = !(ghost.right <= badge.left || ghost.left >= badge.right
          || ghost.bottom <= badge.top || ghost.top >= badge.bottom);
        return { ghost: {l:ghost.left,t:ghost.top,r:ghost.right,b:ghost.bottom},
                 badge: {l:badge.left,t:badge.top,r:badge.right,b:badge.bottom}, overlap };
      })()`);
      await escape(page);
      await sleep(350);
      return {
        ok: !rects.overlap,
        detail: `overlap=${rects.overlap} ghost=${JSON.stringify(rects.ghost)} badge=${JSON.stringify(rects.badge)}`,
      };
    },
  },
  {
    name: 'P2 the dragged row keeps its actions hidden (slow drag)',
    async run(page) {
      // 4px steps: the browser's own HTML5 drag starts at ~5px, so this is the
      // path that used to lose the pointer stream before startDrag() ran.
      const g = await geometry(page);
      await mousePress(page, g.from);
      for (let i = 1; i <= 10; i++) {
        await page.send('Input.dispatchMouseEvent', {
          type: 'mouseMoved', x: g.from.x + (40 * i) / 10, y: g.from.y,
          button: 'left', buttons: 1,
        });
        await sleep(16);
      }
      const r = await page.evaluate(`(() => {
        const ghost = !!document.querySelector('.c-drag-ghost');
        const row = document.querySelector('.img-row.is-dragging-source');
        if (!row) return { row: false, ghost };
        const a = row.querySelector('.img-action');
        const cs = a ? getComputedStyle(a) : null;
        return { row: true, ghost, width: cs && cs.width, opacity: cs && cs.opacity,
                 visibility: cs && cs.visibility };
      })()`);
      await escape(page);
      await sleep(300);
      return {
        ok: !!(r.row && r.ghost && r.width === '0px' && r.opacity === '0'
               && r.visibility === 'hidden'),
        detail: JSON.stringify(r),
      };
    },
  },
  {
    name: 'P1-7 the trash counter pulses once',
    async run(page) {
      await page.evaluate(`(() => {
        window.__pulseSeen = false;
        const badge = document.getElementById('trashBadge');
        const tick = () => {
          if (!window.__pulseSeen && badge.getAnimations({ subtree: false }).length) window.__pulseSeen = true;
          if (!window.__pulseSeen) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })()`);
      const g = await geometry(page);
      await mouseDrag(page, g.from, { x: g.bin.cx, y: g.bin.cy });
      await waitForToast(page);
      await sleep(300);
      const seen = await page.evaluate('window.__pulseSeen === true');
      await undo(page);
      return { ok: seen, detail: `badge animation seen=${seen}` };
    },
  },
  {
    name: 'P1-8 touch survives the 220ms hold',
    async run(page) {
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      await sleep(250);
      // Row body, not the 120px point: on touch the actions are always visible
      // and the old point lands on the rename button (P7-01).
      const g = await geometry(page, true);
      const target = { x: g.bin.cx, y: g.bin.cy };
      const before = count(page, 'batch_delete');
      await page.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: g.from.x, y: g.from.y, id: 1 }],
      });
      await sleep(320);
      const steps = 12;
      for (let i = 1; i <= steps; i++) {
        const x = g.from.x + ((target.x - g.from.x) * i) / steps;
        const y = g.from.y + ((target.y - g.from.y) * i) / steps;
        await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
        await sleep(20);
      }
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(900);
      const deleted = count(page, 'batch_delete') > before;
      if (deleted) await undo(page);
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      return { ok: deleted, detail: `touch delete=${deleted}` };
    },
  },
  {
    name: 'P1-9 the trash round-trip keeps the W5 crop',
    async run(page) {
      // Selecting before the round-trip is what arms the restore. Image 1 is a
      // 1920x1080 source, so W5 crops the 640px stage to a 640x360 viewport.
      await page.evaluate("document.querySelector('.img-row[data-image-id]').click()");
      await waitFor(page, "(() => { const i = document.getElementById('image'); return i && i.complete && i.naturalWidth > 0; })()", 8000, 'image before trash');
      await sleep(350);
      const viewport = "(() => { const r = document.getElementById('canvasViewport').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()";
      const before = await page.evaluate(viewport);

      await page.evaluate("document.getElementById('trashToggleBtn').click()");
      await waitFor(page, "document.getElementById('trashToggleBtn').getAttribute('aria-pressed') === 'true'", 5000, 'trash open');
      await page.evaluate("document.getElementById('trashToggleBtn').click()");
      await waitFor(page, "document.getElementById('trashToggleBtn').getAttribute('aria-pressed') === 'false'", 5000, 'trash closed');
      await waitFor(page, "!!document.querySelector('.img-row[data-image-id]')", 8000, 'main list back');
      await waitFor(page, "(() => { const i = document.getElementById('image'); return i && i.complete && i.naturalWidth > 0; })()", 8000, 'restored image');
      await sleep(500);

      const after = await page.evaluate(viewport);
      const selected = await page.evaluate("document.querySelector('.img-row.selected, .img-row.is-selected, .img-row.active')?.getAttribute('data-image-id') || null");
      const ok = before[0] === after[0] && before[1] === after[1]
        && after[0] === 640 && after[1] < 640 && selected !== null;
      return { ok, detail: `before=${before.join('x')} after=${after.join('x')} selected=${selected}` };
    },
  },
];

const results = [];
for (const scenario of scenarios) {
  let page = null;
  try {
    page = await openApp();
    const result = await scenario.run(page);
    results.push({ name: scenario.name, ...result });
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${scenario.name}  ${result.detail}`);
  } catch (error) {
    results.push({ name: scenario.name, ok: false, detail: `ERROR ${error.message}` });
    console.log(`FAIL  ${scenario.name}  ERROR ${error.message}`);
  } finally {
    if (page) await page.close();
  }
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} scenarios passed`);
process.exit(failed.length ? 1 : 0);
