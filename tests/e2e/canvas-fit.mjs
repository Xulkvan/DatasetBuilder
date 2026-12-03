/**
 * V16.1.0 canvas auto-fit e2e over the Chrome DevTools Protocol — no new
 * dependency.
 *
 * The annotation photo must fit the space left by the toolbar, the sidebar/rail,
 * the inspector and the hints row: `#canvasHost` never scrolls, the card stays
 * inside it, the viewport is `crop × AppState.fit` and the badge reads 100%.
 * Nothing sits behind the inspector: below 1100px it is a fixed drawer over
 * the content column, so the card and the hints row must end before it.
 *
 * Timing: the refit is rAF-coalesced and this automation tab runs
 * requestAnimationFrame at roughly 2 Hz, so a fixed sleep can land mid-refit and
 * measure the previous layout. Every measurement goes through `measureSettled`:
 * it reads the geometry after two real frames and accepts it only once three
 * consecutive reads agree — no scrollbars, the card inside the host, the
 * viewport equal to `crop × fit`, and `#canvasHost` the same width twice in a
 * row, so an inspector open/close transition has finished. Bounded by
 * E2E_SETTLE_TIMEOUT_MS (10 s) so a broken layout fails instead of waiting.
 *
 * Prerequisites:
 *   - Chrome with `--remote-debugging-port=9222` (scripts/chrome-debug.ps1)
 *   - an isolated instance: `E2E_URL=http://127.0.0.1:8010/`
 *
 * The run only reads layout, but it still refuses any URL other than the
 * isolated 8010 instance unless `E2E_ALLOW_WRITES=1` is set explicitly, exactly
 * like drag-trash.mjs.
 *
 * Run: npm run test:e2e:fit
 */
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.E2E_URL || 'http://127.0.0.1:8010/';

if (!/^http:\/\/127\.0\.0\.1:8010\//.test(APP) && process.env.E2E_ALLOW_WRITES !== '1') {
  console.error('refusing to run against ' + APP + '; set E2E_ALLOW_WRITES=1 if that instance is disposable');
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CALL_TIMEOUT_MS = Number(process.env.E2E_CALL_TIMEOUT_MS || 20000);
const SETTLE_TIMEOUT_MS = Number(process.env.E2E_SETTLE_TIMEOUT_MS || 10000);
const SETTLE_INTERVAL_MS = 100;

async function fetchJson(url, init = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  return response.json();
}

async function connectPage(url) {
  const created = await fetchJson(CDP + '/json/new?' + encodeURIComponent(url), { method: 'PUT' });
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
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const send = (method, params = {}, ms = CALL_TIMEOUT_MS) => new Promise((resolve, reject) => {
    const mid = ++id;
    const timer = setTimeout(() => {
      pending.delete(mid);
      reject(new Error('CDP ' + method + ' did not answer in ' + ms + 'ms'));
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
      await fetch(CDP + '/json/close/' + created.id, { signal: AbortSignal.timeout(5000) });
    } catch (error) { /* target already gone */ }
  };
  return { send, evaluate, close };
}

async function waitFor(page, expression, timeout = 8000, label = expression) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await page.evaluate(expression)) return;
    await sleep(50);
  }
  throw new Error('timeout waiting for: ' + label);
}

async function openPage(width, height) {
  const page = await connectPage(APP);
  await page.send('Page.enable');
  // A hidden tab does not run requestAnimationFrame, and the refit is rAF-
  // coalesced; bring the page to the front so the layout is measured live.
  await page.send('Page.bringToFront');
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  // Deterministic: the first-run tour dims the page and its tooltip can sit
  // over the canvas; the hints footer must be visible so `hintVisible` is not
  // a user setting. The debug profile is persistent, so both are forced on
  // every navigation.
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try{localStorage.setItem('pdb_tour_done','1');localStorage.setItem('pdb_hide_hints','0')}catch(e){}",
  });
  await page.send('Page.reload');
  await waitFor(page, "document.readyState === 'complete'", 15000, 'page load');
  await waitFor(page, "document.querySelectorAll('.img-row[data-image-id]').length > 0", 20000, 'image rows');
  await page.evaluate("document.querySelector('.img-row[data-image-id]').click()");
  await waitFor(page, "(() => { const i = document.getElementById('image'); return i && i.complete && i.naturalWidth > 0; })()", 8000, 'image selected');
  return page;
}

