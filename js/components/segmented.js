// @ts-check
/**
 * `c-segmented` — radio group with a matched-geometry thumb.
 *
 * Semantics are a real radiogroup: one Tab stop, arrow keys move the
 * selection, Space/Enter selects. The thumb is positioned from the selected
 * button's offset so it lands exactly on any label width; it slides with
 * `--dur-normal` and disappears under `prefers-reduced-motion`.
 *
 * @example
 * const { root, setValue } = createSegmented({
 *   labelKey: 'settings.theme', value: 'auto',
 *   items: [{ value: 'light', labelKey: 'settings.light' }, { value: 'dark', labelKey: 'settings.dark' }],
 *   onChange: setThemeMode,
 * });
 */
import { classes, getDocument, setLabel, translate } from './_shared.js';

/**
 * @typedef {import('./_shared.js').Deps} Deps
 * @typedef {Object} SegmentItem
 * @property {string} value
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {string} [icon] sprite id, optional
 * @property {Record<string, string>} [data] extra data-* values (legacy bridges)
 * @property {boolean} [disabled]
 * @typedef {Object} SegmentedOptions
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {Array<SegmentItem>} items
 * @property {string} [value]
 * @property {'sm' | 'md'} [size]
 * @property {boolean} [disabled]
 * @property {(value: string) => void} [onChange]
 */

/**
 * @param {SegmentedOptions} options
 * @param {Deps} [deps]
 * @returns {{ root: HTMLDivElement, setValue: (value: string) => void, getValue: () => string }}
 */
export function createSegmented(options, deps = {}) {
  const d = getDocument(deps);
  const root = d.createElement('div');
  root.className = classes('c-segmented', [options.size === 'sm' && 'c-segmented--sm']);
  root.setAttribute('role', 'radiogroup');
  if (options.labelKey) {
    root.setAttribute('data-i18n-aria-label', options.labelKey);
    root.setAttribute('aria-label', translate(deps, options.labelKey, options.label || ''));
  } else if (options.label) {
    root.setAttribute('aria-label', options.label);
  }

  const thumb = d.createElement('span');
  thumb.className = 'c-segmented__thumb';
  thumb.setAttribute('aria-hidden', 'true');
  root.appendChild(thumb);

  /** @type {HTMLButtonElement[]} */
  const buttons = [];
  let current = options.value || options.items[0]?.value || '';

  const sync = () => {
    for (const btn of buttons) {
      const on = btn.dataset.value === current;
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-checked', String(on));
      btn.tabIndex = on ? 0 : -1;
    }
    const selected = buttons.find((b) => b.dataset.value === current);
    if (selected) {
      thumb.style.width = `${selected.offsetWidth}px`;
      thumb.style.transform = `translateX(${selected.offsetLeft}px)`;
      thumb.classList.add('is-ready');
    }
  };

  const setValue = (/** @type {string} */ value, /** @type {boolean} */ emit = false) => {
    if (!buttons.some((b) => b.dataset.value === value)) return;
    current = value;
    sync();
    if (emit) options.onChange?.(value);
  };

  options.items.forEach((item, index) => {
    const btn = d.createElement('button');
    btn.type = 'button';
    btn.className = 'c-segmented__item';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', 'false');
    btn.dataset.value = item.value;
    if (item.data) {
      for (const [name, value] of Object.entries(item.data)) btn.dataset[name] = value;
    }
    btn.disabled = Boolean(item.disabled) || Boolean(options.disabled);
    setLabel(btn, { text: item.label, textKey: item.labelKey }, deps);
    if (item.icon) {
      const svg = d.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'c-icon c-icon--14');
      svg.setAttribute('aria-hidden', 'true');
      const use = d.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', `#${item.icon}`);
      svg.appendChild(use);
      btn.prepend(svg);
    }
    btn.addEventListener('click', (event) => {
      // The segmented control owns its own selection: stop the legacy delegated
      // click handlers on the former `.segmented` wrapper from acting twice.
      event.stopPropagation();
      setValue(item.value, true);
    });
    btn.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const enabled = buttons.filter((b) => !b.disabled);
      const at = enabled.indexOf(btn);
      let next = at;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = enabled.length - 1;
      else {
        const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
        next = (at + step + enabled.length) % enabled.length;
      }
      const target = enabled[next];
      if (target) {
        setValue(target.dataset.value || '', true);
        target.focus();
      }
    });
    buttons.push(btn);
    root.appendChild(btn);
    void index;
  });

  // The thumb needs layout; run once after insertion and again when the
  // element's size changes (sidebar collapse, modal resize).
  queueMicrotask(sync);
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => sync());
    ro.observe(root);
  }
  return { root, setValue: (value) => setValue(value), getValue: () => current };
}
