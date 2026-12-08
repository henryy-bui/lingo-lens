/*
 * Numbers for the progress page: the daily streak, words saved per week, reviews per day, the
 * reviews coming up, words by CEFR level and where the words came from.
 *
 * Pure functions only, so they run on the progress page and in Node tests. Dates are YYYY-MM-DD in
 * the learner's own time zone, as everywhere else in LingoLens.
 */
import { addDays, isKnown, isNew, normalizeDate, todayStr } from './srs.js';

/** How many days of review history the background keeps. */
export const HISTORY_DAYS = 400;

/**
 * Removes days older than HISTORY_DAYS from the review history ({ 'YYYY-MM-DD': { reviewed, fresh, practised, tested, forgot } }).
 * reviewed: answers on review cards. fresh: new words started. practised: sentences translated,
 * lines of a video typed or said, and stories read, which never change the review schedule.
 */
export function pruneHistory(history, today = todayStr()) {
  const oldest = addDays(today, -HISTORY_DAYS);
  return Object.fromEntries(Object.entries(history || {}).filter(([day]) => day > oldest));
}

/** The counts a day of the history may carry besides reviewed and fresh. They are only stored when above zero. */
export const EXTRA_COUNTS = Object.freeze(['practised', 'tested', 'forgot']);

/**
 * Adds review counts to a day of the history and returns the new history.
 * tested: answers on words the learner had already learned. forgot: how many of those were "Again".
 */
export function addToHistory(history, day, { reviewed = 0, fresh = 0, ...extra } = {}) {
  const next = { ...(history || {}) };
  const current = next[day] || { reviewed: 0, fresh: 0 };
  next[day] = { reviewed: Math.max(0, current.reviewed + reviewed), fresh: Math.max(0, current.fresh + fresh) };
  for (const name of EXTRA_COUNTS) {
    const count = Math.max(0, (current[name] || 0) + (extra[name] || 0));
    if (count) next[day][name] = count;
  }
  return next;
}

/** Fewer answers than this say too little about how well words are remembered. */
export const RETENTION_MIN = 10;

/**
 * How well learned words were remembered over the last `days` days: of the answers on words that
 * had been learned before, the share that was not "Again". rate is null while there are too few.
 */
export function retention(history, today = todayStr(), days = 30) {
  let tested = 0;
  let forgot = 0;
  for (let i = 0; i < days; i++) {
    const counts = history?.[addDays(today, -i)];
    tested += counts?.tested || 0;
    forgot += Math.min(counts?.forgot || 0, counts?.tested || 0);
  }
  return { tested, forgot, remembered: tested - forgot, rate: tested >= RETENTION_MIN ? Math.round(((tested - forgot) / tested) * 100) : null };
}

/** Days on which the learner reviewed, practised or saved at least one word. */
export function activeDays(entries, history) {
  const days = new Set();
  for (const [day, counts] of Object.entries(history || {})) if (counts?.reviewed > 0 || counts?.practised > 0) days.add(day);
  for (const entry of entries || []) {
    const day = normalizeDate(entry?.added);
    if (day) days.add(day);
  }
  return days;
}

/**
 * The current streak (days in a row with some practice, ending today, or yesterday when today has
 * no practice yet, so the streak does not look broken in the morning) and the best streak.
 */
