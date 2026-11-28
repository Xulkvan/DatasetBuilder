// @ts-check
/**
 * Drag to trash (W6).
 *
 * Internal moves use pointer events, not HTML5 drag-and-drop
 * (`docs/design/motion-spec.md` §3): a 6px threshold, a ghost that follows the
 * pointer 1:1 in `requestAnimationFrame`, a bin that opens its lid inside the
 * 24px magnetic zone, and a FLIP reflow of the rows that survive.
 *
 * What may leave the list by itself:
 * - images → soft delete + toast with Undo (`POST /api/images/batch_restore`);
 * - an image dropped on a project row → the existing cross-project move;
 * - projects → the existing confirm dialog, because the blast radius is larger.
 *
 * Permanent deletion never starts from a drag. The keyboard path adds
 * `Delete` (to trash) and `Shift+Delete` (legacy permanent flow, with its
 * confirm). `Ctrl/Cmd+Z` is owned by the legacy list undo (`js/keyboard.js` →
 * `_listUndoStack`): this module pushes its action there and keeps the focus on
 * a surviving row, so one router handles undo and redo for every list action.
 *
 * The legacy monolith is read through `window` (it publishes `loadImages`,
 * `selectImage`, `confirmDeleteProject`, `permanentDelete`, `_pushListUndo`,
 * `undoListAction`). This module assigns no globals and imports no `main.js`.
 */
import { animate, prefersReducedMotion } from '../motion.js';
import { plural } from '../i18n-format.js';
import { keepListScope } from './list-undo-focus.js';
import {
  EDGE_ZONE, clamp, edgeScrollSpeed, exceedsThreshold, isSnapTarget, rectCentre,
  tiltForVelocity,
} from './drag-geometry.js';

const ROW_SELECTOR = '.img-row[data-image-id], #projects > div[data-project-id]';
const IMAGE_SELECTOR = '.img-row[data-image-id]';
const HOLD_MS = 220;

/**
 * @typedef {Object} ToastAction
 * @property {string} [labelKey]
 * @property {() => void} onClick
 * @typedef {Object} ToastOptions
 * @property {string} [message]
 * @property {string} [messageKey]
 * @property {'info' | 'success' | 'error'} [tone]
 * @property {number} [duration]
 * @property {ToastAction} [action]
 * @typedef {Object} DragDeps
 * @property {(toast: ToastOptions) => unknown} [toast]
 * @property {Document} [document]
 * @property {HTMLElement | null} [bin]
 * @property {HTMLElement | null} [scroller]
 * @property {HTMLElement | null} [live]
 * @typedef {{ x: number, y: number }} Point
 * @typedef {Object} DragState
 * @property {HTMLElement} row
 * @property {'image' | 'project'} kind
 * @property {number} pointerId
 * @property {'mouse' | 'pen' | 'touch'} pointerType
 * @property {number} startX
 * @property {number} startY
 * @property {number} grabX
 * @property {number} grabY
 * @property {number} anchorX
 * @property {number} anchorY
 * @property {number} rawX
 * @property {number} rawY
 * @property {number} x
 * @property {number} y
 * @property {number} lastT
 * @property {number} vx
 * @property {boolean} started
 * @property {boolean} reduced
 * @property {number} tilt
 * @property {number} scroll
 * @property {number} raf
 * @property {number} holdTimer
 * @property {HTMLElement | null} ghost
 * @property {HTMLElement | null} hotRow
 * @property {number} parkX the park the last armed frame aimed at (NaN: never)
 * @property {number} parkY
 * @property {boolean} lidOpen
 * @property {boolean} wasDraggable
 * @property {{ move: (event: Event) => void, menu: (event: Event) => void } | null} touchGuards
 * @property {number[]} ids
 * @property {number} count
 */

/** Read-only bridge to the legacy application. */
const app = /** @type {any} */ (window);

/**
 * @param {string} key
 * @param {Record<string, unknown>} [vars]
 * @returns {string}
 */
function tr(key, vars) {
  try {
    const value = app.t?.(key, vars);
    if (typeof value === 'string' && value) return value;
  } catch (err) {
    // fall through to the key
  }
  return key;
}

/**
 * The legacy `api()` helper, typed for the strict feature project. It owns the
 * CSRF header and the server error shape; this module does not duplicate them.
 * @param {string} url
 * @param {RequestInit} [opts]
 * @returns {Promise<any>}
 */
function request(url, opts) {
  if (typeof app.api !== 'function') {
    return Promise.reject(new Error('api() is not ready'));
  }
  return app.api(url, opts);
}

