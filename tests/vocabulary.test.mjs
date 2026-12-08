import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { cachedWords, installChromeMock, createFakeSheets } from './fake-google.mjs';

installChromeMock();
const { connectSheet, connectSpreadsheetId, saveEntry, deleteEntry, readExamples, setExamples, cleanExamples, resolveColumns, queueReviewUpdate, queueIpaUpdate, syncOutbox, refreshVocabulary, readAllEntries, importEntries } = await import('../src/lib/vocabulary.js');
const { parseSheetUrl, colLetter, quoteSheet } = await import('../src/lib/sheets.js');
const { normalizeTerm, normalizeSentence, cleanToken, formatIpa } = globalThis.LV;

let storage;
beforeEach(() => {
  storage = installChromeMock();
});

const URL_FOR = (fake, gid) => `https://docs.google.com/spreadsheets/d/${fake.id}/edit${gid != null ? `#gid=${gid}` : ''}`;

test('text helpers', () => {
  assert.equal(cleanToken('"Hello,'), 'Hello');
  assert.equal(cleanToken("don't."), "don't");
  assert.equal(normalizeTerm('  Give   UP! '), 'give up');
  assert.equal(normalizeTerm('It’s'), "it's");
  assert.equal(normalizeSentence('I gave up, finally!'), normalizeSentence('i gave up finally'));
});

test('sheet url parsing and A1 helpers', () => {
  assert.deepEqual(parseSheetUrl('https://docs.google.com/spreadsheets/d/1AbC_d-EfG/edit#gid=42'), { spreadsheetId: '1AbC_d-EfG', gid: 42 });
  assert.deepEqual(parseSheetUrl('https://docs.google.com/spreadsheets/d/1AbC/edit?usp=sharing'), { spreadsheetId: '1AbC', gid: null });
  assert.equal(parseSheetUrl('https://example.com'), null);
  assert.equal(colLetter(0), 'A');
  assert.equal(colLetter(25), 'Z');
  assert.equal(colLetter(26), 'AA');
  assert.equal(quoteSheet("Tom's words"), "'Tom''s words'");
});

test('header detection supports other languages and custom order', () => {
  assert.deepEqual(resolveColumns(['English', 'Nghĩa', 'Loại từ', 'Ví dụ']), { word: 0, meaning: 1, type: 2, example: 3 });
  assert.deepEqual(resolveColumns(['단어', '뜻']), { word: 0, meaning: 1 });
  assert.deepEqual(resolveColumns(['Notes', 'Word']), { word: 1 });
  assert.deepEqual(resolveColumns(['Từ vựng', 'Phiên âm', 'Nghĩa']), { word: 0, ipa: 1, meaning: 2 });
  assert.deepEqual(resolveColumns(['単語', '発音']), { word: 0, ipa: 1 });
});

test('the IPA is always saved in one form, between slashes', () => {
  assert.equal(formatIpa('/həˈləʊ/'), '/həˈləʊ/');
  assert.equal(formatIpa(' [ˈhæpi] '), '/ˈhæpi/');
  assert.equal(formatIpa('ˈbɑtəl'), '/ˈbɑtəl/');
  assert.equal(formatIpa('  '), '');
  assert.equal(formatIpa(undefined), '');
});

test('connecting an empty tab writes the default headers', async () => {
  const fake = createFakeSheets({ tabs: { Sheet1: [] } });
  globalThis.fetch = fake.fetch;
  const result = await connectSheet(URL_FOR(fake));
  assert.equal(result.count, 0);
  assert.deepEqual(fake.tab('Sheet1')[0], ['Word', 'IPA', 'Meaning', 'Type', 'Example', 'Source', 'Date Added']);
  assert.equal(storage.sync.sheetConfig.sheetTitle, 'Sheet1');
});

test('the gid in the link selects the tab', async () => {
  const fake = createFakeSheets({ tabs: { First: [['Word']], Second: [['Word'], ['hello']] } });
  globalThis.fetch = fake.fetch;
  const result = await connectSheet(URL_FOR(fake, 100));
  assert.equal(result.config.sheetTitle, 'Second');
  assert.equal(result.count, 1);
});

