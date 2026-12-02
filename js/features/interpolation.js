// @ts-check
/**
 * Interpolation dialog — V16.1.0 (`docs/16.1.0-interpolation-plan.md` §7).
 *
 * The inspector's Interpolate button used to ask for the id of the end box and
 * post `{animal_id, from_ann_id, to_ann_id}`; the server trusted every field.
 * The flow now starts from the one id the client actually owns — the selected
 * box's annotation — asks the server which range it resolved, shows direction,
 * intermediate count and occupied count in the dialog, and applies exactly what
 * was previewed. The preview is advisory: the apply re-resolves the pair
 * server-side and never trusts it.
 *
 * The module assigns no global and imports nothing from the monolith: every
 * legacy entry point comes in through the `ctx` object `js/main.js` builds
 * (`api`, `t`, `showChoice`, haptics, the status line, the save and the image
 * list). `showChoice` is `js/ui.js`, so the dialog is its usual `#dialogModal`:
 * focus trap, Escape, backdrop cancel and focus return come free and the frozen
 * shell id set does not change.
 *
 * Flow
 * ----
 * 1. require an image, a project, a selected box and its `animal_id`.
 * 2. save first, so a freshly drawn box has an annotation id to preview.
 * 3. `GET .../interpolate/candidates?annotation_id=...` → directions + counts.
 * 4. a `reason` is a status line, never a dialog and never `setError` (owner
 *    decision 5: "nothing to interpolate" is a result, not a failure).
 * 5. the dialog offers both directions as radios when both exist, the single
 *    one as plain text otherwise, and the overwrite checkbox only when the
 *    chosen direction already carries boxes.
 * 6. `POST .../interpolate` with the chosen direction and the checkbox state.
 */

/**
 * The part of a scene box this flow reads. `id` is the annotation id the server
 * returned (`GET /annotations`) and `adoptSavedIds` fills after a save;
 * `animal_id` is the track identity the server resolves the neighbour by.
 * @typedef {{ animal_id?: number | null, id?: number | null }} TargetBox
 */

/**
 * One resolved direction of the preview.
 * @typedef {{ from_frame: number, to_frame: number, count: number, existing: number }} DirectionRange
 */

/** @typedef {'prev' | 'next'} Direction */

/** @typedef {{ value: string | null, label: string, kind: 'primary' | 'ghost' | 'danger', autofocus?: boolean }} DialogChoice */

/** @typedef {{ setConfirmEnabled: (enabled: boolean) => void }} DialogControl */

/**
 * The `showChoice` contract of `js/ui.js`, taken as a dependency.
 * @typedef {{
 *   title: string,
 *   note?: string,
 *   choices: DialogChoice[],
 *   render?: (host: HTMLElement, control: DialogControl) => void,
 * }} ChoiceOptions
 */

/**
 * Everything the flow needs from `js/main.js`. It is a parameter, not an
 * import, so the monolith stays the only place that knows the viewer state and
 * this module stays unit-testable with a fake dialog.
 * @typedef {{
 *   api: (url: string, opts?: RequestInit) => Promise<any>,
 *   t: (key: string, params?: Record<string, string | number>) => string,
 *   showChoice: (options: ChoiceOptions) => Promise<string | null>,
 *   haptic: (kind: string) => void,
 *   setStatus: (message: string, ttl?: number) => void,
 *   setError: (message: string, ttl?: number) => void,
 *   requireImage: () => boolean,
 *   save: () => Promise<void>,
 *   getProjectId: () => number | null,
 *   getSelectedBox: () => TargetBox | null,
 *   refresh: () => Promise<unknown>,
 * }} InterpolationContext
 */

/** @typedef {{ direction: Direction, overwrite: boolean }} DialogState */

/**
 * A finite number, else `null`. The preview and apply bodies may carry `null`
 * for `frame_index` / `from_frame` / `to_frame`; every reader guards rather than
 * rendering a bare `null`.
 * @param {unknown} value
 * @returns {number | null}
 */
function toNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * A counter, else `0`. Counters are always present in the contract; the `0`
 * keeps a malformed body from printing `undefined`.
 * @param {unknown} value
 * @returns {number}
 */
function toCount(value) {
  const n = toNumber(value);
  return n === null ? 0 : n;
}

/**
 * Normalise one preview direction. A direction the server could not fully
 * resolve is unavailable, not half-rendered.
 * @param {unknown} value
 * @returns {DirectionRange | null}
 */
