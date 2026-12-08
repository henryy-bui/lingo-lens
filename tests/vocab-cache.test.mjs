import test from 'node:test';
import assert from 'node:assert/strict';

/** chrome.storage.local with change events and a note of every write, like the real one. */
function installStorage(initial = {}) {
  const data = structuredClone(initial);
  const listeners = new Set();
  const writes = []; // the keys of each write
  const tell = (changes) => Object.keys(changes).length && listeners.forEach((fn) => fn(structuredClone(changes), 'local'));
  const local = {
    async get(keys) {
      const list = keys == null ? Object.keys(data) : [].concat(keys);
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    async set(items) {
      writes.push(Object.keys(items));
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      tell(changes);
    },
    async remove(keys) {
      const changes = {};
      for (const k of [].concat(keys)) {
        if (!(k in data)) continue;
        changes[k] = { oldValue: data[k] };
        delete data[k];
      }
      tell(changes);
    },
  };
  globalThis.chrome = { storage: { local, onChanged: { addListener: (fn) => listeners.add(fn), removeListener: (fn) => listeners.delete(fn) } } };
  return { data, writes };
}

installStorage();
await import('../src/shared/vocab-cache.js');
const cache = globalThis.LVVocab;

const word = (i, more = {}) => ({ key: `word${i}`, word: `word${i}`, meaning: `meaning ${i}`, status: '', row: i + 2, ...more });
const words = (n) => Array.from({ length: n }, (_, i) => word(i));
const bucketsWritten = (keys) => keys.filter((k) => k.startsWith('vocabBucket'));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('words are spread over the buckets and read back in the order of the sheet', async () => {
  const { data } = installStorage();
  assert.equal(await cache.read(), null);
  await cache.replace({ sheetKey: 'sheet:0', loadedAt: 111, entries: words(2000) });

  const stored = Object.keys(data).filter((k) => k.startsWith('vocabBucket'));
  assert.equal(stored.length, cache.BUCKETS);
  const sizes = stored.map((k) => data[k].length);
  assert.ok(Math.max(...sizes) < 70 && Math.min(...sizes) > 8, `the buckets are of similar size: ${Math.min(...sizes)} to ${Math.max(...sizes)}`);
  assert.equal(cache.bucketOf('word7'), cache.bucketOf('word7'));

  const vocab = await cache.read();
  assert.deepEqual([vocab.sheetKey, vocab.loadedAt, vocab.entries.length], ['sheet:0', 111, 2000]);
  assert.deepEqual(vocab.entries.slice(0, 3).map((e) => e.key), ['word0', 'word1', 'word2']);
  assert.deepEqual(await cache.readMeta(), { sheetKey: 'sheet:0', loadedAt: 111, count: 2000, buckets: cache.BUCKETS });
  assert.equal((await cache.find('word1234')).meaning, 'meaning 1234');
  assert.equal(await cache.find('missing'), null);
});

test('a review answer writes one bucket, and a new read of the sheet only the buckets that changed', async () => {
  const { data, writes } = installStorage();
  await cache.replace({ sheetKey: 'sheet:0', loadedAt: 1, entries: words(2000) });
  const all = JSON.stringify(data).length;

  writes.length = 0;
  const [changed] = await cache.patch(new Map([['word5', { status: 'known', due: '2026-12-20' }]]));
  assert.equal(changed.status, 'known');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].length, 1, 'only the bucket of that word is written');
  const written = JSON.stringify(data[writes[0][0]]).length;
  assert.ok(written < all / 30, `one answer writes ${written} of ${all} bytes`);
  assert.equal((await cache.find('word5')).due, '2026-12-20');
  assert.deepEqual(await cache.patch(new Map([['missing', { status: 'known' }]])), []);

  // The sheet is read again and nothing changed: only the time of the read is written.
  writes.length = 0;
  const same = (await cache.read()).entries;
  await cache.replace({ sheetKey: 'sheet:0', loadedAt: 2, entries: same });
  assert.deepEqual(writes, [['vocabMeta']]);

  // One word was edited in the sheet, one added and one removed.
  writes.length = 0;
  const next = same.filter((e) => e.key !== 'word9').map((e) => (e.key === 'word3' ? { ...e, meaning: 'edited' } : e));
  next.push(word(5000));
  await cache.replace({ sheetKey: 'sheet:0', loadedAt: 3, entries: next });
  const touched = new Set(['word9', 'word3', 'word5000'].map((k) => cache.bucketOf(k)));
  assert.equal(bucketsWritten(writes[0]).length, touched.size);
  const vocab = await cache.read();
  assert.equal(vocab.entries.length, 2000);
  assert.equal(vocab.entries.find((e) => e.key === 'word3').meaning, 'edited');
  assert.ok(!vocab.entries.some((e) => e.key === 'word9'));
});

