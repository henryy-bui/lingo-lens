import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arpabetToIpa, ipaRepairs, looksBritish, lookupIpa, pickIpa, repairIpa, tidyIpa } from '../src/lib/dictionary.js';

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

test('the stress mark goes before the whole sound group that starts the stressed syllable', () => {
  const cases = {
    'P R EH1 Z AH0 N T': 'ˈprɛzənt', // present (noun)
    'EH0 K S T R IY1 M': 'ɛkˈstrim', // extreme
    'IH0 K S P L EY1 N': 'ɪkˈspleɪn', // explain
    'IH0 N K R IY1 S': 'ɪnˈkris', // increase
    'S K EH1 JH UH0 L': 'ˈskɛdʒʊl', // schedule
    'R IH0 Z IH1 L Y AH0 N T': 'rɪˈzɪljənt', // resilient
    'R IH0 M EH1 M B ER0': 'rɪˈmɛmbɚ', // remember
    'K AA2 N T R AH0 B Y UW1 SH AH0 N': 'ˌkɑntrəˈbjuʃən', // contribution
    'IH2 N T ER0 N AE1 SH AH0 N AH0 L': 'ˌɪntɚˈnæʃənəl', // international
    'AH0 B AW1 T': 'əˈbaʊt', // about
    'R IH0 T R IY1 V AH0 L': 'rɪˈtrivəl', // retrieval, not rɪtˈrivəl
  };
  for (const [pron, ipa] of Object.entries(cases)) assert.equal(arpabetToIpa(pron), ipa, pron);
});

test('words of one syllable get no stress mark', () => {
  assert.equal(arpabetToIpa('K L OW1 S'), 'kloʊs');
  assert.equal(arpabetToIpa('L EH1 D'), 'lɛd');
  assert.equal(arpabetToIpa('S T R EH1 NG K TH S'), 'strɛŋkθs');
});

test('the dictionary notation is tidied the way learner dictionaries write it', () => {
  assert.equal(tidyIpa('/ˈɒb.d͡ʒɛkt/'), 'ˈɒbdʒɛkt');
  assert.equal(tidyIpa('/ɹɨˈkɔːd/'), 'rɪˈkɔːd');
  assert.equal(tidyIpa('[ˈwɔɾɚ]'), 'ˈwɔtɚ');
  assert.equal(tidyIpa('/ˈkɑː(ɹ)/'), 'ˈkɑːr');
  assert.equal(tidyIpa('/ˈbʌt.n̩/, /ˈbʌʔn̩/'), 'ˈbʌtn', 'only the first of several is kept');
});

test('pronunciations saved by earlier versions are corrected, and correct ones are left alone', () => {
  const fixed = {
    '/rɪtˈrivəl/': '/rɪˈtrivəl/', // retrieval
    '/pˈrɛzənt/': '/ˈprɛzənt/',
    '/ɛkstˈrim/': '/ɛkˈstrim/',
    '/ɪnkˈris/': '/ɪnˈkris/',
    '/kˈloʊs/': '/ˈkloʊs/',
    '/ˈɒb.d͡ʒɛkt/': '/ˈɒbdʒɛkt/',
    '/vəʊˈkabjʊləɹɪ/': '/vəʊˈkabjʊlərɪ/',
    '/ˈhɛvi rˈeɪn/': '/ˈhɛvi ˈreɪn/',
  };
  for (const [saved, ipa] of Object.entries(fixed)) assert.equal(repairIpa(saved), ipa, saved);
  for (const ok of ['/rɪˈtrivəl/', '/ɪkˈstrim/', '/ɪnˈstɔl/', '/ˌkɑntrəˈbjuʃən/', '/lʊk ˈfɔːwəd tuː/', '/ɡɪv ʌp/', '/ˈtʃɛkɪŋ/', '']) assert.equal(repairIpa(ok), ok, ok);

  const entries = [
    { key: 'retrieval', ipa: '/rɪtˈrivəl/' },
    { key: 'remember', ipa: '/rɪˈmɛmbɚ/' },
    { key: 'context', ipa: '' },
  ];
  assert.deepEqual(ipaRepairs(entries), [{ key: 'retrieval', ipa: '/rɪˈtrivəl/' }]);
});

/*
 * Free Dictionary API answers recorded in December 2026 (only the fields LingoLens reads). Audio
 * file names end in -us, -uk or -au when the accent is known.
 */
