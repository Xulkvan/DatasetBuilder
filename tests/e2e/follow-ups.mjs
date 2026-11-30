/**
 * S3 (W4 + W6 + W9) end-to-end checks over the Chrome DevTools Protocol — no
 * new dependency (AGENTS §10; the repo has no Playwright).
 *
 * Covered findings
 *   1. N1 / W4 — a press on the thumbnail starts the app drag instead of
 *      Chrome's native image drag; the ghost parks under the bin for a
 *      thumbnail press, a row-body press and a project-row press, and it keeps
 *      parking under the bin **after** the sidebar edge-scrolled inside the
 *      same drag (the bin lives inside the scrolling `.sidebar-body` since the
 *      pre-release W5.1 reversal).
 *   2. N3 / W6 — hovering the thumbnail shows the filename tooltip.
 *   3. N6 / W9 — one kebab replaces rename / reveal / delete; the menu opens
 *      with three items, is keyboard operable, closes on Escape and Tab, flips
 *      above the kebab at the bottom of the list, keeps the filename's width,
 *      and the row body still drags while the kebab does not.
 *   4. N4 / W7 — Enter confirms a rendered SAM preview and Escape discards it,
 *      instead of falling through to accept-and-next. The preview box is
 *      injected and the three handlers are stubbed: a real SAM predict needs
 *      the model, which is an owner-approved, manual check.
 *   5. N4 / W7 (extension) — the focus sits on the SAM toggle after a photo
 *      click (the canvas cancels `pointerdown`), so the key guard must hand
 *      Enter to the one router instead of letting the button's native click
 *      toggle SAM off; a dialog keeps its own Enter, Space keeps its native
 *      activation, and a repaint re-appends a pending preview **for the image on
 *      screen**. Switching the image drops that preview, so Enter cannot store
 *      the previous image's 640-space bbox as an annotation of the new photo.
 *      `/sam_predict` is answered inside the page, so no model runs and nothing
 *      is written. A predict still in flight when the image changes is aborted
 *      (recorded from the stub's `opts.signal`), the client posts `/sam_cancel`
 *      for the same `request_id`, and the late answer paints nothing on the new
 *      photo.
 *   6. N5 / W8 — a new box cannot be drawn into the letterbox band the display
 *      crop hides, while a draw inside the photo is unchanged.
 *
 * Prerequisites:
 *   - Chrome with `--remote-debugging-port=9222` (scripts/chrome-debug.ps1)
 *   - an isolated instance: `E2E_URL=http://127.0.0.1:8010/`
 *
 * The run trashes and restores images and opens/dismisses the rename and delete
 * dialogs, so the instance must be disposable: the guard below refuses
 * anything but the 8010 instance. It never deletes a project and never confirms
 * a project deletion (a project drop only reaches the confirm dialog, and the
 * drag is cancelled with Escape).
 *
 * Run: E2E_URL=http://127.0.0.1:8010/ node tests/e2e/follow-ups.mjs
 */
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.E2E_URL || 'http://127.0.0.1:8010/';

if (!/^http:\/\/127\.0\.0\.1:8010\//.test(APP) && process.env.E2E_ALLOW_WRITES !== '1') {
  console.error(`refusing to run against ${APP}; set E2E_ALLOW_WRITES=1 if that instance is disposable`);
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CALL_TIMEOUT_MS = Number(process.env.E2E_CALL_TIMEOUT_MS || 20000);
/** The park is `bin.left` / `bin.bottom + 16` (motion-spec §3.6). */
const PARK_GAP = 16;
/** Rendering clock measured by `ensureCompositing`: the park ease is per frame. */
let renderFps = 60;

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
    if (await page.evaluate(expression)) return true;
    await sleep(50);
  }
  throw new Error(`timeout waiting for: ${label}`);
}

/** A fresh tab at a fixed viewport, first-run tour suppressed before boot. */
async function openApp(width = 1440, height = 900) {
  const page = await connectPage();
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Network.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
  });
  // A background tab throttles `requestAnimationFrame`, and the drag ghost, the
  // park ease and the edge auto-scroll all live in a rAF loop: bring the tab to
  // the front so the gesture runs at the frame rate the user sees.
  await page.send('Page.bringToFront');
  await boot(page);
  return page;
}

/**
 * A fresh document for one scenario: the run reuses a single tab (a tab per
 * scenario churns the window and steals focus) and reloads between checks.
 */
async function boot(page) {
  // Clear any pointer state a failed scenario left behind: a press without a
  // release keeps the browser's button down across the reload, and the next
  // press would then be ignored.
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: 1, y: 1, button: 'left', buttons: 0, clickCount: 1,
  });
  await page.send('Page.reload');
  await waitFor(page, "document.readyState === 'complete'", 15000, 'page load');
  await waitFor(page, "document.querySelectorAll('.img-row[data-image-id]').length > 0", 20000, 'image rows');
  renderFps = await ensureCompositing(page);
  // Diagnostics: the checks report how many pointer moves reached the page, so a
  // dropped or foreign CDP event is distinguishable from a wrong park.
  await page.evaluate(`(() => {
    window.__pointerMoves = 0;
    document.addEventListener('pointermove', () => { window.__pointerMoves += 1; }, true);
  })()`);
  await sleep(350);
}

/**
 * The drag ghost, the park ease and every toast fade run on the rendering clock.
 * A minimized or fully occluded Chrome window stops that clock, and a check
 * would then time out for a reason that has nothing to do with the code under
 * test: require a live clock, and say so when there is none.
 */
async function ensureCompositing(page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    // The measurement must not depend on rAF firing: a frozen clock is exactly
    // what it is looking for, so a plain timer resolves the rate.
    const fps = await page.evaluate(`new Promise((resolve) => {
      let frames = 0;
      const started = performance.now();
      const tick = () => { frames += 1; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      setTimeout(() => {
        resolve(Math.round((frames * 1000) / Math.max(1, performance.now() - started)));
      }, 400);
    })`);
    if (fps >= 10) return fps;
    // Three cheap levers against a throttled renderer: make the page think it is
    // focused, mark its lifecycle active, and raise the window.
    try {
      await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await page.send('Page.setWebLifecycleState', { state: 'active' });
    } catch (error) { /* older targets */ }
    await page.send('Page.bringToFront');
    try {
      const info = await page.send('Browser.getWindowForTarget');
      await page.send('Browser.setWindowBounds', {
        windowId: info.windowId, bounds: { windowState: 'normal' },
      });
    } catch (error) { /* no Browser domain on this target */ }
    await sleep(400);
  }
  throw new Error('the debug Chrome window is not compositing (minimized or fully '
    + 'occluded): bring it to the front and re-run');
}

/** Real mouse input, not synthetic events: the drag listens to pointer events. */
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

/** Move with no button pressed: a real `mouseover` for the tooltip. */
async function mouseHover(page, point) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: point.x, y: point.y, button: 'none', buttons: 0,
  });
  await sleep(60);
}

async function clickAt(page, point) {
  await mousePress(page, point);
  await mouseRelease(page, point);
  await sleep(180);
}

const KEYS = {
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  Home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 },
  End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35 },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  KeyZ: { key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90 },
  KeyY: { key: 'y', code: 'KeyY', windowsVirtualKeyCode: 89 },
};

/**
 * `text` is what makes Chrome run a key's default action: Enter on a focused
 * button only activates it when the keydown carries the character (the same
 * pair the release-verification harness sends).
 */
async function press(page, name, { ctrl = false, text = '', unmodifiedText = '' } = {}) {
  const params = { ...KEYS[name], modifiers: ctrl ? 2 : 0 };
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    ...(text ? { text } : {}),
    ...(unmodifiedText ? { unmodifiedText } : {}),
    ...params,
  });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  await sleep(160);
}

const IMAGE_ROW = '#imageListInner .img-row[data-image-id]';
const PROJECT_ROW = '#projects > div[data-project-id]';

/**
 * The row's thumb / name / kebab / bin rectangles and the row's image id.
 * `start` picks where a press would land: `thumb`, `name` or `row`.
 */
async function rowGeometry(page, selector = IMAGE_ROW) {
  return page.evaluate(`(() => {
    const row = document.querySelector(${JSON.stringify(selector)});
    if (!row) return null;
    const g = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom,
               width: r.width, height: r.height,
               cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    };
    const thumb = row.querySelector('.img-thumb');
    const name = row.querySelector('.img-name, .proj-name');
    const kebab = row.querySelector('.img-more');
    const bin = g(document.getElementById('trashToggleBtn'));
    const scroller = document.querySelector('.sidebar-body');
    const s = scroller.getBoundingClientRect();
    return {
      id: Number(row.dataset.imageId),
      projectId: row.dataset.projectId ? Number(row.dataset.projectId) : null,
      row: g(row),
      thumb: thumb ? g(thumb) : null,
      name: name ? g(name) : null,
      kebab: kebab ? g(kebab) : null,
      bin,
      filename: name ? name.textContent : '',
      scrollTop: scroller.scrollTop,
      scroller: { top: s.top, bottom: s.bottom, height: s.height },
    };
  })()`);
}

/**
 * The ghost's park. `tx`/`ty` are the transform translation this app writes
 * (`translate3d`), i.e. the park itself; `left`/`top` are the rendered box,
 * which the 1.02 landing scale offsets by ~1% of the ghost width.
 */
async function ghostPose(page) {
  return page.evaluate(`(() => {
    const ghost = document.querySelector('.c-drag-ghost');
    const bin = document.getElementById('trashToggleBtn');
    if (!ghost || !bin) return null;
    const css = getComputedStyle(ghost).transform;
    const m = css === 'none' ? { e: 0, f: 0 } : new DOMMatrixReadOnly(css);
    const g = ghost.getBoundingClientRect();
    const b = bin.getBoundingClientRect();
    return {
      tx: m.e, ty: m.f,
      left: g.left, top: g.top, width: g.width, height: g.height,
      bin: { left: b.left, top: b.top, right: b.right, bottom: b.bottom,
             cx: b.left + b.width / 2, cy: b.top + b.height / 2 },
      lidOpen: bin.classList.contains('is-lid-open'),
      hot: bin.classList.contains('is-trash-hot'),
      moves: window.__pointerMoves || 0,
    };
  })()`);
}

/**
 * Poll for the park. The ease needs ~6 frames, but the debug window can sit at
 * the 10 fps floor, where the old flat 5 s budget was only 50 frames.
 */
function parkBudget() {
  return renderFps >= 30 ? 5000 : 10000;
}

async function pollPark(page, budget) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < budget) {
    last = await ghostPose(page);
    if (parkedOk(last)) return last;
    await sleep(50);
  }
  return last;
}

/** Poll until the ghost sits on the park of the bin's *current* rect. */
async function waitForPark(page, timeout = parkBudget()) {
  const first = await pollPark(page, timeout);
  if (parkedOk(first) || !first) return first;
  // The app hit-tests on `pointermove`, so a dropped CDP `mouseMoved` leaves it
  // on the previous point (that is what `__pointerMoves` exists to tell apart
  // from a wrong park). Re-send the move to the bin's live centre once: a real
  // park bug fails this second pass too.
  const bin = first.bin;
  await mouseMove(page, { x: bin.cx, y: bin.cy }, { x: bin.cx, y: bin.cy }, 2);
  return pollPark(page, timeout);
}

/**
 * `parked` means: the translation the app writes is on the park, the bin is
 * open, and the rendered box sits on the bin's edge. The ghost lands at
 * `scale(1.02)`, i.e. the rendered box is ~1% of the ghost width wider than the
 * transform box (2.4 px per side at a 240 px ghost), so a legitimate 2 px
 * translation residual already shows as a ~4.4 px box offset: the box bound is
 * 6 px. A stale rect is off by the scrolled distance (≥40 px), which stays red.
 */
function parkedOk(pose) {
  if (!pose) return false;
  return Math.abs(pose.tx - pose.bin.left) <= 2
    && Math.abs(pose.ty - (pose.bin.bottom + PARK_GAP)) <= 2
    && Math.abs(pose.left - pose.bin.left) <= 6
    && pose.lidOpen === true;
}

function parkedDetail(pose) {
  if (!pose) return 'no ghost';
  return `tx=${pose.tx.toFixed(1)} ty=${pose.ty.toFixed(1)} `
    + `expected=(${pose.bin.left.toFixed(1)},${(pose.bin.bottom + PARK_GAP).toFixed(1)}) `
    + `rect=(${pose.left.toFixed(1)},${pose.top.toFixed(1)}) lid=${pose.lidOpen} moves=${pose.moves}`;
}

async function badgeCount(page) {
  return Number(await page.evaluate("document.getElementById('trashBadge').textContent || 0"));
}

async function waitForToast(page, timeout = 8000) {
  await waitFor(page, "!!document.querySelector('.c-toast__message')", timeout, 'toast');
}

/** Restore the last drag move through the toast action. */
async function undoFromToast(page) {
  await waitFor(page, "!!document.querySelector('.c-toast__action')", 5000, 'toast undo');
  await page.evaluate("document.querySelector('.c-toast__action').click()");
  await sleep(800);
}

/** Restore the last list delete with the sidebar's own Ctrl+Z (a row has focus). */
async function undoWithKey(page) {
  // The list re-renders right after a delete; a row focused into that repaint is
  // replaced and the keydown target falls back to `<body>`, where Ctrl+Z is the
  // annotation undo. Wait for the repaint, then keep the focus until it holds.
  await sleep(500);
  let focused = false;
  for (let attempt = 0; attempt < 4 && !focused; attempt++) {
    await page.evaluate(`(() => {
      const row = document.querySelector('#imageListInner .img-row[data-image-id]');
      if (!row) return false;
      if (!row.hasAttribute('tabindex')) row.setAttribute('tabindex', '-1');
      row.focus();
      return true;
    })()`);
    await sleep(200);
    focused = await page.evaluate(`(() => {
      const row = document.activeElement;
      return !!row && row.classList.contains('img-row')
        && !!row.closest('#imageListInner');
    })()`);
  }
  if (!focused) throw new Error('no image row could keep the focus for Ctrl+Z');
  await press(page, 'KeyZ', { ctrl: true });
  await sleep(800);
}

function rowGone(page, id) {
  return waitFor(page, `!document.querySelector('#imageListInner .img-row[data-image-id="${id}"]')`,
    10000, `row ${id} gone`);
}

function rowBack(page, id) {
  return waitFor(page, `!!document.querySelector('#imageListInner .img-row[data-image-id="${id}"]')`,
    12000, `row ${id} back`);
}

