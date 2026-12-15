/*
 * Adding up the progress of several computers: the streak, the daily goal and the review history.
 *
 * Every computer counts its own answers and writes only its own rows to the "LingoLens Progress" tab
 * of the sheet, so two computers never overwrite each other. The pages show the total. Counts from
 * before this existed cannot be told apart (both computers may hold them after restoring a backup),
 * so the larger count of each day is kept instead of adding them.
 *
 * Pure functions only, so the background and Node tests share them. A history is
 * { 'YYYY-MM-DD': { reviewed, fresh, practised, tested, forgot, due, checked } }.
 */
import { mergeHistory } from './backup.js';
import { EXTRA_COUNTS, pruneHistory } from './progress.js';
import { normalizeDate } from './srs.js';

export const PROGRESS_TAB = 'LingoLens Progress';
export const PROGRESS_HEADERS = ['Day', 'Computer', 'Answers', 'New words', 'Practice', 'Learned words tested', 'Forgotten', 'Due words answered', 'Known words checked'];
/** The counts in the order of the columns. due and checked only matter today, for the daily limits. */
const COUNTS = ['reviewed', 'fresh', 'practised', 'tested', 'forgot', 'due', 'checked'];
/** The name in the Computer column of the counts from before computers were told apart. */
export const EARLIER = 'Before sync';

const whole = (value) => Math.max(0, Math.round(Number(value)) || 0);

function addCounts(a, b) {
  return Object.fromEntries(COUNTS.map((name) => [name, whole(whole(a?.[name]) + (Number(b?.[name]) || 0))]));
}

function largerCounts(a, b) {
  return Object.fromEntries(COUNTS.map((name) => [name, Math.max(whole(a?.[name]), whole(b?.[name]))]));
}

/**
 * The progress of a computer that has not shared it yet, from what it already counted. Today belongs
 * to this computer, and the days before to EARLIER. computer: the name it gets in the sheet.
 */
export function startProgress({ computer, history = {}, log = null, today }) {
  const { [today]: counts, ...earlier } = history || {};
  const own = {};
  if (counts || log?.date === today) own[today] = largerCounts(counts, log?.date === today ? log : null);
  return { computer, sheet: '', tab: null, own, others: {}, earlier, changedAt: 0, syncedAt: 0 };
}

/** Counts an answer (or takes it back, with numbers below zero) on this computer. */
export function countOwn(state, day, counts) {
  return { ...state, own: { ...state.own, [day]: addCounts(state.own[day], counts) } };
}

/** All counts of one day, from every computer. */
export function dayTotal(state, day) {
  return largerCounts(state.earlier[day], addCounts(state.own[day], state.others[day]));
}

/** The review history the pages read: the total of every day. */
export function totalHistory(state, today) {
  const out = {};
  for (const day of new Set([...Object.keys(state.earlier), ...Object.keys(state.others), ...Object.keys(state.own)])) {
    const total = dayTotal(state, day);
    out[day] = { reviewed: total.reviewed, fresh: total.fresh };
    for (const name of EXTRA_COUNTS) if (total[name]) out[day][name] = total[name];
  }
  return pruneHistory(out, today);
}

/** Days too old for the review history are forgotten on this computer. They stay in the sheet. */
export function pruneProgress(state, today) {
  return { ...state, own: pruneHistory(state.own, today), others: pruneHistory(state.others, today), earlier: pruneHistory(state.earlier, today) };
}

/**
 * Gets the progress ready for a sheet. Another sheet than before gets the whole history as EARLIER
 * counts, because the rows of the other computers are in the old sheet.
 */
export function moveToSheet(state, sheet, today) {
  if (state.sheet === sheet) return state;
  if (!state.sheet) return { ...state, sheet };
  const earlier = totalHistory(state, today);
  delete earlier[today];
  return { ...state, sheet, tab: null, own: state.own[today] ? { [today]: state.own[today] } : {}, others: {}, earlier, syncedAt: 0 };
}

/**
 * Reads the rows of the tab (with the header row). Returns { own, others, earlier } as histories and
 * rowOf, the row number of each name and day ("name|day").
 */
export function readProgressRows(values, computer) {
  const rowOf = new Map();
  const byComputer = new Map();
  (values || []).forEach((row, index) => {
    const day = normalizeDate(row?.[0]);
    const name = String(row?.[1] ?? '').trim();
    if (!day || !name) return; // the header row, an empty row or a note
    const days = byComputer.get(name) || {};
    byComputer.set(name, days);
    // A row written twice, for example when the connection broke before Google's answer, counts once.
    days[day] = largerCounts(days[day], Object.fromEntries(COUNTS.map((count, i) => [count, row[i + 2]])));
    const key = `${name}|${day}`;
    if (!rowOf.has(key)) rowOf.set(key, index + 1);
  });
  const others = {};
  for (const [name, days] of byComputer) {
    if (name === computer || name === EARLIER) continue;
    for (const [day, counts] of Object.entries(days)) others[day] = addCounts(others[day], counts);
  }
  return { own: byComputer.get(computer) || {}, others, earlier: byComputer.get(EARLIER) || {}, rowOf };
}

/**
 * Joins this computer's progress with the rows of the tab. Its own counts are right even when the
 * sheet says otherwise. Days it no longer knows are taken back from the sheet.
 */
export function joinProgress(state, sheet) {
  return { ...state, own: { ...sheet.own, ...state.own }, others: sheet.others, earlier: mergeHistory(sheet.earlier, state.earlier) };
}

/**
 * The rows to write so the tab holds this computer's progress: { updates: [{ row, values }], added: [values] }.
 * Rows of other computers are never written.
 */
export function progressWrites(state, sheet) {
  const updates = [];
  const added = [];
  const compare = (name, days, saved) => {
    for (const day of Object.keys(days).sort()) {
      const counts = COUNTS.map((count) => whole(days[day]?.[count]));
      const before = COUNTS.map((count) => whole(saved[day]?.[count]));
      if (counts.every((count, i) => count === before[i])) continue;
      const values = [day, name, ...counts];
      const row = sheet.rowOf.get(`${name}|${day}`);
      if (row) updates.push({ row, values });
      else added.push(values);
    }
  };
  compare(EARLIER, state.earlier, sheet.earlier);
  compare(state.computer, state.own, sheet.own);
  return { updates, added };
}
