/*
 * The text reader: any English text the learner pastes (an article, an email, a transcript),
 * shown as clean paragraphs with the saved words marked.
 *
 * Pure functions only, so they run on the page and in Node tests. Texts are kept on this computer.
 */

export const MAX_TEXT_CHARS = 60_000; // about 10,000 words, a long article
export const MAX_TEXTS = 12; // texts kept on this computer, the newest first
export const SOURCE_PREFIX = 'Pasted text: ';

/** The pasted text with tidy line ends and spaces, cut to the longest text the reader keeps. */
export function cleanText(raw) {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ ]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

/**
 * The paragraphs of a text. Text with empty lines has its paragraphs between them, and a line
 * break inside one is a wrapped line. Text without empty lines has one paragraph on each line,
 * as when it is copied from a web page.
 */
export function paragraphsOf(text) {
  const clean = cleanText(text);
  if (!clean) return [];
  const blocks = /\n\n/.test(clean) ? clean.split(/\n\n/).map((block) => block.replace(/\n/g, ' ')) : clean.split('\n');
  return blocks.map((block) => block.replace(/ {2,}/g, ' ').trim()).filter(Boolean);
}

export const countWords = (text) => (String(text ?? '').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

/** The title the learner gave, or else the first words of the text. */
export function titleOf(text, given = '') {
  const own = String(given ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (own) return own;
  const words = (paragraphsOf(text)[0] || '').split(' ');
  const start = words.slice(0, 8).join(' ').slice(0, 80).replace(/[\s,;:.!?]+$/, '');
  return start ? (words.length > 8 ? `${start}...` : start) : 'Untitled text';
}

/** The link the learner gave when it is a web address, or ''. */
export function cleanLink(link) {
  const value = String(link ?? '').trim();
  return /^https?:\/\/\S+$/i.test(value) ? value : '';
}

/** The record of a pasted text: { id, title, link, text, words, at }, or null when there is no text. */
export function makeText({ text, title = '', link = '', id, at = new Date().toISOString() }) {
  const clean = cleanText(text);
  if (!clean) return null;
  return { id: id || `t${Date.parse(at).toString(36)}${Math.abs(hashOf(clean)).toString(36)}`, title: titleOf(clean, title), link: cleanLink(link), text: clean, words: countWords(clean), at };
}

function hashOf(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 7) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return hash;
}

/** The list with the text put first. The same text pasted again replaces its older copy, and the oldest texts go. */
export function addText(list, item) {
  const others = (list || []).filter((old) => old.id !== item.id && old.text !== item.text);
  return [item, ...others].slice(0, MAX_TEXTS);
}

export const removeText = (list, id) => (list || []).filter((item) => item.id !== id);

/** What is saved with a word as its source: the link when there is one, or else the title of the text. */
export function sourceOf(item, example = '', linkTo = (link) => link) {
  return item?.link ? linkTo(item.link, example) : `${SOURCE_PREFIX}${item?.title || 'Untitled text'}`;
}

/** The source saved with a word from an EPUB book: "The Title (EPUB), Chapter One". */
export function bookSource(title, chapter = '') {
  const book = `${String(title || 'Untitled book').replace(/\s+/g, ' ').trim()} (EPUB)`;
  const part = String(chapter || '').replace(/\s+/g, ' ').trim();
  return part ? `${book}, ${part}` : book;
}

/**
 * A paragraph cut into the pieces to draw: [{ text, key?, level? }]. known: the saved words found
 * in it, as [{ start, end, key }]. levels: the harder words, as [{ start, end, level }]. A saved
 * word wins over a level mark on the same letters.
 */
export function markParts(text, known = [], levels = []) {
  const value = String(text ?? '');
  const taken = [...known].sort((a, b) => a.start - b.start);
  const free = (mark) => !taken.some((k) => mark.start < k.end && mark.end > k.start);
  const marks = [...taken, ...levels.filter(free)].sort((a, b) => a.start - b.start);
  const parts = [];
  let last = 0;
  for (const mark of marks) {
    if (mark.start < last || mark.end > value.length) continue; // overlapping or out of range
    if (mark.start > last) parts.push({ text: value.slice(last, mark.start) });
    parts.push({ text: value.slice(mark.start, mark.end), ...(mark.key ? { key: mark.key } : { level: mark.level }) });
    last = mark.end;
  }
  if (last < value.length) parts.push({ text: value.slice(last) });
  return parts;
}