/**
 * @param {HTMLElement} el
 * @param {number} x
 * @param {number} y
 * @param {DragState} drag
 */
function writeGhost(el, x, y, drag) {
  const parts = [`translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`];
  if (!drag.reduced) {
    parts.push('scale(1.02)', `rotate(${drag.tilt.toFixed(2)}deg)`);
  }
  el.style.transform = parts.join(' ');
}

/**
 * @param {HTMLElement} row
 * @returns {'image' | 'project'}
 */
function rowKind(row) {
  return row.dataset.imageId ? 'image' : 'project';
}

/**
 * @param {HTMLElement} row
 * @returns {string}
 */
function rowLabel(row) {
  const name = row.querySelector('.img-name, .proj-name');
  return (name?.textContent || '').trim();
}

/**
 * The same rule as the legacy project-to-project drag: a checked row drags the
 * whole selection, an unchecked one drags only itself.
 * @param {HTMLElement} row
 * @returns {number[]}
 */
function draggedIds(row) {
  const id = Number(row.dataset.imageId);
  if (!Number.isFinite(id)) return [];
  const list = row.closest('#imageListInner');
  if (!list) return [id];
  const checked = Array.from(list.querySelectorAll('.img-check:checked'))
    .map((box) => Number(box.closest('.img-row')?.getAttribute('data-image-id')))
    .filter((value) => Number.isFinite(value) && value > 0);
  return checked.includes(id) ? checked : [id];
}

/**
 * @param {DragDeps} deps
 * @param {string} message
 */
function announce(deps, message) {
  const live = deps.live;
  if (!live) return;
  live.textContent = '';
  requestAnimationFrame(() => { live.textContent = message; });
}

/**
 * Empty the polite region when another channel (the toast) already announces
 * the result. Two live regions with the same sentence are read out twice.
 * @param {DragDeps} deps
 */
function clearLive(deps) {
  if (deps.live) deps.live.textContent = '';
}

/**
 * The spec's single 120ms counter pulse (1 -> 1.12 -> 1). Under reduced motion
 * `animate()` drops the transform-only frames, so the counter just changes.
 * @param {Document} doc
 */
function pulseCounter(doc) {
  const badge = doc.getElementById('trashBadge');
  if (!badge) return;
  animate(badge, [
    { transform: 'scale(1)' },
    { transform: 'scale(1.12)' },
    { transform: 'scale(1)' },
  ], { doc, duration: 'fast', ease: 'out' });
}

/**
 * @param {Document} doc
 * @param {HTMLElement} shell
 * @param {HTMLElement} row
 * @param {number} count
 * @returns {HTMLElement}
 */
function fillGhost(doc, shell, row, count) {
  const thumb = row.querySelector('.img-thumb');
  if (thumb instanceof HTMLImageElement && thumb.getAttribute('src')) {
    const img = doc.createElement('img');
    img.className = 'c-drag-ghost__thumb';
    img.src = thumb.currentSrc || thumb.src;
    img.alt = '';
    shell.appendChild(img);
  } else {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'c-icon c-icon--20 c-drag-ghost__thumb');
    svg.setAttribute('aria-hidden', 'true');
    const use = doc.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-folder');
    svg.appendChild(use);
    shell.appendChild(svg);
  }
  const name = doc.createElement('span');
  name.className = 'c-drag-ghost__name';
  name.textContent = rowLabel(row);
  shell.appendChild(name);
  if (count > 1) {
    const badge = doc.createElement('span');
    badge.className = 'c-drag-ghost__count';
    badge.textContent = String(count);
    shell.appendChild(badge);
  }
  doc.body.appendChild(shell);
  return shell;
}

/**
 * @param {number[]} ids
 * @param {DragDeps} deps
 * @returns {Promise<void>}
 */
async function restoreImages(ids, deps) {
  try {
    await request('/api/images/batch_restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ids),
    });
    await app.loadImages?.();
    app.renderTagChips?.();
    app.updateTrashBadge?.();
    announce(deps, tr('toast.imageRestored'));
  } catch (err) {
    deps.toast?.({ messageKey: 'drag.trash.error', tone: 'error' });
  }
}

/**
 * Undo one list action through the single router. While the action is still on
 * top of the list stack, `undoListAction()` owns the restore and the redo entry;
 * otherwise a newer action is pending, so the stale entry is dropped and the
 * restore happens directly. Either way the stack stays in step with the UI.
 * @param {DragDeps} deps
 * @param {{ type: 'delete', ids: number[] }} action
 */
