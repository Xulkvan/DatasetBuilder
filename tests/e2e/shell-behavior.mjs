/**
 * Shell behaviour e2e over the Chrome DevTools Protocol — no new dependency.
 *
 * Covers the three gaps the static shell contract cannot see (Phase 6 P2-10):
 *   1. a breakpoint resize never writes the stored shell mode or width;
 *   2. a stored EN locale sets <html lang> on boot, not only on a live switch;
 *   3. Escape during a rail drag cancels the gesture and keeps the panel open.
 *
 * Prerequisites:
 *   - Chrome with `--remote-debugging-port=9222` (scripts/chrome-debug.ps1)
 *   - an isolated instance: `E2E_URL=http://127.0.0.1:8010/`
 *
 * Run: npm run test:e2e:shell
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

async function setWidth(page, width, height = 800) {
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  await sleep(400);
}

async function reload(page) {
  await page.send('Page.reload');
  await waitFor(page, "document.readyState === 'complete'", 15000, 'page load');
  await waitFor(page, "document.querySelectorAll('.img-row[data-image-id]').length > 0", 20000, 'image rows');
  await sleep(300);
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

  // Instrument storage before any app code runs and suppress the first-run tour.
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      (() => {
        try {
          const original = Storage.prototype.setItem;
          window.__storageWrites = [];
          Storage.prototype.setItem = function (key, value) {
            window.__storageWrites.push(String(key));
            return original.call(this, key, value);
          };
        } catch (e) { window.__storageWrites = []; }
        try { localStorage.setItem('pdb_tour_done', '1'); } catch (e) {}
        window.__firstFrame = null;
        requestAnimationFrame(() => {
          const workspace = document.querySelector('.c-workspace');
          if (!workspace) return;
          window.__firstFrame = {
            grid: getComputedStyle(workspace).gridTemplateColumns,
            mode: document.documentElement.dataset.shellMode,
          };
        });
      })();
    `,
  });

  try {
    await setWidth(page, 1280, 1024);
    await reload(page);

    // 1. Breakpoint resizes must not persist a mode or width.
    await page.evaluate('window.__storageWrites = []');
    for (const width of [1100, 1279, 1440, 1279, 1024]) {
      await setWidth(page, width);
    }
    const writes = await page.evaluate('window.__storageWrites');
    const persisted = writes.filter((key) => key === 'pdb_shell_mode' || key === 'pdb_inspector_width');
    check('resize does not write pdb_shell_mode / pdb_inspector_width', persisted.length === 0,
      `writes=${JSON.stringify(persisted)}`);

    // 2. A stored EN locale must advertise itself on boot.
    await page.evaluate("localStorage.setItem('pdb_lang', 'en')");
    await reload(page);
    const lang = await page.evaluate('document.documentElement.lang');
    check('stored EN locale sets <html lang> on boot', lang === 'en', `lang=${lang}`);
    await page.evaluate("localStorage.setItem('pdb_lang', 'ru')");

    // 3. Escape during a rail drag cancels the gesture, keeps the panel open.
    await setWidth(page, 1024, 768);
    await reload(page);
    await page.evaluate("document.querySelector('[data-rail-target=\"images\"]').click()");
    await waitFor(page, "document.documentElement.dataset.railPanel === 'images'", 5000, 'images panel');
    await sleep(300);
    const badgeBefore = await page.evaluate("document.getElementById('trashToggleBtn').getAttribute('aria-label')");
    const rect = await page.evaluate(`(() => {
      // drag-trash.js installs its pointerdown on #imageListInner; the sidebar
      // panel is a different list. Pick a point outside the panel (x > 340) so
      // the press reaches the row instead of the floating panel.
      const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
        .filter((row) => row.offsetParent !== null && !row.classList.contains('row-leaving'));
      const row = rows[0];
      const box = row.getBoundingClientRect();
      const x = Math.min(box.left + box.width * 0.6, window.innerWidth - 40);
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, hit: hit ? hit.className : null };
    })()`);

    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', buttons: 1, clickCount: 1 });
    for (const dx of [4, 8, 14]) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + dx, y: rect.y + 2, button: 'left', buttons: 1 });
      await sleep(40);
    }
    const dragging = await page.evaluate("document.body.classList.contains('is-dragging')");
    check('a 14px move starts the rail drag', dragging === true,
      `is-dragging=${dragging}, hit=${rect.hit}`);

    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(200);
    const afterEsc = await page.evaluate(`({
      panel: document.documentElement.dataset.railPanel,
      dragging: document.body.classList.contains('is-dragging'),
      ghost: !!document.querySelector('.c-drag-ghost'),
    })`);
    check('Escape cancels the drag and keeps the Images panel', afterEsc.panel === 'images'
      && afterEsc.dragging === false && afterEsc.ghost === false, JSON.stringify(afterEsc));

    const postsBefore = page.events.filter((event) => event.method === 'Network.requestWillBeSent'
      && event.params.request.url.includes('batch_delete')).length;
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + 14, y: rect.y + 2, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(400);
    const postsAfter = page.events.filter((event) => event.method === 'Network.requestWillBeSent'
      && event.params.request.url.includes('batch_delete')).length;
    const badgeAfter = await page.evaluate("document.getElementById('trashToggleBtn').getAttribute('aria-label')");
    check('releasing after Escape deletes nothing', postsAfter === postsBefore && badgeAfter === badgeBefore,
      `posts ${postsBefore}->${postsAfter}, badge ${badgeBefore}->${badgeAfter}`);

    // 4. The first frame below 1100 must already be the rail (CSS fallback).
    const firstFrame = await page.evaluate('window.__firstFrame');
    check('the first frame below 1100 is the rail',
      !!firstFrame && /^0px 52px/.test(firstFrame.grid), JSON.stringify(firstFrame));

    // 5. A dialog opened from the rail home panel loses its trigger when the
    //    panel closes; focus must land on the workspace, not <body>.
    await page.evaluate("document.querySelector('[data-rail-target=\"home\"]').click()");
    await sleep(300);
    await page.evaluate("document.getElementById('settingsBtn').click()");
    await waitFor(page, "document.getElementById('settingsModal').classList.contains('open')", 10000, 'settings open');
    await sleep(200);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(300);
    const hiddenTriggerFocus = await page.evaluate('document.activeElement.id');
    check('a hidden dialog trigger falls back to the workspace',
      hiddenTriggerFocus === 'mainContent', `activeElement=${hiddenTriggerFocus}`);

    // 6. A visible trigger still gets focus back (no regression in the fallback).
    await setWidth(page, 1280, 900);
    await reload(page);
    await page.evaluate("(() => { const btn = document.getElementById('settingsBtn'); btn.focus(); btn.click(); })()");
    await waitFor(page, "document.getElementById('settingsModal').classList.contains('open')", 10000, 'settings open');
    await sleep(200);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(300);
    const visibleTriggerFocus = await page.evaluate('document.activeElement.id');
    check('a visible dialog trigger keeps focus', visibleTriggerFocus === 'settingsBtn',
      `activeElement=${visibleTriggerFocus}`);

    // 7. An active toggle row inside More paints the accent colour.
    await setWidth(page, 1024, 768);
    await reload(page);
    await page.evaluate("document.getElementById('toolbarMoreBtn').click()");
    await sleep(250);
    await page.evaluate("document.getElementById('focusModeBtn').setAttribute('aria-checked', 'true')");
    await sleep(250); // let any colour transition settle before reading
    const tint = await page.evaluate(`(() => {
      const row = document.getElementById('focusModeBtn');
      const probe = document.createElement('span');
      probe.style.color = 'var(--accent)';
      document.body.appendChild(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      const color = getComputedStyle(row).color;
      row.removeAttribute('aria-checked');
      return { color, accent };
    })()`);
    check('an active More row uses the accent colour', tint.color === tint.accent,
      JSON.stringify(tint));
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
