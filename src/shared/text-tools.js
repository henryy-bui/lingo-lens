/*
 * Pure text helpers for the PDF reader and the side panel (ES module, no browser APIs).
 */
import './common.js';

const { cleanToken, buildTermIndex } = globalThis.LV;

/** Tidies a picked word or phrase: trims punctuation and lowercases, but keeps acronyms like NASA and the word I. */
export function tidyTerm(raw) {
  return cleanToken(String(raw ?? '').replace(/\s+/g, ' ').trim())
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      if (word === 'I' || word.startsWith("I'")) return word;
      if (word.length > 1 && word === word.toUpperCase() && /\p{L}/u.test(word)) return word;
      return word.toLowerCase();
    })
    .join(' ');
}

export function tokenizeSentence(text) {
  return String(text ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => ({ raw, norm: cleanToken(raw).toLowerCase() }));
}

/**
 * Cleans text copied from a PDF: expands ligatures such as "ﬁ", removes soft hyphens,
 * joins words split by a hyphen at the end of a line, and collapses whitespace.
 */
export function cleanPdfText(text, { joinSpacedHyphens = false } = {}) {
  let out = String(text ?? '')
    .normalize('NFKC')
    .replace(/­/g, '')
    .replace(/(\p{Ll})-\n\s*(\p{Ll})/gu, '$1$2');
  if (joinSpacedHyphens) out = out.replace(/(\p{Ll})- (\p{Ll})/gu, '$1$2');
  return out.replace(/\s+/g, ' ').trim();
}

/** A selection of more words than this is a passage to translate and pick words from, not a term to save. */
export const MAX_TERM_WORDS = 8;
/** The most characters of a selected passage that are kept as the example and translated. */
export const MAX_PASSAGE_CHARS = 1000;
/** How many characters before and after a passage help the AI translation to fit its context. */
export const CONTEXT_CHARS = 700;

export const isPassage = (text) => String(text ?? '').split(/\s+/).filter(Boolean).length > MAX_TERM_WORDS;

/** A passage that is too long is cut after a whole word, and ends with "…" so the learner sees the cut. */
export function capPassage(text, max = MAX_PASSAGE_CHARS) {
  if (text.length <= max) return text;
  const space = text.lastIndexOf(' ', max - 2);
  return `${text.slice(0, space > 0 ? space : max - 2)} …`;
}

/** The text just before and after text[start, end): { before, after }. */
export function contextOf(text, start, end, max = CONTEXT_CHARS) {
  const from = Math.max(0, start - max);
  const to = Math.min(text.length, end + max);
  // A word cut in half at the outer edge is left out.
  const before = text.slice(from, start).replace(from > 0 ? /^\S*\s/ : '', '');
  const after = text.slice(end, to).replace(to < text.length ? /\s\S*$/ : '', '');
  return { before: cleanPdfText(before), after: cleanPdfText(after) };
}

/** Marks the edge between two blocks (paragraphs, list items, headings). A sentence never crosses it. */
export const BLOCK_BREAK = ' ';

