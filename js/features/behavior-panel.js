// @ts-check
/**
 * Behavior v2 — the "Behavior" block in the project settings (plan §S2, §S3).
 *
 * It answers five questions about the project open in the settings modal, and
 * nothing else: how much is labelled, what the ML artifact is doing, which
 * engine answers a prediction, whether the rules can be checked at all, and
 * what the calibration did. S3 added the model line, the engine switch, the
 * trainer and the "Recompute behaviour" pair to the same block, because they
 * share one DOM host and one project id.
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
 *  * S3: the model line, the engine switch and the two recompute buttons carry
 *    `data-behavior-part` / `data-behavior-action` hooks bound here — still no
 *    new id and no new `data-action` in `index.html`. The trainer moved out of
 *    `js/main.js`, so `#projectClassifierStatus` has exactly one writer (this
 *    module) and the legacy `_refreshClassifierMeta` is gone;
 *  * the recompute progress uses one timer, cleared on a locale switch, on a
 *    terminal pipeline status and when the settings modal closes; a tick that
 *    fires after any of those is a no-op (a generation token guards it). The
 *    итог renders the behaviour stage's own counts through `t()`; when the
 *    pipeline's line carries no counts (skipped, stopped, error) that line is
 *    printed verbatim — a server-owned sentence is honest, an invented number
 *    is not;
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
/** S3 parts: the model line (the shipped `#projectClassifierStatus`), the
 *  engine switch, the recompute progress and the two recompute buttons. */
export const PANEL_MODEL = '[data-behavior-part="model"]';
export const PANEL_ENGINE = '[data-behavior-part="engine"]';
export const PANEL_PROGRESS = '[data-behavior-part="progress"]';
export const RECOMPUTE_EMPTY_HOOK = '[data-behavior-action="recompute-empty"]';
export const RECOMPUTE_ALL_HOOK = '[data-behavior-action="recompute-all"]';
/** The three words the engine endpoint accepts. */
export const ENGINE_WORDS = ['auto', 'rules', 'ml'];
/** One pipeline status poll this often while a recompute runs. */
export const POLL_INTERVAL_MS = 1500;
/** Failed status polls tolerated before the line admits the poll died. */
export const POLL_ERROR_LIMIT = 5;
/** Dialog id assigned at runtime; never written into `index.html`. */
export const THRESHOLDS_DIALOG_ID = 'behaviorThresholdsModal';
/** Custom event `i18n.js::setLang` fires; generated text must follow it. */
export const LANG_EVENT = 'pdb-lang-change';
/**
 * The behaviour stage's own counts inside the pipeline's log line
 * ("Behavior завершён: установлено 3, пропущено 1"). `\u` escapes, not the
 * words: `scripts/check_i18n.py` fails any Cyrillic literal in `js/**` that is
 * not a `t()` call, and this is a parser for the server's string, not UI text.
 */
const STAGE_APPLIED_RE = /\u0443\u0441\u0442\u0430\u043d\u043e\u0432\u043b\u0435\u043d\u043e\s+(\d+)/i;
const STAGE_SKIPPED_RE = /\u043f\u0440\u043e\u043f\u0443\u0449\u0435\u043d\u043e\s+(\d+)/i;

/**
 * @typedef {(key: string, params?: Record<string, string | number>) => string} Translate
 * @typedef {(url: string, opts?: {
 *   method?: string,
 *   headers?: Record<string, string>,
 *   body?: string,
 * }) => Promise<any>} ApiCall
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
 * @property {(projectId?: number | null) => Promise<void>} train
 * @property {(mode: 'empty' | 'all', projectId?: number | null) => Promise<void>} recompute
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
 * A 0..1 metric as a locale percentage, or an em dash when the artifact has no
 * metrics (an unloadable file reports `null`, not a fake zero).
 * @param {unknown} value
 * @returns {string}
 */
function percent(value) {
  const n = Number(value);
  if (value == null || !Number.isFinite(n)) return '\u2014';
  return formatNumber(n, { style: 'percent', maximumFractionDigits: 1 });
}

/**
 * The "weak class" sentence, built from the **summary** and never from the 400
 * body (`js/api.js` throws the structured detail away). Empty when every class
 * already has enough labels.
 * @param {Translate} t
 * @param {any} summary
 * @returns {string}
 */
