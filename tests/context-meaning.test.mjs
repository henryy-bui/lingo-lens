import test from 'node:test';
import assert from 'node:assert/strict';
import { baseForms, guessPos, pickSenseTranslation } from '../src/lib/context-meaning.js';
import { rankSenses } from '../src/lib/word-details.js';

test('the part of speech is guessed from the words before the term', () => {
  assert.equal(guessPos('run', 'She wants to run the company.'), 'verb');
  assert.equal(guessPos('run', 'I run every morning.'), 'verb');
  assert.equal(guessPos('run', 'We always run on Sundays.'), 'verb');
  assert.equal(guessPos('running', 'He is running the whole project.'), 'verb');
  assert.equal(guessPos('address', 'The manager will address the problem.'), 'verb');
  assert.equal(guessPos('address', 'Please write your address here.'), 'noun');
  assert.equal(guessPos('bank', 'We sat on the bank of the river.'), 'noun');
  assert.equal(guessPos('bottleneck', 'It was the main bottleneck.'), 'noun');
  assert.equal(guessPos('quickly', 'She answered quickly.'), 'adverb');
  assert.equal(guessPos('give up', 'You should never give up.'), 'verb');
  assert.equal(guessPos('queries', 'Slow queries hurt.'), '');
  assert.equal(guessPos('missing', 'This sentence has no such word.'), '');
});

test('base forms of inflected words', () => {
  assert.equal(baseForms('running')[0], 'run');
  assert.ok(baseForms('making').includes('make'));
  assert.equal(baseForms('stopped')[0], 'stop');
  assert.equal(baseForms('tried')[0], 'try');
  assert.equal(baseForms('queries')[0], 'query');
  assert.equal(baseForms('uses')[0], 'use');
  assert.deepEqual(baseForms('run'), []);
});

const sense = (pos, text, source = 'google', extra = {}) => ({ pos, text, labels: [], example: '', synonyms: [], source, ...extra });

test('senses are ranked for the sentence, and the guessed part of speech counts', () => {
  const senses = [
    sense('verb', 'Move at a speed faster than a walk.', 'google', { example: 'the dog ran across the road' }),
    sense('verb', 'Make a regular journey on a particular route.', 'google', { example: 'buses run into town every half hour' }),
    sense('verb', 'Be in charge of; manage.', 'google', { example: 'she runs her own business' }),
    sense('noun', 'An act or spell of running.', 'google'),
    sense('verb', 'To have a legal course; to continue in force; to go in company.', 'dictionary'),
  ];
  const top = (context, pos) => rankSenses(senses, { term: 'run', context, pos })[0].text;
  assert.equal(top('She wants to run the company after her father retires.', 'verb'), 'Be in charge of; manage.');
  assert.equal(top('I run every morning before work to stay fit.', 'verb'), 'Move at a speed faster than a walk.');

  const address = [
    sense('verb', 'Think about and begin to deal with (an issue or problem).'),
    sense('verb', 'Write the name and address of the recipient on (an envelope or letter).'),
    sense('noun', 'The particulars of the place where someone lives.'),
  ];
  const best = (context, pos) => rankSenses(address, { term: 'address', context, pos })[0].text;
  assert.equal(best('Please write your address on the envelope.', 'noun'), 'The particulars of the place where someone lives.');
  assert.equal(best('The manager will address the problem soon.', 'verb'), 'Think about and begin to deal with (an issue or problem).');
});

test('a one word translation is used only when it clearly links back to the chosen sense', () => {
  const google = {
    dict: [
      { pos: 'noun', entry: [{ word: 'rive', reverse_translation: ['bank', 'shore', 'edge'] }, { word: 'banque', reverse_translation: ['bank', 'financial institution'] }] },
    ],
  };
  const money = sense('noun', 'A financial establishment that keeps money for customers.', 'google', { synonyms: ['financial institution'] });
  const river = sense('noun', 'The land alongside a river; its edge or shore.');
  assert.equal(pickSenseTranslation('bank', google, money, 'noun'), 'banque');
  assert.equal(pickSenseTranslation('bank', google, river, 'noun'), 'rive');
  // Lists that only point back to the word itself say nothing about the sense.
  const flat = { dict: [{ pos: 'noun', entry: [{ word: 'bờ đất', reverse_translation: ['bank'] }, { word: 'ngân hàng', reverse_translation: ['bank'] }] }] };
  assert.equal(pickSenseTranslation('bank', flat, money, 'noun'), '');
  assert.equal(pickSenseTranslation('bank', google, money, 'verb'), '');
});

test('a guess from the words before the term is dropped when no dictionary sense agrees', async (t) => {
  const { lookupInContext } = await import('../src/lib/context-meaning.js');
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  const entry = (word, pos, definition) => [{ word, meanings: [{ partOfSpeech: pos, definitions: [{ definition }] }] }];
  let online = true;
  globalThis.fetch = async (url) => {
    if (!online) throw new TypeError('Failed to fetch');
    const { hostname, pathname } = new URL(url);
    const word = decodeURIComponent(pathname.split('/').pop());
    if (hostname !== 'api.dictionaryapi.dev') return Response.json({});
    if (word === 'powerful') return Response.json(entry(word, 'adjective', 'Having great power or influence.'));
    if (word === 'address') return Response.json([...entry(word, 'noun', 'The place where someone lives.'), ...entry(word, 'verb', 'To deal with a problem.')]);
    return new Response('{}', { status: 404 });
  };

  // "a powerful way": the word after "a" is usually a noun, but "powerful" has no noun sense.
  const powerful = await lookupInContext({ term: 'powerful', sentence: 'Reading is such a powerful way to learn.' });
  assert.equal(powerful.pos, 'adjective');
  assert.equal(powerful.unavailable, false);
  // A guess the dictionary agrees with still chooses the sense.
  const address = await lookupInContext({ term: 'address', sentence: 'Please write your address here.' });
  assert.equal(address.pos, 'noun');
  assert.equal(address.definitions[0].text, 'The place where someone lives.');

  // With no service in reach the answer says so, and it is not kept, so a later try can succeed.
  online = false;
  const offline = await lookupInContext({ term: 'meticulous', sentence: 'A meticulous review.' });
  assert.equal(offline.unavailable, true);
  assert.deepEqual(offline.definitions, []);
  online = true;
  assert.equal((await lookupInContext({ term: 'meticulous', sentence: 'A meticulous review.' })).unavailable, false);
});

test('a passage is translated as a whole, every sentence of it, and no dictionary is asked', async (t) => {
  const { lookupInContext } = await import('../src/lib/context-meaning.js');
  const { lookupIpa } = await import('../src/lib/dictionary.js');
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  const asked = [];
  globalThis.fetch = async (url) => {
    const { hostname, searchParams } = new URL(url);
    asked.push(hostname);
    // Google answers with one part for each sentence.
    const parts = searchParams.get('q').match(/[^.]+\.\s*/g).map((s) => [`[${s.trim()}] `, s]);
    return Response.json([parts]);
  };
  const passage = 'She ran into an old friend at the bank. They sat down and talked until dark.';
  const found = await lookupInContext({ term: passage, sentence: passage, lang: 'vi' });
  assert.equal(found.plainTranslation, '[She ran into an old friend at the bank.] [They sat down and talked until dark.]');
  assert.equal(found.passage, true);
  assert.equal(await lookupIpa(passage), '');
  assert.deepEqual(asked, ['translate.googleapis.com']);

  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  assert.equal((await lookupInContext({ term: passage, lang: 'vi' })).unavailable, true);
});
