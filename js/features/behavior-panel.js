// @ts-check
/**
 * Behavior v2 — the "Behavior" block in the project settings (plan §S2).
 *
 * It answers three questions about the project open in the settings modal, and
 * nothing else: how much is labelled, whether the rules can be checked at all,
 * and what the calibration did.
 *
 * Contract with the rest of the app:
 *  * the block lives inside the shipped `#projectCalibrationGroup` and carries
 *    **no new id** (the shell's id count is pinned at 537) and no new
 *    `data-action` (the inventory is pinned at 153). The three shipped buttons
 *    keep their shipped actions; `js/main.js` keeps `window.runCalibration`,
 *    `window.resetCalibration` and `window.showBehaviorThresholds` as thin
 *    wrappers that resolve the project and call this module. The new
 *    "Check labelling" button carries `data-behavior-action="review"` and is
 *    bound here — no shell-contract counter moves;
 *  * it fetches `GET /behavior/summary` and `GET /behavior/thresholds` for the
 *    project it is mounted with, so bug 4 (calibrating "the current project"
 *    instead of the one the settings modal edits) cannot recur: the id comes
 *    from the caller, never from a module-local;
 *  * `saved: false` is a **warning**, never a success: the result line and the
 *    calibration line paint `--warning` and say in words that nothing was
 *    saved. The block is static — no transition, nothing for
 *    `prefers-reduced-motion` to disable;
 *  * it publishes no global, adds no `window.*` and imports no `main.js`.
 */

import { createModal } from '../components/modal.js';
import { formatNumber, plural } from '../i18n-format.js';
import { createBehaviorReview, REVIEW_HOOK } from './behavior-review.js';

/** The shipped settings group that holds the block. */
export const PANEL_GROUP_ID = 'projectCalibrationGroup';
/** Hook classes for the parts the module writes into. */
export const PANEL_COUNTS = '[data-behavior-part="counts"]';
export const PANEL_WEAK = '[data-behavior-part="weak"]';
export const PANEL_STATUS = '[data-behavior-part="status"]';
/** Dialog id assigned at runtime; never written into `index.html`. */
export const THRESHOLDS_DIALOG_ID = 'behaviorThresholdsModal';
/** Custom event `i18n.js::setLang` fires; generated text must follow it. */
export const LANG_EVENT = 'pdb-lang-change';

/**
 * @typedef {(key: string, params?: Record<string, string | number>) => string} Translate
 * @typedef {(url: string, opts?: { method?: string }) => Promise<any>} ApiCall
 */

/**
 * Everything the block needs from `js/main.js`; nothing is read from a global.
 *
 * @typedef {Object} PanelDeps
 * @property {Translate} t
 * @property {ApiCall} api
 * @property {(message: string) => void} setStatus
 * @property {(message: string) => void} setError
 * @property {(message: string) => void} setSuccess
 * @property {(title: string, text: string) => Promise<boolean>} confirm
 * @property {() => number | null} getProjectId
 * @property {(id: string) => void} openModal
 * @property {(id: string) => void} closeModal
 * @property {(imageId: number) => unknown} openImage
 */

/**
 * @typedef {Object} PanelHandle
 * @property {(projectId: number | null | undefined) => Promise<void>} mount
 * @property {(projectId?: number | null) => Promise<void>} calibrate
 * @property {(projectId?: number | null) => Promise<void>} reset
 * @property {(projectId?: number | null) => Promise<void>} showThresholds
 */

/**
 * `behavior.thresholds.effective` key -> label and unit family. The order inside
 * a group is the reading order of the rule, not the object order of the API.
 *
 * `unit` is a plural prefix (`behavior.thresholds.units.torso`): the value of a
 * threshold is 1 for `head_down`/`active_speed` at the defaults, so the unit is
 * resolved with `Intl.PluralRules` instead of being a fixed plural.
 *
 * @type {Readonly<Record<string, { label: string, unit: string }>>}
 */