function undoListedAction(deps, action) {
  const stack = app._listUndoStack;
  if (Array.isArray(stack) && stack[stack.length - 1] === action) {
    // Explicit toast click: the focus is on the toast button, not the list, so
    // the scope is reclaimed by force once the write settles.
    keepListScope(app.undoListAction?.(), action.ids, { force: true });
    return;
  }
  if (Array.isArray(stack)) {
    const index = stack.lastIndexOf(action);
    if (index >= 0) stack.splice(index, 1);
  }
  void restoreImages(action.ids, deps);
}

/**
 * Soft-delete a set of images and reflow the list.
 * @param {Document} doc
 * @param {HTMLElement} sourceRow
 * @param {number[]} ids
 * @param {DragDeps} deps
 * @returns {Promise<boolean>}
 */
async function moveImagesToTrash(doc, sourceRow, ids, deps) {
  const list = doc.getElementById('imageListInner');
  // The row's slot in the filtered list, so the focus lands where the user was
  // looking instead of on the first row in DOM order (the list is virtualised).
  const slot = Number(sourceRow.dataset.index);
  const deletedCurrent = ids.includes(Number(app.currentImageId));
  try {
    await request('/api/images/batch_delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ids),
    });
  } catch (err) {
    deps.toast?.({ messageKey: 'drag.trash.error', tone: 'error' });
    return false;
  }

  const selected = /** @type {Set<number> | undefined} */ (app.selectedForDelete);
  if (selected instanceof Set) for (const id of ids) selected.delete(id);
  /** @type {{ type: 'delete', ids: number[] }} */
  const action = { type: 'delete', ids };
  app._pushListUndo?.(action);
  await app.loadImages?.();
  const badgeUpdate = app.updateTrashBadge?.();
  Promise.resolve(badgeUpdate).then(() => pulseCounter(doc));
  app.updateBulkBar?.();
  app.updateSelectAllCheck?.();

  if (deletedCurrent) {
    const next = /** @type {HTMLElement | null} */ (
      list?.querySelector('.img-row[data-image-id]:not(.row-leaving)')
    );
    if (next) await app.selectImage?.(Number(next.dataset.imageId));
    else app.showCanvas?.(false);
  }
  if (sourceRow.isConnected) sourceRow.classList.remove('is-dragging-source');
  // The pressed row is gone, so the focus would fall to `<body>` and Ctrl+Z
  // would leave the list scope. Keep it on the row that took the freed slot;
  // `preventScroll` keeps a long list exactly where the user left it. An empty
  // list falls back to the list container so the scope survives the relist.
  const slotRow = Number.isFinite(slot)
    ? /** @type {HTMLElement | null} */ (
      list?.querySelector(`.img-row[data-image-id][data-index="${slot}"]`)
    )
    : null;
  const focusedRow = slotRow
    || /** @type {HTMLElement | null} */ (
      list?.querySelector('.img-row[data-image-id]:not(.row-leaving)')
    )
    || list;
  if (focusedRow instanceof HTMLElement) {
    if (!focusedRow.hasAttribute('tabindex')) focusedRow.setAttribute('tabindex', '-1');
    focusedRow.focus({ preventScroll: true });
  }

  const message = plural('drag.trash.count', ids.length);
  const undo = () => { undoListedAction(deps, action); };
  deps.toast?.({
    message,
    tone: 'success',
    action: { labelKey: 'common.undo', onClick: undo },
  });
  // The toast is a live region of its own; repeating the sentence here would
  // be announced twice. Clear the hint instead of overwriting it with a copy.
  clearLive(deps);
  return true;
}

/**
 * @param {HTMLElement} row
 * @param {DragDeps} deps
 */
function deleteProjectWithConfirm(row, deps) {
  const id = Number(row.dataset.projectId);
  // The rendered counter is the number the user sees; the row has no data attr.
  const count = Number((row.querySelector('.proj-count')?.textContent || '').trim() || 0);
  if (!Number.isFinite(id)) return;
  app.confirmDeleteProject?.(id, rowLabel(row), Number.isFinite(count) ? count : 0);
}

/**
 * @param {Document} doc
 * @param {HTMLElement} source
 * @param {HTMLElement} target
 * @param {number[]} ids
 * @param {DragDeps} deps
 * @returns {Promise<void>}
 */
async function moveToProject(doc, source, target, ids, deps) {
  const projectId = Number(target.dataset.projectId);
  if (!Number.isFinite(projectId) || projectId === Number(app.currentProjectId)) return;
  try {
    const result = await request('/api/images/bulk_move_to_project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_ids: ids, target_project_id: projectId }),
    });
    await app.loadProjects?.();
    await app.loadImages?.();
    app.updateTrashBadge?.();
    announce(deps, tr('msg.movedCount', { n: result?.moved ?? ids.length }));
  } catch (err) {
    deps.toast?.({ messageKey: 'drag.trash.error', tone: 'error' });
  } finally {
    if (source.isConnected) source.classList.remove('is-dragging-source');
  }
}

