/**
 * S6 (W10 §10.2) browser matrix on the isolated demo `http://127.0.0.1:8010`.
 *
 * Dependency-free CDP harness (same style as the 2026-11-27 release-verification
 * pass). Checks, per viewport x theme x locale:
 *   - no console errors/warnings and no exceptions;
 *   - no 4xx/5xx response (nothing is deleted in this run, so the allow-list for
 *     a deliberately removed temp project is empty);
 *   - the sidebar measures 272px;
 *   - no horizontal page overflow (documentElement and body).
 * Then: a keyboard-only Tab pass (every stop has a visible ring), reduced
 * motion (fade-only modal, the drag ghost does not travel), reduced
 * transparency (opaque modal), and the armed drag-ghost screenshots under the
 * bin for an image row and for a project row.
 *
 * Writes only to OUT_DIR. Touches no data: the drags are cancelled by moving the
 * pointer back onto the row before releasing, so nothing is trashed.
 *
 * Run: $env:OUT_DIR="<evidence folder>"; node harness/matrix.mjs
 */
import {
  connect, waitFor, reload, setViewport, emulatedMedia, shot, clickSel, press,
  makeReporter, sleep, collectIssues,
} from './cdp.mjs';

const OUT = process.env.OUT_DIR;
if (!OUT) throw new Error('OUT_DIR is required');
const reporter = makeReporter(`${OUT}/matrix/matrix-results.json`);
const { check } = reporter;

const VIEWPORTS = [
  [1280, 1024],
  [1440, 900],
  [1920, 1080],
];
const THEMES = ['light', 'dark'];
const LANGS = ['ru', 'en'];

const IMAGE_ROW = '#imageListInner .img-row[data-image-id]';
const PROJECT_ROW = '#projects > div[data-project-id]';

const page = await connect({ width: 1280, height: 1024 });
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
});
await page.send('Page.bringToFront');
await reload(page);
await sleep(800);

const evalJson = (expr) => page.evaluate(expr);

async function setLang(lang) {
  await evalJson(`window.setLang(${JSON.stringify(lang)})`);
  await sleep(400);
}
async function setTheme(mode) {
  await evalJson(`window.setThemeMode(${JSON.stringify(mode)})`);
  await sleep(400);
}

async function ensureExpanded() {
  const mode = await evalJson("document.documentElement.dataset.shellMode");
  if (mode !== 'expanded') { await clickSel(page, '#sidebarToggleBtn'); await sleep(500); }
  return evalJson("document.documentElement.dataset.shellMode");
}

/** Real mouse input: the drag listens to pointer events. */
async function mousePress(point) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1,
  });
}
async function mouseMove(from, to, steps = 10) {
  for (let i = 1; i <= steps; i++) {
    await page.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: from.x + ((to.x - from.x) * i) / steps,
      y: from.y + ((to.y - from.y) * i) / steps,
      button: 'left',
      buttons: 1,
    });
    await sleep(16);
  }
}
async function mouseRelease(point) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1,
  });
}

async function rowAndBin(selector) {
  return evalJson(`(() => {
    const row = document.querySelector(${JSON.stringify(selector)});
    const bin = document.getElementById('trashToggleBtn');
    if (!row || !bin) return null;
    const name = row.querySelector('.img-name, .proj-name, .row__title') || row;
    const n = name.getBoundingClientRect();
    const b = bin.getBoundingClientRect();
    return {
      name: { left: n.left, cy: n.top + n.height / 2 },
      bin: { cx: b.left + b.width / 2, cy: b.top + b.height / 2,
             left: b.left, bottom: b.bottom },
    };
  })()`);
}

async function ghostPose() {
  return evalJson(`(() => {
    const ghost = document.querySelector('.c-drag-ghost');
    const bin = document.getElementById('trashToggleBtn');
    if (!ghost || !bin) return null;
    const css = getComputedStyle(ghost).transform;
    const m = css === 'none' ? { e: 0, f: 0 } : new DOMMatrixReadOnly(css);
    const b = bin.getBoundingClientRect();
    return {
      tx: m.e, ty: m.f,
      bin: { left: b.left, bottom: b.bottom, cx: b.left + b.width / 2, cy: b.top + b.height / 2 },
      lidOpen: bin.classList.contains('is-lid-open'),
      transition: getComputedStyle(ghost).transition,
    };
  })()`);
}

function layout() {
  return evalJson(`(() => {
    const sidebar = document.getElementById('projectSidebar');
    const sr = sidebar.getBoundingClientRect();
    return {
      sidebarW: Math.round(sr.width),
      docScrollW: document.documentElement.scrollWidth,
      docClientW: document.documentElement.clientWidth,
      bodyScrollW: document.body.scrollWidth,
      bodyScrollH: document.body.scrollHeight,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      theme: document.documentElement.dataset.themeMode || document.documentElement.dataset.theme,
      lang: document.documentElement.lang,
      mode: document.documentElement.dataset.shellMode,
    };
  })()`);
}