test('update changes the list and writes only the buckets that differ', async () => {
  const { writes } = installStorage();
  await cache.replace({ sheetKey: 'sheet:0', loadedAt: 7, entries: words(500) });
  writes.length = 0;
  const done = await cache.update('sheet:0', (entries) => {
    entries.find((e) => e.key === 'word1').meaning = 'changed';
    entries.push({ key: 'waiting', word: 'waiting', row: 0, pending: true });
    return entries;
  });
  assert.equal(done, true);
  assert.equal(writes.length, 1);
  assert.ok(bucketsWritten(writes[0]).length <= 2);
  const vocab = await cache.read();
  assert.equal(vocab.loadedAt, 7, 'the time of the last read of the sheet is kept');
  assert.equal(vocab.entries.at(-1).key, 'waiting', 'a word without a row yet comes last');
  assert.equal((await cache.readMeta()).count, 501);
  assert.equal(await cache.update('another:0', (entries) => entries), false);
});

test('words cached by an earlier version are read as they are, then moved into buckets', async () => {
  const legacy = { sheetKey: 'sheet:0', loadedAt: 42, entries: words(300) };
  const { data } = installStorage({ vocab: legacy, outbox: { items: [1] } });
  // Before the move, pages still read them.
  assert.equal((await cache.read()).entries.length, 300);
  assert.equal((await cache.find('word12')).meaning, 'meaning 12');
  assert.deepEqual(await cache.readMeta(), { sheetKey: 'sheet:0', loadedAt: 42, count: 300 });

  assert.equal(await cache.migrate(), true);
  assert.equal(data.vocab, undefined);
  assert.deepEqual(data.outbox, { items: [1] }, 'nothing else is touched');
  const vocab = await cache.read();
  assert.deepEqual([vocab.sheetKey, vocab.loadedAt, vocab.entries.length], ['sheet:0', 42, 300]);
  assert.deepEqual(vocab.entries, legacy.entries);
  assert.equal(await cache.migrate(), false, 'the move happens once');

  // A change made before the move does it first, so no word is lost.
  const second = installStorage({ vocab: legacy });
  const [changed] = await cache.patch(new Map([['word2', { status: 'known' }]]));
  assert.equal(changed.status, 'known');
  assert.equal(second.data.vocab, undefined);
  assert.equal((await cache.read()).entries.length, 300);

  await cache.clear();
  assert.equal(await cache.read(), null);
  assert.deepEqual(Object.keys(second.data), []);
});

test('a page that watches the words hears every change, and keeps the unchanged words as they were', async () => {
  installStorage();
  await cache.replace({ sheetKey: 'sheet:0', loadedAt: 1, entries: words(400) });
  const seen = [];
  const stop = cache.watch((vocab) => seen.push(vocab));
  await tick();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].entries.length, 400);

  await cache.patch(new Map([['word8', { status: 'known' }]]));
  await tick();
  assert.equal(seen.length, 2);
  const byKey = (vocab) => new Map(vocab.entries.map((e) => [e.key, e]));
  const [before, after] = [byKey(seen[0]), byKey(seen[1])];
  assert.equal(after.get('word8').status, 'known');
  const other = [...before.keys()].find((k) => cache.bucketOf(k) !== cache.bucketOf('word8'));
  assert.equal(after.get(other), before.get(other), 'words in other buckets are the same objects');
  assert.deepEqual(seen[1].entries.map((e) => e.key), seen[0].entries.map((e) => e.key));

  await cache.clear();
  await tick();
  assert.equal(seen.at(-1), null);
  stop();
  await cache.replace({ sheetKey: 'sheet:0', loadedAt: 2, entries: words(3) });
  await tick();
  assert.equal(seen.at(-1), null, 'nothing is heard after stopping');
});

test('a change is recognised as a new read of the sheet only when its time changed', () => {
  const meta = (loadedAt) => ({ sheetKey: 's', loadedAt });
  assert.equal(cache.touches({ vocabBucket07: {} }, 'local'), true);
  assert.equal(cache.touches({ vocabBucket07: {} }, 'sync'), false);
  assert.equal(cache.touches({ reviewLog: {} }, 'local'), false);
  assert.equal(cache.reloaded({ vocabMeta: { oldValue: meta(1), newValue: meta(2) } }, 'local'), true);
  assert.equal(cache.reloaded({ vocabMeta: { oldValue: meta(2), newValue: meta(2) } }, 'local'), false);
  assert.equal(cache.reloaded({ vocabBucket07: {} }, 'local'), false);
});
