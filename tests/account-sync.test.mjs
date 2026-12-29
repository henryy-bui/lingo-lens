import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installChromeMock } from './fake-google.mjs';
import { createFakeDrive, createFakeLibraryFiles } from './fake-drive.mjs';

installChromeMock();
const { claimDataFor } = await import('../src/lib/vocabulary.js');
const { useLibraryFiles } = await import('../src/lib/library-files.js');
const { PIECE_BYTES } = await import('../src/lib/drive.js');
const { FILES_KEY, STATUS_KEY, fetchLibraryFile, filesSettled, syncAccount, touchesAccount } = await import('../src/lib/account-sync.js');

const realNow = Date.now;
let clock = 0;
let drive;

/** A computer with its own storage and its own kept files. use() makes it the one that runs next. */
function computer(local = {}, { signedIn = true } = {}) {
  const storage = installChromeMock({ signedIn });
  const { chrome } = globalThis;
  const files = createFakeLibraryFiles();
  Object.assign(storage.local, local);
  storage.sync.settings = { sendFiles: true }; // most tests are about files that go to Drive. A learner starts without it
  const use = () => {
    globalThis.chrome = chrome;
    useLibraryFiles(files);
  };
  // A minute passes before each sync, as changes on two computers are never made in the same millisecond.
  // The files of books follow a sync by themselves. A test waits for them, as the next line may be about another computer.
  const sync = async (options) => {
    use();
    clock += 60_000;
    try {
      return await syncAccount({ force: true, ...options });
    } finally {
      await filesSettled();
    }
  };
  return { storage, files, use, sync };
}

const book = (id, more = {}) => ({ id, title: `Book ${id}`, author: 'A. Writer', parts: 3, place: null, progress: 0, at: '2026-12-01T10:00:00.000Z', read: '2026-12-01T10:00:00.000Z', ...more });
const epub = (text, name = 'book.epub') => new File([text], name, { type: 'application/epub+zip' });

beforeEach(() => {
  drive = createFakeDrive();
  globalThis.fetch = drive.fetch;
  clock = realNow();
  Date.now = () => clock;
});
afterEach(() => {
  Date.now = realNow;
});

test('a book with its place and bookmarks reaches the other computer, and reading on moves the place back', async () => {
  const desk = computer({ epubBooks: [book('b1', { place: { part: 1, block: 4, at: 0, gap: 0 }, progress: 0.3 })], 'bookmarks-b1': [{ part: 1, block: 2, made: '2026-12-02T08:00:00.000Z' }] });
  const lap = computer();
  await desk.sync();
  assert.equal(drive.marked('folder').length, 1);
  assert.equal(drive.marked('state').length, 1);
  assert.deepEqual(drive.marked('state')[0].parents, [drive.marked('folder')[0].id], 'the records are kept in the LingoLens folder');

  const result = await lap.sync();
  assert.ok(result.applied.includes('book:b1'));
  assert.deepEqual(lap.storage.local.epubBooks, desk.storage.local.epubBooks);
  assert.deepEqual(lap.storage.local['bookmarks-b1'], desk.storage.local['bookmarks-b1']);

  await lap.sync(); // the sync that follows every change
  lap.storage.local.epubBooks = [book('b1', { place: { part: 2, block: 9, at: 0, gap: 0 }, progress: 0.7, read: '2026-12-03T09:00:00.000Z' })];
  lap.storage.local['bookmarks-b1'] = [];
  await lap.sync();
  await desk.sync();
  assert.equal(desk.storage.local.epubBooks[0].progress, 0.7);
  assert.deepEqual(desk.storage.local.epubBooks[0].place, { part: 2, block: 9, at: 0, gap: 0 });
  assert.equal('bookmarks-b1' in desk.storage.local, false, 'the bookmark removed on the laptop is removed here');
});

