// @ts-check
/**
 * Command palette providers (W9.2, owner item 28).
 *
 * The palette searches the whole app, not only the command table. This module
 * turns every searchable surface into one entry shape:
 *
 *   * **commands**  - the legacy `_getCommands()` list, passed in by
 *                     `js/command_palette.js` (it stays the compatibility
 *                     export and owns the `window.*` action table);
 *   * **images**    - the current project, only for a query of 2+ characters,
 *                     capped at 30 and carrying a 48px thumbnail;
 *   * **projects**  - `_cachedProjectsList`, selecting the project row;
 *   * **tags**      - `projectTags`: filter by tag, or apply it to the current
 *                     selection when there is one;
 *   * **settings**  - sections of the settings modal, scrolled into view;
 *   * **guide**     - one entry per `[data-guide-step]` marker in the guide;
 *   * **shortcuts** - one entry per row of the shortcuts reference.
 *
 * Ids are namespaced by kind (`img-123`, `proj-2`, `tag-5`) so the palette
 * history, the dedupe in `rankEntries` and the tests can tell sources apart.
 *
 * The module is read-only towards the legacy app: it publishes no global and
 * calls the functions `js/main.js` already exposes. Image metadata is not
 * reachable through a window getter (`allImages` is module-private), so the
 * current project's list is fetched once per project through the same endpoint
 * the sidebar uses and cached briefly.
 */
import { formatNumber } from '../i18n-format.js';
import { isSubsequence, normalizeQuery } from './command-search.js';
import { openGuideStep } from './guide.js';

/** @typedef {import('../types.js').ImageData} ImageData */
/** @typedef {import('./command-search.js').PaletteKind} PaletteKind */

/** @typedef {'command' | 'image' | 'project' | 'tag' | 'settings' | 'guide' | 'shortcut'} PaletteGroup */

/**
 * One palette row. The fields the ranking reads are the `SearchableEntry`
 * shape; the rest is presentation and activation.
 * @typedef {{
 *   id: string,
 *   title: string,
 *   subtitle?: string,
 *   keywords?: string,
 *   category?: string,
 *   shortcut?: string,
 *   kind: PaletteKind,
 *   group: PaletteGroup,
 *   thumb?: string,
 *   action: () => void,
 * }} PaletteEntry
 */

/**
 * A row of `_getCommands()`. The legacy list is untyped on purpose: it is built
 * from `window.t()` strings and closures, and the palette only forwards it.
 * @typedef {{
 *   id?: string | number,
 *   title?: string,
 *   keywords?: string,
 *   category?: string,
 *   shortcut?: string,
 *   action?: () => unknown,
 * }} LegacyCommand
 */

/** @typedef {{ id?: number, name?: string, object_class?: string | null, images_count?: number }} ProjectRow */
/** @typedef {{ id?: number, name?: string, count?: number }} TagRow */

/** Minimum query length before images join the results. */
export const IMAGE_QUERY_MIN = 2;
/** Images are capped so a 500-image project cannot bury the commands. */
export const IMAGE_LIMIT = 30;
/** How long a fetched project image list stays usable. */
export const IMAGE_INDEX_TTL_MS = 60000;

