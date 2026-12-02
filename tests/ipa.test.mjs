import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arpabetToIpa, lookupIpa, pickIpa } from '../src/lib/dictionary.js';

test('the dictionary IPA is used first, without its slashes', () => {
  const entries = [{ phonetics: [{ audio: 'x.mp3' }, { text: '/həˈləʊ/' }] }];
  assert.equal(pickIpa(entries), 'həˈləʊ');
  assert.equal(pickIpa([{ phonetic: '[ˈhæpi]' }]), 'ˈhæpi');
});

test('without a dictionary IPA, the Datamuse pronunciation is turned into IPA', () => {
  assert.equal(pickIpa([], { word: 'hello', tags: ['pron:HH AH0 L OW1 '] }), 'həˈloʊ');
  assert.equal(pickIpa(null, { word: 'x', tags: ['f:1.0'] }), '');
  assert.equal(arpabetToIpa('B AA1 T AH0 L N EH0 K'), 'ˈbɑtəlnɛk');
  assert.equal(arpabetToIpa('XX1'), '', 'an unknown sound gives no IPA rather than a wrong one');
});

/* A fake Free Dictionary API and Datamuse. Words in DICTIONARY or DATAMUSE are known, nothing else. */
const DICTIONARY = { give: '/ɡɪv/', up: '/ʌp/', 'look forward to': '/lʊk ˈfɔːwəd tuː/', heavy: '/ˈhɛvi/', "don't": '/dəʊnt/', worry: '/ˈwʌri/' };
const DATAMUSE = { rain: 'R EY1 N ' };
function useFakeSources() {
  const requested = [];
  globalThis.fetch = async (url) => {
    const { hostname, pathname, searchParams } = new URL(url);
    if (hostname === 'api.dictionaryapi.dev') {
      const word = decodeURIComponent(pathname.split('/').pop());
      requested.push(word);
      return DICTIONARY[word] ? Response.json([{ phonetic: DICTIONARY[word] }]) : new Response('{}', { status: 404 });
    }
    const word = searchParams.get('sp');
    return Response.json(DATAMUSE[word] ? [{ word, tags: [`pron:${DATAMUSE[word]}`] }] : []);
  };
  return requested;
}

test('a phrase the dictionary knows as a whole keeps the dictionary IPA', async () => {
  useFakeSources();
  assert.equal(await lookupIpa('Look forward to'), 'lʊk ˈfɔːwəd tuː');
});

test('a phrasal verb or collocation gets its IPA from each of its words', async () => {
  const requested = useFakeSources();
  assert.equal(await lookupIpa('give up'), 'ɡɪv ʌp');
  assert.deepEqual(requested, ['give up', 'give', 'up']);
  assert.equal(await lookupIpa('heavy  rain'), 'ˈhɛvi ˈreɪn', 'Datamuse fills a word the dictionary lacks');
  assert.equal(await lookupIpa('Don’t worry!'), 'dəʊnt ˈwʌri', 'curly apostrophes and punctuation are handled');
});

test('a phrase with an unknown word gets no IPA rather than one with a gap', async () => {
  useFakeSources();
  assert.equal(await lookupIpa('give zzzq'), '');
  assert.equal(await lookupIpa('qqqz'), '');
});