test('each computer keeps what only it has, and a list is put in order, the newest first', async () => {
  const desk = computer({ pastedTexts: [{ id: 't1', title: 'Old', text: 'An old text.', words: 3, at: '2026-12-01T10:00:00.000Z' }], readerRecent: [{ id: 'file:a.pdf:10', kind: 'local', name: 'a.pdf', pages: 9, page: 4, openedAt: 100 }] });
  const lap = computer({ pastedTexts: [{ id: 't2', title: 'New', text: 'A new text.', words: 3, at: '2026-12-05T10:00:00.000Z' }], readerRecent: [{ id: 'https://example.com/b.pdf', kind: 'url', url: 'https://example.com/b.pdf', pages: 2, page: 1, openedAt: 200 }] });
  await desk.sync();
  await lap.sync();
  await desk.sync();
  for (const { storage } of [desk, lap]) {
    assert.deepEqual(storage.local.pastedTexts.map((text) => text.id), ['t2', 't1']);
    assert.deepEqual(storage.local.readerRecent.map((pdf) => pdf.id), ['https://example.com/b.pdf', 'file:a.pdf:10']);
  }
  assert.equal(lap.storage.local.readerRecent[1].page, 4, 'the page of the PDF comes along');
});

test('the settings and the sheet of the account come to a new computer, with what needs a permission of Chrome as a wish', async () => {
  const desk = computer();
  desk.storage.sync.settings = { voice: 'en-GB', dailyGoal: 50, webHighlight: true, udemy: true };
  desk.storage.sync.sheetConfig = { spreadsheetId: 'sheet123', sheetId: 0, sheetTitle: 'Sheet1', owner: 'learner@example.com' };
  desk.storage.local.aiCheck = { provider: 'anthropic', key: 'secret' };
  await desk.sync();
  assert.equal(JSON.stringify([...drive.files.values()].map((file) => new TextDecoder().decode(file.bytes))).includes('secret'), false, 'the AI key never leaves the computer');

  const lap = computer();
  lap.storage.sync.settings = { voice: 'en-US', theme: 'dark' };
  const result = await lap.sync();
  assert.equal(lap.storage.sync.settings.voice, 'en-GB');
  assert.equal(lap.storage.sync.settings.dailyGoal, 50);
  assert.equal(lap.storage.sync.settings.webHighlight, true, 'the popup of this computer asks Chrome for the permission');
  assert.equal(lap.storage.sync.settings.udemy, true);
  assert.deepEqual(lap.storage.sync.sheetConfig, desk.storage.sync.sheetConfig);
  assert.ok(result.applied.includes('sheet'), 'the background loads the words of that sheet');

  await lap.sync();
  lap.storage.sync.settings = { ...lap.storage.sync.settings, theme: 'dark' };
  await lap.sync();
  await desk.sync();
  assert.equal(desk.storage.sync.settings.theme, 'dark');
  assert.equal(desk.storage.sync.settings.webHighlight, true);
});

test('a setting that starts to be synced and was never changed does not switch it off on another computer', async () => {
  const desk = computer();
  const lap = computer();
  desk.storage.sync.settings = { netflix: true };
  await desk.sync();
  await lap.sync();
  // As a LingoLens from before these settings were synced left it: neither computer has seen the records.
  for (const { storage } of [desk, lap]) for (const name of ['set:netflix', 'set:coursera']) delete storage.local.accountSync.seen[name];
  lap.storage.sync.settings = { ...lap.storage.sync.settings, netflix: false, coursera: true };
  const state = drive.marked('state')[0];
  const items = JSON.parse(new TextDecoder().decode(state.bytes)).items;
  delete items['set:netflix'];
  delete items['set:coursera'];
  state.bytes = new TextEncoder().encode(JSON.stringify({ format: 'lingolens-sync', version: 1, items }));

  await desk.sync();
  await lap.sync(); // the later one, with Netflix off as it comes
  await desk.sync();
  for (const { storage } of [desk, lap]) {
    assert.equal(storage.sync.settings.netflix, true);
    assert.equal(storage.sync.settings.coursera, true);
  }
});

