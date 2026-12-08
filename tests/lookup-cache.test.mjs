import test from 'node:test';
import assert from 'node:assert/strict';
import { clearLookupCaches, fingerprint, sessionCache } from '../src/lib/lookup-cache.js';
import { lookupInContext } from '../src/lib/context-meaning.js';
import { relatedWords } from '../src/lib/thesaurus.js';

/** A stand-in for chrome.storage.session that counts its reads. */
function fakeSession() {
  const data = {};
  const area = {
    reads: 0,
    data,
    async get(key) {
      area.reads += 1;
      return key in data ? { [key]: structuredClone(data[key]) } : {};
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
    async remove(keys) {
      for (const key of [].concat(keys)) delete data[key];
    },
  };
  return area;
}

function withSession(t) {
  const before = globalThis.chrome;
  const session = fakeSession();
  globalThis.chrome = { storage: { session } };
  t.after(() => (globalThis.chrome = before));
  return session;
}

test('answers survive a restart of the background worker, and the oldest make room', async (t) => {
  const session = withSession(t);
  const first = sessionCache('test-a', 2);
  await first.set('one', { n: 1 });
  await first.set('two', { n: 2 });
  assert.deepEqual(await first.get('one'), { n: 1 }); // reading "one" makes "two" the oldest
  await first.set('three', { n: 3 });
  assert.equal(await first.get('two'), undefined);

  // A new worker has an empty memory and reads the kept answers once.
  const again = sessionCache('test-a', 2);
  const reads = session.reads;
  assert.deepEqual(await again.get('one'), { n: 1 });
  assert.deepEqual(await again.get('three'), { n: 3 });
  assert.equal(await again.get('missing'), undefined);
  assert.equal(session.reads, reads + 1);

  await clearLookupCaches();
  assert.equal(await again.get('one'), undefined);
  assert.deepEqual(Object.keys(session.data), []);
});

test('the cache works without session storage, and a sentence is kept only as a fingerprint', async () => {
  const cache = sessionCache('test-b');
  await cache.set('k', 'v');
  assert.equal(await cache.get('k'), 'v');
  assert.equal(fingerprint('She walked home.'), fingerprint('She walked home.'));
  assert.notEqual(fingerprint('She walked home.'), fingerprint('She walked home!'));
  assert.doesNotMatch(fingerprint('She walked home.'), /walked/);
});

/** A network where every request takes `latency` ms and only the word "walk" is known. */
function slowNetwork(t, latency = 40) {
  const log = Object.assign([], { together: 0 }); // together: the most base forms waited for at the same time
  const waiting = new Set();
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  globalThis.fetch = (url, { signal } = {}) =>
    new Promise((resolve, reject) => {
      const { hostname, pathname, searchParams } = new URL(url);
      if (signal?.aborted) return reject(signal.reason); // as the real fetch does
      log.push(hostname + pathname);
      const word = decodeURIComponent(pathname.split('/').pop());
      waiting.add(word);
      log.together = Math.max(log.together, [...waiting].filter((w) => w.startsWith('walk') && w !== 'walked').length);
      const timer = setTimeout(() => {
        waiting.delete(word);
        if (hostname === 'api.dictionaryapi.dev') {
          resolve(word === 'walk' ? Response.json([{ word, meanings: [{ partOfSpeech: 'verb', definitions: [{ definition: 'To move on foot.' }] }] }]) : new Response('{}', { status: 404 }));
        } else if (hostname === 'www.thesaurus.com') {
          const page = '<section class="synonym-antonym-section"><div class="definition-block"><div class="part-of-speech-label">VERB</div><div class="definition"><span>move on foot</span></div><a class="word-chip similarity-100">stroll</a></div></section>';
          resolve(word === 'walk' ? new Response(page) : new Response('', { status: 404 }));
        } else if (hostname === 'translate.googleapis.com') resolve(Response.json(searchParams.has('dj') ? { sentences: [{ trans: 'đi bộ' }] } : [[['đi bộ', 'x']]]));
        else resolve(Response.json([]));
      }, latency);
      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(signal.reason);
      });
    });
  return log;
}

test('base forms are asked for together, and the answer is kept', async (t) => {
  withSession(t);
  const log = slowNetwork(t);
  const found = await lookupInContext({ term: 'walked', sentence: 'She walked home after work.', lang: 'vi' });
  assert.equal(found.definitions[0].text, 'To move on foot.');
  assert.equal(found.senseTranslation, 'đi bộ');
  assert.equal(log.together, 2, '"walke" and "walk" are asked for at the same time, not one after the other');

  const requests = log.length;
  assert.deepEqual(await lookupInContext({ term: 'walked', sentence: 'She walked home after work.', lang: 'vi' }), found);
  assert.equal(log.length, requests, 'the same word in the same sentence needs no request');

  const related = await relatedWords({ term: 'walked', pos: 'verb' });
  assert.deepEqual(related.synonyms, ['stroll']);
  const after = log.length;
  await relatedWords({ term: 'walked', pos: 'verb' });
  assert.equal(log.length, after);
});

test('a stopped lookup ends at once and is not kept', async (t) => {
  withSession(t);
  const log = slowNetwork(t, 400);
  const controller = new AbortController();
  const started = performance.now();
  const pending = lookupInContext({ term: 'walking', sentence: 'He is walking home.', lang: 'vi', signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.ok(performance.now() - started < 300, 'it did not wait for the network');
  const stopped = relatedWords({ term: 'walking', signal: controller.signal });
  await assert.rejects(stopped, { name: 'AbortError' });

  // Asked again without stopping, the word is looked up in full.
  const before = log.length;
  const found = await lookupInContext({ term: 'walking', sentence: 'He is walking home.', lang: 'vi' });
  assert.equal(found.definitions[0].text, 'To move on foot.');
  assert.ok(log.length > before);
});
