import { connect, reload, setViewport, shot, clickSel, sleep } from './cdp.mjs';
const page = await connect({ width: 1024, height: 900 });
await reload(page);
await sleep(900);
const ev = (e) => page.evaluate(e);
const state = () => ev(`(() => { const q = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
  return { rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, display: cs.display, position: cs.position, visibility: cs.visibility, opacity: cs.opacity, zIndex: cs.zIndex, width: cs.width, transform: cs.transform }; };
  return { html: { mode: document.documentElement.dataset.shellMode, panel: document.documentElement.dataset.railPanel },
    sidebar: q('#projectSidebar'), brand: q('#projectSidebar .brand'), body: q('#sidebarBodyPanel'), tour: q('#tourBtn'),
    workspace: q('.c-workspace'), at100: (document.elementFromPoint(100, 120) || {}).id || null,
    at100_300: (document.elementFromPoint(100, 300) || {}).className || null }; })()`);
console.log('boot', JSON.stringify(await state(), null, 1));
await shot(page, `${process.env.OUT_DIR}/32-rail-boot-1024.png`);
await clickSel(page, '[data-rail-target="projects"]');
await sleep(900);
console.log('after click', JSON.stringify(await state(), null, 1));
await shot(page, `${process.env.OUT_DIR}/33-rail-panel-1024.png`);
await page.close();