const THRESHOLD_FIELDS = {
  head_down: { label: 'behavior.thresholds.headDown', unit: 'behavior.thresholds.units.torso' },
  lie_hoof: { label: 'behavior.thresholds.lieHoof', unit: 'behavior.thresholds.units.torso' },
  lie_extent: { label: 'behavior.thresholds.lieExtent', unit: 'behavior.thresholds.units.torso' },
  walk_speed: { label: 'behavior.thresholds.walkSpeed', unit: 'behavior.thresholds.units.torsoPerSec' },
  active_speed: { label: 'behavior.thresholds.activeSpeed', unit: 'behavior.thresholds.units.torsoPerSec' },
  active_displacement: {
    label: 'behavior.thresholds.activeDisplacement',
    unit: 'behavior.thresholds.units.torso',
  },
};

/** @type {ReadonlyArray<{ title: string, keys: ReadonlyArray<string> }>} */
const THRESHOLD_GROUPS = [
  { title: 'behavior.thresholds.pose', keys: ['head_down', 'lie_hoof', 'lie_extent'] },
  { title: 'behavior.thresholds.motion', keys: ['walk_speed', 'active_speed', 'active_displacement'] },
];

/** @type {Readonly<Record<string, string>>} */
const BEHAVIOR_KEYS = {
  stand: 'behavior.stand',
  eat: 'behavior.eat',
  walk: 'behavior.walk',
  lie: 'behavior.lie',
  drink: 'behavior.drink',
  active: 'behavior.active',
};

/**
 * @param {unknown} value
 * @returns {number}
 */
function toCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * @param {unknown} value
 * @returns {Record<string, number>}
 */
function toCounts(value) {
  /** @type {Record<string, number>} */
  const out = {};
  if (!value || typeof value !== 'object') return out;
  for (const [key, count] of Object.entries(/** @type {Record<string, unknown>} */ (value))) {
    const n = toCount(count);
    if (n > 0) out[key] = n;
  }
  return out;
}

/**
 * @param {Translate} t
 * @param {string} name
 * @returns {string}
 */
function behaviorLabel(t, name) {
  const key = BEHAVIOR_KEYS[name];
  return key ? t(key) : name;
}

/**
 * The block. One instance per page; `mount` is idempotent per project.
 *
 * @param {PanelDeps} deps
 * @returns {PanelHandle}
 */
