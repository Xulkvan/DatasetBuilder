// @ts-check
/**
 * Fuzzy ranking for the command palette (W9.1, owner item 28).
 *
 * The 16.0 palette searches the whole app: commands, images, projects, tags,
 * settings sections, guide steps and shortcuts. Ordering lives here, in one
 * pure module with no DOM and no globals, so it can be unit-tested and reused:
 *
 *   exact prefix 1000 > word prefix 800 > substring 600 > subsequence 400 >
 *   keywords 200 > category 100.
 *
 * Ties break by kind (`command` > `entity` > `doc`) and then by title length,
 * so a short command beats a long document line with the same score.
 *
 * Matching folds the case with `toLocaleLowerCase` and strips combining marks:
 * "cafe" finds "Café", "ТЕМА" finds "Тема: тёмная". `highlightParts` returns
 * the segments for `<mark>`; the renderer turns them into text nodes and never
 * uses `innerHTML` (filenames and tag names are user data).
 */

/** @typedef {'command' | 'entity' | 'doc'} PaletteKind */

/**
 * The fields the ranking reads. Providers add their own fields (subtitle,
 * icon group, thumbnail, action) on top of this shape.
 * @typedef {{
 *   id: string,
 *   title: string,
 *   keywords?: string,
 *   category?: string,
 *   kind?: PaletteKind,
 * }} SearchableEntry
 */

/** @typedef {{ text: string, match: boolean }} HighlightPart */

export const SCORE_PREFIX = 1000;
export const SCORE_WORD = 800;
export const SCORE_SUBSTRING = 600;
export const SCORE_SUBSEQUENCE = 400;
export const SCORE_KEYWORDS = 200;
export const SCORE_CATEGORY = 100;

/** Hard cap for a typed query; the empty palette is grouped and kept whole. */
export const MAX_RESULTS = 100;

/** @type {Record<PaletteKind, number>} */
export const KIND_PRIORITY = { command: 0, entity: 1, doc: 2 };

/** Combining marks left by `String.prototype.normalize('NFD')`. */
const COMBINING_MARKS = /[\u0300-\u036f]/g;

/** Any Unicode letter or digit, used to split a title into words. */
const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * Printable ASCII needs no diacritic folding, and almost every command title,
 * filename and keyword is ASCII. One regex beats a `normalize()` call per
 * character while typing (measured: 100-row render 50 ms -> well under a frame).
 */
const ASCII_ONLY = /^[\x00-\x7F]*$/;

/**
 * Fold one code point: diacritics removed, case lowered, locale-aware.
 * @param {string} ch
 * @returns {string}
 */
function foldChar(ch) {
  if (ch.charCodeAt(0) < 0x80) return ch.toLocaleLowerCase();
  return ch.normalize('NFD').replace(COMBINING_MARKS, '').toLocaleLowerCase();
}

/**
 * Normal form used for every comparison.
 * @param {unknown} text
 * @returns {string}
 */
export function normalizeQuery(text) {
  if (typeof text !== 'string' || !text) return '';
  if (ASCII_ONLY.test(text)) return text.toLocaleLowerCase().trim();
  let out = '';
  for (const ch of text) out += foldChar(ch);
  return out.trim();
}

/**
 * A folded string plus, for every folded character, the range it came from in
 * the original text. Highlighting needs the map because folding drops the
 * combining marks and so shifts the offsets.
 * @typedef {{ folded: string, starts: number[], ends: number[] }} FoldedText
 * @param {string} text
 * @returns {FoldedText}
 */
function foldWithOffsets(text) {
  if (ASCII_ONLY.test(text)) {
    const lower = text.toLocaleLowerCase();
    if (lower.length === text.length) {
      const asciiStarts = new Array(text.length);
      const asciiEnds = new Array(text.length);
      for (let i = 0; i < text.length; i += 1) {
        asciiStarts[i] = i;
        asciiEnds[i] = i + 1;
      }
      return { folded: lower, starts: asciiStarts, ends: asciiEnds };
    }
  }
  /** @type {number[]} */
  const starts = [];
  /** @type {number[]} */
  const ends = [];
  let folded = '';
  let offset = 0;
  for (const ch of text) {
    const width = ch.length;
    const part = foldChar(ch);
    for (let i = 0; i < part.length; i += 1) {
      starts.push(offset);
      ends.push(offset + width);
    }
    folded += part;
    offset += width;
  }
  return { folded, starts, ends };
}

/**
 * True when every character of `needle` appears in `haystack` in order.
 * @param {string} needle
 * @param {string} haystack
 * @returns {boolean}
 */
export function isSubsequence(needle, haystack) {
  if (!needle || !haystack) return false;
  let n = 0;
  for (let h = 0; h < haystack.length && n < needle.length; h += 1) {
    if (haystack[h] === needle[n]) n += 1;
  }
  return n === needle.length;
}

/**
 * True when some word of `text` starts with `query` ("theme" in "Theme: dark").
 * @param {string} text
 * @param {string} query
 * @returns {boolean}
 */
