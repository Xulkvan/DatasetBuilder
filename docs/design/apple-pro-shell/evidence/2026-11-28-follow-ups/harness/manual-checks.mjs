/**
 * S6 (W10 §10.3) manual checks on the isolated demo `http://127.0.0.1:8010`.
 *
 * Both checks are declared owner-approved in the plan (§10.3) and are limited to
 * what the instance already has: `mobile_sam.pt` is installed (SAM reports
 * `loaded:true`) and the active detection model is a local file. No download, no
 * training, no full pipeline, no restart.
 *
 * A. N4 — a real SAM click on a pig and a real native Enter:
 *    `#samBtn` → click the photo → Enter adds the preview box, SAM mode stays on,
 *    the image does not change → `Ctrl+Z` restores the exact annotation rows the
 *    image had before. The preview hint is also read: it must be the one
 *    parameterised string (`sam.hint.acceptScore`), not a concatenation.
 *
 * B. W1.1 — a debug autolabel on a **disposable** image:
 *    a temporary project and a copy of one demo thumbnail are created, the debug
 *    run is executed through `window.runAutolabel()`, `window.State.boxes` must
 *    carry the server ids, and a save after raising the project threshold to
 *    95% must keep every annotation (the pre-fix path sent `id: null` and the
 *    upsert deleted the omitted rows). The temporary project is removed at the
 *    end and the demo project is not touched.
 *
 * Run: $env:OUT_DIR="<evidence folder>"; node harness/manual-checks.mjs
 */
import {
  connect, waitFor, reload, shot, press, makeReporter, sleep,
} from './cdp.mjs';

const OUT = process.env.OUT_DIR;
if (!OUT) throw new Error('OUT_DIR is required');
const reporter = makeReporter(`${OUT}/manual/manual-results.json`);
const { check } = reporter;

const page = await connect({ width: 1440, height: 900 });
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: "try{localStorage.setItem('pdb_tour_done','1')}catch(e){}",
});
await page.send('Page.bringToFront');
await reload(page);
await sleep(800);

const evalJson = async (expr, ms = 45000) => {
  const r = await page.send('Runtime.evaluate',
    { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true }, ms);
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.text + ' '
      + (r.exceptionDetails.exception?.description || ''));
  }
  return r.result.value;
};

async function clickAt(point) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: point.x, y: point.y, button: 'none', buttons: 0,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(200);
}

async function clickSel(selector) {
  const p = await evalJson(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!p) throw new Error(`no element ${selector}`);
  await clickAt(p);
}

async function ensureExpanded() {
  const mode = await evalJson("document.documentElement.dataset.shellMode");
  if (mode !== 'expanded') { await clickSel('#sidebarToggleBtn'); await sleep(500); }
}

const annotations = () => evalJson(`fetch('/api/images/' + window.State.currentImageId + '/annotations')
  .then((r) => (r.ok ? r.json() : null))
  .then((rows) => (rows || []).map((b) => [b.id, b.x, b.y, b.w, b.h, b.label]))`);

async function openImage(id) {
  await evalJson(`window.selectImage(${id})`);
  await waitFor(page, `window.State.currentImageId === ${id}`, 15000, `image ${id}`);
  await waitFor(page, "!!document.getElementById('image').getAttribute('src')", 15000, 'image painted');
  await sleep(600);
}

