// @ts-check
/**
 * Behavior v2 — "Check labelling" (plan §S2).
 *
 * Lists the frames where the rules disagree with the human label, so a wrong
 * rule or a wrong label is visible instead of hiding inside a percentage. The
 * list is the *rules* engine answering one frame at a time (the same input
 * `behavior_audit` uses: no motion, because a single frame has no seconds), and
 * every row carries the numeric justification the backend already wrote
 * (`nose_drop=1.26 >= 1.00`), printed verbatim.
 *
 * Contract with the rest of the app:
 *  * the block is module-owned: no markup in `index.html` and no new `id` there
 *    (the shell's id count is pinned at 537). The dialog is built with
 *    `js/components/modal.js` and mounted into the **legacy** dialog stack of
 *    `js/ui.js` — one stack, one focus trap, one Escape owner (the same
 *    `mountLegacyDialog` contract W2b uses). `openModal` adds `.open`, pushes
 *    the id and calls `trapFocus`; `closeModal` closes it and returns focus to
 *    the element that was focused when it opened, which is the trigger inside
 *    the project settings modal;
 *  * the trigger button carries `data-behavior-action="review"` — no
 *    `data-action`, no id — so the frozen `data-action` inventory is untouched;
 *  * clicking a row opens that frame through the injected `openImage` and keeps
 *    focus in the list, so the reviewer can walk the rows without losing their
 *    place (the plan's "the focus returns to the modal");
 *  * it publishes no global and imports no `main.js`.
 */

import { createModal } from '../components/modal.js';
import { formatNumber } from '../i18n-format.js';

/** Trigger hook: the button the panel binds (no `data-action`, no id). */
export const REVIEW_HOOK = '[data-behavior-action="review"]';
/** Dialog id assigned at runtime; never written into `index.html`. */
export const REVIEW_DIALOG_ID = 'behaviorReviewModal';
/** Rows asked for in one call (the endpoint clamps 1..500, default 100). */
export const REVIEW_LIMIT = 100;
/** Columns in visual order; each maps to `behavior.review.columns.<key>`. */
export const REVIEW_COLUMNS = ['file', 'human', 'predicted', 'confidence', 'reason'];
/** The backend's marker for "drink can never be produced by the rules". */
export const NOT_PRODUCIBLE = 'drink_not_producible';
/** Custom event `i18n.js::setLang` fires; generated rows must follow it. */
export const LANG_EVENT = 'pdb-lang-change';

/**
 * @typedef {(key: string, params?: Record<string, string | number>) => string} Translate
 * @typedef {(url: string, opts?: { method?: string }) => Promise<any>} ApiCall
 */

/**
 * @typedef {Object} ReviewDeps
 * @property {Translate} t
 * @property {ApiCall} api
 * @property {(id: string) => void} openModal
 * @property {(id: string) => void} closeModal
 * @property {(imageId: number) => unknown} openImage
 */

/**
 * One row, normalised. Every field is required so the renderer never has to
 * ask whether a key was present: the endpoint always writes all of them, and a
 * malformed row is dropped instead of rendered half-built.
 *
 * @typedef {Object} ReviewRow
 * @property {number} annotationId
 * @property {number} imageId
 * @property {string} filename
 * @property {string} human
 * @property {string | null} predicted
 * @property {number} confidence
 * @property {string} reason
 * @property {boolean} disagreement
 */

/** @typedef {{ rows: ReviewRow[], total: number, disagreements: number }} ReviewData */
/** @typedef {{ open: (projectId: number | null | undefined) => Promise<void>, close: () => void }} ReviewHandle */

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
 * Translated class name. An unknown class prints its raw name: a new class in
 * the dictionary must be visible in the review list before its label exists.
 * @param {Translate} t
 * @param {string} name
 * @returns {string}
 */
export function behaviorLabel(t, name) {
  if (!name) return t('behavior.none');
  const key = BEHAVIOR_KEYS[name];
  return key ? t(key) : name;
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function toCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * @param {any} raw
 * @returns {ReviewRow | null}
 */
export function toRow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const imageId = Number(raw.image_id);
  if (!Number.isFinite(imageId)) return null;
  return {
    annotationId: Number(raw.annotation_id) || 0,
    imageId,
    filename: typeof raw.filename === 'string' && raw.filename ? raw.filename : String(imageId),
    human: typeof raw.human === 'string' ? raw.human : '',
    predicted: typeof raw.predicted === 'string' && raw.predicted ? raw.predicted : null,
    confidence: Number(raw.confidence) || 0,
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    disagreement: raw.disagreement === true,
  };
}

