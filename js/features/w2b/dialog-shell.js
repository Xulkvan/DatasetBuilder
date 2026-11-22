// @ts-check
/**
 * Mount a kit dialog shell into the legacy modal stack.
 *
 * `js/ui.js` already owns the stack, the focus trap and focus return. The kit
 * shell contributes geometry and structure; the legacy `#id.open` contract
 * contributes behaviour. One stack, no second dialog system.
 */

/**
 * @param {{ root: HTMLElement }} shell
 * @param {string} legacyId
 * @param {HTMLElement} previous the legacy backdrop this shell replaces
 * @returns {HTMLElement}
 */
export function mountLegacyDialog(shell, legacyId, previous) {
  const root = shell.root;
  root.id = legacyId;
  root.classList.add('is-legacy-stack');
  root.hidden = false;
  if (root.parentNode !== document.body) document.body.appendChild(root);
  if (previous !== root) previous.remove();
  return root;
}
