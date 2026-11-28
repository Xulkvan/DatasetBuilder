import { connect, reload, setViewport, shot, press, sleep } from './cdp.mjs';
const page = await connect({ width: 1440, height: 900 });
await reload(page);
await sleep(900);
const ev = (e) => page.evaluate(e);
await ev("document.querySelector('#imageListInner .img-row[data-image-id]').click()");
await sleep(1800);
await press(page, 'Backslash', { ctrl: true });
await sleep(900);
const m = await ev(`(() => { const host = document.getElementById('canvasHost'); const card = document.getElementById('canvasCard');
  const hint = document.getElementById('hintBlock'); const hr = hint.getBoundingClientRect(); const cr = card.getBoundingClientRect();
  return { host: { w: host.clientWidth, h: host.clientHeight, display: getComputedStyle(host).display, dir: getComputedStyle(host).flexDirection },
    card: { x: Math.round(cr.x), y: Math.round(cr.y), w: Math.round(cr.width), h: Math.round(cr.height) },
    hint: { x: Math.round(hr.x), y: Math.round(hr.y), w: Math.round(hr.width), h: Math.round(hr.height) },
    sideBySide: Math.abs(hr.y - cr.y) < 40 && hr.x > cr.right, below: hr.y >= cr.bottom - 2 }; })()`);
console.log(JSON.stringify(m));
await shot(page, `${process.env.OUT_DIR}/34-focus-mode-hint-1440.png`);
await press(page, 'Backslash', { ctrl: true });
await sleep(500);
await page.close();
