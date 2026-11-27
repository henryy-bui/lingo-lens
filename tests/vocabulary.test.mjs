import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installChromeMock, createFakeSheets } from './fake-google.mjs';

installChromeMock();
const { connectSheet, saveEntry, resolveColumns } = await import('../src/lib/vocabulary.js');
const { parseSheetUrl, colLetter, quoteSheet } = await import('../src/lib/sheets.js');
const { normalizeTerm, normalizeSentence, cleanToken } = globalThis.LV;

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
});

test('connecting an empty tab writes the default headers', async () => {
  const fake = createFakeSheets({ tabs: { Sheet1: [] } });
  globalThis.fetch = fake.fetch;
  const result = await connectSheet(URL_FOR(fake));
  assert.equal(result.count, 0);
  assert.deepEqual(fake.tab('Sheet1')[0], ['Word', 'Meaning', 'Type', 'Example', 'Source', 'Date Added']);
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
  const [word, meaning, type, example, source] = grid[1];
  assert.equal(word, 'Give up');
  assert.equal(meaning, 'stop trying', 'existing meaning is never overwritten');
  assert.equal(type, 'phrasal verb');
  assert.equal(example, 'Never give up on your dreams\nShe gave up smoking last year.');
  assert.equal(source, 'https://youtu.be/a\nhttps://youtu.be/b');

  const third = await saveEntry({ word: 'give up', example: 'never give up on your dreams!' });
  assert.equal(third.status, 'duplicate');
  assert.equal(fake.tab('Vocab')[1][3].split('\n').length, 2, 'duplicate example is not added');

  assert.deepEqual(storage.local.vocab.entries.map((e) => [e.key, e.examples]), [['give up', 2]]);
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
