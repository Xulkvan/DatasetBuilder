/**
 * M5 close — the before/after matrix for every surface in the 2026-11-22 baseline.
 *
 * The baseline captured six surfaces at three widths in two themes (RU only).
 * This script re-captures those six with the same selectors and state, adds the
 * two M5 surfaces (command palette, preview), and records the measurements the
 * report quotes. Every crop is an element rect at dpr 1 and the PNG width is
 * asserted, so a clipped or scaled capture fails instead of passing as evidence.
 *
 * Prerequisites: Chrome on 9222, isolated app on 8010 (500 images). Run:
 *   node tests/e2e/capture-m5-close.mjs
 *
 * Output: docs/design/baseline/2026-11-23-m5-close/ (git-ignored) with
 * `m5c-<surface>-<theme>-<width>-<lang>.png` and `measurements.json`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const APP = process.env.E2E_URL || 'http://127.0.0.1:8010/';
const OUT = process.env.M5_CLOSE_OUT
  || join(dirname(fileURLToPath(import.meta.url)), '../../docs/design/baseline/2026-11-23-m5-close');

if (!/^http:\/\/127\.0\.0\.1:8010\//.test(APP)) {
  console.error(`refusing to capture ${APP}; point E2E_URL at the isolated instance`);
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const WIDTHS = [
  { width: 1280, height: 1024 },
  { width: 1440, height: 1024 },
  { width: 1920, height: 1080 },
];
const THEMES = ['light', 'dark'];
const LANGS = ['ru', 'en'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function connectPage(onEvent) {
  const created = await (await fetch(`${CDP}/json/new?${encodeURIComponent(APP)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.method) onEvent?.(message);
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

async function setViewport(page, width, height) {
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  await page.evaluate("window.dispatchEvent(new Event('resize'))");
  await sleep(350);
}

async function setTheme(page, theme) {
  await page.evaluate(`window.setThemeMode?.(${JSON.stringify(theme)})`);
  await sleep(220);
}

async function setLang(page, lang) {
  await page.evaluate(`window.setLang(${JSON.stringify(lang)})`);
  await sleep(380);
}

async function key(page, keyName, code = keyName) {
  const vk = keyName === 'Escape' ? 27 : keyName === 'Tab' ? 9 : 0;
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: keyName, code, windowsVirtualKeyCode: vk,
  });
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: vk,
  });
  await sleep(400);
}

/** A real mouse click: unlike `.click()`, it moves focus to the button, which
 *  is what `openModal()` records as the element to return focus to. */
async function clickAt(page, selector) {
  const box = await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!box) throw new Error(`clickAt: ${selector} missing`);
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: box.x, y: box.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: box.x, y: box.y, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(250);
}

async function waitForCanvasReady(page) {
  // The capture selects image 1 (a 1920x1080 source, so W5 crops the 640px
  // stage to a 640x360 viewport). A stale full-frame 640x640 viewport means the
  // image has not been replaced yet and the shot would show the previous cell.
  await waitFor(page, `(() => {
    const img = document.getElementById('image');
    const viewport = document.getElementById('canvasViewport');
    if (!img || !viewport || !img.complete || img.naturalWidth === 0) return false;
    return Math.round(viewport.getBoundingClientRect().height) < 620;
  })()`, 8000);
  await sleep(180);
}