/**
 * @param {DragDeps} deps
 * @param {DragState} drag
 * @param {{ kind: 'bin' | 'project' | 'none', el?: HTMLElement }} target
 * @param {boolean} armed the magnet is in range (or the pointer is on the bin)
 */
function paintTarget(deps, drag, target, armed) {
  const bin = deps.bin || null;
  if (bin) {
    bin.classList.toggle('is-trash-hot', armed);
    bin.classList.toggle('is-lid-open', armed);
    if (armed && !drag.lidOpen) announce(deps, tr('drag.trash.hint'));
    drag.lidOpen = armed;
  }
  const nextRow = target.kind === 'project' ? target.el || null : null;
  if (drag.hotRow && drag.hotRow !== nextRow) {
    drag.hotRow.classList.remove('is-drop-target');
  }
  if (nextRow && drag.hotRow !== nextRow) {
    nextRow.classList.add('is-drop-target');
    announce(deps, tr('drag.move.hint', { name: rowLabel(nextRow) }));
  }
  drag.hotRow = nextRow;
}

/**
 * @param {Document} doc
 * @param {number} x
 * @param {number} y
 * @param {DragState} drag
 * @returns {{ kind: 'bin' | 'project' | 'none', el?: HTMLElement }}
 */
function targetAt(doc, x, y, drag) {
  const under = doc.elementFromPoint(x, y);
  if (!(under instanceof Element)) return { kind: 'none' };
  const bin = /** @type {HTMLElement | null} */ (under.closest('#trashToggleBtn'));
  if (bin) return { kind: 'bin', el: bin };
  if (drag.kind !== 'image') return { kind: 'none' };
  const project = /** @type {HTMLElement | null} */ (
    under.closest('#projects > div[data-project-id]')
  );
  if (!project) return { kind: 'none' };
  if (Number(project.dataset.projectId) === Number(app.currentProjectId)) {
    return { kind: 'none' };
  }
  return { kind: 'project', el: project };
}

/**
 * @param {DragState} drag
 * @param {DragDeps & { document: Document; scroller: HTMLElement | null; bin: HTMLElement }} deps
 */
