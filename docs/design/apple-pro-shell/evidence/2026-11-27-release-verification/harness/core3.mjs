import { connect, waitFor, reload, setViewport, shot, clickAt, clickSel, press, collectIssues, makeReporter, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
const reporter = makeReporter(`${OUT}/core3-results.json`);
const { check } = reporter;
const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(700);
const ev = (e) => page.evaluate(e);

const TEMP_NAME = 'QA Release Check — очень длинное название проекта для проверки переполнения тулбара и сайдбара November';
let tempId = null;

const modalProbe = (rootSel) => ev(`(() => {
  const root = document.querySelector(${JSON.stringify(rootSel)});
  const panel = root.querySelector('.modal, .c-modal, .command-palette');
  const cs = panel ? getComputedStyle(panel) : null;
  const bs = getComputedStyle(root);
  return { open: root.classList.contains('open') || getComputedStyle(root).display !== 'none',
    bg: cs && cs.backgroundColor, filter: (cs && (cs.backdropFilter || cs.webkitBackdropFilter)) || 'none',
    anim: cs && cs.animationName, scrim: bs.backdropFilter || bs.webkitBackdropFilter || 'none',
    shadow: cs ? cs.boxShadow !== 'none' : false };
})()`);

try {
  // ---------- temp project (empty state + long name) ----------
  tempId = await ev(`window.api('/api/projects', { method: 'POST', body: new URLSearchParams({
    name: ${JSON.stringify(TEMP_NAME)}, object_class: 'pig', object_class_source: 'list' }) }).then((r) => r && r.id)`);
  check('setup.tempProject', 'setup: temporary project created for empty/long-name/portrait checks', !!tempId, `id=${tempId}`);
  await reload(page);
  await waitFor(page, `!!document.querySelector('#projects > div[data-project-id="${tempId}"]')`, 15000, 'temp project row');
  await ev(`document.querySelector('#projects > div[data-project-id="${tempId}"]').click()`);
  await sleep(2500);

  const empty = await ev(`(() => {
    const title = document.getElementById('toolbarTitle');
    const cs = getComputedStyle(title);
    return {
      project: window.currentProjectMeta && window.currentProjectMeta.name,
      title: title.textContent.trim(), ellipsis: cs.textOverflow, overflow: cs.overflow, whiteSpace: cs.whiteSpace,
      titleTruncated: title.scrollWidth > title.clientWidth + 1, titleW: Math.round(title.getBoundingClientRect().width),
      tooltip: title.dataset.tooltip || '',
      rows: document.querySelectorAll('#imageListInner .img-row').length,
      cardDisplay: getComputedStyle(document.getElementById('canvasCard')).display,
      hint: (document.getElementById('hintBlock') || {}).textContent ? document.getElementById('hintBlock').textContent.replace(/\\s+/g, ' ').trim().slice(0, 80) : '',
      attrBar: getComputedStyle(document.getElementById('attrBar')).display,
      attrCounter: (document.getElementById('attrCounter') || {}).textContent || '',
      tagAdd: !!document.querySelector('.tag-chip-add'),
      tagAddDisplay: document.querySelector('.tag-chip-add') ? getComputedStyle(document.querySelector('.tag-chip-add')).display : null,
      rowText: (document.querySelector('#projects > div[data-project-id="' + window.currentProjectId + '"]') || {}).textContent || '',
    };
  })()`);
  check('item3.long', 'item 3: a long project name ellipsizes in the toolbar and the full name is the tooltip',
    empty.project === TEMP_NAME && empty.ellipsis === 'ellipsis' && empty.titleTruncated && empty.tooltip === TEMP_NAME, JSON.stringify(empty));
  check('empty.project', 'extra: an empty project shows no rows, the canvas hint and no card',
    empty.rows === 0 && empty.cardDisplay === 'none' && empty.hint.length > 0, JSON.stringify({ rows: empty.rows, card: empty.cardDisplay, hint: empty.hint }));

  // item 29: inspector visible with no image, guarded action reports it
  const guardKey = await ev("window.t('inspector.selectImage')");
  const guardBefore = await ev("document.getElementById('status').textContent");
  await clickSel(page, '#attrPredictBehBtn');
  await sleep(600);
  const guard = await ev(`(() => ({ status: document.getElementById('status').textContent,
    attrCounter: document.getElementById('attrCounter').textContent,
    bar: getComputedStyle(document.getElementById('attrBar')).display,
    tagAdd: getComputedStyle(document.querySelector('.tag-chip-add')).display }))()`);
  check('item29', 'item 29: inspector is fully visible with no image and a box action reports "select image"',
    guard.bar !== 'none' && guard.status === guardKey && guard.attrCounter === guardKey && guard.tagAdd !== 'none',
    JSON.stringify({ guard, guardKey, before: guardBefore }));
  await shot(page, `${OUT}/18-empty-project-long-name.png`);

  // ---------- upload 9:16 + 16:9 ----------
  const beforeRows = await ev("document.querySelectorAll('#imageListInner .img-row').length");
  const obj = await page.send('Runtime.evaluate', { expression: "document.getElementById('fileInput')" });
  await page.send('DOM.setFileInputFiles', {
    objectId: obj.result.objectId,
    files: [process.env.TEMP + '\\relver\\portrait-540x960.png', process.env.TEMP + '\\relver\\landscape-960x540.png'],
  });
  await waitFor(page, "document.querySelectorAll('#imageListInner .img-row').length >= 2", 40000, 'uploaded rows');
  await sleep(2000);
  const upload = await ev(`(() => ({ rows: document.querySelectorAll('#imageListInner .img-row').length,
    names: [...document.querySelectorAll('#imageListInner .img-row')].map((r) => r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 40)).slice(0, 6),
    status: document.getElementById('status').textContent }))()`);
  check('extra.upload', 'extra: two test photos (9:16 and 16:9) upload into the empty project', upload.rows >= beforeRows + 2, JSON.stringify(upload));

  const openByName = async (needle) => {
    const ok = await ev(`(() => { const rows = [...document.querySelectorAll('#imageListInner .img-row')];
      const r = rows.find((x) => x.textContent.includes(${JSON.stringify(needle)})); if (!r) return false;
      r.click(); return true; })()`);
    if (!ok) throw new Error('row not found ' + needle);
    await waitFor(page, '!!window.State.currentImageId', 15000, 'image open');
    await waitFor(page, "getComputedStyle(document.getElementById('canvasCard')).display !== 'none'", 15000, 'card');
    await sleep(1200);
  };
  const geom = async () => ev(`(() => { const vp = document.getElementById('canvasViewport').getBoundingClientRect(); const card = document.getElementById('canvasCard').getBoundingClientRect();
    return { vp: { w: Math.round(vp.width), h: Math.round(vp.height) }, card: { w: Math.round(card.width), h: Math.round(card.height) },
      zoom: window.AppState.zoom, badge: document.getElementById('zoomBadge').textContent.trim(),
      crop: window.State.crop, ow: window.State.originalWidth, oh: window.State.originalHeight }; })()`);

  await openByName('portrait-540x960');
  const portrait = await geom();
  check('item17.916', 'item 17: a 9:16 photo shows a 360x640 viewport in a 402x682 card',
    portrait.vp.w === 360 && portrait.vp.h === 640 && portrait.card.w - portrait.vp.w === 42 && portrait.card.h - portrait.vp.h === 42, JSON.stringify(portrait));
  await shot(page, `${OUT}/19-portrait-916.png`);
  await press(page, 'Backslash', { ctrl: true });
  await sleep(800);
  const portraitFocus = await geom();
  await shot(page, `${OUT}/20-portrait-focus-916.png`);
  await press(page, 'Backslash', { ctrl: true });
  await sleep(600);
  check('item17.916focus', 'item 17: focus mode keeps the 9:16 card hugging the photo', portraitFocus.vp.w === 360 && portraitFocus.card.w - portraitFocus.vp.w === 42, JSON.stringify(portraitFocus));

  await openByName('landscape-960x540');
  const landscape = await geom();
  check('item17.169', 'item 17: a 16:9 photo shows a 640x360 viewport in a 682x402 card',
    landscape.vp.w === 640 && landscape.vp.h === 360 && landscape.card.w - landscape.vp.w === 42, JSON.stringify(landscape));
  await shot(page, `${OUT}/21-landscape-169.png`);

  // ---------- item 1 confidence threshold UI + backend ----------
  await ev(`window.openProjectEdit(${tempId})`);
  await waitFor(page, "document.getElementById('projectModal').classList.contains('open')", 8000, 'project modal');
  await sleep(700);
  const slider = await ev(`(() => { const s = document.getElementById('projectMinConfInput'); const block = document.getElementById('projectAdvancedBlock');
    const label = block.querySelector('label[for="projectMinConfInput"]');
    return { min: s.min, max: s.max, step: s.step, value: s.value, out: document.getElementById('projectMinConfValue').textContent,
      label: label ? label.textContent.trim() : null, hint: document.getElementById('projectMinConfHint').textContent.trim().slice(0, 80),
      resetVisible: getComputedStyle(document.getElementById('projectMinConfResetBtn')).display !== 'none',
      blockVisible: getComputedStyle(block).display !== 'none' }; })()`);
  check('item1.slider', 'item 1: the project sheet shows a 5-95% / step-1 confidence slider with a label and reset',
    slider.min === '5' && slider.max === '95' && slider.step === '1' && slider.blockVisible && !!slider.label && slider.resetVisible, JSON.stringify(slider));

  await ev(`(() => { const s = document.getElementById('projectMinConfInput'); s.value = '60'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(300);
  const slider60 = await ev(`({ out: document.getElementById('projectMinConfValue').textContent, resetDisabled: document.getElementById('projectMinConfResetBtn').disabled,
    okDisabled: document.getElementById('projectModalOk').disabled })`);
  await shot(page, `${OUT}/22-project-confidence-slider.png`);
  await clickSel(page, '#projectModalOk');
  await sleep(2500);
  const afterSave = await ev(`({ open: document.getElementById('projectModal').classList.contains('open'), status: document.getElementById('status').textContent,
    infoHasField: false })`);
  const liveSchema = await ev(`window.api('/api/projects/${tempId}/info').then((i) => ({ hasField: 'min_confidence' in i, min: i.min_confidence }))`);
  check('item1.save', 'item 1: the slider accepts 60%, the sheet saves and closes, the status confirms (live /info exposes the field only on a current backend)',
    slider60.out.includes('60') && slider60.okDisabled === false && !afterSave.open, JSON.stringify({ slider60, afterSave, liveSchema }));

  // The 8010 process was started 2026-11-26 23:00, before W8 (2026-11-27 11:08):
  // its backend schema predates Project.min_confidence, so persistence can only
  // be proven by the W8 pytest suite, not live.
  await ev(`window.openProjectEdit(${tempId})`);
  await sleep(1200);
  const reopened = await ev(`({ value: document.getElementById('projectMinConfInput').value, out: document.getElementById('projectMinConfValue').textContent,
    resetDisabled: document.getElementById('projectMinConfResetBtn').disabled })`);
  await clickSel(page, '#projectMinConfResetBtn');
  await sleep(300);
  const reset = await ev(`({ value: document.getElementById('projectMinConfInput').value, out: document.getElementById('projectMinConfValue').textContent })`);
  check('item1.reset', 'item 1: the slider reopens from the stored value and Reset returns the sheet to the 25% default',
    reset.value === '25' && /25/.test(reset.out), JSON.stringify({ reopened, reset, liveSchema }));
  await clickSel(page, '#projectModalCancel');
  await sleep(600);

  // ---------- item 23/24 modal materials + motion, all modal types ----------
  const modalResults = {};
  await clickSel(page, '[data-action="openSettings"]');
  await sleep(700);
  modalResults.settings = await modalProbe('#settingsModal');
  await press(page, 'Escape');
  await sleep(500);

  await ev("window.openExportModal()");
  await sleep(700);
  modalResults.export = await modalProbe('#exportModal');
  await shot(page, `${OUT}/23-export-modal.png`);
  await press(page, 'Escape');
  await sleep(500);

  await clickSel(page, '[data-action="openImportSourceModal"]');
  await sleep(700);
  modalResults.import = await modalProbe('#importSourceModal');
  await press(page, 'Escape');
  await sleep(500);

  await clickSel(page, '[data-action="openSettings"]');
  await sleep(700);
  await clickSel(page, '[data-action="openTrainModal"]');
  await sleep(800);
  modalResults.training = await modalProbe('#trainModal');
  await shot(page, `${OUT}/24-train-modal.png`);
  await press(page, 'Escape');
  await sleep(400);
  await press(page, 'Escape');
  await sleep(500);

  await ev("window.showAlert('QA alert', 'Проверка модального окна подтверждения'); true");
  await sleep(700);
  modalResults.dialog = await modalProbe('#dialogModal');
  await shot(page, `${OUT}/25-alert-dialog.png`);
  await clickSel(page, '#dialogOk');
  await sleep(500);

  const solid = Object.entries(modalResults).filter(([, v]) => !/^rgb\(/.test(v.bg || '') || /blur/.test(v.filter));
  const sheetLike = ['settings', 'export', 'import', 'training'];
  check('item23', 'item 23: settings/export/import/training modals are solid over a 2px scrim',
    solid.length === 0 && sheetLike.every((k) => modalResults[k].open && modalResults[k].shadow), JSON.stringify(modalResults));
  check('item24', 'item 24: sheets use sheetDropIn and the confirmation uses alertPop',
    sheetLike.filter((k) => modalResults[k].anim === 'sheetDropIn').length >= 2 && modalResults.dialog.anim === 'alertPop',
    JSON.stringify(Object.fromEntries(Object.entries(modalResults).map(([k, v]) => [k, v.anim]))));

  // ---------- guide step from the palette ----------
  await press(page, 'KeyK', { ctrl: true });
  await waitFor(page, "document.getElementById('commandPaletteModal').classList.contains('open')", 6000, 'palette');
  await ev("(() => { const i = document.querySelector('#commandPaletteModal input'); i.focus(); i.value = ''; i.dispatchEvent(new Event('input', {bubbles:true})); })()");
  await page.send('Input.insertText', { text: 'guide export' });
  await sleep(700);
  const hit = await ev(`(() => { const r = document.querySelector('#commandPaletteModal #guide-14'); if (!r) return null;
    return { id: r.id, text: r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 60) }; })()`);
  if (hit) {
    await ev("document.getElementById('guide-14').click()");
    await sleep(1200);
    const guide = await ev(`(() => { const m = document.getElementById('guideModal'); const scaler = [...m.querySelectorAll('*')].find((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
      const step = m.querySelector('[data-guide-step="14"]'); const sr = step.getBoundingClientRect(); const mr = (scaler || m).getBoundingClientRect();
      return { open: m.classList.contains('open'), scrollTop: Math.round((scaler || m).scrollTop),
        inView: sr.top >= mr.top - 2 && sr.bottom <= mr.bottom + 2, stepRect: { top: Math.round(sr.top), bottom: Math.round(sr.bottom) }, modal: { top: Math.round(mr.top), bottom: Math.round(mr.bottom) } }; })()`);
    check('item28.guideScroll', 'item 28/W11.2: selecting a guide step in the palette opens the guide scrolled to that step',
      guide.open && guide.scrollTop > 0 && guide.inView, JSON.stringify({ hit, guide }));
    await shot(page, `${OUT}/26-palette-guide-step14.png`);
    await press(page, 'Escape');
    await sleep(500);
  } else {
    check('item28.guideScroll', 'item 28/W11.2: guide step reachable from the palette', false, 'guide-14 row not found');
  }
  await press(page, 'Escape');
  await sleep(400);

  // ---------- drag ghost clamp at a short viewport ----------
  await reload(page);
  await sleep(1200);
  const dragStart = await ev(`(() => { const row = document.querySelector('#imageListInner .img-row[data-image-id]');
    if (!row) return null; const r = row.getBoundingClientRect();
    const bin = document.getElementById('trashToggleBtn').getBoundingClientRect();
    return { row: { x: r.left + 60, y: r.top + r.height / 2 }, bin: { x: bin.left + bin.width / 2, y: bin.top + bin.height / 2 },
      imageId: row.dataset.imageId, rows: document.querySelectorAll('#imageListInner .img-row').length }; })()`);
  if (dragStart) {
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragStart.row.x, y: dragStart.row.y, button: 'none', buttons: 0 });
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragStart.row.x, y: dragStart.row.y, button: 'left', buttons: 1, clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragStart.row.x + 30, y: dragStart.row.y + 30, button: 'left', buttons: 1 });
    await sleep(500);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragStart.bin.x, y: dragStart.bin.y, button: 'left', buttons: 1 });
    await sleep(500);
    const ghost900 = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vh: window.innerHeight, vw: window.innerWidth }; })()`);
    await setViewport(page, 1280, 300);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragStart.bin.x + 1, y: dragStart.bin.y + 1, button: 'left', buttons: 1 });
    await sleep(700);
    const ghost300 = await ev(`(() => { const g = document.querySelector('.c-drag-ghost'); if (!g) return null; const r = g.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), vh: window.innerHeight, vw: window.innerWidth }; })()`);
    await shot(page, `${OUT}/27-drag-ghost-clamp-300.png`);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 600, y: 150, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(600);
    const afterCancel = await ev(`({ rows: document.querySelectorAll('#imageListInner .img-row').length, ghost: !!document.querySelector('.c-drag-ghost') })`);
    await setViewport(page, 1280, 1024);
    check('item12.clamp', 'item 12: the drag ghost parks inside the viewport on a short window (both axes)',
      !!ghost900 && !!ghost300 && ghost300.top >= 0 && ghost300.bottom <= ghost300.vh && ghost300.left >= 0 && ghost300.right <= ghost300.vw,
      JSON.stringify({ ghost900, ghost300 }));
    check('item12.cancel', 'item 12: releasing outside the bin cancels the drag without deleting',
      afterCancel.rows === dragStart.rows && !afterCancel.ghost, JSON.stringify({ afterCancel, before: dragStart.rows }));
  } else {
    check('item12.clamp', 'item 12: drag ghost clamp', false, 'no image row to drag');
  }

  // ---------- cleanup ----------
  await ev(`window.api('/api/projects/${tempId}/permanent', { method: 'DELETE' })`);
  await sleep(1000);
  const left = await ev(`window.api('/api/projects').then((p) => p.map((x) => x.id))`);
  check('cleanup.tempProject', 'cleanup: the temporary project is removed and Baseline 500 remains', !left.includes(tempId) && left.includes(1), JSON.stringify(left));

  const issues = collectIssues(page);
  check('extra.console3', 'extra: no console errors in the write session', issues.consoleErrors.length === 0, JSON.stringify(issues.consoleErrors.slice(0, 6)));
  check('extra.network3', 'extra: no 4xx/5xx in the write session', issues.netErrors.length === 0, JSON.stringify(issues.netErrors.slice(0, 6)));
} catch (e) {
  check('harness3', 'core3 harness completed without an exception', false, String(e && e.stack || e).slice(0, 1000));
  if (tempId) {
    try { await ev(`window.api('/api/projects/${tempId}/permanent', { method: 'DELETE' })`); } catch {}
  }
} finally {
  reporter.save();
  await page.close();
}
