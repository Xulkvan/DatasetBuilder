// @ts-check
/**
 * W2a screen wiring — the only entry point `js/main.js` imports.
 *
 * Thin by design: each responsibility lives in `./w2a/*` (one file, one job) so
 * ten migrated screens cannot turn into a second monolith. Scope is the three
 * migrated surfaces (sidebar rows, toolbar, attribute bar) and the four
 * behaviour fixes that ship with them.
 *
 * Loaded for its side effects (`import './features/w2a.js'`), so it installs
 * before the first fetch and boots on DOMContentLoaded. One import line, no
 * new globals.
 */
import { installRequestDedupe } from './request-dedupe.js';
import { installAccessibleNames } from './w2a/accessible-names.js';
import { installAttrBar } from './w2a/attr-bar.js';
import { installKeyboardGuard } from './w2a/keyboard-guard.js';
import { installListFocusFollow } from './list-focus-follow.js';
import { installListKeyboard } from './w2a/list-keyboard.js';
import { installSaveIndicator } from './w2a/save-indicator.js';
import { installSelectionRestore } from './w2a/selection-restore.js';
import { installSidebarRows } from './w2a/sidebar-rows.js';

function boot() {
  installSaveIndicator();
  installAccessibleNames();
  installSidebarRows();
  installListKeyboard();
  installListFocusFollow();
  installAttrBar();
  installSelectionRestore();
  installKeyboardGuard();
}

// Installed at import time: `main.js` is evaluated after its imports, so this
// wrap is in place before the first bootstrap request.
installRequestDedupe();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