function startDrag(drag, deps) {
  const doc = deps.document;
  const rowBox = drag.row.getBoundingClientRect();
  drag.started = true;
  drag.row.classList.add('is-dragging-source');
  doc.body.classList.add('is-dragging');
  if (drag.pointerType === 'touch') {
    // `touch-action` is fixed when the finger lands, so a hold cannot turn the
    // gesture into a drag through CSS. A non-passive touchmove listener is the
    // one hook that can still cancel the scroll that would otherwise end the
    // drag with pointercancel; the context menu is suppressed for the hold.
    /** @param {Event} event */
    function move(event) { if (event.cancelable) event.preventDefault(); }
    /** @param {Event} event */
    function menu(event) { event.preventDefault(); }
    drag.touchGuards = { move, menu };
    doc.addEventListener('touchmove', move, { passive: false });
    doc.addEventListener('contextmenu', menu);
  }
  const shell = doc.createElement('div');
  shell.className = 'c-drag-ghost';
  shell.setAttribute('aria-hidden', 'true');
  drag.ghost = fillGhost(doc, shell, drag.row, drag.count);

  // Respect where the user grabbed: the pointer keeps the same relative point
  // of the (smaller) ghost, never snaps to its corner.
  const ghostBox = drag.ghost.getBoundingClientRect();
  const ratioX = rowBox.width ? drag.grabX / rowBox.width : 0.5;
  const ratioY = rowBox.height ? drag.grabY / rowBox.height : 0.5;
  drag.anchorX = clamp(ratioX * ghostBox.width, 0, ghostBox.width);
  drag.anchorY = clamp(ratioY * ghostBox.height, 0, ghostBox.height);
  drag.x = drag.rawX - drag.anchorX;
  drag.y = drag.rawY - drag.anchorY;
  writeGhost(drag.ghost, drag.x, drag.y, drag);

  drag.lastT = performance.now();
  // S3/W4: the bin sits inside the scrolling `.sidebar-body` since the
  // pre-release W5.1 reversal, so its screen rectangle *does* change while the
  // list edge-scrolls under a drag. The rect is re-read on every frame the
  // scroller actually moved (see `frame()`); while the list is still the cached
  // rect is reused, because a per-frame layout read was the drag's main cost.
  let binRect = deps.bin.getBoundingClientRect();
  let lastScrollTop = deps.scroller ? deps.scroller.scrollTop : 0;
  let lastHitX = Number.NaN;
  let lastHitY = Number.NaN;
  let target = /** @type {{ kind: 'bin' | 'project' | 'none', el?: HTMLElement }} */ ({ kind: 'none' });
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let lastTilt = Number.NaN;
  let armed = false;
  const frame = () => {
    if (!drag.started || !drag.ghost) return;
    if (drag.scroll && deps.scroller) deps.scroller.scrollTop += drag.scroll;
    let dirty = false;
    // The bin scrolls with the list (W5.1 reversal): re-measure it whenever the
    // scroller moved, which also catches a manual wheel scroll under the drag.
    if (deps.scroller && deps.scroller.scrollTop !== lastScrollTop) {
      lastScrollTop = deps.scroller.scrollTop;
      binRect = deps.bin.getBoundingClientRect(); // pre-release W5.1: the bin scrolls too
      dirty = true;
    }
    // Hit-test only when the pointer actually moved.
    if (drag.rawX !== lastHitX || drag.rawY !== lastHitY) {
      lastHitX = drag.rawX;
      lastHitY = drag.rawY;
      const next = targetAt(doc, drag.rawX, drag.rawY, drag);
      if (next.kind !== target.kind || next.el !== target.el) {
        target = next;
        dirty = true;
      }
    }
    const nextArmed = target.kind === 'bin' || isSnapTarget(drag.rawX, drag.rawY, binRect);
    if (nextArmed !== armed) {
      armed = nextArmed;
      dirty = true;
    }
    if (dirty) paintTarget(deps, drag, target, armed);
    if (armed && !drag.reduced) {
      // Park the ghost just under the bin instead of on top of it: the lid and
      // the accent ring have to stay visible while the ghost is armed. The
      // 16px gap (not 6) clears the 16px count badge that sits at the bin's
      // bottom-right, so the ghost's top-left corner cannot cover it (M4 D3).
      // The ease runs per frame, so it keeps moving while the pointer rests.
      // Reduced motion is not allowed to travel: the ghost stays on the pointer.
      //
      // W5.2 (item 12, kept by the 2026-11-27 review): the bin sits at the top of
      // the Projects header in the expanded shell and at the bottom of the rail
      // when collapsed, so a short window or a tall ghost can leave no room below
      // it. Flip the park above the bin and clamp both axes to the viewport; the
      // ghost stays visible in rail and expanded modes alike. Clamping `y` too
      // matters when there is no room below *and* the bin is near the top (an
      // expanded shell in an extremely short viewport): the flipped park would
      // otherwise sit above 0 and be cut off by the window edge.
      // `ghostBox` was measured once in startDrag: reading the ghost every frame
      // would re-run layout on the very element this frame just transformed.
      const belowY = binRect.top + binRect.height + 16;
      const aboveY = binRect.top - 16 - ghostBox.height;
      const flipY = belowY + ghostBox.height <= window.innerHeight - 8 ? belowY : aboveY;
      const parkY = clamp(flipY, 8, Math.max(8, window.innerHeight - ghostBox.height - 8));
      const parkX = Math.min(
        Math.max(8, binRect.left),
        window.innerWidth - ghostBox.width - 8,
      );
      const dx = parkX - drag.x;
      const dy = parkY - drag.y;
      // The park the release snaps to, so the last visible frame is the park
      // even while the ease is still catching up with a moving bin.
      drag.parkX = parkX;
      drag.parkY = parkY;
      drag.x = Math.abs(dx) < 0.5 ? parkX : drag.x + dx * 0.55;
      drag.y = Math.abs(dy) < 0.5 ? parkY : drag.y + dy * 0.55;
    } else {
      drag.x = drag.rawX - drag.anchorX;
      drag.y = drag.rawY - drag.anchorY;
    }
    drag.tilt *= 0.85;
    if (Math.abs(drag.tilt) < 0.05) drag.tilt = 0;
    if (drag.x !== lastX || drag.y !== lastY || drag.tilt !== lastTilt) {
      lastX = drag.x;
      lastY = drag.y;
      lastTilt = drag.tilt;
      writeGhost(drag.ghost, drag.x, drag.y, drag);
    }
    drag.raf = requestAnimationFrame(frame);
  };
  drag.raf = requestAnimationFrame(frame);
}

/**
 * @param {DragState} drag
 * @param {DragDeps & { document: Document }} deps
 * @param {boolean} [removeGhost]
 */