/**
 * The legacy app surface this module reads. Everything is optional: a real
 * session always has it, a unit test or a boot without auth may not.
 *
 * @typedef {Window & typeof globalThis & {
 *   t?: (key: string, params?: Record<string, unknown>) => string,
 *   pluralImages?: (n: number) => string,
 *   api?: (path: string, init?: RequestInit) => Promise<unknown>,
 *   can?: (permission: string) => boolean,
 *   AUTH_STATE?: { mode?: string },
 *   currentProjectId?: number | null,
 *   currentProjectMeta?: { id?: number, name?: string, object_class?: string | null } | null,
 *   _cachedProjectsList?: ProjectRow[],
 *   projectTags?: TagRow[],
 *   activeTagIds?: Set<number>,
 *   selectedForDelete?: Set<number>,
 *   selectImage?: (id: number) => unknown,
 *   updateFilterBadge?: () => void,
 *   loadImages?: () => unknown,
 *   openProjectCreate?: () => void,
 *   openProjectEdit?: (id: number) => void,
 *   openSettings?: () => unknown,
 *   openGuide?: () => void,
 *   openShortcuts?: () => void,
 *   openTagsManager?: () => void,
 *   openAssignModal?: () => unknown,
 *   openUsersModal?: () => unknown,
 *   openProfile?: () => unknown,
 *   openLogin?: () => unknown,
 *   openFullBackupModal?: () => void,
 *   openFullImportModal?: () => void,
 *   openImportSourceModal?: () => void,
 *   openDatasetVersionsModal?: () => unknown,
 *   openStats?: () => void,
 *   openValidateModal?: () => void,
 *   openDataQualityModal?: () => void,
 *   openLogs?: () => void,
 *   toggleSkeletonMode?: () => void,
 *   toggleFreezeSelected?: () => void,
 *   acceptAndNext?: () => unknown,
 *   createBoxInCenter?: () => void,
 *   deleteSelectedBox?: () => void,
 *   zoomFit?: () => void,
 *   navigateImage?: (direction: number) => unknown,
 *   navigateToNextUnlabeled?: () => unknown,
 *   navigateToPrevUnlabeled?: () => unknown,
 *   runAsyncAutolabel?: () => unknown,
 *   runCalibration?: () => unknown,
 *   bulkToggleTag?: (tagId: number) => unknown,
 * }} PaletteWindow
 */

/**
 * @returns {PaletteWindow | null}
 */
function pdb() {
  if (typeof window === 'undefined') return null;
  return /** @type {PaletteWindow} */ (window);
}

/**
 * Translate through the legacy dictionary, falling back to the key.
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 * @returns {string}
 */
function tr(key, params) {
  const w = pdb();
  const translate = w && typeof w.t === 'function' ? w.t : null;
  if (!translate) return key;
  try {
    return params ? translate(key, params) : translate(key);
  } catch (e) {
    return key;
  }
}

/**
 * Run a legacy action without letting its promise or exception escape into the
 * palette's render loop. The handler reports its own errors.
 * @param {() => unknown} thunk
 * @returns {void}
 */
function fire(thunk) {
  try {
    const result = thunk();
    if (result && typeof (/** @type {{ then?: unknown }} */ (result)).then === 'function') {
      /** @type {Promise<unknown>} */ (result).catch(() => {});
    }
  } catch (e) {
    /* the legacy handler reports its own errors */
  }
}

/**
 * Scroll a panel section into view after the host modal opened.
 * `behavior: 'auto'` keeps the jump instant (no travel on a reduced-motion run).
 * @param {Element | null} target
 * @param {number} [delay]
 * @returns {void}
 */
function revealLater(target, delay = 220) {
  if (!target || typeof window === 'undefined') return;
  window.setTimeout(() => {
    if (!target.isConnected) return;
    try {
      target.scrollIntoView({ block: 'center', behavior: 'auto' });
    } catch (e) {
      /* jsdom-free environments have no scrollIntoView */
    }
  }, delay);
}

/* ============================== Images ============================== */

/** @typedef {{ projectId: number | null, at: number, items: ImageData[], pending: { key: number, promise: Promise<ImageData[]> } | null }} ImageIndex */

/** @type {ImageIndex} */
const imageIndex = { projectId: null, at: 0, items: [], pending: null };

/** Drop the cached image list (used when the project changes in a test). */
export function resetImageIndex() {
  imageIndex.projectId = null;
  imageIndex.at = 0;
  imageIndex.items = [];
  imageIndex.pending = null;
}

/**
 * Fetch and cache the current project's image list once.
 *
 * `limit=0` is the sidebar's own "everything at once" mode, so the payload is
 * exactly what `allImages` holds. The cache is keyed by project id and expires
 * so an upload during a session becomes searchable without a reload.
 *
 * @param {number} projectId
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<ImageData[]>}
 */
