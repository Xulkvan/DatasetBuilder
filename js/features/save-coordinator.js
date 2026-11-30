// @ts-check
/**
 * Schedule-time snapshot of an annotation save (W3.5).
 *
 * `saveAnnotations()` used to hand the queue only the image id and build the
 * payload when the run started. A queued follow-up could therefore run after
 * `selectImage(..., { skipDirtyCheck: true })` (N/P/Enter and some other paths)
 * had replaced `boxes` with another image: image B's boxes were POSTed to image
 * A's endpoint, A's annotations were replaced by B's, and A's returned ids were
 * adopted onto B. The snapshot has to be taken where the caller's state is still
 * the state of the image being saved — when the save is scheduled.
 *
 * The coordinator owns the queue instance and the payload snapshot; `run` (the
 * POST) is injected, so the whole "schedule on A, switch to B, run" sequence is
 * testable without a DOM.
 */

import { buildAnnotationPayload, syncPayloadIds } from './annotation-payload.js';
import { createSaveQueue } from './save-queue.js';

/**
 * @typedef {import('../types.js').BoxData} BoxData
 * @typedef {ReturnType<typeof buildAnnotationPayload>} BuiltPayload
 * @typedef {{ built: BuiltPayload, silent: boolean }} SaveInput
 */

/**
 * Two calls that arrive while a save is in flight become one follow-up: the
 * newer snapshot wins (it is the caller's latest state) and the follow-up only
 * stays silent when both callers were silent.
 * @param {SaveInput} previous
 * @param {SaveInput} next
 * @returns {SaveInput}
 */
export function mergeSaveInputs(previous, next) {
  return { built: next.built, silent: previous.silent && next.silent };
}

/**
 * Whether a finished save belongs to the image on screen. Only that image may
 * own the dirty flag, the pulse, a conflict modal or a status line: a save that
 * finishes after the user moved on is background work.
 * @param {number | null | undefined} savedId
 * @param {number | null | undefined} currentImageId
 * @returns {boolean}
 */
export function isCurrentSave(savedId, currentImageId) {
  return savedId != null && savedId === currentImageId;
}

/**
 * @template Result
 * @typedef {Object} SaveCoordinatorOptions
 * @property {(imageId: number, input: SaveInput) => Promise<Result>} run the save itself
 */

/**
 * @template Result
 * @typedef {Object} SaveCoordinator
 * @property {(imageId: number | null | undefined, boxes: ReadonlyArray<BoxData> | null | undefined, opts?: { silent?: boolean }) => Promise<Result | undefined>} schedule
 * @property {(imageId: number, value: Result) => boolean} drop discard a queued follow-up
 * @property {() => boolean} busy
 * @property {() => number} pending
 */

/**
 * @template Result
 * @param {SaveCoordinatorOptions<Result>} options
 * @returns {SaveCoordinator<Result>}
 */
export function createSaveCoordinator(options) {
  const queue = createSaveQueue({
    // A coalesced follow-up may have been built before the previous run adopted
    // the ids it created; take those ids before the POST, never the geometry.
    run: (imageId, input) => {
      syncPayloadIds(input.built);
      return options.run(imageId, input);
    },
    merge: mergeSaveInputs,
  });
  return {
    schedule(imageId, boxes, opts = {}) {
      if (imageId == null) return Promise.resolve(undefined);
      // The snapshot is taken now, on the caller's image and boxes. A later
      // image switch cannot change what this request carries.
      return queue.schedule(imageId, {
        built: buildAnnotationPayload(boxes),
        silent: !!opts.silent,
      });
    },
    drop: queue.drop,
    busy: queue.busy,
    pending: queue.pending,
  };
}