const defs = (n) => Array.from({ length: n }, (_, i) => ({ definition: `sense ${i + 1}` }));
const RECORDED = {
  record: [
    { phonetic: '/ˈɹɛkɔːd/', phonetics: [{ text: '/ˈɹɛkɔːd/' }, { text: '/ˈɹɛkɚd/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(8) }] },
    { phonetic: '/ɹɨˈkɔːd/', phonetics: [{ text: '/ɹɨˈkɔːd/' }, { text: '/ɹiˈkɔɹd/' }], meanings: [{ partOfSpeech: 'verb', definitions: defs(5) }] },
  ],
  present: [
    { phonetic: '/pɹəˈzɛnt/', phonetics: [{ text: '/pɹəˈzɛnt/' }, { text: '/ˈpɹɛzənt/' }, { text: '/pɹɪˈzɛnt/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(3) }, { partOfSpeech: 'adjective', definitions: defs(4) }] },
    { phonetic: '/pɹəˈzɛnt/', phonetics: [{ text: '/pɹəˈzɛnt/' }, { text: '/ˈpɹɛzənt/' }, { text: '/pɹɪˈzɛnt/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(1) }, { partOfSpeech: 'verb', definitions: defs(9) }] },
  ],
  close: [
    { phonetic: '/kləʊz/', phonetics: [{ text: '/kləʊz/' }, { text: '/kloʊz/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(3) }, { partOfSpeech: 'verb', definitions: defs(10) }] },
    { phonetic: '/kləʊs/', phonetics: [{ text: '/kləʊs/' }, { text: '/kloʊs/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(2) }, { partOfSpeech: 'adjective', definitions: defs(12) }] },
  ],
  lead: [
    { phonetic: '/lɛd/', phonetics: [{ text: '/lɛd/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(6) }, { partOfSpeech: 'verb', definitions: defs(2) }] },
    { phonetic: '/liːd/', phonetics: [{ text: '/liːd/' }, { text: '/lid/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(9) }, { partOfSpeech: 'verb', definitions: defs(14) }, { partOfSpeech: 'adjective', definitions: defs(1) }] },
  ],
  produce: [
    { phonetics: [{ text: '/pɹəˈdjuːs/' }, { text: '/pɹəˈdus/' }], meanings: [{ partOfSpeech: 'verb', definitions: defs(6) }] },
    { phonetics: [{ text: '/ˈpɹɒdjuːs/' }, { text: '/ˈpɹoʊ.dus/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(2) }] },
  ],
  vocabulary: [{ phonetic: '/vəʊˈkabjʊləɹɪ/', phonetics: [{ text: '/vəʊˈkabjʊləɹɪ/' }, { text: '/voʊˈkæbjəlɛɹi/', audio: 'https://x/vocabulary-us.mp3' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(3) }] }],
  schedule: [{ phonetics: [{ audio: 'https://x/schedule-au.mp3' }, { text: '/ˈskɛ.dʒu.əl/' }, { text: '/ʃɛ.djuːl/' }, { text: '/ˈskɛ.dʒu.əl/', audio: 'https://x/schedule-us.mp3' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(3) }] }],
  object: [{ phonetic: '/ˈɒb.d͡ʒɛkt/', phonetics: [{ text: '/ˈɒb.d͡ʒɛkt/' }, { text: '/ˈɑb.d͡ʒɛkt/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(5) }, { partOfSpeech: 'verb', definitions: defs(2) }] }],
  retrieval: [{ phonetics: [], meanings: [{ partOfSpeech: 'noun', definitions: defs(3) }] }],
  holiday: [{ phonetic: '/ˈhɒlɪdeɪ/', phonetics: [{ text: '/ˈhɒlɪdeɪ/' }], meanings: [{ partOfSpeech: 'noun', definitions: defs(4) }] }],
};

test('the pronunciation follows the word type when it changes with it', () => {
  const { record, present, close, lead, produce } = RECORDED;
  assert.equal(pickIpa(record, null, { pos: 'noun' }), 'ˈrɛkɚd');
  assert.equal(pickIpa(record, null, { pos: 'verb' }), 'riˈkɔrd');
  assert.equal(pickIpa(present, null, { pos: 'noun' }), 'ˈprɛzənt');
  assert.equal(pickIpa(present, null, { pos: 'adjective' }), 'ˈprɛzənt');
  assert.equal(pickIpa(present, null, { pos: 'verb' }), 'prəˈzɛnt');
  assert.equal(pickIpa(close, null, { pos: 'adjective' }), 'kloʊs');
  assert.equal(pickIpa(close, null, { pos: 'verb' }), 'kloʊz');
  assert.equal(pickIpa(lead, null, { pos: 'verb' }), 'lid', 'the entry with the most senses of that type wins');
  assert.equal(pickIpa(produce, null, { pos: 'noun' }), 'ˈproʊdus');
  assert.equal(pickIpa(produce, null, { pos: 'phrasal verb' }), 'prəˈdus');
});

test('the American pronunciation is chosen, and Datamuse fills in when the dictionary has only British', () => {
  assert.equal(pickIpa(RECORDED.vocabulary), 'voʊˈkæbjəlɛri');
  assert.equal(pickIpa(RECORDED.schedule), 'ˈskɛdʒuəl');
  assert.equal(pickIpa(RECORDED.object, null, { pos: 'noun' }), 'ˈɑbdʒɛkt');
  assert.equal(looksBritish('ˈhɒlɪdeɪ'), true);
  assert.equal(looksBritish('ˈhɑlɪdeɪ'), false);
  assert.equal(pickIpa(RECORDED.holiday, { word: 'holiday', tags: ['pron:HH AA1 L AH0 D EY2'] }), 'ˈhɑləˌdeɪ');
  assert.equal(pickIpa(RECORDED.holiday), 'ˈhɒlɪdeɪ', 'British is still better than nothing');
  assert.equal(pickIpa(RECORDED.retrieval, { word: 'retrieval', tags: ['pron:R IH0 T R IY1 V AH0 L '] }, { pos: 'noun' }), 'rɪˈtrivəl', 'the dictionary has no IPA for retrieval');
  assert.equal(pickIpa(RECORDED.present, { word: 'present', tags: ['pron:P R EH1 Z AH0 N T'] }, { pos: 'verb' }), 'prəˈzɛnt', 'Datamuse does not know the type, so it never overrides a choice made by type');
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
  assert.equal(await lookupIpa('heavy  rain'), 'ˈhɛvi reɪn', 'Datamuse fills a word the dictionary lacks');
  assert.equal(await lookupIpa('Don’t worry!'), 'dəʊnt ˈwʌri', 'curly apostrophes and punctuation are handled');
});

test('a phrase with an unknown word gets no IPA rather than one with a gap', async () => {
  useFakeSources();
  assert.equal(await lookupIpa('give zzzq'), '');
  assert.equal(await lookupIpa('qqqz'), '');
});