export function primeImageIndex(projectId, options = {}) {
  const force = options.force === true;
  const fresh = imageIndex.projectId === projectId
    && imageIndex.items.length > 0
    && Date.now() - imageIndex.at < IMAGE_INDEX_TTL_MS;
  if (fresh && !force) return Promise.resolve(imageIndex.items);
  const pending = imageIndex.pending;
  if (!force && pending && pending.key === projectId) return pending.promise;

  const w = pdb();
  const request = w && typeof w.api === 'function' ? w.api : null;
  if (!request) return Promise.resolve(imageIndex.items);

  /** @type {unknown} */
  let response;
  try {
    response = request(`/api/projects/${projectId}/images?limit=0&offset=0&sort=name_asc&filter=none&search=`);
  } catch (e) {
    return Promise.resolve(imageIndex.items);
  }
  const promise = Promise.resolve(response)
    .then((raw) => {
      const payload = /** @type {{ items?: unknown[] } | unknown[] | null} */ (raw);
      /** @type {ImageData[]} */
      let items = [];
      if (Array.isArray(payload)) items = /** @type {ImageData[]} */ (payload);
      else if (payload && typeof payload === 'object' && Array.isArray(payload.items)) {
        items = /** @type {ImageData[]} */ (payload.items);
      }
      imageIndex.projectId = projectId;
      imageIndex.at = Date.now();
      imageIndex.items = items;
      imageIndex.pending = null;
      return items;
    })
    .catch(() => {
      imageIndex.pending = null;
      return imageIndex.items;
    });
  imageIndex.pending = { key: projectId, promise };
  return promise;
}

/**
 * "Annotated: 3 · 92%" or "Unannotated" for an image row.
 * @param {ImageData} image
 * @returns {string}
 */
function imageSubtitle(image) {
  const count = Number(image.annotation_count || 0);
  if (count <= 0) return tr('palette.image.unannotated');
  const boxes = formatNumber(count);
  const conf = typeof image.avg_confidence === 'number' ? image.avg_confidence
    : (typeof image.min_confidence === 'number' ? image.min_confidence : null);
  if (conf === null) return tr('palette.image.metaPlain', { n: boxes });
  const percent = formatNumber(conf, { style: 'percent', maximumFractionDigits: 0 });
  return tr('palette.image.meta', { n: boxes, conf: percent });
}

/**
 * Image entries for a typed query plus any pinned (recent) images.
 *
 * Nothing is returned for a one-character query: a single letter matches most
 * of a farm dataset and would bury the commands the palette exists for. Pinned
 * ids are the palette history, so "Recent" can still show the image the user
 * opened last time even when the box is empty.
 *
 * @param {string} query
 * @param {readonly string[]} pinned
 * @returns {PaletteEntry[]}
 */
function imageEntries(query, pinned) {
  const w = pdb();
  const projectId = w && typeof w.currentProjectId === 'number' ? w.currentProjectId : null;
  if (!projectId || imageIndex.projectId !== projectId || !imageIndex.items.length) return [];
  const q = normalizeQuery(query);
  /** @type {Map<string, ImageData>} */
  const matches = new Map();
  if (q.length >= IMAGE_QUERY_MIN) {
    for (const image of imageIndex.items) {
      if (matches.size >= IMAGE_LIMIT) break;
      const name = typeof image.filename === 'string' ? normalizeQuery(image.filename) : '';
      if (!name) continue;
      if (!name.includes(q) && !isSubsequence(q, name)) continue;
      matches.set(`img-${image.id}`, image);
    }
  }
  for (const id of pinned) {
    if (matches.size >= IMAGE_LIMIT) break;
    if (matches.has(id)) continue;
    const image = imageIndex.items.find((item) => `img-${item.id}` === id);
    if (image) matches.set(id, image);
  }
  const selectImage = w && typeof w.selectImage === 'function' ? w.selectImage : null;
  return Array.from(matches.values()).map((image) => ({
    id: `img-${image.id}`,
    title: image.filename,
    subtitle: imageSubtitle(image),
    keywords: 'image photo frame',
    category: tr('cmd.cat.images'),
    kind: 'entity',
    group: 'image',
    thumb: `/api/images/${image.id}/thumb?v=2&size=48`,
    action: () => fire(() => selectImage?.(image.id)),
  }));
}

/* ============================= Projects ============================= */

/**
 * One entry per cached project; the action clicks the sidebar row so the
 * selection, the list and the canvas all follow the legacy path.
 * @returns {PaletteEntry[]}
 */
