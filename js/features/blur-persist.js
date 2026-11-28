// @ts-check
/**
 * Serialised blur-region writes (V16 S2/W2, P2-08).
 *
 * `applyBlurState` fired `POST`/`DELETE /api/images/{id}/blur_regions` the
 * moment the local list changed. Two quick undo/redo presses then raced on the
 * network, and the slower request could land last, leaving the server with the
 * privacy state the user had already left.
 *
 * The queue keeps the visual change synchronous: the caller updates its state
 * and the overlay exactly as before and only the request is chained. Each write
 * waits for the one ahead of it, and the chain survives a rejected write, so a
 * single failure cannot stall every later undo.
 */

/**
 * @typedef {(imageId: string | number, regions: Array<object>) => Promise<unknown>} BlurSend
 */

/**
 * Create the write queue. One instance per app; the caller attaches its own
 * error reporting to the promise `enqueue` returns.
 * @param {{ send: BlurSend }} options
 */
export function createBlurQueue({ send }) {
  /** @type {Promise<unknown>} */
  let chain = Promise.resolve();
  return {
    /**
     * Append one write. It runs only after every write queued before it has
     * settled, so the server applies the lists in the order the user made
     * them. The promise settles with *this* write; the second callback in
     * `then` restarts the chain after a rejection.
     * @param {string | number} imageId
     * @param {Array<object>} regions
     * @returns {Promise<unknown>}
     */
    enqueue(imageId, regions) {
      chain = chain.then(() => send(imageId, regions), () => send(imageId, regions));
      return chain;
    },
  };
}
