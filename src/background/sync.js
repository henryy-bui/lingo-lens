/*
 * What the background worker keeps up to date by itself: the daily review log, the number on the
 * toolbar button, the alarm that sends waiting changes to the sheet, and old pronunciations.
 */
import '../shared/common.js';
import '../shared/vocab-cache.js';
import { getConfig, queueIpaUpdates, syncOutbox } from '../lib/vocabulary.js';
import { readOutbox } from '../lib/outbox.js';
import { ipaRepairs } from '../lib/dictionary.js';
import { countToday, todayStr } from '../shared/srs.js';
import { addToHistory, pruneHistory } from '../shared/progress.js';
import { logError } from './log.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

// Named before the extension became LingoLens. Chrome keeps alarms, so new names would leave the old ones running.
export const SYNC_ALARM = 'vocabtube-sync';
export const DAILY_ALARM = 'vocabtube-daily';

/** How many new words were started today, so the daily limit for new words holds across sessions. */
export async function getReviewLog() {
  const { reviewLog } = await chrome.storage.local.get('reviewLog');
  const today = todayStr();
  return reviewLog?.date === today ? reviewLog : { date: today, fresh: 0, reviewed: 0 };
}

export async function bumpReviewLog({ fresh = 0, reviewed = 0 }) {
  const log = await getReviewLog();
  log.fresh = Math.max(0, log.fresh + fresh);
  log.reviewed = Math.max(0, log.reviewed + reviewed);
  // The progress page shows reviews per day and the streak from this history.
  const { reviewHistory } = await chrome.storage.local.get('reviewHistory');
  const history = pruneHistory(addToHistory(reviewHistory, log.date, { fresh, reviewed }), log.date);
  await chrome.storage.local.set({ reviewLog: log, reviewHistory: history });
}

export async function updateBadge() {
  try {
    const [vocab, { settings }, log, config] = await Promise.all([
      globalThis.LVVocab.read(),
      chrome.storage.sync.get('settings'),
      getReviewLog(),
      getConfig(),
    ]);
    const current = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    let text = '';
    if (current.reviewBadge && config && vocab?.entries?.length) {
      const { total } = countToday(vocab.entries, { newLimit: Number(current.newPerDay) || 0, newSeenToday: log.fresh });
      if (total > 0) text = total > 99 ? '99+' : String(total);
    }
    await chrome.action.setBadgeBackgroundColor({ color: '#4f46e5' });
    await chrome.action.setBadgeText({ text });
    await chrome.action.setTitle({ title: text ? `LingoLens: ${text} words to review today` : 'LingoLens' });
  } catch (err) {
    logError('badge', err);
  }
}

/*
 * A review answer changes the words and the review count one after the other. The badge is counted
 * once for both, because each count reads every saved word.
 */
let badgeTimer = 0;
export function updateBadgeSoon(delayMs = 150) {
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(updateBadge, delayMs);
}

/** Keeps a one minute retry alarm while changes are waiting. Waits for sign in when that is the problem. */
export async function updateSyncAlarm() {
  const { items, error } = await readOutbox();
  const config = await getConfig();
  const key = config && `${config.spreadsheetId}:${config.sheetId}`;
  const waiting = items.some((item) => item.sheetKey === key) && error?.code !== 'AUTH';
  const existing = await chrome.alarms.get(SYNC_ALARM);
  if (waiting && !existing) chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 1 });
  else if (!waiting && existing) chrome.alarms.clear(SYNC_ALARM);
}

/* Review answers are sent a few seconds later, so one request carries several answers. */
let syncTimer = 0;
export function syncSoon(delayMs = 4000) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncOutbox().catch(() => {}), delayMs);
}

/*
 * Earlier versions saved some pronunciations with the stress mark in the wrong place ("rɪtˈrivəl")
 * or in Wiktionary's notation. They are corrected in the cache and the sheet when LingoLens starts
 * and each time the words are loaded from the sheet. Correct pronunciations are left alone.
 */
let repairTimer = 0;
export function repairSavedIpaSoon(delay = 2000) {
  clearTimeout(repairTimer);
  repairTimer = setTimeout(async () => {
    try {
      const vocab = await globalThis.LVVocab.read();
      const fixes = ipaRepairs(vocab?.entries);
      if (fixes.length && (await queueIpaUpdates(fixes))) syncSoon();
    } catch (err) {
      logError('IPA repair', err);
    }
  }, delay);
}