async function rect(page, selector) {
  return page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  })()`);
}

async function shot(page, name, clip) {
  const params = { format: 'png', fromSurface: true };
  if (clip) {
    const box = {
      x: Math.max(0, Math.round(clip.x)),
      y: Math.max(0, Math.round(clip.y)),
      width: Math.max(1, Math.round(clip.width)),
      height: Math.max(1, Math.round(clip.height)),
      scale: 1,
    };
    params.clip = box;
  }
  const { data } = await page.send('Page.captureScreenshot', params);
  const buffer = Buffer.from(data, 'base64');
  const size = pngSize(buffer);
  if (clip && Math.abs(size.width - Math.round(clip.width)) > 1) {
    throw new Error(`${name}: ${size.width}px wide, expected ${Math.round(clip.width)} (dpr is not 1)`);
  }
  writeFileSync(join(OUT, name), buffer);
  console.log(`${name} ${size.width}x${size.height}`);
  return { ...size, name };
}

/** Visible text-bearing elements whose content is wider than their box. */
const OVERFLOW_PROBE = `(() => {
  const nodes = [...document.querySelectorAll('body *')].filter((el) => {
    if (el.closest('[hidden]') || el.offsetParent === null) return false;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none') return false;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) return false;
    return el.scrollWidth > el.clientWidth + 1;
  });
  return nodes.slice(0, 12).map((el) => ({
    tag: el.tagName.toLowerCase(),
    cls: String(el.className).slice(0, 60),
    text: (el.textContent || '').trim().slice(0, 48),
    scroll: el.scrollWidth,
    client: el.clientWidth,
  }));
})()`;

/** Chrome-chrome font sizes below the 11px floor. */
const SMALL_TYPE_PROBE = `(() => {
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('[hidden]') || el.offsetParent === null) continue;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const px = parseFloat(s.fontSize);
    if (px && px < 11) out.push({ cls: String(el.className).slice(0, 48), text: el.textContent.trim().slice(0, 32), px });
  }
  return out.slice(0, 12);
})()`;

const measurements = [];
const extra = {};
const consoleMessages = [];
const networkFailures = [];

const page = await connectPage((message) => {
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleMessages.push(message.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  }
  if (message.method === 'Runtime.exceptionThrown') {
    consoleMessages.push(message.params.exceptionDetails.text || 'uncaught exception');
  }
  if (message.method === 'Network.loadingFailed' && !message.params.canceled) {
    networkFailures.push(`${message.params.type} ${message.params.errorText}`);
  }
  if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
    networkFailures.push(`${message.params.response.status} ${message.params.response.url}`);
  }
});
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Network.enable');
await page.send('Page.bringToFront');
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
});
await page.send('Page.reload');
await waitFor(page, "document.readyState === 'complete'", 15000);
await waitFor(page, "document.querySelectorAll('.img-row[data-image-id]').length > 0", 20000);
await waitFor(page, "!document.querySelector('.tour-overlay.active')", 8000);
await page.evaluate("document.fonts.ready.then(() => true)");
await sleep(400);

// Select the first image once: the attribute bar is part of the matrix.
await page.evaluate("document.querySelector('.img-row[data-image-id]').click()");
await sleep(800);
await page.evaluate("document.querySelector('.sidebar-body')?.scrollTo(0, 0)");
await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 500, button: 'none', buttons: 0 });
await sleep(300);

for (const { width, height } of WIDTHS) {
  for (const theme of THEMES) {
    for (const lang of LANGS) {
      await setViewport(page, width, height);
      await setLang(page, lang);
      await setTheme(page, theme);
      await waitForCanvasReady(page);
      await page.evaluate("document.querySelector('.sidebar-body')?.scrollTo(0, 0)");
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width - 200, y: height - 80, button: 'none', buttons: 0 });
      await sleep(220);

      const suffix = `${theme}-${width}-${lang}`;
      const sidebar = await rect(page, '.sidebar');
      await shot(page, `m5c-sidebar-${suffix}.png`, {
        x: 0, y: 0, width: sidebar.width, height,
      });

      const toolbar = await rect(page, '.toolbar');
      await shot(page, `m5c-toolbar-${suffix}.png`, toolbar);

      const attrBar = await rect(page, '#attrBar');
      if (!attrBar) throw new Error('attribute bar is not visible');
      await shot(page, `m5c-attribute-bar-${suffix}.png`, attrBar);

      await shot(page, `m5c-full-${suffix}.png`);

      const row = await page.evaluate(`(() => {
        const el = document.querySelector('.img-row[data-image-id]');
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { height: r.height, font: s.fontSize };
      })()`);

      const cell = {
        width, height, theme, lang,
        sidebar: { width: sidebar.width, height },
        toolbar: { width: Math.round(toolbar.width), height: Math.round(toolbar.height) },
        attrBar: {
          width: Math.round(attrBar.width), height: Math.round(attrBar.height),
          bottom: Math.round(attrBar.y + attrBar.height),
          inViewport: attrBar.y + attrBar.height <= height,
        },
        row,
        baseFont: await page.evaluate("getComputedStyle(document.body).fontSize"),
        pipeline: await page.evaluate(`(() => {
          const b = document.getElementById('pipelineBtn');
          const s = getComputedStyle(b);
          return { backgroundImage: s.backgroundImage, backgroundColor: s.backgroundColor, color: s.color, fontSize: s.fontSize };
        })()`),
        smallType: await page.evaluate(SMALL_TYPE_PROBE),
        overflow: await page.evaluate(OVERFLOW_PROBE),
      };

      // Settings (screen 4) — the kit modal mounted into the legacy stack.
      await page.evaluate('window.openSettings()');
      await waitFor(page, "document.getElementById('settingsModal')?.classList.contains('open')", 8000);
      await sleep(350);
      const settings = await rect(page, '#settingsModal .c-modal, #settingsModal .modal');
      if (!settings) throw new Error('settings modal panel missing');
      await shot(page, `m5c-settings-modal-${suffix}.png`, settings);
      cell.settings = {
        width: Math.round(settings.width), height: Math.round(settings.height),
        body: await page.evaluate(`(() => {
          const b = document.querySelector('#settingsModal .c-modal__body');
          return b ? { scroll: b.scrollHeight, client: b.clientHeight } : null;
        })()`),
        titleFont: await page.evaluate(`(() => {
          const t = document.querySelector('#settingsModal .c-modal__title');
          return t ? getComputedStyle(t).fontSize : null;
        })()`),
      };
      await key(page, 'Escape');
      await waitFor(page, "!document.getElementById('settingsModal')?.classList.contains('open')", 8000);

      // Export (screen 5).
      await page.evaluate('window.openExportModal()');
      await waitFor(page, "document.getElementById('exportModal')?.classList.contains('open')", 8000);
      await sleep(350);
      const exportBox = await rect(page, '#exportModal .c-modal, #exportModal .modal');
      if (!exportBox) throw new Error('export modal panel missing');
      await shot(page, `m5c-export-modal-${suffix}.png`, exportBox);
      cell.export = { width: Math.round(exportBox.width), height: Math.round(exportBox.height) };
      await key(page, 'Escape');
      await waitFor(page, "!document.getElementById('exportModal')?.classList.contains('open')", 8000);

      // Trash view (screen 6).
      await page.evaluate("document.getElementById('trashToggleBtn').click()");
      await waitFor(page, "!!document.querySelector('.trash-row, .c-row--trash, .trash-view')", 8000);
      await sleep(500);
      const trashSidebar = await rect(page, '.sidebar');
      await shot(page, `m5c-trash-${suffix}.png`, {
        x: 0, y: 0, width: trashSidebar.width, height,
      });
      cell.trash = {
        rows: await page.evaluate("document.querySelectorAll('.trash-row, .c-row--trash').length"),
        overflow: await page.evaluate(OVERFLOW_PROBE),
      };
      await page.evaluate("document.getElementById('trashToggleBtn').click()");
      await waitFor(page, "!!document.querySelector('.img-row[data-image-id]')", 10000);
      await sleep(500);

      // Command palette (M5 surface).
      await page.evaluate('window.openCommandPalette()');
      await waitFor(page, "!!document.querySelector('.command-palette')", 8000);
      await sleep(300);
      const palette = await rect(page, '.command-palette');
      await shot(page, `m5c-palette-${suffix}.png`, palette);
      cell.palette = {
        width: Math.round(palette.width), height: Math.round(palette.height),
        animation: await page.evaluate("getComputedStyle(document.querySelector('.command-palette')).animationName"),
        radius: await page.evaluate("getComputedStyle(document.querySelector('.command-palette')).borderRadius"),
        glass: await page.evaluate("getComputedStyle(document.querySelector('.command-palette')).backdropFilter"),
        cyrillicRows: await page.evaluate(`(() => {
          const rows = [...document.querySelectorAll('.command-palette .cp-item, .command-palette [role="option"], .command-palette li')];
          return rows.map((r) => r.textContent.trim()).filter((t) => /[\\u0400-\\u04FF]/.test(t)).slice(0, 8);
        })()`),
      };
      await page.evaluate('window.closeCommandPalette()');
      await sleep(300);

      measurements.push(cell);
    }
  }
}

// Reduced motion: the end state must be reached with no travel.
await setViewport(page, 1280, 1024);
await setLang(page, 'ru');
await setTheme(page, 'light');
await page.send('Emulation.setEmulatedMedia', {
  features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
});
await sleep(200);
await page.evaluate('window.openCommandPalette()');
await waitFor(page, "!!document.querySelector('.command-palette')", 8000);
await sleep(250);
const reduced = {
  paletteAnimation: await page.evaluate("getComputedStyle(document.querySelector('.command-palette')).animationName"),
  paletteTransform: await page.evaluate("getComputedStyle(document.querySelector('.command-palette')).transform"),
  paletteOpacity: await page.evaluate("getComputedStyle(document.querySelector('.command-palette')).opacity"),
};
await shot(page, 'm5c-palette-reduced-motion-light-1280-ru.png', await rect(page, '.command-palette'));
await page.evaluate('window.closeCommandPalette()');
await page.send('Emulation.setEmulatedMedia', { features: [] });
await sleep(250);

// Keyboard: Ctrl+K opens; Esc closes; the dialogs return focus to the trigger
// that actually opened them (the palette shortcut has no trigger, so its focus
// return is the pre-open element and is recorded as such).
const keyboard = {};
await page.send('Input.dispatchKeyEvent', {
  type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2,
});
await page.send('Input.dispatchKeyEvent', {
  type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2,
});
await sleep(450);
keyboard.palette = {
  open: await page.evaluate("document.getElementById('commandPaletteModal')?.classList.contains('open') === true"),
  focus: await page.evaluate('document.activeElement?.id || document.activeElement?.className || null'),
};
await key(page, 'Escape');
keyboard.palette.closed = await page.evaluate(
  "document.getElementById('commandPaletteModal')?.classList.contains('open') !== true",
);

await clickAt(page, '#settingsBtn');
await waitFor(page, "document.getElementById('settingsModal')?.classList.contains('open')", 8000);
await key(page, 'Escape');
keyboard.settings = {
  closed: await page.evaluate("document.getElementById('settingsModal')?.classList.contains('open') !== true"),
  focus: await page.evaluate('document.activeElement?.id || null'),
};

await page.evaluate("window.openExportModal()");
await waitFor(page, "document.getElementById('exportModal')?.classList.contains('open')", 8000);
await key(page, 'Escape');
keyboard.export = {
  closed: await page.evaluate("document.getElementById('exportModal')?.classList.contains('open') !== true"),
};

// Preview (W5 display asset behind the modal).
await page.evaluate(`(() => {
  const row = document.querySelector('.img-row[data-image-id]');
  const id = row?.getAttribute('data-image-id') || '1';
  const name = row?.getAttribute('data-name') || 'baseline_0001.jpg';
  window.openPreview?.(id, name, null);
})()`);
await waitFor(page, "document.getElementById('previewModal')?.classList.contains('open')", 8000);
await waitFor(page, "(() => { const i = document.getElementById('previewImg'); return i && i.complete && i.naturalWidth > 0; })()", 10000);
await sleep(400);
const previewVisible = await page.evaluate("!!document.getElementById('previewModal')?.classList.contains('open')");
if (previewVisible) {
  const preview = await rect(page, '#previewModal .c-modal, #previewModal .modal');
  if (preview) {
    await shot(page, 'm5c-preview-light-1280-ru.png', preview);
    extra.preview = {
      size: [Math.round(preview.width), Math.round(preview.height)],
      natural: await page.evaluate("(() => { const i = document.getElementById('previewImg'); return [i.naturalWidth, i.naturalHeight]; })()"),
      src: await page.evaluate("document.getElementById('previewImg').getAttribute('src')"),
    };
  }
  await key(page, 'Escape');
}

writeFileSync(join(OUT, 'measurements.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  app: APP,
  viewport: '1280x1024 / 1440x1024 / 1920x1080, dpr 1',
  reduced,
  keyboard,
  preview: extra.preview || null,
  consoleErrors: consoleMessages,
  networkFailures,
  cells: measurements,
}, null, 2));

await page.evaluate("window.setLang('ru'); window.setThemeMode?.('light')");
await page.close();
try { await fetch(`${CDP}/json/close/${page.targetId}`); } catch (error) { /* gone */ }
console.log(`\nwrote ${OUT}`);