/* ================= A. N4 — SAM click + Enter ================= */
async function checkSam() {
  await ensureExpanded();
  await evalJson("window.setThemeMode('light')");
  await evalJson("window.setLang('ru')");
  await openImage(323);
  const before = await annotations();
  const samStatus = await evalJson("fetch('/api/sam/status').then(r => r.json()).then(s => ({ model: s.model, loaded: s.loaded }))");
  check('n4.samStatus', 'N4: the SAM checkpoint is installed and loaded',
    samStatus.loaded === true, JSON.stringify(samStatus));
  check('n4.open', 'N4: image 323 is open with its saved annotations', before.length > 0,
    `rows=${JSON.stringify(before)}`);

  // The point the user aims at: the centre of the first saved pig.
  const aim = await evalJson(`(() => {
    const b = window.State.boxes[0];
    const crop = window.State.crop || { padX: 0, padY: 0, width: 640, height: 640 };
    const vp = document.getElementById('canvasViewport').getBoundingClientRect();
    const nx = b.x + b.w / 2, ny = b.y + b.h / 2;
    const x = vp.left + ((nx * 640 - crop.padX) / crop.width) * vp.width;
    const y = vp.top + ((ny * 640 - crop.padY) / crop.height) * vp.height;
    return { x, y, nx, ny };
  })()`);
  await clickSel('#samBtn');
  const samOn = await evalJson("document.getElementById('samBtn').classList.contains('active')");
  check('n4.samMode', 'N4: the SAM toggle turns SAM mode on', samOn === true, `active=${samOn}`);

  const started = Date.now();
  await clickAt({ x: aim.x, y: aim.y });
  let preview = false;
  let hint = '';
  try {
    await waitFor(page, "!!document.getElementById('samPreview')", 60000, 'SAM preview');
    preview = true;
    hint = await evalJson("document.getElementById('samPreview').querySelector('.sam-hint').textContent");
  } catch (error) { preview = false; }
  check('n4.preview', 'N4: clicking the pig renders a SAM preview (real model)',
    preview === true, `ms=${Date.now() - started} hint=${JSON.stringify(hint)}`);
  if (!preview) return;
  check('n4.hint', 'N4: the preview hint is the one parameterised string (no concatenation)',
    /^Enter — принять · \d{1,3}%$/.test(hint), JSON.stringify(hint));
  check('n4.focus', 'N4: the focus is still on the SAM toggle after the photo click',
    await evalJson("document.activeElement && document.activeElement.id === 'samBtn'"),
    await evalJson("document.activeElement ? document.activeElement.id || document.activeElement.tagName : null"));
  await shot(page, `${OUT}/manual/n4-sam-preview.png`);

  const boxesBefore = await evalJson('window.State.boxes.length');
  await press(page, 'Enter', { text: '\r', unmodifiedText: '\r' });
  await sleep(700);
  const after = await evalJson(`(() => ({
    preview: !!document.getElementById('samPreview'),
    boxes: window.State.boxes.length,
    samOn: document.getElementById('samBtn').classList.contains('active'),
    image: window.State.currentImageId,
    status: (document.querySelector('.status-bar__message, #statusText') || {}).textContent || '',
  }))()`);
  check('n4.enter', 'N4: native Enter confirms the preview, adds one box and keeps SAM mode',
    after.preview === false && after.boxes === boxesBefore + 1 && after.samOn === true,
    JSON.stringify({ ...after, boxesBefore }));
  check('n4.noNext', 'N4: Enter did not run accept-and-next (the same image is open)',
    after.image === 323, `image=${after.image}`);
  await shot(page, `${OUT}/manual/n4-sam-confirmed.png`);

  await press(page, 'KeyZ', { ctrl: true });
  await sleep(1200);
  const restored = await annotations();
  check('n4.undo', 'N4: Ctrl+Z puts the server rows back to the starting set',
    JSON.stringify(restored) === JSON.stringify(before),
    `before=${JSON.stringify(before)} after=${JSON.stringify(restored)}`);
  await evalJson("window.setSamMode(false)");
}