test('the look of the readers is shared, each choice by itself, and the translations of two computers are joined', async () => {
  const desk = computer({ viewPrefs: { 'lingolens-reader-theme': 'dark', 'lingolens-library-sort': 'title' }, sentenceTranslations: { vi: { 11: 'một', 22: 'hai' } } });
  const lap = computer({ viewPrefs: { 'lingolens-book-sidebar': 'closed' }, sentenceTranslations: { vi: { 33: 'ba' }, ja: { 11: 'いち' } } });
  await desk.sync();
  await lap.sync();
  await lap.sync(); // sends what only the laptop had translated
  await desk.sync();
  for (const { storage } of [desk, lap]) {
    assert.deepEqual(storage.local.viewPrefs, { 'lingolens-reader-theme': 'dark', 'lingolens-library-sort': 'title', 'lingolens-book-sidebar': 'closed' });
    assert.deepEqual(storage.local.sentenceTranslations, { vi: { 11: 'một', 22: 'hai', 33: 'ba' }, ja: { 11: 'いち' } });
  }

  await lap.sync();
  lap.storage.local.viewPrefs = { ...lap.storage.local.viewPrefs, 'lingolens-reader-theme': 'sepia' };
  await lap.sync();
  await desk.sync();
  assert.equal(desk.storage.local.viewPrefs['lingolens-reader-theme'], 'sepia');
  assert.equal(desk.storage.local.viewPrefs['lingolens-library-sort'], 'title');
});

test('stories, grammar notes and practice are shared, each entry by itself', async () => {
  const desk = computer({ stories: [{ id: 's1', created: '2026-12-01T10:00:00.000Z', title: { en: 'One' } }], grammarPractice: { passive: { tried: 4, right: 3, last: '2026-12-01' } }, storyPrefs: { level: 'B1' } });
  const lap = computer({ grammarPractice: { wish: { tried: 1, right: 1, last: '2026-12-02' } }, grammarNotes: { n1: { at: 5, text: 'A note' } } });
  await desk.sync();
  await lap.sync();
  await desk.sync();
  for (const { storage } of [desk, lap]) {
    assert.deepEqual(Object.keys(storage.local.grammarPractice).sort(), ['passive', 'wish']);
    assert.deepEqual(storage.local.grammarNotes, { n1: { at: 5, text: 'A note' } });
    assert.equal(storage.local.stories[0].id, 's1');
    assert.deepEqual(storage.local.storyPrefs, { level: 'B1' });
  }
});

test('the file of a book is sent to Drive in pieces and fetched by the other computer', async () => {
  const big = new Uint8Array(PIECE_BYTES * 2 + 1234).map((_, i) => i % 251);
  const desk = computer({ epubBooks: [book('b1'), book('b2')] });
  await desk.files.put('book', 'b1', epub('a small book'));
  await desk.files.put('book', 'b2', new File([big], 'big.epub', { type: 'application/epub+zip' }));
  await desk.sync();
  const sent = drive.marked('book');
  assert.deepEqual(sent.map((file) => file.name).sort(), ['Book b1.epub', 'Book b2.epub']);
  assert.equal(sent.every((file) => file.parents[0] === drive.marked('folder')[0].id), true);
  assert.equal(drive.calls.filter((call) => call.method === 'PUT').length, 1 + 3, 'one piece for the small book and three for the large one');
  assert.equal(drive.state()['file:b2'].value.size, big.length);

  const lap = computer();
  await lap.sync();
  assert.equal(await (await lap.files.get('book', 'b1')).text(), 'a small book');
  assert.deepEqual(new Uint8Array(await (await lap.files.get('book', 'b2')).arrayBuffer()), big);
  assert.equal((await lap.files.get('book', 'b2')).name, 'big.epub');

  const before = drive.calls.length;
  await desk.sync();
  await lap.sync();
  assert.equal(drive.calls.slice(before).some((call) => call.method === 'PUT' || call.query.includes('alt=media&') || call.path.startsWith('/upload/')), false, 'nothing is sent or written twice');
});