/**
 * The review dialog. One instance per panel; the dialog is created on the first
 * open and reused, so reopening keeps one dialog in the DOM and one id.
 *
 * @param {ReviewDeps} deps
 * @returns {ReviewHandle}
 */
export function createBehaviorReview(deps) {
  /** @type {ReturnType<typeof createModal> | null} */
  let shell = null;
  /** @type {HTMLElement | null} */
  let host = null;
  /** @type {ReviewData | null} */
  let last = null;

  /**
   * Close through the stack owner, so focus returns to the trigger.
   * @returns {void}
   */
  function close() {
    deps.closeModal(REVIEW_DIALOG_ID);
  }

  /**
   * Build the dialog once and mount it as a `.is-legacy-stack` backdrop: the
   * kit supplies geometry and structure, `js/ui.js` supplies `.open`, the stack
   * and the focus trap.
   * @returns {void}
   */
  function ensure() {
    if (shell && host) return;
    host = document.createElement('div');
    host.className = 'c-behavior__review';
    shell = createModal(
      {
        id: REVIEW_DIALOG_ID,
        size: 'lg',
        titleKey: 'behavior.review.title',
        content: host,
        trapOwnedExternally: true,
        onDismiss: () => close(),
      },
      { t: deps.t },
    );
    shell.root.id = REVIEW_DIALOG_ID;
    shell.root.hidden = false;
    shell.root.classList.add('is-legacy-stack');
    document.body.appendChild(shell.root);
    shell.root.addEventListener('mousedown', (event) => {
      if (event.target === shell?.root) close();
    });
    host.addEventListener('click', onRowClick);
    if (typeof window !== 'undefined') {
      window.addEventListener(LANG_EVENT, () => {
        if (last && shell && shell.root.classList.contains('open')) render(last);
      });
    }
  }

  /**
   * One delegated handler for the whole table: a click on a row *or* on its
   * file button opens the frame (a real button keeps the keyboard path).
   * @param {MouseEvent} event
   * @returns {void}
   */
  function onRowClick(event) {
    const target = event.target instanceof Element ? event.target.closest('tr[data-image-id]') : null;
    if (!target || !host) return;
    const imageId = Number(target.getAttribute('data-image-id'));
    if (!Number.isFinite(imageId)) return;
    const button = target.querySelector('button');
    void openRow(imageId, button);
  }

  /**
   * Open the frame and come back to the same row: the reviewer walks the list
   * without losing their place.
   * @param {number} imageId
   * @param {Element | null} button
   * @returns {Promise<void>}
   */
  async function openRow(imageId, button) {
    try {
      await deps.openImage(imageId);
    } catch (e) {
      // The viewer reports its own failure; a broken row is not a list error.
    }
    if (shell && shell.root.classList.contains('open') && button instanceof HTMLElement
      && document.contains(button)) {
      button.focus({ preventScroll: true });
    }
  }

  /**
   * @param {ReviewData} data
   * @returns {void}
   */
  function render(data) {
    if (!host) return;
    last = data;
    host.replaceChildren();

    const meta = document.createElement('p');
    meta.className = 'c-behavior__review-meta';
    meta.setAttribute('role', 'status');
    meta.textContent = [
      deps.t('behavior.review.total', { n: formatNumber(data.total, { maximumFractionDigits: 0 }) }),
      deps.t('behavior.review.disagreements', { n: formatNumber(data.disagreements, { maximumFractionDigits: 0 }) }),
    ].join(' \u00b7 ');

    if (!data.rows.length) {
      host.appendChild(meta);
      const empty = document.createElement('p');
      empty.className = 'c-behavior__review-empty';
      // With no labelled behaviour nothing was checked: "no disagreements"
      // would claim the rules agree with labels that do not exist.
      empty.textContent = deps.t(data.total === 0
        ? 'behavior.review.emptyNoLabels'
        : 'behavior.review.empty');
      host.appendChild(empty);
      return;
    }

    host.appendChild(meta);
    host.appendChild(buildTable(data.rows));
  }

  /**
   * @param {ReviewRow[]} rows
   * @returns {HTMLElement}
   */
  function buildTable(rows) {
    const wrap = document.createElement('div');
    wrap.className = 'c-behavior__review-scroll';
    const table = document.createElement('table');
    table.className = 'c-behavior__review-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const column of REVIEW_COLUMNS) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.className = `c-behavior__review-col c-behavior__review-col--${column}`;
      th.textContent = deps.t(`behavior.review.columns.${column}`);
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of rows) tbody.appendChild(buildRow(row));
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  /**
   * @param {ReviewRow} row
   * @returns {HTMLTableRowElement}
   */
  function buildRow(row) {
    const tr = document.createElement('tr');
    tr.className = row.disagreement ? 'c-behavior__review-row is-disagreement' : 'c-behavior__review-row';
    tr.setAttribute('data-image-id', String(row.imageId));

    const file = document.createElement('td');
    file.className = 'c-behavior__review-col--file';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'c-behavior__review-file';
    button.textContent = row.filename;
    button.setAttribute('aria-label', deps.t('behavior.review.openRow', { file: row.filename }));
    file.appendChild(button);
    tr.appendChild(file);

    tr.appendChild(cell(behaviorLabel(deps.t, row.human), 'human'));
    tr.appendChild(cell(row.predicted ? behaviorLabel(deps.t, row.predicted) : deps.t('behavior.none'), 'predicted'));
    tr.appendChild(cell(
      row.predicted ? formatNumber(row.confidence, { style: 'percent', maximumFractionDigits: 0 }) : '\u2014',
      'confidence',
    ));

    const reason = document.createElement('td');
    reason.className = 'c-behavior__review-col--reason';
    reason.textContent = row.reason === NOT_PRODUCIBLE
      ? deps.t('behavior.review.notProducible')
      : row.reason;
    tr.appendChild(reason);

    return tr;
  }

  /**
   * @param {string} text
   * @param {string} column
   * @returns {HTMLTableCellElement}
   */
  function cell(text, column) {
    const td = document.createElement('td');
    td.className = `c-behavior__review-col--${column}`;
    td.textContent = text;
    return td;
  }

  /**
   * @param {() => void} fill
   * @returns {void}
   */
  function renderMessage(fill) {
    if (!host) return;
    host.replaceChildren();
    fill();
  }

  /** @returns {void} */
  function renderLoading() {
    renderMessage(() => {
      if (!host) return;
      const loading = document.createElement('p');
      loading.className = 'c-behavior__review-empty';
      loading.setAttribute('role', 'status');
      loading.textContent = deps.t('behavior.review.loading');
      host.appendChild(loading);
    });
  }

  /** @returns {void} */
  function renderError() {
    renderMessage(() => {
      if (!host) return;
      const error = document.createElement('p');
      error.className = 'c-behavior__review-empty is-error';
      error.setAttribute('role', 'alert');
      error.textContent = deps.t('behavior.review.error');
      host.appendChild(error);
    });
  }

  /**
   * @param {number | null | undefined} projectId
   * @returns {Promise<void>}
   */
  async function open(projectId) {
    const id = Number(projectId);
    if (!Number.isFinite(id) || id <= 0) return;
    ensure();
    last = null;
    renderLoading();
    deps.openModal(REVIEW_DIALOG_ID);
    /** @type {any} */
    let data = null;
    try {
      data = await deps.api(
        `/api/projects/${id}/behavior/review?limit=${REVIEW_LIMIT}&only_disagreements=true`,
      );
    } catch (e) {
      renderError();
      return;
    }
    /** @type {ReviewRow[]} */
    const rows = [];
    const list = data && Array.isArray(data.rows) ? data.rows : [];
    for (const raw of list) {
      const row = toRow(raw);
      if (row) rows.push(row);
    }
    render({
      rows,
      total: toCount(data && data.total),
      disagreements: toCount(data && data.disagreements),
    });
  }

  return { open, close };
}
