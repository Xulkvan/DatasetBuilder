// @ts-check
/**
 * Per-image annotation history (W2.1, items 11 and 22).
 *
 * A pure store for undo/redo of boxes **and** blur regions. It owns no DOM and
 * writes no globals: `js/main.js` takes snapshots of the live state, the store
 * keeps one bounded stack per image. Putting both kinds of edit on the same
 * stack is what makes Ctrl+Z after a blur change reliable when boxes had been
 * edited earlier.
 *
 * Mutating a state returned by `undo`/`redo` never touches the stack: every
 * state entering and leaving the store is cloned.
 */

/** @typedef {{ boxes: Array<object>, blur: Array<object> }} HistoryState */
/** @typedef {(state: HistoryState) => HistoryState} HistoryClone */
/** @typedef {{ limit?: number, clone?: HistoryClone }} HistoryStoreOptions */
/** @typedef {{ states: HistoryState[], index: number }} HistoryEntry */

const DEFAULT_LIMIT = 50;

/**
 * The default deep copy. States are JSON data (boxes and normalised
 * rectangles), so a JSON round trip is the same clone the editor already used.
 * @param {HistoryState} state
 * @returns {HistoryState}
 */
function defaultClone(state) {
  return /** @type {HistoryState} */ (JSON.parse(JSON.stringify(state)));
}

/**
 * JSON with sorted object keys. Two states that differ only in key order are
 * the same state, which keeps dedupe independent of how a box was built.
 * @param {unknown} value
 * @returns {string}
 */
function stableStringify(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const record = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
}

/**
 * Full deep equality of two states (boxes and blur).
 * @param {HistoryState} a
 * @param {HistoryState} b
 * @returns {boolean}
 */
function statesEqual(a, b) {
  return stableStringify(a.boxes) === stableStringify(b.boxes)
    && stableStringify(a.blur) === stableStringify(b.blur);
}

/**
 * Deep equality of the boxes only. Autolabel keeps the blur list untouched, so
 * "did the boxes change?" must not be confused by it.
 * @param {HistoryState} a
 * @param {HistoryState} b
 * @returns {boolean}
 */
function boxesEqual(a, b) {
  return stableStringify(a.boxes) === stableStringify(b.boxes);
}

/**
 * Create a history store. One instance per app; keyed by image id so switching
 * images never mixes stacks.
 * @param {HistoryStoreOptions} [options]
 */
export function createHistoryStore(options = {}) {
  const requested = options.limit;
  const limit = typeof requested === 'number' && Number.isFinite(requested) && requested >= 1
    ? Math.floor(requested)
    : DEFAULT_LIMIT;
  const cloneState = options.clone || defaultClone;

  /** @type {Map<string | null, HistoryEntry>} */
  const entries = new Map();

  /**
   * The entry for an image, created with `state` as its only state.
   * @param {string | null} imageId
   * @param {HistoryState} state
   * @returns {HistoryEntry}
   */
  function ensure(imageId, state) {
    const existing = entries.get(imageId);
    if (existing) return existing;
    const entry = { states: [cloneState(state)], index: 0 };
    entries.set(imageId, entry);
    return entry;
  }

  /**
   * Enforce the limit (drop the oldest states) and park the cursor on the
   * newest state.
   * @param {HistoryEntry} entry
   */
  function trim(entry) {
    if (entry.states.length > limit) {
      entry.states.splice(0, entry.states.length - limit);
    }
    entry.index = entry.states.length - 1;
  }

  return {
    /**
     * Open or re-open an image. The first call creates the entry; re-opening
     * keeps the per-image stack (V11.8.3) and moves the cursor to its newest
     * state. When the newest state still has the same boxes, its blur list is
     * re-seeded from `state`: the blur list loads after the annotations, and a
     * stale empty list must not become an undo target that wipes the regions.
     * @param {string | null} imageId
     * @param {HistoryState} state
     */
    enter(imageId, state) {
      const existing = entries.get(imageId);
      if (!existing) {
        entries.set(imageId, { states: [cloneState(state)], index: 0 });
        return;
      }
      const last = existing.states[existing.states.length - 1];
      if (last && boxesEqual(last, state)) {
        existing.states[existing.states.length - 1] = cloneState(state);
      }
      existing.index = existing.states.length - 1;
    },

    /**
     * Record a state. Identical to the current state is a no-op; any state
     * after an undo truncates the redo branch.
     * @param {string | null} imageId
     * @param {HistoryState} state
     */
    push(imageId, state) {
      const entry = ensure(imageId, state);
      const current = entry.states[entry.index];
      if (current && statesEqual(current, state)) return;
      entry.states = entry.states.slice(0, entry.index + 1);
      entry.states.push(cloneState(state));
      trim(entry);
    },

    /**
     * Autolabel: `before` becomes the current state (the caller may have
     * replaced it) and `after` is pushed on top, so Ctrl+Z reverts the
     * autolabel instead of the previous action. Boxes are compared, because
     * the blur list does not take part in autolabel.
     * @param {string | null} imageId
     * @param {HistoryState} before
     * @param {HistoryState} after
     */
    replaceAndPush(imageId, before, after) {
      const entry = ensure(imageId, before);
      entry.states = entry.states.slice(0, entry.index + 1);
      const current = entry.states[entry.states.length - 1];
      if (current && !boxesEqual(current, before)) {
        entry.states.push(cloneState(before));
      }
      const last = entry.states[entry.states.length - 1];
      if (!last || !statesEqual(last, after)) entry.states.push(cloneState(after));
      trim(entry);
    },

    /**
     * Step back one state.
     * @param {string | null} imageId
     * @returns {HistoryState | null}
     */
    undo(imageId) {
      const entry = entries.get(imageId);
      if (!entry || entry.index <= 0) return null;
      entry.index -= 1;
      const state = entry.states[entry.index];
      return state ? cloneState(state) : null;
    },

    /**
     * Step forward one state.
     * @param {string | null} imageId
     * @returns {HistoryState | null}
     */
    redo(imageId) {
      const entry = entries.get(imageId);
      if (!entry || entry.index >= entry.states.length - 1) return null;
      entry.index += 1;
      const state = entry.states[entry.index];
      return state ? cloneState(state) : null;
    },

    /**
     * @param {string | null} imageId
     * @returns {boolean}
     */
    canUndo(imageId) {
      const entry = entries.get(imageId);
      return Boolean(entry && entry.index > 0);
    },

    /**
     * @param {string | null} imageId
     * @returns {boolean}
     */
    canRedo(imageId) {
      const entry = entries.get(imageId);
      return Boolean(entry && entry.index < entry.states.length - 1);
    },

    /**
     * Cursor position in the image's stack, -1 when it has none. Kept for the
     * legacy `window.historyIndex` reader; new code uses `canUndo`/`canRedo`.
     * @param {string | null} imageId
     * @returns {number}
     */
    index(imageId) {
      const entry = entries.get(imageId);
      return entry ? entry.index : -1;
    },

    /**
     * Forget an image that was permanently removed.
     * @param {string | null} imageId
     * @returns {boolean}
     */
    drop(imageId) {
      return entries.delete(imageId);
    },
  };
}
