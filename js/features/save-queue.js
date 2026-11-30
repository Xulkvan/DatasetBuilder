// @ts-check
/**
 * One annotation save in flight per tab (W3.3).
 *
 * `saveAnnotations()` could be started twice before the first request came
 * back: a double-clicked Save, a held Ctrl+S, or two quick image switches (each
 * runs its own autosave). Both POSTs carried the same revision and each created
 * a row for a box whose `id` was missing, so the image ended with two identical
 * annotations. The server can only reject one of them when it notices; the
 * client must simply not send two.
 *
 * Rules this queue enforces:
 *   * one run at a time, globally — never two POSTs from one tab;
 *   * a call that arrives while a run is active is **coalesced**: at most one
 *     follow-up run per key, carrying the latest input, not a growing backlog;
 *   * every caller gets a promise that settles with the run that includes its
 *     state (its own run, or the coalesced follow-up), or with that run's error;
 *   * a failed run does not strand the queue: the follow-up still happens;
 *   * a queued follow-up can be dropped and settled with a result when it must
 *     not run at all (e.g. its snapshot lost a revision race).
 *
 * The queue knows nothing about annotations; `run`, the key (image id) and the
 * input merge are supplied by the caller, so it is testable without a DOM.
 *
 * @template Key, Input, Result
 */

/**
 * @template Result
 * @typedef {Object} Waiter
 * @property {(value: Result) => void} resolve
 * @property {(reason?: unknown) => void} reject
 */

/**
 * @template Key, Input, Result
 * @typedef {Object} SaveQueueOptions
 * @property {(key: Key, input: Input) => Promise<Result>} run the save itself
 * @property {(previous: Input, next: Input) => Input} [merge]
 *   how two queued inputs become one; default: the newer one wins
 */

/**
 * @template Key, Input, Result
 * @typedef {Object} SaveQueue
 * @property {(key: Key, input: Input) => Promise<Result>} schedule
 * @property {(key: Key, value: Result) => boolean} drop
 *   discard a queued follow-up and settle its callers with `value`
 * @property {() => boolean} busy true while a run is in flight
 * @property {() => number} pending number of coalesced follow-ups waiting
 */

/**
 * @template Key, Input, Result
 * @param {SaveQueueOptions<Key, Input, Result>} options
 * @returns {SaveQueue<Key, Input, Result>}
 */
export function createSaveQueue(options) {
  const run = options.run;
  const merge = options.merge || ((_previous, next) => next);

  let busy = false;
  /** @type {Map<Key, { input: Input, waiters: Waiter<Result>[] }>} */
  const pending = new Map();

  /**
   * Resolve/reject the callers of a finished run, then start whatever was
   * queued while it ran.
   * @param {Key} key
   * @param {Input} input
   * @param {Waiter<Result>[]} waiters
   */
  function start(key, input, waiters) {
    busy = true;
    /** @type {Promise<Result>} */
    const settled = Promise.resolve().then(() => run(key, input));
    settled
      .then((result) => {
        busy = false;
        for (const waiter of waiters) waiter.resolve(result);
        drain();
      })
      .catch((error) => {
        busy = false;
        for (const waiter of waiters) waiter.reject(error);
        drain();
      });
  }

  /** Start the oldest queued follow-up, if any. */
  function drain() {
    if (busy) return;
    const first = pending.entries().next();
    if (first.done) return;
    const [key, entry] = first.value;
    pending.delete(key);
    start(key, entry.input, entry.waiters);
  }

  /**
   * Discard a queued follow-up for `key` and settle its callers with `value`.
   * Used when the run it followed lost a revision race: replaying a snapshot
   * that is already behind the server would overwrite the winning save.
   * @param {Key} key
   * @param {Result} value
   * @returns {boolean} whether a follow-up was queued
   */
  function drop(key, value) {
    const queued = pending.get(key);
    if (!queued) return false;
    pending.delete(key);
    for (const waiter of queued.waiters) waiter.resolve(value);
    return true;
  }

  /**
   * @param {Key} key
   * @param {Input} input
   * @returns {Promise<Result>}
   */
  function schedule(key, input) {
    /** @type {Waiter<Result>[]} */
    const waiters = [];
    /** @type {Promise<Result>} */
    const promise = new Promise((resolve, reject) => {
      waiters.push({ resolve, reject });
    });
    if (busy) {
      const queued = pending.get(key);
      if (queued) {
        queued.input = merge(queued.input, input);
        queued.waiters.push(...waiters);
      } else {
        pending.set(key, { input, waiters });
      }
      return promise;
    }
    start(key, input, waiters);
    return promise;
  }

  return {
    schedule,
    drop,
    busy: () => busy,
    pending: () => pending.size,
  };
}
