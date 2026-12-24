/*
 * Finding, filtering and sorting the books and PDFs of the library (pure functions, no DOM).
 * An item is { kind: 'EPUB' or 'PDF', title, by, status, progress, at }, where status is 'reading', 'new'
 * or 'finished', progress is from 0 to 1 and at is when it was opened last.
 */
const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

const STATUS_ORDER = ['reading', 'new', 'finished'];
const recent = (a, b) => b.at - a.at;
const SORTS = {
  recent,
  status: (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || recent(a, b),
  most: (a, b) => b.progress - a.progress || recent(a, b),
  least: (a, b) => a.progress - b.progress || recent(a, b),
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

/** The address when the text is a link rather than something to search for, or ''. "example.com/book.pdf" is a link too. */
export function linkIn(text) {
  const value = String(text || '').trim();
  if (/^(https?|file):\/\/\S+$/i.test(value)) return value;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?\/\S+$/.test(value) ? `https://${value}` : '';
}
