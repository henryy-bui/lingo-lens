/*
 * Text and list helpers for the PDF reader (pure functions, no DOM), so they can be tested in Node.
 *
 * PDF.js lays out each page as a row of text runs, with a line break after a run that ends a line.
 * The reader joins those runs the same way for the page on screen (to highlight saved words, even
 * when a phrase is split over several runs) and for the whole document (to list the saved words
 * found in it).
 */
import { findKnownTerms } from './text-tools.js';

/**
 * Joins text runs into one string. A run is a string, or null for a line break.
 * Returns { text, starts }, where starts[i] is the offset in text where run i begins.
 */
export function joinRuns(runs) {
  let text = '';
  const starts = [];
  for (const run of runs) {
    starts.push(text.length);
    text += run ?? '\n';
  }
  return { text, starts };
}

/** The index of the run that holds the character at offset (starts must be ascending). */
export function runAt(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Maps spans of the joined text ([{ start, end, ...data }]) back to the runs they cover:
 * [{ ...data, startRun, startOffset, endRun, endOffset }], with offsets inside the runs.
 * A span that starts or ends on a line break is skipped.
 */
export function spansToRuns(runs, spans) {
  const { starts } = joinRuns(runs);
  const out = [];
  for (const { start, end, ...data } of spans) {
    const startRun = runAt(starts, start);
    const endRun = runAt(starts, end - 1);
    if (runs[startRun] == null || runs[endRun] == null) continue;
    out.push({ ...data, startRun, startOffset: start - starts[startRun], endRun, endOffset: end - starts[endRun] });
  }
  return out;
}

/** Where each saved word sits in a list of runs: [{ key, startRun, startOffset, endRun, endOffset }]. */
export function findTermsInRuns(runs, phraseIndex) {
  return spansToRuns(runs, findKnownTerms(joinRuns(runs).text, phraseIndex));
}

/**
 * The saved words and the harder words (CEFR level marks from levelMarks) in a list of runs.
 * A word that is saved is never also marked with its level. levelMarks is (text) => [{ start, end, level }].
 */
export function marksInRuns(runs, phraseIndex, levelMarks = null) {
  const { text } = joinRuns(runs);
  const saved = findKnownTerms(text, phraseIndex);
  const levels = levelMarks ? levelMarks(text).filter((m) => !saved.some((s) => m.start < s.end && s.start < m.end)) : [];
  return { saved: spansToRuns(runs, saved), levels: spansToRuns(runs, levels) };
}

/** The plain text of a page from PDF.js getTextContent() items. */
export function pageTextFromItems(items) {
  const runs = [];
  for (const item of items || []) {
    if (typeof item?.str !== 'string') continue; // marked content
    runs.push(item.str);
    if (item.hasEOL) runs.push(null);
  }
  return joinRuns(runs).text;
}

/** The keys of the saved words on one page, in reading order. */
export function termsOnPage(text, phraseIndex) {
  return text == null ? null : findKnownTerms(text, phraseIndex).map((match) => match.key);
}

/**
 * Totals per word from the keys found on each page (index 0 is page 1, null for a page not read
 * yet). Returns [{ key, count, pages }] in order of first appearance.
 */
export function tallyDocWords(pageKeys) {
  const found = new Map();
  pageKeys.forEach((keys, index) => {
    for (const key of keys || []) {
      let word = found.get(key);
      if (!word) found.set(key, (word = { key, count: 0, pages: [] }));
      word.count += 1;
      if (word.pages.at(-1) !== index + 1) word.pages.push(index + 1);
    }
  });
  return [...found.values()];
}

/** The saved words that appear in a document, from the text of each page (see tallyDocWords). */
export function collectDocWords(pageTexts, phraseIndex) {
  return tallyDocWords(pageTexts.map((text) => termsOnPage(text, phraseIndex)));
}

/* ---------- recently opened PDFs ---------- */

/* As many as EPUB books (src/book/books.js). PDFs from this computer are kept in the browser so they can be opened again with one click. */
export const MAX_PDFS = 20;
export const LOCAL_MAX_BYTES = 100 * 1024 * 1024;

/**
 * Puts a PDF at the top of the list, keeping what was known about it (such as the page). A PDF is
 * never removed by itself, so a new one does not fit in a full list: null is returned.
 */
export function rememberRecent(list, item, now = Date.now()) {
  const old = (list || []).find((entry) => entry.id === item.id);
  if (!old && (list || []).length >= MAX_PDFS) return null;
  return [{ ...old, ...item, openedAt: now }, ...(list || []).filter((entry) => entry.id !== item.id)];
}

export function forgetRecent(list, id) {
  return (list || []).filter((entry) => entry.id !== id);
}

/** at is when the learner came to that page, which tells the computers of one account which page is the newest. */
export function setRecentPage(list, id, page, at = 0) {
  return (list || []).map((entry) => (entry.id === id ? { ...entry, page, ...(at ? { pageAt: at } : {}) } : entry));
}