test('a large file waits until the learner opens the book', async () => {
  const desk = computer({ readerRecent: [{ id: 'file:long.pdf:40000000', kind: 'local', name: 'long.pdf', pages: 900, page: 1, openedAt: 5, stored: true }] });
  const pdf = new File([new Uint8Array(40_000_000)], 'long.pdf', { type: 'application/pdf' });
  await desk.files.put('pdf', 'file:long.pdf:40000000', pdf);
  await desk.sync();
  const lap = computer();
  await lap.sync();
  assert.equal(lap.storage.local.readerRecent.length, 1);
  assert.equal(await lap.files.get('pdf', 'file:long.pdf:40000000'), null);

  lap.use();
  assert.equal(await fetchLibraryFile('file:long.pdf:40000000'), true);
  const fetched = await lap.files.get('pdf', 'file:long.pdf:40000000');
  assert.equal(fetched.size, 40_000_000);
  assert.equal(`file:${fetched.name}:${fetched.size}`, 'file:long.pdf:40000000', 'the PDF reader knows it as the same PDF');
  assert.equal(await fetchLibraryFile('nothing'), false);
});

/* The ids below are used by no other test: a file that was fetched a moment ago is never dropped, on whatever computer of a test. */
test('a learner who keeps only the books read last makes room once Drive holds the others, and opens them again from Drive', async () => {
  const read = (day) => ({ read: `2026-12-${day}T10:00:00.000Z` });
  const desk = computer({ epubBooks: [book('k1', read('03')), book('k2', read('02')), book('k3', read('01'))] });
  for (const id of ['k1', 'k2', 'k3']) await desk.files.put('book', id, epub(`the book ${id}`));
  await desk.files.keepCover('book', 'k3', new Blob(['a cover'], { type: 'image/jpeg' }));
  desk.storage.sync.settings = { sendFiles: true, keepFiles: '1' };
  await desk.sync();
  assert.equal(drive.marked('book').length, 3, 'every book is in Drive first');
  assert.ok(await desk.files.get('book', 'k1'), 'the book read last stays');
  assert.equal(await desk.files.get('book', 'k2'), null);
  assert.equal(await desk.files.get('book', 'k3'), null);
  assert.equal(await (await desk.files.cover('book', 'k3')).text(), 'a cover', 'the cover stays for the shelf');
  assert.equal(desk.storage.local.epubBooks.length, 3, 'the books stay on the shelf');
  assert.equal(desk.storage.sync.settings.keepFiles, '1');

  // Opening a book that made room: its file comes back, and stays while it is being opened.
  desk.use();
  assert.equal(await fetchLibraryFile('k3'), true);
  assert.equal(await (await desk.files.get('book', 'k3')).text(), 'the book k3');
  await desk.sync();
  assert.ok(await desk.files.get('book', 'k3'), 'it is not taken away under the page that opens it');
  desk.storage.local.epubBooks = [book('k3', read('05')), book('k1', read('03')), book('k2', read('02'))];
  clock += 11 * 60_000;
  await desk.sync();
  assert.ok(await desk.files.get('book', 'k3'));
  assert.equal(await desk.files.get('book', 'k1'), null, 'the book read before it makes room');

  // The other computer keeps its own choice, and fetches nothing before a book is opened once it chooses the same.
  const lap = computer();
  await lap.sync();
  assert.ok(await lap.files.get('book', 'k2'), 'a computer that keeps all fetches the small books');
  assert.equal({ ...lap.storage.sync.settings }.keepFiles ?? 'all', 'all', 'the choice is not shared');
  const slim = computer();
  slim.storage.sync.settings = { sendFiles: true, keepFiles: '3' };
  await slim.sync();
  assert.deepEqual(await slim.files.ids('book'), []);
  assert.equal(await (await slim.files.cover('book', 'k3')).text(), 'a cover', 'the shelf shows the cover of a book that was never opened here');
  assert.ok(slim.storage.local.coversAt, 'an open library is told');
  assert.equal(drive.marked('cover').length, 1);

  // Removing the book takes its cover out of Drive too.
  desk.storage.local.epubBooks = desk.storage.local.epubBooks.filter((item) => item.id !== 'k3');
  await desk.sync();
  clock += 2 * 60_000;
  await desk.sync();
  assert.equal(drive.marked('cover').length, 0);
  assert.equal(drive.marked('book').length, 2);
});