function toRange(value) {
  if (!value || typeof value !== 'object') return null;
  const raw = /** @type {Record<string, unknown>} */ (value);
  const from = toNumber(raw.from_frame);
  const to = toNumber(raw.to_frame);
  if (from === null || to === null) return null;
  return {
    from_frame: from,
    to_frame: to,
    count: toCount(raw.count),
    existing: toCount(raw.existing),
  };
}

/**
 * The error text for the status line. `api()` already translated `detail.key`,
 * so this only trims and never invents a message.
 * @param {unknown} error
 * @returns {string}
 */
function errorText(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 160);
}

/**
 * The option line of one direction. Both keys are written out literally:
 * `tests/test_i18n_contract.py` scans `t('…')` calls, so a concatenated key
 * would be invisible to it.
 * @param {(key: string, params?: Record<string, string | number>) => string} t
 * @param {Direction} direction
 * @param {DirectionRange} range
 * @returns {string}
 */
function optionText(t, direction, range) {
  const params = {
    from: range.from_frame,
    to: range.to_frame,
    n: range.count,
    existing: range.existing,
  };
  return direction === 'prev'
    ? t('interpolate.prevOption', params)
    : t('interpolate.nextOption', params);
}

/**
 * The reason → status line map. A zero write is a result, not an error: the
 * server answers 200 with counters at `0` and one of these codes.
 * @param {(key: string, params?: Record<string, string | number>) => string} t
 * @param {string} reason
 * @param {number | null} animalId the track identity the reason talks about
 * @returns {string}
 */
function reasonMessage(t, reason, animalId) {
  switch (reason) {
    case 'no_video':
      return t('interpolate.needVideo');
    case 'no_animal_id':
      return t('interpolate.needAnimalId');
    case 'no_counterpart':
      return t('interpolate.noCounterpart', { id: animalId === null ? '' : animalId });
    case 'no_intermediate_frames':
      return t('interpolate.noIntermediate');
    case 'out_of_scope':
      return t('interpolate.outOfScope');
    default:
      // Outside the contract's reason set: a range that writes nothing is still
      // the honest summary, and a raw code must never reach the status line.
      return t('interpolate.resultZero');
  }
}

/**
 * The dialog body: the direction choice, then the overwrite checkbox.
 *
 * `showChoice` calls the returned function once with the `.dialog-extras` slot
 * before the answers are wired. The direction is a real radio group, so Tab
 * reaches it and the arrow keys switch it; the checkbox is a real input, so
 * Space toggles it. Switching to a direction with no occupied frame removes the
 * checkbox row instead of hiding it: `.checkbox-inline` sets `display: flex`,
 * which outranks the UA `[hidden]` rule, and `style.css` stays untouched
 * (plan §7.1). The row is re-appended last, so the order is stable.
 *
 * @param {(key: string, params?: Record<string, string | number>) => string} t
 * @param {DirectionRange | null} prev
 * @param {DirectionRange | null} next
 * @param {DialogState} state mutated in place; the caller reads it after the
 *   dialog resolves
 * @returns {(host: HTMLElement) => void}
 */
function createDialogBody(t, prev, next, state) {
  return (host) => {
    const both = prev !== null && next !== null;

    if (both && prev && next) {
      const group = document.createElement('fieldset');
      group.className = 'radio-group';

      const legend = document.createElement('legend');
      legend.textContent = t('interpolate.direction');
      group.appendChild(legend);

      /** @type {Direction[]} */
      const directions = ['prev', 'next'];
      for (const direction of directions) {
        const range = direction === 'prev' ? prev : next;
        const option = document.createElement('label');
        option.className = 'radio-option';

        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'interp-direction';
        radio.value = direction;
        radio.checked = state.direction === direction;
        if (radio.checked) radio.setAttribute('data-autofocus', '');
        radio.addEventListener('change', () => {
          if (!radio.checked) return;
          state.direction = direction;
          syncOverwrite();
        });

        const text = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'radio-title';
        title.textContent = direction === 'prev'
          ? t('video.prevFrame')
          : t('video.nextFrame');
        const sub = document.createElement('div');
        sub.className = 'radio-sub';
        sub.textContent = optionText(t, direction, range);
        text.appendChild(title);
        text.appendChild(sub);

        option.appendChild(radio);
        option.appendChild(text);
        group.appendChild(option);
      }

      host.appendChild(group);
    } else {
      const only = prev || next;
      const direction = prev !== null ? 'prev' : 'next';
      if (only) {
        const line = document.createElement('div');
        line.className = 'radio-sub';
        line.textContent = optionText(t, direction, only);
        host.appendChild(line);
      }
    }

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.overwrite;
    checkbox.addEventListener('change', () => {
      state.overwrite = checkbox.checked;
    });

    const row = document.createElement('label');
    row.className = 'checkbox-inline';
    row.appendChild(checkbox);
    row.appendChild(document.createTextNode(t('interpolate.overwrite')));

    let attached = false;

    /** Show the checkbox only while the chosen direction has occupied frames. */
    function syncOverwrite() {
      const current = state.direction === 'prev' ? prev : next;
      const wanted = current !== null && current.existing > 0;
      if (!wanted) {
        state.overwrite = false;
        checkbox.checked = false;
      }
      if (wanted && !attached) {
        host.appendChild(row);
        attached = true;
      } else if (!wanted && attached) {
        row.remove();
        attached = false;
      }
    }

    syncOverwrite();
  };
}

