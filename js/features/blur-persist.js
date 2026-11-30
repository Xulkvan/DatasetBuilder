// @ts-check
/**
 * Serialised blur-region writes (V16 S2/W2, P2-08; one writer since S2.1).
 *
 * `applyBlurState` used to fire `POST`/`DELETE` at the moment the local list
 * changed, and three other paths (blur selected, clear, draw) wrote the
 * collection on their own. Two quick actions then raced on the network, and
 * the slower request could land last, leaving the server with the privacy state
 * the user had already left.
 *
 * The queue keeps the visual change synchronous: the caller updates its state
 * and the overlay exactly as before and only the request is chained. Each write
 * waits for the one ahead of it, and the chain survives a rejected write, so a
 * single failure cannot stall every later undo.
 *
 * `createBlurWriter` is the only place that names the write endpoint: the local
 * `window._currentBlurRegions` list is the source of truth and every write is a
 * replace-all, exactly as `POST /api/images/{id}/annotations` replaces boxes.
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
    /**
     * Resolve once every write queued so far has settled. A rejected write
     * must not reject this promise: a read that only waits for the queue is
     * not a failure.
     * @returns {Promise<void>}
     */
    idle() { return chain.then(() => undefined, () => undefined); },
  };
}

/**
 * The blur writer: a queue whose `send` is the replace-all write. An empty
 * list clears the image's regions (`DELETE`); any other list replaces them.
 * @param {{ api: (url: string, init?: RequestInit) => Promise<unknown> }} deps
 */
export function createBlurWriter({ api }) {
  return createBlurQueue({
    send: (imgId, list) => (list.length
      ? api(`/api/images/${imgId}/blur_regions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(list),
      })
      : api(`/api/images/${imgId}/blur_regions`, { method: 'DELETE' })),
  });
}