/* ================= B. W1.1 — debug autolabel on a disposable image ================= */
async function checkDebugAutolabel() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `S6 disposable ${stamp}`;
  const created = await evalJson(`(async () => {
    if (window.getDebugMode && window.getDebugMode()) window.setDebugMode(false);
    const fd = new FormData();
    fd.append('name', ${JSON.stringify(name)});
    fd.append('object_class', 'pig');
    fd.append('object_class_source', 'list');
    const project = await window.api('/api/projects', { method: 'POST', body: fd });
    await window.api('/api/projects/' + project.id + '/settings', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ min_confidence: 0.05 }),
    });
    const blob = await (await fetch('/api/images/323/file')).blob();
    const file = new File([blob], 's6-disposable.jpg', { type: 'image/jpeg' });
    const up = new FormData();
    up.append('file', file);
    const res = await fetch('/api/projects/' + project.id + '/images', {
      method: 'POST', body: up, headers: window.csrfHeaders ? window.csrfHeaders() : {},
    });
    const uploaded = await res.json().catch(() => ({}));
    return { id: project.id, status: res.status, uploaded };
  })()`);
  check('w1.1.project', 'W1.1: a disposable project and a disposable image were created',
    !!created.id && created.status === 200, JSON.stringify(created));
  const projectId = created.id;
  const imageId = created.uploaded && (created.uploaded.id || created.uploaded.image_id);

  try {
    // Switch to the temporary project through the real row click: bring the row
    // into the sidebar view first, then press its name (the row's own handler).
    await evalJson('window.loadProjects()');
    await waitFor(page, `!!document.querySelector('#projects div[data-project-id="${projectId}"]')`, 15000,
      'temp project row');
    await evalJson(`(() => {
      const row = document.querySelector('#projects div[data-project-id="${projectId}"]');
      if (row) row.scrollIntoView({ block: 'center' });
      return !!row;
    })()`);
    await sleep(400);
    await clickSel(`#projects div[data-project-id="${projectId}"] .proj-name`);
    try {
      await waitFor(page, `window.currentProjectMeta && window.currentProjectMeta.id === ${projectId}`, 6000,
        'temp project active');
    } catch (error) {
      // The synthetic click is still the row's own handler; used when the real
      // press lands outside the sidebar (a scrolled list, an occluded window).
      await evalJson(`document.querySelector('#projects div[data-project-id="${projectId}"]').click()`);
      await waitFor(page, `window.currentProjectMeta && window.currentProjectMeta.id === ${projectId}`, 15000,
        'temp project active');
    }
    await waitFor(page, `document.querySelectorAll('#imageListInner .img-row[data-image-id]').length > 0`, 15000,
      'temp image rows');
    await evalJson(`window.selectImage(${imageId})`);
    await waitFor(page, `window.State.currentImageId === ${imageId}`, 15000, 'temp image open');
    await sleep(600);
    check('w1.1.open', 'W1.1: the disposable image is open in the disposable project',
      await evalJson(`window.currentProjectId === ${projectId} && window.State.currentImageId === ${imageId}`),
      `project=${projectId} image=${imageId}`);

    await evalJson('window.setDebugMode(true)');
    const t0 = Date.now();
    // The ONNX engine loads on the first predict: keep the promise on the page
    // instead of awaiting it inside one `Runtime.evaluate` (30 s CDP budget).
    await evalJson(`(() => {
      window.__s6run = 'pending';
      window.runAutolabel()
        .then(() => { window.__s6run = 'done'; })
        .catch((e) => { window.__s6run = 'error: ' + String((e && e.message) || e); });
      return 'started';
    })()`);
    await waitFor(page, "window.__s6run !== 'pending'", 240000, 'debug autolabel finished');
    const run = await evalJson('String(window.__s6run)');
    const ms = Date.now() - t0;
    const state = await evalJson(`(() => ({
      boxes: window.State.boxes.length,
      ids: window.State.boxes.map((b) => b.id),
      confs: window.State.boxes.map((b) => b.confidence),
      status: (document.querySelector('#statusText') || {}).textContent || '',
      debugLayer: document.querySelectorAll('.debug-box').length,
    }))()`);
    const savedIds = state.ids.filter((id) => id != null);
    check('w1.1.run', 'W1.1: the debug run completed and saved at least one target box',
      run === 'done' && savedIds.length > 0, `ms=${ms} run=${run} state=${JSON.stringify(state)}`);
    check('w1.1.ids', 'W1.1: State.boxes carries the server ids after the debug run',
      state.ids.length > 0 && savedIds.length === state.ids.length, `ids=${JSON.stringify(state.ids)}`);
    const rowsAfterRun = await annotations();
    check('w1.1.server', 'W1.1: the server rows are the same ids the client holds',
      JSON.stringify(rowsAfterRun.map((r) => r[0]).sort((a, b) => a - b))
        === JSON.stringify([...savedIds].sort((a, b) => a - b)),
      `server=${JSON.stringify(rowsAfterRun.map((r) => r[0]))} client=${JSON.stringify(savedIds)}`);
    await shot(page, `${OUT}/manual/w1.1-debug-run.png`);

    // Raise the threshold the way the project settings modal does: server write
    // plus the client's current project meta, then save.
    await evalJson(`window.api('/api/projects/' + window.currentProjectId + '/settings', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ min_confidence: 0.95 }),
    }).then(() => { window.currentProjectMeta.min_confidence = 0.95; return true; })`);
    const saved = await evalJson('window.saveAnnotations().then(() => true).catch(() => false)');
    const rowsAfterSave = await annotations();
    check('w1.1.threshold', 'W1.1: the project threshold is 95% at save time',
      await evalJson(`Math.abs(Number(window.currentProjectMeta.min_confidence) - 0.95) < 1e-9`),
      `meta=${await evalJson("String(window.currentProjectMeta.min_confidence)")} saved=${saved}`);
    check('w1.1.nodataloss', 'W1.1: raising the threshold and saving deletes no annotation',
      JSON.stringify(rowsAfterSave.map((r) => r[0]).sort((a, b) => a - b))
        === JSON.stringify([...savedIds].sort((a, b) => a - b)),
      `before=${JSON.stringify(rowsAfterRun.map((r) => r[0]))} after=${JSON.stringify(rowsAfterSave.map((r) => r[0]))}`);
    await shot(page, `${OUT}/manual/w1.1-after-threshold-save.png`);
  } finally {
    // Cleanup: leave the demo project, then remove the disposable project for
    // good (the server deletes the image files after the commit). Any
    // "S6 disposable " project left by an earlier crashed run goes too — the
    // prefix is this harness's own and nothing else uses it.
    try {
      await evalJson('window.setDebugMode(false)');
      await reload(page);
      const cleanup = await evalJson(`(async () => {
        const readList = (v) => (Array.isArray(v) ? v : (v.projects || []));
        const before = readList(await window.api('/api/projects'));
        const mine = before.filter((p) => p.id === ${projectId} || String(p.name || '').startsWith('S6 disposable '));
        const results = [];
        for (const project of mine) {
          try {
            await window.api('/api/projects/' + project.id + '/permanent', { method: 'DELETE' });
            results.push({ id: project.id, name: project.name, removed: true });
          } catch (e) {
            results.push({ id: project.id, name: project.name, removed: false, error: String((e && e.message) || e) });
          }
        }
        const after = readList(await window.api('/api/projects'));
        return {
          results,
          stillListed: after.filter((p) => String(p.name || '').startsWith('S6 disposable ')).map((p) => p.id),
          demoProjects: after.map((p) => ({ id: p.id, name: p.name })),
        };
      })()`, 240000);
      check('w1.1.cleanup', 'W1.1: the disposable project is removed and the demo projects remain',
        cleanup.stillListed.length === 0 && cleanup.results.every((r) => r.removed === true)
          && cleanup.demoProjects.length > 0,
        JSON.stringify(cleanup));
    } catch (e) {
      check('w1.1.cleanup', 'W1.1: the disposable project is removed', false,
        String((e && e.stack) || e).slice(0, 600));
    }
  }
}

try {
  await checkSam();
} catch (e) {
  check('n4.harness', 'N4: the manual SAM check ran without an exception', false,
    String((e && e.stack) || e).slice(0, 800));
}

try {
  await checkDebugAutolabel();
} catch (e) {
  check('w1.1.harness', 'W1.1: the debug autolabel check ran without an exception', false,
    String((e && e.stack) || e).slice(0, 800));
}

await evalJson("window.setThemeMode('light')");
await evalJson("window.setLang('ru')");
reporter.save();
await page.close();
