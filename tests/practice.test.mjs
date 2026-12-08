import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableKinds, checkAnswer, findGap, gapExample, gapTurn, letterHint, maskWord, pickKind } from '../src/shared/practice.js';

const learning = (fields) => ({ key: 'run', word: 'run', type: 'verb', status: 'learning', due: '2026-12-02', interval: 3, ease: 2.5, ...fields });

test('the gap is found in any form of the word, and in phrases', () => {
  assert.deepEqual(findGap('She ran to the station.', learning()), { before: 'She ', answer: 'ran', after: ' to the station.' });
  const phrase = { key: 'take into account', word: 'take into account', type: 'phrase' };
  assert.deepEqual(findGap('They took into account your goals.', phrase), { before: 'They ', answer: 'took into account', after: ' your goals.' });
  assert.equal(findGap('Nothing here.', learning()), null);
  const entry = learning({ examplesText: ['I run every day.', 'The fox runs away.', 'No word here.'] });
  assert.equal(gapExample(entry).answer, 'runs', 'the newest example with the word is used');
});

test('the meaning hides the word so it does not give the answer away', () => {
  assert.equal(maskWord('to run: to move fast, as runners do when they run', learning()), 'to ___: to move fast, as runners do when they ___');
});

test('new words are always classic flashcards, others mix the kinds they can have', () => {
  assert.deepEqual(availableKinds({ key: 'run', word: 'run', status: '', due: '' }), ['meaning']);
  assert.deepEqual(availableKinds(learning({ meaning: 'move fast', examplesText: ['She ran.'] })), ['meaning', 'spell', 'gap', 'listen', 'hear']);
  assert.deepEqual(availableKinds(learning({ meaning: 'move fast', examplesText: ['She ran.'] }), { canListen: false }), ['meaning', 'spell', 'gap'], 'no sentence to hear without a voice');
  assert.deepEqual(availableKinds(learning({ meaning: 'move fast', examplesText: [] })), ['meaning', 'spell', 'listen'], 'nor without an example');
  assert.deepEqual(availableKinds(learning({ meaning: '', examplesText: ['No word.'] }), { canListen: false }), ['meaning']);

  const entry = learning({ meaning: 'move fast', examplesText: ['She ran.'] });
  assert.equal(pickKind(entry, { mixed: false }), 'meaning');
  assert.equal(pickKind(entry, { seed: 1 }), pickKind(entry, { seed: 1 }), 'the same card is drawn the same way again');
  const kinds = new Set();
  for (let seed = 0; seed < 60; seed++) kinds.add(pickKind(entry, { seed }));
  assert.deepEqual([...kinds].sort(), ['gap', 'hear', 'listen', 'meaning', 'spell']);
});

test('typed answers are right, another form of the word, close or wrong', () => {
  assert.equal(checkAnswer('  Ran ', 'ran'), 'right');
  assert.equal(checkAnswer('run', 'ran', { otherForms: ['run'] }), 'form');
  assert.equal(checkAnswer('profund', 'profound'), 'close');
  assert.equal(checkAnswer('porfuond', 'profound'), 'wrong');
  assert.equal(checkAnswer('cat', 'car'), 'wrong', 'no slips allowed in short words');
  assert.equal(checkAnswer('dont', "don't"), 'close');
  assert.equal(checkAnswer('don’t', "don't"), 'right');
  assert.equal(checkAnswer('take in to account', 'take into account'), 'close');
  assert.equal(checkAnswer('', 'run'), 'empty');
  assert.equal(checkAnswer('Run', 'run', { alsoRight: ['run'] }), 'right');
});

test('the hint shows the first letter and the length of each word', () => {
  assert.equal(letterHint('profound'), 'p _ _ _ _ _ _ _');
  assert.equal(letterHint("take into account"), 't _ _ _   i _ _ _   a _ _ _ _ _ _');
  assert.equal(letterHint("don't"), "d _ _ ' _");
});

test('a gap card moves through the examples of a word, newest first', () => {
  const entry = { key: 'run', word: 'run', examplesText: ['I run every day.', 'No match here.', 'She runs fast.', 'They ran home.'] };
  assert.deepEqual([0, 1, 2, 3].map((turn) => gapExample(entry, turn).answer), ['ran', 'runs', 'run', 'ran']);
  assert.equal(gapExample({ key: 'x', word: 'x', examplesText: ['nothing'] }, 5), null);
  assert.equal(gapTurn(entry, 1) - gapTurn(entry, 0), 1, 'each time the word is shown, the next example is used');
  assert.notEqual(gapTurn({ ...entry, due: '2026-12-01' }), gapTurn({ ...entry, due: '2026-12-09' }), 'and it changes from one review to the next');
});
