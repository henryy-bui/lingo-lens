/*
 * Spaced repetition scheduling (a simplified SM-2, the method behind Anki).
 *
 * Every entry carries four review fields, stored in the sheet:
 *   status    ''  (never reviewed), 'learning', or 'known' (the learner said they know it)
 *   due       date of the next review, as YYYY-MM-DD in the learner's time zone
 *   interval  days between the last review and the next one (0 means "again today")
 *   ease      how fast the interval grows after a "Good" answer (starts at 2.5)
 * and a fifth one that only counts:
 *   lapses    how many times the learner forgot the word after having learned it
 *
 * Pure functions only, so the same code runs in the service worker, the review page and Node tests.
 */

export const RATINGS = Object.freeze(['again', 'hard', 'good', 'easy']);

export const DEFAULT_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_EASE = 3.5;
const MAX_INTERVAL = 365;

const pad = (n) => String(n).padStart(2, '0');

/** Today's date in the learner's own time zone, as YYYY-MM-DD. */
export function todayStr(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return todayStr(date);
}

/** Reads the Status cell. Anything we do not recognise counts as not reviewed yet. */
export function normalizeStatus(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (['known', 'mastered', 'learned', 'learnt', 'đã thuộc', 'thuộc', '覚えた', '암기'].includes(text)) return 'known';
  if (['learning', 'review', 'reviewing', 'đang học', '学習中', '학습중', '학습 중'].includes(text)) return 'learning';
  return '';
}

export const STATUS_LABELS = Object.freeze({ '': '', learning: 'Learning', known: 'Known' });

/** Accepts 2026-11-27, 2026/11/27 or 2026-1-5. Anything else is treated as no date. */
export function normalizeDate(value) {
  const match = String(value ?? '').trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  return match ? `${match[1]}-${pad(Number(match[2]))}-${pad(Number(match[3]))}` : '';
}

export function normalizeInterval(value) {
  const n = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, MAX_INTERVAL) : null;
}

