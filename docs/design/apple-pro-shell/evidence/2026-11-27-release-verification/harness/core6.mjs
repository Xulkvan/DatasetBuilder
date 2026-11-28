import { connect, reload, setViewport, shot, clickSel, press, collectIssues, makeReporter, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
const reporter = makeReporter(`${OUT}/core6-results.json`);
const { check } = reporter;
const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(800);
const ev = (e) => page.evaluate(e);

try {
  // ---------- item 15 + 16 on a real image ----------
  await ev("document.querySelector('#imageListInner .img-row[data-image-id]').click()");
  await sleep(1800);
  const chrome = await ev(`(() => {
    window.zoomReset();
    window.State.boxes.length = 0; window.State.multiSelected.clear(); window.State.selectedIndex = -1;
    window.State.boxes.push({ x: 0.30, y: 0.0, w: 0.30, h: 0.22, label: 'pig', confidence: 0.91, frozen: false, behavior: 'eat', animal_id: 3, keypoints: [] });
    window.renderBoxes();
    const box = document.querySelector('#boxes .box[data-idx="0"]');
    const ch = box.querySelector('.box-chrome');
    const label = box.querySelector('.box-label'); const beh = box.querySelector('.box-beh-badge'); const aid = box.querySelector('.box-aid-badge');
    const edgeN = box.querySelector('.box-edge-n');
    const vp = document.getElementById('canvasViewport').getBoundingClientRect();
    const br = box.getBoundingClientRect(); const cr = ch.getBoundingClientRect();
    const bits = (el) => el ? { text: el.textContent.trim(), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), color: getComputedStyle(el).color } : null;
    const overlap = (a, b) => Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const chip = beh.getBoundingClientRect(); const strip = edgeN.getBoundingClientRect();
    return { insideClass: box.classList.contains('chrome-inside'), vpTop: Math.round(vp.top),
      boxTop: Math.round(br.top), chrome: { top: Math.round(cr.top), bottom: Math.round(cr.bottom), left: Math.round(cr.left) },
      visibleInViewport: cr.top >= vp.top - 1 && cr.bottom <= vp.bottom + 1,
      chromeInsideBoxTop: cr.bottom <= br.top + 30,
      label: bits(label), beh: bits(beh), aid: bits(aid),
      behIcon: beh.querySelector('svg use') ? beh.querySelector('svg use').getAttribute('href') : null,
      chipEdgeOverlapPx: Math.round(overlap(chip, strip)),
      chipPointer: getComputedStyle(beh).pointerEvents,
      chipBg: getComputedStyle(beh).backgroundColor,
      labelBg: getComputedStyle(label).backgroundColor };
  })()`);
  check('item15', 'item 15: a box at the top edge keeps confidence, behaviour and ID chips visible inside the frame',
    chrome.insideClass && chrome.visibleInViewport && chrome.chromeInsideBoxTop && chrome.label.w > 0 && chrome.beh.w > 0 && chrome.aid.w > 0 && !!chrome.behIcon,
    JSON.stringify(chrome));
  await shot(page, `${OUT}/29-top-edge-box.png`);

  const icons = await ev(`(() => {
    const row = document.querySelector('#imageListInner .img-row[data-image-id]');
    const icon = row.querySelector('.img-beh-icon');
    const dot = row.querySelector('.img-beh-dot');
    const colored = [...document.querySelectorAll('#imageListInner [data-beh]')].filter((e) => {
      const c = getComputedStyle(e).color; return !/^rgb\\(161, 161, 166\\)$/.test(c) && !/^rgba?\\(/.test(c) ? false : false;
    }).length;
    return { hasIcon: !!icon, iconColor: icon ? getComputedStyle(icon).color : null,
      oldDot: !!dot, textColor: getComputedStyle(document.documentElement).getPropertyValue('--text-secondary').trim(),
      tooltip: icon ? (icon.dataset.tooltip || icon.closest('[data-tooltip]')?.dataset.tooltip || '') : '',
      colorRules: [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } })
        .filter((r) => r.selectorText && /\\.img-beh-dot|\\[data-beh=/.test(r.selectorText)).length };
  })()`);
  check('item16', 'item 16: the sidebar shows a monochrome behaviour icon (no coloured dot, no [data-beh] colour rules)',
    icons.hasIcon && !icons.oldDot && icons.colorRules === 0, JSON.stringify(icons));
  await shot(page, `${OUT}/30-behaviour-icons.png`);

  // ---------- item 31 below 1100, starting the tour from the rail panel ----------
  await setViewport(page, 1024, 900);
  await reload(page);
  await sleep(900);
  await clickSel(page, '[data-rail-target="projects"]');
  await sleep(700);
  const railOpen = await ev(`(() => ({ mode: document.documentElement.dataset.shellMode, panel: document.documentElement.dataset.railPanel,
    sidebarW: Math.round(document.getElementById('projectSidebar').getBoundingClientRect().width),
    tourVisible: document.getElementById('tourBtn').offsetParent !== null }))()`);
  await clickSel(page, '#tourBtn');
  await sleep(900);
  const steps = [];
  for (let i = 0; i < 9; i++) {
    const s = await ev(`(() => { const sp = document.querySelector('.tour-spotlight'); const r = sp ? sp.getBoundingClientRect() : null;
      const tip = document.querySelector('.tour-tooltip');
      const toggle = document.getElementById('inspectorToggleBtn').getBoundingClientRect();
      const pane = document.getElementById('inspector');
      const pr = pane.getBoundingClientRect();
      const near = (a, b) => Math.abs(a.x - (b.left - 6)) < 6 && Math.abs(a.y - (b.top - 6)) < 6;
      const spot = r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null;
      return { step: ${i + 1}, spot, text: tip ? tip.textContent.replace(/\\s+/g, ' ').trim().slice(0, 60) : '',
        onToggle: spot ? near(spot, toggle) : false, onPane: spot ? (Math.abs(spot.x - (pr.left - 6)) < 6 && Math.abs(spot.y - (pr.top - 6)) < 6) : false,
        shell: document.documentElement.dataset.shellMode }; })()`);
    steps.push(s);
    const next = await ev("(document.getElementById('tourBtnNext') || {}).textContent || ''");
    s.next = next.replace(/\s+/g, ' ').trim();
    if (i < 8) { await ev("document.getElementById('tourBtnNext').click()"); await sleep(500); }
  }
  check('item31.narrow', 'item 31: below 1100px the 9-step tour runs from the rail panel and step 6 targets the inspector toggle',
    railOpen.tourVisible && steps.length === 9 && steps.every((s) => s.spot && s.spot.w > 0) && (steps[5].onToggle || steps[5].onPane),
    JSON.stringify({ railOpen, steps: steps.map((s) => ({ step: s.step, w: s.spot && s.spot.w, onToggle: s.onToggle, onPane: s.onPane, next: s.next })) }));
  await shot(page, `${OUT}/17-tour-step6-1024.png`);
  await press(page, 'Escape');
  await sleep(500);

  // ---------- drag clamp: force the flip-above branch at 240px ----------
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
  const before = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), binBottom: Math.round(document.getElementById('trashToggleBtn').getBoundingClientRect().bottom) }; })()`);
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
  check('item12.flip', 'item 12: with no room below, the ghost flips above the bin and is clamped to the viewport',
    typeof flip === 'object' && flip.top >= 0 && flip.bottom <= flip.vh && flip.aboveBin, JSON.stringify({ before, flip }));

  // ---------- counts for the release-notes claim ----------
  const counts = await ev(`Promise.all([
    fetch('/api/projects').then((r) => r.json()),
    fetch('/api/projects/1/images?limit=1&offset=0').then((r) => r.json()),
    fetch('/api/projects/1/trash').then((r) => r.json()).catch(() => null),
    fetch('/api/projects/1/tags').then((r) => r.json()).catch(() => null),
  ]).then(([projects, images, trash, tags]) => ({ projects, total: images.total, projectTotal: images.project_total,
    trashCount: Array.isArray(trash) ? trash.length : (trash && (trash.items || []).length), tagCount: Array.isArray(tags) ? tags.length : null }))`);
  check('extra.counts', 'extra: demo data counts recorded for the release-notes claim', true, JSON.stringify(counts));

  const issues = collectIssues(page);
  check('extra.console6', 'extra: no console errors in the final session', issues.consoleErrors.length === 0, JSON.stringify(issues.consoleErrors.slice(0, 5)));
} catch (e) {
  check('harness6', 'core6 harness completed', false, String(e && e.stack || e).slice(0, 900));
} finally {
  reporter.save();
  await page.close();
}
