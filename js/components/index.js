// @ts-check
/**
 * DatasetBuilder 16 component kit.
 *
 * Every factory is a pure DOM builder: no globals are created, dependencies
 * (translator, document, focus trap) are injected, and the visual contract
 * lives in `css/components.css` as one `.c-*` block per component.
 *
 * Shared rules
 * ------------
 * - Text: `labelKey` (i18n) or `label` (already translated). The factory sets
 *   `data-i18n` so `applyI18nToDOM()` can refresh a live locale switch.
 * - Tooltip: `tooltipKey` / `tooltip` → `data-tooltip`; never `title`.
 * - Icon-only: `ariaLabelKey` / `ariaLabel` is mandatory (`icon-button.js`).
 * - Focus trap: inject `focusTrap` from `js/ui.js`; the kit never builds a
 *   second dialog stack.
 *
 * Components without a W2a consumer yet (`segmented`, `switch`, `toast`,
 * `sheet`, `modal`, `popover`) are shipped with the same contract so W2b can
 * migrate screens without inventing new styling.
 */
export { createButton, setPressed, setBusy } from './button.js';
export { createIconButton, setIconButtonCount } from './icon-button.js';
export { createField } from './field.js';
export { createSelect } from './select.js';
export { createSegmented } from './segmented.js';
export { createSwitch } from './switch.js';
export { createPopover } from './popover.js';
export { attachTooltip, removeTooltip, ensureName } from './tooltip.js';
export { createModal, createDialogShell } from './modal.js';
export { createSheet } from './sheet.js';
export { createToaster } from './toast.js';
export { createEmptyState } from './empty-state.js';