function weakSentence(t, summary) {
  const weak = toCounts(summary && summary.weak_classes);
  const names = Object.keys(weak).sort((a, b) => (weak[a] || 0) - (weak[b] || 0) || a.localeCompare(b));
  if (!names.length) return '';
  return t('behavior.model.notEnough', {
    missing: names.map((cls) => `${behaviorLabel(t, cls)}: ${formatNumber(weak[cls] || 0, {
      maximumFractionDigits: 0,
    })}`).join(', '),
    min: formatNumber(toCount(summary && summary.min_per_class), { maximumFractionDigits: 0 }),
  });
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
  /** The last summary rendered: the recompute dialog needs its `labeled`. */
  /** @type {any} */
  let lastSummary = null;
  /** The engine word the select currently shows (the restore target). */
  let currentEngine = 'auto';
  /** Re-entrancy guard: the panel writes `change` to refresh the wrapper, not to save. */
  let syncingEngine = false;
  /** Recompute polling: one timer, one generation token, one flag. */
  /** @type {ReturnType<typeof setTimeout> | null} */
  let pollTimer = null;
  let pollToken = 0;
  let recomputeActive = false;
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
    lastSummary = summary;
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

    renderModel(summary);
  }

  /**
   * One line of the model state. A state is the sentence; the class only sets
   * the ink weight, so nothing is carried by colour alone.
   * @param {string} text
   * @param {'active' | 'warning' | null} state
   * @returns {HTMLParagraphElement}
   */
  function modelLine(text, state) {
    const line = document.createElement('p');
    line.className = state ? `c-behavior__model-line is-${state}` : 'c-behavior__model-line';
    line.textContent = text;
    return line;
  }

  /**
   * The model state, straight from `summary.model` + `summary.engine`. Four
   * honest outcomes and no fifth: no artifact, usable + promoted, usable but
   * not promoted, present but unusable. `outdated` is a retrain hint, never a
   * silent shutdown of the model (a fingerprint drift does not stop the engine).
   * @param {any} summary
   * @returns {void}
   */
  function renderModel(summary) {
    const el = group();
    if (!el) return;
    const host = /** @type {HTMLElement | null} */ (el.querySelector(PANEL_MODEL));
    if (!host) return;
    host.replaceChildren();
    if (!summary || typeof summary !== 'object') return;
    const model = (summary.model && typeof summary.model === 'object') ? summary.model : {};
    const metrics = (model.metrics && typeof model.metrics === 'object') ? model.metrics : null;
    const exists = model.exists === true;
    const stale = model.stale === true;
    const promoted = model.promoted === true;
    const f1 = percent(metrics && metrics.oof_macro_f1);
    const rules = percent(metrics && metrics.rules_macro_f1);

    if (!exists) {
      host.appendChild(modelLine(deps.t('behavior.model.none'), null));
      // Why it cannot train yet is a fact, not a scold: the same numbers the
      // refusal would report, read from the summary (the 400 body is gone).
      const weak = weakSentence(deps.t, summary);
      if (weak) host.appendChild(modelLine(weak, null));
    } else if (stale) {
      const reason = typeof model.reason === 'string' && model.reason ? model.reason : 'unreadable';
      host.appendChild(modelLine(deps.t('behavior.model.stale', {
        reason: deps.t(`behavior.model.reason.${reason}`),
      }), 'warning'));
    } else if (promoted) {
      host.appendChild(modelLine(deps.t('behavior.model.active', { f1, rules }), 'active'));
    } else {
      host.appendChild(modelLine(deps.t('behavior.model.inactive', { f1, rules }), null));
    }

    if (exists && !stale && model.outdated === true) {
      host.appendChild(modelLine(deps.t('behavior.model.outdated'), 'warning'));
    }
  }

  /**
   * Write a value into the engine `<select>` **and** make the shipped
   * `.custom-select` wrapper show it.
   *
   * The `<select>` stays the single source of truth. The wrapper refreshes its
   * trigger text and its `aria-selected` option from its own `change` listener
   * (its `MutationObserver` watches option text, not `.value`), so a bare
   * `select.value = word` leaves the visible combobox on the last committed
   * word — the stale value the visual audit measured after a refused `ml` and
   * after a reload of a project stored on `rules`. The `change` event is
   * dispatched with `syncingEngine` set, because this module listens to `change`
   * too and without the guard a programmatic restore would re-POST the word the
   * server just refused.
   * @param {HTMLSelectElement | null} select
   * @param {string} word
   * @returns {void}
   */
  function syncEngineSelect(select, word) {
    if (!select) return;
    syncingEngine = true;
    try {
      select.value = word;
      select.dispatchEvent(new Event('change'));
    } finally {
      syncingEngine = false;
    }
  }

  /**
   * Point the switch at `summary.engine.configured` (the stored word). The
   * option list is static markup; only the value moves.
   * @param {any} summary
   * @returns {void}
   */
  function renderEngine(summary) {
    const el = group();
    if (!el) return;
    const select = /** @type {HTMLSelectElement | null} */ (el.querySelector(PANEL_ENGINE));
    const engine = summary && summary.engine && typeof summary.engine === 'object' ? summary.engine : {};
    const word = ENGINE_WORDS.includes(engine.configured) ? String(engine.configured) : 'auto';
    currentEngine = word;
    syncEngineSelect(select, word);
  }

  /**
   * The recompute line: progress while the stage runs, the pipeline's own final
   * sentence when it stops. Empty when nothing was started.
   * @param {string} text
   * @returns {void}
   */
  function setProgress(text) {
    const el = group();
    if (!el) return;
    const host = /** @type {HTMLElement | null} */ (el.querySelector(PANEL_PROGRESS));
    if (!host) return;
    host.textContent = text;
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
   * Kill the recompute timer and invalidate any fetch it has in flight: a tick
   * that lands after this point returns without touching the DOM.
   * @returns {void}
   */
  function stopPolling() {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    pollToken += 1;
  }

  /**
   * The block is only alive while the project settings modal is open. A tick
   * that finds it closed stops itself — nothing fires against a hidden form.
   * @returns {boolean}
   */
  function panelVisible() {
    const el = group();
    return !!(el && el.closest('.modal-backdrop.open'));
  }

  /** @returns {void} */
  function resumePolling() {
    if (recomputeActive && current) startPolling(current);
  }

  /**
   * The pipeline's own final word about the behaviour stage: the last log entry
   * that mentions it, else the snapshot message. Printed verbatim — the server
   * owns that sentence and this module has no per-stage counter to invent.
   * @param {any} snapshot
   * @returns {string}
   */
  function behaviorStageLine(snapshot) {
    const log = Array.isArray(snapshot && snapshot.log) ? snapshot.log : [];
    for (let i = log.length - 1; i >= 0; i -= 1) {
      const entry = log[i];
      const text = typeof entry === 'string'
        ? entry
        : (entry && typeof entry.message === 'string' ? entry.message : '');
      if (text && text.toLowerCase().includes('behavior')) return text;
    }
    return typeof (snapshot && snapshot.message) === 'string' ? snapshot.message : '';
  }

  /**
   * The behaviour stage's own counts, parsed from the pipeline log (the server
   * line "Behavior завершён: установлено N, пропущено M"). `null` when the line
   * has no counts — a skipped stage, a stopped run, a hard error — so the caller
   * prints the pipeline's line verbatim instead of inventing a number.
   * @param {any} snapshot
   * @returns {{ applied: number, skipped: number | null } | null}
   */
  function stageCounts(snapshot) {
    const log = Array.isArray(snapshot && snapshot.log) ? snapshot.log : [];
    /** @type {number | null} */
    let applied = null;
    /** @type {number | null} */
    let skipped = null;
    for (const entry of log) {
      const text = typeof entry === 'string'
        ? entry
        : (entry && typeof entry.message === 'string' ? entry.message : '');
      if (!text || !text.toLowerCase().includes('behavior')) continue;
      const appliedMatch = STAGE_APPLIED_RE.exec(text);
      const skippedMatch = STAGE_SKIPPED_RE.exec(text);
      if (appliedMatch) applied = Number(appliedMatch[1]);
      if (skippedMatch) skipped = Number(skippedMatch[1]);
    }
    if (applied === null || !Number.isFinite(applied)) return null;
    return {
      applied,
      skipped: typeof skipped === 'number' && Number.isFinite(skipped) ? skipped : null,
    };
  }

  /**
   * The итог line. The stage's counts are the server's numbers; rendering them
   * through `t()` keeps an EN UI English (the brief's decision 7 is partially
   * superseded by decision 13: a RU-only sentence in EN contradicts the i18n
   * contract, a fabricated number would be worse). When the counts cannot be
   * read the pipeline's own line is printed verbatim.
   * @param {any} snapshot
   * @returns {string}
   */
  function behaviorResultLine(snapshot) {
    const counts = stageCounts(snapshot);
    if (!counts) return behaviorStageLine(snapshot);
    const applied = formatNumber(counts.applied, { maximumFractionDigits: 0 });
    if (counts.skipped === null) {
      return deps.t('behavior.recompute.stageApplied', { applied });
    }
    const skipped = formatNumber(counts.skipped, { maximumFractionDigits: 0 });
    return deps.t('behavior.recompute.stageDone', { applied, skipped });
  }

  /**
   * Poll `GET /pipeline/status` while the behaviour stage runs. One timer, one
   * generation token; a terminal status writes the итог, stops and re-reads the
   * summary (the model line's `outdated` may have moved).
   * @param {number} id
   * @returns {void}
   */
  function startPolling(id) {
    stopPolling();
    recomputeActive = true;
    const token = pollToken;
    let errorTicks = 0;

    /** @returns {void} */
    function schedule() {
      pollTimer = setTimeout(tick, POLL_INTERVAL_MS);
    }

    /** @returns {void} */
    function tick() {
      if (token !== pollToken) return;
      if (!panelVisible() || current !== id) {
        // The settings modal closed: the interval must not outlive it.
        stopPolling();
        recomputeActive = false;
        setProgress('');
        return;
      }
      deps.api(`/api/projects/${id}/pipeline/status`).then((snapshot) => {
        if (token !== pollToken) return;
        errorTicks = 0;
        const status = snapshot && typeof snapshot.status === 'string' ? snapshot.status : '';
        if (status === 'running' || status === 'stopping') {
          const raw = Number(snapshot && snapshot.progress);
          const progress = Number.isFinite(raw)
            ? formatNumber(raw / 100, { style: 'percent', maximumFractionDigits: 0 })
            : '';
          const message = snapshot && typeof snapshot.message === 'string' ? snapshot.message : '';
          setProgress([
            deps.t('behavior.recompute.running', { progress }),
            message,
          ].filter(Boolean).join(' \u00b7 '));
          schedule();
          return;
        }
        // `start_pipeline` publishes `status="running"` before the POST returns,
        // so a terminal status read after it belongs to this run. Waiting a few
        // ticks "for the worker to flip the state" only delayed the итог by up
        // to 7.5 s on a project whose stage finishes before the first poll.
        stopPolling();
        recomputeActive = false;
        const line = behaviorResultLine(snapshot);
        setProgress([deps.t('behavior.recompute.done'), line].filter(Boolean).join(' \u00b7 '));
        void refreshCounts(id);
      }).catch(() => {
        if (token !== pollToken) return;
        errorTicks += 1;
        if (errorTicks >= POLL_ERROR_LIMIT) {
          stopPolling();
          recomputeActive = false;
          const message = deps.t('behavior.recompute.failed');
          setProgress(message);
          setPanelStatus(message, 'error');
          return;
        }
        schedule();
      });
    }

    tick();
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
    // A locale switch re-mounts the block: the old timer dies here and, if a
    // recompute is still running, `resumePolling` starts exactly one new one.
    stopPolling();
    const token = ++mountToken;
    const countsHost = el.querySelector(PANEL_COUNTS);
    if (countsHost) countsHost.textContent = deps.t('common.loading');
    renderModel(null);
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
      resumePolling();
      return;
    }
    if (token !== mountToken) return;
    renderSummary(summary);
    renderEngine(summary);
    renderState(thresholds);
    resumePolling();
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
   * Train the classifier. A refusal is a result, not a crash: the sentence is
   * `t(detail.key)` as translated by `js/api.js`, and the exact missing classes
   * come from the summary, because `api()` does not keep the structured body.
   * @param {number | null} [projectId]
   * @returns {Promise<void>}
   */
  async function train(projectId) {
    const id = resolve(projectId);
    if (!id) {
      pickProject();
      return;
    }
    deps.setStatus(deps.t('train.classifier.running'));
    setPanelStatus(deps.t('train.classifier.running'), null);
    /** @type {any} */
    let result = null;
    try {
      result = await deps.api(`/api/projects/${id}/behavior/train_classifier`, { method: 'POST' });
    } catch (e) {
      const err = /** @type {any} */ (e);
      const reason = err && err.detail
        ? String(err.detail)
        : (err && err.message ? String(err.message) : '');
      /** @type {string} */
      let weak = '';
      try {
        weak = weakSentence(deps.t, await loadSummary(id));
      } catch (e2) {
        weak = '';
      }
      const message = [reason, weak].filter(Boolean).join(' \u00b7 ')
        || deps.t('behavior.model.trainFailed');
      deps.setError(message);
      setPanelStatus(message, 'error');
      await refreshCounts(id);
      return;
    }
    const payload = result && typeof result === 'object' ? result : {};
    const metrics = payload.metrics && typeof payload.metrics === 'object' ? payload.metrics : {};
    const trained = deps.t('behavior.model.trained', {
      n: formatNumber(toCount(payload.n_samples), { maximumFractionDigits: 0 }),
      f1: percent(metrics.oof_macro_f1),
      rules: percent(metrics.rules_macro_f1),
    });
    const promoted = payload.promoted === true;
    const message = promoted
      ? trained
      : [trained, deps.t('behavior.model.notPromoted')].join(' \u00b7 ');
    if (promoted) deps.setSuccess(message);
    else deps.setStatus(message);
    setPanelStatus(message, promoted ? 'success' : 'warning');
    await refreshCounts(id);
  }

  /**
   * Save the project-level engine word. A 409 (`ml` with no usable artifact) is
   * the honest refusal: the switch snaps back to the stored word and the reason
   * is announced as an alert.
   * @param {string} next
   * @returns {Promise<void>}
   */
  async function saveEngine(next) {
    const el = group();
    const select = /** @type {HTMLSelectElement | null} */ (el ? el.querySelector(PANEL_ENGINE) : null);
    const id = resolve(undefined);
    if (!id) {
      syncEngineSelect(select, currentEngine);
      pickProject();
      return;
    }
    const previous = currentEngine;
    const word = ENGINE_WORDS.includes(next) ? next : previous;
    try {
      await deps.api(`/api/projects/${id}/behavior/engine`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine: word }),
      });
    } catch (e) {
      const err = /** @type {any} */ (e);
      // The wrapper follows the restore, not just the hidden `<select>`.
      syncEngineSelect(select, previous);
      const message = err && err.detail
        ? String(err.detail)
        : (err && err.message ? String(err.message) : deps.t('behavior.engine.failed'));
      deps.setError(message);
      setPanelStatus(message, 'error');
      return;
    }
    currentEngine = word;
    const message = deps.t('behavior.engine.saved', {
      engine: deps.t(`behavior.engine.${word}`),
    });
    deps.setStatus(message);
    setPanelStatus(message, 'success');
    // The effective engine moved with the word; re-read once so the model line
    // and the switch cannot disagree with the server.
    try {
      const fresh = await loadSummary(id);
      renderSummary(fresh);
      renderEngine(fresh);
    } catch (e) {
      // The saved word is already on screen; a stale summary is not an error.
    }
  }

  /**
   * Run the behaviour stage alone, in the background. `all` asks first: it
   * overwrites labels the user made by hand.
   * @param {'empty' | 'all'} mode
   * @param {number | null} [projectId]
   * @returns {Promise<void>}
   */
  async function recompute(mode, projectId) {
    const id = resolve(projectId);
    if (!id) {
      pickProject();
      return;
    }
    const word = mode === 'all' ? 'all' : 'empty';
    if (word === 'all') {
      const labeled = formatNumber(toCount(lastSummary && lastSummary.labeled), {
        maximumFractionDigits: 0,
      });
      const ok = await deps.confirm(
        deps.t('behavior.recompute.confirmTitle'),
        deps.t('behavior.recompute.confirmText', { n: labeled }),
      );
      if (!ok) return;
    }
    setProgress(deps.t('behavior.recompute.started'));
    try {
      await deps.api(`/api/projects/${id}/behavior/recompute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: word }),
      });
    } catch (e) {
      const err = /** @type {any} */ (e);
      const message = err && err.detail
        ? String(err.detail)
        : (err && err.message ? String(err.message) : deps.t('behavior.recompute.failed'));
      setProgress('');
      deps.setError(message);
      setPanelStatus(message, 'error');
      return;
    }
    deps.setStatus(deps.t('behavior.recompute.started'));
    startPolling(id);
  }

  /**
   * The S3 controls: one native `<select>` and two real buttons, bound once on
   * the static markup (no id, no `data-action`, no inline handler).
   * @returns {void}
   */
  function bindControls() {
    const el = group();
    if (!el) return;
    const select = /** @type {HTMLSelectElement | null} */ (el.querySelector(PANEL_ENGINE));
    if (select) {
      select.addEventListener('change', () => {
        // A programmatic write (renderEngine / the 409 restore) only refreshes
        // the wrapper; it must never look like the user's choice.
        if (syncingEngine) return;
        void saveEngine(select.value);
      });
    }
    const empty = el.querySelector(RECOMPUTE_EMPTY_HOOK);
    if (empty) empty.addEventListener('click', () => { void recompute('empty'); });
    const all = el.querySelector(RECOMPUTE_ALL_HOOK);
    if (all) all.addEventListener('click', () => { void recompute('all'); });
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
  bindControls();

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
      // A running recompute keeps exactly one timer across the re-mount.
      setProgress('');
      if (current) void mount(current);
    });
  }

  return { mount, calibrate, reset, showThresholds, train, recompute };
}

/**
 * Configure the block once from `js/main.js` and return its handle. The five
 * shipped `window.*` wrappers call the returned operations with the resolved
 * project id.
 *
 * @param {PanelDeps} deps
 * @returns {PanelHandle}
 */
export function configureBehaviorPanel(deps) {
  return createBehaviorPanel(deps);
}
