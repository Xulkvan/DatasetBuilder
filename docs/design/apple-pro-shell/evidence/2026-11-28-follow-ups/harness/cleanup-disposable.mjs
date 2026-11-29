/**
 * Housekeeping for the S6 manual checks: delete the `S6 disposable …` projects
 * (and their images/files) this harness may have left behind. Only the prefix
 * this evidence folder owns is touched; the demo projects are never deleted.
 *
 * Run: node harness/cleanup-disposable.mjs
 */
import { connect, reload, sleep } from './cdp.mjs';

const page = await connect({ width: 1280, height: 800 });
await page.send('Page.bringToFront');
await reload(page);
await sleep(600);

const result = await page.send('Runtime.evaluate', {
  expression: `(async () => {
    const readList = (v) => (Array.isArray(v) ? v : (v.projects || []));
    const before = readList(await window.api('/api/projects'));
    const mine = before.filter((p) => String(p.name || '').startsWith('S6 disposable '));
    const results = [];
    for (const project of mine) {
      try {
        await window.api('/api/projects/' + project.id + '/permanent', { method: 'DELETE' });
        results.push({ id: project.id, removed: true });
      } catch (e) {
        results.push({ id: project.id, removed: false, error: String((e && e.message) || e) });
      }
    }
    const after = readList(await window.api('/api/projects'));
    return { results, remaining: after.map((p) => ({ id: p.id, name: p.name })) };
  })()`,
  returnByValue: true,
  awaitPromise: true,
  userGesture: true,
}, 180000);

console.log(JSON.stringify(result.result ? result.result.value : result, null, 2));
await page.close();