export function normalizeEase(value) {
  const n = Number.parseFloat(String(value ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? clamp(n, MIN_EASE, MAX_EASE) : null;
}

/** Reads the Lapses cell: a whole number from 0, or 0 for anything else. */
export function normalizeLapses(value) {
  const n = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 999) : 0;
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round2 = (n) => Math.round(n * 100) / 100;

export const isKnown = (entry) => entry?.status === 'known';
export const isNew = (entry) => !entry?.status && !entry?.due;

/** A card is due when it is being learned and its review date has come. */
export function isDue(entry, today = todayStr()) {
  if (!entry || isKnown(entry) || isNew(entry)) return false;
  return !entry.due || entry.due <= today;
}

/*
 * A lapse is a word that was learned and then forgotten: "Again" on a word that had left its first
 * day (an interval of a day or more), or on the check of a known word. "Again" on a new word, or on
 * a word that is still being repeated today, is part of learning it and does not count.
 */
export const LEECH_LAPSES = 4; // from here on a word is one the learner keeps forgetting

/** A word the learner had learned before this review: its answer says whether it was remembered. */
export function isLearned(entry) {
  if (!entry) return false;
  return isKnown(entry) || (!isNew(entry) && (entry.interval ?? 0) >= 1);
}

export const isLapse = (entry, rating) => rating === 'again' && isLearned(entry);

/** A word forgotten so often that the plain reviews are not enough for it. */
export const isLeech = (entry) => !isKnown(entry) && (entry?.lapses || 0) >= LEECH_LAPSES;

/*
 * Words marked as known come back for a quick check now and then, so a word marked by mistake, or
 * forgotten since, is not lost for good. A known word has no review interval: its due date is the
 * day of its next check.
 */
export const KNOWN_CHECK_DAYS = 90; // the first check after a word is marked as known
export const KNOWN_CHECKS_PER_DAY = 3;
const CHECK_INTERVALS = Object.freeze({ again: 0, hard: 1, good: 180, easy: 365 });

/** A known word is ready for a check when its check date has come. Known words from before the checks have no date. */
export function isCheckDue(entry, today = todayStr()) {
  return isKnown(entry) && (!entry.due || entry.due <= today);
}

/** The known words to check today: the longest waiting first, up to `limit`. */
export function knownChecks(entries, { today = todayStr(), limit = KNOWN_CHECKS_PER_DAY } = {}) {
  if (limit <= 0) return [];
  return (entries || [])
    .filter((e) => isCheckDue(e, today))
    .sort((a, b) => (a.due || '').localeCompare(b.due || '') || a.row - b.row)
    .slice(0, limit);
}

/** The review fields for a word that was marked as known today. */
export function knownFields(today = todayStr()) {
  return { status: 'known', due: addDays(today, KNOWN_CHECK_DAYS) };
}

/**
 * After a check: "Good" and "Easy" keep the word known and set the next check in six months or a
 * year. "Again" and "Hard" bring it back into the daily reviews.
 */
function checkKnown(entry, rating, today) {
  const days = CHECK_INTERVALS[rating];
  if (rating === 'good' || rating === 'easy') return { status: 'known', due: addDays(today, days) };
  const ease = clamp((entry.ease ?? DEFAULT_EASE) - (rating === 'again' ? 0.2 : 0.15), MIN_EASE, MAX_EASE);
  return { status: 'learning', due: addDays(today, days), interval: days, ease: round2(ease) };
}

/** Days until the next review for each answer, without changing anything. */
export function previewIntervals(entry) {
  if (isKnown(entry)) return { ...CHECK_INTERVALS };
  const out = {};
  for (const rating of RATINGS) out[rating] = nextState(entry, rating).interval;
  return out;
}

function nextState(entry, rating) {
  const fresh = isNew(entry);
  const interval = fresh ? 0 : entry.interval ?? 0;
  let ease = fresh ? DEFAULT_EASE : entry.ease ?? DEFAULT_EASE;

  const hard = Math.max(1, Math.round(interval * 1.2));
  const good = Math.max(hard + 1, interval === 0 ? 2 : interval === 1 ? 3 : Math.round(interval * ease));
  const easy = Math.max(good + 1, interval === 0 ? 4 : Math.round(interval * ease * 1.3));

  let next;
  switch (rating) {
    case 'again':
      next = 0;
      ease -= 0.2;
      break;
    case 'hard':
      next = hard;
      ease -= 0.15;
      break;
    case 'easy':
      next = easy;
      ease += 0.15;
      break;
    default:
      next = good;
  }
  return { interval: Math.min(next, MAX_INTERVAL), ease: round2(clamp(ease, MIN_EASE, MAX_EASE)) };
}

/*
 * Words saved from one video are often answered alike, and would all come back on the same day,
 * again and again. So the date of a longer interval is moved by a few days, earlier or later. The
 * interval itself stays as computed, so the next interval grows as before. The shift depends only
 * on the word and the day, so the same answer always gives the same date.
 */
export function spreadDays(interval, key = '', today = '') {
  const range = interval < 5 ? 0 : interval < 14 ? 1 : interval < 40 ? 2 : Math.min(7, Math.round(interval * 0.05));
  if (!range) return 0;
  let hash = 2166136261;
  for (const char of `${key}|${today}`) hash = Math.imul(hash ^ char.codePointAt(0), 16777619) >>> 0;
  return (hash % (2 * range + 1)) - range;
}

/** Returns the review fields to store after the learner answers a card. */
export function schedule(entry, rating, today = todayStr()) {
  if (!RATINGS.includes(rating)) throw new Error(`Unknown rating "${rating}".`);
  // The count is only among the fields when it changes, so a sheet gets its Lapses column with the first lapse.
  const lapse = isLapse(entry, rating) ? { lapses: (entry.lapses || 0) + 1 } : {};
  if (isKnown(entry)) return { ...checkKnown(entry, rating, today), ...lapse };
  const { interval, ease } = nextState(entry, rating);
  const days = Math.min(MAX_INTERVAL, interval + spreadDays(interval, entry?.key, today));
  return { status: 'learning', due: addDays(today, days), interval, ease, ...lapse };
}

/** "today", "1 day", "3 days", "2 wk", "4 mo" for the answer buttons. */
export function describeInterval(days) {
  if (days <= 0) return 'today';
  if (days === 1) return '1 day';
  if (days < 14) return `${days} days`;
  if (days < 60) return `${Math.round(days / 7)} wk`;
  if (days < 365) return `${Math.round(days / 30)} mo`;
  return '1 yr';
}

/**
 * Picks today's cards: the due cards (oldest first), then new words in the order they were saved,
 * up to the daily limit for new words. With a limit for reviews (0 means none), only so many due
 * cards are asked in one day: `held` says how many wait for another day, the longest overdue first.
 */
export function buildQueue(entries, { today = todayStr(), newLimit = 15, newSeenToday = 0, reviewLimit = 0, reviewsDoneToday = 0 } = {}) {
  const list = entries || [];
  const all = list.filter((e) => isDue(e, today)).sort((a, b) => (a.due || '').localeCompare(b.due || '') || a.row - b.row);
  const due = reviewLimit > 0 ? all.slice(0, Math.max(0, reviewLimit - reviewsDoneToday)) : all;
  const room = Math.max(0, newLimit - newSeenToday);
  const fresh = list.filter((e) => isNew(e)).sort((a, b) => a.row - b.row).slice(0, room);
  return { due, fresh, held: all.length - due.length };
}

/**
 * The options for buildQueue and countToday from the settings and today's review log
 * ({ date, fresh, due, ... }), so the popup, the toolbar badge and the review page count alike.
 */
export function queueOptions(settings, log, today = todayStr()) {
  const mine = log && (log.date == null || log.date === today) ? log : {};
  return {
    today,
    newLimit: Math.max(0, Number(settings?.newPerDay) || 0),
    newSeenToday: mine.fresh || 0,
    reviewLimit: Math.max(0, Number(settings?.reviewsPerDay) || 0),
    reviewsDoneToday: mine.due || 0,
  };
}

/** True when an answer on this word uses up one of the day's reviews: a due word, the first time it is asked that day. */
export function countsAsReview(entry, today = todayStr()) {
  if (!entry || isNew(entry) || isKnown(entry)) return false;
  return !(entry.due === today && (entry.interval ?? 0) === 0); // asked again on the same day after "Again"
}

/** Counts for the popup and the toolbar badge. */
export function countToday(entries, options) {
  const { due, fresh, held } = buildQueue(entries, options);
  const list = entries || [];
  return {
    due: due.length,
    fresh: fresh.length,
    total: due.length + fresh.length,
    held,
    known: list.filter(isKnown).length,
    learning: list.filter((e) => e.status === 'learning').length,
  };
}