function hasWordPrefix(text, query) {
  let i = 0;
  while (i < text.length) {
    while (i < text.length && !WORD_CHAR.test(text[i] ?? '')) i += 1;
    const start = i;
    while (i < text.length && WORD_CHAR.test(text[i] ?? '')) i += 1;
    if (i > start && text.startsWith(query, start)) return true;
  }
  return false;
}

/**
 * Kind priority for the tie-break; unknown kinds count as a command.
 * @param {PaletteKind | undefined} kind
 * @returns {number}
 */
export function kindPriority(kind) {
  if (kind === 'entity') return KIND_PRIORITY.entity;
  if (kind === 'doc') return KIND_PRIORITY.doc;
  return KIND_PRIORITY.command;
}

/**
 * Score one entry against an already-normalised query.
 * @param {SearchableEntry} entry
 * @param {string} q
 * @returns {number} 0 when the entry does not match
 */
function scoreFolded(entry, q) {
  const title = normalizeQuery(entry.title);
  if (title.startsWith(q)) return SCORE_PREFIX;
  if (hasWordPrefix(title, q)) return SCORE_WORD;
  if (title.includes(q)) return SCORE_SUBSTRING;
  if (isSubsequence(q, title)) return SCORE_SUBSEQUENCE;
  const keywords = normalizeQuery(entry.keywords);
  if (keywords && keywords.includes(q)) return SCORE_KEYWORDS;
  const category = normalizeQuery(entry.category);
  if (category && category.includes(q)) return SCORE_CATEGORY;
  return 0;
}

/**
 * Score one entry against a raw query.
 * @param {SearchableEntry} entry
 * @param {string} query
 * @returns {number} 0 when the entry does not match
 */
export function scoreEntry(entry, query) {
  const q = normalizeQuery(query);
  if (!q) return 0;
  return scoreFolded(entry, q);
}

/**
 * Order entries for a palette render.
 *
 * An empty query keeps the input order (the palette groups it by category) and
 * only removes duplicates, so the complete empty palette stays visible. A typed
 * query is scored, filtered, sorted and capped at `limit`.
 *
 * Duplicates are keyed by `id`: the palette history stores the same entry the
 * providers return, and a copy must never appear twice.
 *
 * @template {SearchableEntry} T
 * @param {readonly T[]} entries
 * @param {string} query
 * @param {number} [limit]
 * @returns {T[]}
 */
export function rankEntries(entries, query, limit = MAX_RESULTS) {
  const list = Array.isArray(entries) ? entries : [];
  const q = normalizeQuery(query);
  /** @type {Map<string, { entry: T, score: number, order: number }>} */
  const best = new Map();
  for (const entry of list) {
    if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
    const score = q ? scoreFolded(entry, q) : 0;
    if (q && score <= 0) continue;
    const seen = best.get(entry.id);
    if (seen) {
      if (score > seen.score) {
        seen.score = score;
        seen.entry = entry;
      }
      continue;
    }
    best.set(entry.id, { entry, score, order: best.size });
  }
  const winners = Array.from(best.values());
  if (!q) return winners.map((winner) => winner.entry);
  winners.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const kindDelta = kindPriority(a.entry.kind) - kindPriority(b.entry.kind);
    if (kindDelta !== 0) return kindDelta;
    const lengthDelta = a.entry.title.length - b.entry.title.length;
    if (lengthDelta !== 0) return lengthDelta;
    return a.order - b.order;
  });
  const cap = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : MAX_RESULTS;
  return winners.slice(0, cap).map((winner) => winner.entry);
}

/**
 * Split a title into plain and matched segments for `<mark>`.
 *
 * A contiguous substring match is one segment; a subsequence match marks each
 * matched character, merging neighbours. The segments always concatenate back
 * to the original title, so the renderer can build text nodes only.
 *
 * @param {string} title
 * @param {string} query
 * @returns {HighlightPart[]}
 */
export function highlightParts(title, query) {
  const text = typeof title === 'string' ? title : '';
  if (!text) return [];
  const q = normalizeQuery(query);
  if (!q) return [{ text, match: false }];
  const { folded, starts, ends } = foldWithOffsets(text);
  /** @type {Array<[number, number]>} */
  const ranges = [];
  const at = folded.indexOf(q);
  if (at >= 0) {
    const start = starts[at];
    const end = ends[at + q.length - 1];
    if (start !== undefined && end !== undefined) ranges.push([start, end]);
  } else {
    let n = 0;
    for (let i = 0; i < folded.length && n < q.length; i += 1) {
      if (folded[i] !== q[n]) continue;
      const start = starts[i];
      const end = ends[i];
      n += 1;
      if (start === undefined || end === undefined) continue;
      const last = ranges[ranges.length - 1];
      if (last && last[1] === start) last[1] = end;
      else ranges.push([start, end]);
    }
  }
  if (!ranges.length) return [{ text, match: false }];
  /** @type {HighlightPart[]} */
  const parts = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    if (start > cursor) parts.push({ text: text.slice(cursor, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false });
  return parts;
}
