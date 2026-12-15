/*
 * Finding words in a long text, for the search inside a book. Pure functions only, for Node tests.
 *
 * Upper and lower case, kinds of quotes and dashes, and the spaces and line breaks between words make
 * no difference, because the learner types them in another way than a book prints them.
 */
const SAME = [/['\u2018\u2019\u02bc]/, /["\u201c\u201d\u201e]/, /[-\u2010-\u2014]/];

export const MIN_QUERY = 2; // characters

/**
 * The pattern for what the learner typed, or null when it is too short. It matches from the start of a
 * word, so "art" finds "artist" but not "start". anywhere: also in the middle of words.
 */
export function findPattern(query, { anywhere = false } = {}) {
  const text = String(query ?? '').trim();
  if (text.length < MIN_QUERY) return null;
  const letters = [...text.replace(/\s+/g, ' ')].map((letter) => {
    if (letter === ' ') return '\\s+';
    const same = SAME.find((kind) => kind.test(letter));
    return (same ? same.source : letter.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')) + '\u00ad?'; // a book can hide marks for hyphenation in its words
  });
  return new RegExp((!anywhere && /^[\p{L}\p{N}]/u.test(text) ? '(?<![\\p{L}\\p{N}])' : '') + letters.join(''), 'giu');
}

/** Every place where the pattern is found: [{ start, end }]. */
export function findAll(text, pattern) {
  return [...String(text ?? '').matchAll(pattern)].map((match) => ({ start: match.index, end: match.index + match[0].length }));
}

/** The text around a place, cut between words: { before, found, after }. */
export function around(text, start, end, { before = 45, after = 90 } = {}) {
  const tidy = (part) => part.replace(/\u00ad/g, '').replace(/\s+/g, ' ');
  let left = text.slice(Math.max(0, start - before), start);
  let right = text.slice(end, end + after);
  if (start > before) left = `\u2026${left.replace(/^\S*\s+/, '')}`;
  if (end + after < text.length) right = `${right.replace(/\s+\S*$/, '')}\u2026`;
  return { before: tidy(left).replace(/^ /, ''), found: tidy(text.slice(start, end)), after: tidy(right).replace(/ $/, '') };
}