export function streaks(days, today = todayStr()) {
  let current = 0;
  let day = days.has(today) ? today : addDays(today, -1);
  while (days.has(day)) {
    current += 1;
    day = addDays(day, -1);
  }
  let best = 0;
  let run = 0;
  let previous = null;
  for (const d of [...days].sort()) {
    run = previous && addDays(previous, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    previous = d;
  }
  return { current, best: Math.max(best, current), practisedToday: days.has(today) };
}

/**
 * The daily goal: answers given today (review cards, plus sentences, lines and stories practised)
 * against the goal from the settings. A goal of 0 means the learner switched it off.
 */
export function goalStatus(log, goal) {
  const target = Math.max(0, Math.round(Number(goal)) || 0);
  const done = Math.max(0, (Number(log?.reviewed) || 0) + (Number(log?.practised) || 0));
  return { done, goal: target, reached: target > 0 && done >= target, left: Math.max(0, target - done) };
}

/** One line about the streak and the daily goal, for the popup and the end of a review. */
export function goalLine(streak, status) {
  const parts = [];
  if (streak.current > 0) parts.push(`Day streak: ${streak.current} ${streak.current === 1 ? 'day' : 'days'}`);
  if (status.goal > 0) parts.push(status.reached ? `Daily goal reached: ${status.done} of ${status.goal} answers` : `Today: ${status.done} of ${status.goal} answers`);
  return parts.join('. ') + (parts.length ? '.' : '');
}

/**
 * When the daily reminder is next due, in milliseconds: today at "HH:MM" in the learner's own time
 * zone, or tomorrow when that moment has passed. Returns null when the reminder is off.
 */
export function nextReminderAt(time, now = new Date()) {
  const match = String(time ?? '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  const at = new Date(now);
  at.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** The text of the daily reminder, or '' when nothing is waiting, so no reminder is shown. */
export function reminderMessage({ due = 0, fresh = 0 } = {}, streak = 0) {
  const total = due + fresh;
  if (total <= 0) return '';
  const parts = [];
  if (due) parts.push(`${due} to review`);
  if (fresh) parts.push(`${fresh} new`);
  const keep = streak > 1 ? ` Keep your ${streak} day streak going.` : '';
  return `${total} ${total === 1 ? 'word is' : 'words are'} waiting for you today: ${parts.join(' and ')}.${keep}`;
}

/** Monday of the week that contains the day. */
export function weekStart(day) {
  const [y, m, d] = day.split('-').map(Number);
  const weekday = (new Date(y, m - 1, d).getDay() + 6) % 7; // Monday 0 ... Sunday 6
  return addDays(day, -weekday);
}

/** Words saved in each of the last `weeks` weeks, oldest first: [{ week, count }]. */
export function wordsPerWeek(entries, today = todayStr(), weeks = 12) {
  const thisWeek = weekStart(today);
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) out.push({ week: addDays(thisWeek, -7 * i), count: 0 });
  const index = new Map(out.map((row, i) => [row.week, i]));
  // Many words share a day, so each day's week is worked out once.
  const weekOf = new Map();
  for (const entry of entries || []) {
    const day = normalizeDate(entry?.added);
    if (!day) continue;
    if (!weekOf.has(day)) weekOf.set(day, weekStart(day));
    const i = index.get(weekOf.get(day));
    if (i != null) out[i].count += 1;
  }
  return out;
}

/** Reviews on each of the last `days` days, oldest first: [{ day, reviewed, fresh }]. */
export function reviewsPerDay(history, today = todayStr(), days = 30) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = addDays(today, -i);
    const counts = history?.[day] || {};
    out.push({ day, reviewed: counts.reviewed || 0, fresh: counts.fresh || 0 });
  }
  return out;
}

/** Words due on each of the next `days` days, starting today (today includes words that are overdue). */
export function forecast(entries, today = todayStr(), days = 7) {
  const out = [];
  for (let i = 0; i < days; i++) out.push({ day: addDays(today, i), count: 0 });
  const last = out[out.length - 1].day;
  for (const entry of entries || []) {
    if (!entry || isKnown(entry) || isNew(entry)) continue;
    const due = normalizeDate(entry.due) || today;
    if (due > last) continue;
    const i = due <= today ? 0 : out.findIndex((row) => row.day === due);
    if (i >= 0) out[i].count += 1;
  }
  return out;
}

/** How many words are new, being learned and known. */
export function statusCounts(entries) {
  const counts = { total: 0, fresh: 0, learning: 0, known: 0 };
  for (const entry of entries || []) {
    if (!entry?.key) continue;
    counts.total += 1;
    if (isKnown(entry)) counts.known += 1;
    else if (isNew(entry)) counts.fresh += 1;
    else counts.learning += 1;
  }
  return counts;
}

export const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** Saved single words by CEFR level, plus phrases and words that are not in the CEFR lists. */
export function wordsByLevel(entries, levelOf) {
  const counts = Object.fromEntries([...LEVEL_ORDER, 'other'].map((level) => [level, 0]));
  for (const entry of entries || []) {
    if (!entry?.key) continue;
    const level = entry.key.includes(' ') ? '' : levelOf(entry.key);
    counts[LEVEL_ORDER.includes(level) ? level : 'other'] += 1;
  }
  return counts;
}

/** A short name for where a word came from: YouTube, Udemy, Coursera, a PDF's name or a website. */
export function sourceLabel(source) {
  const text = String(source || '').trim();
  if (!text) return '';
  const local = text.match(/^(.+?\.pdf) \(local file\)/i);
  if (local) return local[1];
  if (text.startsWith('Pasted text: ')) return 'Pasted text';
  const book = text.match(/^(.+?) \(EPUB\)/);
  if (book) return book[1];
  let url;
  try {
    url = new URL(text);
  } catch {
    return '';
  }
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') return 'YouTube';
  if (host === 'udemy.com' || host.endsWith('.udemy.com')) return 'Udemy';
  if (host === 'coursera.org' || host.endsWith('.coursera.org')) return 'Coursera';
  if (/\.pdf$/i.test(url.pathname)) {
    const name = url.pathname.split('/').filter(Boolean).pop() || host;
    try {
      return decodeURIComponent(name);
    } catch {
      return name;
    }
  }
  return host;
}

/** The places most words came from: [{ label, count }], most first. A word counts once per place. */
export function topSources(entries, limit = 8) {
  const counts = new Map();
  for (const entry of entries || []) {
    const labels = new Set((entry?.sources || []).map(sourceLabel).filter(Boolean));
    for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}