test('no file goes to Drive before the learner chooses it, and a file that is there already stays', async () => {
  const desk = computer({ epubBooks: [book('n1'), book('n2')] });
  await desk.files.put('book', 'n1', epub('one'));
  await desk.files.put('book', 'n2', epub('two'));
  await desk.sync();
  assert.equal(drive.marked('book').length, 2, 'sent by a learner who has everything sent');

  desk.storage.sync.settings = {}; // as a learner starts: nothing is sent by itself
  desk.storage.local.epubBooks = [book('n3'), ...desk.storage.local.epubBooks];
  await desk.files.put('book', 'n3', epub('three'));
  await desk.sync();
  await desk.sync();
  assert.deepEqual(drive.marked('book').map((file) => file.name).sort(), ['Book n1.epub', 'Book n2.epub'], 'the new book stays here, and the two in Drive are left there');
  assert.equal(drive.state()['book:n3'].value.title, 'Book n3', 'its place on the shelf is shared all the same');

  desk.storage.local.fileSync = { n3: 'on', n1: 'off' };
  await desk.sync();
  await desk.sync();
  assert.deepEqual(drive.marked('book').map((file) => file.name).sort(), ['Book n2.epub', 'Book n3.epub']);
});

test('the learner chooses for each book whether its file goes to Drive', async () => {
  const desk = computer({ epubBooks: [book('m1'), book('m2')] });
  await desk.files.put('book', 'm1', epub('one'));
  await desk.files.put('book', 'm2', epub('two'));
  desk.storage.sync.settings = { sendFiles: false };
  desk.storage.local.fileSync = { m2: 'on' };
  await desk.sync();
  assert.deepEqual(drive.marked('book').map((file) => file.name), ['Book m2.epub'], 'only the book that was chosen is sent');

  const lap = computer();
  await lap.sync();
  assert.equal(lap.storage.local.epubBooks.length, 2, 'both books are on the shelf of the other computer');
  assert.equal(lap.storage.sync.settings.sendFiles, false, 'and so is the choice for the books without one');
  assert.deepEqual(lap.storage.local.fileSync, { m2: 'on' });
  assert.equal(await (await lap.files.get('book', 'm2')).text(), 'two');
  assert.equal(await lap.files.get('book', 'm1'), null);

  // Taken out of Drive again: the copies on both computers stay, and neither sends it back.
  lap.storage.local.fileSync = { m2: 'off' };
  await lap.sync();
  await lap.sync();
  assert.equal(drive.marked('book').length, 0);
  assert.ok(await lap.files.get('book', 'm2'));
  await desk.sync();
  await desk.sync();
  assert.equal(drive.marked('book').length, 0);
  assert.ok(await desk.files.get('book', 'm2'));
  assert.equal('m2' in (desk.storage.local[FILES_KEY] || {}), false);

  // A computer that does not have the file leaves the one in Drive alone.
  desk.storage.local.fileSync = { m1: 'on', m2: 'off' };
  await desk.sync();
  await desk.sync();
  const bare = computer();
  bare.storage.sync.settings = { sendFiles: true, keepFiles: '1' };
  await bare.sync();
  bare.storage.local.fileSync = { m1: 'off', m2: 'off' };
  await bare.sync();
  assert.deepEqual(drive.marked('book').map((file) => file.name), ['Book m1.epub'], 'the only copy it could reach is not thrown away by a computer without the file');
});

test('a file that was deleted in Drive stays on the computer and is sent again', async () => {
  const desk = computer({ epubBooks: [book('d1', { read: '2026-12-03T10:00:00.000Z' }), book('d2')] });
  await desk.files.put('book', 'd1', epub('one'));
  await desk.files.put('book', 'd2', epub('two'));
  await desk.sync();
  const inDrive = drive.marked('book').find((file) => file.name === 'Book d2.epub');
  inDrive.trashed = true;
  desk.storage.sync.settings = { sendFiles: true, keepFiles: '1' };
  await desk.sync();
  assert.ok(await desk.files.get('book', 'd2'), 'the only copy is never dropped');
  await desk.sync();
  assert.equal(drive.marked('book').filter((file) => file.name === 'Book d2.epub').length, 1, 'Drive has it again');
  assert.equal(await desk.files.get('book', 'd2'), null, 'and then it makes room');
});