test('a new word creates a row, and saving it again only adds the example to the same row', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));

  const first = await saveEntry({ word: 'Give up', meaning: 'stop trying', type: 'phrasal verb', example: 'Never give up on your dreams', source: 'https://youtu.be/a' });
  assert.equal(first.status, 'created');
  assert.equal(first.row, 2);

  const second = await saveEntry({ word: 'give UP', meaning: 'something else', type: 'verb', example: 'She gave up smoking last year.', source: 'https://youtu.be/b' });
  assert.equal(second.status, 'updated');
  assert.equal(second.row, 2);
  assert.equal(second.exampleCount, 2);

  const grid = fake.tab('Vocab');
  assert.equal(grid.length, 2, 'still only the header and one word row');
  const [word, ipa, meaning, type, example, source] = grid[1];
  assert.equal(word, 'Give up');
  assert.equal(ipa, '', 'no IPA was given');
  assert.equal(meaning, 'stop trying', 'existing meaning is never overwritten');
  assert.equal(type, 'phrasal verb');
  assert.equal(example, 'Never give up on your dreams\nShe gave up smoking last year.');
  assert.equal(source, 'https://youtu.be/a\nhttps://youtu.be/b');

  const third = await saveEntry({ word: 'give up', example: 'never give up on your dreams!' });
  assert.equal(third.status, 'duplicate');
  assert.equal(fake.tab('Vocab')[1][4].split('\n').length, 2, 'duplicate example is not added');

  assert.deepEqual(cachedWords(storage).entries.map((e) => [e.key, e.examples]), [['give up', 2]]);
});

test('works with an existing sheet that uses its own headers and column order', async () => {
  const fake = createFakeSheets({
    tabs: {
      'Từ vựng': [
        ['Ví dụ', 'English', 'Nghĩa'],
        ['I run every day', 'run', 'chạy'],
        ['', '', ''],
        ['', 'apple', 'quả táo'],
      ],
    },
  });
  globalThis.fetch = fake.fetch;
  const connected = await connectSheet(URL_FOR(fake));
  assert.deepEqual(connected.addedColumns, ['Type', 'Source', 'Date Added']);
  assert.equal(connected.count, 2);

  const updated = await saveEntry({ word: 'Apple', example: 'An apple a day keeps the doctor away', type: 'noun' });
  assert.equal(updated.status, 'updated');
  assert.equal(updated.row, 4);
  const grid = fake.tab('Từ vựng');
  assert.equal(grid[3][0], 'An apple a day keeps the doctor away');
  assert.equal(grid[3][3], 'noun', 'blank type gets filled in');

  const created = await saveEntry({ word: 'take off', meaning: 'cất cánh', example: 'The plane will take off soon' });
  assert.equal(created.status, 'created');
  assert.equal(created.row, 5, 'new rows go after the last used row, not into the gap');
  assert.equal(grid[4][1], 'take off');
  assert.equal(grid[4][0], 'The plane will take off soon');
});

test('a sheet LingoLens was not given asks for access in the file picker, with its id', async () => {
  const fake = createFakeSheets({ id: 'mine', tabs: { Vocab: [['Word']] } });
  globalThis.fetch = fake.fetch;
  await assert.rejects(connectSheet('https://docs.google.com/spreadsheets/d/someoneElsesSheet/edit'), (err) => err.code === 'NEED_ACCESS' && err.spreadsheetId === 'someoneElsesSheet');

  const connected = await connectSpreadsheetId('mine');
  assert.equal(connected.config.spreadsheetId, 'mine');
  await assert.rejects(connectSpreadsheetId('../bad'), (err) => err.code === 'BAD_ID');

  // Access to the connected sheet is lost, for example after the switch to the drive.file scope.
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({ error: { message: 'Requested entity was not found.' } }), text: async () => '' });
  await assert.rejects(refreshVocabulary(), (err) => err.code === 'NEED_ACCESS' && err.spreadsheetId === 'mine');
  await assert.rejects(saveEntry({ word: 'gist', example: 'The gist.' }), (err) => err.code === 'NEED_ACCESS');
  assert.equal(storage.local.outbox, undefined, 'a save that needs access is not queued, the learner is told at once');

  // A Google Sheets API that is turned off is still reported as that, not as missing access.
  globalThis.fetch = async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'Google Sheets API has not been used in project 1 before or it is disabled.' } }), text: async () => '' });
  await assert.rejects(refreshVocabulary(), (err) => err.code !== 'NEED_ACCESS' && err.status === 403);
});

test('a sheet without a Word column gives a clear error', async () => {
  const fake = createFakeSheets({ tabs: { Data: [['Name', 'Score']] } });
  globalThis.fetch = fake.fetch;
  await assert.rejects(connectSheet(URL_FOR(fake)), (err) => err.code === 'NO_WORD_COLUMN');
});

