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
 */
import { pdb } from './legacy.js';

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
    // One frame: the click handler flips `viewMode` and re-renders the list.
    requestAnimationFrame(() => {
      if (typeof pdb.selectImage === 'function') void pdb.selectImage(id);
    });
  };
  restore();
  new MutationObserver(restore).observe(btn, {
    attributes: true,
    attributeFilter: ['aria-pressed'],
  });
}
