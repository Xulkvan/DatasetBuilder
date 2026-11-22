// @ts-check
/**
 * Screen 7 — toast host.
 *
 * `createToaster` is mounted once. The legacy `#status` pill stays in place
 * (W3 owns its motion and retirement), so no message is sent to both channels
 * and nothing is announced twice. Screens that already call `setStatus` keep
 * doing so; W3/W6 will route new undoable actions through `showToast`.
 */
import { createToaster } from '../../components/toast.js';
import { tr } from './legacy.js';

const toaster = createToaster({}, { t: tr });

/**
 * @param {import('../../components/toast.js').ToastOptions} toast
 * @returns {() => void}
 */
export function showToast(toast) {
  return toaster.show(toast);
}

export function installToaster() {
  // Mounting happens at module evaluation; this function exists so the wiring
  // reads like the other screens and future callers have one entry point.
  return toaster;
}
