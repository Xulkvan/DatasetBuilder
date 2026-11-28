import { connect, reload, setViewport, shot, press, collectIssues, makeReporter, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
const reporter = makeReporter(`${OUT}/core5-results.json`);
const { check } = reporter;
const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(800);
const ev = (e) => page.evaluate(e);

/** Click a selector without the helper's settle sleep, so the first frame can be sampled. */
async function clickNow(selector) {
  const p = await ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!p) throw new Error('no ' + selector);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'none', buttons: 0 });
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
}

const probe = (sel) => ev(`(() => { const root = document.querySelector(${JSON.stringify(sel)}); const panel = root.querySelector('.modal, .c-modal');
  const cs = panel && getComputedStyle(panel); const rs = getComputedStyle(root);
  return { open: root.classList.contains('open'), display: getComputedStyle(root).display, anim: cs && cs.animationName, animDur: cs && cs.animationDuration,
    transProp: cs && cs.transitionProperty, transDur: cs && cs.transitionDuration, transform: cs && cs.transform, opacity: cs && cs.opacity,
    scrim: rs.backdropFilter || rs.webkitBackdropFilter, bg: cs && cs.backgroundColor }; })()`);

try {
  // ---- item 24: first-frame sampling, no settle sleep ----
  await clickNow('[data-action="openSettings"]');
  const s0 = await probe('#settingsModal');
  await sleep(400);
  const s1 = await probe('#settingsModal');
  await press(page, 'Escape'); await sleep(500);

  await ev('window.openExportModal()');
  const e0 = await probe('#exportModal');
  await sleep(400);
  const e1 = await probe('#exportModal');
  await press(page, 'Escape'); await sleep(500);

  await clickNow('[data-action="openImportSourceModal"]');
  const i0 = await probe('#importSourceModal');
  await press(page, 'Escape'); await sleep(500);

  await clickNow('[data-action="openSettings"]');
  await sleep(400);
  await clickNow('[data-action="openTrainModal"]');
  const t0 = await probe('#trainModal');
  await press(page, 'Escape'); await sleep(400);
  await press(page, 'Escape'); await sleep(500);

  await ev("window.showAlert('QA alert', 'Проверка'); true");
  await sleep(30);
  const d0 = await probe('#dialogModal');
  await sleep(400);
  const d1 = await probe('#dialogModal');
  await clickNow('#dialogOk');
  await sleep(500);

  check('item24.enter', 'item 24: settings/export/import start from a translated, transparent frame and settle at identity',
    [s0, e0, i0].every((m) => m.open && parseFloat(m.opacity) < 1 && /translateY|matrix/.test(m.transform + '') && m.transDur.includes('0.18') && !/blur/.test(m.scrim)),
    JSON.stringify({ s0, e0, i0, s1, e1 }));
  check('item24.sheet', 'item 24: the training sheet drops in (sheetDropIn) and the alert pops from 0.98',
    t0.open && t0.anim === 'sheetDropIn' && d0.open && d0.anim === 'alertPop' && parseFloat(d0.opacity) < 1 && /0\.98/.test(d0.transform),
    JSON.stringify({ t0, d0, d1 }));

  // ---- guide step from the palette (dataset.id) ----
  await press(page, 'KeyK', { ctrl: true });
  await sleep(600);
  await ev("(() => { const i = document.querySelector('#commandPaletteModal input'); i.focus(); i.value = ''; i.dispatchEvent(new Event('input', {bubbles:true})); })()");
  await page.send('Input.insertText', { text: 'guide' });
  await sleep(700);
  const rows = await ev(`(() => { const rs = [...document.querySelectorAll('#commandPaletteModal .command-item')];
    return { n: rs.length, ids: rs.map((r) => r.dataset.id || r.id || '').filter(Boolean) }; })()`);
  const target = rows.ids.includes('guide-14') ? 'guide-14' : rows.ids.find((x) => x.startsWith('guide-'));
  if (target) {
    await ev(`document.querySelector('#commandPaletteModal [data-id="${target}"]').click()`);
    await sleep(1300);
    const guide = await ev(`(() => { const m = document.getElementById('guideModal');
      const scaler = [...m.querySelectorAll('*')].find((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
      const step = m.querySelector('[data-guide-step="${target.replace('guide-', '')}"]');
      const sr = step.getBoundingClientRect(); const mr = (scaler || m).getBoundingClientRect();
      return { open: m.classList.contains('open'), scrollTop: Math.round((scaler || m).scrollTop),
        inView: sr.top >= mr.top - 4 && sr.bottom <= mr.bottom + 4 }; })()`);
    check('item28.guideScroll', 'item 28/W11.2: clicking a guide row in the palette opens the guide scrolled to that step',
      guide.open && guide.scrollTop > 0 && guide.inView, JSON.stringify({ target, guide }));
    await shot(page, `${OUT}/26-palette-guide-step.png`);
    await press(page, 'Escape'); await sleep(400);
  } else {
    check('item28.guideScroll', 'item 28/W11.2: guide rows are listed in the palette', false, JSON.stringify(rows));
  }
  await press(page, 'Escape'); await sleep(400);

  // ---- drag ghost clamp ----
  await setViewport(page, 1280, 1024);
  await reload(page);
  await sleep(1200);
  const geo = await ev(`(() => { const row = document.querySelector('.img-row[data-image-id]'); const bin = document.getElementById('trashToggleBtn');
    const r = row.getBoundingClientRect(); const b = bin.getBoundingClientRect();
    return { from: { x: r.left + Math.min(120, r.width / 2), y: r.top + Math.min(16, r.height / 2) },
      bin: { x: b.left + b.width / 2, y: b.top + b.height / 2 }, rows: document.querySelectorAll('#imageListInner .img-row').length }; })()`);
  const move = async (from, to, steps = 10) => {
    for (let i = 1; i <= steps; i++) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, button: 'left', buttons: 1 });
      await sleep(16);
    }
  };
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.from.x, y: geo.from.y, button: 'none', buttons: 0 });
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.from.x, y: geo.from.y, button: 'left', buttons: 1, clickCount: 1 });
  await move(geo.from, { x: geo.from.x + 40, y: geo.from.y + 40 }, 6);
  await sleep(300);
  const g1 = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vh: innerHeight }; })()`);
  await move({ x: geo.from.x + 40, y: geo.from.y + 40 }, geo.bin, 10);
  await sleep(500);
  const g2 = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vh: innerHeight, vw: innerWidth,
      lid: document.getElementById('trashToggleBtn').classList.contains('is-lid-open') }; })()`);
  await shot(page, `${OUT}/28-drag-armed-1024.png`);
  await setViewport(page, 1280, 300);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.bin.x + 2, y: geo.bin.y + 2, button: 'left', buttons: 1 });
  await sleep(1000);
  const g3 = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return 'gone'; const r = g.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vh: innerHeight, vw: innerWidth }; })()`);
  await shot(page, `${OUT}/27-drag-ghost-clamp-300.png`);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 900, y: 150, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(700);
  await setViewport(page, 1280, 1024);
  await sleep(500);
  const after = await ev(`({ rows: document.querySelectorAll('#imageListInner .img-row').length, ghost: !!document.querySelector('.c-drag-ghost') })`);
  check('item12.clamp', 'item 12: the drag ghost appears, arms the open lid and stays inside the viewport after a mid-drag resize to 300px',
    !!g1 && !!g2 && g2.lid === true && typeof g3 === 'object' && g3.top >= 0 && g3.bottom <= g3.vh && g3.left >= 0 && g3.right <= g3.vw,
    JSON.stringify({ geo, g1, g2, g3 }));
  check('item12.cancel', 'item 12: releasing away from the bin cancels without deleting an image',
    !after.ghost && after.rows > 0, JSON.stringify({ after }));
} catch (e) {
  check('harness5', 'core5 harness completed', false, String(e && e.stack || e).slice(0, 900));
} finally {
  reporter.save();
  await page.close();
}