export function createBehaviorPanel(deps) {
  const review = createBehaviorReview({
    t: deps.t,
    api: deps.api,
    openModal: deps.openModal,
    closeModal: deps.closeModal,
    openImage: deps.openImage,
  });

  /** The project the block currently shows; `null` until mounted. */
  let current = /** @type {number | null} */ (null);
  let mountToken = 0;
  /** @type {ReturnType<typeof createModal> | null} */
  let thresholdsShell = null;
  /** @type {HTMLElement | null} */
  let thresholdsHost = null;
  /** The payload the open thresholds dialog shows; re-rendered on a locale switch. */
  /** @type {any} */
  let lastThresholds = null;

  /** @returns {HTMLElement | null} */
  function group() {
    return document.getElementById(PANEL_GROUP_ID);
  }

  /**
   * An explicit id wins; the injected resolver is the fallback so the command
   * palette (which calls the wrapper with no argument) still calibrates the
   * active project.
   * @param {number | null | undefined} projectId
   * @returns {number | null}
   */
  function resolve(projectId) {
    const explicit = Number(projectId);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    const fallback = Number(deps.getProjectId());
    return Number.isFinite(fallback) && fallback > 0 ? fallback : null;
  }

  /** @returns {void} */
  function pickProject() {
    deps.setStatus(deps.t('toast.pickProject'));
  }

  /**
   * @param {string} message
   * @param {'error' | 'warning' | 'success' | null} [state]
   * @returns {void}
   */
  function setPanelStatus(message, state = null) {
    const el = group();
    if (!el) return;
    const status = el.querySelector(PANEL_STATUS);
    if (!status) return;
    status.textContent = message;
    status.className = state ? `c-behavior__status is-${state}` : 'c-behavior__status';
    status.setAttribute('role', state === 'error' ? 'alert' : 'status');
    status.setAttribute('aria-live', state === 'error' ? 'assertive' : 'polite');
  }

  /**
   * The counts are separate flex children and the spacing between them is the
   * whole separator: the strip is a fixed-width column, so a `·` glyph would be
   * the first thing on the wrapped line (or the last on the previous one) at
   * every width. A line break is plain whitespace now.
   * @param {HTMLElement} container
   * @param {ReadonlyArray<HTMLElement>} parts
   * @returns {void}
   */
  function fillParts(container, parts) {
    for (const item of parts) container.appendChild(item);
  }

  /**
   * One label+number chunk. A weak class is also flagged with a small `(!)` so
   * the state is never carried by colour alone; the sentence below the line
   * says it in words.
   * @param {string} text
   * @param {boolean} weak
   * @returns {HTMLSpanElement}
   */
  function part(text, weak) {
    const span = document.createElement('span');
    span.className = weak ? 'c-behavior__count is-warning' : 'c-behavior__count';
    span.textContent = text;
    if (weak) {
      const flag = document.createElement('span');
      flag.className = 'c-behavior__flag';
      flag.setAttribute('aria-hidden', 'true');
      flag.textContent = ' (!)';
      span.appendChild(flag);
    }
    return span;
  }

  /**
   * Counts line + weak-class line. The classes are sorted by count, so the
   * smallest class (the one that cannot train ML) is not buried.
   * @param {any} summary
   * @returns {void}
   */
  function renderSummary(summary) {
    const el = group();
    if (!el) return;
    const countsHost = /** @type {HTMLElement | null} */ (el.querySelector(PANEL_COUNTS));
    const weakHost = /** @type {HTMLElement | null} */ (el.querySelector(PANEL_WEAK));
    const labeled = toCount(summary && summary.labeled);
    const perClass = toCounts(summary && summary.per_class);
    const weak = toCounts(summary && summary.weak_classes);
    const minPerClass = toCount(summary && summary.min_per_class);

    if (countsHost) {
      countsHost.replaceChildren();
      if (labeled === 0) {
        countsHost.textContent = deps.t('behavior.panel.empty');
      } else {
        const parts = [
          part(deps.t('behavior.panel.counts', { n: formatNumber(labeled, { maximumFractionDigits: 0 }) }), false),
          part(deps.t('behavior.panel.manual', {
            n: formatNumber(toCount(summary && summary.manual), { maximumFractionDigits: 0 }),
          }), false),
          part(deps.t('behavior.panel.withoutSource', {
            n: formatNumber(toCount(summary && summary.without_source), { maximumFractionDigits: 0 }),
          }), false),
        ];
        const ordered = Object.keys(perClass)
          .sort((a, b) => (perClass[b] || 0) - (perClass[a] || 0) || a.localeCompare(b));
        for (const cls of ordered) {
          const name = behaviorLabel(deps.t, cls);
          const n = formatNumber(perClass[cls] || 0, { maximumFractionDigits: 0 });
          parts.push(part(deps.t('behavior.panel.perClass', { cls: name, n }), cls in weak));
        }
        fillParts(countsHost, parts);
      }
    }

    if (weakHost) {
      weakHost.replaceChildren();
      weakHost.hidden = Object.keys(weak).length === 0 || labeled === 0;
      if (!weakHost.hidden) {
        const items = Object.keys(weak)
          .sort((a, b) => (weak[a] || 0) - (weak[b] || 0) || a.localeCompare(b))
          .map((cls) => deps.t('behavior.panel.weakClass', {
            cls: behaviorLabel(deps.t, cls),
            n: formatNumber(weak[cls] || 0, { maximumFractionDigits: 0 }),
          }));
        const sentence = deps.t('behavior.panel.minForMl', {
          min: formatNumber(minPerClass, { maximumFractionDigits: 0 }),
        });
        weakHost.textContent = [items.join(', '), sentence].join(' \u00b7 ');
      }
    }
  }

  /**
   * The calibration state line shown when the block opens: whether the stored
   * thresholds are calibrated and whether the labels moved since.
   * @param {any} thresholds
   * @returns {void}
   */
  function renderState(thresholds) {
    const source = thresholds && thresholds.source;
    if (source !== 'calibrated') {
      setPanelStatus('', null);
      return;
    }
    const stale = !!(thresholds && thresholds.stale);
    const line = [deps.t('behavior.calibrate.result')];
    if (stale) line.push(deps.t('behavior.calibrate.stale'));
    setPanelStatus(line.join(' \u00b7 '), stale ? 'warning' : null);
  }

  /**
   * @param {number} id
   * @returns {Promise<any>}
   */
  async function loadSummary(id) {
    return deps.api(`/api/projects/${id}/behavior/summary`);
  }

  /**
   * Re-read the counts after an operation without touching the result line the
   * operation just wrote.
   * @param {number} id
   * @returns {Promise<void>}
   */
  async function refreshCounts(id) {
    try {
      renderSummary(await loadSummary(id));
    } catch (e) {
      // The operation's own result line stays; a stale count is not an error.
    }
  }

  /**
   * Load the project the settings modal edits and render the block.
   * @param {number | null | undefined} projectId
   * @returns {Promise<void>}
   */
  async function mount(projectId) {
    const id = resolve(projectId);
    const el = group();
    if (!id || !el) return;
    current = id;
    const token = ++mountToken;
    const countsHost = el.querySelector(PANEL_COUNTS);
    if (countsHost) countsHost.textContent = deps.t('common.loading');
    /** @type {any} */
    let summary = null;
    /** @type {any} */
    let thresholds = null;
    try {
      [summary, thresholds] = await Promise.all([
        loadSummary(id),
        deps.api(`/api/projects/${id}/behavior/thresholds`),
      ]);
    } catch (e) {
      if (token !== mountToken) return;
      if (countsHost) countsHost.textContent = '';
      setPanelStatus(deps.t('behavior.panel.loadError'), 'error');
      return;
    }
    if (token !== mountToken) return;
    renderSummary(summary);
    renderState(thresholds);
  }

  /**
   * Calibrate the project the settings modal edits. `saved: false` is a
   * warning: nothing was written and the line says so.
   * @param {number | null} [projectId]
   * @returns {Promise<void>}
   */
  async function calibrate(projectId) {
    const id = resolve(projectId);
    if (!id) {
      pickProject();
      return;
    }
    deps.setStatus(deps.t('msg_f2f720'));
    setPanelStatus(deps.t('behavior.calibrate.running'), null);
    /** @type {any} */
    let result = null;
    try {
      result = await deps.api(`/api/projects/${id}/behavior/calibrate`, { method: 'POST' });
    } catch (e) {
      const message = deps.t('behavior.calibrate.failed');
      deps.setError(message);
      setPanelStatus(message, 'error');
      return;
    }
    if (result && typeof result.key === 'string' && result.error) {
      const message = deps.t(result.key, {
        min: formatNumber(toCount(result.min_required), { maximumFractionDigits: 0 }),
      });
      deps.setError(message);
      setPanelStatus(message, 'error');
      return;
    }
    const acc = formatNumber(Number(result && result.accuracy) || 0,
      { style: 'percent', maximumFractionDigits: 1 });
    const base = formatNumber(Number(result && result.baseline_accuracy) || 0,
      { style: 'percent', maximumFractionDigits: 1 });
    if (result && result.saved === true) {
      const message = deps.t('behavior.calibrate.saved', { acc, base });
      deps.setSuccess(message);
      setPanelStatus(message, 'success');
    } else {
      const message = deps.t('behavior.calibrate.noGain', { acc, base });
      deps.setStatus(message);
      setPanelStatus(message, 'warning');
    }
    await refreshCounts(id);
  }

  /**
   * Reset to the defaults, after the shipped confirmation.
   * @param {number | null} [projectId]
   * @returns {Promise<void>}
   */
  async function reset(projectId) {
    const id = resolve(projectId);
    if (!id) {
      pickProject();
      return;
    }
    const ok = await deps.confirm(
      deps.t('confirm.calibrationReset.title'),
      deps.t('confirm.calibrationReset.text'),
    );
    if (!ok) return;
    try {
      await deps.api(`/api/projects/${id}/behavior/calibrate`, { method: 'DELETE' });
    } catch (e) {
      const message = deps.t('behavior.reset.failed');
      deps.setError(message);
      setPanelStatus(message, 'error');
      return;
    }
    const message = deps.t('behavior.reset.done');
    deps.setSuccess(message);
    setPanelStatus(message, 'success');
    await refreshCounts(id);
  }

  /**
   * Build the module-owned thresholds dialog once.
   * @returns {void}
   */
  function ensureThresholdsDialog() {
    if (thresholdsShell && thresholdsHost) return;
    thresholdsHost = document.createElement('div');
    thresholdsHost.className = 'c-behavior__thr';
    const footer = document.createElement('div');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost btn-sm';
    closeBtn.setAttribute('data-i18n', 'common.close');
    closeBtn.textContent = deps.t('common.close');
    closeBtn.addEventListener('click', () => deps.closeModal(THRESHOLDS_DIALOG_ID));
    footer.appendChild(closeBtn);
    thresholdsShell = createModal(
      {
        id: THRESHOLDS_DIALOG_ID,
        size: 'md',
        titleKey: 'behavior.thresholds.title',
        content: thresholdsHost,
        footer,
        trapOwnedExternally: true,
        onDismiss: () => deps.closeModal(THRESHOLDS_DIALOG_ID),
      },
      { t: deps.t },
    );
    thresholdsShell.root.id = THRESHOLDS_DIALOG_ID;
    thresholdsShell.root.hidden = false;
    thresholdsShell.root.classList.add('is-legacy-stack');
    document.body.appendChild(thresholdsShell.root);
    thresholdsShell.root.addEventListener('mousedown', (event) => {
      if (event.target === thresholdsShell?.root) deps.closeModal(THRESHOLDS_DIALOG_ID);
    });
  }

  /**
   * @param {string} label
   * @param {string} value
   * @param {string} unitKey plural family for the unit
   * @param {number} amount the raw number the unit describes
   * @returns {HTMLElement}
   */
  function thresholdRow(label, value, unitKey, amount) {
    const row = document.createElement('div');
    row.className = 'c-behavior__thr-row';
    const name = document.createElement('span');
    name.className = 'c-behavior__thr-label';
    name.textContent = label;
    const numeric = document.createElement('span');
    numeric.className = 'c-behavior__thr-value';
    numeric.textContent = value;
    const suffix = document.createElement('span');
    suffix.className = 'c-behavior__thr-unit';
    suffix.textContent = '\u00a0' + plural(unitKey, amount);
    numeric.appendChild(suffix);
    row.appendChild(name);
    row.appendChild(numeric);
    return row;
  }

  /**
   * Live values only: every number here is one the rules read. `drink` is
   * listed as excluded in words, never as a threshold.
   * @param {any} payload
   * @returns {void}
   */
  function renderThresholds(payload) {
    if (!thresholdsHost) return;
    lastThresholds = payload;
    thresholdsHost.replaceChildren();
    const effective = payload && payload.effective && typeof payload.effective === 'object'
      ? /** @type {Record<string, unknown>} */ (payload.effective)
      : {};

    for (const groupDef of THRESHOLD_GROUPS) {
      const section = document.createElement('section');
      section.className = 'c-behavior__thr-group';
      const title = document.createElement('h3');
      title.className = 'c-behavior__thr-title';
      title.textContent = deps.t(groupDef.title);
      section.appendChild(title);
      for (const key of groupDef.keys) {
        const field = THRESHOLD_FIELDS[key];
        if (!field) continue;
        const raw = Number(effective[key]);
        const value = Number.isFinite(raw)
          ? formatNumber(raw, { maximumFractionDigits: 2 })
          : '\u2014';
        section.appendChild(thresholdRow(deps.t(field.label), value, field.unit,
          Number.isFinite(raw) ? raw : 0));
      }
      thresholdsHost.appendChild(section);
    }

    const meta = document.createElement('p');
    meta.className = 'c-behavior__thr-meta';
    const source = payload && typeof payload.source === 'string' ? payload.source : 'default';
    meta.textContent = [
      deps.t('behavior.thresholds.source', {
        source: deps.t(`behavior.thresholds.source.${source}`),
      }),
      deps.t('behavior.thresholds.engine', {
        engine: deps.t(`behavior.thresholds.engine.${payload && payload.engine ? payload.engine : 'rules'}`),
      }),
    ].join(' \u00b7 ');
    thresholdsHost.appendChild(meta);

    if (payload && payload.stale) {
      const stale = document.createElement('p');
      stale.className = 'c-behavior__thr-stale is-warning';
      stale.setAttribute('role', 'status');
      stale.textContent = deps.t('behavior.thresholds.stale');
      thresholdsHost.appendChild(stale);
    }

    const excluded = Array.isArray(payload && payload.excluded_classes) ? payload.excluded_classes : [];
    const title = document.createElement('h3');
    title.className = 'c-behavior__thr-title';
    title.textContent = deps.t('behavior.thresholds.excluded');
    const list = document.createElement('ul');
    list.className = 'c-behavior__thr-excluded';
    for (const cls of excluded) {
      const item = document.createElement('li');
      item.textContent = cls === 'drink'
        ? deps.t('behavior.drink.excluded')
        : deps.t('behavior.thresholds.excludedClass', { cls: behaviorLabel(deps.t, String(cls)) });
      list.appendChild(item);
    }
    thresholdsHost.appendChild(title);
    thresholdsHost.appendChild(list);
  }

  /**
   * Show the thresholds the rules read **now**.
   * @param {number | null} [projectId]
   * @returns {Promise<void>}
   */
  async function showThresholds(projectId) {
    const id = resolve(projectId);
    if (!id) {
      pickProject();
      return;
    }
    /** @type {any} */
    let payload = null;
    try {
      payload = await deps.api(`/api/projects/${id}/behavior/thresholds`);
    } catch (e) {
      const message = deps.t('behavior.thresholds.failed');
      deps.setError(message);
      setPanelStatus(message, 'error');
      return;
    }
    ensureThresholdsDialog();
    renderThresholds(payload);
    deps.openModal(THRESHOLDS_DIALOG_ID);
  }

  /**
   * The only control the shell contract does not wire for us. Bound once, on
   * the static markup; the project comes from the injected resolver so the
   * button always targets the project the settings modal edits.
   * @returns {void}
   */
  function bindReview() {
    const button = document.querySelector(REVIEW_HOOK);
    if (!button) return;
    button.addEventListener('click', () => {
      void review.open(current || deps.getProjectId());
    });
  }

  bindReview();

  if (typeof window !== 'undefined') {
    // A live locale switch re-reads the block: a result line written in the old
    // language is replaced by the current state instead of staying stale.
    window.addEventListener(LANG_EVENT, () => {
      // An open thresholds dialog re-renders its body in the new language, the
      // way the review dialog does: `applyI18nToDOM` has already retitled the
      // shell, so leaving the rows in the old language is the only stale half.
      if (lastThresholds && thresholdsShell && thresholdsShell.root.classList.contains('open')) {
        renderThresholds(lastThresholds);
      }
      if (current) void mount(current);
    });
  }

  return { mount, calibrate, reset, showThresholds };
}

/**
 * Configure the block once from `js/main.js` and return its handle. The three
 * shipped `window.*` wrappers call the returned operations with the resolved
 * project id.
 *
 * @param {PanelDeps} deps
 * @returns {PanelHandle}
 */
export function configureBehaviorPanel(deps) {
  return createBehaviorPanel(deps);
}
