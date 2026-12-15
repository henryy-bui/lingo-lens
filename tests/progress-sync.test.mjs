import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeSheets, installChromeMock } from './fake-google.mjs';
import { addDays, todayStr } from '../src/shared/srs.js';
import { EARLIER, PROGRESS_TAB, dayTotal, startProgress } from '../src/shared/progress-merge.js';

installChromeMock();
const { claimDataFor, connectSheet } = await import('../src/lib/vocabulary.js');
const { countProgress, restoreHistory, syncProgress } = await import('../src/lib/progress-sync.js');

const TODAY = todayStr();
const YESTERDAY = addDays(TODAY, -1);
const config = { spreadsheetId: 'sheet123', sheetId: 0, sheetTitle: 'Sheet1' };
let fake;

/** A computer with its own storage, connected to the sheet. use() makes it the one that runs next. */
function computer(local = {}) {
  const storage = installChromeMock();
  const { chrome } = globalThis;
  storage.sync.sheetConfig = { ...config };
  Object.assign(storage.local, local);
  return { storage, use: () => (globalThis.chrome = chrome) };
}
const rows = () => fake.tab(PROGRESS_TAB).slice(1).map((row) => row.map(String));
const requests = () => fake.calls.length;

beforeEach(() => {
  fake = createFakeSheets({ tabs: { Sheet1: [['Word']] } });
  globalThis.fetch = fake.fetch;
});

test('answers given on two computers are added up, and each writes only its own rows', async () => {
  const desktop = computer();
  const laptop = computer();

  desktop.use();
  await countProgress({ reviewed: 8, fresh: 3, due: 5 });
  await syncProgress();
  laptop.use();
  await countProgress({ reviewed: 12, practised: 2, tested: 4, forgot: 1 });
  await syncProgress();
  assert.deepEqual(laptop.storage.local.reviewHistory, { [TODAY]: { reviewed: 20, fresh: 3, practised: 2, tested: 4, forgot: 1 } });
  assert.deepEqual(laptop.storage.local.reviewLog, { date: TODAY, reviewed: 20, fresh: 3, practised: 2, checked: 0, due: 5 }, 'the daily limits count both computers');

  desktop.use();
  await countProgress({ reviewed: 1 });
  await syncProgress();
  assert.equal(desktop.storage.local.reviewLog.reviewed, 21);
  assert.equal(rows().length, 2, 'one row for each computer');
  assert.deepEqual(rows().map((row) => row[2]), ['9', '12']);
  assert.equal(fake.tab('Sheet1').length, 1, 'the words are not touched');
  assert.equal(fake.sheets.at(-1).title, PROGRESS_TAB, 'the tab is added at the end');
});

test('a day from before sync keeps the larger count, so a restored backup is not counted twice', async () => {
  const history = { [YESTERDAY]: { reviewed: 10, fresh: 2 } };
  const desktop = computer({ reviewHistory: { ...history, [TODAY]: { reviewed: 4, fresh: 0 } }, reviewLog: { date: TODAY, reviewed: 4, fresh: 0, due: 4 } });
  const laptop = computer({ reviewHistory: { [YESTERDAY]: { reviewed: 13, fresh: 1 } } });
  desktop.use();
  await syncProgress();
  laptop.use();
  await syncProgress();
  await restoreHistory(history);
  await syncProgress();
  assert.deepEqual(laptop.storage.local.reviewHistory, { [YESTERDAY]: { reviewed: 13, fresh: 2 }, [TODAY]: { reviewed: 4, fresh: 0 } });
  assert.deepEqual(rows().filter((row) => row[1] === EARLIER).map((row) => [row[0], row[2]]), [[YESTERDAY, '13']]);
});

test('an answer taken back is taken back in the sheet too', async () => {
  const desktop = computer();
  await countProgress({ reviewed: 2, due: 2 });
  await syncProgress();
  await countProgress({ reviewed: -1, due: -1 });
  await syncProgress();
  assert.equal(rows()[0][2], '1');
  assert.equal(desktop.storage.local.reviewLog.due, 1);
});

test('offline answers stay on this computer and are sent later', async () => {
  const desktop = computer();
  await countProgress({ reviewed: 1 });
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(syncProgress(), TypeError);
  await countProgress({ reviewed: 1 });
  assert.equal(desktop.storage.local.reviewLog.reviewed, 2);
  globalThis.fetch = fake.fetch;
  await syncProgress({ maxAgeMs: 3600_000 });
  assert.deepEqual(rows().map((row) => row[2]), ['2']);
});

