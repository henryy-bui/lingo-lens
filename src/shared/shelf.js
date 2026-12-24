/*
 * Finding, filtering and sorting the books and PDFs of the library (pure functions, no DOM).
 * An item is { kind: 'EPUB', 'PDF' or 'TEXT', title, by, status, progress, at }, where status is 'reading',
 * 'new' or 'finished', progress is from 0 to 1 and at is when it was opened last. A pasted text has no status
 * and no progress, so it comes last when these are sorted.
 */
const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

const STATUS_ORDER = ['reading', 'new', 'finished'];
const rank = (item) => (STATUS_ORDER.indexOf(item.status) + 1 || STATUS_ORDER.length + 1);
const recent = (a, b) => b.at - a.at;
const SORTS = {
  recent,
  status: (a, b) => rank(a) - rank(b) || recent(a, b),
  most: (a, b) => (b.progress ?? -1) - (a.progress ?? -1) || recent(a, b),
  least: (a, b) => (a.progress ?? 2) - (b.progress ?? 2) || recent(a, b),
};

/** The status of a PDF. The page is all that is known, so a PDF still on its first page counts as not started. */
export const pdfStatus = (page, pages) => (!pages || (page <= 1 && pages > 1) ? 'new' : page >= pages ? 'finished' : 'reading');

/** The items to show, in order. Every word of the query must be in the title, or in the author or website. Accents do not matter. */
export function arrangeShelf(items, { query = '', kind = 'all', sort = 'recent' } = {}) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return items
    .filter((item) => kind === 'all' || item.kind === kind)
    .filter((item) => words.every((word) => plain(`${item.title} ${item.by || ''}`).includes(word)))
    .sort(SORTS[sort] || recent);
}

/** The book or PDF to go on with: the one opened last that is not finished, when there is more than one thing to choose from. */
export const nextToRead = (items) => (items.length < 2 ? null : items.filter((item) => item.status === 'reading' || item.status === 'new').sort(recent)[0] || null);

/** The address when the text is a link rather than something to search for, or ''. "example.com/book.pdf" is a link too. */
export function linkIn(text) {
  const value = String(text || '').trim();
  if (/^(https?|file):\/\/\S+$/i.test(value)) return value;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?\/\S+$/.test(value) ? `https://${value}` : '';
}
