/*
 * What the background worker keeps up to date by itself: the daily review log, the number on the
 * toolbar button, the alarm that sends waiting changes to the sheet, and old pronunciations.
 */
import '../shared/common.js';
import '../shared/vocab-cache.js';
import { getConfig, isTemporaryFailure, queueIpaUpdates, refreshVocabulary, syncOutbox } from '../lib/vocabulary.js';
import { describeSyncFailure, syncAccount } from '../lib/account-sync.js';
import { countProgress, syncProgress } from '../lib/progress-sync.js';
import { readOutbox } from '../lib/outbox.js';
import { ipaRepairs } from '../lib/dictionary.js';
import { countToday, queueOptions, todayStr } from '../shared/srs.js';
import { activeDays, nextReminderAt, reminderMessage, streaks } from '../shared/progress.js';
import { logError } from './log.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

// Named before the extension became LingoLens. Chrome keeps alarms, so new names would leave the old ones running.
export const SYNC_ALARM = 'vocabtube-sync';
export const DAILY_ALARM = 'vocabtube-daily';
export const REMINDER_ALARM = 'lingolens-reminder';
export const REMINDER_NOTE = 'lingolens-review-reminder';

/** How many new words were started today, so the daily limit for new words holds across sessions. */
export async function getReviewLog() {
  const { reviewLog } = await chrome.storage.local.get('reviewLog');
  const today = todayStr();
  return reviewLog?.date === today ? { practised: 0, checked: 0, due: 0, ...reviewLog } : { date: today, fresh: 0, reviewed: 0, practised: 0, checked: 0, due: 0 };
}

/**
 * practised: sentences, lines of a video and stories, which count for the streak and the daily goal only.
 * checked: known words checked today, so only a few are asked each day.
 * due: due words reviewed today, for the daily limit of reviews.
 */
export async function bumpReviewLog({ fresh = 0, reviewed = 0, practised = 0, checked = 0, due = 0, tested = 0, forgot = 0 }) {
  await countProgress({ fresh, reviewed, practised, checked, due, tested, forgot });
  syncProgressSoon();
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
      const { total } = countToday(vocab.entries, queueOptions(current, log));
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

/**
 * The daily reminder (off until the learner chooses a time in the popup). The alarm is set for the
 * next time that hour comes, and set again after it rings, so it stays right when the clocks change.
 */
export async function updateReminderAlarm() {
  try {
    const { settings } = await chrome.storage.sync.get('settings');
    const at = nextReminderAt({ ...DEFAULT_SETTINGS, ...(settings || {}) }.reviewReminder);
    const existing = await chrome.alarms.get(REMINDER_ALARM);
    if (!at) {
      if (existing) await chrome.alarms.clear(REMINDER_ALARM);
      return;
    }
    if (existing && Math.abs(existing.scheduledTime - at) < 60_000) return;
    await chrome.alarms.create(REMINDER_ALARM, { when: at });
  } catch (err) {
    logError('reminder', err);
  }
}

/** Shows the reminder when words are waiting today. Nothing is shown when the learner is caught up. */
export async function remindToReview() {
  try {
    const [vocab, { settings }, log, config, { reviewHistory }] = await Promise.all([
      globalThis.LVVocab.read(),
      chrome.storage.sync.get('settings'),
      getReviewLog(),
      getConfig(),
      chrome.storage.local.get('reviewHistory'),
    ]);
    const current = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    if (!current.reviewReminder || !config || !vocab?.entries?.length) return;
    const counts = countToday(vocab.entries, queueOptions(current, log));
    const message = reminderMessage(counts, streaks(activeDays(vocab.entries, reviewHistory)).current);
    if (!message) return;
    await chrome.notifications.create(REMINDER_NOTE, { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon-128.png'), title: 'Time to review your words', message });
  } catch (err) {
    logError('reminder', err);
  } finally {
    await updateReminderAlarm();
  }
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
 * The counts go to the sheet a few seconds after the last answer. A sync that fails is tried again
 * within the hour, and no answer is lost meanwhile. Being offline or signed out is not a problem to report.
 */
let progressTimer = 0;
export function syncProgressSoon(delayMs = 5000, options) {
  clearTimeout(progressTimer);
  progressTimer = setTimeout(() => syncProgress(options).catch((err) => !isTemporaryFailure(err) && logError('progress sync', err)), delayMs);
}

/**
 * Syncs the library, the settings and the rest of the account with the learner's Drive (src/lib/account-sync.js).
 * When another computer connected a different sheet, its words are loaded.
 */
export async function runAccountSync(options) {
  const result = await syncAccount(options);
  if (result.applied?.includes('sheet') && (await getConfig())) refreshVocabulary().catch((err) => !isTemporaryFailure(err) && logError('account sync', err));
  return result;
}

/* A few seconds after the last change, so one request carries the pages turned in that time. What the learner has to know is kept for the pages. */
let accountTimer = 0;
export function syncAccountSoon(delayMs = 3000, options) {
  clearTimeout(accountTimer);
  accountTimer = setTimeout(() => runAccountSync(options).catch((err) => describeSyncFailure(err)?.code === 'SYNC' && logError('account sync', err)), delayMs);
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
