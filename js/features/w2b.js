// @ts-check
/**
 * W2b screen wiring — the only entry point `js/main.js` imports.
 *
 * Thin by design: each screen lives in `./w2b/*` (one file, one job). Scope is
 * screens 4–7 of `docs/16.0.0-plan.md` §3b: settings sheet, auth forms,
 * export/import, and the toast host. W3 motion, W4 copy and W6 drag are not
 * touched here.
 *
 * Loaded for its side effects (`import './features/w2b.js'`), so it installs
 * before `main.js` binds its own listeners on DOMContentLoaded.
 */
import { installAuthForms } from './w2b/auth-forms.js';
import { installExportImport } from './w2b/export-import.js';
import { installMenus } from './w2b/menus.js';
import { installSettingsSheet } from './w2b/settings-sheet.js';
import { installToaster } from './w2b/toaster.js';

function boot() {
  installToaster();
  installMenus();
  installSettingsSheet();
  installAuthForms();
  installExportImport();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
