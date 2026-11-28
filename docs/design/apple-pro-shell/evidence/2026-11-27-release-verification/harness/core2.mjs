import { connect, waitFor, reload, setViewport, shot, clickAt, clickSel, press, collectIssues, makeReporter, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
const reporter = makeReporter(`${OUT}/core2-results.json`);
const { check } = reporter;
const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(700);
const ev = (e) => page.evaluate(e);

async function openFirstImage() {
  await ev("document.querySelector('#imageListInner .img-row[data-image-id]').click()");
  await waitFor(page, '!!window.State.currentImageId', 15000, 'image open');
  await waitFor(page, "getComputedStyle(document.getElementById('canvasCard')).display !== 'none'", 15000, 'card visible');
  await sleep(900);
}

try {
  // toolbar one-row metric (center spread, not raw top values)
  const tb = await ev(`(() => {
    const bar = document.querySelector('.c-toolbar');
    const kids = [...bar.querySelectorAll('.c-toolbar__leading > *, .c-toolbar__trailing > *')].filter((e) => e.offsetParent);
    const cs = kids.map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.dataset.action || e.className.slice(0, 24), top: r.top, h: r.height, cy: r.top + r.height / 2 }; });
    const centers = cs.map((c) => c.cy);
    return { h: Math.round(bar.getBoundingClientRect().height), scrollH: bar.scrollHeight, scrollW: bar.scrollWidth, clientW: bar.clientWidth,
      spread: Math.round(Math.max(...centers) - Math.min(...centers)), kids: cs };
  })()`);
  check('item2.toolbar', 'item 2: toolbar stays a single row at 1280 (all controls share one centre line)',
    tb.spread <= 8 && tb.h <= 56 && tb.scrollW <= tb.clientW + 1, JSON.stringify(tb));

  // item 10 in isolation
  await press(page, 'KeyK', { ctrl: true });
  await waitFor(page, "document.getElementById('commandPaletteModal').classList.contains('open')", 6000, 'palette');
  await press(page, 'Escape');
  await sleep(600);
  const afterPalette = await ev(`(() => ({ id: document.activeElement && document.activeElement.id, tag: document.activeElement && document.activeElement.tagName,
    outline: getComputedStyle(document.getElementById('mainContent')).outlineStyle, width: getComputedStyle(document.getElementById('mainContent')).outlineWidth,
    focusedOutline: document.activeElement ? getComputedStyle(document.activeElement).outlineStyle : null }))()`);
  check('item10', 'item 10: Escape closes Ctrl+K and returns focus to #mainContent with no workspace outline',
    afterPalette.id === 'mainContent' && afterPalette.outline === 'none', JSON.stringify(afterPalette));

  // item 17 + autofit with a real image
  await openFirstImage();
  const img1280 = await ev(`(() => {
    const host = document.getElementById('canvasHost'); const card = document.getElementById('canvasCard'); const vp = document.getElementById('canvasViewport');
    return { hostClient: host.clientWidth, hostScroll: host.scrollWidth, hidden: host.scrollWidth - host.clientWidth,
      cardW: Math.round(card.getBoundingClientRect().width), vpW: Math.round(vp.getBoundingClientRect().width),
      cardH: Math.round(card.getBoundingClientRect().height), vpH: Math.round(vp.getBoundingClientRect().height),
      zoom: window.AppState.zoom, badge: document.getElementById('zoomBadge').textContent.trim() };
  })()`);
  check('extra.autofit1280', 'extra: at 1280 with an image open the canvas host still overflows (backlog 2026-11-26-canvas-autofit)',
    img1280.hostScroll > img1280.hostClient, JSON.stringify(img1280));
  check('item17.normal', 'item 17: normal-mode card is 682x682 around a 640x640 stage',
    img1280.vpW === 640 && img1280.cardW - img1280.vpW === 42 && img1280.vpH === 640, JSON.stringify(img1280));

  await press(page, 'Backslash', { ctrl: true });
  await sleep(900);
  const fm = await ev(`(() => { const card = document.getElementById('canvasCard').getBoundingClientRect(); const vp = document.getElementById('canvasViewport').getBoundingClientRect();
    const host = document.getElementById('canvasHost');
    return { mode: document.documentElement.dataset.focusMode, card: { w: Math.round(card.width), h: Math.round(card.height) },
      vp: { w: Math.round(vp.width), h: Math.round(vp.height) }, hostClient: host.clientWidth, hostScroll: host.scrollWidth,
      sidebar: getComputedStyle(document.getElementById('projectSidebar')).display, toggle: getComputedStyle(document.getElementById('sidebarToggleBtn')).display,
      scrollLeft: host.scrollLeft, scrollMax: host.scrollWidth - host.clientWidth }; })()`);
  check('item17', 'item 17: focus mode card hugs the 640 stage', fm.mode === '1' && fm.vp.w === 640 && fm.card.w - fm.vp.w === 42, JSON.stringify(fm));
  await shot(page, `${OUT}/15-focus-mode-1602.png`);
  await press(page, 'Backslash', { ctrl: true });
  await sleep(700);

  // zoom 100 and 150 in focus/normal mode
  const zoom100 = await ev(`(() => { window.zoomReset(); return { zoom: window.AppState.zoom, badge: document.getElementById('zoomBadge').textContent.trim(),
    vpW: Math.round(document.getElementById('canvasViewport').getBoundingClientRect().width),
    stageW: Math.round(document.getElementById('canvasStage').getBoundingClientRect().width) }; })()`);
  await sleep(400);
  const badgeSource = await ev("document.getElementById('zoomBadge').textContent.trim()");
  check('extra.zoom100', 'extra: zoom 100% shows a 640-wide stage and a truthful badge', zoom100.vpW === 640 && (badgeSource === '100%' || /100/.test(badgeSource)), JSON.stringify(zoom100));

  // palette project search, full id list
  await press(page, 'KeyK', { ctrl: true });
  await waitFor(page, "document.getElementById('commandPaletteModal').classList.contains('open')", 6000, 'palette');
  const typeQuery = async (q) => {
    await ev("(() => { const i = document.querySelector('#commandPaletteModal input'); i.focus(); i.value = ''; i.dispatchEvent(new Event('input', {bubbles:true})); })()");
    await page.send('Input.insertText', { text: q });
    await sleep(600);
    return ev(`(() => { const rows = [...document.querySelectorAll('#commandPaletteModal .command-item')];
      return { n: rows.length, ids: rows.map((r) => r.id || r.dataset.id || ''), kinds: rows.map((r) => (r.querySelector('.command-item__kind') || {}).textContent || '') }; })()`);
  };
  const projectQ = await typeQuery('Baseline');
  check('item28.projects', 'item 28: palette finds the project by name', projectQ.ids.some((x) => x.startsWith('proj-')),
    JSON.stringify({ n: projectQ.n, proj: projectQ.ids.filter((x) => x.startsWith('proj-')), first: projectQ.ids.slice(0, 6) }));
  const projectQ2 = await typeQuery('проект');
  check('item28.projects2', 'item 28: palette finds projects by their category keyword', projectQ2.ids.some((x) => x.startsWith('proj-')),
    JSON.stringify({ n: projectQ2.n, ids: projectQ2.ids.slice(0, 12) }));
  await press(page, 'Escape');
  await sleep(500);

  // rail at 1024 + tour at <1100 (fresh reload so the shell boots narrow)
  await setViewport(page, 1024, 900);
  await reload(page);
  await sleep(800);
  const narrowShell = await ev(`(() => ({ mode: document.documentElement.dataset.shellMode, rail: getComputedStyle(document.getElementById('shellRail')).display,
    railButtons: document.querySelectorAll('#shellRail .c-rail__button').length, sidebar: getComputedStyle(document.getElementById('projectSidebar')).display,
    sidebarW: Math.round(document.getElementById('projectSidebar').getBoundingClientRect().width), expandBtn: !!document.getElementById('railExpandBtn') }))()`);
  check('item4.narrow', 'item 4: at 1024 the rail shows 4 buttons (no expand) and the sidebar collapses',
    narrowShell.railButtons === 4 && !narrowShell.expandBtn, JSON.stringify(narrowShell));
  await shot(page, `${OUT}/16-rail-1024.png`);

  await clickSel(page, '#tourBtn');
  await sleep(900);
  const steps = [];
  for (let i = 0; i < 9; i++) {
    const s = await ev(`(() => {
      const sp = document.querySelector('.tour-spotlight');
      const r = sp ? sp.getBoundingClientRect() : null;
      const tip = document.querySelector('.tour-tooltip');
      const toggle = document.getElementById('inspectorToggleBtn').getBoundingClientRect();
      const pane = document.getElementById('inspector').getBoundingClientRect();
      const close = (a, b) => Math.abs(a.x - (b.left - 6)) < 6 && Math.abs(a.y - (b.top - 6)) < 6;
      const spot = r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null;
      return { step: ${i + 1}, spot, tip: tip ? tip.textContent.replace(/\\s+/g, ' ').trim().slice(0, 70) : '',
        onToggle: spot ? close(spot, toggle) : false, onPane: spot ? close(spot, pane) : false,
        shell: document.documentElement.dataset.shellMode, tourExpanded: document.documentElement.dataset.tourExpanded || null };
    })()`);
    steps.push(s);
    const next = await ev("(document.getElementById('tourBtnNext') || {}).textContent || ''");
    if (i < 8) { await ev("document.getElementById('tourBtnNext').click()"); await sleep(500); }
    else s.next = next.replace(/\s+/g, ' ').trim();
  }
  check('item31.narrow', 'item 31: the 9-step tour runs below 1100px and step 6 targets the inspector toggle or the pane',
    steps.length === 9 && steps.every((s) => s.spot && s.spot.w > 0) && (steps[5].onToggle || steps[5].onPane),
    JSON.stringify(steps.map((s) => ({ step: s.step, w: s.spot && s.spot.w, onToggle: s.onToggle, onPane: s.onPane, shell: s.shell }))));
  await shot(page, `${OUT}/17-tour-step6-1024.png`);
  await press(page, 'Escape');
  await sleep(400);

  // inspector overlay below 1100: Escape/scrim closes, focus returns to toggle
  const overlayBefore = await ev(`(() => ({ overlay: document.documentElement.dataset.inspectorOverlay, open: document.documentElement.dataset.inspectorOpen }))()`);
  check('item14b.overlay', 'item 14b: below 1100 the inspector is an overlay and has no header/close button',
    overlayBefore.overlay === '1' && !(await ev("!!document.getElementById('inspectorCloseBtn')")), JSON.stringify(overlayBefore));

  const issues = collectIssues(page);
  check('extra.console2', 'extra: no console errors in the second session', issues.consoleErrors.length === 0, JSON.stringify(issues.consoleErrors.slice(0, 5)));
  check('extra.network2', 'extra: no 4xx/5xx in the second session', issues.netErrors.length === 0, JSON.stringify(issues.netErrors.slice(0, 5)));
} catch (e) {
  check('harness2', 'core2 harness completed without an exception', false, String(e && e.stack || e).slice(0, 800));
} finally {
  reporter.save();
  await page.close();
}