test('a row that reached the sheet without an answer from Google is not added again', async () => {
  const desktop = computer();
  await countProgress({ reviewed: 3 });
  globalThis.fetch = async (url, options) => {
    const answer = await fake.fetch(url, options);
    if (String(url).includes(':append')) throw new TypeError('connection lost');
    return answer;
  };
  await assert.rejects(syncProgress(), TypeError);
  globalThis.fetch = fake.fetch;
  await syncProgress();
  assert.equal(rows().length, 1);
  assert.equal(desktop.storage.local.reviewLog.reviewed, 3);
});

test('nothing is asked when the last sync is recent, when syncing is off, or when signed out', async () => {
  const desktop = computer();
  await countProgress({ reviewed: 1 });
  await new Promise((resolve) => setTimeout(resolve, 2)); // later than the answer, also on a fast computer
  await syncProgress();
  const before = requests();
  assert.deepEqual(await syncProgress({ maxAgeMs: 60_000 }), { cached: true });
  desktop.storage.sync.settings = { syncProgress: false };
  assert.deepEqual(await syncProgress(), { skipped: true });
  desktop.storage.sync.settings = {};
  delete desktop.storage.local.authAccount;
  assert.deepEqual(await syncProgress(), { skipped: true });
  assert.equal(requests(), before);
});

test('no tab is added while there is nothing to keep, and a renamed tab is found again', async () => {
  computer();
  await syncProgress();
  assert.equal(fake.sheets.length, 1);
  await countProgress({ reviewed: 1 });
  await syncProgress();
  fake.sheets[1].title = 'My progress';
  await countProgress({ reviewed: 1 });
  await syncProgress();
  assert.equal(fake.sheets.length, 2);
  assert.equal(fake.tab('My progress')[1][2], 2);
});

test('another sheet gets the whole history, and clearing this computer keeps what is in the sheet', async () => {
  const desktop = computer({ reviewHistory: { [YESTERDAY]: { reviewed: 5, fresh: 0 } } });
  await countProgress({ reviewed: 2 });
  await syncProgress();

  const other = createFakeSheets({ id: 'sheet456', tabs: { Words: [['Word']] } });
  globalThis.fetch = other.fetch;
  desktop.storage.sync.sheetConfig = { ...config, spreadsheetId: 'sheet456', sheetTitle: 'Words' };
  await syncProgress();
  assert.deepEqual(desktop.storage.local.reviewHistory, { [YESTERDAY]: { reviewed: 5, fresh: 0 }, [TODAY]: { reviewed: 2, fresh: 0 } });
  assert.equal(other.tab(PROGRESS_TAB).length, 3);

  for (const key of ['progressSync', 'reviewHistory', 'reviewLog']) delete desktop.storage.local[key];
  await countProgress({ reviewed: 1 });
  await syncProgress();
  assert.equal(desktop.storage.local.reviewLog.reviewed, 3, 'a cleared computer starts new rows and keeps the old ones');
  assert.equal(other.tab(PROGRESS_TAB).length, 4);
});

test('the progress of one account is set aside while another is signed in', async () => {
  const { storage } = computer();
  storage.local.dataOwner = 'learner@example.com';
  await countProgress({ reviewed: 7 });
  assert.equal(await claimDataFor('second@example.com'), true);
  assert.equal(storage.local.reviewHistory, undefined);
  assert.equal(storage.local.progressSync, undefined);
  await countProgress({ reviewed: 1 });
  assert.equal(storage.local.reviewHistory[TODAY].reviewed, 1);
  assert.equal(await claimDataFor('learner@example.com'), true);
  assert.equal(storage.local.reviewHistory[TODAY].reviewed, 7);
});

test('practice from before the first sign in is kept', async () => {
  const { storage } = computer();
  delete storage.sync.sheetConfig;
  await countProgress({ practised: 3 });
  assert.equal(await claimDataFor('learner@example.com'), false);
  assert.equal(storage.local.reviewHistory[TODAY].practised, 3);
});

test('a link without a tab never connects the progress tab as the word list', async () => {
  computer();
  fake = createFakeSheets({ tabs: { [PROGRESS_TAB]: [['Day', 'Computer']], Words: [['Word']] } });
  globalThis.fetch = fake.fetch;
  const { config: connected } = await connectSheet('https://docs.google.com/spreadsheets/d/sheet123/edit');
  assert.equal(connected.sheetTitle, 'Words');
});

test('today starts with what this computer already counted', () => {
  const state = startProgress({ computer: 'Linux a', history: { [YESTERDAY]: { reviewed: 2 }, [TODAY]: { reviewed: 5, fresh: 1 } }, log: { date: TODAY, reviewed: 5, fresh: 1, checked: 2 }, today: TODAY });
  assert.deepEqual(Object.keys(state.earlier), [YESTERDAY]);
  assert.equal(dayTotal(state, TODAY).checked, 2);
  assert.equal(dayTotal(state, TODAY).reviewed, 5);
});