test('a renamed tab is found again by its id', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  fake.sheets[0].title = 'Renamed';
  const result = await saveEntry({ word: 'hello', example: 'hello there' });
  assert.equal(result.status, 'created');
  assert.equal(storage.sync.sheetConfig.sheetTitle, 'Renamed');
});

test('two quick saves of the same new word still produce one row', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  const [a, b] = await Promise.all([
    saveEntry({ word: 'benchmark', example: 'first example' }),
    saveEntry({ word: 'Benchmark', example: 'second example' }),
  ]);
  assert.equal(a.status, 'created');
  assert.equal(b.status, 'updated');
  assert.equal(fake.tab('Vocab').length, 2);
});

/* ---------- offline saves and review progress ---------- */

const offline = async () => {
  throw new TypeError('Failed to fetch');
};
const cached = (key) => cachedWords(storage).entries.find((e) => e.key === key);

test('a save made while offline is kept on this computer and sent later', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));

  globalThis.fetch = offline;
  const queued = await saveEntry({ word: 'Resilient', meaning: 'quick to recover', example: 'Kids are resilient.', source: 'https://youtu.be/x' });
  assert.equal(queued.status, 'queued');
  assert.equal(queued.reason, 'offline');
  assert.equal(storage.local.outbox.items.length, 1);
  assert.equal(storage.local.outbox.error.code, 'OFFLINE');
  assert.equal(cached('resilient').pending, true, 'the word is highlighted straight away');

  // A second offline save of the same word adds its example to the waiting entry.
  await saveEntry({ word: 'resilient', example: 'The economy proved resilient.' });
  assert.equal(cached('resilient').examples, 2);
  assert.equal(fake.tab('Vocab').length, 1, 'nothing reached the sheet yet');

  globalThis.fetch = fake.fetch;
  const result = await syncOutbox();
  assert.deepEqual(result, { sent: 2, left: 0, failed: null });
  const grid = fake.tab('Vocab');
  assert.equal(grid.length, 2);
  assert.equal(grid[1][0], 'Resilient');
  assert.equal(grid[1][4], 'Kids are resilient.\nThe economy proved resilient.');
  assert.equal(storage.local.outbox, undefined, 'the outbox is cleared');
  assert.ok(!cached('resilient').pending);
});

test('many words saved while offline are sent with one read of the sheet', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  globalThis.fetch = offline;
  for (const word of ['one', 'two', 'three', 'four']) await saveEntry({ word, ipa: word === 'three' ? 'θriː' : '', example: `The word ${word}.` });
  await saveEntry({ word: 'two', example: 'Two again.' });

  // The third new row fails once, as if the connection dropped half way.
  let appends = 0;
  globalThis.fetch = async (url, options) => {
    if (options?.method === 'POST' && String(url).includes(':append') && ++appends === 3) throw new TypeError('Failed to fetch');
    return fake.fetch(url, options);
  };
  fake.calls.length = 0;
  const first = await syncOutbox();
  assert.equal(first.sent, 2, 'one and two were sent before the failure');
  assert.equal(first.failed.name, 'TypeError');
  assert.equal(fake.calls.filter((c) => c.method === 'GET').length, 1, 'one read of the sheet for every waiting word');
  assert.equal(storage.local.outbox.items.length, 3);
  assert.ok(!cached('one').pending, 'words that reached the sheet are shown as saved');
  assert.equal(cached('three').pending, true, 'words still waiting keep showing');

  globalThis.fetch = fake.fetch;
  const second = await syncOutbox();
  assert.deepEqual(second, { sent: 3, left: 0, failed: null });
  const grid = fake.tab('Vocab');
  assert.deepEqual(grid.slice(1).map((r) => r[0]), ['one', 'two', 'three', 'four']);
  assert.equal(grid[2][4], 'The word two.\nTwo again.');
  assert.equal(grid.find((r) => r[0] === 'three')[grid[0].indexOf('IPA')], '/θriː/');
  assert.deepEqual(cachedWords(storage).entries.map((e) => [e.key, !!e.pending]), [['one', false], ['two', false], ['three', false], ['four', false]]);
});

test('the next save also sends what was waiting, in order', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  globalThis.fetch = offline;
  await saveEntry({ word: 'first', example: 'one' });
  globalThis.fetch = fake.fetch;
  const result = await saveEntry({ word: 'second', example: 'two' });
  assert.equal(result.status, 'created');
  assert.equal(result.row, 3);
  assert.deepEqual(fake.tab('Vocab').slice(1).map((r) => r[0]), ['first', 'second']);
});

