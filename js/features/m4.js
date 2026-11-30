// @ts-check
/**
 * M4 wiring — motion system and drag-to-trash (`docs/16.0.0-plan.md` §4, §7).
 *
 * One entry point imported from `js/main.js` (a single line, no growth of the
 * monolith). Behaviour lives in `./drag-trash.js` and `./view-transition.js`;
 * this file only passes the shared toast host and boots in order.
 *
 * The motion system itself (`js/motion.js`) is a library, not a screen: it has
 * nothing to install.
 */
import { installDragTrash } from './drag-trash.js';
import { installViewTransition } from './view-transition.js';
import { showToast } from './w2b/toaster.js';

function boot() {
  installViewTransition();
  installDragTrash({ toast: showToast });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
