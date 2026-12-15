import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryFromLookup, suggestFrom, wordsToLearn } from '../src/shared/suggest.js';

const { baseWord } = globalThis.LVLevels;

test('word forms belong to the word in the CEFR list', () => {
  assert.equal(baseWord('decisions'), 'decision');
  assert.equal(baseWord('ran'), 'run');
  assert.equal(baseWord('Scrutinized'), 'scrutinize');
  assert.equal(baseWord('zyzzyva'), 'zyzzyva');
});

test('suggestions start at the level marks setting, or at B2', () => {
  assert.equal(suggestFrom(''), 'B2');
  assert.equal(suggestFrom('C1'), 'C1');
  assert.equal(suggestFrom('B1'), 'B1');
  assert.equal(suggestFrom('A2'), 'B2');
});

test('harder words that are not saved are grouped by word, most used first, with their first sentence', () => {
  const lines = [
    { text: 'Scientists scrutinized the claim.', at: 10 },
    { text: 'Profound ideas take time. Their scrutiny was meticulous.', at: 20 },
    { text: 'Another profound result, and a profoundly meticulous review.', at: 30 },
  ];
  const words = wordsToLearn(lines, { isSaved: (word) => word === 'meticulous' });
  assert.deepEqual(
    words.map((w) => [w.word, w.level, w.count, w.at]),
    [
      ['profound', 'C1', 2, 20],
      ['scrutinize', 'C1', 1, 10],
      ['scrutiny', 'C1', 1, 20],
      ['profoundly', 'C1', 1, 30],
    ]
  );
  assert.equal(words[0].form, 'Profound');
  assert.deepEqual(words[0].places, [{ at: 20, start: 0, end: 8 }, { at: 30, start: 8, end: 16 }], 'every use is known');
  assert.equal(words[1].example, 'Scientists scrutinized the claim.');

  const short = wordsToLearn(lines, { exampleOf: (text, start, end) => text.slice(start, end).toUpperCase(), limit: 1 });
  assert.deepEqual(short.map((w) => w.example), ['METICULOUS'], 'with the same count, the harder word comes first');
  assert.deepEqual(wordsToLearn(lines, { from: 'C2' }).map((w) => w.word), ['meticulous']);
});

test('a suggested word is saved with the first meaning the save form would offer', () => {
  const data = { pos: 'noun', partsOfSpeech: ['adjective'], definitions: [{ pos: 'adjective', text: 'able to recover quickly' }], senseTranslation: '' };
  assert.deepEqual(entryFromLookup({ word: 'resilient', example: 'It is resilient.', source: 'x' }, data), {
    word: 'resilient',
    meaning: 'able to recover quickly',
    type: 'adjective',
    example: 'It is resilient.',
    source: 'x',
    ipa: '',
  });
  assert.equal(entryFromLookup({ word: 'resilient' }, { ...data, senseTranslation: 'kiên cường' }).meaning, 'kiên cường');
  assert.equal(entryFromLookup({ word: 'take off' }, { pos: 'verb', definitions: [{ pos: 'verb', text: 'leave the ground' }] }).type, '');
  assert.equal(entryFromLookup({ word: 'zyzzyva' }, null).meaning, '');
});
