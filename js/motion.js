// @ts-check
/**
 * Motion system (W3).
 *
 * One place that knows durations, curves, reduced motion and FLIP. Components
 * ask for a token name (`'lift'`, `'out'`) instead of writing a millisecond
 * value, so `docs/design/motion-spec.md` stays the source of truth and a token
 * change lands everywhere at once.
 *
 * Rules this module enforces for its callers:
 * - `transform`, `opacity` and `filter` only. WAAPI is used so a running
 *   animation can be cancelled and reversed from its current value.
 * - `prefers-reduced-motion: reduce` is a complete mode: durations collapse,
 *   travel is removed, opacity still explains the change.
 * - No globals. `document`/`window` are read lazily so node tests can inject
 *   fakes.
 *
 * @typedef {{ left: number, top: number }} RectPoint
 * @typedef {Record<string, string | number | null>} MotionFrame
 * @typedef {Object} MotionEnv
 * @property {Document | null} [doc]
 * @property {Window | { matchMedia?: (query: string) => { matches: boolean } }} [win]
 * @typedef {Object} AnimateOptions
 * @property {string | number} [duration] token name or milliseconds
 * @property {string} [ease] token name
 * @property {number} [delay]
 * @property {FillMode} [fill]
 * @property {MotionEnv['doc']} [doc]
 * @property {MotionEnv['win']} [win]
 * @property {'fade' | 'none'} [reduced] what to do under reduced motion
 * @property {boolean} [reducedMotion]
 * @typedef {Object} FlipOptions
 * @property {string | number} [duration] token name or milliseconds
 * @property {string} [ease] token name
 * @property {MotionEnv['doc']} [doc]
 * @property {MotionEnv['win']} [win]
 */

/** Duration tokens and their spec values (used only when CSS is unavailable). */
const DURATION_TOKENS = /** @type {const} */ ({
  instant: '--dur-instant',
  fast: '--dur-fast',
  normal: '--dur-normal',
  lift: '--dur-lift',
  slow: '--dur-slow',
  story: '--dur-story',
});

/** @type {Record<string, number>} */
const DURATION_FALLBACK = {
  instant: 80,
  fast: 120,
  normal: 180,
  lift: 240,
  slow: 320,
  story: 480,
};

/** @type {Record<string, string>} */
const EASE_TOKENS = {
  out: '--ease-out',
  in: '--ease-in',
  standard: '--ease-standard',
  emphasized: '--ease-emphasized',
  spring: '--ease-spring',
};

/** @type {Record<string, string>} */
const EASE_FALLBACK = {
  out: 'cubic-bezier(0, 0, 0.2, 1)',
  in: 'cubic-bezier(0.4, 0, 1, 1)',
  standard: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
  emphasized: 'cubic-bezier(0.2, 0, 0, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
const REDUCED_MAX_MS = 80;

/** @param {MotionEnv['doc']} [doc] @returns {Document | null} */
function pickDocument(doc) {
  if (doc) return doc;
  return typeof document === 'undefined' ? null : document;
}

/** @param {MotionEnv['win']} [win] */
function pickWindow(win) {
  if (win) return win;
  return typeof window === 'undefined' ? null : window;
}

/**
 * Read a custom property from the cascade, falling back to the inline style
 * (which is what a test double exposes).
 * @param {Document} doc
 * @param {string} token
 * @returns {string}
 */
function tokenValue(doc, token) {
  try {
    const view = doc.defaultView;
    if (view && typeof view.getComputedStyle === 'function') {
      const computed = view.getComputedStyle(doc.documentElement)
        .getPropertyValue(token);
      if (computed) return computed.trim();
    }
    const inline = doc.documentElement.style.getPropertyValue(token);
    return inline ? inline.trim() : '';
  } catch (err) {
    return '';
  }
}

/**
 * `180ms` / `0.24s` -> milliseconds.
 * @param {string} value
 * @returns {number}
 */
function parseTime(value) {
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number)) return 0;
  return value.trim().endsWith('ms') ? number : number * 1000;
}

/**
 * Resolve a duration token to milliseconds.
 * @param {string} [name] token name, default `normal`
 * @param {MotionEnv['doc']} [doc]
 * @returns {number}
 */
export function duration(name = 'normal', doc) {
  const key = Object.prototype.hasOwnProperty.call(DURATION_TOKENS, name)
    ? name : 'normal';
  const fallback = DURATION_FALLBACK[key] ?? DURATION_FALLBACK.normal ?? 180;
  const root = pickDocument(doc);
  if (!root) return fallback;
  const raw = tokenValue(root, DURATION_TOKENS[/** @type {keyof DURATION_TOKENS} */ (key)]);
  const parsed = raw ? parseTime(raw) : 0;
  return parsed > 0 ? parsed : fallback;
}