test('an expired sign in keeps the save and asks to sign in again', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  delete storage.session.authToken;
  chrome.identity.nextError = 'The user is not signed in.';
  try {
    const result = await saveEntry({ word: 'hello', example: 'hello there' });
    assert.equal(result.status, 'queued');
    assert.equal(result.reason, 'auth');
    assert.equal(storage.local.outbox.error.code, 'AUTH');
  } finally {
    chrome.identity.nextError = null;
  }
});

test('a lasting problem such as no edit access is shown, not queued', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  globalThis.fetch = async (url, options = {}) =>
    (options.method || 'GET') === 'GET'
      ? fake.fetch(url, options)
      : { ok: false, status: 403, json: async () => ({ error: { message: 'The caller does not have permission' } }), text: async () => '' };
  await assert.rejects(saveEntry({ word: 'blocked', example: 'no access' }), (err) => err.status === 403);
  assert.equal(storage.local.outbox, undefined);
});

test('review progress is written to new review columns, found by word even after the rows move', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [['Word', 'Meaning'], ['alpha', 'a'], ['beta', 'b']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  assert.deepEqual(fake.tab('Vocab')[0].slice(0, 2), ['Word', 'Meaning']);
  assert.equal(fake.tab('Vocab')[0].length, 6, 'review columns are not added until they are needed');

  await queueReviewUpdate('beta', { status: 'learning', due: '2026-11-28', interval: 1, ease: 2.5 });
  await queueReviewUpdate('alpha', { status: 'known' });
  await queueReviewUpdate('beta', { status: 'learning', due: '2026-12-01', interval: 3, ease: 2.5 });
  assert.equal(cached('beta').due, '2026-12-01', 'the cache changes at once');
  assert.equal(storage.local.outbox.items.length, 3);

  // The learner sorts the sheet in Google Sheets before the answers are sent.
  const grid = fake.tab('Vocab');
  [grid[1], grid[2]] = [grid[2], grid[1]];

  const result = await syncOutbox();
  assert.equal(result.failed, null);
  const headers = grid[0];
  assert.deepEqual(headers.slice(6), ['Status', 'Next Review', 'Interval (days)', 'Ease']);
  const row = (word) => grid.find((r) => r[0] === word);
  assert.deepEqual(row('beta').slice(6), ['Learning', '2026-12-01', '3', '2.5']);
  assert.equal(row('alpha')[6], 'Known');
  assert.equal(storage.local.outbox, undefined);

  await refreshVocabulary();
  assert.deepEqual(
    (({ status, due, interval, ease }) => ({ status, due, interval, ease }))(cached('beta')),
    { status: 'learning', due: '2026-12-01', interval: 3, ease: 2.5 }
  );
  assert.equal(cached('alpha').status, 'known');
});

test('a word saved and reviewed while offline gets its row before its review', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  globalThis.fetch = offline;
  await saveEntry({ word: 'gist', meaning: 'main idea', example: 'That is the gist of it.' });
  await queueReviewUpdate('gist', { status: 'learning', due: '2026-11-28', interval: 1, ease: 2.5 });
  assert.equal(cached('gist').status, 'learning');

  globalThis.fetch = fake.fetch;
  const result = await syncOutbox();
  assert.deepEqual(result, { sent: 2, left: 0, failed: null });
  const row = fake.tab('Vocab')[1];
  assert.equal(row[0], 'gist');
  assert.deepEqual(row.slice(7), ['Learning', '2026-11-28', '1', '2.5']);
});

test('changes for another sheet wait and are not written into the connected one', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  storage.local.outbox = { items: [{ id: 'x', sheetKey: 'other:0', kind: 'save', entry: { word: 'elsewhere', example: 'x' } }], error: null };
  const result = await syncOutbox();
  assert.equal(result.sent, 0);
  assert.equal(fake.tab('Vocab').length, 1);
  assert.equal(storage.local.outbox.items.length, 1);
});

