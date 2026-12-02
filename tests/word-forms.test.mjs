import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildVocabIndex, findKnownTerms } from '../src/shared/text-tools.js';

const { termForms } = globalThis.LV;

const found = (text, entries) => {
  const { phraseIndex } = buildVocabIndex(entries);
  return findKnownTerms(text, phraseIndex).map((m) => [text.slice(m.start, m.end), m.key]);
};

test('verbs have their -s, -ing and past forms, regular or not', () => {
  assert.deepEqual(termForms('run', 'verb').sort(), ['ran', 'running', 'runs']);
  assert.deepEqual(termForms('stop', 'verb').sort(), ['stopped', 'stopping', 'stops']);
  assert.deepEqual(termForms('make', 'verb').sort(), ['made', 'makes', 'making']);
  assert.deepEqual(termForms('study', 'verb').sort(), ['studied', 'studies', 'studying']);
  assert.ok(termForms('lie', 'verb').includes('lying'));
  assert.ok(termForms('learn', 'verb').includes('learned') && termForms('learn', 'verb').includes('learnt'));
  assert.ok(!termForms('see', 'verb').includes('seed'), 'an irregular verb gets no regular past ("seed")');
});

test('nouns have plurals and adjectives have comparatives, by the saved type', () => {
  assert.deepEqual(termForms('company', 'noun'), ['companies']);
  assert.ok(termForms('child', 'noun').includes('children'));
  assert.ok(termForms('leaf', 'noun').includes('leaves'));
  assert.deepEqual(termForms('big', 'adjective'), ['bigger', 'biggest']);
  assert.deepEqual(termForms('good', 'adjective'), ['better', 'best']);
  assert.ok(!termForms('corn', 'noun').includes('corner'), 'nouns get no -er forms, so "corner" is not "corn"');
  assert.deepEqual(termForms('quickly', 'adverb'), []);
});

test('phrasal verbs change their verb and collocations their last noun', () => {
  assert.deepEqual(termForms('give up', 'phrasal verb').sort(), ['gave up', 'given up', 'gives up', 'giving up']);
  assert.ok(termForms('heavy rain', 'collocation').includes('heavy rains'));
  assert.ok(termForms('make a decision', '').includes('made a decision'));
});

test('saved words are found in any form, including phrases and possessives', () => {
  const entries = [{ key: 'run', type: 'verb' }, { key: 'give up', type: 'phrasal verb' }, { key: 'company', type: 'noun' }];
  assert.deepEqual(found('She ran home and never gave up.', entries), [['ran', 'run'], ['gave up', 'give up']]);
  assert.deepEqual(found("The company's plans helped two companies.", entries), [["company's", 'company'], ['companies', 'company']]);
  assert.deepEqual(found('He is giving up running.', entries), [['giving up', 'give up'], ['running', 'run']]);
});

test('a saved word wins over a form of another saved word', () => {
  const entries = [{ key: 'see', type: 'verb' }, { key: 'saw', type: 'noun' }];
  assert.deepEqual(found('I saw a saw.', entries), [['saw', 'saw'], ['saw', 'saw']]);
  assert.deepEqual(found('I have seen it.', entries), [['seen', 'see']]);
});