function projectEntries() {
  const w = pdb();
  const list = w && Array.isArray(w._cachedProjectsList) ? w._cachedProjectsList : [];
  /** @type {PaletteEntry[]} */
  const entries = [];
  for (const project of list) {
    const id = Number(project.id);
    if (!Number.isFinite(id)) continue;
    const name = typeof project.name === 'string' ? project.name : '';
    if (!name) continue;
    const objectClass = typeof project.object_class === 'string' ? project.object_class : '';
    entries.push({
      id: `proj-${id}`,
      title: tr('cmd.proj.open', { name }),
      ...(objectClass ? { subtitle: objectClass } : {}),
      keywords: `switch open project ${name} ${objectClass}`,
      category: tr('cmd.cat.projects'),
      kind: 'entity',
      group: 'project',
      action: () => fire(() => {
        const row = document.querySelector(`#projects > div[data-project-id="${id}"]`);
        if (row instanceof HTMLElement) row.click();
      }),
    });
  }
  return entries;
}

/* =============================== Tags =============================== */

/**
 * Filter toggles for every project tag, plus "apply to selection" while the
 * user has images checked in the sidebar.
 * @returns {PaletteEntry[]}
 */
function tagEntries() {
  const w = pdb();
  const tags = w && Array.isArray(w.projectTags) ? w.projectTags : [];
  if (!tags.length) return [];
  const selected = w && w.selectedForDelete instanceof Set ? w.selectedForDelete.size : 0;
  const bulkToggleTag = w && typeof w.bulkToggleTag === 'function' ? w.bulkToggleTag : null;
  /** @type {PaletteEntry[]} */
  const entries = [];
  for (const tag of tags) {
    const id = Number(tag.id);
    if (!Number.isFinite(id)) continue;
    const name = typeof tag.name === 'string' ? tag.name : '';
    if (!name) continue;
    const count = Number(tag.count || 0);
    entries.push({
      id: `tag-${id}`,
      title: tr('palette.tagFilter.title', { name, count: formatNumber(count) }),
      keywords: `${tr('palette.tagFilter.keywords')} ${name}`,
      category: tr('cmd.cat.tags'),
      kind: 'entity',
      group: 'tag',
      action: () => fire(() => {
        const active = w && w.activeTagIds instanceof Set ? w.activeTagIds : null;
        if (!active) return;
        if (active.has(id)) active.delete(id);
        else active.add(id);
        if (w) {
          w.updateFilterBadge?.();
          w.loadImages?.();
        }
      }),
    });
    if (selected > 0 && bulkToggleTag) {
      entries.push({
        id: `tag-apply-${id}`,
        title: tr('palette.tagApply.title', { name }),
        subtitle: tr('palette.tagApply.sub'),
        keywords: `apply tag bulk selection ${name}`,
        category: tr('cmd.cat.tags'),
        kind: 'entity',
        group: 'tag',
        action: () => fire(() => bulkToggleTag(id)),
      });
    }
  }
  return entries;
}

/* ============================ Settings ============================= */

/** Settings sections the palette can jump to. */
const SETTINGS_SECTIONS = [
  { id: 'settings-models', key: 'cmd.settings.models', selector: '#modelsList' },
  { id: 'settings-storage', key: 'cmd.settings.storage', selector: '#storageInfo' },
  { id: 'settings-trash', key: 'cmd.settings.trashTtl', selector: '#trashTtlInput' },
  { id: 'settings-debug', key: 'cmd.settings.debug', selector: '#debugModeToggle' },
  { id: 'settings-theme', key: 'cmd.settings.theme', selector: '#themeSegment' },
  { id: 'settings-single-model', key: 'cmd.settings.singleModel', selector: '#useSingleModelToggle' },
];

/**
 * Settings sections. The settings modal is static markup, so the target exists
 * before the modal opens and the scroll runs after the open transition.
 * @returns {PaletteEntry[]}
 */
function settingsEntries() {
  return SETTINGS_SECTIONS.map((section) => ({
    id: section.id,
    title: tr(section.key),
    category: tr('cmd.cat.settings'),
    keywords: 'settings preferences section',
    kind: 'doc',
    group: /** @type {PaletteGroup} */ ('settings'),
    action: () => {
      const target = document.querySelector(section.selector);
      fire(() => pdb()?.openSettings?.());
      revealLater(target);
    },
  }));
}

/* ============================== Guide ============================== */

/**
 * One entry per guide step, read from the `[data-guide-step]` markers so the
 * copy can be rewritten without touching this module. `data-guide-keywords`
 * carries the English search words, which is how "skeleton" finds the pose step
 * while the UI is in Russian. Activation goes through `openGuideStep`, which
 * owns both the open and the scroll (W11.2).
 * @returns {PaletteEntry[]}
 */