test('a removed book leaves the other computer and, a minute later, Drive. Undo brings it back', async () => {
  const desk = computer({ epubBooks: [book('b1')] });
  await desk.files.put('book', 'b1', epub('the book'));
  const lap = computer();
  await desk.sync();
  await lap.sync();
  await lap.sync();
  assert.ok(await lap.files.get('book', 'b1'));

  // Removed and brought back at once: the file stays in Drive.
  desk.storage.local.epubBooks = [];
  await desk.files.remove('book', 'b1');
  await desk.sync({ force: false });
  clock -= 50_000;
  assert.equal(drive.marked('book').length, 1);
  desk.storage.local.epubBooks = [book('b1')];
  await desk.files.put('book', 'b1', epub('the book'));
  await desk.sync();
  await lap.sync();
  assert.equal(lap.storage.local.epubBooks.length, 1);
  assert.equal(drive.marked('book').length, 1);
  assert.equal(drive.calls.filter((call) => call.method === 'PUT').length, 1, 'and it is not sent again');

  // Removed for good.
  await desk.sync();
  desk.storage.local.epubBooks = [];
  await desk.files.remove('book', 'b1');
  await desk.sync();
  await lap.sync();
  assert.deepEqual(lap.storage.local.epubBooks, []);
  assert.equal(await lap.files.get('book', 'b1'), null, 'the copy on the other computer is removed');
  await desk.sync();
  assert.equal(drive.marked('book').length, 0);
  assert.equal([...drive.files.values()].filter((file) => file.mark === 'book' && file.trashed).length, 1, 'in the bin of Drive, not deleted');
  await lap.sync();
  assert.deepEqual(lap.storage.local[FILES_KEY], {});
});

test('changes made without a connection are sent later', async () => {
  const desk = computer({ epubBooks: [book('b1')] });
  const lap = computer();
  await desk.sync();
  drive.setOffline(true);
  desk.storage.local.epubBooks = [book('b1', { progress: 0.5 })];
  await assert.rejects(desk.sync());
  assert.equal(desk.storage.local[STATUS_KEY]?.error ?? null, null, 'no connection is not a problem to report');
  drive.setOffline(false);
  await desk.sync();
  await lap.sync();
  assert.equal(lap.storage.local.epubBooks[0].progress, 0.5);
  assert.ok(lap.storage.local[STATUS_KEY].syncedAt > 0);
});

test('nothing is synced while signed out or with syncing switched off', async () => {
  const out = computer({ epubBooks: [book('b1')] }, { signedIn: false });
  assert.deepEqual(await out.sync(), { skipped: true, applied: [] });
  const off = computer({ epubBooks: [book('b1')] });
  off.storage.sync.settings = { syncAccount: false };
  assert.deepEqual(await off.sync(), { skipped: true, applied: [] });
  off.use();
  assert.equal(await fetchLibraryFile('b1'), false);
  assert.equal(drive.calls.length, 0);
});

test('a sync right after one that changed nothing here asks Google for nothing', async () => {
  const desk = computer({ epubBooks: [book('b1')] });
  await desk.sync();
  const before = drive.calls.length;
  desk.use();
  assert.equal((await syncAccount()).cached, true);
  assert.equal(drive.calls.length, before);
  desk.storage.local.epubBooks = [book('b1', { progress: 0.2 })];
  assert.equal((await syncAccount()).synced, true);
});

