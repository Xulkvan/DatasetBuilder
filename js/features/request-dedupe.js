// @ts-check
/**
 * Cold-load request de-duplication (baseline defect #15).
 *
 * The legacy bootstrap asks for the same read-only resources two or three
 * times: `/api/auth/status` (main.js gate + permissions.js + auth.js),
 * `/api/models` (two init paths) and `/api/projects/trash` (badge + list +
 * badge again). Rewriting the call sites would mean editing the frozen
 * monolith, so the coherency rule lives one layer down:
 *
 * - only GET, only the allow-listed read-only paths;
 * - concurrent callers share one in-flight request;
 * - a 5 s response cache collapses the sequential duplicates of one boot;
 * - any non-GET mutation clears the cache, so nothing stale survives an edit;
 * - `init.signal` and `init.cache === 'no-store'` opt a call out entirely;
 * - callers receive a `Response.clone()`, never the shared body.
 *
 * Deliberately not a general HTTP cache: no ETag handling, no offline logic,
 * no other endpoint. See `docs/adr/0018-request-dedupe.md`.
 */

/** @type {Array<RegExp>} */
const ALLOW = [
  /^\/api\/auth\/status(?:\?|$)/,
  /^\/api\/models(?:\?|$)/,
  /^\/api\/projects\/trash(?:\?|$)/,
  /^\/api\/projects\/[^/?]+\/trash(?:\?|$)/,
];

/**
 * @typedef {Object} DedupeOptions
 * @property {number} [ttl] ms a cached GET stays valid; default 5000
 */

/**
 * @typedef {Object} CacheEntry
 * @property {number} at
 * @property {Response} response
 */

/** @type {Map<string, CacheEntry>} */
const cache = new Map();
/** @type {Map<string, Promise<Response>>} */
const inflight = new Map();
let generation = 0;
let installed = false;

/**
 * @param {string} url
 * @returns {string}
 */
function toPath(url) {
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin !== window.location.origin) return '';
    return parsed.pathname + parsed.search;
  } catch (e) {
    return '';
  }
}

/**
 * @param {DedupeOptions} [options]
 */
export function installRequestDedupe(options = {}) {
  if (installed) return;
  installed = true;
  const ttl = options.ttl ?? 5000;
  const nativeFetch = window.fetch.bind(window);

  /**
   * @param {RequestInfo | URL} input
   * @param {RequestInit} [init]
   * @returns {Promise<Response>}
   */
  const dedupedFetch = async (input, init) => {
    const method = String(init?.method || 'GET').toUpperCase();
    if (method !== 'GET') {
      // A mutation invalidates every cached read and any GET still in flight:
      // that GET must not repopulate the cache with pre-mutation data.
      generation += 1;
      cache.clear();
      inflight.clear();
      return nativeFetch(input, init);
    }
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
    const path = toPath(url);
    // `cache: 'no-store'` is an explicit "do not cache" from the caller.
    if (!path || !ALLOW.some((re) => re.test(path)) || init?.signal || init?.cache === 'no-store') {
      return nativeFetch(input, init);
    }

    const hit = cache.get(path);
    if (hit && Date.now() - hit.at < ttl) return hit.response.clone();

    const shared = inflight.get(path);
    if (shared) return (await shared).clone();

    const gen = generation;
    const request = nativeFetch(input, init)
      .then((response) => {
        if (response.ok && gen === generation) {
          // Clone the response *before* the caller consumes it; the cached
          // copy is only ever read through `clone()`.
          cache.set(path, { at: Date.now(), response: response.clone() });
        }
        return response;
      })
      .finally(() => {
        if (inflight.get(path) === request) inflight.delete(path);
      });
    inflight.set(path, request);
    return request;
  };

  window.fetch = /** @type {typeof fetch} */ (dedupedFetch);
}

/**
 * Test hook: the cache is process-local and must not leak between runs.
 */
export function clearRequestCache() {
  cache.clear();
  inflight.clear();
  generation += 1;
}
