import { connect, reload, setViewport, clickSel, sleep } from './cdp.mjs';
const page = await connect({ width: 1024, height: 900 });
await reload(page);
await sleep(900);
const ev = (e) => page.evaluate(e);
console.log('boot', await ev(`({ mode: document.documentElement.dataset.shellMode, railPanel: document.documentElement.dataset.railPanel,
  sidebarW: Math.round(document.getElementById('projectSidebar').getBoundingClientRect().width),
  viewMode: window.viewMode, trash: document.getElementById('imagesSection').classList.contains('trash-mode'),
  tourBtn: (() => { const r = document.getElementById('tourBtn').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), offsetParent: !!document.getElementById('tourBtn').offsetParent }; })() })`));
await clickSel(page, '[data-rail-target="projects"]');
await sleep(800);
console.log('after rail click', await ev(`({ mode: document.documentElement.dataset.shellMode, railPanel: document.documentElement.dataset.railPanel,
  sidebarW: Math.round(document.getElementById('projectSidebar').getBoundingClientRect().width),
  tourBtn: (() => { const r = document.getElementById('tourBtn').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), visible: !!document.getElementById('tourBtn').offsetParent }; })(),
  elementAtTourCentre: (() => { const r = document.getElementById('tourBtn').getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2); return el ? (el.id || el.className) : null; })() })`));
await clickSel(page, '#tourBtn');
await sleep(900);
console.log('after tour click', await ev(`({ overlay: !!document.querySelector('.tour-overlay'), display: (document.querySelector('.tour-overlay') || {}).style ? getComputedStyle(document.querySelector('.tour-overlay')).display : null,
  dots: document.querySelectorAll('.tour-dot').length, status: document.getElementById('status').textContent,
  tourIdx: window._tourIdx, expanded: document.documentElement.dataset.tourExpanded || null, mode: document.documentElement.dataset.shellMode,
  tooltip: (document.querySelector('.tour-tooltip') || {}).textContent ? document.querySelector('.tour-tooltip').textContent.replace(/\\s+/g,' ').trim().slice(0,50) : null })`));
console.log('startTour exists', await ev('typeof window.startTour'));
await ev('window.startTour && window.startTour()');
await sleep(900);
console.log('after startTour()', await ev(`({ dots: document.querySelectorAll('.tour-dot').length, display: (() => { const o = document.querySelector('.tour-overlay'); return o ? getComputedStyle(o).display : null; })(),
  next: !!document.getElementById('tourBtnNext'), status: document.getElementById('status').textContent, expanded: document.documentElement.dataset.tourExpanded || null })`));
await page.close();