/**
 * Build the inspector's Interpolate action.
 *
 * The returned function keeps the legacy name `openInterpolateDialog`, because
 * `index.html` (`data-action`) and `js/command_palette.js` call it through
 * `window`; the wiring in `js/main.js` still assigns that one global.
 *
 * @param {InterpolationContext} ctx
 * @returns {() => Promise<void>}
 */
export function createInterpolation(ctx) {
  const { api, t, showChoice, haptic, setStatus, setError } = ctx;

  return async function openInterpolateDialog() {
    if (!ctx.requireImage()) return;

    const projectId = ctx.getProjectId();
    if (projectId == null) {
      setStatus(t('toast.pickProject'));
      return;
    }

    const box = ctx.getSelectedBox();
    if (!box) {
      setStatus(t('interpolate.needBox'));
      return;
    }
    if (box.animal_id == null) {
      setStatus(t('interpolate.needAnimalId'));
      return;
    }

    // A freshly drawn box has no annotation id until the save answers; the save
    // path already reports its own failures, so this only steps aside.
    try {
      await ctx.save();
    } catch (e) {
      return;
    }

    const annotationId = toNumber(box.id);
    if (annotationId == null) {
      setStatus(t('interpolate.noBox'));
      return;
    }

    let raw;
    try {
      raw = await api(
        `/api/projects/${projectId}/interpolate/candidates?annotation_id=${annotationId}`);
    } catch (e) {
      setError(errorText(e));
      return;
    }

    const preview = raw && typeof raw === 'object'
      ? /** @type {Record<string, unknown>} */ (raw)
      : {};
    const animalId = toNumber(preview.animal_id);
    const frameIndex = toNumber(preview.frame_index);
    const reason = typeof preview.reason === 'string' && preview.reason ? preview.reason : null;
    if (reason) {
      setStatus(reasonMessage(t, reason, animalId));
      return;
    }

    const prev = toRange(preview.prev);
    const next = toRange(preview.next);
    if (prev === null && next === null) {
      // The contract sends a `reason` whenever both directions are null; a body
      // without one is still "nothing to write", never a dialog with no option.
      setStatus(reasonMessage(t, 'no_counterpart', animalId));
      return;
    }
    if (frameIndex === null) {
      setStatus(t('interpolate.needVideo'));
      return;
    }
    if (animalId === null) {
      setStatus(t('interpolate.needAnimalId'));
      return;
    }

    /** @type {DialogState} */
    const state = { direction: prev !== null ? 'prev' : 'next', overwrite: false };

    const answer = await showChoice({
      title: t('interpolate.title'),
      note: t('interpolate.track', { id: animalId, frame: frameIndex }),
      choices: [
        { value: null, label: t('common.cancel'), kind: 'ghost' },
        { value: 'apply', label: t('interpolate.apply'), kind: 'primary' },
      ],
      render: createDialogBody(t, prev, next, state),
    });
    if (answer !== 'apply') return;

    setStatus(t('interpolate.running'), 60000);

    let applied;
    try {
      applied = await api(`/api/projects/${projectId}/interpolate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          annotation_id: annotationId,
          direction: state.direction,
          overwrite: state.overwrite,
        }),
      });
    } catch (e) {
      setError(errorText(e));
      return;
    }

    const result = applied && typeof applied === 'object'
      ? /** @type {Record<string, unknown>} */ (applied)
      : {};
    const applyReason = typeof result.reason === 'string' && result.reason ? result.reason : null;
    if (applyReason) {
      // Nothing was written, so there is no list to refresh and a success
      // haptic would claim otherwise.
      setStatus(reasonMessage(t, applyReason, animalId));
      return;
    }

    const created = toCount(result.created);
    const updated = toCount(result.updated);
    const skipped = toCount(result.skipped);
    if (created + updated > 0) {
      setStatus(t('interpolate.result', { created, updated, skipped }));
    } else {
      setStatus(t('interpolate.resultZero'));
    }
    haptic('success');
    await ctx.refresh();
  };
}
