// @ts-check
/**
 * W7 — the client half of the cooperative SAM cancel.
 *
 * `/sam_predict` cannot be preempted inside ultralytics, so a request the user
 * no longer wants is (a) aborted locally, which stops it painting anything, and
 * (b) marked on the server with the same request id, which stops the answer
 * being returned at all. Both halves are keyed by one id per predict.
 *
 * The cancel is fire-and-forget on purpose: it must never set a status, raise a
 * dialog or delay the abort that `_clearSamPreview` already performs.
 */

/** The legacy `api()` bridge: it owns the CSRF header and the error shape. */
const app = /** @type {any} */ (window);

/**
 * One correlation id per predict. `crypto.randomUUID` is the normal path; the
 * fallback only has to be unique enough to pair one request with one cancel.
 * @returns {string}
 */
export function samRequestId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch (e) { /* insecure context: fall through to the counter form */ }
  return 'sam-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/**
 * Tell the server that `requestId` for `imageId` is abandoned. Never throws and
 * never reports: a lost cancel only costs inference that was already spent.
 * @param {number | null | undefined} imageId
 * @param {string | null | undefined} requestId
 * @returns {void}
 */
export function cancelSamRequest(imageId, requestId) {
  if (!imageId || !requestId) return;
  if (typeof app.api !== 'function') return;
  try {
    const pending = app.api(`/api/images/${imageId}/sam_cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request_id: requestId }),
    });
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (e) { /* the local abort already happened; a cancel is best-effort */ }
}