try {
  await ensureExpanded();
  const project = await evalJson('({ id: window.currentProjectId, name: window.currentProjectMeta && window.currentProjectMeta.name })');
  console.log('PROJECT', JSON.stringify(project));

  // ---------- viewport x theme x locale ----------
  for (const [w, h] of VIEWPORTS) {
    for (const theme of THEMES) {
      for (const lang of LANGS) {
        const id = `${w}x${h}-${theme}-${lang}`;
        await setViewport(page, w, h);
        page.events.length = 0;
        await setTheme(theme);
        await setLang(lang);
        await reload(page);
        await ensureExpanded();
        await setTheme(theme);
        await setLang(lang);
        await sleep(500);
        const L = await layout();
        await shot(page, `${OUT}/matrix/${id}.png`);
        check(`matrix.${id}.theme`, `${id}: theme and locale applied`, L.theme === theme && L.lang === lang,
          `theme=${L.theme} lang=${L.lang}`);
        check(`matrix.${id}.sidebar272`, `${id}: sidebar is 272px`, L.sidebarW === 272, `w=${L.sidebarW}`);
        check(`matrix.${id}.nooverflow`, `${id}: no horizontal page overflow`,
          L.docScrollW <= L.docClientW + 1 && L.bodyScrollW <= L.innerW + 1,
          `${L.docScrollW}/${L.docClientW} body=${L.bodyScrollW}/${L.innerW}`);
        const issues = collectIssues(page);
        check(`matrix.${id}.console`, `${id}: no console errors or exceptions`,
          issues.consoleErrors.length === 0, JSON.stringify(issues.consoleErrors.slice(0, 5)));
        check(`matrix.${id}.network`, `${id}: no 4xx/5xx response and no failed request`,
          issues.netErrors.length === 0 && issues.failed.length === 0,
          JSON.stringify({ net: issues.netErrors.slice(0, 5), failed: issues.failed.slice(0, 5) }));
      }
    }
  }

  // ---------- keyboard-only pass (1440 light ru) ----------
  await setViewport(page, 1440, 900);
  await setTheme('light');
  await setLang('ru');
  await reload(page);
  await ensureExpanded();
  await sleep(400);
  await evalJson('document.body.focus()');
  const stops = [];
  for (let i = 0; i < 14; i++) {
    await press(page, 'Tab');
    stops.push(await evalJson(`(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const sel = el.id ? '#' + el.id
        : el.closest('[data-action]') ? '[data-action="' + el.closest('[data-action]').dataset.action + '"]'
        : el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/)[0]
        : el.tagName.toLowerCase();
      return {
        sel,
        tag: el.tagName.toLowerCase(),
        outlineW: cs.outlineWidth,
        outlineStyle: cs.outlineStyle,
        boxShadow: cs.boxShadow,
        ring: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || cs.boxShadow !== 'none',
      };
    })()`));
  }
  const real = stops.filter(Boolean);
  const noRing = real.filter((s) => !s.ring);
  check('kb.tab', 'keyboard-only: Tab reaches the shell controls without a mouse', real.length >= 8,
    `stops=${real.length} of ${stops.length}`);
  check('kb.ring', 'keyboard-only: every Tab stop paints a visible focus ring', noRing.length === 0,
    JSON.stringify(noRing.slice(0, 5)));
  await shot(page, `${OUT}/matrix/keyboard-focus.png`);
  await evalJson('document.activeElement.blur()');

  // ---------- reduced motion ----------
  await emulatedMedia(page, [{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const rmMatch = await evalJson("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
  await clickSel(page, '[data-action="openSettings"]');
  await sleep(600);
  const rmModal = await evalJson(`(() => {
    const m = document.querySelector('#settingsModal .c-modal');
    if (!m) return null;
    const cs = getComputedStyle(m);
    return { anim: cs.animationName, opacity: cs.opacity, transform: cs.transform };
  })()`);
  await shot(page, `${OUT}/matrix/reduced-motion-settings.png`);
  await press(page, 'Escape');
  await sleep(400);
  check('rm.match', 'reduced motion: the emulated media query is active', rmMatch === true, `match=${rmMatch}`);
  check('rm.modal', 'reduced motion: the settings modal appears with no travel',
    !!rmModal && rmModal.anim === 'none' && rmModal.opacity === '1',
    JSON.stringify(rmModal));

  // The drag ghost must not travel while the bin is armed.
  const rmRow = await rowAndBin(IMAGE_ROW);
  await mousePress({ x: rmRow.name.left + 24, y: rmRow.name.cy });
  await mouseMove({ x: rmRow.name.left + 24, y: rmRow.name.cy }, { x: rmRow.bin.cx, y: rmRow.bin.cy }, 8);
  await sleep(250);
  const rmPose = await ghostPose();
  const parkX = rmPose ? rmPose.bin.left : NaN;
  const parkY = rmPose ? rmPose.bin.bottom + 16 : NaN;
  check('rm.ghost.armed', 'reduced motion: the bin arms and the lid opens',
    !!rmPose && rmPose.lidOpen === true, JSON.stringify(rmPose));
  check('rm.ghost.travel', 'reduced motion: the drag ghost does not travel to the park',
    !!rmPose && (Math.abs(rmPose.tx - parkX) > 8 || Math.abs(rmPose.ty - parkY) > 8),
    `ghost=(${rmPose ? rmPose.tx.toFixed(1) : 'n/a'},${rmPose ? rmPose.ty.toFixed(1) : 'n/a'}) park=(${parkX.toFixed(1)},${parkY.toFixed(1)})`);
  check('rm.ghost.none', 'reduced motion: the ghost carries no transition',
    !!rmPose && !/transform/.test(rmPose.transition || ''), `transition=${rmPose ? rmPose.transition : 'n/a'}`);
  // Cancel the drag by returning to the row before releasing.
  await mouseMove({ x: rmRow.bin.cx, y: rmRow.bin.cy }, { x: rmRow.name.left + 24, y: rmRow.name.cy }, 6);
  await mouseRelease({ x: rmRow.name.left + 24, y: rmRow.name.cy });
  await sleep(400);
  const rmTrashed = await evalJson("document.querySelector('#trashBadge').textContent");
  console.log('RM badge after cancelled drag', rmTrashed);
  await emulatedMedia(page, []);

  // ---------- reduced transparency ----------
  await emulatedMedia(page, [{ name: 'prefers-reduced-transparency', value: 'reduce' }]);
  const rtMatch = await evalJson("window.matchMedia('(prefers-reduced-transparency: reduce)').matches");
  await clickSel(page, '[data-action="openSettings"]');
  await sleep(600);
  const rtModal = await evalJson(`(() => {
    const m = document.querySelector('#settingsModal .c-modal');
    if (!m) return null;
    const cs = getComputedStyle(m);
    return { bg: cs.backgroundColor, filter: cs.backdropFilter, opacity: cs.opacity };
  })()`);
  await shot(page, `${OUT}/matrix/reduced-transparency-settings.png`);
  await press(page, 'Escape');
  await sleep(400);
  check('rt.match', 'reduced transparency: the emulated media query is active', rtMatch === true, `match=${rtMatch}`);
  check('rt.modal', 'reduced transparency: the modal surface stays opaque with no blur',
    !!rtModal && /^rgb\(/.test(rtModal.bg) && !/blur/.test(rtModal.filter || ''),
    JSON.stringify(rtModal));
  await emulatedMedia(page, []);

  // ---------- armed drag ghost under the bin (image + project) ----------
  await setTheme('light');
  await setLang('ru');
  await reload(page);
  await ensureExpanded();
  await sleep(400);

  for (const [label, selector, file] of [
    ['image', IMAGE_ROW, 'drag-armed-image.png'],
    ['project', PROJECT_ROW, 'drag-armed-project.png'],
  ]) {
    const g = await rowAndBin(selector);
    if (!g) { check(`ghost.${label}`, `${label}: row available`, false, 'no row'); continue; }
    await mousePress({ x: g.name.left + 24, y: g.name.cy });
    await mouseMove({ x: g.name.left + 24, y: g.name.cy }, { x: g.bin.cx, y: g.bin.cy }, 10);
    await sleep(900);
    const pose = await ghostPose();
    await shot(page, `${OUT}/matrix/${file}`);
    const ok = !!pose && Math.abs(pose.tx - pose.bin.left) <= 2
      && Math.abs(pose.ty - (pose.bin.bottom + 16)) <= 2 && pose.lidOpen === true;
    check(`ghost.${label}`, `${label}: armed ghost is parked under the bin`, ok,
      pose ? `tx=${pose.tx.toFixed(1)} ty=${pose.ty.toFixed(1)} `
        + `expected=(${pose.bin.left.toFixed(1)},${(pose.bin.bottom + 16).toFixed(1)}) lid=${pose.lidOpen}` : 'no ghost');
    // Cancel: travel back to the row before the release so nothing is trashed.
    await mouseMove({ x: g.bin.cx, y: g.bin.cy }, { x: g.name.left + 24, y: g.name.cy }, 6);
    await mouseRelease({ x: g.name.left + 24, y: g.name.cy });
    await waitFor(page, "!document.querySelector('.img-row.is-dragging-source')", 5000, 'drag finished');
    await sleep(300);
    const dialog = await evalJson("!!document.querySelector('#dialogModal.open')");
    check(`ghost.${label}.cancel`, `${label}: releasing outside the bin deletes nothing`, dialog === false,
      `dialog=${dialog}`);
  }

  // ---------- restore the demo's own look ----------
  await setTheme('light');
  await setLang('ru');
  const badge = await evalJson("document.getElementById('trashBadge').textContent");
  console.log('final trash badge', badge);
} catch (e) {
  check('harness', 'matrix harness completed without an exception', false,
    String((e && e.stack) || e).slice(0, 800));
} finally {
  reporter.save();
  await page.close();
}