function finishDrag(drag, deps, removeGhost = true) {
  if (drag.holdTimer) window.clearTimeout(drag.holdTimer);
  if (drag.raf) cancelAnimationFrame(drag.raf);
  drag.raf = 0;
  drag.started = false;
  drag.row.classList.remove('is-dragging-source');
  deps.document.body.classList.remove('is-dragging');
  deps.bin?.classList.remove('is-trash-hot', 'is-lid-open');
  drag.hotRow?.classList.remove('is-drop-target');
  drag.hotRow = null;
  if (drag.wasDraggable) {
    drag.row.draggable = true;
    drag.wasDraggable = false;
  }
  if (drag.touchGuards) {
    deps.document.removeEventListener('touchmove', drag.touchGuards.move);
    deps.document.removeEventListener('contextmenu', drag.touchGuards.menu);
    drag.touchGuards = null;
  }
  if (removeGhost) {
    drag.ghost?.remove();
    drag.ghost = null;
  }
}

/**
 * Ghost flies into the bin and fades.
 * @param {DragState} drag
 * @param {DragDeps & { document: Document; bin: HTMLElement | null }} deps
 * @returns {Promise<void>}
 */
async function settleIntoBin(drag, deps) {
  const ghost = drag.ghost;
  const bin = deps.bin;
  if (!ghost || !bin) return;
  const from = ghost.getBoundingClientRect();
  const box = bin.getBoundingClientRect();
  const centre = rectCentre({
    left: box.left, top: box.top, width: box.width, height: box.height,
  });
  const endX = centre.x - from.width / 2;
  const endY = centre.y - from.height / 2;
  const animation = animate(ghost, [
    { opacity: 1, transform: `translate(${from.left}px, ${from.top}px) scale(1)` },
    { opacity: 0, transform: `translate(${endX}px, ${endY}px) scale(0.2)` },
  ], { doc: deps.document, duration: 'normal', ease: 'out' });
  if (animation) await animation.finished.catch(() => {});
}

/**
 * The ghost fades where it was released (dropped on a project row).
 * @param {DragState} drag
 * @param {DragDeps & { document: Document }} deps
 */
function fadeGhost(drag, deps) {
  const ghost = drag.ghost;
  if (!ghost) return;
  animate(ghost, [{ opacity: 1 }, { opacity: 0 }], {
    doc: deps.document, duration: 'fast', ease: 'out',
  });
}

/**
 * @param {DragState} drag
 * @param {DragDeps & { document: Document }} deps
 */
function returnGhost(drag, deps) {
  const ghost = drag.ghost;
  if (!ghost) return;
  const from = ghost.getBoundingClientRect();
  const rowBox = drag.row.getBoundingClientRect();
  const animation = animate(ghost, [
    { opacity: 1, transform: `translate(${from.left}px, ${from.top}px) scale(1)` },
    { opacity: 0, transform: `translate(${rowBox.left}px, ${rowBox.top}px) scale(0.98)` },
  ], { doc: deps.document, duration: 'normal', ease: 'out' });
  finishDrag(drag, deps, false);
  if (!animation) {
    ghost.remove();
    return;
  }
  void animation.finished.catch(() => {}).finally(() => ghost.remove());
}

/**
 * @param {DragState} drag
 * @param {DragDeps & { document: Document; bin: HTMLElement | null }} deps
 * @returns {Promise<void>}
 */
async function drop(drag, deps) {
  const target = targetAt(deps.document, drag.rawX, drag.rawY, drag);
  const source = drag.row;
  const ids = drag.ids;
  // The magnet arms inside 24px of the bin centre, so the release must accept
  // the same zone. `elementFromPoint` alone only covers the 28px button, which
  // left a ring where the lid opened and the hint said "drop" but nothing
  // happened. Armed wins over a project row underneath: the lid is the promise.
  const binRect = deps.bin ? deps.bin.getBoundingClientRect() : null;
  const armed = binRect ? isSnapTarget(drag.rawX, drag.rawY, binRect) : false;
  const overBin = target.kind === 'bin' || armed;
  // S3/W4: snap the ghost onto the park before it fades. The per-frame ease
  // still lags a little while the bin is moving, and the release must end on
  // the park. Reduced motion never travels, so it keeps the pointer position.
  if (overBin && !drag.reduced && drag.ghost && Number.isFinite(drag.parkX)) {
    drag.tilt = 0;
    drag.x = drag.parkX;
    drag.y = drag.parkY;
    writeGhost(drag.ghost, drag.x, drag.y, drag);
  }
  if (overBin && drag.kind === 'image') {
    await settleIntoBin(drag, deps);
    finishDrag(drag, deps);
    if (ids.length) await moveImagesToTrash(deps.document, source, ids, deps);
    return;
  }
  if (overBin && drag.kind === 'project') {
    await settleIntoBin(drag, deps);
    finishDrag(drag, deps);
    deleteProjectWithConfirm(source, deps);
    return;
  }
  if (target.kind === 'project' && target.el) {
    fadeGhost(drag, deps);
    finishDrag(drag, deps);
    await moveToProject(deps.document, source, target.el, ids, deps);
    return;
  }
  returnGhost(drag, deps);
}

