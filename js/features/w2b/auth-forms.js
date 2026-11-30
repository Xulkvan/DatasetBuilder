// @ts-check
/**
 * Screen 5 — auth forms.
 *
 * Defect #5 was structural: the login fields had no `<label>`, no `name`, and
 * the password sat outside a `<form>`. The login dialog is rebuilt with
 * `createField` (real `<label for>`, `id`, `name`) inside one `<form>`; the
 * profile / password / setup / new-user forms keep their ids and controllers
 * but gain labels and a form boundary so the browser stops reporting form
 * issues. `js/main.js` keeps owning the requests.
 */
import { createField } from '../../components/field.js';
import { tr } from './legacy.js';

const deps = { t: tr };

/** @param {string} formId @param {string} action */
function wireFormSubmit(formId, action) {
  const form = document.getElementById(formId);
  if (!form) return;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const button = /** @type {HTMLButtonElement | null} */ (
      document.querySelector(`[data-action="${action}"]`)
    );
    button?.click();
  });
}

function installLogin() {
  const form = document.getElementById('loginForm');
  const fields = document.getElementById('loginFields');
  if (!form || !fields) return;
  if (fields.childElementCount > 0) return;

  const user = createField(
    {
      id: 'loginUsername',
      type: 'text',
      name: 'username',
      labelKey: 'login.username',
      autocomplete: 'username',
      placeholderKey: 'login.username',
    },
    deps,
  );
  const password = createField(
    {
      id: 'loginPassword',
      type: 'password',
      name: 'password',
      labelKey: 'login.password',
      autocomplete: 'current-password',
      placeholderKey: 'login.password',
    },
    deps,
  );
  fields.append(user.root, password.root);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const button = /** @type {HTMLButtonElement | null} */ (
      document.querySelector('#loginModal [data-action="submitLogin"]')
    );
    button?.click();
  });
}

function installProfileForm() {
  wireFormSubmit('profileForm', 'submitProfile');
}

function installPasswordForm() {
  wireFormSubmit('changePasswordForm', 'submitChangePassword');
}

export function installAuthForms() {
  installLogin();
  installProfileForm();
  installPasswordForm();
}
