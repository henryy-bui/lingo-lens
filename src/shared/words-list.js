/*
 * The list on the My words page: which saved words match the search box and the filters, and in
 * which order they are shown.
 *
 * Pure functions only, so they run on the page and in Node tests.
 */
import { isDue, isKnown, isNew, todayStr } from './srs.js';

export const STATUS_FILTERS = Object.freeze(['all', 'new', 'learning', 'due', 'known']);
export const SORTS = Object.freeze(['newest', 'oldest', 'az', 'due']);
export const PAGE_SIZE = 100;

const fold = (text) => String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();

/** Where a word stands: 'new' (never reviewed), 'learning' or 'known'. */
export function statusOf(entry) {
  if (isKnown(entry)) return 'known';
  return isNew(entry) ? 'new' : 'learning';
}

/** True when the word matches the status filter. 'due' means it is in today's reviews. */
export function matchesStatus(entry, status, today = todayStr()) {
  if (!status || status === 'all') return true;
  if (status === 'due') return isDue(entry, today);
  return statusOf(entry) === status;
}

/**
 * True when every word typed in the search box is found in the word, its meaning, its type or its
 * examples. Capital letters and accents make no difference, so "tu bo" finds "từ bỏ".
 */
export function matchesQuery(entry, query) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = fold([entry.word, entry.meaning, entry.type, ...(entry.examplesText || [])].join(' \n '));
  return terms.every((term) => text.includes(term));
}

const byRow = (a, b) => (a.row || 0) - (b.row || 0);
const ORDER = {
  // New rows are added at the end of the sheet, so the row says which word is newer when two share a day.
  newest: (a, b) => (b.added || '').localeCompare(a.added || '') || byRow(b, a),
  oldest: (a, b) => (a.added || '').localeCompare(b.added || '') || byRow(a, b),
  az: (a, b) => a.word.localeCompare(b.word, 'en', { sensitivity: 'base' }) || byRow(a, b),
};

/**
 * The words to list. filters: { query, status, level, sort }. levelOf(word) gives the CEFR level
 * of a single word ('' when it has none). level 'other' means phrases and words without a level.
 */
export function listWords(entries, { query = '', status = 'all', level = 'all', sort = 'newest' } = {}, { levelOf = () => '', today = todayStr() } = {}) {
  const wordLevel = (entry) => (entry.key.includes(' ') ? '' : levelOf(entry.key)) || 'other';
  const out = (entries || []).filter((entry) => entry?.key && matchesStatus(entry, status, today) && (level === 'all' || wordLevel(entry) === level) && matchesQuery(entry, query));
  if (sort === 'due') {
    // Words in the reviews first, by their date. New and known words have no review date, so they follow.
    const rank = (entry) => (statusOf(entry) === 'learning' ? 0 : statusOf(entry) === 'new' ? 1 : 2);
    return out.sort((a, b) => rank(a) - rank(b) || (a.due || '').localeCompare(b.due || '') || byRow(a, b));
  }
  return out.sort(ORDER[sort] || ORDER.newest);
}

/** "Due today", "Due in 3 days", "Check on 2027-02-25", or '' for a new word. */
export function dueText(entry, today = todayStr()) {
  const status = statusOf(entry);
  if (status === 'new') return '';
  if (status === 'known') return entry.due ? `Next check on ${entry.due}` : '';
  if (!entry.due || entry.due <= today) return 'Due today';
  const [y, m, d] = entry.due.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
  return days === 1 ? 'Due tomorrow' : `Due in ${days} days`;
}
