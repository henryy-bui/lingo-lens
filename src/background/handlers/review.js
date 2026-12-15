/*
 * Messages from the review page: an answer, a status change, undo and today's counts.
 */
import { REVIEW_FIELDS, queueReviewUpdate } from '../../lib/vocabulary.js';
import { countsAsReview, isKnown, isLearned, isNew, knownFields, schedule, todayStr } from '../../shared/srs.js';
import { syncProgress } from '../../lib/progress-sync.js';
import { bumpReviewLog, getReviewLog, syncSoon } from '../sync.js';
import { findCachedEntry } from './words.js';

const pickReviewFields = (entry) => Object.fromEntries(REVIEW_FIELDS.map((field) => [field, entry[field] ?? (field === 'interval' || field === 'ease' ? null : '')]));

/* How long the first review card waits for the answers given on other computers. */
const PROGRESS_WAIT_MS = 1200;
const PROGRESS_FRESH_MS = 5 * 60_000;

export const reviewHandlers = {
  async REVIEW_ENTRY({ key, rating }) {
    const entry = await findCachedEntry(key);
    const previous = pickReviewFields(entry);
    const wasNew = isNew(entry);
    const wasCheck = isKnown(entry); // a known word, checked to see whether it is still known
    const fields = schedule(entry, rating, todayStr());
    if ('lapses' in fields) previous.lapses = entry.lapses || 0; // so that Undo takes the lapse back too
    await queueReviewUpdate(key, fields);
    // For the share of learned words that is remembered, on the progress page.
    const tested = isLearned(entry);
    const wasDue = countsAsReview(entry, todayStr()); // one of the day's reviews, for the daily limit
    const lapsed = 'lapses' in fields;
    await bumpReviewLog({ fresh: wasNew ? 1 : 0, reviewed: 1, checked: wasCheck ? 1 : 0, due: wasDue ? 1 : 0, tested: tested ? 1 : 0, forgot: lapsed ? 1 : 0 });
    syncSoon();
    return { fields, previous, wasNew, wasCheck, wasDue, tested, lapsed };
  },

  async SET_STATUS({ key, status }) {
    const entry = await findCachedEntry(key);
    const previous = pickReviewFields(entry);
    // The date of a known word is the day of its next check, so a word brought back is due today.
    const fields = status === 'known' ? knownFields(todayStr()) : { status: 'learning', due: isKnown(entry) ? todayStr() : entry.due || todayStr(), interval: entry.interval ?? 0 };
    await queueReviewUpdate(key, fields);
    syncSoon(1500);
    return { fields, previous };
  },

  /** Undo: puts back the review fields a word had before the last answer. */
  async RESTORE_REVIEW({ key, previous, wasNew, wasCheck = false, wasDue = false, tested = false, lapsed = false, counted = true }) {
    await findCachedEntry(key);
    await queueReviewUpdate(key, previous || {});
    if (counted) await bumpReviewLog({ fresh: wasNew ? -1 : 0, reviewed: -1, checked: wasCheck ? -1 : 0, due: wasDue ? -1 : 0, tested: tested ? -1 : 0, forgot: lapsed ? -1 : 0 });
    syncSoon();
    return {};
  },

  /**
   * Practice that does not change the review schedule (a sentence translated, a line of a video
   * typed or said, a story read): it counts for the streak and the daily goal.
   */
  async PRACTICE_DONE({ count = 1 } = {}) {
    await bumpReviewLog({ practised: Math.min(50, Math.max(1, Math.round(Number(count)) || 1)) });
    return {};
  },

  /** Today's counts. With latest, the answers given on other computers are asked for first, so the daily limits hold across them. */
  async GET_REVIEW_LOG({ latest = false } = {}) {
    if (latest) await Promise.race([syncProgress({ maxAgeMs: PROGRESS_FRESH_MS }).catch(() => {}), new Promise((resolve) => setTimeout(resolve, PROGRESS_WAIT_MS))]);
    return getReviewLog();
  },
};