// Read the layout after two real animation frames, so a refit scheduled by the
// ResizeObserver has already run. Called through `evaluate` with awaitPromise.
const MEASURE = [
  '(async () => {',
  '  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))));',
  '  const h = document.getElementById("canvasHost");',
  '  const c = document.getElementById("canvasCard");',
  '  const hint = document.getElementById("hintBlock");',
  '  const hr = h.getBoundingClientRect();',
  '  const cr = c.getBoundingClientRect();',
  '  const hintRect = hint.getBoundingClientRect();',
  '  const insp = document.getElementById("inspector");',
  '  const ir = insp.getBoundingClientRect();',
  '  // A fixed drawer reports offsetParent === null even when it is on screen,',
  '  // so visibility is judged by display and a non-zero rect.',
  '  const inspDisplay = getComputedStyle(insp).display;',
  '  const inspShown = inspDisplay !== "none" && ir.width > 0 && ir.height > 0;',
  '  // Below 1100px the inspector is a fixed drawer over the content column:',
  '  // a zero scrollbar still passes while the card or the hints sit under it.',
  '  const occluded = inspShown && (cr.right > ir.left + 0.5 || hintRect.right > ir.left + 0.5);',
  '  const vp = document.getElementById("canvasViewport").getBoundingClientRect();',
  '  const fit = window.AppState.fit;',
  '  const crop = window.AppState.crop;',
  '  const ox = h.scrollWidth - h.clientWidth;',
  '  const oy = h.scrollHeight - h.clientHeight;',
  '  const inside = cr.left >= hr.left - 0.5 && cr.top >= hr.top - 0.5',
  '    && cr.right <= hr.right + 0.5 && cr.bottom <= hr.bottom + 0.5;',
  '  return {',
  '    ox, oy, fit, inside, occluded, inspShown,',
  '    overlay: document.documentElement.dataset.inspectorOverlay,',
  '    inspDisplay, inspLeft: Math.round(ir.left), inspWidth: Math.round(ir.width),',
  '    hostWidth: h.clientWidth,',
  '    badge: document.getElementById("zoomBadge").textContent,',
  '    widthMatches: Math.abs(vp.width - crop.width * fit) < 1,',
  '    heightMatches: Math.abs(vp.height - crop.height * fit) < 1,',
  '    hintOutside: !!hint && !h.contains(hint),',
  '    hintVisible: !!hint && hint.getBoundingClientRect().height > 0,',
  '    host: h.clientWidth + "x" + h.clientHeight,',
  '    card: Math.round(cr.width) + "x" + Math.round(cr.height),',
  '    viewport: Math.round(vp.width) + "x" + Math.round(vp.height),',
  '  };',
  '})()',
].join('\n');

function settledState(m) {
  return m.ox === 0 && m.oy === 0 && m.inside && m.fit > 0
    && m.widthMatches && m.heightMatches;
}

/**
 * Measure, but only in a state that has stopped moving: three consecutive reads
 * that agree (no scrollbars, card inside, viewport = crop × fit) with the host
 * width unchanged between the last two. Two frames per read, bounded by
 * SETTLE_TIMEOUT_MS — a layout that never settles fails instead of passing.
 */