/**
 * Resolve an easing token to a CSS timing function.
 * @param {string} [name] token name, default `out`
 * @param {MotionEnv['doc']} [doc]
 * @returns {string}
 */
export function ease(name = 'out', doc) {
  const key = Object.prototype.hasOwnProperty.call(EASE_TOKENS, name)
    ? name : 'out';
  const root = pickDocument(doc);
  if (root) {
    const raw = tokenValue(root, EASE_TOKENS[key] || EASE_TOKENS.out || '');
    if (raw) return raw;
  }
  return EASE_FALLBACK[key] || EASE_FALLBACK.out || 'ease-out';
}

/**
 * @param {MotionEnv['win']} [win]
 * @returns {boolean}
 */
export function prefersReducedMotion(win) {
  const view = pickWindow(win);
  if (!view || typeof view.matchMedia !== 'function') return false;
  try {
    return view.matchMedia(REDUCED_QUERY).matches === true;
  } catch (err) {
    return false;
  }
}

/**
 * @param {MotionFrame[]} frames
 * @returns {MotionFrame[] | null} opacity-only frames, or null when the motion
 *   carries nothing but travel
 */
function fadeOnly(frames) {
  if (!frames.length) return null;
  let previous = 0;
  const out = [];
  for (const frame of frames) {
    const value = frame.opacity;
    if (typeof value === 'number') {
      previous = value;
      out.push({ opacity: value });
    } else if (value == null) {
      out.push({ opacity: previous });
    } else {
      return null;
    }
  }
  return out;
}

/**
 * Animate an element with the shared tokens.
 * @param {Element} el
 * @param {MotionFrame[]} frames
 * @param {AnimateOptions} [opts]
 * @returns {Animation | null}
 */
export function animate(el, frames, opts = {}) {
  if (!el || typeof el.animate !== 'function') return null;
  const doc = pickDocument(opts.doc);
  const reduced = opts.reducedMotion ?? prefersReducedMotion(opts.win);
  const ms = typeof opts.duration === 'number'
    ? opts.duration
    : duration(opts.duration || 'normal', doc);

  if (reduced) {
    if (opts.reduced === 'none') return null;
    const faded = fadeOnly(frames);
    if (!faded) return null;
    return el.animate(faded, {
      duration: Math.min(ms, REDUCED_MAX_MS),
      easing: ease(opts.ease || 'out', doc),
      fill: opts.fill || 'both',
    });
  }

  /** @type {KeyframeAnimationOptions} */
  const options = {
    duration: ms,
    easing: ease(opts.ease || 'out', doc),
    fill: opts.fill || 'both',
  };
  if (opts.delay) options.delay = opts.delay;
  return el.animate(frames, options);
}

/**
 * Record the position of every row before a list rebuild.
 * @param {ParentNode | null} root
 * @param {string} selector
 * @returns {Map<Element, RectPoint>}
 */
export function captureRects(root, selector) {
  /** @type {Map<Element, RectPoint>} */
  const rects = new Map();
  if (!root || typeof root.querySelectorAll !== 'function') return rects;
  for (const el of root.querySelectorAll(selector)) {
    const box = el.getBoundingClientRect();
    rects.set(el, { left: box.left, top: box.top });
  }
  return rects;
}

/**
 * FLIP: rows that survived a list rebuild slide from their old position to the
 * new one. Only `transform` animates; layout has already happened by now.
 * @param {Map<Element, RectPoint>} fromRects
 * @param {FlipOptions} [opts]
 * @returns {Animation[]}
 */
export function flip(fromRects, opts = {}) {
  /** @type {Animation[]} */
  const running = [];
  if (!fromRects || fromRects.size === 0) return running;
  if (prefersReducedMotion(opts.win)) return running;
  const doc = pickDocument(opts.doc);
  const ms = typeof opts.duration === 'number'
    ? opts.duration
    : duration(opts.duration || 'lift', doc);
  const easing = ease(opts.ease || 'standard', doc);

  for (const [el, from] of fromRects) {
    if (!el || !el.isConnected || typeof el.getBoundingClientRect !== 'function') {
      continue;
    }
    const now = el.getBoundingClientRect();
    const dx = Math.round(from.left - now.left);
    const dy = Math.round(from.top - now.top);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    running.push(el.animate([
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: 'translate(0px, 0px)' },
    ], { duration: ms, easing, fill: 'none' }));
  }
  return running;
}