/**
 * W3.1: a selected, deletable annotation box owns the Delete key. `keyboard.js`
 * removes that box; the image list must keep the image.
 * @returns {boolean}
 */
function hasDeletableBoxSelected() {
  const indices = /** @type {number[] | undefined} */ (app.getSelectedIndices?.());
  const boxes = /** @type {Array<{ frozen?: boolean }> | undefined} */ (app.AppState?.boxes);
  if (!indices || !boxes) return false;
  return indices.some((i) => {
    const box = boxes[i];
    return !!box && !box.frozen;
  });
}

/**
 * @param {HTMLElement | null} container
 * @param {(row: HTMLElement, event: KeyboardEvent) => void} handler
 * @param {string} [selector]
 * @param {(() => boolean) | null} [guard]
 */
function bindKeyboard(container, handler, selector = ROW_SELECTOR, guard = null) {
  if (!container) return;
  container.addEventListener('keydown', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const row = /** @type {HTMLElement | null} */ (target.closest(selector));
    if (!row || !container.contains(row)) return;
    if (event.key !== 'Delete' || event.altKey || event.ctrlKey || event.metaKey) return;
    if (guard && guard()) return;
    event.preventDefault();
    event.stopPropagation();
    handler(row, event);
  });
}

/**
 * @param {Document} doc
 * @returns {HTMLElement}
 */
function buildLiveRegion(doc) {
  const live = doc.createElement('div');
  live.className = 'c-live-region';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  doc.body.appendChild(live);
  return live;
}

/**
 * Install the gesture. Idempotent: a second call does nothing.
 * @param {DragDeps} [rawDeps]
 */
