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
 *   2. finds the named follow-up category inside it,
 *   3. checks the ten S6 lines *and* the five P2 lines of that category by name,
 *   4. requires the category to hold exactly those fifteen lines.
 *
 * Run: $env:OUT_DIR="<evidence folder>"; node harness/changelog-check.mjs
 */
import { connect, reload, shot, sleep } from './cdp.mjs';

const OUT = process.env.OUT_DIR;
if (!OUT) throw new Error('OUT_DIR is required');

/** The ten lines the S6 follow-up pass added to the category. */
const S6_LINES = {
  ru: [
    'Исправлено: debug-разметка больше не теряет уже сохранённые аннотации, даже если порог проекта подняли между запусками.',
    'Исправлено: состояние приватности не откатывается после быстрых отмен и повторов — сервер получает последнее состояние интерфейса.',
    'Подсказки командной палитры читаются в светлой и тёмной темах.',
    'Исправлено: перетаскивание за миниатюру больше не запускает системное перетаскивание картинки.',
    'Призрак перетаскивания встаёт под корзину и следует за ней, пока список прокручивается.',
    'У миниатюры появилась подсказка с именем файла.',
    'У строки изображения — меню из трёх точек: переименовать, показать на диске, удалить; имя файла стало шире.',
    'Списки скачивания и обучения открывают то же скруглённое меню, что и инспектор.',
    'Enter подтверждает предпросмотр SAM и оставляет режим SAM включённым.',
    'Новые рамки нельзя нарисовать в скрытую полосу letterbox; сохранённые координаты остаются в пространстве 640×640.',
  ],
  en: [
    'Fixed: debug mode no longer loses saved annotations, even when the project threshold was raised between runs.',
    'Fixed: the privacy state no longer reverts after rapid undo and redo — the server receives the last interface state.',
    'Command palette hints are readable in the light and dark themes.',
    'Fixed: dragging by the thumbnail no longer starts the browser native image drag.',
    'The drag ghost parks under the bin and follows it while the list scrolls.',
    'The thumbnail carries a tooltip with the file name.',
    'An image row has a three-dot menu: rename, show on disk, delete; the file name is wider.',
    'The download and training selects open the same rounded menu as the inspector.',
    'Enter confirms the SAM preview and keeps SAM mode on.',
    'New boxes cannot be drawn into the hidden letterbox band; stored coordinates stay in the 640×640 space.',
  ],
};

/** The five lines the P2 patch adds to the same category. */
const P2_LINES = {
  ru: [
    'Исправлено: debug-разметка в режиме «Заменять» сохраняет замороженные рамки и их скелеты.',
    '«Поровну» снова принимает нескольких пользователей: дополнительных можно выбрать Ctrl/Cmd+кликом.',
    'Кольцо фокуса стало заметнее и соответствует контрасту 3:1 в светлой и тёмной темах.',
    'Меню строки изображения обновляет подписи и названия при смене языка.',
    'Проверка поведения без проекта просит выбрать проект, а не изображение.',
  ],
  en: [
    'Fixed: debug labeling in the "Replace" mode keeps frozen boxes and their skeletons.',
    '"Split evenly" accepts several users again: extra users are picked with Ctrl/Cmd+click.',
    'The focus ring is more visible and meets the 3:1 contrast in both light and dark themes.',
    'The image-row menu updates its labels and names on a language switch.',
    'Behaviour validation with no project asks for a project, not for an image.',
  ],
};

const CATEGORY = {
  ru: 'Исправления после проверки',
  en: 'Fixes after the verification pass',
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

/** The lines of the named category inside the V16.0.0 entry only. */
const readCategory = (category) => evalJson(`(() => {
  const entry = Array.from(document.querySelectorAll('#versionsList .version-entry'))
    .find((el) => (el.querySelector('.version-num')?.textContent || '').trim() === 'V16.0.0');
  if (!entry) return { found: false, version: null, lines: [], categories: [] };
  const items = Array.from(entry.querySelectorAll('.version-changes > li'));
  const categories = items
    .filter((li) => li.classList.contains('version-category'))
    .map((li) => li.textContent.trim());
  const lines = [];
  let inside = false;
  for (const li of items) {
    if (li.classList.contains('version-category')) {
      inside = li.textContent.trim() === ${JSON.stringify(category)};
      continue;
    }
    if (inside) lines.push(li.textContent.trim());
  }
  return { found: true, version: 'V16.0.0', lines, categories };
})()`);

try {
  for (const [lang, file] of [['ru', 'changelog-ru.png'], ['en', 'changelog-en.png']]) {
    await evalJson(`window.setLang(${JSON.stringify(lang)})`);
    await sleep(400);
    await evalJson('window.openVersions ? window.openVersions() : document.querySelector(\'[data-action="openVersions"]\').click()');
    await sleep(900);

    const opened = await evalJson("!!document.getElementById('versionsModal')?.classList.contains('open')");
    check(`${lang}.open`, `${lang}: the versions dialog opens`, opened === true, `open=${opened}`);

    const block = await readCategory(CATEGORY[lang]);
    check(`${lang}.entry`, `${lang}: the V16.0.0 entry is rendered`,
      block.found === true, `version=${block.version}`);
    check(`${lang}.category`, `${lang}: the follow-up category is rendered inside V16.0.0`,
      block.categories.includes(CATEGORY[lang]),
      JSON.stringify(block.categories.slice(-4)));

    const expected = [...S6_LINES[lang], ...P2_LINES[lang]];
    const missingS6 = S6_LINES[lang].filter((line) => !block.lines.includes(line));
    const missingP2 = P2_LINES[lang].filter((line) => !block.lines.includes(line));
    check(`${lang}.s6`, `${lang}: all ten S6 lines of the category are present`,
      missingS6.length === 0,
      `missing=${missingS6.length} ${JSON.stringify(missingS6.map((line) => line.slice(0, 40)))}`);
    check(`${lang}.p2`, `${lang}: all five P2 lines of the category are present`,
      missingP2.length === 0,
      `missing=${missingP2.length} ${JSON.stringify(missingP2.map((line) => line.slice(0, 40)))}`);
    check(`${lang}.count`, `${lang}: the category holds exactly ${expected.length} lines`,
      block.lines.length === expected.length,
      `lines=${block.lines.length} expected=${expected.length}`);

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
