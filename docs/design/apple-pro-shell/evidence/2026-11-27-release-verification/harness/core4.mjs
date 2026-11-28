import { connect, reload, setViewport, shot, clickSel, press, collectIssues, makeReporter, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
const reporter = makeReporter(`${OUT}/core4-results.json`);
const { check } = reporter;
const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(800);
const ev = (e) => page.evaluate(e);

const openProbe = async (action, sel) => {
  await clickSel(page, action);
  await sleep(40);
  const early = await ev(`(() => { const root = document.querySelector(${JSON.stringify(sel)}); const panel = root.querySelector('.modal, .c-modal');
    const cs = panel && getComputedStyle(panel); const rootCs = getComputedStyle(root);
    return { open: root.classList.contains('open'), anim: cs && cs.animationName, animDur: cs && cs.animationDuration,
      transProp: cs && cs.transitionProperty, transDur: cs && cs.transitionDuration, transform: cs && cs.transform,
      opacity: cs && cs.opacity, scrimAnim: rootCs.animationName, scrimFilter: rootCs.backdropFilter || rootCs.webkitBackdropFilter }; })()`);
  await sleep(400);
  const settled = await ev(`(() => { const root = document.querySelector(${JSON.stringify(sel)}); const panel = root.querySelector('.modal, .c-modal');
    const cs = panel && getComputedStyle(panel); return { transform: cs && cs.transform, opacity: cs && cs.opacity }; })()`);
  return { early, settled };
};

try {
  const settings = await openProbe('[data-action="openSettings"]', '#settingsModal');
  await press(page, 'Escape'); await sleep(500);
  const exportM = await openProbe('#exportBtn', '#exportModal');
  await press(page, 'Escape'); await sleep(500);
  const importM = await openProbe('[data-action="openImportSourceModal"]', '#importSourceModal');
  await press(page, 'Escape'); await sleep(500);
  await clickSel(page, '[data-action="openSettings"]');
  await sleep(500);
  const training = await openProbe('[data-action="openTrainModal"]', '#trainModal');
  await press(page, 'Escape'); await sleep(400);
  await press(page, 'Escape'); await sleep(500);
  await ev("window.showAlert('QA alert', 'Проверка'); true");
  await sleep(40);
  const dialog = await ev(`(() => { const r = document.getElementById('dialogModal'); const p = r.querySelector('.modal'); const cs = getComputedStyle(p);
    return { open: r.classList.contains('open'), anim: cs.animationName, transform: cs.transform, opacity: cs.opacity,
      closingRule: null, bg: cs.backgroundColor }; })()`);
  await clickSel(page, '#dialogOk');
  await sleep(500);

  const moved = (m) => m.early.anim !== 'none' || (m.early.transProp && /\btransform\b/.test(m.early.transProp) && parseFloat(m.early.transDur) > 0);
  check('item24', 'item 24: every dialog has a real enter motion (sheet drop / kit transition) and the alert pops at 0.98',
    moved(settings) && moved(exportM) && moved(importM) && moved(training) && dialog.anim === 'alertPop' && dialog.transform.includes('0.98'),
    JSON.stringify({ settings: settings.early, exportM: exportM.early, importM: importM.early, training: training.early, dialog }));

  // guide step from the palette (query "guide", then click the export step)
  await press(page, 'KeyK', { ctrl: true });
  await sleep(600);
  await ev("(() => { const i = document.querySelector('#commandPaletteModal input'); i.focus(); i.value = ''; i.dispatchEvent(new Event('input', {bubbles:true})); })()");
  await page.send('Input.insertText', { text: 'guide' });
  await sleep(700);
  const rows = await ev(`(() => { const rs = [...document.querySelectorAll('#commandPaletteModal .command-item')];
    return { n: rs.length, ids: rs.map((r) => r.id).filter(Boolean), last: rs.length ? rs[rs.length - 1].id : null }; })()`);
  const target = rows.ids.includes('guide-14') ? 'guide-14' : rows.ids.find((x) => x.startsWith('guide-'));
  if (target) {
    await ev(`document.getElementById(${JSON.stringify(target)}).click()`);
    await sleep(1200);
    const guide = await ev(`(() => { const m = document.getElementById('guideModal');
      const scaler = [...m.querySelectorAll('*')].find((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
      const step = m.querySelector('[data-guide-step="${target.replace('guide-', '')}"]');
      const sr = step.getBoundingClientRect(); const mr = (scaler || m).getBoundingClientRect();
      return { open: m.classList.contains('open'), scrollTop: Math.round((scaler || m).scrollTop),
        inView: sr.top >= mr.top - 2 && sr.bottom <= mr.bottom + 2 }; })()`);
    check('item28.guideScroll', 'item 28/W11.2: clicking a guide row in the palette opens the guide scrolled to that step',
      guide.open && guide.scrollTop > 0 && guide.inView, JSON.stringify({ rows, target, guide }));
    await shot(page, `${OUT}/26-palette-guide-step.png`);
    await press(page, 'Escape'); await sleep(400);
  } else {
    check('item28.guideScroll', 'item 28/W11.2: guide rows are listed in the palette', false, JSON.stringify(rows));
  }
  await press(page, 'Escape'); await sleep(400);

  // drag ghost clamp, using the project's own drag technique
  await setViewport(page, 1280, 1024);
  await reload(page);
  await sleep(1200);
  const geo = await ev(`(() => { const row = document.querySelector('.img-row[data-image-id]'); const bin = document.getElementById('trashToggleBtn');
    const r = row.getBoundingClientRect(); const b = bin.getBoundingClientRect(); const thumb = row.querySelector('.img-thumb'); const t = thumb.getBoundingClientRect();
    return { from: { x: t.left + t.width / 2, y: t.top + t.height / 2 }, bin: { x: b.left + b.width / 2, y: b.top + b.height / 2 },
      rows: document.querySelectorAll('#imageListInner .img-row').length }; })()`);
  const move = async (from, to, steps = 10) => {
    for (let i = 1; i <= steps; i++) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, button: 'left', buttons: 1 });
      await sleep(16);
    }
  };
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.from.x, y: geo.from.y, button: 'left', buttons: 1, clickCount: 1 });
  await move(geo.from, { x: geo.from.x + 8, y: geo.from.y + 8 }, 3);
  await sleep(300);
  const ghostEarly = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vh: innerHeight, vw: innerWidth }; })()`);
  await move({ x: geo.from.x + 8, y: geo.from.y + 8 }, geo.bin, 10);
  await sleep(500);
  const ghost1024 = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vh: innerHeight, vw: innerWidth,
      lid: document.getElementById('trashToggleBtn').classList.contains('is-lid-open') }; })()`);
  await setViewport(page, 1280, 300);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.bin.x + 2, y: geo.bin.y + 2, button: 'left', buttons: 1 });
  await sleep(900);
  const ghost300 = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vh: innerHeight, vw: innerWidth }; })()`);
  await shot(page, `${OUT}/27-drag-ghost-clamp-300.png`);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 900, y: 150, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(700);
  const after = await ev(`({ rows: document.querySelectorAll('#imageListInner .img-row').length, ghost: !!document.querySelector('.c-drag-ghost') })`);
  await setViewport(page, 1280, 1024);
  check('item12.clamp', 'item 12: the drag ghost appears, arms the bin and stays inside the viewport after a mid-drag resize to 300px',
    !!ghostEarly && !!ghost1024 && ghost1024.lid === true && !!ghost300 && ghost300.top >= 0 && ghost300.bottom <= ghost300.vh && ghost300.left >= 0 && ghost300.right <= ghost300.vw,
    JSON.stringify({ ghostEarly, ghost1024, ghost300 }));
  check('item12.cancel', 'item 12: releasing away from the bin cancels without deleting', after.rows === geo.rows && !after.ghost, JSON.stringify({ after, before: geo.rows }));

  const issues = collectIssues(page);
  const net = issues.netErrors.filter((e) => !/pipeline\/status/.test(e.url));
  const con = issues.consoleErrors.filter((e) => !/404 \(Not Found\)/.test(e.text));
  check('extra.console4', 'extra: no console errors beyond the 404 from deleting the temp project behind the UI', con.length === 0, JSON.stringify(con.slice(0, 5)));
  check('extra.network4', 'extra: no 4xx/5xx beyond the temp-project pipeline probe', net.length === 0, JSON.stringify(net.slice(0, 5)));
} catch (e) {
  check('harness4', 'core4 harness completed', false, String(e && e.stack || e).slice(0, 900));
} finally {
  reporter.save();
  await page.close();
}