/** Console errors and uncaught exceptions raised since `mark`. */
function problemsSince(page, mark) {
  return page.events.slice(mark).filter((event) => {
    if (event.method === 'Runtime.exceptionThrown') return true;
    if (event.method === 'Runtime.consoleAPICalled') {
      if (!['error', 'assert'].includes(event.params?.type)) return false;
      const frames = event.params?.stackTrace?.callFrames || [];
      return frames.length === 0 || frames.some((frame) => /\/js\//.test(frame.url || ''));
    }
    return false;
  }).map((event) => event.params?.exceptionDetails?.text
    || (event.params?.args || []).map((arg) => arg.value || arg.description).join(' '));
}

/** Hover the row so the kebab is laid out, then click it and read the menu. */
async function openMenu(page, selector = IMAGE_ROW) {
  const g = await rowGeometry(page, selector);
  await mouseHover(page, { x: g.row.cx, y: g.row.cy });
  await sleep(150);
  const kebab = await page.evaluate(`(() => {
    const k = document.querySelector(${JSON.stringify(selector)}).querySelector('.img-more');
    const r = k.getBoundingClientRect();
    const cs = getComputedStyle(k);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2,
             width: cs.width, visibility: cs.visibility, opacity: cs.opacity };
  })()`);
  await clickAt(page, { x: kebab.x, y: kebab.y });
  await waitFor(page, "!!document.querySelector('.img-actions-menu:not([hidden])')", 5000, 'menu open');
  const menu = await page.evaluate(`(() => {
    const root = document.querySelector('.img-actions-menu:not([hidden])');
    const kebab = document.querySelector(${JSON.stringify(selector)}).querySelector('.img-more');
    const k = kebab.getBoundingClientRect();
    const m = root.getBoundingClientRect();
    return {
      items: Array.from(root.querySelectorAll('[role="menuitem"]')).map((i) => i.textContent.trim()),
      side: root.dataset.side || 'none',
      radius: getComputedStyle(root).borderTopLeftRadius,
      blur: getComputedStyle(root).backdropFilter || getComputedStyle(root).webkitBackdropFilter,
      menu: { left: m.left, top: m.top, right: m.right, bottom: m.bottom, width: m.width, height: m.height },
      kebab: { left: k.left, top: k.top, right: k.right, bottom: k.bottom, width: k.width },
      expanded: kebab.getAttribute('aria-expanded'),
      labelledby: root.getAttribute('aria-labelledby'),
      kebabId: kebab.id,
      kebabLabel: kebab.getAttribute('aria-label'),
      focused: document.activeElement === document.activeElement?.closest('[role="menuitem"]')
        ? Array.from(root.querySelectorAll('[role="menuitem"]')).indexOf(document.activeElement)
        : -1,
    };
  })()`);
  return { ...menu, kebabRest: kebab };
}

/** Click the open menu's item by index (0 rename, 1 reveal, 2 delete). */
async function clickMenuItem(page, index) {
  const point = await page.evaluate(`(() => {
    const root = document.querySelector('.img-actions-menu:not([hidden])');
    const item = root.querySelectorAll('[role="menuitem"]')[${index}];
    const r = item.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  await clickAt(page, point);
}

/** Scroll the sidebar so the Projects header (and the bin) leaves the viewport. */
async function scrollSidebar(page, top) {
  await page.evaluate(`(() => {
    document.querySelector('.sidebar-body').scrollTop = ${top};
  })()`);
  await sleep(500);
}

/**
 * Scroll to `top` until the position stops moving: the virtual list grows its
 * spacer height as it repaints, so the first clamp can land short of the end.
 */
async function scrollSidebarToEnd(page) {
  let last = -1;
  for (let i = 0; i < 5; i++) {
    const now = await page.evaluate(`(() => {
      const body = document.querySelector('.sidebar-body');
      body.scrollTop = 100000;
      return body.scrollTop;
    })()`);
    await sleep(300);
    if (now === last) return now;
    last = now;
  }
  return last;
}

/** Id of the first row of `kind` that is fully inside the sidebar scroller. */
async function pickVisibleRow(page, { project = false } = {}) {
  const selector = project ? PROJECT_ROW : IMAGE_ROW;
  return page.evaluate(`(() => {
    const body = document.querySelector('.sidebar-body').getBoundingClientRect();
    const rows = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
    const row = rows.find((candidate) => {
      const r = candidate.getBoundingClientRect();
      return r.top > body.top + 24 && r.bottom < body.bottom - 24;
    });
    if (!row) return null;
    return String(${project ? 'row.dataset.projectId' : 'row.dataset.imageId'});
  })()`);
}

function rowSelectorFor(id, { project = false } = {}) {
  return project
    ? `#projects > div[data-project-id="${id}"]`
    : `#imageListInner .img-row[data-image-id="${id}"]`;
}

/* ------------------- W5: the app's one select component ------------------- */

/** Centre of the listbox trigger of `#id`, or `null` when it is not rendered. */
async function selectTriggerCentre(page, id) {
  return page.evaluate(`(() => {
    const select = document.getElementById(${JSON.stringify(id)});
    const wrap = select && select.closest('.custom-select');
    const trigger = wrap && wrap.querySelector('.custom-select-trigger');
    const root = select && select.closest('.c-select');
    if (!trigger) return null;
    // A dialog body scrolls; bring the control into view the way a user would
    // before measuring it, otherwise the click lands on the scrim.
    trigger.scrollIntoView({ block: 'center' });
    const r = trigger.getBoundingClientRect();
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      width: r.width,
      height: r.height,
      rootWidth: root ? root.getBoundingClientRect().width : 0,
    };
  })()`);
}

/**
 * The open listbox of `#id` plus the native control it skins. The menu is
 * portaled to `<body>` on first open, so it is matched globally.
 */
async function selectMenuState(page, id) {
  return page.evaluate(`(() => {
    const select = document.getElementById(${JSON.stringify(id)});
    const wrap = select && select.closest('.custom-select');
    const trigger = wrap && wrap.querySelector('.custom-select-trigger');
    const menu = Array.from(document.querySelectorAll('.custom-select-menu'))
      .find((el) => getComputedStyle(el).display !== 'none');
    const cs = menu ? getComputedStyle(menu) : null;
    return {
      trigger: Boolean(trigger),
      expanded: trigger ? trigger.getAttribute('aria-expanded') : null,
      text: trigger ? trigger.querySelector('.custom-select-text').textContent : '',
      namedBy: trigger ? (trigger.getAttribute('aria-labelledby') || '') : '',
      menuOpen: Boolean(menu),
      radius: cs ? cs.borderTopLeftRadius : '',
      blur: cs ? (cs.backdropFilter || cs.webkitBackdropFilter || '') : '',
      role: menu ? menu.getAttribute('role') : '',
      portaled: menu ? menu.parentNode === document.body : false,
      options: menu
        ? Array.from(menu.querySelectorAll('.custom-select-option')).map((o) => o.dataset.value)
        : [],
      nativeValue: select ? select.value : '',
      nativeDisplay: select ? getComputedStyle(select).display : '',
    };
  })()`);
}

/** Centre of one option of the open listbox. */
async function selectOptionCentre(page, value) {
  return page.evaluate(`(() => {
    const menu = Array.from(document.querySelectorAll('.custom-select-menu'))
      .find((el) => getComputedStyle(el).display !== 'none');
    const item = menu && Array.from(menu.querySelectorAll('.custom-select-option'))
      .find((o) => o.dataset.value === ${JSON.stringify(value)});
    if (!item) return null;
    const r = item.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
}

/** Focus a trigger and drive it with the keyboard (real CDP key events). */
async function focusTrigger(page, id) {
  return page.evaluate(`(() => {
    const select = document.getElementById(${JSON.stringify(id)});
    const trigger = select && select.closest('.custom-select')
      && select.closest('.custom-select').querySelector('.custom-select-trigger');
    if (!trigger) return false;
    trigger.focus();
    return document.activeElement === trigger;
  })()`);
}

/* ------------- W7 / W8: canvas input (SAM preview keys, draw bounds) ------------- */

/**
 * Point the canvas at a display crop, the way `selectImage` does from the image
 * metadata, and return the viewport rect that now maps to the visible photo.
 * The demo images carry no `original_*` (their stored crop is the full frame),
 * so the crops below are set directly — each is exactly what `cropFromOriginal`
 * returns for the aspect it names.
 */
async function applyCrop(page, crop) {
  return page.evaluate(`(() => {
    window.State.crop = ${JSON.stringify(crop)};
    window.zoomReset();
    const vp = document.getElementById('canvasViewport').getBoundingClientRect();
    return { left: vp.left, top: vp.top, right: vp.right, bottom: vp.bottom,
             width: vp.width, height: vp.height };
  })()`);
}

/** The visible photo as normalised bounds in the 640 storage space. */
function cropBounds(crop) {
  return {
    minX: crop.padX / 640,
    maxX: (crop.padX + crop.width) / 640,
    minY: crop.padY / 640,
    maxY: (crop.padY + crop.height) / 640,
  };
}

/** A viewport point with no frame under it, so a press starts a new draw. */
async function emptyCanvasPoint(page, margin = 40) {
  return page.evaluate(`(() => {
    const vp = document.getElementById('canvasViewport').getBoundingClientRect();
    const xs = [0.2, 0.35, 0.5, 0.65, 0.8, 0.12];
    const ys = [0.2, 0.35, 0.5, 0.65, 0.8, 0.12];
    for (const fy of ys) for (const fx of xs) {
      const x = vp.left + ${margin} + (vp.width - 2 * ${margin}) * fx;
      const y = vp.top + ${margin} + (vp.height - 2 * ${margin}) * fy;
      const el = document.elementFromPoint(x, y);
      const box = el && el.closest ? el.closest('.box') : null;
      if (!box && el && el.closest('#canvasViewport')) return { x, y };
    }
    return null;
  })()`);
}

/** One real press-drag-release; returns the box that the draw added, if any. */
async function drawWith(page, from, to, steps = 8) {
  const before = await page.evaluate('window.State.boxes.length');
  await mousePress(page, from);
  await mouseMove(page, from, to, steps);
  await mouseRelease(page, to);
  await sleep(250);
  return page.evaluate(`(() => {
    const boxes = window.State.boxes;
    const last = boxes[boxes.length - 1];
    return {
      before: ${before},
      count: boxes.length,
      added: boxes.length - ${before},
      box: last ? { x: last.x, y: last.y, w: last.w, h: last.h, label: last.label } : null,
    };
  })()`);
}

/** The annotation rows the server holds for the open image. */
async function serverAnnotations(page) {
  return page.evaluate(`fetch('/api/images/' + window.State.currentImageId + '/annotations')
    .then((r) => (r.ok ? r.json() : null))
    .then((rows) => (rows || []).map((b) => [b.id, b.x, b.y, b.w, b.h, b.label]))`);
}

/** Enter as the platform sends it: the key plus the character it produces. */
function pressEnter(page) {
  return press(page, 'Enter', { text: '\r', unmodifiedText: '\r' });
}

/**
 * A real SAM preview without the model: `/sam_predict` is answered in the page
 * with a fixed box, so `_samClickAt` runs its whole real path (module state,
 * `_renderSamPreview`, status) and nothing reaches the network or the disk.
 */
async function stubSamPredict(page) {
  return page.evaluate(`(() => {
    const realFetch = window.fetch;
    window.__samFetch = realFetch;
    window.fetch = (url, opts) => {
      if (String(url).includes('/sam_predict')) {
        return Promise.resolve(new Response(JSON.stringify({
          found: true, bbox: { x: 0.25, y: 0.3, w: 0.2, h: 0.25 }, mask: null, score: 0.93,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      return realFetch(url, opts);
    };
    return true;
  })()`);
}

/** Counters for the three handlers the SAM keys must reach (or never reach). */
async function stubSamKeys(page) {
  return page.evaluate(`(() => {
    window.__w7x = { confirm: 0, clear: 0, accept: 0 };
    window.__w7saved2 = {
      confirm: window._confirmSamPreview,
      clear: window._clearSamPreview,
      accept: window.acceptAndNext,
    };
    window._confirmSamPreview = () => { window.__w7x.confirm += 1; };
    window._clearSamPreview = () => { window.__w7x.clear += 1; };
    window.acceptAndNext = () => { window.__w7x.accept += 1; };
    return true;
  })()`);
}

function samKeyCounters(page) {
  return page.evaluate(`({
    confirm: window.__w7x.confirm, clear: window.__w7x.clear, accept: window.__w7x.accept,
  })`);
}

function resetSamKeyCounters(page) {
  return page.evaluate(`(() => {
    window.__w7x = { confirm: 0, clear: 0, accept: 0 };
    return true;
  })()`);
}

/** SAM mode, the toggle's `aria-pressed`, and whether a preview node is shown. */
function samState(page) {
  return page.evaluate(`(() => {
    const btn = document.getElementById('samBtn');
    const el = document.getElementById('samPreview');
    return {
      samMode: !!window.samMode,
      pressed: btn ? btn.getAttribute('aria-pressed') : null,
      preview: !!el,
      inLayer: !!(el && el.closest && el.closest('#boxes')),
      active: document.activeElement
        ? (document.activeElement.id || document.activeElement.tagName) : '',
      stack: (window.MODAL_STACK || []).length,
    };
  })()`);
}

/** Open the first image and let `selectImage` finish seeding its history. */
async function openFirstImage(page) {
  await page.evaluate("document.querySelector('#imageListInner .img-row[data-image-id]').click()");
  await waitFor(page, '!!window.State.currentImageId', 10000, 'active image');
  await sleep(700);
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

/**
 * One scenario per fresh tab: a drag leaves scroll position, focus and toast
 * state behind, and a stale drag would block the next one.
 */
const scenarios = [
  {
    name: 'W4 thumbnail press: app ghost, no native drag, drop trashes and Undo restores',
    async run(page) {
      const mark = page.events.length;
      // A middle row, not the first: the drop-focus check below must prove the
      // freed slot is reused, which "the first row in DOM order" would fake.
      const midId = await page.evaluate(`(() => {
        const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'));
        const row = rows[Math.min(3, rows.length - 1)];
        return row ? Number(row.dataset.imageId) : null;
      })()`);
      const g = await rowGeometry(page, midId ? rowSelectorFor(midId) : IMAGE_ROW);
      const draggedIndex = await page.evaluate(`(() => {
        const row = document.querySelector(${JSON.stringify(rowSelectorFor(g.id))});
        return row ? Number(row.dataset.index) : null;
      })()`);
      check('W4 the drag starts from a middle row', Number(draggedIndex) > 0,
        `index=${draggedIndex}`);
      await page.evaluate(`(() => {
        window.__nativeDrags = 0;
        document.addEventListener('dragstart', () => { window.__nativeDrags += 1; }, true);
      })()`);
      const badge = await badgeCount(page);
      await mousePress(page, { x: g.thumb.cx, y: g.thumb.cy });
      await mouseMove(page, { x: g.thumb.cx, y: g.thumb.cy }, { x: g.bin.cx, y: g.bin.cy }, 12);
      const pose = await waitForPark(page);
      const native = await page.evaluate('window.__nativeDrags');
      const ghost = await page.evaluate("!!document.querySelector('.c-drag-ghost')");
      check('W4 thumb press starts the app ghost and no native image drag',
        ghost === true && native === 0, `ghost=${ghost} native dragstart=${native}`);
      check('W4 thumb press parks the ghost under the bin', parkedOk(pose), parkedDetail(pose));

      await mouseRelease(page, { x: g.bin.cx, y: g.bin.cy });
      await waitForToast(page);
      await rowGone(page, g.id);
      await waitFor(page, `Number(document.getElementById('trashBadge').textContent || 0) === ${badge + 1}`,
        6000, 'badge +1');
      const after = await badgeCount(page);
      check('W4 thumb drop trashes the image and bumps the badge',
        after === badge + 1, `badge ${badge} -> ${after}`);

      const stackAfterDrop = await page.evaluate("window._listUndoStack.length");
      check('W4 the drop lands exactly one list-undo step', stackAfterDrop === 1,
        `stack=${stackAfterDrop}`);

      // The pressed row is gone after the drop. If the focus falls to `<body>`,
      // the next Ctrl+Z hits the annotation undo instead of the list.
      const focusAfterDrop = await page.evaluate(`(() => {
        const el = document.activeElement;
        return { inList: !!(el && el.closest && el.closest('#imageListInner')),
                 index: el && el.dataset ? el.dataset.index : null,
                 tag: el ? el.tagName : null, id: el && el.getAttribute ? el.getAttribute('data-image-id') : null };
      })()`);
      check('W4 the focus stays in the list after the drop', focusAfterDrop.inList === true,
        JSON.stringify(focusAfterDrop));
      check('W4 the drop focuses the row that took the freed slot',
        focusAfterDrop.inList === true && Number(focusAfterDrop.index) === Number(draggedIndex),
        JSON.stringify({ draggedIndex, focusAfterDrop }));

      await undoWithKey(page);
      await rowBack(page, g.id);
      check('W4 Ctrl+Z restores the trashed image', true, `row ${g.id} back`);

      const focusAfterUndo = await page.evaluate(`(() => {
        const el = document.activeElement;
        return { inList: !!(el && el.closest && el.closest('#imageListInner')),
                 id: el && el.getAttribute ? el.getAttribute('data-image-id') : null };
      })()`);
      check('W4 the focus returns to the restored row after Ctrl+Z',
        focusAfterUndo.inList === true && Number(focusAfterUndo.id) === g.id,
        JSON.stringify(focusAfterUndo));

      // One owner for the list undo: the drop pushed its action on the list
      // stack, so Ctrl+Z must pop it and Ctrl+Y must be able to redo it. A
      // second handler that restores directly would leave the stack holding a
      // stale step and make redo a no-op.
      const afterUndo = await page.evaluate(
        "({ undo: window._listUndoStack.length, redo: window._listRedoStack.length })");
      check('W4 the drag undo goes through the list stack (undo 0, redo 1)',
        afterUndo.undo === 0 && afterUndo.redo === 1,
        `undo=${afterUndo.undo} redo=${afterUndo.redo}`);

      await press(page, 'KeyY', { ctrl: true });
      await rowGone(page, g.id);
      check('W4 Ctrl+Y re-trashes the restored image', true, `row ${g.id} gone`);
      await undoWithKey(page);
      await rowBack(page, g.id);
      check('W4 the following Ctrl+Z restores it again', true, `row ${g.id} back`);

      const problems = problemsSince(page, mark);
      check('W4 thumb drag logs no console error', problems.length === 0, problems.join(' | '));
    },
  },
  {
    name: 'W4 row-body drag parks the ghost under the bin (regression)',
    async run(page) {
      const g = await rowGeometry(page);
      await mousePress(page, { x: g.name.left + 24, y: g.name.cy });
      await mouseMove(page, { x: g.name.left + 24, y: g.name.cy }, { x: g.bin.cx, y: g.bin.cy }, 12);
      const pose = await waitForPark(page);
      check('W4 body press parks the ghost under the bin', parkedOk(pose), parkedDetail(pose));
      await mouseRelease(page, { x: g.bin.cx, y: g.bin.cy });
      await waitForToast(page);
      await rowGone(page, g.id);
      await undoFromToast(page);
      await rowBack(page, g.id);
      check('W4 body drop trashes and the toast Undo restores', true, `row ${g.id} back`);
      const afterToast = await page.evaluate(
        "({ undo: window._listUndoStack.length, redo: window._listRedoStack.length })");
      check('W4 the toast Undo leaves no stale list-undo step (undo 0, redo 1)',
        afterToast.undo === 0 && afterToast.redo === 1,
        `undo=${afterToast.undo} redo=${afterToast.redo}`);
    },
  },
  {
    name: 'W4 project-row drag parks the ghost under the bin (control)',
    async run(page) {
      const g = await rowGeometry(page, PROJECT_ROW);
      if (!g) return check('W4 project press parks the ghost', false, 'no project row');
      await mousePress(page, { x: g.name.left + 24, y: g.name.cy });
      await mouseMove(page, { x: g.name.left + 24, y: g.name.cy }, { x: g.bin.cx, y: g.bin.cy }, 12);
      const pose = await waitForPark(page);
      check('W4 project press parks the ghost under the bin', parkedOk(pose), parkedDetail(pose));
      // Release over the row, not the bin: the project never reaches the confirm
      // dialog, and the gesture ends with a real pointerup. The drop reads the
      // last pointer *move*, so the pointer has to travel back first.
      await mouseMove(page, { x: g.bin.cx, y: g.bin.cy }, { x: g.name.left + 24, y: g.name.cy }, 6);
      await mouseRelease(page, { x: g.name.left + 24, y: g.name.cy });
      await waitFor(page, "!document.querySelector('.img-row.is-dragging-source')", 5000, 'drag finished');
      await sleep(300);
      const dialog = await page.evaluate("!!document.querySelector('#dialogModal.open')");
      check('W4 a project drop outside the bin opens no delete dialog', dialog === false,
        `dialog=${dialog}`);
    },
  },
  {
    name: 'W4 scrolled list: the park follows the bin after the sidebar scrolls (owner case)',
    async run(page) {
      await scrollSidebar(page, 320);
      const id = await pickVisibleRow(page);
      if (!id) return check('W4 scrolled drop parks under the bin', false, 'no visible image row');
      const g = await rowGeometry(page, rowSelectorFor(id));
      // The rect the drag starts with: the bin is above the viewport here, so a
      // stale-rect park would sit far above the bin the user sees at the end.
      const stalePark = g.bin.bottom + PARK_GAP;
      check('W4 the setup really scrolled the bin out of view',
        g.scrollTop > 200 && g.bin.bottom < g.scroller.top,
        `scrollTop=${g.scrollTop} binBottom=${g.bin.bottom.toFixed(1)} scrollerTop=${g.scroller.top.toFixed(1)}`);
      // Press a visible row, hold the pointer at the scroller's top edge so the
      // drag's own `drag.scroll` runs, then bring the bin back deterministically
      // (an occluded Chrome window throttles rAF, so a long auto-scroll is not a
      // reliable clock here — the scroll itself is what the park must follow).
      await mousePress(page, { x: g.name.left + 24, y: g.name.cy });
      await mouseMove(page, { x: g.name.left + 24, y: g.name.cy },
        { x: g.name.left + 24, y: g.scroller.top + 4 }, 8);
      await sleep(400);
      const edgeScrolled = await page.evaluate("document.querySelector('.sidebar-body').scrollTop");
      await scrollSidebar(page, 0);
      const live = await ghostPose(page);
      await mouseMove(page, { x: g.name.left + 24, y: g.scroller.top + 4 },
        { x: live.bin.cx, y: live.bin.cy }, 8);
      const pose = await waitForPark(page);
      check('W4 after the scroll the ghost parks under the bin\'s current position',
        parkedOk(pose), `${parkedDetail(pose)} autoScroll=${g.scrollTop - edgeScrolled}px`);
      check('W4 the park is not the rect the drag started with',
        !!pose && Math.abs(pose.ty - stalePark) > 100,
        `ty=${pose ? pose.ty.toFixed(1) : 'n/a'} stale=${stalePark.toFixed(1)}`);
      await mouseRelease(page, { x: pose.bin.cx, y: pose.bin.cy });
      await waitForToast(page);
      await rowGone(page, Number(id));
      await undoFromToast(page);
      await rowBack(page, Number(id));
      check('W4 the scrolled drop still trashes and Undo restores', true, `row ${id} back`);
      const focusAfterToast = await page.evaluate(
        "!!(document.activeElement && document.activeElement.closest('#imageListInner'))");
      check('W4 the toast Undo returns the focus to the image list',
        focusAfterToast === true, `inList=${focusAfterToast}`);
    },
  },
  {
    name: 'W4 scrolled project list: the park follows the bin for a project too',
    async run(page) {
      // The Projects header sits at the very top of the scroller, so the bin is
      // clipped after a short scroll while the last project row stays usable.
      await scrollSidebar(page, 80);
      const id = await pickVisibleRow(page, { project: true });
      if (!id) return check('W4 scrolled project drag parks under the bin', false, 'no visible project row');
      const g = await rowGeometry(page, rowSelectorFor(id, { project: true }));
      const stalePark = g.bin.bottom + PARK_GAP;
      check('W4 a project row is still reachable after the scroll',
        g.scrollTop > 60 && g.bin.bottom < g.scroller.top,
        `scrollTop=${g.scrollTop} binBottom=${g.bin.bottom.toFixed(1)} scrollerTop=${g.scroller.top.toFixed(1)}`);
      await mousePress(page, { x: g.name.left + 24, y: g.name.cy });
      await mouseMove(page, { x: g.name.left + 24, y: g.name.cy },
        { x: g.name.left + 24, y: g.scroller.top + 4 }, 8);
      await sleep(400);
      const edgeScrolled = await page.evaluate("document.querySelector('.sidebar-body').scrollTop");
      await scrollSidebar(page, 0);
      const live = await ghostPose(page);
      await mouseMove(page, { x: g.name.left + 24, y: g.scroller.top + 4 },
        { x: live.bin.cx, y: live.bin.cy }, 8);
      const pose = await waitForPark(page);
      check('W4 the project ghost parks under the bin\'s current position',
        parkedOk(pose), `${parkedDetail(pose)} autoScroll=${g.scrollTop - edgeScrolled}px`);
      check('W4 the project park is not the rect the drag started with',
        !!pose && Math.abs(pose.ty - stalePark) > 40,
        `ty=${pose ? pose.ty.toFixed(1) : 'n/a'} stale=${stalePark.toFixed(1)}`);
      // Release over the row: no project is deleted, the gesture ends cleanly.
      // The drop reads the last pointer move, so travel back to the row first.
      await mouseMove(page, { x: pose.bin.cx, y: pose.bin.cy }, { x: g.name.left + 24, y: g.name.cy }, 6);
      await mouseRelease(page, { x: g.name.left + 24, y: g.name.cy });
      await waitFor(page, "!document.querySelector('.img-row.is-dragging-source')", 5000, 'drag finished');
      await sleep(200);
      const dialog = await page.evaluate("!!document.querySelector('#dialogModal.open')");
      check('W4 the project drop outside the bin is cancelled with no dialog', dialog === false,
        `dialog=${dialog}`);
    },
  },
  {
    name: 'W6 the thumbnail shows the filename tooltip',
    async run(page) {
      const g = await rowGeometry(page);
      await mouseHover(page, { x: g.thumb.cx, y: g.thumb.cy });
      await waitFor(page, "document.getElementById('global-tooltip')?.classList.contains('visible')", 4000, 'thumb tooltip');
      const thumbTip = await page.evaluate("document.getElementById('global-tooltip').textContent");
      check('W6 hovering the thumbnail shows the filename', thumbTip === g.filename,
        `tooltip=${JSON.stringify(thumbTip)} name=${JSON.stringify(g.filename)}`);
      await mouseHover(page, { x: g.name.left + 12, y: g.name.cy });
      await waitFor(page, `document.getElementById('global-tooltip')?.textContent === ${JSON.stringify(g.filename)}`,
        4000, 'name tooltip');
      check('W6 hovering the name still shows the filename', true);
      const pe = await page.evaluate("getComputedStyle(document.getElementById('global-tooltip')).pointerEvents");
      check('W6 the tooltip cannot intercept the drag', pe === 'none', `pointer-events=${pe}`);
    },
  },
  {
    name: 'W9 one kebab replaces the three buttons and closes on Escape',
    async run(page) {
      const mark = page.events.length;
      const rest = await page.evaluate(`(() => {
        const row = document.querySelector(${JSON.stringify(IMAGE_ROW)});
        const actions = Array.from(row.querySelectorAll('.img-action'));
        const kebab = row.querySelector('.img-more');
        const k = kebab.getBoundingClientRect();
        return {
          count: actions.length,
          classes: actions.map((a) => a.className),
          kebabWidth: k.width,
          visibility: getComputedStyle(kebab).visibility,
          hasRename: !!row.querySelector('.img-rename, .img-reveal, .img-del'),
        };
      })()`);
      check('W9 the row carries exactly one action button (the kebab)',
        rest.count === 1 && rest.hasRename === false,
        `count=${rest.count} classes=${rest.classes.join(',')}`);
      const open = await openMenu(page);
      check('W9 hovering the row reveals a 24px kebab',
        open.kebabRest.width === '24px' && open.kebabRest.visibility === 'visible',
        `width=${open.kebabRest.width} visibility=${open.kebabRest.visibility}`);
      const labels = await page.evaluate("[window.t('common.rename'), window.t('images.reveal'), window.t('common.delete')]");
      check('W9 the menu opens with the three translated items',
        open.items.length === 3 && open.items.every((item, i) => item === labels[i]),
        `${JSON.stringify(open.items)} expected ${JSON.stringify(labels)}`);
      check('W9 the menu is the rounded glass surface, not a square platform popup',
        parseFloat(open.radius) > 0 && /blur/.test(open.blur),
        `radius=${open.radius} blur=${open.blur}`);
      check('W9 the menu focuses its first item and expands the kebab',
        open.focused === 0 && open.expanded === 'true',
        `focused=${open.focused} aria-expanded=${open.expanded}`);
      check('W9 the menu is named by its kebab, not an unnamed role=menu',
        open.labelledby !== null && open.labelledby === open.kebabId
          && /Actions for|Действия/.test(open.kebabLabel || ''),
        `labelledby=${open.labelledby} kebabId=${open.kebabId} label=${open.kebabLabel}`);
      await press(page, 'Escape');
      const closed = await page.evaluate(`(() => {
        const kebab = document.querySelector(${JSON.stringify(IMAGE_ROW)}).querySelector('.img-more');
        return {
          menu: !!document.querySelector('.img-actions-menu:not([hidden])'),
          expanded: kebab.getAttribute('aria-expanded'),
          focused: document.activeElement === kebab,
        };
      })()`);
      check('W9 Escape closes the menu and returns focus to the kebab',
        closed.menu === false && closed.expanded === 'false' && closed.focused === true,
        JSON.stringify(closed));
      const problems = problemsSince(page, mark);
      check('W9 opening and closing the menu logs no console error', problems.length === 0, problems.join(' | '));
    },
  },
  {
    name: 'W9 keyboard-only: Escape returns focus to a visible kebab',
    async run(page) {
      const g = await rowGeometry(page);
      // The pointer rests far from the sidebar: hover cannot keep the kebab
      // laid out, so this is the state in which a destroyed focus target shows.
      await mouseHover(page, { x: 1300, y: 500 });
      await sleep(200);
      const hovered = await page.evaluate(
        `!!document.querySelector(${JSON.stringify(`${IMAGE_ROW}:hover`)})`);
      // Tab through the row the way a keyboard user does: the row's checkbox is
      // its first tab stop, and `:focus-within` then reveals the actions.
      await page.evaluate(`(() => {
        const check = document.querySelector(${JSON.stringify(`${IMAGE_ROW} .img-check`)});
        check.focus();
        return document.activeElement === check;
      })()`);
      await press(page, 'Tab');
      const reached = await page.evaluate(`(() => {
        const el = document.activeElement;
        const kebab = el && el.classList.contains('img-more') ? el : null;
        const cs = kebab ? getComputedStyle(kebab) : null;
        return { kebab: !!kebab, visible: !!cs && cs.visibility === 'visible' };
      })()`);
      check('W9 Tab from the row checkbox reaches the kebab and reveals it',
        hovered === false && reached.kebab === true && reached.visible === true,
        `hovered=${hovered} ${JSON.stringify(reached)}`);
      await press(page, 'Enter', { text: '\r' });
      await waitFor(page, "!!document.querySelector('.img-actions-menu:not([hidden])')",
        5000, 'menu open by keyboard');
      const opened = await page.evaluate(
        "!!document.activeElement?.closest('.img-actions-menu')");
      check('W9 Enter opens the menu and moves focus into it', opened === true);
      await press(page, 'Escape');
      const closed = await page.evaluate(`(() => {
        const kebab = document.querySelector(${JSON.stringify(IMAGE_ROW)}).querySelector('.img-more');
        const cs = getComputedStyle(kebab);
        return {
          menu: !!document.querySelector('.img-actions-menu:not([hidden])'),
          expanded: kebab.getAttribute('aria-expanded'),
          focused: document.activeElement === kebab,
          activeTag: document.activeElement ? document.activeElement.tagName : 'none',
          visible: cs.visibility === 'visible' && parseFloat(cs.width) > 0,
          rowHovered: kebab.closest('.img-row').matches(':hover'),
        };
      })()`);
      check('W9 keyboard Escape returns focus to the visible kebab, not <body>',
        closed.menu === false && closed.expanded === 'false' && closed.focused === true
          && closed.visible === true && closed.rowHovered === false,
        JSON.stringify(closed));
    },
  },
  {
    name: 'W9 an outside pointerdown closes the menu',
    async run(page) {
      await openMenu(page);
      // `createPopover` listens for `pointerdown` in the capture phase on
      // `document`; dispatching it on `<body>` takes exactly that path and does
      // not click a control (a press on the canvas could start a box).
      await page.evaluate(
        "document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))");
      await sleep(200);
      const state = await page.evaluate(`(() => {
        const root = document.querySelector('.img-actions-menu');
        const kebab = document.querySelector(${JSON.stringify(IMAGE_ROW)}).querySelector('.img-more');
        return { open: !!root && root.hidden === false,
                 expanded: kebab.getAttribute('aria-expanded') };
      })()`);
      check('W9 an outside press closes the menu and resets aria-expanded',
        state.open === false && state.expanded === 'false', JSON.stringify(state));
    },
  },
  {
    name: 'W9 the menu is keyboard operable',
    async run(page) {
      const open = await openMenu(page);
      const seen = [open.focused];
      await press(page, 'ArrowDown');
      seen.push(await page.evaluate("Array.from(document.querySelectorAll('.img-actions-menu [role=\"menuitem\"]')).indexOf(document.activeElement)"));
      await press(page, 'ArrowUp');
      seen.push(await page.evaluate("Array.from(document.querySelectorAll('.img-actions-menu [role=\"menuitem\"]')).indexOf(document.activeElement)"));
      await press(page, 'End');
      seen.push(await page.evaluate("Array.from(document.querySelectorAll('.img-actions-menu [role=\"menuitem\"]')).indexOf(document.activeElement)"));
      await press(page, 'Home');
      seen.push(await page.evaluate("Array.from(document.querySelectorAll('.img-actions-menu [role=\"menuitem\"]')).indexOf(document.activeElement)"));
      check('W9 ArrowDown/ArrowUp/End/Home move the menu focus',
        JSON.stringify(seen) === JSON.stringify([0, 1, 0, 2, 0]), `focus path=${JSON.stringify(seen)}`);
      await press(page, 'Tab');
      const afterTab = await page.evaluate(`(() => ({
        menu: !!document.querySelector('.img-actions-menu:not([hidden])'),
        inMenu: !!document.activeElement?.closest('.img-actions-menu'),
      }))()`);
      check('W9 Tab closes the menu instead of trapping focus',
        afterTab.menu === false && afterTab.inMenu === false, JSON.stringify(afterTab));
    },
  },
  {
    name: 'W9 scrolling the sidebar closes the menu instead of detaching it',
    async run(page) {
      await openMenu(page);
      await scrollSidebar(page, 90);
      const state = await page.evaluate(`(() => {
        const kebab = document.querySelector(${JSON.stringify(IMAGE_ROW)})?.querySelector('.img-more')
          || document.querySelector('.img-row .img-more');
        return {
          menu: !!document.querySelector('.img-actions-menu:not([hidden])'),
          expanded: kebab ? kebab.getAttribute('aria-expanded') : null,
        };
      })()`);
      check('W9 a sidebar scroll closes the menu and resets aria-expanded',
        state.menu === false && state.expanded === 'false', JSON.stringify(state));
      await scrollSidebar(page, 0);
    },
  },
  {
    name: 'W9 the rename item opens the rename prompt',
    async run(page) {
      const g = await rowGeometry(page);
      await openMenu(page);
      await clickMenuItem(page, 0);
      await waitFor(page, "document.getElementById('dialogModal').classList.contains('open')", 5000, 'rename prompt');
      const prompt = await page.evaluate(`(() => ({
        value: document.getElementById('dialogInput').value,
        title: document.getElementById('dialogTitle').textContent,
        menu: !!document.querySelector('.img-actions-menu:not([hidden])'),
      }))()`);
      const stem = g.filename.replace(/\.[^.]+$/, '');
      check('W9 rename opens the prompt with the current stem and closes the menu',
        prompt.value === stem && prompt.menu === false,
        `value=${JSON.stringify(prompt.value)} stem=${JSON.stringify(stem)} menu=${prompt.menu}`);
      await press(page, 'Escape');
      await sleep(400);
      check('W9 cancelling the prompt closes it without renaming', await page.evaluate(
        "!document.getElementById('dialogModal').classList.contains('open')"));
      const restored = await page.evaluate(`(() => {
        const el = document.activeElement;
        return { id: el ? el.id : 'none',
                 inMenu: !!el && el.closest('.img-actions-menu') !== null,
                 tag: el ? el.tagName : 'none' };
      })()`);
      // The dialog returns focus 60 ms after it closes (`js/ui.js::closeModal`).
      // The trigger it captured is the kebab, which sits at the `.img-action`
      // `visibility: hidden` rest rule once the menu closed and the focus left
      // it. `visibility: hidden` keeps layout, so it passed the layout checks
      // and `focus()` was a silent no-op: focus fell to `<body>`. The predicate
      // now also asks `getComputedStyle().visibility`, so the return must land
      // on the workspace fallback.
      check('W9 cancelling the prompt returns focus to the workspace, not <body>',
        restored.id === 'mainContent' && restored.tag === 'MAIN', JSON.stringify(restored));
      check('W9 cancelling the prompt leaves no focus inside the closed menu',
        restored.inMenu === false, JSON.stringify(restored));
    },
  },
  {
    name: 'W9 the delete item trashes the image and Undo restores it',
    async run(page) {
      const g = await rowGeometry(page);
      await openMenu(page);
      await clickMenuItem(page, 2);
      await waitFor(page, "document.getElementById('dialogModal').classList.contains('open')", 5000, 'delete confirm');
      await page.evaluate("document.getElementById('dialogOk').click()");
      await rowGone(page, g.id);
      check('W9 delete trashes the image', true, `row ${g.id} gone`);
      await undoWithKey(page);
      await rowBack(page, g.id);
      check('W9 Ctrl+Z restores the trashed image', true, `row ${g.id} back`);
    },
  },
  {
    name: 'W9 the reveal item posts to /api/images/{id}/reveal',
    async run(page) {
      const g = await rowGeometry(page);
      const mark = page.events.length;
      // The endpoint opens Explorer on the host, so the request is answered
      // here instead of on the server; Network.requestWillBeSent still records it.
      await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/reveal' }] });
      let fulfilled = 0;
      try {
        await openMenu(page);
        await clickMenuItem(page, 1);
        const started = Date.now();
        while (Date.now() - started < 6000) {
          const paused = page.events.slice(mark).find((event) => event.method === 'Fetch.requestPaused');
          if (paused) {
            await page.send('Fetch.fulfillRequest', {
              requestId: paused.params.requestId,
              responseCode: 200,
              responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
              body: Buffer.from('{}').toString('base64'),
            });
            fulfilled += 1;
            break;
          }
          await sleep(50);
        }
      } finally {
        await page.send('Fetch.disable');
      }
      const request = page.events.slice(mark).find((event) => event.method === 'Network.requestWillBeSent'
        && event.params.request.method === 'POST'
        && new RegExp(`/api/images/${g.id}/reveal$`).test(event.params.request.url));
      check('W9 the reveal item issues POST /api/images/{id}/reveal',
        !!request && fulfilled === 1,
        request ? `${request.params.request.method} ${request.params.request.url}` : 'no request');
    },
  },
  {
    name: 'W9 at the bottom of the list the menu flips above the kebab',
    async run(page) {
      const scrolled = await scrollSidebarToEnd(page);
      const target = await page.evaluate(`(() => {
        const rows = Array.from(document.querySelectorAll('.img-row[data-image-id]'))
          .map((row) => ({ id: row.dataset.imageId, r: row.getBoundingClientRect() }))
          .filter((entry) => entry.r.top > 8 && entry.r.bottom <= window.innerHeight - 2)
          .sort((a, b) => b.r.bottom - a.r.bottom);
        const best = rows[0];
        if (!best) return null;
        return { id: best.id, top: best.r.top, bottom: best.r.bottom, innerHeight: window.innerHeight };
      })()`);
      check('W9 a row sits at the bottom of the list',
        !!target && target.top > target.innerHeight - 160,
        target ? `id=${target.id} top=${target.top.toFixed(0)} of ${target.innerHeight} scrollTop=${scrolled}` : 'none');
      if (!target) return;
      const open = await openMenu(page, rowSelectorFor(target.id));
      check('W9 the menu flips above the kebab, still inside the viewport',
        open.side === 'top' && open.menu.bottom <= open.kebab.top + 1
          && open.menu.bottom <= target.innerHeight,
        JSON.stringify({ side: open.side, menuBottom: open.menu.bottom, kebabTop: open.kebab.top }));
      await press(page, 'Escape');
    },
  },
  {
    name: 'W9 the row body still drags while the kebab does not',
    async run(page) {
      const g = await rowGeometry(page);
      const end = { x: g.name.left + 74, y: g.name.cy };
      await mousePress(page, { x: g.name.left + 24, y: g.name.cy });
      await mouseMove(page, { x: g.name.left + 24, y: g.name.cy }, end, 6);
      const bodyDrag = await page.evaluate(`(() => ({
        ghost: !!document.querySelector('.c-drag-ghost'),
        source: !!document.querySelector('.img-row.is-dragging-source'),
      }))()`);
      check('W9 a body press still starts the app drag',
        bodyDrag.ghost === true && bodyDrag.source === true, JSON.stringify(bodyDrag));
      // Release outside the bin, exactly as a user ends a cancel: the gesture is
      // over before the next press. (`finishDrag` clears the source row
      // synchronously; the return fade itself needs the rendering clock.)
      await mouseRelease(page, end);
      await waitFor(page, "!document.querySelector('.img-row.is-dragging-source')", 5000, 'drag finished');
      await sleep(300);
      await page.evaluate("document.querySelector('.c-drag-ghost')?.remove()");

      await mouseHover(page, { x: g.row.cx, y: g.row.cy });
      await sleep(150);
      const kebab = await page.evaluate(`(() => {
        const k = document.querySelector(${JSON.stringify(IMAGE_ROW)}).querySelector('.img-more').getBoundingClientRect();
        return { x: k.left + k.width / 2, y: k.top + k.height / 2 };
      })()`);
      await mousePress(page, kebab);
      await mouseMove(page, kebab, { x: kebab.x + 40, y: kebab.y }, 6);
      const kebabDrag = await page.evaluate(`(() => ({
        ghost: !!document.querySelector('.c-drag-ghost'),
        source: !!document.querySelector('.img-row.is-dragging-source'),
      }))()`);
      await mouseRelease(page, { x: kebab.x + 40, y: kebab.y });
      check('W9 a press on the kebab never starts the app drag',
        kebabDrag.ghost === false && kebabDrag.source === false, JSON.stringify(kebabDrag));
    },
  },
  {
    name: 'W9 the filename keeps its width while the kebab takes 24px',
    async run(page) {
      const rest = await page.evaluate(`(() => {
        const row = document.querySelector(${JSON.stringify(IMAGE_ROW)});
        const name = row.querySelector('.img-name');
        return { width: name.getBoundingClientRect().width, row: row.getBoundingClientRect().width };
      })()`);
      const g = await rowGeometry(page);
      await mouseHover(page, { x: g.row.cx, y: g.row.cy });
      await sleep(250);
      const hovered = await page.evaluate(`(() => {
        const row = document.querySelector(${JSON.stringify(IMAGE_ROW)});
        const name = row.querySelector('.img-name');
        const kebab = row.querySelector('.img-more');
        const k = kebab.getBoundingClientRect();
        return { width: name.getBoundingClientRect().width, kebab: k.width,
                 actions: row.querySelectorAll('.img-action').length };
      })()`);
      // Three 24px buttons + 2px margins took ~78px; one 24px kebab + margin
      // takes 26px, so the name may only lose those 26px on hover.
      check('W9 the filename keeps at least 85px with the kebab revealed',
        hovered.width >= 85 && rest.width - hovered.width <= 28,
        `rest=${rest.width.toFixed(1)} hover=${hovered.width.toFixed(1)} row=${rest.row.toFixed(1)}`);
      check('W9 the revealed control is one 24px kebab',
        hovered.kebab === 24 && hovered.actions === 1,
        `kebab=${hovered.kebab} actions=${hovered.actions}`);
    },
  },
  {
    name: 'W9 trash rows keep their two buttons (D3)',
    async run(page) {
      await page.evaluate("document.getElementById('trashToggleBtn').click()");
      await waitFor(page, "document.getElementById('trashToggleBtn').getAttribute('aria-pressed') === 'true'", 6000, 'trash view');
      await waitFor(page, "!!document.querySelector('#imageListInner .trash-row[data-image-id]')", 10000, 'trash rows');
      const rows = await page.evaluate(`(() => {
        const rows = Array.from(document.querySelectorAll('#imageListInner .trash-row[data-image-id]'));
        return rows.map((row) => ({
          acts: row.querySelectorAll('.trash-act').length,
          kebab: !!row.querySelector('.img-more'),
        }));
      })()`);
      check('W9 trash rows keep two buttons and no kebab',
        rows.length > 0 && rows.every((row) => row.acts === 2 && row.kebab === false),
        `rows=${rows.length} first=${JSON.stringify(rows[0])}`);
      await page.evaluate("document.getElementById('trashToggleBtn').click()");
      await waitFor(page, "document.getElementById('trashToggleBtn').getAttribute('aria-pressed') === 'false'", 6000, 'trash closed');
    },
  },
  {
    name: 'W5 the settings download select opens the shared glass listbox',
    async run(page) {
      await page.evaluate('void window.openSettings()');
      await waitFor(page,
        "document.getElementById('settingsModal').classList.contains('open')",
        8000, 'settings modal open');
      await sleep(350);   // the dialog drops in; measure the trigger once it settled

      const closed = await selectMenuState(page, 'downloadFamily');
      check('W5 the download select is a listbox trigger over the hidden native select',
        closed.trigger === true && closed.expanded === 'false' && closed.menuOpen === false
          && closed.nativeDisplay === 'none' && closed.namedBy === 'downloadFamily-label',
        JSON.stringify(closed));

      const trigger = await selectTriggerCentre(page, 'downloadFamily');
      check('W5 the trigger fills the kit row',
        Boolean(trigger) && trigger.width >= trigger.rootWidth - 1 && trigger.height > 0,
        JSON.stringify(trigger));
      if (!trigger) return;
      await clickAt(page, trigger);

      const open = await selectMenuState(page, 'downloadFamily');
      const radius = parseFloat(open.radius);
      check('W5 the popup is the rounded glass listbox, not the platform menu',
        open.menuOpen === true && open.role === 'listbox' && radius > 0
          && /blur/.test(open.blur) && open.portaled === true,
        JSON.stringify({ radius: open.radius, blur: open.blur, role: open.role, portaled: open.portaled }));
      check('W5 the menu lists exactly the three family options',
        open.options.join(',') === 'v8,v11,v26', JSON.stringify(open.options));
      check('W5 the trigger reports itself expanded', open.expanded === 'true');

      const option = await selectOptionCentre(page, 'v11');
      if (option) await clickAt(page, option);
      const picked = await selectMenuState(page, 'downloadFamily');
      check('W5 choosing YOLO11 writes the hidden select and the trigger text',
        picked.nativeValue === 'v11' && picked.text === 'YOLO11'
          && picked.menuOpen === false && picked.expanded === 'false',
        JSON.stringify({ value: picked.nativeValue, text: picked.text, open: picked.menuOpen }));

      await clickAt(page, await selectTriggerCentre(page, 'downloadFamily'));
      await press(page, 'Escape');
      const escaped = await page.evaluate(`(() => {
        const select = document.getElementById('downloadFamily');
        const trigger = select.closest('.custom-select').querySelector('.custom-select-trigger');
        const menu = Array.from(document.querySelectorAll('.custom-select-menu'))
          .find((el) => getComputedStyle(el).display !== 'none');
        return {
          menuOpen: Boolean(menu),
          focus: document.activeElement === trigger,
          expanded: trigger.getAttribute('aria-expanded'),
          modal: document.getElementById('settingsModal').classList.contains('open'),
        };
      })()`);
      check('W5 Escape closes the listbox and returns focus to its trigger',
        escaped.menuOpen === false && escaped.focus === true && escaped.expanded === 'false'
          && escaped.modal === true,
        JSON.stringify(escaped));

      // Keyboard: Enter opens the listbox, ArrowDown moves, Enter commits.
      // `text: '\r'` is what a real Enter key event carries; the W2a keyboard
      // guard stops the keydown at the document and leaves the activation to
      // the platform, so the click (detail 0) is the path the listbox sees.
      await focusTrigger(page, 'downloadFamily');
      await press(page, 'Enter', { text: '\r' });
      const opened = await selectMenuState(page, 'downloadFamily');
      check('W5 Enter opens the listbox from the keyboard',
        opened.menuOpen === true && opened.expanded === 'true',
        JSON.stringify({ open: opened.menuOpen, expanded: opened.expanded }));
      await press(page, 'ArrowDown');
      await press(page, 'Enter', { text: '\r' });
      const committed = await selectMenuState(page, 'downloadFamily');
      check('W5 ArrowDown then Enter commits the active option',
        committed.nativeValue === 'v26' && committed.text === 'YOLO26'
          && committed.menuOpen === false,
        JSON.stringify({ value: committed.nativeValue, text: committed.text }));

      // Leave the row as it was found (the modal is not saved).
      await clickAt(page, await selectTriggerCentre(page, 'downloadFamily'));
      const back = await selectOptionCentre(page, 'v8');
      if (back) await clickAt(page, back);
      const restored = await selectMenuState(page, 'downloadFamily');
      check('W5 the download row is restored to YOLOv8',
        restored.nativeValue === 'v8' && restored.text === 'YOLOv8',
        JSON.stringify({ value: restored.nativeValue, text: restored.text }));
      await page.evaluate('void window.closeSettings()');
    },
  },
  {
    name: 'W5 the training row uses the same listbox',
    async run(page) {
      await page.evaluate('void window.openTrainModal()');
      await waitFor(page,
        "document.getElementById('trainModal').classList.contains('open')",
        8000, 'training modal open');
      await sleep(350);   // the dialog drops in; measure the trigger once it settled

      const closed = await selectMenuState(page, 'trainFamily');
      check('W5 the training select is a listbox trigger over the hidden native select',
        closed.trigger === true && closed.expanded === 'false' && closed.nativeDisplay === 'none'
          && closed.namedBy === 'trainFamily-label',
        JSON.stringify(closed));

      const trigger = await selectTriggerCentre(page, 'trainFamily');
      if (!trigger) return check('W5 the training trigger is rendered', false, 'no trigger');
      await clickAt(page, trigger);
      const open = await selectMenuState(page, 'trainFamily');
      check('W5 the training popup is the same rounded glass listbox',
        open.menuOpen === true && parseFloat(open.radius) > 0 && /blur/.test(open.blur)
          && open.portaled === true,
        JSON.stringify({ radius: open.radius, blur: open.blur }));
      check('W5 the training menu lists all four family options',
        open.options.join(',') === 'v8,v11,v26,__active__', JSON.stringify(open.options));

      const option = await selectOptionCentre(page, 'v11');
      if (option) await clickAt(page, option);
      const picked = await selectMenuState(page, 'trainFamily');
      check('W5 choosing YOLO11 in the training row writes the hidden select',
        picked.nativeValue === 'v11' && picked.text === 'YOLO11'
          && picked.menuOpen === false && picked.nativeDisplay === 'none',
        JSON.stringify({ value: picked.nativeValue, text: picked.text, display: picked.nativeDisplay }));

      await clickAt(page, await selectTriggerCentre(page, 'trainFamily'));
      await press(page, 'Escape');
      const escaped = await selectMenuState(page, 'trainFamily');
      check('W5 Escape in the training row keeps the dialog open',
        escaped.menuOpen === false && escaped.expanded === 'false'
          && await page.evaluate("document.getElementById('trainModal').classList.contains('open')"),
        JSON.stringify({ open: escaped.menuOpen, value: escaped.nativeValue }));

      // Back to YOLOv8 so the dialog is as it was found.
      await clickAt(page, await selectTriggerCentre(page, 'trainFamily'));
      const back = await selectOptionCentre(page, 'v8');
      if (back) await clickAt(page, back);
      const restored = await selectMenuState(page, 'trainFamily');
      check('W5 the training row is restored to YOLOv8',
        restored.nativeValue === 'v8' && restored.text === 'YOLOv8',
        JSON.stringify({ value: restored.nativeValue, text: restored.text }));
      await page.evaluate('void window.closeTrainModal()');
    },
  },
  {
    name: 'W5 every select keeps one wrapper, one trigger and its own menu',
    async run(page) {
      const shape = await page.evaluate(`(() => {
        const selects = Array.from(document.querySelectorAll('select'));
        return {
          total: selects.length,
          multi: selects.filter((s) => s.multiple).length,
          broken: selects.map((select) => {
            const wrap = select.closest('.custom-select');
            const trigger = wrap && wrap.querySelector('.custom-select-trigger');
            const menuId = trigger && trigger.getAttribute('aria-controls');
            const label = select.closest('.c-select')
              && select.closest('.c-select').querySelector('.c-select__label');
            return {
              id: select.id || select.name || select.className,
              multiple: select.multiple === true,
              customized: select.dataset.customized === '1',
              wraps: wrap ? 1 : 0,
              triggers: wrap ? wrap.querySelectorAll('.custom-select-trigger').length : 0,
              controls: Boolean(menuId),
              labelFor: label ? label.getAttribute('for') : '',
              triggerId: trigger ? trigger.id : '',
            };
          }).filter((item) => {
            // P2-104: a native multi-select is left alone on purpose (the
            // listbox commits one option), so it is not a broken select.
            if (item.multiple && !item.customized) return false;
            return !item.customized || item.wraps !== 1 || item.triggers !== 1
              || !item.controls || (item.labelFor !== '' && item.labelFor !== item.triggerId);
          }),
        };
      })()`);
      check('W5 every select on the page is enhanced exactly once',
        shape.broken.length === 0,
        `selects=${shape.total} native-multi=${shape.multi} broken=${JSON.stringify(shape.broken)}`);

      // The users modal holds a plain legacy select upgraded by initCustomSelects.
      await page.evaluate('void window.openUsersModal()');
      await waitFor(page,
        "document.getElementById('usersModal').classList.contains('open')",
        8000, 'users modal open');
      const trigger = await selectTriggerCentre(page, 'newUserRole');
      check('W5 the legacy user-role select exposes a listbox trigger', Boolean(trigger),
        JSON.stringify(trigger));
      if (!trigger) return;
      const value = await page.evaluate(`(() => {
        window.__roleChanges = [];
        document.getElementById('newUserRole').addEventListener('change', (e) => {
          window.__roleChanges.push(e.target.value);
        });
        return document.getElementById('newUserRole').value;
      })()`);
      await clickAt(page, trigger);
      const open = await selectMenuState(page, 'newUserRole');
      check('W5 the legacy role menu lists its four options',
        open.menuOpen === true && open.options.join(',') === 'annotator,reviewer,manager,admin',
        JSON.stringify(open.options));
      const same = await selectOptionCentre(page, value);
      if (same) await clickAt(page, same);
      const after = await page.evaluate(`(() => ({
        value: document.getElementById('newUserRole').value,
        changes: window.__roleChanges,
        menuOpen: Array.from(document.querySelectorAll('.custom-select-menu'))
          .some((m) => getComputedStyle(m).display !== 'none'),
      }))()`);
      check('W5 choosing the same role fires one change and keeps the value',
        after.value === value && after.changes.length === 1
          && after.changes[0] === value && after.menuOpen === false,
        JSON.stringify(after));

      // The trigger name must come from the label the markup already has, not
      // from the generic `common.select` fallback, and it must stay live for a
      // locale switch (`aria-labelledby` reads the label's current text).
      const names = await page.evaluate(`(() => {
        const nameOf = (id) => {
          const select = document.getElementById(id);
          const trigger = select.closest('.custom-select').querySelector('.custom-select-trigger');
          const labelledby = trigger.getAttribute('aria-labelledby');
          const target = labelledby ? document.getElementById(labelledby) : null;
          trigger.focus();
          return {
            labelledby,
            resolved: target ? target.textContent.trim() : '',
            focused: document.activeElement === trigger,
            aria: trigger.getAttribute('aria-label') || '',
            selectAria: select.getAttribute('aria-label') || '',
          };
        };
        const roleLabel = document.querySelector('label[for="newUserRole"]');
        return {
          role: nameOf('newUserRole'),
          behavior: nameOf('behaviorSelect'),
          roleLabelText: roleLabel ? roleLabel.textContent.trim() : '',
        };
      })()`);
      check('W5 the trigger is named by the select label, not a generic fallback',
        names.role.focused === true && names.role.resolved !== ''
          && names.role.resolved === names.roleLabelText && names.role.aria === ''
          && !names.behavior.labelledby && names.behavior.aria !== ''
          && names.behavior.aria === names.behavior.selectAria,
        JSON.stringify(names));
      await page.evaluate('void window.closeUsersModal()');
      await waitFor(page,
        "!document.getElementById('usersModal').classList.contains('open')",
        8000, 'users modal closed');
    },
  },
  {
    name: 'W7 Enter confirms the SAM preview, Escape discards it',
    async run(page) {
      // The preview box is rendered by `_renderSamPreview` only after a real
      // SAM predict, so the DOM node it creates is injected here and the three
      // handlers are stubbed with counters. `acceptAndNext` is the branch Enter
      // must NOT reach once a preview is on screen.
      //
      // Measured on Chrome 158: `window.samPreview` also resolves the element
      // through named access while it is attached, so the old guard fired by
      // accident. The guard now reads the node explicitly, and these checks pin
      // the behaviour the two keys must have either way.
      const layer = await page.evaluate(`(() => {
        window.__w7saved = {
          confirm: window._confirmSamPreview,
          clear: window._clearSamPreview,
          accept: window.acceptAndNext,
        };
        window.__w7 = { confirm: 0, clear: 0, accept: 0 };
        window._confirmSamPreview = () => { window.__w7.confirm += 1; };
        window._clearSamPreview = () => { window.__w7.clear += 1; };
        window.acceptAndNext = () => { window.__w7.accept += 1; };
        return !!document.getElementById('boxes');
      })()`);
      check('W7 the canvas layer the preview is appended to exists', layer === true,
        `#boxes=${layer}`);
      const counters = () => page.evaluate(
        '({ confirm: window.__w7.confirm, clear: window.__w7.clear, accept: window.__w7.accept })');
      const reset = () => page.evaluate(`(() => {
        window.__w7 = { confirm: 0, clear: 0, accept: 0 };
        return true;
      })()`);

      // Control: with no preview on screen Enter is still accept-and-next — the
      // branch that must never run while a preview is shown.
      await press(page, 'Enter');
      const control = await counters();
      check('W7 without a preview Enter is still accept-and-next',
        control.accept === 1 && control.confirm === 0 && control.clear === 0,
        JSON.stringify(control));

      await page.evaluate(`(() => {
        const el = document.createElement('div');
        el.id = 'samPreview';
        el.className = 'box sam-preview';
        document.getElementById('boxes').appendChild(el);
        return true;
      })()`);
      await reset();
      await press(page, 'Enter');
      const confirm = await counters();
      check('W7 Enter with a preview confirms it and does not accept-and-next',
        confirm.confirm === 1 && confirm.accept === 0, JSON.stringify(confirm));

      await reset();
      await press(page, 'Escape');
      const escape = await counters();
      check('W7 Escape with a preview discards it and does not accept-and-next',
        escape.clear === 1 && escape.confirm === 0 && escape.accept === 0,
        JSON.stringify(escape));

      // Leave the page as it was found: the stubbed handlers back, no preview.
      const restored = await page.evaluate(`(() => {
        const el = document.getElementById('samPreview');
        if (el) el.remove();
        window._confirmSamPreview = window.__w7saved.confirm;
        window._clearSamPreview = window.__w7saved.clear;
        window.acceptAndNext = window.__w7saved.accept;
        return typeof window._confirmSamPreview === 'function'
          && typeof window._clearSamPreview === 'function'
          && typeof window.acceptAndNext === 'function'
          && !document.getElementById('samPreview');
      })()`);
      check('W7 the scenario restores the three handlers and the empty layer',
        restored === true, `restored=${restored}`);
    },
  },
  {
    name: 'W7 Enter after a SAM click confirms, not toggles SAM off',
    async run(page) {
      // The owner's exact state, model-free: `/sam_predict` is answered in the
      // page, so the real preview path runs (module state + `_renderSamPreview`)
      // and nothing is inferred or written.
      await openFirstImage(page);
      await stubSamPredict(page);
      const before = await page.evaluate(`(() => {
        window.__w7boxes = JSON.parse(JSON.stringify(window.State.boxes));
        return { count: window.State.boxes.length, id: window.State.currentImageId };
      })()`);

      // 1. Press the SAM toggle with the mouse, then click the photo. The canvas
      //    cancels `pointerdown`, so the focus never leaves the button — the
      //    state in which Enter used to activate it and switch SAM off.
      await page.evaluate('window.setSamMode(false);');
      const samBtn = await page.evaluate(`(() => {
        const r = document.getElementById('samBtn').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await clickAt(page, samBtn);
      const pressed = await samState(page);
      check('W7 the SAM toggle keeps the focus after the press',
        pressed.samMode === true && pressed.active === 'samBtn',
        JSON.stringify({ samMode: pressed.samMode, active: pressed.active }));

      const point = await emptyCanvasPoint(page);
      if (!point) return check('W7 a photo point can be clicked in SAM mode', false, 'no free canvas point');
      await clickAt(page, point);
      const preview = await samState(page);
      check('W7 the SAM click renders the preview and the focus stays on the toggle',
        preview.preview === true && preview.inLayer === true && preview.active === 'samBtn',
        JSON.stringify(preview));

      // 2. Enter on the focused toggle: the preview is confirmed and SAM mode
      //    stays on. Before the guard exception this clicked the toggle.
      await stubSamKeys(page);
      await pressEnter(page);
      const enter = await samKeyCounters(page);
      const afterEnter = await samState(page);
      check('W7 Enter at the focused toggle confirms and keeps SAM mode on',
        enter.confirm === 1 && enter.accept === 0
          && afterEnter.samMode === true && afterEnter.pressed === 'true',
        JSON.stringify({ ...enter, ...afterEnter }));

      // 3. H3: a repaint used to delete the preview node and strand the module
      //    state, so Enter fell through to accept-and-next.
      const repaint = await page.evaluate(`(() => {
        const el = document.getElementById('samPreview');
        const before = el
          ? { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height }
          : null;
        window.renderBoxes();
        const back = document.querySelector('#boxes #samPreview');
        return {
          before,
          after: back
            ? { left: back.style.left, top: back.style.top, width: back.style.width, height: back.style.height }
            : null,
          count: document.querySelectorAll('#samPreview').length,
        };
      })()`);
      check('W7 a repaint re-appends the pending SAM preview in place',
        repaint.after !== null && repaint.count === 1
          && JSON.stringify(repaint.before) === JSON.stringify(repaint.after),
        JSON.stringify(repaint));

      await resetSamKeyCounters(page);
      await pressEnter(page);
      const afterRepaint = await samKeyCounters(page);
      check('W7 after the repaint Enter still confirms instead of accepting and moving on',
        afterRepaint.confirm === 1 && afterRepaint.accept === 0, JSON.stringify(afterRepaint));

      // 4. Space keeps its native activation: it must still press the toggle.
      await resetSamKeyCounters(page);
      await press(page, 'Space');
      const afterSpace = await samState(page);
      const space = await samKeyCounters(page);
      check('W7 Space on the focused toggle still activates it (the exception is Enter-only)',
        afterSpace.samMode === false && afterSpace.pressed === 'false'
          && space.confirm === 0 && space.accept === 0,
        JSON.stringify({ ...space, ...afterSpace }));

      // Space switched SAM off, and `setSamMode(false)` clears the preview from
      // inside main.js (the stubbed `window._clearSamPreview` cannot stop that),
      // so the dialog and overflow checks below build a fresh one.
      await page.evaluate('window.setSamMode(true)');
      const point2 = await emptyCanvasPoint(page);
      if (!point2) return check('W7 a photo point can be clicked in SAM mode', false, 'no free canvas point');
      await clickAt(page, point2);

      // 5. An open dialog owns Enter: the key activates the dialog's own control
      //    and never reaches the SAM guard.
      await page.evaluate(`(() => {
        window.setSamMode(true);
        window.__w7clicks = [];
        document.addEventListener('click', (e) => {
          const el = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
          window.__w7clicks.push({
            action: el ? el.dataset.action : '',
            detail: e.detail,
            trusted: e.isTrusted,
          });
        }, true);
        window.openShortcuts();
        return true;
      })()`);
      await sleep(450);
      const modalBefore = await page.evaluate(`({
        open: document.getElementById('shortcutsModal').classList.contains('open'),
        stack: (window.MODAL_STACK || []).length,
        preview: !!document.getElementById('samPreview'),
      })`);
      await resetSamKeyCounters(page);
      await pressEnter(page);
      const modalKeys = await samKeyCounters(page);
      const modal = await page.evaluate(`(() => ({
        open: document.getElementById('shortcutsModal').classList.contains('open'),
        stack: (window.MODAL_STACK || []).length,
        samMode: !!window.samMode,
        clicks: window.__w7clicks,
      }))()`);
      check('W7 with a dialog open Enter stays with the dialog, not with the canvas',
        modalBefore.open === true && modalBefore.stack === 1 && modalBefore.preview === true
          && modalKeys.confirm === 0 && modalKeys.accept === 0
          && modal.open === false && modal.samMode === true
          && modal.clicks.some((c) => c.trusted === true && c.detail === 0),
        JSON.stringify({ modalBefore, modalKeys, modal }));

      // 6. The overflow trigger: same key, same guard, the menu must stay shut.
      await page.evaluate(`(() => {
        window.setSamMode(true);
        document.getElementById('toolbarMoreBtn').focus();
        return true;
      })()`);
      const moreBefore = await page.evaluate(`({
        active: document.activeElement.id,
        expanded: document.getElementById('toolbarMoreBtn').getAttribute('aria-expanded'),
        hidden: document.getElementById('toolbarMoreMenu').hidden,
        preview: !!document.getElementById('samPreview'),
      })`);
      await resetSamKeyCounters(page);
      await pressEnter(page);
      const more = await samKeyCounters(page);
      const moreAfter = await page.evaluate(`({
        expanded: document.getElementById('toolbarMoreBtn').getAttribute('aria-expanded'),
        hidden: document.getElementById('toolbarMoreMenu').hidden,
        samMode: !!window.samMode,
      })`);
      check('W7 Enter on the overflow trigger confirms and leaves its menu shut',
        moreBefore.active === 'toolbarMoreBtn' && moreBefore.preview === true
          && moreBefore.hidden === true && more.confirm === 1 && more.accept === 0
          && moreAfter.hidden === true && moreAfter.expanded === 'false'
          && moreAfter.samMode === true,
        JSON.stringify({ moreBefore, more, moreAfter }));

      // Leave the page as found: real handlers, real fetch, no preview, no mode.
      const restored = await page.evaluate(`(() => {
        window._confirmSamPreview = window.__w7saved2.confirm;
        window._clearSamPreview = window.__w7saved2.clear;
        window.acceptAndNext = window.__w7saved2.accept;
        if (window.__samFetch) window.fetch = window.__samFetch;
        window.setSamMode(false);
        window._clearSamPreview();
        if (typeof window.markClean === 'function') window.markClean();
        return {
          preview: !!document.getElementById('samPreview'),
          samMode: !!window.samMode,
          stack: (window.MODAL_STACK || []).length,
          sameBoxes: JSON.stringify(window.State.boxes) === JSON.stringify(window.__w7boxes),
          fetchRestored: window.fetch === window.__samFetch,
        };
      })()`);
      await sleep(300);
      check('W7 the scenario leaves no preview, no SAM mode and the same annotations',
        restored.preview === false && restored.samMode === false && restored.stack === 0
          && restored.sameBoxes === true && restored.fetchRestored === true,
        JSON.stringify({ ...restored, opened: before.count }));
    },
  },
  {
    name: 'W7 switching the image drops the pending preview (audit P1)',
    async run(page) {
      // `renderBoxes()` re-appends a pending preview (W7). A repaint caused by an
      // image switch used to carry the previous image's bbox onto the new photo,
      // and Enter is routed to `_confirmSamPreview`, which stores the box into
      // the image on screen: a resurrected node writes a wrong annotation.
      await openFirstImage(page);
      await stubSamPredict(page);
      await page.evaluate('window.setSamMode(false); window.setSamMode(true);');
      const point = await emptyCanvasPoint(page);
      if (!point) return check('W7 a stubbed preview is pending on the first image', false, 'no free canvas point');
      await clickAt(page, point);
      await sleep(250);
      const STALE = { x: 0.25, y: 0.3, w: 0.2, h: 0.25 };   // the stub's `/sam_predict` bbox
      const onA = await page.evaluate(`(() => {
        const el = document.getElementById('samPreview');
        return {
          id: window.State.currentImageId,
          preview: !!el,
          box: el ? { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height } : null,
          rows: Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
            .map((r) => Number(r.dataset.imageId)),
        };
      })()`);
      check('W7 a stubbed SAM preview is pending on the first image',
        onA.preview === true && onA.box !== null, JSON.stringify(onA));

      const otherId = (onA.rows || []).find((id) => id !== onA.id);
      if (!otherId) {
        await page.evaluate('window.setSamMode(false)');
        return check('W7 a second image row exists to switch to', false, `rows=${JSON.stringify(onA.rows)}`);
      }

      // The auditor's mouse path: a row click runs `selectImage` on another id.
      await page.evaluate(
        `document.querySelector('#imageListInner .img-row[data-image-id="${otherId}"]').click()`);
      await waitFor(page, `window.State.currentImageId === ${otherId}`, 10000, 'second image');
      await sleep(800);
      const onB = await page.evaluate(`(() => {
        window.renderBoxes();   // a repaint on the new image must not resurrect it either
        return {
          id: window.State.currentImageId,
          preview: !!document.getElementById('samPreview'),
          previews: document.querySelectorAll('#samPreview').length,
          boxes: window.State.boxes.length,
          stale: window.State.boxes.some((b) => b.x === ${STALE.x} && b.y === ${STALE.y}
            && b.w === ${STALE.w} && b.h === ${STALE.h}),
        };
      })()`);
      check('W7 the switch drops the pending preview and no repaint brings it back',
        onB.id === otherId && onB.preview === false && onB.previews === 0 && onB.stale === false,
        JSON.stringify({ switched: `${onA.id} -> ${onB.id}`, ...onB }));

      // Enter from the toggle's focus — the key this stage routes to the confirm
      // — must add nothing: no stale box, no confirm call, no write.
      const before = await page.evaluate(`(() => {
        window.__w7e = { confirm: 0, accept: 0 };
        window.__w7saved3 = { confirm: window._confirmSamPreview, accept: window.acceptAndNext };
        window._confirmSamPreview = () => {
          window.__w7e.confirm += 1;
          window.__w7saved3.confirm();   // the real handler: a box would appear
        };
        window.acceptAndNext = () => { window.__w7e.accept += 1; };
        window.__w7count = window.State.boxes.length;
        document.getElementById('samBtn').focus();
        return { boxes: window.State.boxes.length, active: document.activeElement.id };
      })()`);
      const serverBefore = await serverAnnotations(page);
      await pressEnter(page);
      const onToggle = await page.evaluate(`({
        keys: window.__w7e,
        boxes: window.State.boxes.length,
        stale: window.State.boxes.some((b) => b.x === ${STALE.x} && b.y === ${STALE.y}),
        preview: !!document.getElementById('samPreview'),
      })`);
      check('W7 Enter on the toggle after the switch confirms nothing and adds no box',
        before.active === 'samBtn' && onToggle.keys.confirm === 0
          && onToggle.boxes === before.boxes && onToggle.stale === false,
        JSON.stringify({ before, onToggle }));

      // The router itself is alive: with the focus off the toggle and no preview
      // on screen Enter is still accept-and-next (stubbed here, nothing moves).
      await page.evaluate('document.activeElement.blur()');
      await pressEnter(page);
      const onBody = await page.evaluate(`({
        keys: window.__w7e,
        boxes: window.State.boxes.length,
        stale: window.State.boxes.some((b) => b.x === ${STALE.x} && b.y === ${STALE.y}),
      })`);
      check('W7 with no preview on screen Enter is accepted and next, never the stale confirm',
        onBody.keys.accept === 1 && onBody.keys.confirm === 0
          && onBody.boxes === before.boxes && onBody.stale === false,
        JSON.stringify(onBody));

      // A fresh preview on the image on screen, for the two P2 key guards.
      await page.evaluate('window.setSamMode(true)');
      const point2 = await emptyCanvasPoint(page);
      if (!point2) return check('W7 a preview can be created on the image on screen', false, 'no free canvas point');
      await clickAt(page, point2);
      await sleep(250);

      // Audit P2: the SAM guard ran before the input/textarea bail-out, so Enter
      // in a text field confirmed the preview box from inside the field.
      const typing = await page.evaluate(`(() => {
        window.__w7e.confirm = 0; window.__w7e.accept = 0;
        document.getElementById('searchInput').focus();
        return { active: document.activeElement.id, preview: !!document.getElementById('samPreview') };
      })()`);
      await pressEnter(page);
      const inField = await page.evaluate(`({
        confirm: window.__w7e.confirm,
        accept: window.__w7e.accept,
        active: document.activeElement.id,
        boxes: window.State.boxes.length,
        preview: !!document.getElementById('samPreview'),
      })`);
      check('W7 Enter in the sidebar search field is not the SAM confirm',
        typing.preview === true && typing.active === 'searchInput'
          && inField.confirm === 0 && inField.active === 'searchInput'
          && inField.boxes === before.boxes && inField.preview === true,
        JSON.stringify({ typing, inField }));

      // Audit P2: Escape with a modal open cleared the preview and left the
      // dialog open; an open dialog owns Escape, the preview stays for the next
      // Escape to discard.
      await page.evaluate('window.openSettings()');
      await sleep(450);
      const settings = await page.evaluate(`({
        stack: (window.MODAL_STACK || []).length,
        open: document.getElementById('settingsModal').classList.contains('open'),
        preview: !!document.getElementById('samPreview'),
      })`);
      await press(page, 'Escape');
      const afterSettingsEsc = await page.evaluate(`({
        stack: (window.MODAL_STACK || []).length,
        open: document.getElementById('settingsModal').classList.contains('open'),
        preview: !!document.getElementById('samPreview'),
      })`);
      check('W7 Escape with a settings dialog open closes the dialog, not the preview',
        settings.open === true && settings.preview === true
          && afterSettingsEsc.open === false && afterSettingsEsc.stack === 0
          && afterSettingsEsc.preview === true,
        JSON.stringify({ settings, afterSettingsEsc }));
      // Closing the dialog returned the focus to the search field; a text field
      // owns Escape (the bail-out below the SAM guard), so blur first.
      await page.evaluate('document.activeElement && document.activeElement.blur()');
      await press(page, 'Escape');
      const afterPreviewEsc = await page.evaluate(`({
        preview: !!document.getElementById('samPreview'),
        stack: (window.MODAL_STACK || []).length,
        open: document.getElementById('settingsModal').classList.contains('open'),
      })`);
      check('W7 the next Escape discards the preview and opens no dialog',
        afterPreviewEsc.preview === false && afterPreviewEsc.stack === 0 && afterPreviewEsc.open === false,
        JSON.stringify(afterPreviewEsc));

      // Leave the page as found: real handlers, real fetch, no preview, no SAM
      // mode, the boxes this image loaded, and not dirty.
      const restored = await page.evaluate(`(() => {
        window._confirmSamPreview = window.__w7saved3.confirm;
        window.acceptAndNext = window.__w7saved3.accept;
        if (window.__samFetch) window.fetch = window.__samFetch;
        window.setSamMode(false);
        window._clearSamPreview();
        window.State.boxes.length = window.__w7count;
        window.State.selectedIndex = -1;
        window.State.multiSelected.clear();
        window.renderBoxes();
        if (typeof window.markClean === 'function') window.markClean();
        return {
          preview: !!document.getElementById('samPreview'),
          samMode: !!window.samMode,
          boxes: window.State.boxes.length,
          fetchRestored: window.fetch === window.__samFetch,
        };
      })()`);
      await sleep(300);
      check('W7 the switch scenario leaves no preview, no SAM mode and the same annotations',
        restored.preview === false && restored.samMode === false && restored.fetchRestored === true
          && restored.boxes === before.boxes,
        JSON.stringify({ ...restored, opened: before.boxes }));
      const serverAfter = await serverAnnotations(page);
      check('W7 no annotation write reached the server from the stale preview',
        JSON.stringify(serverAfter) === JSON.stringify(serverBefore),
        `before=${JSON.stringify(serverBefore)} after=${JSON.stringify(serverAfter)}`);
    },
  },
  {
    name: 'W7 an in-flight SAM predict is aborted when the image changes',
    async run(page) {
      // A predict still running when the user switches images used to paint its
      // bbox on the new photo. `selectImage` clears the preview, which also
      // aborts the request, and the handler re-checks the captured image id in
      // case the abort and a resolved response race.
      await openFirstImage(page);
      const deferred = await page.evaluate(`(() => {
        const realFetch = window.fetch;
        window.__w7d = { realFetch, signal: null, resolve: null, started: false, body: null, cancel: null };
        window.fetch = (url, opts) => {
          const href = String(url);
          if (href.includes('/sam_cancel')) {
            const body = opts && opts.body ? JSON.parse(opts.body) : null;
            window.__w7d.cancel = { url: href, body };
            return realFetch(url, opts).then((res) => {
              window.__w7d.cancel.status = res.status;
              return res;
            });
          }
          if (!href.includes('/sam_predict')) return realFetch(url, opts);
          window.__w7d.signal = opts && opts.signal;
          window.__w7d.body = opts && opts.body ? JSON.parse(opts.body) : null;
          window.__w7d.started = true;
          return new Promise((resolve) => {
            window.__w7d.resolve = () => resolve(new Response(JSON.stringify({
              found: true, bbox: { x: 0.25, y: 0.3, w: 0.2, h: 0.25 }, mask: null, score: 0.93,
            }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
          });
        };
        window.__w7d.image = window.State.currentImageId;
        return true;
      })()`);
      check('W7 the in-flight stub replaced fetch', deferred === true);

      await page.evaluate('window.setSamMode(false); window.setSamMode(true);');
      const point = await emptyCanvasPoint(page);
      if (!point) return check('W7 an in-flight predict can be started', false, 'no free canvas point');
      await clickAt(page, point);
      await waitFor(page, 'window.__w7d.started === true', 5000, 'predict issued');
      const issued = await page.evaluate(`({
        image: window.State.currentImageId,
        hasSignal: !!(window.__w7d.signal && typeof window.__w7d.signal.addEventListener === 'function'),
        aborted: window.__w7d.signal ? window.__w7d.signal.aborted : null,
        requestId: window.__w7d.body ? window.__w7d.body.request_id : null,
        preview: !!document.getElementById('samPreview'),
      })`);
      check('W7 the predict carries an abort signal, a request id and is still in flight',
        issued.hasSignal === true && issued.aborted === false && issued.preview === false
          && typeof issued.requestId === 'string' && issued.requestId.length > 0,
        JSON.stringify(issued));

      const otherId = await page.evaluate(`(() => {
        const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
          .map((r) => Number(r.dataset.imageId));
        return rows.find((i) => i !== window.State.currentImageId) || null;
      })()`);
      if (!otherId) {
        return check('W7 a second image row exists for the in-flight check', false, 'no second row');
      }
      await page.evaluate(
        `document.querySelector('#imageListInner .img-row[data-image-id="${otherId}"]').click()`);
      await waitFor(page, `window.State.currentImageId === ${otherId}`, 10000, 'second image');
      await sleep(800);
      const switched = await page.evaluate(`({
        image: window.State.currentImageId,
        aborted: window.__w7d.signal ? window.__w7d.signal.aborted : null,
        preview: !!document.getElementById('samPreview'),
        boxes: window.State.boxes.length,
      })`);
      check('W7 the image switch aborts the in-flight request',
        switched.image === otherId && switched.aborted === true && switched.preview === false,
        JSON.stringify({ switched: `${issued.image} -> ${switched.image}`, ...switched }));

      // The client half: the abort posts `/sam_cancel` for the very id the
      // predict carried, right before the controller is dropped. The check
      // asserts that id (URL + body) and records the route's status in its
      // detail; it does not assert the status. The route's own contract
      // (guards, 200 shape, the two predict answers) is pinned by
      // `tests/test_sam_cancel.py`. The demo process on :8010 was restarted on
      // 2026-11-29 — the old one had started without `--reload` and answered
      // 404 — so the observed status is `200` (unknown ids are accepted
      // idempotently).
      await waitFor(page, 'window.__w7d.cancel !== null', 8000, 'sam_cancel sent');
      const cancel = await page.evaluate(`({
        cancel: window.__w7d.cancel,
        predictId: window.__w7d.body ? window.__w7d.body.request_id : null,
      })`);
      check('W7 the abort posts /sam_cancel with the predict request id',
        !!cancel.cancel
          && String(cancel.cancel.url).includes(`/api/images/${issued.image}/sam_cancel`)
          && cancel.cancel.body !== null
          && cancel.cancel.body.request_id === cancel.predictId,
        JSON.stringify({ url: cancel.cancel && cancel.cancel.url,
                         requestId: cancel.cancel && cancel.cancel.body && cancel.cancel.body.request_id,
                         predictId: cancel.predictId,
                         status: cancel.cancel && cancel.cancel.status }));

      // The late answer arrives after the switch: it must paint nothing, and a
      // repaint must not bring it back.
      await page.evaluate('window.__w7d.resolve()');
      await sleep(700);
      const settled = await page.evaluate(`(() => {
        const status = document.getElementById('status');
        return {
          image: window.State.currentImageId,
          preview: !!document.getElementById('samPreview'),
          previews: document.querySelectorAll('#samPreview').length,
          boxes: window.State.boxes.length,
          stale: window.State.boxes.some((b) => b.x === 0.25 && b.y === 0.3),
          statusVisible: !!(status && status.classList.contains('visible')),
          error: !!(status && status.classList.contains('error')),
        };
      })()`);
      check('W7 the late response paints nothing and reports no error',
        settled.image === otherId && settled.preview === false && settled.previews === 0
          && settled.stale === false && settled.statusVisible === false && settled.error === false,
        JSON.stringify(settled));

      const armed = await page.evaluate(`(() => {
        window.__w7dx = { confirm: 0 };
        window.__w7dsaved = { confirm: window._confirmSamPreview, accept: window.acceptAndNext };
        window._confirmSamPreview = () => {
          window.__w7dx.confirm += 1;
          window.__w7dsaved.confirm();   // the real handler: a box would appear
        };
        window.acceptAndNext = () => {};
        window.__w7dcut = window.State.boxes.length;
        document.getElementById('samBtn').focus();
        return { boxes: window.State.boxes.length, active: document.activeElement.id };
      })()`);
      const serverBefore = await serverAnnotations(page);
      await pressEnter(page);
      const keys = await page.evaluate(`({
        confirm: window.__w7dx.confirm,
        boxes: window.State.boxes.length,
        stale: window.State.boxes.some((b) => b.x === 0.25 && b.y === 0.3),
        preview: !!document.getElementById('samPreview'),
      })`);
      check('W7 Enter after the aborted predict adds no box and confirms nothing',
        armed.active === 'samBtn' && keys.confirm === 0 && keys.boxes === armed.boxes
          && keys.stale === false && keys.preview === false,
        JSON.stringify({ armed, keys }));

      const repainted = await page.evaluate(`(() => {
        window.renderBoxes();
        return {
          preview: !!document.getElementById('samPreview'),
          previews: document.querySelectorAll('#samPreview').length,
          stale: window.State.boxes.some((b) => b.x === 0.25 && b.y === 0.3),
        };
      })()`);
      check('W7 a repaint does not resurrect the late preview',
        repainted.preview === false && repainted.previews === 0 && repainted.stale === false,
        JSON.stringify(repainted));

      // Leave the page as found: real fetch and handlers, no preview, no mode,
      // this image's annotations, a clean history and not dirty.
      const restored = await page.evaluate(`(() => {
        window._confirmSamPreview = window.__w7dsaved.confirm;
        window.acceptAndNext = window.__w7dsaved.accept;
        window.fetch = window.__w7d.realFetch;
        window.setSamMode(false);
        window._clearSamPreview();
        window.State.boxes.length = window.__w7dcut;
        window.State.selectedIndex = -1;
        window.State.multiSelected.clear();
        window.renderBoxes();
        if (typeof window.resetHistory === 'function') window.resetHistory();
        if (typeof window.markClean === 'function') window.markClean();
        return {
          preview: !!document.getElementById('samPreview'),
          samMode: !!window.samMode,
          fetchRestored: window.fetch === window.__w7d.realFetch,
          boxes: window.State.boxes.length,
        };
      })()`);
      await sleep(300);
      check('W7 the in-flight scenario restores fetch, handlers and annotations',
        restored.preview === false && restored.samMode === false && restored.fetchRestored === true
          && restored.boxes === armed.boxes,
        JSON.stringify(restored));
      const serverAfter = await serverAnnotations(page);
      check('W7 the aborted predict wrote nothing to the server',
        JSON.stringify(serverAfter) === JSON.stringify(serverBefore),
        `before=${JSON.stringify(serverBefore)} after=${JSON.stringify(serverAfter)}`);
    },
  },
  {
    name: 'W8 a new box stops at the photo edge, not in the letterbox band',
    async run(page) {
      await openFirstImage(page);
      // The draws below are made on a cleared canvas so the press cannot land
      // on an existing frame; the loaded annotations are restored at the end.
      const opened = await page.evaluate(`(() => {
        window.__w8 = {
          boxes: JSON.parse(JSON.stringify(window.State.boxes)),
          crop: Object.assign({}, window.State.crop),
        };
        window.State.boxes.length = 0;
        window.State.selectedIndex = -1;
        window.State.multiSelected.clear();
        window.renderBoxes();
        return { count: window.__w8.boxes.length, id: window.State.currentImageId };
      })()`);
      const onServer = await serverAnnotations(page);
      check('W8 the image under test is open', !!opened.id, `image=${opened.id} boxes=${opened.count}`);

      const WIDE = { padX: 0, padY: 140, width: 640, height: 360 };   // cropFromOriginal(1280, 720)
      const TALL = { padX: 140, padY: 0, width: 360, height: 640 };   // cropFromOriginal(720, 1280)
      const EPS = 0.002;

      // 1. 16:9 — the visible photo is y = 0.21875..0.78125 of the 640 space.
      const wideVp = await applyCrop(page, WIDE);
      const wide = cropBounds(WIDE);
      check('W8 the 16:9 crop really hides a letterbox band above and below',
        Math.round(wideVp.height) === WIDE.height && Math.round(wideVp.width) === WIDE.width,
        JSON.stringify({ width: wideVp.width, height: wideVp.height }));

      let start = await emptyCanvasPoint(page);
      if (!start) return check('W8 a draw can start inside the photo', false, 'no empty canvas point');
      // The canvas sits 88.8 px below the page top at 900 px height, so the drag
      // leaves the viewport by all the room there is and ends in the pad.
      const above = { x: start.x + 40, y: Math.max(4, wideVp.top - 130) };
      const up = await drawWith(page, start, above);
      const rawTop = (above.y - wideVp.top + WIDE.padY) / 640;
      check('W8 a drag above the photo stores the top edge, not the hidden band',
        up.added === 1 && up.box.y >= wide.minY - EPS && up.box.y + up.box.h <= wide.maxY + EPS
          && Math.abs(up.box.y - wide.minY) < EPS,
        JSON.stringify({ box: up.box, top: wide.minY, bottom: wide.maxY, unclampedTop: rawTop,
                         aboveViewportPx: Math.round(wideVp.top - above.y) }));

      start = await emptyCanvasPoint(page);
      if (!start) return check('W8 a draw can start inside the photo', false, 'no empty canvas point');
      const below = { x: start.x + 40, y: wideVp.bottom + 130 };
      const down = await drawWith(page, start, below);
      const rawBottom = (below.y - wideVp.top + WIDE.padY) / 640;
      check('W8 a drag below the photo stores the bottom edge, not the hidden band',
        down.added === 1 && down.box.y >= wide.minY - EPS
          && down.box.y + down.box.h <= wide.maxY + EPS
          && Math.abs(down.box.y + down.box.h - wide.maxY) < EPS,
        JSON.stringify({ box: down.box, top: wide.minY, bottom: wide.maxY,
                         unclampedBottom: rawBottom }));

      start = await emptyCanvasPoint(page);
      if (!start) return check('W8 a draw can start inside the photo', false, 'no empty canvas point');
      const inside = await drawWith(page, start, { x: start.x + 60, y: start.y + 60 });
      check('W8 a draw inside the photo keeps the drawn rectangle',
        inside.added === 1
          && Math.abs(inside.box.w * 640 - 60) <= 2 && Math.abs(inside.box.h * 640 - 60) <= 2
          && inside.box.y >= wide.minY - EPS && inside.box.y + inside.box.h <= wide.maxY + EPS,
        JSON.stringify({ box: inside.box, expectedPx: 60 }));

      // 2. 9:16 — the pad is on the sides, so a horizontal drag is the one that
      //    used to reach the hidden band.
      const tallVp = await applyCrop(page, TALL);
      const tall = cropBounds(TALL);
      check('W8 the 9:16 crop really hides a letterbox band left and right',
        Math.round(tallVp.width) === TALL.width && Math.round(tallVp.height) === TALL.height,
        JSON.stringify({ width: tallVp.width, height: tallVp.height }));

      start = await emptyCanvasPoint(page);
      if (!start) return check('W8 a draw can start inside the photo', false, 'no empty canvas point');
      const left = await drawWith(page, start, { x: Math.max(4, tallVp.left - 130), y: start.y + 60 });
      check('W8 a drag left of the photo stops at the photo edge',
        left.added === 1 && Math.abs(left.box.x - tall.minX) < EPS
          && left.box.x + left.box.w <= tall.maxX + EPS,
        JSON.stringify({ box: left.box, left: tall.minX, right: tall.maxX }));

      start = await emptyCanvasPoint(page);
      if (!start) return check('W8 a draw can start inside the photo', false, 'no empty canvas point');
      const right = await drawWith(page, start, { x: tallVp.right + 130, y: start.y + 60 });
      check('W8 a drag right of the photo stops at the photo edge',
        right.added === 1 && Math.abs(right.box.x + right.box.w - tall.maxX) < EPS
          && right.box.x >= tall.minX - EPS,
        JSON.stringify({ box: right.box, left: tall.minX, right: tall.maxX }));

      // Restore: the draws were in memory only; put the loaded annotations and
      // the real crop back and clear the dirty flag so the next reload is clean.
      const restored = await page.evaluate(`(() => {
        window.State.boxes = window.__w8.boxes;
        window.State.crop = window.__w8.crop;
        window.State.selectedIndex = -1;
        window.State.multiSelected.clear();
        window.renderBoxes();
        window.updateSelectionClasses();
        window.resetHistory();
        if (typeof window.markClean === 'function') window.markClean();
        return {
          count: window.State.boxes.length,
          same: JSON.stringify(window.State.boxes) === JSON.stringify(window.__w8.boxes),
        };
      })()`);
      await sleep(400);
      check('W8 the scenario restores the annotations it loaded',
        restored.same === true && restored.count === opened.count,
        JSON.stringify({ ...restored, opened: opened.count }));
      const afterServer = await serverAnnotations(page);
      check('W8 no annotation write reached the server',
        JSON.stringify(afterServer) === JSON.stringify(onServer),
        `before=${JSON.stringify(onServer)} after=${JSON.stringify(afterServer)}`);
    },
  },
  {
    name: 'P2-062 behaviour validation asks for a project, not for an image',
    async run(page) {
      const mark = page.events.length;
      const status = () => page.evaluate(
        "document.getElementById('status').textContent.trim()");
      const expected = await page.evaluate(
        "({ image: window.t('msg_c9ceb0'), project: window.t('msg.selectProject') })");
      check('P2-062 the project message is a translated key of its own',
        expected.project.length > 0 && expected.project !== expected.image,
        JSON.stringify(expected));

      // Both branches need a real image: the guard checks the image first.
      await openFirstImage(page);
      const opened = await page.evaluate(
        '({ image: window.currentImageId, project: window.currentProjectId })');
      check('P2-062 an image is open for both cases',
        opened.image !== null && opened.image !== undefined, JSON.stringify(opened));
      const run = async (label) => {
        try {
          await page.evaluate('window._validateBehavior().then(() => true).catch(() => true)');
          return true;
        } catch (error) {
          check(label, false, String(error.message));
          return false;
        }
      };

      // Case 1: the image is there, the project is not. `currentProjectId` is a
      // read-only getter over main.js state, redefined here for the length of
      // the scenario (the next scenario reloads the page).
      const override = await page.evaluate(`(() => {
        window.__p262 = { project: window.currentProjectId };
        Object.defineProperty(window, 'currentProjectId', {
          configurable: true, get: () => null, set: () => {},
        });
        return window.currentProjectId === null;
      })()`);
      await run('P2-062 the project case runs');
      const noProject = await status();

      // Case 2: no image at all. `window.currentImageId` is a writable mirror.
      await page.evaluate('window.currentImageId = null');
      await run('P2-062 the image case runs');
      const noImage = await status();
      await page.evaluate(`window.currentImageId = ${JSON.stringify(opened.image)}`);
      // An IIFE, not a bare `Object.defineProperty`: that call returns the
      // window object, and CDP cannot serialise the global scope by value
      // ("Object reference chain is too long").
      await page.evaluate(`(() => {
        Object.defineProperty(window, 'currentProjectId', {
          configurable: true,
          get: () => window.__p262.project,
          set: () => {},
        });
        return true;
      })()`);

      check('P2-062 an image with no project asks for the project',
        override === true && noProject === expected.project,
        `status=${JSON.stringify(noProject)} expected=${JSON.stringify(expected.project)}`);
      check('P2-062 with no image it still asks for the image',
        noImage === expected.image,
        `status=${JSON.stringify(noImage)} expected=${JSON.stringify(expected.image)}`);
      check('P2-062 the project case does not repeat the image message',
        noProject !== expected.image, JSON.stringify({ noProject, noImage }));
      const problems = problemsSince(page, mark);
      check('P2-062 the status paths log no console error', problems.length === 0, problems.join(' | '));
    },
  },
  {
    name: 'P2-104 "Assign equally" keeps the native multi-select and sends every user',
    async run(page) {
      const mark = page.events.length;
      const scratch = await page.evaluate(`(() => {
        window.__p2104 = {
          ids: Array.from(window.selectedForDelete || []),
          mode: document.getElementById('assignModeSelect').value,
        };
        const rows = Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'));
        rows.slice(0, 2).forEach((row) => window.selectedForDelete.add(Number(row.dataset.imageId)));
        return { rows: rows.length, picked: window.selectedForDelete.size };
      })()`);
      check('P2-104 the assign modal has frames to work with', scratch.picked > 0,
        JSON.stringify(scratch));

      await page.evaluate('window.openAssignModal()');
      await waitFor(page, "document.getElementById('assignModal').classList.contains('open')",
        8000, 'assign modal open');
      await page.evaluate(`(() => {
        const mode = document.getElementById('assignModeSelect');
        mode.value = 'round_robin';
        mode.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await sleep(200);

      const shape = await page.evaluate(`(() => {
        const multi = document.getElementById('assignUserMulti');
        const row = document.getElementById('assignMultiUserRow');
        const cs = getComputedStyle(multi);
        return {
          multiple: multi.multiple === true,
          wrapped: !!multi.closest('.custom-select'),
          trigger: !!multi.closest('.custom-select')?.querySelector('.custom-select-trigger'),
          display: cs.display,
          size: multi.size,
          options: multi.options.length,
          rowDisplay: getComputedStyle(row).display,
        };
      })()`);
      check('P2-104 #assignUserMulti stays a native multiple select',
        shape.multiple === true && shape.wrapped === false && shape.trigger === false,
        JSON.stringify(shape));
      check('P2-104 the row is visible and the native select is not hidden by the listbox',
        shape.rowDisplay !== 'none' && shape.display !== 'none' && shape.size >= 2,
        JSON.stringify(shape));

      const picked = await page.evaluate(`(() => {
        const multi = document.getElementById('assignUserMulti');
        const values = Array.from(multi.options).map((o) => o.value);
        // A single-user instance has nothing to pick a second time: the extra
        // option exists only in this page, the POST is answered below.
        let synthetic = false;
        if (values.length < 2) {
          const opt = document.createElement('option');
          opt.value = 'e2e-extra-user';
          opt.textContent = 'e2e-extra-user (annotator)';
          multi.appendChild(opt);
          values.push(opt.value);
          synthetic = true;
        }
        window.__p2104.synthetic = synthetic;
        multi.options[0].selected = true;
        multi.options[1].selected = true;
        return {
          values,
          selected: Array.from(multi.selectedOptions).map((o) => o.value),
          synthetic,
        };
      })()`);
      check('P2-104 Ctrl/Cmd+click can hold two selections', picked.selected.length === 2,
        JSON.stringify(picked));

      await page.evaluate(`(() => {
        window.__p2104.realFetch = window.fetch;
        window.__p2104.request = null;
        window.fetch = (url, opts) => {
          if (String(url).includes('/assign/')) {
            window.__p2104.request = {
              url: String(url),
              body: opts && opts.body ? JSON.parse(opts.body) : null,
            };
            return Promise.resolve(new Response(JSON.stringify({ assigned: 2 }), {
              status: 200, headers: { 'Content-Type': 'application/json' },
            }));
          }
          return window.__p2104.realFetch(url, opts);
        };
        return true;
      })()`);
      try {
        await page.evaluate('window.submitAssign()');
        await sleep(300);
      } finally {
        await page.evaluate('window.fetch = window.__p2104.realFetch');
      }
      const sent = await page.evaluate('window.__p2104.request');
      check('P2-104 submitAssign posts every selected user to round_robin',
        !!sent && String(sent.url || '').endsWith('/assign/round_robin')
          && Array.isArray(sent.body?.user_ids) && sent.body.user_ids.length === 2
          && picked.selected.every((v) => sent.body.user_ids.map(String).includes(v)),
        JSON.stringify({ sent, selected: picked.selected, synthetic: picked.synthetic }));

      // Leave the modal and the selection as they were found.
      await page.evaluate(`(() => {
        if (window.__p2104.synthetic) {
          const multi = document.getElementById('assignUserMulti');
          const extra = Array.from(multi.options).find((o) => o.value === 'e2e-extra-user');
          if (extra) extra.remove();
          Array.from(multi.options).forEach((o) => { o.selected = false; });
        }
        const mode = document.getElementById('assignModeSelect');
        mode.value = window.__p2104.mode || 'direct';
        mode.dispatchEvent(new Event('change', { bubbles: true }));
        window.selectedForDelete.clear();
        window.__p2104.ids.forEach((id) => window.selectedForDelete.add(id));
        window.closeAssignModal();
        return true;
      })()`);
      await sleep(500);
      check('P2-104 the scenario closes the modal and restores the selection',
        await page.evaluate("!document.getElementById('assignModal').classList.contains('open')"));
      const problems = problemsSince(page, mark);
      check('P2-104 the assign path logs no console error', problems.length === 0, problems.join(' | '));
    },
  },
  {
    name: 'P2-100 every enhanced select resolves its aria-controls before the first open',
    async run(page) {
      const shape = await page.evaluate(`(() => {
        const selects = Array.from(document.querySelectorAll('select'));
        return {
          total: selects.length,
          broken: selects.map((select) => {
            const wrap = select.closest('.custom-select');
            const trigger = wrap && wrap.querySelector('.custom-select-trigger');
            const id = trigger && trigger.getAttribute('aria-controls');
            return {
              id: select.id || select.name || '',
              enhanced: select.dataset.customized === '1',
              controls: Boolean(id),
              resolves: Boolean(id && document.getElementById(id)),
              role: id ? (document.getElementById(id)?.getAttribute('role') || '') : '',
            };
          }).filter((item) => item.enhanced && (!item.controls || !item.resolves)),
        };
      })()`);
      check('P2-100 aria-controls points at a menu that already exists',
        shape.total > 0 && shape.broken.length === 0,
        `selects=${shape.total} broken=${JSON.stringify(shape.broken)}`);
    },
  },
  {
    name: 'P2-096 the open row menu and its kebab follow a live language switch',
    async run(page) {
      const mark = page.events.length;
      const before = await page.evaluate('document.documentElement.lang');
      const g = await rowGeometry(page);
      await openMenu(page, rowSelectorFor(g.id));
      const ru = await page.evaluate(`(() => {
        const root = document.querySelector('.img-actions-menu:not([hidden])');
        const kebab = document.querySelector(${JSON.stringify(rowSelectorFor(g.id))}).querySelector('.img-more');
        window.__p296 = { kebab };
        return {
          items: Array.from(root.querySelectorAll('[role="menuitem"]')).map((i) => i.textContent.trim()),
          label: kebab.getAttribute('aria-label'),
          tooltip: kebab.dataset.tooltip,
          lang: document.documentElement.lang,
        };
      })()`);

      await page.evaluate("window.setLang('en')");
      await sleep(400);
      const en = await page.evaluate(`(() => {
        const root = document.querySelector('.img-actions-menu:not([hidden])');
        return {
          items: root
            ? Array.from(root.querySelectorAll('[role="menuitem"]')).map((i) => i.textContent.trim())
            : [],
          label: window.__p296.kebab.getAttribute('aria-label'),
          tooltip: window.__p296.kebab.dataset.tooltip,
          expected: [window.t('common.rename'), window.t('images.reveal'), window.t('common.delete')],
          expectedLabel: window.t('images.actions.aria', { name: ${JSON.stringify(g.filename)} }),
        };
      })()`);
      check('P2-096 an open menu switches its items to the live language',
        en.items.length === 3 && en.items.every((item, i) => item === en.expected[i])
          && JSON.stringify(en.items) !== JSON.stringify(ru.items),
        `ru=${JSON.stringify(ru.items)} en=${JSON.stringify(en.items)}`);
      check("P2-096 the open row's kebab updates its name and tooltip",
        en.label !== ru.label && en.label === en.expectedLabel,
        `ru=${JSON.stringify(ru.label)} en=${JSON.stringify(en.label)} expected=${JSON.stringify(en.expectedLabel)}`);

      await page.evaluate(`window.setLang(${JSON.stringify(before)})`);
      await sleep(400);
      const back = await page.evaluate(`(() => {
        const root = document.querySelector('.img-actions-menu:not([hidden])');
        return {
          items: root
            ? Array.from(root.querySelectorAll('[role="menuitem"]')).map((i) => i.textContent.trim())
            : [],
          label: window.__p296.kebab.getAttribute('aria-label'),
        };
      })()`);
      check('P2-096 switching back restores the RU labels',
        JSON.stringify(back.items) === JSON.stringify(ru.items) && back.label === ru.label,
        `back=${JSON.stringify(back)} ru=${JSON.stringify(ru)}`);
      await press(page, 'Escape');
      const problems = problemsSince(page, mark);
      check('P2-096 the language switch logs no console error', problems.length === 0, problems.join(' | '));
    },
  },
  {
    name: 'P2-097 opening and closing row menus leaves no menu node behind',
    async run(page) {
      const mark = page.events.length;
      const ids = await page.evaluate(`(() => {
        const body = document.querySelector('.sidebar-body').getBoundingClientRect();
        return Array.from(document.querySelectorAll('#imageListInner .img-row[data-image-id]'))
          .filter((row) => {
            const r = row.getBoundingClientRect();
            return r.top > body.top + 24 && r.bottom < body.bottom - 24;
          })
          .slice(0, 10)
          .map((row) => Number(row.dataset.imageId));
      })()`);
      check('P2-097 there is at least one row to open', ids.length > 0, `visible=${ids.length}`);
      const plan = ids.length >= 10 ? ids : Array.from({ length: 10 }, (_, i) => ids[i % ids.length]);
      const opened = [];
      for (const id of plan) {
        await openMenu(page, rowSelectorFor(id));
        opened.push(await page.evaluate("document.querySelectorAll('.img-actions-menu').length"));
        await press(page, 'Escape');
        await waitFor(page, "document.querySelectorAll('.img-actions-menu').length === 0",
          4000, 'menu node removed');
      }
      const left = await page.evaluate(
        "({ menus: document.querySelectorAll('.img-actions-menu').length, body: document.body.querySelectorAll('.img-actions-menu').length })");
      check('P2-097 ten opens and closes leave zero menu nodes in <body>',
        left.menus === 0 && left.body === 0,
        `rounds=${plan.length} maxOpenNodes=${Math.max(...opened)} left=${JSON.stringify(left)}`);
      const problems = problemsSince(page, mark);
      check('P2-097 the menu open/close loop logs no console error',
        problems.length === 0, problems.join(' | '));
    },
  },
];

let page = null;
try {
  page = await openApp();
} catch (error) {
  check('the debug browser is usable', false, `ERROR ${error.message}`);
}
if (page) {
  for (const scenario of scenarios) {
    console.log(`\n# ${scenario.name}`);
    let mark = 0;
    try {
      // A fresh document per scenario: the drag leaves scroll position, focus
      // and toast state behind.
      await boot(page);
      mark = page.events.length;
      await scenario.run(page);
      const problems = problemsSince(page, mark);
      check('console and exceptions clean for this scenario',
        problems.length === 0, problems.join(' | '));
    } catch (error) {
      const problems = problemsSince(page, mark);
      if (problems.length) console.log(`  console: ${problems.join(' | ')}`);
      check(scenario.name, false, `ERROR ${error.message}`);
    }
  }
  await page.close();
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
