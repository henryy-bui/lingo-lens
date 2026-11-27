/*
 * Pure text helpers for the PDF reader and the side panel (ES module, no browser APIs).
 */
import './common.js';

const { cleanToken } = globalThis.LV;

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

/** Marks the edge between two blocks (paragraphs, list items, headings). A sentence never crosses it. */
export const BLOCK_BREAK = ' ';

function isSentenceEnd(text, i) {
  if (text[i] === BLOCK_BREAK) return true;
  if (!/[.!?…]/.test(text[i])) return false;
  let j = i + 1;
  while (j < text.length && /["'”’)\]]/.test(text[j])) j++;
  if (j >= text.length) return true;
  if (!/\s/.test(text[j])) return false; // "3.5", "e.g.x", "U.S"
  while (j < text.length && /\s/.test(text[j])) j++;
  if (j >= text.length) return true;
  return !/\p{Ll}/u.test(text[j]); // "e.g. this" is not a new sentence
}

/**
 * Returns the sentence around text[start, end). Very long sentences are trimmed to about
 * maxSide characters on each side of the selection, cut at a word boundary.
 */
export function extractSentence(text, start, end, maxSide = 280) {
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
  return cleanPdfText(source.slice(from, to));
}

/** Builds lookup tables from the cached vocabulary entries. */
export function buildVocabIndex(entries) {
  const byKey = new Map();
  const phraseIndex = new Map();
  for (const entry of entries || []) {
    if (!entry?.key || byKey.has(entry.key)) continue;
    byKey.set(entry.key, entry);
    const words = entry.key.split(' ');
    const list = phraseIndex.get(words[0]) || [];
    list.push(words);
    phraseIndex.set(words[0], list);
  }
  for (const list of phraseIndex.values()) list.sort((a, b) => b.length - a.length);
  return { byKey, phraseIndex };
}

const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

/** Finds saved words and phrases inside a piece of text. Returns [{ start, end, key }] as character offsets. */
export function findKnownTerms(text, phraseIndex) {
  if (!phraseIndex || phraseIndex.size === 0) return [];
  const words = [];
  for (const match of String(text ?? '').matchAll(WORD_RE)) {
    words.push({ norm: match[0].toLowerCase().replace(/’/g, "'"), start: match.index, end: match.index + match[0].length });
  }
  const found = [];
  for (let i = 0; i < words.length; i++) {
    const candidates = phraseIndex.get(words[i].norm);
    if (!candidates) continue;
    for (const phrase of candidates) {
      if (i + phrase.length > words.length) continue;
      let ok = true;
      for (let k = 1; k < phrase.length && ok; k++) ok = words[i + k].norm === phrase[k];
      if (!ok) continue;
      found.push({ start: words[i].start, end: words[i + phrase.length - 1].end, key: phrase.join(' ') });
      i += phrase.length - 1;
      break;
    }
  }
  return found;
}

/**
 * Builds a link that opens the page and scrolls to the example sentence, using Chrome's
 * text fragments (https://example.com/page#:~:text=start,end). Falls back to the plain URL.
 */
export function textFragmentUrl(pageUrl, example) {
  const url = String(pageUrl ?? '');
  const base = url.split('#')[0];
  if (!/^https?:\/\//i.test(base)) return url;
  const words = String(example ?? '').split(/\s+/).filter(Boolean);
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
