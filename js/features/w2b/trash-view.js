// @ts-check
/**
 * Screen — trash view.
 *
 * `main.js` already owns the trash data, the restore/permanent-delete actions
 * and the selected-image round-trip (W2a). This module only applies the kit to
 * the rendered result: the `c-row` action contract comes from the shared row
 * decorator, and the plain-text empty state becomes `c-empty-state`. Strings
 * and counters stay with W4.
 */
import { createEmptyState } from '../../components/empty-state.js';
import { tr } from './legacy.js';

const deps = { t: tr };

/**
 * @param {HTMLElement} inner
 * @param {HTMLElement | null} section
 */
function ensureEmptyState(inner, section) {
  if (!section?.classList.contains('trash-mode')) return;
  if (inner.querySelector('.img-row')) return;
  if (inner.querySelector('.c-empty-state')) return;
  const legacy = inner.firstElementChild;
  if (!legacy) return;
  const empty = createEmptyState(
    { icon: 'i-trash', titleKey: 'sidebar.images.empty.trash', compact: true },
    deps,
  );
  legacy.replaceWith(empty);
}

export function installTrashView() {
  const inner = document.getElementById('imageListInner');
  const section = document.getElementById('imagesSection');
  if (!inner || !section) return;

  const sync = () => ensureEmptyState(inner, section);
  new MutationObserver(sync).observe(inner, { childList: true });
  new MutationObserver(sync).observe(section, {
    attributes: true,
    attributeFilter: ['class'],
  });
  sync();
}
