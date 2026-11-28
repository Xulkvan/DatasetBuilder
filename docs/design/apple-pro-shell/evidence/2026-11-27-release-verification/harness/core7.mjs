import { connect, reload, setViewport, shot, clickSel, press, collectIssues, makeReporter, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
const reporter = makeReporter(`${OUT}/core7-results.json`);
const { check } = reporter;
const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(800);
const ev = (e) => page.evaluate(e);

try {
  // ---------- item 15: box at the visible top edge (crop-aware) ----------
  await ev("document.querySelector('#imageListInner .img-row[data-image-id]').click()");
  await sleep(1800);
  const chrome = await ev(`(() => {
    window.zoomReset();
    const top = (window.State.crop ? window.State.crop.padY : 0) / 640 + 0.004;
    window.State.boxes.length = 0; window.State.multiSelected.clear(); window.State.selectedIndex = -1;
    window.State.boxes.push({ x: 0.30, y: top, w: 0.30, h: 0.22, label: 'pig', confidence: 0.91, frozen: false, behavior: 'eat', animal_id: 3, keypoints: [] });
    window.renderBoxes();
    const box = document.querySelector('#boxes .box[data-idx="0"]');
    const ch = box.querySelector('.box-chrome');
    const label = box.querySelector('.box-label'); const beh = box.querySelector('.box-beh-badge'); const aid = box.querySelector('.box-aid-badge');
    const edgeN = box.querySelector('.box-edge-n');
    const vp = document.getElementById('canvasViewport').getBoundingClientRect();
    const br = box.getBoundingClientRect(); const cr = ch.getBoundingClientRect();
    const bits = (el) => ({ text: el.textContent.trim(), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) });
    const overlap = (a, b) => Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const chip = beh.getBoundingClientRect(); const strip = edgeN.getBoundingClientRect();
    return { top, insideClass: box.classList.contains('chrome-inside'), vpTop: Math.round(vp.top), vpBottom: Math.round(vp.bottom),
      boxTop: Math.round(br.top), chrome: { top: Math.round(cr.top), bottom: Math.round(cr.bottom) },
      visibleInViewport: cr.top >= vp.top - 1 && cr.bottom <= vp.bottom + 1, chromeInsideBoxTop: cr.bottom <= br.top + 30,
      label: bits(label), beh: bits(beh), aid: bits(aid), behIcon: beh.querySelector('svg use').getAttribute('href'),
      chipEdgeOverlapPx: Math.round(overlap(chip, strip)), chipPointer: getComputedStyle(beh).pointerEvents, chipBg: getComputedStyle(beh).backgroundColor,
      labelColor: getComputedStyle(label).color };
  })()`);
  check('item15', 'item 15: at the visible top edge the confidence/behaviour/ID chrome is inside the frame and fully visible',
    chrome.insideClass && chrome.visibleInViewport && chrome.chromeInsideBoxTop && chrome.label.w > 0 && chrome.beh.w > 0 && chrome.aid.w > 0 && chrome.behIcon === '#i-behavior-eat',
    JSON.stringify(chrome));
  await shot(page, `${OUT}/29-top-edge-box.png`);

  // ---------- item 31 below 1100, from the rail home panel ----------
  await setViewport(page, 1024, 900);
  await reload(page);
  await sleep(900);
  await clickSel(page, '[data-rail-target="home"]');
  await sleep(800);
  const panel = await ev(`(() => { const b = document.querySelector('#projectSidebar .brand'); const r = b.getBoundingClientRect();
    const btn = document.getElementById('tourBtn').getBoundingClientRect();
    return { panel: document.documentElement.dataset.railPanel, brandDisplay: getComputedStyle(b).display, brandW: Math.round(r.width),
      tour: { w: Math.round(btn.width), h: Math.round(btn.height), x: Math.round(btn.x), y: Math.round(btn.y) } }; })()`);
  await clickSel(page, '#tourBtn');
  await sleep(900);
  const started = await ev(`({ dots: document.querySelectorAll('.tour-dot').length, expanded: document.documentElement.dataset.tourExpanded || null,
    mode: document.documentElement.dataset.shellMode, next: !!document.getElementById('tourBtnNext') })`);
  const steps = [];
  for (let i = 0; i < 9; i++) {
    const s = await ev(`(() => { const sp = document.querySelector('.tour-spotlight'); const r = sp ? sp.getBoundingClientRect() : null;
      const tip = document.querySelector('.tour-tooltip');
      const toggle = document.getElementById('inspectorToggleBtn').getBoundingClientRect();
      const pane = document.getElementById('inspector').getBoundingClientRect();
      const near = (a, left, top) => Math.abs(a.x - (left - 6)) < 6 && Math.abs(a.y - (top - 6)) < 6;
      const spot = r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null;
      return { step: ${i + 1}, spot, text: tip ? tip.textContent.replace(/\\s+/g, ' ').trim().slice(0, 50) : '',
        onToggle: spot ? near(spot, toggle.left, toggle.top) : false, onPane: spot ? near(spot, pane.left, pane.top) : false }; })()`);
    steps.push(s);
    if (i < 8) {
      const has = await ev("!!document.getElementById('tourBtnNext')");
      if (!has) break;
      await ev("document.getElementById('tourBtnNext').click()");
      await sleep(500);
    }
  }
  check('item31.narrow', 'item 31: below 1100px the tour starts from the rail home panel, expands the shell and step 6 targets the inspector toggle',
    panel.brandDisplay !== 'none' && panel.tour.w > 0 && started.dots === 9 && started.expanded === '1' && steps.length === 9
      && steps.every((s) => s.spot && s.spot.w > 0) && (steps[5].onToggle || steps[5].onPane),
    JSON.stringify({ panel, started, steps: steps.map((s) => ({ step: s.step, w: s.spot && s.spot.w, onToggle: s.onToggle, onPane: s.onPane })) }));
  await shot(page, `${OUT}/17-tour-step6-1024.png`);
  await press(page, 'Escape');
  await sleep(500);

  // ---------- drag clamp: flip-above at a 240px viewport ----------
  await setViewport(page, 1280, 1024);
  await reload(page);
  await sleep(1200);
  const geo = await ev(`(() => { const row = document.querySelector('.img-row[data-image-id]'); const bin = document.getElementById('trashToggleBtn');
    const r = row.getBoundingClientRect(); const b = bin.getBoundingClientRect();
    return { from: { x: r.left + Math.min(120, r.width / 2), y: r.top + Math.min(16, r.height / 2) }, bin: { x: b.left + b.width / 2, y: b.top + b.height / 2 } }; })()`);
  const move = async (from, to, steps = 10) => {
    for (let i = 1; i <= steps; i++) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, button: 'left', buttons: 1 });
      await sleep(16);
    }
  };
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.from.x, y: geo.from.y, button: 'none', buttons: 0 });
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.from.x, y: geo.from.y, button: 'left', buttons: 1, clickCount: 1 });
  await move(geo.from, { x: geo.from.x + 40, y: geo.from.y + 40 }, 6);
  await move({ x: geo.from.x + 40, y: geo.from.y + 40 }, geo.bin, 10);
  await sleep(400);
  const parked = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), binBottom: Math.round(document.getElementById('trashToggleBtn').getBoundingClientRect().bottom),
      lid: document.getElementById('trashToggleBtn').classList.contains('is-lid-open') }; })()`);
  await setViewport(page, 1280, 240);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.bin.x + 2, y: geo.bin.y + 2, button: 'left', buttons: 1 });
  await sleep(1000);
  const flip = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return 'gone'; const r = g.getBoundingClientRect();
    const bin = document.getElementById('trashToggleBtn').getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, binBottom: Math.round(bin.bottom), aboveBin: r.bottom <= bin.bottom }; })()`);
  await shot(page, `${OUT}/31-drag-ghost-flip-240.png`);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 900, y: 120, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(600);
  await setViewport(page, 1280, 1024);
  check('item12.flip', 'item 12: with no room below, the ghost flips above the bin and stays clamped inside the viewport',
    parked && parked.lid === true && typeof flip === 'object' && flip.top >= 0 && flip.bottom <= flip.vh && flip.aboveBin,
    JSON.stringify({ parked, flip }));

  // ---------- demo counts ----------
  const counts = await ev(`Promise.all([
    fetch('/api/projects').then((r) => r.json()),
    fetch('/api/projects/1/images?limit=1&offset=0').then((r) => r.json()),
    fetch('/api/projects/1/trash').then((r) => r.json()).catch(() => null),
    fetch('/api/projects/1/tags').then((r) => r.json()).catch(() => null),
  ]).then(([projects, images, trash, tags]) => ({ projectNames: projects.map((p) => p.name), active: images.total, projectTotal: images.project_total,
    trash: Array.isArray(trash) ? trash.length : (trash && (trash.items || []).length), tags: Array.isArray(tags) ? tags.length : null }))`);
  check('extra.counts', 'extra: demo counts recorded for the release-notes claim', true, JSON.stringify(counts));

  const issues = collectIssues(page);
  check('extra.console7', 'extra: no console errors in the final session', issues.consoleErrors.length === 0, JSON.stringify(issues.consoleErrors.slice(0, 5)));
} catch (e) {
  check('harness7', 'core7 harness completed', false, String(e && e.stack || e).slice(0, 900));
} finally {
  reporter.save();
  await page.close();
}
