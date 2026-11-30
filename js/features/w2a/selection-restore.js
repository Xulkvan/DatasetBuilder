// @ts-check
/**
 * Trash round-trip keeps the selected image (baseline defect #9).
 *
 * `toggleTrash()` clears the current image on the way into the trash, so coming
 * back leaves nothing selected and `#attrBar` hidden. The id is snapshotted
 * synchronously in the capture phase (a fast round-trip cannot lose it to
 * observer timing) and restored when `updateSectionUI()` reports
 * `aria-pressed="false"` again, which happens after `viewMode` is back to
 * `main`.
 *
 * Restore waits for the row. Leaving the trash flips `aria-pressed` *before*
 * `loadProjects()` re-fetches the main list, so selecting on the next frame
 * would run `selectImage()` while `allImages` still holds the trash entries:
 * its `meta` lookup fails, the W5 viewport falls back to the full 640×640
 * frame, and the crop is never re-applied because the list loads afterwards.
 * The row only exists once the new list is rendered, so it is the signal that
 * the metadata is available.
 */
import { pdb } from './legacy.js';

const RESTORE_TIMEOUT_FRAMES = 180; // ~3s at 60Hz; the list load failed

export function installSelectionRestore() {
  const btn = document.getElementById('trashToggleBtn');
  if (!btn) return;
  /** @type {string | number | null} */
  let savedId = null;
  let pending = false;
  let leaving = false;

  btn.addEventListener('click', () => {
    if (btn.getAttribute('aria-pressed') === 'true') {
      // Leaving the trash: remembered synchronously.
      if (pending) leaving = true;
      return;
    }
    const id = pdb.State?.currentImageId;
    // Keep the original type: the legacy list compares ids with `===`, so a
    // numeric id turned into a string would stop the row from highlighting.
    if (typeof id === 'number' || typeof id === 'string') {
      savedId = id;
      pending = true;
      leaving = false;
    }
  }, true);

  const restore = () => {
    if (!pending || !leaving) return;
    if (btn.getAttribute('aria-pressed') === 'true') return;
    pending = false;
    leaving = false;
    const id = savedId;
    savedId = null;
    if (id == null) return;
    const current = pdb.State?.currentImageId;
    if (current != null && String(current) === String(id)) return;
    const row = `.img-row[data-image-id="${String(id).replace(/["\\]/g, '\\$&')}"]:not(.row-leaving)`;
    let frames = 0;
    const select = () => {
      if (typeof pdb.selectImage === 'function') void pdb.selectImage(id);
    };
    const attempt = () => {
      if (!btn.isConnected) return;
      // The primary path: the main list is rendered, so `allImages` has the
      // metadata `selectImage()` needs for the crop.
      if (document.querySelector(row)) { select(); return; }
      // Fallback: a filter can hide the restored row. The list still has to be
      // fetched before selecting, so give the load its time and then act.
      if (++frames > RESTORE_TIMEOUT_FRAMES) { select(); return; }
      requestAnimationFrame(attempt);
    };
    requestAnimationFrame(attempt);
  };
  restore();
  new MutationObserver(restore).observe(btn, {
    attributes: true,
    attributeFilter: ['aria-pressed'],
  });
}