async function measureSettled(page, label) {
  const started = Date.now();
  let previous = null;
  let sample = null;
  let stable = 0;
  while (Date.now() - started < SETTLE_TIMEOUT_MS) {
    sample = await page.evaluate(MEASURE);
    if (settledState(sample) && previous && previous.hostWidth === sample.hostWidth) {
      stable += 1;
      if (stable >= 2) return sample;
    } else {
      stable = 0;
    }
    previous = sample;
    await sleep(SETTLE_INTERVAL_MS);
  }
  const last = sample && {
    scroll: sample.ox + 'x' + sample.oy,
    host: sample.host,
    card: sample.card,
    viewport: sample.viewport,
    fit: sample.fit,
    inside: sample.inside,
    widthMatches: sample.widthMatches,
    heightMatches: sample.heightMatches,
  };
  throw new Error('layout did not settle within ' + SETTLE_TIMEOUT_MS + 'ms: ' + label
    + '  last=' + JSON.stringify(last));
}

const SIZES = [[1280, 800], [1440, 900], [1920, 1080], [1024, 700]];
const STATES = ['closed', 'open'];

const results = [];
for (const [width, height] of SIZES) {
  let page = null;
  try {
    page = await openPage(width, height);
    for (const state of STATES) {
      const expanded = await page.evaluate(
        "document.getElementById('inspectorToggleBtn')?.getAttribute('aria-expanded')");
      if ((state === 'open') !== (expanded === 'true')) {
        await page.evaluate("document.getElementById('inspectorToggleBtn').click()");
        await waitFor(page,
          "document.getElementById('inspectorToggleBtn')?.getAttribute('aria-expanded') === '" + String(state === 'open') + "'",
          5000, 'inspector toggle -> ' + state);
      }
      const m = await measureSettled(page, width + 'x' + height + ' ' + state);
      // Below 1100px the inspector is a fixed drawer over the content column;
      // assert that the "open" state really is that drawer, otherwise the
      // occlusion guard above would be vacuous.
      const drawerExpected = state === 'open' && width < 1100;
      const drawerOk = !drawerExpected || (m.overlay === '1' && m.inspShown
        && m.inspLeft >= 0 && m.inspLeft < width);
      const ok = m.ox === 0 && m.oy === 0 && m.inside && !m.occluded && m.badge === '100%'
        && m.widthMatches && m.heightMatches && m.fit > 0 && m.hintOutside && m.hintVisible
        && m.inspShown === (state === 'open') && drawerOk;
      results.push({ ok, label: width + 'x' + height + ' ' + state, m });
      if (!drawerOk) {
        console.log('FAIL  drawer did not open as an overlay at ' + width + 'x' + height
          + ': overlay=' + m.overlay + ' inspShown=' + m.inspShown + ' inspDisplay=' + m.inspDisplay
          + ' inspLeft=' + m.inspLeft + ' inspWidth=' + m.inspWidth + ' viewportWidth=' + width);
      }
      if (m.inspShown !== (state === 'open')) {
        console.log('FAIL  inspector state mismatch at ' + width + 'x' + height
          + ': expected ' + state + ', inspShown=' + m.inspShown + ' inspDisplay=' + m.inspDisplay);
      }
      console.log((ok ? 'PASS' : 'FAIL') + '  ' + width + 'x' + height + ' inspector ' + state
        + '  scroll=' + m.ox + 'x' + m.oy + ' host=' + m.host + ' card=' + m.card
        + ' viewport=' + m.viewport + ' fit=' + Number(m.fit).toFixed(4)
        + ' badge=' + m.badge + ' inside=' + m.inside + ' occluded=' + m.occluded
        + ' inspShown=' + m.inspShown + ' overlay=' + m.overlay
        + ' widthMatches=' + m.widthMatches + ' heightMatches=' + m.heightMatches
        + ' hint=' + (m.hintOutside && m.hintVisible));
      if (!ok) {
        await page.close();
        page = null;
        break;
      }
    }
  } catch (error) {
    results.push({ ok: false, label: width + 'x' + height, m: { error: error.message } });
    console.log('FAIL  ' + width + 'x' + height + '  ERROR ' + error.message);
  } finally {
    if (page) await page.close();
  }
  if (results.some((result) => !result.ok)) break;
}

const failed = results.filter((result) => !result.ok);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' combinations passed');
process.exit(failed.length ? 1 : 0);