test('what was deleted in Drive is made again, and the library joins another account that signs in', async () => {
  const desk = computer({ epubBooks: [book('b1')] });
  await desk.files.put('book', 'b1', epub('the book'));
  await desk.sync();
  assert.equal(await claimDataFor('learner@example.com'), false);
  assert.ok(desk.storage.local.accountSync, 'the same account keeps its notes');

  // The learner deletes the whole LingoLens folder in Drive.
  for (const file of drive.files.values()) file.trashed = true;
  await desk.sync().catch(() => {});
  desk.storage.local.epubBooks = [book('b1', { progress: 0.1 })];
  await desk.sync();
  assert.equal(drive.marked('folder').length, 1);
  assert.equal(drive.state()['book:b1'].value.progress, 0.1);

  // Another computer finds that the file of the book is gone, and this one sends it again.
  const lap = computer();
  await lap.sync();
  assert.equal(await lap.files.get('book', 'b1'), null);
  await lap.sync();
  await desk.sync();
  assert.equal(drive.marked('book').length, 1);
  await lap.sync();
  assert.equal(await (await lap.files.get('book', 'b1')).text(), 'the book');

  desk.storage.sync.sheetConfig = { spreadsheetId: 's', sheetId: 0, sheetTitle: 'Sheet1', owner: 'learner@example.com' };
  desk.use();
  assert.equal(await claimDataFor('other@example.com'), true);
  assert.equal('accountSync' in desk.storage.local, false);
  assert.equal(FILES_KEY in desk.storage.local, false);
  assert.equal(desk.storage.local.epubBooks.length, 1, 'the books stay on this computer');
});

test('asking for news fetches the file of records only when another computer wrote it, and never waits for a book', async () => {
  const desk = computer({ epubBooks: [book('b1')] });
  const lap = computer();
  await desk.sync();
  await lap.sync();
  await lap.sync(); // the first sync of a computer fetches the file without asking for its fingerprint, the next one learns it
  const quiet = drive.calls.length;
  await lap.sync();
  await desk.sync();
  assert.deepEqual(drive.calls.slice(quiet).map((call) => `${call.method} ${call.query}`), ['GET ?fields=md5Checksum', 'GET ?fields=md5Checksum'], 'one small question each');

  await desk.sync();
  desk.storage.local.epubBooks = [book('b1', { progress: 0.4 })];
  await desk.sync();
  const news = drive.calls.length;
  await lap.sync();
  assert.equal(lap.storage.local.epubBooks[0].progress, 0.4);
  assert.deepEqual(drive.calls.slice(news).map((call) => `${call.method} ${call.query}`), ['GET ?fields=md5Checksum', 'GET ?alt=media']);

  // A page asks again within a few seconds, as when a book is opened from the library: the answer is still good.
  lap.use();
  assert.equal((await syncAccount({ force: true })).cached, true);

  // A large book is on its way to Drive. The place in another book reaches the other computer meanwhile.
  desk.storage.local.epubBooks = [book('b1', { progress: 0.4 }), book('b2')];
  await desk.files.put('book', 'b2', new File([new Uint8Array(PIECE_BYTES * 3)], 'big.epub', { type: 'application/epub+zip' }));
  desk.use();
  clock += 60_000;
  await syncAccount({ force: true });
  assert.equal(drive.marked('book').length, 0, 'the book is still being sent');
  desk.storage.local.epubBooks = [book('b1', { progress: 0.9 }), book('b2')];
  await syncAccount();
  assert.equal(drive.state()['book:b1'].value.progress, 0.9);
  assert.equal(drive.marked('book').length, 0);
  await filesSettled();
  assert.equal(drive.marked('book').length, 1);
  assert.equal(drive.state()['file:b2'].value.size, PIECE_BYTES * 3);
});

test('only the stored things that are synced start a sync', () => {
  assert.equal(touchesAccount({ epubBooks: {} }, 'local'), true);
  assert.equal(touchesAccount({ 'bookmarks-b1': {} }, 'local'), true);
  assert.equal(touchesAccount({ settings: {} }, 'sync'), true);
  assert.equal(touchesAccount({ viewPrefs: {} }, 'local'), true);
  assert.equal(touchesAccount({ sentenceTranslations: {} }, 'local'), true);
  assert.equal(touchesAccount({ accountSync: {} }, 'local'), false);
  assert.equal(touchesAccount({ vocabMeta: {}, outbox: {}, reviewLog: {} }, 'local'), false);
});
