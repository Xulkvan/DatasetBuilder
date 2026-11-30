// @ts-check
/**
 * One chrome row per annotation box (W3.3, items 15 and 16).
 *
 * A box used to spray three absolutely positioned chips around its frame: the
 * confidence label at the top-left, the behaviour badge mid-top and the animal
 * id at the top-right, each scaling on its own. On a box at the top edge they
 * were clipped, and on a narrow box they overlapped the handles.
 *
 * Now every box carries a single `.box-chrome` row — label, behaviour icon,
 * id — that scales once from the box origin. Near the top edge the row moves
 * *inside* the frame (`chrome-inside`) so it never leaves the viewport. The
 * row is `pointer-events: none`; only the behaviour chip is a (tooltip-only)
 * pointer target, so the interior of the box stays free for drawing.
 *
 * Pure DOM creation with explicit deps: no globals, no imports from `main.js`.
 */
import { behaviorIconId } from './behavior-icons.js';

/** @typedef {(key: string) => string} Translate */
/** @typedef {{ labelText: string, behavior?: string | null, animalId?: number | null, t: Translate }} ChromeInput */
/** @typedef {{ y: number }} BoxTop */
/** @typedef {{ padY: number }} CropLike */

/** Boxes whose top edge is closer than this to the visible image top get inside chrome. */
export const CHROME_INSIDE_PX = 30;

/**
 * The visible image top in 640-stage pixels. `docs/IMAGE-PIPELINE.md`: the
 * viewport shows the display crop, so the stage content starts at `padY` minus
 * the current pan. This is what "at the top edge" means for a letterboxed image.
 * @param {CropLike | null | undefined} crop
 * @param {number} panY
 * @param {number} zoom
 * @returns {number}
 */
export function visibleTopPx(crop, panY, zoom) {
  const z = Number(zoom) || 1;
  return (crop ? Number(crop.padY) : 0) - Number(panY) / z;
}

/**
 * `chrome-inside` threshold. It is measured from the **visible crop top**
 * (`visibleTopPx`), not from the raw stage top: the display asset is cropped
 * (`docs/IMAGE-PIPELINE.md`), so the plan's literal `b.y * 640 < 30` is only
 * equivalent when `padY = 0`. Owner-approved 2026-11-27; do not change.
 * @param {BoxTop | null | undefined} box
 * @param {number} [topPx] visible image top in stage pixels (`visibleTopPx`)
 * @returns {boolean}
 */
export function chromeIsInside(box, topPx = 0) {
  return !!box && Number(box.y) * 640 - Number(topPx) < CHROME_INSIDE_PX;
}

/**
 * @param {string} className
 * @returns {HTMLElement}
 */
function span(className) {
  const el = document.createElement('span');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/**
 * @param {HTMLElement} chrome
 * @param {string} className
 * @returns {HTMLElement | null}
 */
function find(chrome, className) {
  return /** @type {HTMLElement | null} */ (chrome.querySelector(`.${className}`));
}

/**
 * Build the chrome row for a box. The caller appends it to the `.box` element;
 * `updateBoxChrome` owns every later change.
 * @param {ChromeInput} input
 * @returns {HTMLElement}
 */
export function createBoxChrome(input) {
  const chrome = document.createElement('div');
  chrome.className = 'box-chrome';
  chrome.setAttribute('aria-hidden', 'true');
  const label = span('box-label');
  chrome.appendChild(label);
  updateBoxChrome(chrome, input);
  return chrome;
}

/**
 * Update the row in place: label text, behaviour icon + tooltip, id text, and
 * the presence of each chip. Never rebuilds the `.box`.
 * @param {HTMLElement | null} chrome
 * @param {ChromeInput} input
 * @returns {void}
 */
export function updateBoxChrome(chrome, input) {
  if (!chrome) return;
  const label = find(chrome, 'box-label');
  if (label) label.textContent = input.labelText;

  const href = behaviorIconId(input.behavior);
  const oldBadge = find(chrome, 'box-beh-badge');
  if (!href) {
    if (oldBadge) oldBadge.remove();
  } else {
    const badge = oldBadge || span('box-beh-badge');
    if (!oldBadge) {
      // W3.3: the chip is a tooltip target, not a control. Without this the
      // browser's default mousedown focuses the `.box` (tabindex 0) and its
      // focus listener selects the box — the chip must never do that.
      badge.addEventListener('pointerdown', (event) => event.preventDefault());
    }
    const name = input.t(`behavior.${input.behavior}`);
    badge.dataset.beh = String(input.behavior);
    badge.dataset.tooltip = name;
    badge.innerHTML = `<svg class="c-icon c-icon--14"><use href="${href}"/></svg>`;
    const aid = find(chrome, 'box-aid-badge');
    chrome.insertBefore(badge, aid);
  }

  const oldAid = find(chrome, 'box-aid-badge');
  if (input.animalId == null) {
    if (oldAid) oldAid.remove();
  } else {
    const aid = oldAid || span('box-aid-badge');
    aid.textContent = `#${input.animalId}`;
    if (aid.parentNode !== chrome) chrome.appendChild(aid);
  }
}