export function installDragTrash(rawDeps = {}) {
  const doc = rawDeps.document || document;
  const bin = rawDeps.bin || doc.getElementById('trashToggleBtn');
  if (!bin || doc.body.dataset.dragTrash === '1') return;

  /** @type {DragDeps & { document: Document, bin: HTMLElement, scroller: HTMLElement | null, live: HTMLElement }} */
  const deps = {
    ...rawDeps,
    document: doc,
    bin,
    scroller: rawDeps.scroller || /** @type {HTMLElement | null} */ (doc.querySelector('.sidebar-body')),
    live: rawDeps.live || buildLiveRegion(doc),
  };
  doc.body.dataset.dragTrash = '1';

  /** @type {DragState | null} */
  let drag = null;
  let suppressClick = false;

  /** @param {DragState} state */
  function cleanup(state) {
    if (state.holdTimer) window.clearTimeout(state.holdTimer);
    if (state.wasDraggable) {
      // A press that ended as a click never reached startDrag(); put the native
      // drag attribute back so the legacy cross-project HTML5 move still works.
      state.row.draggable = true;
      state.wasDraggable = false;
    }
    try {
      state.row.releasePointerCapture(state.pointerId);
    } catch (err) {
      // already released
    }
  }

  /** @param {PointerEvent} event */
  function onPointerDown(event) {
    if (drag || event.button !== 0 || !event.isPrimary) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('button, a, input, label, select, textarea')) return;
    const row = /** @type {HTMLElement | null} */ (target.closest(ROW_SELECTOR));
    if (!row || row.classList.contains('trash-row')) return;
    const kind = rowKind(row);
    const box = row.getBoundingClientRect();
    const ids = kind === 'image' ? draggedIds(row) : [];
    if (kind === 'image' && !ids.length) return;

    drag = {
      row,
      kind,
      pointerId: event.pointerId,
      pointerType: event.pointerType === 'touch' ? 'touch' : 'mouse',
      startX: event.clientX,
      startY: event.clientY,
      grabX: event.clientX - box.left,
      grabY: event.clientY - box.top,
      anchorX: 0,
      anchorY: 0,
      rawX: event.clientX,
      rawY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      lastT: performance.now(),
      vx: 0,
      started: false,
      reduced: prefersReducedMotion(),
      tilt: 0,
      scroll: 0,
      raf: 0,
      holdTimer: 0,
      ghost: null,
      hotRow: null,
      parkX: Number.NaN,
      parkY: Number.NaN,
      lidOpen: false,
      wasDraggable: row.draggable,
      touchGuards: null,
      ids,
      count: Math.max(1, ids.length),
    };

    // Take the row out of the native HTML5 path immediately, not when the
    // pointer crosses the 6px threshold: the browser starts its own drag at
    // ~5px and then stops sending pointermove, so a slow drag (4px steps) never
    // reached startDrag() and the W6 ghost never appeared. Restored in
    // finishDrag() or cleanup().
    if (row.draggable) row.draggable = false;

    try {
      row.setPointerCapture(event.pointerId);
    } catch (err) {
      // Capture is an optimisation; the document listeners still work.
    }

    if (drag.pointerType === 'touch') {
      // Long-press starts the drag on touch, so a normal vertical swipe still
      // scrolls the list instead of grabbing a row.
      drag.holdTimer = window.setTimeout(() => {
        if (!drag || drag.started) return;
        startDrag(drag, deps);
        suppressClick = true;
      }, HOLD_MS);
    }
  }

  /** @param {PointerEvent} event */
  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const moved = Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY);
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    drag.vx = ((event.clientX - drag.rawX) / dt) * 1000;
    drag.lastT = now;
    drag.rawX = event.clientX;
    drag.rawY = event.clientY;

    if (!drag.started) {
      if (drag.holdTimer && moved > 12) {
        // The browser owns this gesture: it is a scroll, not a drag.
        const state = drag;
        window.clearTimeout(state.holdTimer);
        state.holdTimer = 0;
        cleanup(state);
        drag = null;
        return;
      }
      if (drag.pointerType === 'touch') return;
      if (!exceedsThreshold(event.clientX - drag.startX, event.clientY - drag.startY)) return;
      startDrag(drag, deps);
      suppressClick = true;
    }
    event.preventDefault();
    if (!drag.reduced) drag.tilt = tiltForVelocity(drag.vx);

    if (deps.scroller) {
      const area = deps.scroller.getBoundingClientRect();
      drag.scroll = edgeScrollSpeed(event.clientY, area.top, area.bottom, EDGE_ZONE);
    }
  }

  /** @param {PointerEvent} event */
  function onPointerUp(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const current = drag;
    if (!current.started) {
      cleanup(current);
      drag = null;
      return;
    }
    event.preventDefault();
    cleanup(current);
    drag = null;
    void drop(current, deps);
    window.setTimeout(() => { suppressClick = false; }, 400);
  }

  function onPointerCancel() {
    if (!drag) return;
    const current = drag;
    cleanup(current);
    drag = null;
    if (current.started) returnGhost(current, deps);
  }

  /** @param {KeyboardEvent} event */
  function onKeyDown(event) {
    if (!drag || !drag.started) return;
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    const current = drag;
    cleanup(current);
    drag = null;
    returnGhost(current, deps);
  }

  /** @param {HTMLElement | null} list */
  function installList(list) {
    if (!list) return;
    list.addEventListener('pointerdown', onPointerDown);
    // S3/W4: `.img-thumb` is an `<img>`, so a press on it would start Chrome's
    // native image drag and the app's pointer drag would never begin. The row
    // body keeps its legacy HTML5 drag for cross-project moves.
    list.addEventListener('dragstart', (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.img-thumb')) event.preventDefault();
    }, true);
    list.addEventListener('click', (event) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  }

  installList(doc.getElementById('imageListInner'));
  installList(doc.getElementById('projects'));
  // Gesture listeners live on the document: a background list refresh may
  // replace the source row mid-drag, and a row-bound listener would leak the
  // drag state forever. Pointer capture keeps the stream flowing.
  doc.addEventListener('pointermove', onPointerMove);
  doc.addEventListener('pointerup', onPointerUp);
  doc.addEventListener('pointercancel', onPointerCancel);
  doc.addEventListener('keydown', onKeyDown);

  bindKeyboard(doc.getElementById('imageListInner'), (row, event) => {
    if (event.shiftKey) return; // the permanent flow below owns Shift+Delete
    void moveImagesToTrash(doc, row, draggedIds(row), deps);
  }, IMAGE_SELECTOR, hasDeletableBoxSelected);

  bindKeyboard(doc.getElementById('projects'), (row) => {
    if (row.dataset.projectId) deleteProjectWithConfirm(row, deps);
  });

  doc.getElementById('imageListInner')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Delete' || !event.shiftKey) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const row = /** @type {HTMLElement | null} */ (target.closest(IMAGE_SELECTOR));
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    const id = Number(row.dataset.imageId);
    if (Number.isFinite(id)) app.permanentDelete?.(id, rowLabel(row));
  });
}