test('Edit replaces a saved meaning and type, even when the example is already saved', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  await saveEntry({ word: 'run', meaning: 'chạy', type: 'verb', example: 'I run every day.' });

  const kept = await saveEntry({ word: 'run', meaning: 'điều hành', type: 'verb', example: 'She runs a small company.' });
  assert.equal(kept.meaning, 'chạy', 'without Edit the saved meaning stays');

  const edited = await saveEntry({ word: 'run', meaning: 'điều hành', type: 'verb', example: 'She runs a small company.', overwrite: true });
  assert.equal(edited.status, 'edited');
  assert.equal(edited.meaningChanged, true);
  assert.equal(fake.tab('Vocab')[1][2], 'điều hành');
  assert.equal(cached('run').meaning, 'điều hành');

  const same = await saveEntry({ word: 'run', meaning: 'điều hành', type: 'verb', example: 'She runs a small company.', overwrite: true });
  assert.equal(same.status, 'duplicate', 'nothing changes when the meaning is the same');
});

test('an edited meaning saved while offline shows at once and reaches the sheet later', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  await saveEntry({ word: 'bank', meaning: 'ngân hàng', type: 'noun', example: 'I went to the bank.' });

  globalThis.fetch = offline;
  await saveEntry({ word: 'bank', meaning: 'bờ sông', type: 'noun', example: 'We sat on the river bank.', overwrite: true });
  assert.equal(cached('bank').meaning, 'bờ sông');

  globalThis.fetch = fake.fetch;
  await syncOutbox();
  assert.equal(fake.tab('Vocab')[1][2], 'bờ sông');
});

test('a new word is saved with its IPA, and a saved IPA is only filled in, never replaced', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));

  const created = await saveEntry({ word: 'resilient', ipa: 'rɪˈzɪliənt', meaning: 'quick to recover', example: 'Kids are resilient.' });
  assert.equal(created.ipa, '/rɪˈzɪliənt/');
  const grid = fake.tab('Vocab');
  assert.deepEqual(grid[1].slice(0, 3), ['resilient', '/rɪˈzɪliənt/', 'quick to recover']);
  assert.equal(cached('resilient').ipa, '/rɪˈzɪliənt/');

  // The learner writes their own pronunciation in the sheet. A later save keeps it.
  grid[1][1] = '/rɪˈzɪl.jənt/';
  await saveEntry({ word: 'resilient', ipa: '/rɪˈzɪliənt/', example: 'The economy proved resilient.' });
  assert.equal(grid[1][1], '/rɪˈzɪl.jənt/');

  // A word saved without an IPA gets one the next time it is saved with one.
  await saveEntry({ word: 'gist', meaning: 'main idea', example: 'That is the gist of it.' });
  assert.equal(grid[2][1], '');
  await saveEntry({ word: 'gist', ipa: '/dʒɪst/', example: 'I got the gist.' });
  assert.equal(grid[2][1], '/dʒɪst/');
});

test('an older sheet gets an IPA column only when a word is saved with an IPA', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added'], ['alpha', 'a', '', '', '', '']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  await saveEntry({ word: 'beta', meaning: 'b', example: 'Beta test.' });
  assert.equal(fake.tab('Vocab')[0].length, 6, 'no IPA, so the sheet keeps its columns');

  await saveEntry({ word: 'gamma', ipa: 'ˈɡæmə', example: 'Gamma rays.' });
  const grid = fake.tab('Vocab');
  assert.equal(grid[0][6], 'IPA');
  assert.equal(grid.find((r) => r[0] === 'gamma')[6], '/ˈɡæmə/');
});

test('the IPA of an older word is filled in later without adding review columns', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [['Word', 'Meaning'], ['alpha', 'a'], ['beta', 'b']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));

  const entry = await queueIpaUpdate('alpha', 'ˈælfə');
  assert.equal(entry.ipa, '/ˈælfə/', 'the cache changes at once');
  assert.equal(await queueIpaUpdate('beta', ''), null, 'nothing to fill in');

  const grid = fake.tab('Vocab');
  const result = await syncOutbox();
  assert.equal(result.failed, null);
  assert.deepEqual(grid[0], ['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added', 'IPA']);
  assert.equal(grid[1][6], '/ˈælfə/');

  // The learner types a pronunciation for beta in the sheet while an update for it waits.
  await queueIpaUpdate('beta', 'ˈbeɪtə');
  grid[2][6] = '/ˈbiːtə/';
  await syncOutbox();
  assert.equal(grid[2][6], '/ˈbiːtə/', 'an IPA in the sheet is never replaced');
  await refreshVocabulary();
  assert.equal(cached('beta').ipa, '/ˈbiːtə/');
});