function isSentenceEnd(text, i) {
  if (text[i] === BLOCK_BREAK) return true;
  if (!/[.!?…]/.test(text[i])) return false;
  let j = i + 1;
  while (j < text.length && /["'”’)\]]/.test(text[j])) j++;
  if (j >= text.length) return true;
  // "3.5", "e.g.x" and "U.S" go on, but "end.Next" is a new sentence whose space the PDF left out.
  if (!/\s/.test(text[j])) return /\p{Lu}\p{Ll}/u.test(text.slice(j, j + 2)) && /\p{Ll}{2}$/u.test(text.slice(0, i));
  while (j < text.length && /\s/.test(text[j])) j++;
  if (j >= text.length) return true;
  return !/\p{Ll}/u.test(text[j]); // "e.g. this" is not a new sentence
}

/**
 * Finds paragraph edges in a PDF text layer, which has positioned lines but no paragraphs.
 * Takes the on-screen box and text of each run in reading order, and returns what goes before
 * each run: a block break where a new paragraph, heading, caption, column, list item or table
 * cell starts, a space where the PDF left one out between runs on a line, and '' otherwise.
 */
export function layoutSeparators(runs) {
  const size = (r) => r.bottom - r.top;
  const sameLine = (a, b) => Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < Math.min(size(a), size(b)) * 0.5;

  // The usual gap between lines on this page, so double spaced text is not split at every line.
  // Taken from the lower third: pages with short paragraphs have many paragraph gaps too.
  const gaps = [];
  for (let i = 1; i < runs.length; i++) {
    const a = runs[i - 1];
    const b = runs[i];
    if (!sameLine(a, b) && b.top >= a.top) gaps.push(b.top - a.bottom);
  }
  gaps.sort((x, y) => x - y);
  const lineGap = gaps.length ? gaps[Math.floor(gaps.length * 0.3)] : 0;

  return runs.map((run, i) => {
    const prev = runs[i - 1];
    if (!prev) return '';
    const small = Math.min(size(prev), size(run));
    const large = Math.max(size(prev), size(run));
    const spaced = /\s$/.test(prev.text) || /^\s/.test(run.text);
    if (sameLine(prev, run)) {
      const gap = run.left - prev.right;
      if (gap > small * 2.5) return BLOCK_BREAK; // a table cell or the next column
      return gap > small * 0.2 && !spaced ? ' ' : '';
    }
    if (run.top < prev.top - small * 0.5) return BLOCK_BREAK; // back up the page: a new column
    if (large > small * 1.25) return BLOCK_BREAK; // a heading, caption or footnote in another size
    if (/^\s*(?:[•▪◦‣●■□➢✓-]|\(?\d{1,2}[.)])\s/.test(run.text)) return BLOCK_BREAK; // a list item
    if (run.top - prev.bottom > Math.max(small * 0.6, lineGap + small * 0.4)) return BLOCK_BREAK; // paragraph spacing
    return '';
  });
}

/** Examples longer than this many words are shortened to the part around the saved word. */
export const MAX_EXAMPLE_WORDS = 20;

const countWords = (text) => text.split(/\s+/).filter(Boolean).length;

/* Where a sentence can be cut: after , ; : and around dashes, or before a word that starts a new clause. */
const PUNCTUATION_CUT = /[,;:](?=\s)|\s[\u2014\u2013-](?=\s)/g;
const CONNECTOR_CUT = /\s(?=(?:and|but|or|so|because|since|although|though|while|whereas|which|who|whom|whose|where|when|that|if|unless|until)\b)/gi;

/** Splits text into clauses at the cut points of the pattern, never inside [start, end). */
function clausesOf(text, pattern, start, end) {
  const cuts = [0];
  for (const match of text.matchAll(pattern)) {
    const at = match.index + (match[0].startsWith(' ') || /\s/.test(match[0][0]) ? 0 : match[0].length);
    if (at > 0 && at < text.length && (at <= start || at >= end)) cuts.push(at);
  }
  cuts.push(text.length);
  const clauses = [];
  for (let i = 0; i + 1 < cuts.length; i++) if (cuts[i + 1] > cuts[i]) clauses.push({ from: cuts[i], to: cuts[i + 1] });
  return clauses;
}

/** Grows outwards from the clauses holding [start, end), adding the shorter neighbour while it fits. */
function growClauses(text, clauses, start, end, maxWords) {
  let first = clauses.findIndex((c) => c.to > start);
  let last = clauses.findIndex((c) => c.to >= end);
  if (first < 0) first = clauses.length - 1;
  if (last < first) last = first;
  const words = (i, j) => countWords(text.slice(clauses[i].from, clauses[j].to));
  if (words(first, last) > maxWords) return null;
  for (;;) {
    const left = first > 0 && words(first - 1, last) <= maxWords ? words(first - 1, last) : Infinity;
    const right = last + 1 < clauses.length && words(first, last + 1) <= maxWords ? words(first, last + 1) : Infinity;
    if (left === Infinity && right === Infinity) break;
    if (right <= left) last += 1;
    else first -= 1;
  }
  return { from: clauses[first].from, to: clauses[last].to };
}

/** Keeps about maxWords words around [start, end), a little more after the word than before it. */
function wordWindow(text, start, end, maxWords) {
  const words = [...text.matchAll(/\S+/g)].map((m) => ({ from: m.index, to: m.index + m[0].length }));
  let first = words.findIndex((w) => w.to > start);
  let last = words.findLastIndex((w) => w.from < end);
  if (first < 0) first = 0;
  if (last < first) last = first;
  let room = Math.max(0, maxWords - (last - first + 1));
  let before = Math.min(first, Math.floor(room * 0.4));
  let after = Math.min(words.length - 1 - last, room - before);
  before = Math.min(first, room - after);
  return { from: words[first - before].from, to: words[last + after].to };
}

/**
 * Shortens a long sentence to the meaningful part around text[start, end): the clause that holds
 * the word plus neighbouring clauses that fit, then a word window as a last resort.
 */
export function shortenExample(text, start, end, maxWords = MAX_EXAMPLE_WORDS) {
  const source = String(text ?? '');
  if (countWords(source) <= maxWords) return source.trim();
  let part =
    growClauses(source, clausesOf(source, PUNCTUATION_CUT, start, end), start, end, maxWords) ||
    growClauses(source, clausesOf(source, CONNECTOR_CUT, start, end), start, end, maxWords) ||
    wordWindow(source, start, end, maxWords);
  const piece = source.slice(part.from, part.to);
  const out = piece.trim().replace(/^[,;:\u2014\u2013-]\s*/, '').replace(/\s*[,;:\u2014\u2013-]$/, '');
  return out || source.trim();
}

/**
 * Returns the sentence around text[start, end). Very long sentences are first trimmed to about
 * maxSide characters on each side of the selection, then shortened to about maxWords words
 * around it (see shortenExample).
 */
export function extractSentence(text, start, end, maxSide = 280, maxWords = MAX_EXAMPLE_WORDS) {
  const source = String(text ?? '');
  if (!source) return '';
  start = Math.max(0, Math.min(start, source.length));
  end = Math.max(start, Math.min(end, source.length));

  let from = start;
  while (from > 0 && !isSentenceEnd(source, from - 1)) from--;

  let to = end;
  for (let i = Math.max(start, end - 1); i < source.length; i++) {
    if (isSentenceEnd(source, i)) {
      to = i + 1;
      break;
    }
    to = i + 1;
  }
  while (to < source.length && /["'”’)\]]/.test(source[to])) to++;

  if (start - from > maxSide) {
    from = start - maxSide;
    const space = source.indexOf(' ', from);
    if (space >= 0 && space < start) from = space + 1;
  }
  if (to - end > maxSide) {
    to = end + maxSide;
    const space = source.lastIndexOf(' ', to);
    if (space > end) to = space;
  }
  return cleanPdfText(shortenExample(source.slice(from, to), start - from, end - from, maxWords));
}

/**
 * Where a word or phrase stands among the words of a text (from tokenizeSentence), or -1. at: the place the
 * learner clicked, which wins over an earlier place with the same words.
 */
export function findTerm(tokens, term, at = -1) {
  const words = tokenizeSentence(term).map((t) => t.norm).filter(Boolean);
  if (!words.length) return -1;
  const isAt = (i) => words.every((w, k) => tokens[i + k]?.norm === w);
  return at >= 0 && isAt(at) ? at : tokens.findIndex((_, i) => isAt(i));
}

/** The sentence of a passage that holds the term, to save as its example. The whole passage when the term is not in it. */
export function sentenceWith(passage, term, at = -1) {
  const tokens = tokenizeSentence(passage);
  const text = tokens.map((t) => t.raw).join(' ');
  const from = findTerm(tokens, term, at);
  if (from < 0) return text;
  const offset = (i) => tokens.slice(0, i).reduce((n, t) => n + t.raw.length + 1, 0);
  const last = from + tokenizeSentence(term).filter((t) => t.norm).length;
  return extractSentence(text, offset(from), offset(last) - 1).replace(/\s(?:…|\.\.\.)$/, ''); // the mark of a cut passage
}

/** Builds lookup tables from the cached vocabulary entries. */
/** Saved words and their other forms ("ran" for "run"), for finding them in text. See buildTermIndex in common.js. */
export function buildVocabIndex(entries) {
  return buildTermIndex(entries);
}

/** Finds saved words and phrases inside a piece of text. Returns [{ start, end, key }] as character offsets. */
export function findKnownTerms(text, phraseIndex) {
  return globalThis.LV.findKnownTerms(text, phraseIndex);
}

/**
 * Builds a link that opens the page and scrolls to the example sentence, using Chrome's
 * text fragments (https://example.com/page#:~:text=start,end). Falls back to the plain URL.
 */
export function textFragmentUrl(pageUrl, example) {
  const url = String(pageUrl ?? '');
  const base = url.split('#')[0];
  if (!/^https?:\/\//i.test(base)) return url;
  const words = String(example ?? '').split(/\s+/).filter((word) => word && word !== '…'); // "…" marks a cut, and is not on the page
  if (!words.length) return base;
  const encode = (text) => encodeURIComponent(text).replace(/-/g, '%2D');
  if (words.length <= 8) return `${base}#:~:text=${encode(words.join(' '))}`;
  return `${base}#:~:text=${encode(words.slice(0, 4).join(' '))},${encode(words.slice(-4).join(' '))}`;
}

/** Guesses whether a URL points to a PDF (for example file.pdf, or arxiv.org/pdf/1234). */
export function looksLikePdfUrl(url) {
  try {
    const { protocol, pathname } = new URL(url);
    if (!['http:', 'https:', 'file:'].includes(protocol)) return false;
    return /\.pdf$/i.test(pathname) || /\/pdf\//i.test(pathname);
  } catch {
    return false;
  }
}
