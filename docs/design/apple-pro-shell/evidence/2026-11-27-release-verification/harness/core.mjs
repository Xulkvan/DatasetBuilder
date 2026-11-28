import { connect, waitFor, reload, setViewport, emulatedMedia, shot, clickAt, clickSel, press, collectIssues, makeReporter, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
const reporter = makeReporter(`${OUT}/core-results.json`);
const { check } = reporter;
const issuesAt = [];
const snapIssues = (label) => { const i = collectIssues(page); issuesAt.push({ label, ...i }); };

const page = await connect({ width: 1280, height: 1024 });
await reload(page);
await sleep(800);

const evalJson = (expr) => page.evaluate(expr);

async function ensureProjectOpen() {
  const ok = await evalJson("!!window.currentProjectMeta && !!window.currentProjectId");
  if (!ok) throw new Error('no current project');
  return evalJson('({ id: window.currentProjectId, name: window.currentProjectMeta.name })');
}

async function ensureExpanded() {
  const mode = await evalJson("document.documentElement.dataset.shellMode");
  if (mode !== 'expanded') { await clickSel(page, '#sidebarToggleBtn'); await sleep(500); }
  return evalJson("document.documentElement.dataset.shellMode");
}

async function setLang(lang) {
  await evalJson(`window.setLang(${JSON.stringify(lang)})`);
  await sleep(400);
}
async function setTheme(mode) {
  await evalJson(`window.setThemeMode(${JSON.stringify(mode)})`);
  await sleep(400);
}

function reportLayoutChecks(idPrefix, label) {
  return async () => {
    const L = await evalJson(`(() => {
      const sidebar = document.getElementById('projectSidebar');
      const row = document.querySelector('.upload-row');
      const tiles = row ? [...row.children] : [];
      const rects = tiles.map((t) => { const r = t.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) }; });
      const spans = row ? [...row.querySelectorAll('span')] : [];
      const clipped = spans.filter((s) => s.scrollWidth > s.clientWidth + 1 || getComputedStyle(s).textOverflow === 'ellipsis')
        .map((s) => ({ text: s.textContent.trim(), sw: s.scrollWidth, cw: s.clientWidth, to: getComputedStyle(s).textOverflow, ws: getComputedStyle(s).whiteSpace }));
      const sidebarRect = sidebar.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const toolbar = document.querySelector('.c-toolbar');
      const toolbarRect = toolbar.getBoundingClientRect();
      return {
        docScrollW: document.documentElement.scrollWidth,
        docClientW: document.documentElement.clientWidth,
        bodyScrollW: document.body.scrollWidth,
        sidebarW: Math.round(sidebarRect.width),
        sidebarOverflowX: getComputedStyle(sidebar).overflowX,
        rowW: Math.round(rowRect.width),
        rowScrollW: row.scrollWidth,
        rowClientW: row.clientWidth,
        tiles: rects,
        tileCount: rects.length,
        oneRow: rects.length === 3 && rects.every((r) => r.top === rects[0].top),
        clipped,
        toolbarH: Math.round(toolbarRect.height),
        toolbarRows: (() => { const kids = [...toolbar.querySelectorAll('.c-toolbar__leading > *, .c-toolbar__trailing > *')].filter((e) => e.offsetParent);
          const tops = new Set(kids.map((e) => Math.round(e.getBoundingClientRect().top))); return tops.size; })(),
        lang: document.documentElement.lang,
        theme: document.documentElement.dataset.themeMode || document.documentElement.dataset.theme,
      };
    })()`);
    check(idPrefix + '.sidebar272', `${label}: sidebar is 272px`, L.sidebarW === 272, `w=${L.sidebarW}`);
    check(idPrefix + '.tiles', `${label}: three upload tiles in one row`, L.tileCount === 3 && L.oneRow && L.tiles.every((t) => t.h >= 56 && t.h <= 90), JSON.stringify(L.tiles));
    check(idPrefix + '.noclip', `${label}: upload labels not truncated`, L.clipped.length === 0, JSON.stringify(L.clipped));
    check(idPrefix + '.rowoverflow', `${label}: upload row does not overflow the sidebar`, L.rowScrollW <= L.rowClientW + 1, `${L.rowScrollW}/${L.rowClientW}`);
    check(idPrefix + '.pagescroll', `${label}: no horizontal page scroll`, L.docScrollW <= L.docClientW + 1, `${L.docScrollW}/${L.docClientW}`);
    check(idPrefix + '.toolbar', `${label}: toolbar stays one row`, L.toolbarRows === 1 && L.toolbarH <= 60, `rows=${L.toolbarRows} h=${L.toolbarH}`);
    return L;
  };
}

try {
  const project = await ensureProjectOpen();
  await ensureExpanded();

  // ---------- item 2 / rail / upload ----------
  await setLang('ru');
  const ru1280 = await reportLayoutChecks('layout.ru1280', 'RU 1280x1024')();
  await shot(page, `${OUT}/01-1280-light-ru.png`);

  await setLang('en');
  await reportLayoutChecks('layout.en1280', 'EN 1280x1024')();
  await setLang('ru');

  const rail = await evalJson(`(() => {
    const rail = document.getElementById('shellRail');
    return {
      buttons: rail.querySelectorAll('.c-rail__button').length,
      targets: [...rail.querySelectorAll('.c-rail__button')].map((b) => b.dataset.railTarget),
      trashSlot: !!rail.querySelector('[data-rail-slot="trash"]'),
      expand: !!document.getElementById('railExpandBtn'),
      visible: getComputedStyle(rail).display !== 'none',
    };
  })()`);
  check('item4', 'item 4: rail has 4 panel buttons + trash slot, no expand button',
    rail.buttons === 4 && rail.trashSlot && !rail.expand, JSON.stringify(rail));

  // ---------- item 3 toolbar title ----------
  const title = await evalJson(`(() => {
    const el = document.getElementById('toolbarTitle');
    return {
      text: el.textContent.trim(),
      tooltip: el.dataset.tooltip || '',
      title: el.getAttribute('title') || '',
      meta: window.currentProjectMeta.name,
      hasI18n: el.hasAttribute('data-i18n'),
    };
  })()`);
  check('item3.title', 'item 3: toolbar title is the current project name (no data-i18n)',
    title.text === title.meta.trim() && title.hasI18n === false, JSON.stringify(title));
  await setLang('en');
  const titleEn = await evalJson("document.getElementById('toolbarTitle').textContent.trim()");
  check('item3.lang', 'item 3: language switch does not overwrite the project name', titleEn === title.meta.trim(), `${titleEn} vs ${title.meta}`);
  await setLang('ru');

  // ---------- item 5 / 14b / 30 inspector ----------
  const insp = await evalJson(`(() => {
    const pane = document.getElementById('inspector');
    const scrollers = [...pane.querySelectorAll('*')].filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
    const single = document.getElementById('inspectorScroll');
    const tags = document.getElementById('tagChipsBar');
    return {
      exists: !!pane,
      title: !!document.getElementById('inspectorTitle'),
      close: !!document.getElementById('inspectorCloseBtn'),
      empty: !!document.getElementById('inspectorEmpty'),
      aria: pane.getAttribute('aria-label'),
      ariaKey: pane.getAttribute('data-i18n-aria-label'),
      labelledby: pane.getAttribute('aria-labelledby'),
      scrollCount: scrollers.length,
      scrollIds: scrollers.map((e) => e.id || e.className),
      hasWrapper: !!single,
      tagsOverflow: tags ? getComputedStyle(tags).overflowY : null,
      tagsMaxH: tags ? getComputedStyle(tags).maxHeight : null,
    };
  })()`);
  check('item30', 'item 30/14b: inspector has no visible title, no close, no empty state', insp.exists && !insp.title && !insp.close && !insp.empty, JSON.stringify(insp));
  check('item5', 'item 5: inspector has exactly one scroll owner and tags flow with it',
    insp.scrollCount === 1 && insp.hasWrapper && insp.tagsOverflow === 'visible' && insp.tagsMaxH === 'none', JSON.stringify(insp));
  check('item14b.aria', 'item 14b: inspector keeps an accessible name', !!insp.aria && !!insp.ariaKey && !insp.labelledby, `${insp.ariaKey}=${insp.aria}`);

  // ---------- item 14a / 19 ----------
  const trailing = await evalJson(`(() => {
    const trailing = document.querySelector('.c-toolbar__trailing');
    const visible = [...trailing.children].filter((e) => e.offsetParent && getComputedStyle(e).display !== 'none');
    const last = visible[visible.length - 1];
    const more = document.getElementById('toolbarMoreMenu');
    return {
      lastId: last && last.id,
      lastAction: last && last.dataset.action,
      order: visible.map((e) => e.id || e.dataset.action || e.className).slice(-6),
      moreInspector: !!more.querySelector('#inspectorToggleBtn, [data-action*="nspector"], [data-inspector-toggle]'),
      moreText: /инспектор|inspector/i.test(more.textContent),
      moreHasMore: !!document.getElementById('toolbarMoreBtn'),
    };
  })()`);
  check('item14a', 'item 14a: inspector toggle is the rightmost trailing control', trailing.lastId === 'inspectorToggleBtn', JSON.stringify(trailing));
  check('item19', 'item 19: More menu has no inspector toggle', !trailing.moreInspector && !trailing.moreText, JSON.stringify({ moreInspector: trailing.moreInspector, moreText: trailing.moreText }));

  // ---------- item 20 status ----------
  await evalJson("window.setStatus('')");
  await sleep(300);
  const statusEmpty = await evalJson(`(() => { const b = document.getElementById('statusBar'); const r = b.getBoundingClientRect();
    return { h: Math.round(r.height), display: getComputedStyle(b).display, inToolbar: !!b.closest('.c-toolbar__leading') }; })()`);
  await evalJson("window.setStatus('Очень длинное сообщение о состоянии, которое должно усекаться и не наезжать на холст, повторяем ещё раз для длины')");
  await sleep(400);
  const statusLong = await evalJson(`(() => {
    const b = document.getElementById('statusBar'); const s = document.getElementById('status');
    const tb = document.querySelector('.c-toolbar').getBoundingClientRect();
    const host = document.getElementById('canvasHost').getBoundingClientRect();
    const r = b.getBoundingClientRect();
    const overlap = !(r.bottom <= host.top || r.top >= host.bottom || r.right <= host.left || r.left >= host.right);
    return { h: Math.round(r.height), w: Math.round(r.width), inToolbar: r.top >= tb.top && r.bottom <= tb.bottom + 1,
      overlap, ellipsis: getComputedStyle(s).textOverflow, truncated: s.scrollWidth > s.clientWidth + 1,
      live: s.getAttribute('aria-live'), role: s.getAttribute('role') };
  })()`);
  check('item20.empty', 'item 20: empty status collapses to zero height inside the toolbar leading zone',
    statusEmpty.h === 0 && statusEmpty.inToolbar, JSON.stringify(statusEmpty));
  check('item20.long', 'item 20: long status stays in the toolbar, ellipsizes and never covers the canvas',
    statusLong.h > 0 && statusLong.inToolbar && !statusLong.overlap && statusLong.ellipsis === 'ellipsis' && statusLong.truncated && statusLong.live === 'polite',
    JSON.stringify(statusLong));
  await shot(page, `${OUT}/02-status-toolbar.png`);
  await evalJson("window.setStatus('')");

  // ---------- item 6 quick actions ----------
  const quick = await evalJson(`(() => {
    const a = document.getElementById('attrPredictBehBtn'); const b = document.getElementById('attrSkeletonPoseBtn');
    const read = (el) => el && ({ text: el.textContent.trim(), tooltip: el.dataset.tooltip || '', title: el.getAttribute('title') || '', aria: el.getAttribute('aria-label') || '' });
    return { a: read(a), b: read(b) };
  })()`);
  check('item6', 'item 6: behaviour and skeleton quick actions have distinct labels + tooltips',
    !!quick.a && !!quick.b && quick.a.text !== quick.b.text && !!quick.a.tooltip && !!quick.b.tooltip,
    JSON.stringify(quick));

  // ---------- canvas autofit at 1280 ----------
  const canvas = await evalJson(`(() => {
    const host = document.getElementById('canvasHost');
    const card = document.getElementById('canvasCard');
    const vp = document.getElementById('canvasViewport');
    return { hostClient: host.clientWidth, hostScroll: host.scrollWidth, cardW: card ? Math.round(card.getBoundingClientRect().width) : 0,
      vpW: vp ? Math.round(vp.getBoundingClientRect().width) : 0, zoom: window.AppState ? window.AppState.zoom : null,
      badge: document.getElementById('zoomBadge') ? document.getElementById('zoomBadge').textContent.trim() : null };
  })()`);
  check('extra.autofit1280', 'extra: canvas fits at 1280 without a horizontal host scroll', canvas.hostScroll <= canvas.hostClient + 1,
    JSON.stringify(canvas));

  // ---------- item 27 import icons ----------
  await clickSel(page, '[data-action="openImportSourceModal"]');
  await sleep(700);
  const imports = await evalJson(`(() => {
    const modal = document.getElementById('importSourceModal');
    const tiles = [...modal.querySelectorAll('.import-source-icon')];
    return {
      open: getComputedStyle(modal).display !== 'none' && modal.classList.contains('open'),
      count: tiles.length,
      bad: tiles.filter((t) => !t.querySelector('svg use')).map((t) => t.outerHTML.slice(0, 120)),
      inline: tiles.filter((t) => (t.getAttribute('style') || '').length > 0).length,
      colors: tiles.map((t) => getComputedStyle(t.querySelector('svg')).color),
      ariaHidden: tiles.every((t) => t.querySelector('svg').getAttribute('aria-hidden') === 'true'),
      bg: tiles[0] ? getComputedStyle(tiles[0]).backgroundColor : null,
      uniqColors: [...new Set(tiles.map((t) => getComputedStyle(t.querySelector('svg')).color))].length,
    };
  })()`);
  check('item27', 'item 27: every import source row has a monochrome sprite icon, no inline background',
    imports.open && imports.count === 8 && imports.bad.length === 0 && imports.inline === 0 && imports.ariaHidden && imports.uniqColors === 1,
    JSON.stringify(imports));
  await shot(page, `${OUT}/03-import-sources.png`);
  await press(page, 'Escape');
  await sleep(400);

  // ---------- palette (item 28) ----------
  await press(page, 'KeyK', { ctrl: true });
  await waitFor(page, "document.getElementById('commandPaletteModal').classList.contains('open')", 6000, 'palette open');
  const paletteOpen = await evalJson(`(() => {
    const modal = document.getElementById('commandPaletteModal'); const panel = modal.querySelector('.command-palette');
    const cs = getComputedStyle(panel);
    return { rows: modal.querySelectorAll('.command-item').length, groups: modal.querySelectorAll('.command-group').length,
      iconless: [...modal.querySelectorAll('.command-item')].filter((r) => !r.querySelector('svg use')).length,
      bg: cs.backgroundColor, filter: cs.backdropFilter || cs.webkitBackdropFilter, anim: cs.animationName,
      footer: modal.querySelectorAll('.command-footer span, .command-footer kbd').length };
  })()`);
  check('item28.open', 'item 28: Ctrl+K opens a solid, animation-free palette with icons and footer hints',
    paletteOpen.rows > 50 && paletteOpen.iconless === 0 && paletteOpen.anim === 'none' && !/blur/.test(paletteOpen.filter || ''),
    JSON.stringify(paletteOpen));

  const typeInPalette = async (q) => {
    await evalJson("(() => { const i = document.querySelector('#commandPaletteModal input'); i.focus(); i.value = ''; i.dispatchEvent(new Event('input', {bubbles:true})); })()");
    await page.send('Input.insertText', { text: q });
    await sleep(500);
    return evalJson(`(() => {
      const rows = [...document.querySelectorAll('#commandPaletteModal .command-item')];
      return { n: rows.length, ids: rows.slice(0, 10).map((r) => r.dataset.id || r.id || r.dataset.command || ''), texts: rows.slice(0, 8).map((r) => r.textContent.trim().slice(0, 60)) };
    })()`);
  };

  const imgName = await evalJson("(window.allImages && window.allImages[0] && (window.allImages[0].filename || '')) || ''");
  const tagName = await evalJson("(Array.isArray(window.projectTags) && window.projectTags[0] && window.projectTags[0].name) || ''");
  const pImg = await typeInPalette((imgName || 'baseline').replace(/\.[a-z]+$/i, '').slice(0, 12));
  const pProj = await typeInPalette('Baseline');
  const pTag = tagName ? await typeInPalette(tagName.slice(0, 8)) : { n: 0, ids: [], texts: [] };
  const pSet = await typeInPalette('threshold');
  const pGuide = await typeInPalette('guide');
  check('item28.images', 'item 28: palette finds images from the current project', pImg.n > 0 && pImg.ids.some((x) => String(x).startsWith('img-')), JSON.stringify(pImg));
  check('item28.projects', 'item 28: palette finds projects', pProj.n > 0 && pProj.ids.some((x) => String(x).startsWith('proj-')), JSON.stringify(pProj));
  check('item28.tags', 'item 28: palette finds project tags', pTag.n > 0, JSON.stringify({ tagName, pTag }));
  check('item28.settings', 'item 28: palette finds settings sections', pSet.n > 0, JSON.stringify(pSet));
  check('item28.guide', 'item 28: palette finds guide steps', pGuide.n > 0 && pGuide.ids.some((x) => String(x).startsWith('guide-')), JSON.stringify(pGuide));

  // Guide step from the palette scrolls the guide.
  const guideIds = pGuide.ids;
  const targetGuide = guideIds.find((x) => x.startsWith('guide-'));
  if (targetGuide) {
    await typeInPalette(targetGuide.replace(/^guide-/, '') === '1' ? 'guide project' : 'guide export');
    const pick = await evalJson(`(() => {
      const rows = [...document.querySelectorAll('#commandPaletteModal .command-item')];
      const r = rows.find((x) => (x.dataset.id || x.id) === ${JSON.stringify(targetGuide)});
      return r ? r.id || r.dataset.id : null;
    })()`);
    if (pick) {
      await evalJson(`(() => { const r = document.getElementById(${JSON.stringify(pick)}); r && r.click(); })()`);
      await sleep(900);
      const guideState = await evalJson(`(() => { const m = document.getElementById('guideModal'); const sc = m.querySelector('.c-modal__body, .modal-body, #guideBody') || m;
        return { open: m.classList.contains('open') || getComputedStyle(m).display !== 'none', scrollTop: Math.round(sc.scrollTop) }; })()`);
      check('item28.guideScroll', 'item 28/W11.2: opening a guide step from the palette scrolls the guide', guideState.open && guideState.scrollTop > 0, JSON.stringify(guideState));
      await press(page, 'Escape');
      await sleep(400);
    }
  }
  await press(page, 'Escape');
  await sleep(400);

  // ---------- item 10 focus ring + item 18 focus mode ----------
  const afterPalette = await evalJson(`(() => ({ active: document.activeElement && document.activeElement.id,
    outline: getComputedStyle(document.getElementById('mainContent')).outlineStyle,
    width: getComputedStyle(document.getElementById('mainContent')).outlineWidth }))()`);
  check('item10', 'item 10: closing the palette returns focus to the workspace with no outline',
    afterPalette.active === 'mainContent' && afterPalette.outline === 'none', JSON.stringify(afterPalette));

  await press(page, 'Backslash', { ctrl: true });
  await sleep(800);
  const focusMode = await evalJson(`(() => {
    const card = document.getElementById('canvasCard').getBoundingClientRect();
    const vp = document.getElementById('canvasViewport').getBoundingClientRect();
    return { mode: document.documentElement.dataset.focusMode, sidebar: getComputedStyle(document.getElementById('projectSidebar')).display,
      rail: getComputedStyle(document.getElementById('shellRail')).display,
      inspector: getComputedStyle(document.getElementById('inspector')).display,
      toggle: getComputedStyle(document.getElementById('sidebarToggleBtn')).display,
      inspToggle: getComputedStyle(document.getElementById('inspectorToggleBtn')).display,
      card: { w: Math.round(card.width), h: Math.round(card.height) }, vp: { w: Math.round(vp.width), h: Math.round(vp.height) },
      overflowY: getComputedStyle(document.getElementById('canvasHost')).overflowY,
      hostScrollW: document.getElementById('canvasHost').scrollWidth, hostClientW: document.getElementById('canvasHost').clientWidth };
  })()`);
  check('item18', 'item 18: focus mode hides sidebar, rail, inspector and the sidebar toggle',
    focusMode.mode === '1' && focusMode.sidebar === 'none' && focusMode.rail === 'none' && focusMode.inspector === 'none' && focusMode.toggle === 'none',
    JSON.stringify(focusMode));
  check('item17', 'item 17: focus-mode card hugs the photo (640 stage + 42 card chrome)',
    focusMode.vp.w === 640 && focusMode.card.w - focusMode.vp.w === 42, JSON.stringify({ card: focusMode.card, vp: focusMode.vp }));
  await shot(page, `${OUT}/04-focus-mode-16x9.png`);
  await press(page, 'Backslash', { ctrl: true });
  await sleep(600);
  const afterFocus = await evalJson("document.documentElement.dataset.focusMode");
  check('item18.exit', 'item 18: leaving focus mode restores the shell', afterFocus === '0', `focusMode=${afterFocus}`);

  // ---------- item 31 tour ----------
  await setViewport(page, 1280, 1024);
  await clickSel(page, '#tourBtn');
  await sleep(700);
  const tour = await evalJson(`(() => {
    const o = document.querySelector('.tour-overlay');
    return { active: !!o && getComputedStyle(o).display !== 'none' && getComputedStyle(o).opacity !== '0',
      dots: document.querySelectorAll('.tour-dot').length,
      tooltip: (document.querySelector('.tour-tooltip') || {}).textContent ? document.querySelector('.tour-tooltip').textContent.trim().slice(0, 200) : '' };
  })()`);
  check('item31.start', 'item 31: the tour starts with 9 steps at 1280', tour.active && tour.dots === 9, JSON.stringify(tour));

  const tourSteps = [];
  for (let i = 0; i < 9; i++) {
    const s = await evalJson(`(() => {
      const sp = document.querySelector('.tour-spotlight'); const r = sp ? sp.getBoundingClientRect() : null;
      const tip = document.querySelector('.tour-tooltip');
      const next = document.getElementById('tourBtnNext');
      return { step: ${i + 1}, spotlight: r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null,
        text: tip ? tip.textContent.trim().slice(0, 80) : '', next: next ? next.textContent.trim() : null,
        targetsInspector: r ? (r.width > 240 && r.height > 300) : false };
    })()`);
    tourSteps.push(s);
    if (i < 8) { await evalJson("document.getElementById('tourBtnNext').click()"); await sleep(450); }
  }
  check('item31.steps', 'item 31: all 9 tour steps render a spotlight and advance to the done button',
    tourSteps.length === 9 && tourSteps.every((s) => s.spotlight && s.spotlight.w > 0 && s.text.length > 0) && /готово|done/i.test(tourSteps[8].next || ''),
    JSON.stringify(tourSteps.map((s) => ({ step: s.step, w: s.spotlight && s.spotlight.w, next: s.next }))));
  await shot(page, `${OUT}/05-tour-step9-1280.png`);
  await press(page, 'Escape');
  await sleep(400);

  // ---------- item 31 at <1100 ----------
  await setViewport(page, 1024, 900);
  await sleep(600);
  await clickSel(page, '#tourBtn');
  await sleep(700);
  const tourNarrow0 = await evalJson(`(() => ({ dots: document.querySelectorAll('.tour-dot').length,
    inspectorOpen: document.documentElement.dataset.inspectorOpen, overlay: document.documentElement.dataset.inspectorOverlay }))()`);
  for (let i = 0; i < 5; i++) { await evalJson("document.getElementById('tourBtnNext') && document.getElementById('tourBtnNext').click()"); await sleep(350); }
  const step6 = await evalJson(`(() => { const sp = document.querySelector('.tour-spotlight').getBoundingClientRect();
    const toggle = document.getElementById('inspectorToggleBtn').getBoundingClientRect();
    const tip = document.querySelector('.tour-tooltip').textContent.trim();
    return { spotlight: { x: Math.round(sp.left), y: Math.round(sp.top), w: Math.round(sp.width), h: Math.round(sp.height) },
      toggle: { x: Math.round(toggle.left), y: Math.round(toggle.top), w: Math.round(toggle.width), h: Math.round(toggle.height) }, tip: tip.slice(0, 120) }; })()`);
  const nearToggle = Math.abs(step6.spotlight.x - (step6.toggle.x - 6)) < 4 && Math.abs(step6.spotlight.y - (step6.toggle.y - 6)) < 4;
  check('item31.narrow', 'item 31: below 1100px the tour still has 9 steps and step 6 targets the inspector toggle',
    tourNarrow0.dots === 9 && nearToggle, JSON.stringify({ tourNarrow0, step6, nearToggle }));
  await shot(page, `${OUT}/06-tour-step6-1024.png`);
  await press(page, 'Escape');
  await sleep(400);

  // ---------- item 32 guide ----------
  await setViewport(page, 1280, 1024);
  await clickSel(page, '[data-action="openGuide"]');
  await sleep(800);
  const guideRu = await evalJson(`(() => {
    const steps = [...document.querySelectorAll('#guideModal .guide-step')];
    return { count: steps.length, keys: steps.map((s) => s.dataset.guideStep),
      titles: steps.map((s) => (s.querySelector('h3') || {}).textContent || ''),
      emptyText: steps.filter((s) => (s.querySelector('p') || {}).textContent.trim().length < 10).length,
      duplicates: (() => { const t = steps.map((s) => (s.querySelector('h3') || {}).textContent || ''); return t.filter((x, i) => t.indexOf(x) !== i); })(),
      scrollers: [...document.querySelectorAll('#guideModal *')].filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY)).length };
  })()`);
  check('item32.ru', 'item 32: guide has 14 unique sections with text in RU',
    guideRu.count === 14 && new Set(guideRu.keys).size === 14 && guideRu.keys[0] === '1' && guideRu.keys[13] === '14' && guideRu.duplicates.length === 0 && guideRu.emptyText === 0,
    JSON.stringify(guideRu));
  await shot(page, `${OUT}/07-guide-ru.png`);
  await press(page, 'Escape');
  await sleep(400);

  await setLang('en');
  await clickSel(page, '[data-action="openGuide"]');
  await sleep(800);
  const guideEn = await evalJson(`(() => { const steps = [...document.querySelectorAll('#guideModal .guide-step')];
    return { count: steps.length, titles: steps.map((s) => (s.querySelector('h3') || {}).textContent || ''),
      emptyText: steps.filter((s) => (s.querySelector('p') || {}).textContent.trim().length < 10).length }; })()`);
  check('item32.en', 'item 32: guide has the same 14 sections in EN and every title actually switched',
    guideEn.count === 14 && guideEn.emptyText === 0 && guideEn.titles.filter((t, i) => t === guideRu.titles[i]).length === 0,
    JSON.stringify({ count: guideEn.count, sameTitle: guideEn.titles.filter((t, i) => t === guideRu.titles[i]) }));
  await shot(page, `${OUT}/08-guide-en.png`);
  await press(page, 'Escape');
  await setLang('ru');
  await sleep(400);

  // ---------- matrix: 1440 and 1920, light and dark ----------
  for (const [w, h, theme, lang, name] of [
    [1440, 900, 'light', 'en', '09-1440-light-en'],
    [1440, 900, 'dark', 'ru', '10-1440-dark-ru'],
    [1920, 1080, 'dark', 'ru', '11-1920-dark-ru'],
    [1920, 1080, 'light', 'en', '12-1920-light-en'],
    [1280, 1024, 'dark', 'ru', '13-1280-dark-ru'],
  ]) {
    await setViewport(page, w, h);
    await setLang(lang);
    await setTheme(theme);
    const L = await reportLayoutChecks(`layout.${name}`, `${lang.toUpperCase()} ${w}x${h} ${theme}`)();
    await shot(page, `${OUT}/${name}.png`);
    if (L.docScrollW > L.docClientW + 1) check(`layout.${name}.overflow`, `${name}: no page overflow`, false, JSON.stringify(L));
  }
  await setTheme('light');
  await setLang('ru');

  // ---------- keyboard pass ----------
  await setViewport(page, 1280, 1024);
  await clickAt(page, 700, 990); // neutral area (canvas host bottom)
  const focusRing = [];
  for (let i = 0; i < 18; i++) {
    await press(page, 'Tab');
    const f = await evalJson(`(() => { const el = document.activeElement; if (!el) return null;
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      return { tag: el.tagName, id: el.id, cls: (el.className && String(el.className).slice(0, 60)) || '', outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth, shadow: cs.boxShadow, visible: el.matches(':focus-visible'), rect: { w: Math.round(r.width), h: Math.round(r.height) } }; })()`);
    focusRing.push(f);
  }
  const interactive = focusRing.filter((f) => f && f.visible && f.rect.w > 0 && f.rect.h > 0);
  const noRing = interactive.filter((f) => (f.outlineStyle === 'none' || parseFloat(f.outlineWidth) === 0) && (f.shadow === 'none' || !f.shadow));
  check('extra.keyboardRing', 'extra: keyboard Tab reaches controls and each focused control paints a ring',
    interactive.length >= 10 && noRing.length === 0, JSON.stringify({ traversed: focusRing.length, interactive: interactive.length, noRing }));

  // ---------- reduced motion ----------
  await emulatedMedia(page, [{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const rmMatch = await evalJson("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
  await clickSel(page, '[data-action="openSettings"]');
  await sleep(600);
  const rmModal = await evalJson(`(() => { const m = document.querySelector('#settingsModal .c-modal');
    const cs = getComputedStyle(m); return { anim: cs.animationName, transform: cs.transform, opacity: cs.opacity }; })()`);
  await shot(page, `${OUT}/14-settings-reduced-motion.png`);
  await press(page, 'Escape');
  await sleep(400);
  await clickSel(page, '#tourBtn');
  await sleep(500);
  const rmTour = await evalJson(`(() => { const tip = document.querySelector('.tour-tooltip'); const cs = getComputedStyle(tip);
    return { transition: cs.transitionProperty, duration: cs.transitionDuration }; })()`);
  await press(page, 'Escape');
  await sleep(300);
  check('extra.reducedMotion', 'extra: prefers-reduced-motion produces a fade-only modal and a fade-only tour tooltip',
    rmMatch && rmModal.anim === 'none' && /opacity/.test(rmTour.transition) && !/transform/.test(rmTour.transition),
    JSON.stringify({ rmMatch, rmModal, rmTour }));
  await emulatedMedia(page, []);

  // ---------- reduced transparency ----------
  await emulatedMedia(page, [{ name: 'prefers-reduced-transparency', value: 'reduce' }]);
  const rtMatch = await evalJson("window.matchMedia('(prefers-reduced-transparency: reduce)').matches");
  await clickSel(page, '[data-action="openSettings"]');
  await sleep(600);
  const rtModal = await evalJson(`(() => { const m = document.querySelector('#settingsModal .c-modal'); const b = document.querySelector('#settingsModal');
    const cs = getComputedStyle(m); const bs = getComputedStyle(b);
    return { bg: cs.backgroundColor, filter: cs.backdropFilter || cs.webkitBackdropFilter, scrim: bs.backdropFilter || bs.webkitBackdropFilter }; })()`);
  await press(page, 'Escape');
  await sleep(400);
  check('extra.reducedTransparency', 'extra: prefers-reduced-transparency keeps every modal surface opaque',
    rtMatch && /^rgb\(/.test(rtModal.bg) && !/blur/.test(rtModal.filter || ''), JSON.stringify({ rtMatch, rtModal }));
  await emulatedMedia(page, []);

  snapIssues('final');
  const net = issuesAt.flatMap((i) => i.netErrors);
  const con = issuesAt.flatMap((i) => i.consoleErrors);
  check('extra.console', 'extra: no console errors or exceptions during the whole session', con.length === 0, JSON.stringify(con.slice(0, 8)));
  check('extra.network', 'extra: no 4xx/5xx responses during the whole session', net.length === 0, JSON.stringify(net.slice(0, 8)));
  console.log('PROJECT', JSON.stringify(project));
} catch (e) {
  check('harness', 'core harness completed without an exception', false, String(e && e.stack || e).slice(0, 800));
} finally {
  reporter.save();
  await page.close();
}
