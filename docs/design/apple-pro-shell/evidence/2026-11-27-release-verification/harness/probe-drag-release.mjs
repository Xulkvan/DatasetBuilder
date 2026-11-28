import { connect, reload, sleep } from './cdp.mjs';
import fs from 'node:fs';
const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(900);
const ev = (e) => page.evaluate(e);

const trashIds = () => ev("fetch('/api/projects/1/trash').then((r) => r.json()).then((a) => a.map((x) => x.id))");
console.log('trash before', await trashIds());
// restore the image the clamp test deleted
console.log('restore 1', await ev("window.api('/api/images/1/restore', { method: 'POST' }).then((r) => r).catch((e) => String(e))"));
await sleep(800);
console.log('trash after restore', await trashIds());

// probe: arm the bin, move away, release outside the bin
const geo = await ev(`(() => { const row = document.querySelector('.img-row[data-image-id]'); const bin = document.getElementById('trashToggleBtn');
  const r = row.getBoundingClientRect(); const b = bin.getBoundingClientRect();
  return { id: row.dataset.imageId, from: { x: r.left + Math.min(120, r.width / 2), y: r.top + Math.min(16, r.height / 2) }, bin: { x: b.left + b.width / 2, y: b.top + b.height / 2 } }; })()`);
console.log('geo', geo);
const move = async (from, to, steps = 10) => {
  for (let i = 1; i <= steps; i++) {
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, button: 'left', buttons: 1 });
    await sleep(16);
  }
};
await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.from.x, y: geo.from.y, button: 'none', buttons: 0 });
await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.from.x, y: geo.from.y, button: 'left', buttons: 1, clickCount: 1 });
await move(geo.from, geo.bin, 12);
await sleep(400);
const armed = await ev("document.getElementById('trashToggleBtn').classList.contains('is-lid-open')");
await move(geo.bin, { x: 800, y: 600 }, 10);
await sleep(300);
const armedAfter = await ev("document.getElementById('trashToggleBtn').classList.contains('is-lid-open')");
await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 800, y: 600, button: 'left', buttons: 0, clickCount: 1 });
await sleep(1200);
const after = await trashIds();
const deleted = after.includes(Number(geo.id));
const toast = await ev("(document.querySelector('.c-toast__message') || {}).textContent || ''");
console.log(JSON.stringify({ armed, armedAfter, deleted, toast, id: geo.id, trash: after }));
// restore if the release committed
if (deleted) {
  console.log('restore', await ev(`window.api('/api/images/${geo.id}/restore', { method: 'POST' }).catch((e) => String(e))`));
  await sleep(800);
}
console.log('trash final', await trashIds());
await page.close();