test('export reads every example from the sheet, and falls back to the cache when offline', async () => {
  const fake = createFakeSheets({ tabs: { Vocab: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  for (let i = 1; i <= 5; i++) await saveEntry({ word: 'run', example: `Example number ${i}.`, source: `https://youtu.be/${i}` });

  const live = await readAllEntries();
  assert.equal(live.fromCache, false);
  assert.equal(live.entries[0].examplesText.length, 5);
  assert.equal(live.entries[0].sources.length, 5);
  assert.match(live.entries[0].added, /^\d{4}-\d{2}-\d{2}$/);

  globalThis.fetch = offline;
  const cachedCopy = await readAllEntries();
  assert.equal(cachedCopy.fromCache, true);
  assert.equal(cachedCopy.entries[0].examplesText.length, 3, 'the cache keeps the last three examples');
});

test('signing in with another Google account clears the previous account data, but not the settings', async () => {
  const { claimDataFor, rememberDataOwner } = await import('../src/lib/vocabulary.js');
  storage.sync.settings = { lang: 'vi' };
  storage.sync.sheetConfig = { spreadsheetId: 'old', sheetId: 0 };
  storage.local.vocab = { sheetKey: 'old:0', entries: [{ key: 'owl' }] };
  storage.local.outbox = { items: [{ kind: 'save' }] };
  storage.local.reviewLog = { date: '2026-11-27', fresh: 3, reviewed: 5 };

  // An older version recorded no owner: the account signed in now becomes the owner.
  await rememberDataOwner('First@gmail.com');
  assert.equal(storage.sync.sheetConfig.owner, 'first@gmail.com', 'the sheet link is marked with its owner');
  assert.equal(await claimDataFor('first@gmail.com'), false, 'the same account keeps its data');
  assert.ok(storage.sync.sheetConfig && cachedWords(storage) && storage.local.outbox);

  assert.equal(await claimDataFor('second@gmail.com'), true);
  assert.equal(storage.sync.sheetConfig, undefined);
  assert.equal(cachedWords(storage), undefined);
  assert.equal(storage.local.outbox, undefined);
  assert.equal(storage.local.reviewLog, undefined);
  assert.deepEqual(storage.sync.settings, { lang: 'vi' });
  assert.equal(storage.local.dataOwner, 'second@gmail.com');

  await rememberDataOwner('first@gmail.com');
  assert.equal(storage.local.dataOwner, 'second@gmail.com', 'a recorded owner is not replaced without a sign in');
});

test('data left without a known owner is cleared when someone signs in', async () => {
  const { claimDataFor } = await import('../src/lib/vocabulary.js');
  storage.sync.settings = { lang: 'vi' };
  storage.sync.sheetConfig = { spreadsheetId: 'old', sheetId: 0 };
  storage.local.vocab = { sheetKey: 'old:0', entries: [{ key: 'owl' }] };

  assert.equal(await claimDataFor('new@gmail.com'), true);
  assert.equal(storage.sync.sheetConfig, undefined);
  assert.equal(cachedWords(storage), undefined);
  assert.deepEqual(storage.sync.settings, { lang: 'vi' });
  assert.equal(storage.local.dataOwner, 'new@gmail.com');
});

test('a first sign in with nothing stored is not reported as a reset', async () => {
  const { claimDataFor } = await import('../src/lib/vocabulary.js');
  assert.equal(await claimDataFor('new@gmail.com'), false);
  assert.equal(storage.local.dataOwner, 'new@gmail.com');
});

test('a sheet link synced from another computer keeps working for its owner only', async () => {
  const { claimDataFor } = await import('../src/lib/vocabulary.js');
  storage.sync.sheetConfig = { spreadsheetId: 'mine', sheetId: 0, owner: 'first@gmail.com' };
  assert.equal(await claimDataFor('First@gmail.com'), false);
  assert.equal(storage.sync.sheetConfig.spreadsheetId, 'mine');

  delete storage.local.dataOwner;
  assert.equal(await claimDataFor('second@gmail.com'), true);
  assert.equal(storage.sync.sheetConfig, undefined);
});

test('connecting a sheet records the signed in account as its owner', async () => {
  const fake = createFakeSheets({ tabs: { Sheet1: [] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  assert.equal(storage.sync.sheetConfig.owner, 'learner@example.com');
});

test('restoring a backup adds the missing words in one request and leaves existing words alone', async () => {
  const fake = createFakeSheets({ tabs: { Words: [['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added'], ['Run', 'my own meaning', 'verb', 'I run.', '', '2026-01-01']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  const before = fake.calls.length;

  const result = await importEntries([
    { word: 'run', meaning: 'from the backup', type: 'verb' },
    { word: 'take into account', ipa: 'teɪk', meaning: 'to consider', type: 'collocation', examples: ['We take it into account.', 'Take the weather into account.'], sources: ['https://youtu.be/a'], added: '2026-10-05', status: 'learning', due: '2026-12-10', interval: 6, ease: 2.36 },
    { word: 'Resilient', meaning: 'able to recover', examples: [], sources: [], added: '' },
    { word: '  ', meaning: 'no word' },
    { word: 'resilient', meaning: 'a second copy in the same backup' },
  ]);
  assert.deepEqual(result, { added: 2, skipped: 2 });

  const grid = fake.tab('Words');
  assert.deepEqual(grid[1].slice(0, 2), ['Run', 'my own meaning'], 'an existing word keeps what the sheet says');
  const header = grid[0];
  const row = (word) => Object.fromEntries(header.map((name, i) => [name, grid.find((r) => r[0] === word)[i] ?? '']));
  assert.deepEqual(row('take into account'), {
    Word: 'take into account', Meaning: 'to consider', Type: 'collocation', Example: 'We take it into account.\nTake the weather into account.', Source: 'https://youtu.be/a', 'Date Added': '2026-10-05',
    IPA: '/teɪk/', Status: 'Learning', 'Next Review': '2026-12-10', 'Interval (days)': '6', Ease: '2.36',
  });
  assert.match(row('Resilient')['Date Added'], /^\d{4}-\d{2}-\d{2}$/);
  const appends = fake.calls.slice(before).filter((c) => c.method === 'POST' && c.pathname.endsWith(':append'));
  assert.equal(appends.length, 1, 'all new words go in one request');
  assert.deepEqual(cachedWords(storage).entries.map((e) => e.key), ['run', 'take into account', 'resilient']);
});

test('deleting a word removes its row from the sheet and from the cached words', async () => {
  const header = ['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added'];
  const fake = createFakeSheets({ tabs: { Words: [header, ['run', 'to move fast', 'verb', '', '', ''], ['Give up', 'to stop trying', 'phrase', '', '', ''], ['walk', 'to go on foot', 'verb', '', '', ''], ['give  up', 'a second copy', '', '', '', '']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));

  const result = await deleteEntry('give up');
  assert.deepEqual(result, { status: 'deleted', word: 'Give up', rows: 2 }, 'a second row with the same word goes too');
  assert.deepEqual(fake.tab('Words').map((row) => row[0]), ['Word', 'run', 'walk']);
  assert.deepEqual(cachedWords(storage).entries.map((e) => [e.key, e.row]), [['run', 2], ['walk', 3]], 'the rows below move up');

  assert.deepEqual(await deleteEntry('give up'), { status: 'deleted', word: 'give up', rows: 0 }, 'a word already gone from the sheet is not an error');
  assert.deepEqual(fake.tab('Words').map((row) => row[0]), ['Word', 'run', 'walk']);
});

test('changes that are waiting reach the sheet before a word is deleted, and nothing is deleted while offline', async () => {
  const header = ['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added'];
  const fake = createFakeSheets({ tabs: { Words: [header, ['run', 'to move fast', 'verb', '', '', ''], ['walk', 'to go on foot', 'verb', '', '', '']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  await queueReviewUpdate('walk', { status: 'learning', due: '2026-12-10', interval: 2, ease: 2.5 });
  await queueReviewUpdate('run', { status: 'known' });

  globalThis.fetch = offline;
  await assert.rejects(deleteEntry('run'), (err) => err.code === 'DELETE_OFFLINE' && /could not be deleted/.test(err.message));
  assert.deepEqual(cachedWords(storage).entries.map((e) => e.key), ['run', 'walk'], 'the word stays while the sheet cannot be reached');

  globalThis.fetch = fake.fetch;
  await deleteEntry('run');
  const grid = fake.tab('Words');
  assert.deepEqual(grid.map((row) => row[0]), ['Word', 'walk']);
  assert.equal(grid[1][grid[0].indexOf('Next Review')], '2026-12-10', 'the review of the other word was written to its own row');
  assert.ok(!storage.local.outbox, 'nothing is left waiting');
});

test('the examples of a word can be read in full, edited, removed and added to', async () => {
  const header = ['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added'];
  const long = `She runs ${'very '.repeat(80)}fast.`;
  const fake = createFakeSheets({ tabs: { Words: [header, ['walk', 'to go on foot', 'verb', 'I walk.', '', ''], ['Run', 'to move fast', 'verb', ['I run.', 'He ran home.', long, 'They run daily.'].join('\n'), 'https://youtu.be/a\nhttps://youtu.be/b', '2026-01-01']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));

  const read = await readExamples('run');
  assert.deepEqual(read, { word: 'Run', examples: ['I run.', 'He ran home.', long, 'They run daily.'] }, 'all of them, at full length, unlike the cached words');

  const result = await setExamples('run', ['I run every morning.', '  ', long, 'They run daily.', 'they run  daily', 'A new   one.'], read.examples);
  assert.deepEqual(result, { status: 'examples', word: 'Run', examples: ['I run every morning.', long, 'They run daily.', 'A new one.'] });
  const row = fake.tab('Words')[2];
  assert.equal(row[3], ['I run every morning.', long, 'They run daily.', 'A new one.'].join('\n'));
  assert.deepEqual([row[0], row[1], row[4]], ['Run', 'to move fast', 'https://youtu.be/a\nhttps://youtu.be/b'], 'nothing else in the row changes');
  assert.equal(fake.tab('Words')[1][3], 'I walk.', 'nor any other word');
  assert.equal(cached('run').examples, 4);
  assert.equal(cached('run').examplesText[2], 'A new one.');

  assert.equal((await setExamples('run', result.examples, result.examples)).status, 'unchanged');
  assert.deepEqual((await setExamples('run', [], result.examples)).examples, [], 'every example can be removed');
  assert.equal(fake.tab('Words')[2][3], '');
});

test('edited examples are not written over examples that changed in the sheet meanwhile, or while offline', async () => {
  const header = ['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added'];
  const fake = createFakeSheets({ tabs: { Words: [header, ['run', 'to move fast', 'verb', 'I run.', '', '']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));
  const { examples } = await readExamples('run');
  await saveEntry({ word: 'run', example: 'She runs a company.', source: 'https://example.com' });

  await assert.rejects(setExamples('run', ['I run fast.'], examples), (err) => err.code === 'EXAMPLES_CHANGED');
  assert.equal(fake.tab('Words')[1][3], 'I run.\nShe runs a company.');
  await assert.rejects(readExamples('gone'), (err) => err.code === 'NOT_IN_SHEET');

  globalThis.fetch = offline;
  await assert.rejects(readExamples('run'), (err) => err.code === 'SHEET_OFFLINE' && /could not be reached/.test(err.message));
  await assert.rejects(setExamples('run', ['x'], examples), (err) => err.code === 'SHEET_OFFLINE');
  assert.deepEqual(cleanExamples(['a', null, ' a ', 'A!', 'b']), ['a', 'b']);
});

test('the Lapses column is added with the first lapse, read back, and taken back by an undo', async () => {
  const header = ['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added'];
  const fake = createFakeSheets({ tabs: { Words: [header, ['run', 'to move fast', 'verb', '', '', ''], ['walk', 'to go on foot', 'verb', '', '', '']] } });
  globalThis.fetch = fake.fetch;
  await connectSheet(URL_FOR(fake));

  await queueReviewUpdate('run', { status: 'learning', due: '2026-12-10', interval: 2, ease: 2.5 });
  await syncOutbox();
  assert.deepEqual(fake.tab('Words')[0].slice(6), ['Status', 'Next Review', 'Interval (days)', 'Ease'], 'no Lapses column while nothing was forgotten');
  assert.equal(cached('run').lapses, 0);

  await queueReviewUpdate('run', { status: 'learning', due: '2026-12-10', interval: 0, ease: 2.3, lapses: 1 });
  assert.equal(cached('run').lapses, 1, 'counted at once on this computer');
  await syncOutbox();
  assert.deepEqual(fake.tab('Words')[0].slice(6), ['Status', 'Next Review', 'Interval (days)', 'Ease', 'Lapses']);
  assert.equal(fake.tab('Words')[1][10], '1');
  assert.equal(fake.tab('Words')[2][10] || '', '', 'other words keep an empty cell');

  fake.tab('Words')[2][10] = '5';
  await refreshVocabulary();
  assert.deepEqual([cached('run').lapses, cached('walk').lapses], [1, 5], 'a number typed in the sheet is read');

  await queueReviewUpdate('run', { status: 'learning', due: '2026-12-10', interval: 2, ease: 2.5, lapses: 0 });
  await syncOutbox();
  assert.equal(fake.tab('Words')[1][10], '0');
});
