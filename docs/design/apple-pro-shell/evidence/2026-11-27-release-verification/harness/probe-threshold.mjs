import { connect, reload, clickSel, waitFor, sleep } from './cdp.mjs';
const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(600);
const ev = (e) => page.evaluate(e);

console.log('api info type:', await ev("window.api('/api/projects/1/info').then((r) => ({ keys: Object.keys(r || {}), min: r && r.min_confidence, type: typeof r }))"));

const id = await ev(`window.api('/api/projects', { method: 'POST', body: new URLSearchParams({ name: 'QA threshold probe', object_class: 'pig', object_class_source: 'list' }) }).then((r) => r.id)`);
console.log('temp id', id);
await reload(page);
await waitFor(page, `!!document.querySelector('#projects > div[data-project-id="${id}"]')`, 15000);
await ev(`document.querySelector('#projects > div[data-project-id="${id}"]').click()`);
await sleep(1500);

await ev(`window.openProjectEdit(${id})`);
await sleep(1200);
const s1 = await ev(`({ open: document.getElementById('projectModal').classList.contains('open'), disabled: document.getElementById('projectModalOk').disabled, value: document.getElementById('projectMinConfInput').value, resetDisabled: document.getElementById('projectMinConfResetBtn').disabled })`);
console.log('opened', s1);
await ev(`(() => { const s = document.getElementById('projectMinConfInput'); s.value = '60'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await sleep(400);
const s2 = await ev(`({ disabled: document.getElementById('projectModalOk').disabled, out: document.getElementById('projectMinConfValue').textContent })`);
console.log('after input', s2);
await clickSel(page, '#projectModalOk');
await sleep(2500);
const s3 = await ev(`({ open: document.getElementById('projectModal').classList.contains('open'), status: document.getElementById('status').textContent, err: document.getElementById('status').className })`);
console.log('after ok', s3);
console.log('info now', await ev(`window.api('/api/projects/${id}/info').then((r) => r && r.min_confidence)`));

await ev(`window.openProjectEdit(${id})`);
await sleep(1200);
const s4 = await ev(`({ open: document.getElementById('projectModal').classList.contains('open'), disabled: document.getElementById('projectModalOk').disabled, value: document.getElementById('projectMinConfInput').value, out: document.getElementById('projectMinConfValue').textContent, resetDisabled: document.getElementById('projectMinConfResetBtn').disabled })`);
console.log('reopened', s4);
await clickSel(page, '#projectMinConfResetBtn');
await sleep(400);
const s5 = await ev(`({ disabled: document.getElementById('projectModalOk').disabled, value: document.getElementById('projectMinConfInput').value, out: document.getElementById('projectMinConfValue').textContent, resetDisabled: document.getElementById('projectMinConfResetBtn').disabled })`);
console.log('after reset', s5);
await clickSel(page, '#projectModalOk');
await sleep(2500);
const s6 = await ev(`({ open: document.getElementById('projectModal').classList.contains('open'), status: document.getElementById('status').textContent })`);
console.log('after ok2', s6);
console.log('info now2', await ev(`window.api('/api/projects/${id}/info').then((r) => r && r.min_confidence)`));

await ev(`window.api('/api/projects/${id}/permanent', { method: 'DELETE' })`);
await sleep(800);
console.log('cleanup done');
await page.close();
