/**
 * S6 — read the rendered V16.0.0 changelog in both locales: the release notes are
 * the user-visible surface this stage edits, so they are checked in the browser,
 * not only by the contract tests. Read-only.
 *
 * Run: $env:OUT_DIR="<evidence folder>"; node harness/changelog-check.mjs
 */
import { connect, reload, shot, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
if (!OUT) throw new Error('OUT_DIR is required');

const page = await connect({ width: 1440, height: 900 });
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
});
await page.send('Page.bringToFront');
await reload(page);
await sleep(600);

const evalJson = (expr, ms = 30000) => page.send('Runtime.evaluate',
  { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true }, ms)
  .then((r) => {
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  });

const results = [];
const check = (id, name, ok, detail) => {
  results.push({ id, name, ok: ok === true, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${id}] ${name} :: ${detail}`);
};

try {
  for (const [lang, expected, file] of [
    ['ru', 'Исправления после проверки', 'changelog-ru.png'],
    ['en', 'Fixes after the verification pass', 'changelog-en.png'],
  ]) {
    await evalJson(`window.setLang(${JSON.stringify(lang)})`);
    await sleep(400);
    await evalJson('window.openVersions ? window.openVersions() : document.querySelector(\'[data-action="openVersions"]\').click()');
    await sleep(900);
    const text = await evalJson(`(() => {
      const list = document.getElementById('versionsList');
      return list ? list.textContent : '';
    })()`);
    const opened = await evalJson("!!document.getElementById('versionsModal')?.classList.contains('open')");
    check(`${lang}.open`, `${lang}: the versions dialog opens with the V16.0.0 entry`,
      opened === true && text.includes('V16.0.0'), `open=${opened} len=${text.length}`);
    check(`${lang}.category`, `${lang}: the new follow-up category is rendered`,
      text.includes(expected), JSON.stringify(expected));
    check(`${lang}.lines`, `${lang}: the follow-up lines are rendered`,
      ['90%', 'three-dot', 'three points', 'трех точек', 'трёх точек', 'letterbox', 'thumbnail']
        .some((needle) => text.includes(needle)),
      `len=${text.length}`);
    await shot(page, `${OUT}/matrix/${file}`);
    await page.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
    });
    await page.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
    });
    await sleep(400);
  }
  await evalJson("window.setLang('ru')");
} catch (e) {
  check('harness', 'the changelog check ran without an exception', false, String((e && e.stack) || e).slice(0, 600));
} finally {
  console.log(`${results.filter((r) => r.ok).length}/${results.length} checks passed`);
  await page.close();
}
