/*
 * Keeps the learner's progress the same on all their computers, through a tab of their own sheet
 * (see src/shared/progress-merge.js for how the counts of several computers are added up).
 *
 * The counts live in chrome.storage.local under "progressSync". After every change the totals are
 * written to "reviewHistory" and "reviewLog", which is all the pages read. They work in the same way
 * when syncing is off, or when there is no connection.
 */
import '../shared/common.js';
import { getAccount } from './auth.js';
import * as api from './sheets.js';
import { getConfig } from './vocabulary.js';
import { withStorageLock } from './outbox.js';
import { mergeHistory } from '../shared/backup.js';
import { todayStr } from '../shared/srs.js';
import { PROGRESS_HEADERS, PROGRESS_TAB, countOwn, dayTotal, joinProgress, moveToSheet, progressWrites, pruneProgress, readProgressRows, startProgress, totalHistory } from '../shared/progress-merge.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

const KEY = 'progressSync';
const LAST_COLUMN = api.colLetter(PROGRESS_HEADERS.length - 1);

/** A name for this computer in the sheet, such as "Windows k3f9a2". It says nothing about the learner. */
function newComputerName() {
  const system = globalThis.navigator?.userAgentData?.platform || 'Computer';
  return `${system} ${Math.random().toString(36).slice(2, 8)}`;
}

async function readProgress(today) {
  const { [KEY]: state, reviewHistory, reviewLog } = await chrome.storage.local.get([KEY, 'reviewHistory', 'reviewLog']);
  return state || startProgress({ computer: newComputerName(), history: reviewHistory, log: reviewLog, today });
}

/** Changes the stored progress and the totals the pages read. Returns the new progress. */
function updateProgress(change) {
  return withStorageLock(async () => {
    const today = todayStr();
    const state = pruneProgress(change(await readProgress(today), today), today);
    const { reviewed, fresh, practised, checked, due } = dayTotal(state, today);
    await chrome.storage.local.set({ [KEY]: state, reviewHistory: totalHistory(state, today), reviewLog: { date: today, fresh, reviewed, practised, checked, due } });
    return state;
  });
}

/** Counts answers of today on this computer. Numbers below zero take an answer back. */
export function countProgress(counts) {
  return updateProgress((state, today) => ({ ...countOwn(state, today, counts), changedAt: Date.now() }));
}

/** Adds the history of a backup. A day in both keeps the larger counts. */
export function restoreHistory(history) {
  return updateProgress((state) => ({ ...state, earlier: mergeHistory(state.earlier, history), changedAt: Date.now() }));
}

/* ---------- the tab in the sheet ---------- */

/** The progress tab with its rows, or null when the sheet has none yet. A renamed tab is found by its id. */
async function readTab(spreadsheetId, tab) {
  const read = async (known) => ({ tab: known, values: await api.getValues(spreadsheetId, `${api.quoteSheet(known.title)}!A1:${LAST_COLUMN}`) });
  try {
    if (tab) return await read(tab);
  } catch (err) {
    if (err?.status !== 400) throw err; // 400: there is no tab with that name now
  }
  const meta = await api.getSpreadsheet(spreadsheetId);
  const tabs = (meta.sheets || []).map((sheet) => sheet.properties);
  const found = (tab && tabs.find((t) => t.sheetId === tab.sheetId)) || tabs.find((t) => t.title === PROGRESS_TAB);
  return found ? read({ title: found.title, sheetId: found.sheetId }) : null;
}

async function createTab(spreadsheetId) {
  try {
    const sheetId = await api.addTab(spreadsheetId, PROGRESS_TAB, PROGRESS_HEADERS.length);
    return { tab: { title: PROGRESS_TAB, sheetId }, values: [] };
  } catch (err) {
    // Another computer made the tab a moment earlier.
    const made = err?.status === 400 ? await readTab(spreadsheetId, null) : null;
    if (!made) throw err;
    return made;
  }
}

async function writeTab(spreadsheetId, { tab, values }, { updates, added }) {
  const title = api.quoteSheet(tab.title);
  const data = updates.map(({ row, values: cells }) => ({ range: `${title}!A${row}:${LAST_COLUMN}${row}`, values: [cells] }));
  if (!values.length) data.unshift({ range: `${title}!A1:${LAST_COLUMN}1`, values: [PROGRESS_HEADERS] });
  if (data.length) await api.batchUpdateValues(spreadsheetId, data);
  if (added.length) await api.appendRows(spreadsheetId, `${title}!A1`, added);
}

async function syncOnce({ maxAgeMs = 0 } = {}) {
  const [config, account, { settings }] = await Promise.all([getConfig(), getAccount(), chrome.storage.sync.get('settings')]);
  if (!config || !account || !{ ...DEFAULT_SETTINGS, ...(settings || {}) }.syncProgress) return { skipped: true };
  const { spreadsheetId } = config;
  const startedAt = Date.now();
  // Stored before anything is sent, so the rows keep this computer's name even when the answer never arrives.
  const before = await updateProgress((state, today) => moveToSheet(state, spreadsheetId, today));
  const changed = before.changedAt >= before.syncedAt;
  if (!changed && startedAt - before.syncedAt < maxAgeMs) return { cached: true };

  let found = await readTab(spreadsheetId, before.tab);
  let sheet = readProgressRows(found?.values, before.computer);
  let writes = progressWrites(joinProgress(before, sheet), sheet);
  // The tab is only added once there is something to keep in it.
  if (!found && writes.added.length) {
    found = await createTab(spreadsheetId);
    sheet = readProgressRows(found.values, before.computer);
    writes = progressWrites(joinProgress(before, sheet), sheet);
  }
  if (found && (writes.updates.length || writes.added.length)) await writeTab(spreadsheetId, found, writes);

  // Answers given in the meantime are in the stored progress and stay there for the next time. When the data
  // was cleared, or another account signed in, the stored progress is a new one and these rows are not for it.
  await updateProgress((state) => {
    if (state.computer !== before.computer || state.sheet !== spreadsheetId) return state;
    return { ...joinProgress(state, sheet), tab: found?.tab || null, syncedAt: startedAt };
  });
  return { synced: true };
}

/* One sync at a time, so this computer never adds the same row twice. */
let running = Promise.resolve();

/**
 * Sends this computer's counts to the sheet and reads those of the others. With maxAgeMs, nothing is
 * asked when the last sync is newer than that and nothing changed since. Rejects when Google cannot be
 * reached. The counts then stay on this computer until the next time.
 */
export function syncProgress(options) {
  const run = running.then(() => syncOnce(options));
  running = run.catch(() => {});
  return run;
}