function guideEntries() {
  const steps = document.querySelectorAll('#guideModal .guide-step[data-guide-step]');
  /** @type {PaletteEntry[]} */
  const entries = [];
  steps.forEach((step) => {
    const index = step.getAttribute('data-guide-step') || '';
    const heading = step.querySelector('h3');
    const title = heading && typeof heading.textContent === 'string' ? heading.textContent.trim() : '';
    if (!index || !title) return;
    const keywords = step.getAttribute('data-guide-keywords') || '';
    const number = Number(index);
    entries.push({
      id: `guide-${index}`,
      title,
      keywords: `guide tour help ${keywords}`,
      category: tr('cmd.cat.guide'),
      kind: 'doc',
      group: 'guide',
      action: () => {
        fire(() => openGuideStep(number));
      },
    });
  });
  return entries;
}

/* ============================ Shortcuts ============================ */

/**
 * One entry per row of the shortcuts reference (deduped by description: the
 * list repeats "restart autolabel"). Opening the reference is enough; the row
 * is scrolled into view when the modal is already open.
 * @returns {PaletteEntry[]}
 */
function shortcutEntries() {
  const rows = document.querySelectorAll('#shortcutsModal .shortcut-row');
  /** @type {PaletteEntry[]} */
  const entries = [];
  const seen = new Set();
  rows.forEach((row, index) => {
    const description = row.querySelector('.shortcut-desc');
    const keys = row.querySelector('.shortcut-keys');
    const title = description && typeof description.textContent === 'string'
      ? description.textContent.trim()
      : '';
    if (!title || seen.has(title)) return;
    seen.add(title);
    const shortcut = keys && typeof keys.textContent === 'string'
      ? keys.textContent.replace(/\s+/g, ' ').trim()
      : '';
    entries.push({
      id: `shortcut-${index}`,
      title,
      keywords: `shortcut hotkey key keyboard ${shortcut}`,
      category: tr('cmd.cat.shortcuts'),
      ...(shortcut ? { shortcut } : {}),
      kind: 'doc',
      group: 'shortcut',
      action: () => {
        fire(() => pdb()?.openShortcuts?.());
        revealLater(row);
      },
    });
  });
  return entries;
}

/* ============================== Commands ============================== */

/**
 * Wrap a legacy command. The action is deferred so a closed palette never runs
 * a handler on a detached node, and a thrown error cannot break the render.
 * @param {LegacyCommand} command
 * @returns {PaletteEntry | null}
 */
function commandEntry(command) {
  const id = typeof command.id === 'number' ? String(command.id) : command.id;
  if (!id || typeof command.title !== 'string' || !command.title) return null;
  const category = typeof command.category === 'string' ? command.category : '';
  const action = typeof command.action === 'function' ? command.action : null;
  return {
    id,
    title: command.title,
    ...(category ? { subtitle: category, category } : {}),
    ...(typeof command.keywords === 'string' && command.keywords ? { keywords: command.keywords } : {}),
    ...(typeof command.shortcut === 'string' && command.shortcut ? { shortcut: command.shortcut } : {}),
    kind: 'command',
    group: 'command',
    action: () => fire(() => action?.()),
  };
}

/* ============================== Collect ============================== */

/**
 * Every entry the palette can show.
 *
 * @param {{ query?: string, commands?: LegacyCommand[], pinnedImageIds?: readonly string[] }} [options]
 * @returns {PaletteEntry[]}
 */
export function collectEntries(options = {}) {
  const query = typeof options.query === 'string' ? options.query : '';
  const commands = Array.isArray(options.commands) ? options.commands : [];
  const pinned = Array.isArray(options.pinnedImageIds) ? options.pinnedImageIds : [];
  /** @type {PaletteEntry[]} */
  const entries = [];
  for (const command of commands) {
    const entry = commandEntry(command);
    if (entry) entries.push(entry);
  }
  const w = pdb();
  if (w) {
    entries.push(...projectEntries());
    entries.push(...tagEntries());
  }
  entries.push(...settingsEntries());
  entries.push(...guideEntries());
  entries.push(...shortcutEntries());
  entries.push(...imageEntries(query, pinned));
  return entries;
}
