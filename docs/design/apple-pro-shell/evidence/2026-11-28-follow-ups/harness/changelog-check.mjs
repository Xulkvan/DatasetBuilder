/**
 * S6 / P2-112 — read the rendered V16.0.0 changelog in both locales: the release
 * notes are the user-visible surface these stages edit, so they are checked in
 * the browser, not only by the contract tests. Read-only.
 *
 * The old check was vacuous: `['90%', 'three-dot', …].some(n =>
 * versionsList.textContent.includes(n))` searched the whole 96k text, and every
 * needle was already in an older entry, so it stayed green even with the new
 * lines deleted. This harness now:
 *   1. finds the `V16.0.0` entry (not the whole list),
 *   2. reads its five user-facing categories in order,
 *   3. checks every category has lines and its anchor inside it,
 *   4. checks the P2-138/104/029/096/062 anchors are present,
 *   5. requires exactly 38 lines (the five category groups).
 *
 * Run: $env:OUT_DIR="<evidence folder>"; node harness/changelog-check.mjs
 */
import { connect, reload, shot, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
if (!OUT) throw new Error('OUT_DIR is required');

/** The five user-facing categories and one stable anchor per category. */
const EXPECTED = {
  ru: {
    file: 'changelog-ru.png',
    categories: ['Интерфейс', 'Разметка', 'Фотографии и корзина', 'Доступность и языки', 'Движение'],
    total: 38,
    anchors: {
      'Интерфейс': 'единый тулбар',
      'Разметка': 'Порог уверенности',
      'Фотографии и корзина': 'исходных пропорциях',
      'Доступность и языки': 'Кольцо фокуса',
      'Движение': 'правилам Apple',
    },
    p2: ['замороженные рамки', 'Поровну', '3:1', 'обновляет подписи', 'просит выбрать проект'],
  },
  en: {
    file: 'changelog-en.png',
    categories: ['Interface', 'Annotation', 'Photos and trash', 'Accessibility and languages', 'Motion'],
    total: 38,
    anchors: {
      Interface: 'single-row toolbar',
      Annotation: 'confidence threshold',
      'Photos and trash': 'original proportions',
      'Accessibility and languages': 'focus ring',
      Motion: 'Apple rules',
    },
    p2: ['frozen boxes', 'Split evenly', '3:1', 'updates its labels', 'asks for a project'],
  },
};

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

/** Every line of every category inside the V16.0.0 entry only. */
const readBlock = () => evalJson(`(() => {
  const entry = Array.from(document.querySelectorAll('#versionsList .version-entry'))
    .find((el) => (el.querySelector('.version-num')?.textContent || '').trim() === 'V16.0.0');
  if (!entry) return { found: false, categories: [], groups: {}, total: 0, text: '' };
  const items = Array.from(entry.querySelectorAll('.version-changes > li'));
  const categories = [];
  const groups = {};
  let current = null;
  for (const li of items) {
    if (li.classList.contains('version-category')) {
      current = li.textContent.trim();
      categories.push(current);
      groups[current] = [];
      continue;
    }
    if (current) {
      const text = li.textContent.trim();
      if (text) groups[current].push(text);
    }
  }
  const all = Object.values(groups).flat();
  return { found: true, categories, groups, total: all.length, text: all.join('\\n') };
})()`);

try {
  for (const lang of ['ru', 'en']) {
    const spec = EXPECTED[lang];
    await evalJson(`window.setLang(${JSON.stringify(lang)})`);
    await sleep(400);
    await evalJson('window.openVersions ? window.openVersions() : document.querySelector(\'[data-action="openVersions"]\').click()');
    await sleep(900);

    const opened = await evalJson("!!document.getElementById('versionsModal')?.classList.contains('open')");
    check(`${lang}.open`, `${lang}: the versions dialog opens`, opened === true, `open=${opened}`);

    const block = await readBlock();
    check(`${lang}.entry`, `${lang}: the V16.0.0 entry is rendered`,
      block.found === true, `categories=${block.categories.length}`);
    check(`${lang}.categories`, `${lang}: the five user-facing categories are rendered in order`,
      JSON.stringify(block.categories) === JSON.stringify(spec.categories),
      JSON.stringify(block.categories));

    for (const category of spec.categories) {
      const lines = block.groups[category] || [];
      const anchor = spec.anchors[category];
      check(`${lang}.${category}`, `${lang}: ${category} has lines and its anchor`,
        lines.length > 0 && lines.some((line) => line.includes(anchor)),
        `lines=${lines.length} anchor=${JSON.stringify(anchor)}`);
    }

    check(`${lang}.total`, `${lang}: the entry holds exactly ${spec.total} lines`,
      block.total === spec.total, `lines=${block.total}`);

    const missing = spec.p2.filter((needle) => !block.text.includes(needle));
    check(`${lang}.p2`, `${lang}: the five P2 anchors are present`,
      missing.length === 0, `missing=${JSON.stringify(missing)}`);

    await shot(page, `${OUT}/matrix/${spec.file}`);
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
