import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addToSession, bestAttempt, compareForm, compareLine, firstLetters, hasWords, nextPracticeIndex, practiceUnits, verdictFor } from '../src/shared/line-practice.js';

const statuses = (result) => result.words.map((word) => `${word.text}:${word.status}${word.got ? `(${word.got})` : ''}`);

test('the words of a line leave out sound notes and speaker marks', () => {
  assert.deepEqual(practiceUnits('>> [Music] So, what did you THINK? (laughs) ♪').map((u) => [u.text, u.key]), [
    ['So,', 'so'],
    ['what', 'what'],
    ['did', 'did'],
    ['you', 'you'],
    ['THINK?', 'think'],
  ]);
  assert.deepEqual(practiceUnits('- Right !').map((u) => u.text), ['Right!'], 'a lone mark sticks to the word before it');
  assert.equal(hasWords('[Applause]'), false);
  assert.equal(hasWords('Hi.'), true);
});

test('hyphenated words are checked as two words but still shown joined', () => {
  const units = practiceUnits('A well-known fact.');
  assert.deepEqual(units.map((u) => [u.text, u.sep]), [['A', ' '], ['well', '-'], ['known', ' '], ['fact.', '']]);
  assert.equal(compareLine('A well-known fact.', 'a well known fact').score, 1);
});

test('case, punctuation, apostrophes and number words do not count', () => {
  assert.equal(compareForm('Don’t,'), "don't");
  assert.equal(compareForm('Ten'), '10');
  assert.equal(compareForm('okay!'), 'ok');
  const result = compareLine("I don't have ten minutes, okay?", 'i dont have 10 minutes ok');
  assert.deepEqual(statuses(result), ['I:right', "don't:close(dont)", 'have:right', 'ten:right', 'minutes,:right', 'okay?:right']);
});

test('each word of the line is right, close, wrong or missed, and extra words are listed', () => {
  const result = compareLine('She sells sea shells by the seashore.', 'she sell the shells on the sea shore');
  assert.deepEqual(statuses(result), ['She:right', 'sells:close(sell)', 'sea:wrong(the)', 'shells:right', 'by:wrong(on)', 'the:right', 'seashore.:right']);
  assert.deepEqual(result.extra, []);
  assert.deepEqual([result.right, result.close, result.wrong, result.missed, result.total], [4, 1, 2, 0, 7]);
  assert.deepEqual(statuses(compareLine('I like ice cream', 'I like icecream')), ['I:right', 'like:right', 'ice:right', 'cream:right'], 'compound words may be joined too');

  const missing = compareLine('I really want to go home now', 'I want to go now');
  assert.deepEqual(statuses(missing), ['I:right', 'really:missed', 'want:right', 'to:right', 'go:right', 'home:missed', 'now:right']);
  assert.deepEqual(missing.extra, []);
});

test('short words allow no slips, so "cat" for "car" is wrong', () => {
  assert.deepEqual(statuses(compareLine('the car', 'the cat')), ['the:right', 'car:wrong(cat)']);
  assert.deepEqual(statuses(compareLine('beautiful', 'beutiful')), ['beautiful:close(beutiful)']);
});

test('the score and the verdict', () => {
  assert.equal(compareLine('Hello there', 'hello there').score, 1);
  assert.equal(verdictFor(compareLine('Hello there', 'hello there')), 'perfect');
  assert.equal(verdictFor(compareLine('Hello there', 'hello there friend')), 'good', 'an extra word is not perfect');
  assert.equal(compareLine('Hello there', 'hello there friend').score, 0.8);
  assert.equal(verdictFor(compareLine('one two three four five', 'one two three')), 'good');
  assert.equal(verdictFor(compareLine('one two three four five', 'nothing like it')), 'retry');
  assert.equal(compareLine('Hello there', '').score, 0);
  assert.equal(verdictFor(compareLine('[Music]', 'anything')), 'retry');
});

test('of several things speech recognition heard, the closest to the line is used', () => {
  const best = bestAttempt('I scream for ice cream', ['ice cream for ice cream', 'I scream for ice cream', 'eye scream']);
  assert.equal(best.text, 'I scream for ice cream');
  assert.equal(best.result.score, 1);
  assert.equal(bestAttempt('Hello', []), null);
});

test('the hint shows the first letter of each word', () => {
  assert.equal(firstLetters("It's well-known."), "I _ ' _   w _ _ _ - k _ _ _ _ .");
  assert.equal(firstLetters('[Music]'), '');
});

test('moving between lines skips lines with nothing to say', () => {
  const lines = [{ text: 'One.' }, { text: '[Music]' }, { text: '♪' }, { text: 'Two.' }];
  assert.equal(nextPracticeIndex(lines, 0, 1), 3);
  assert.equal(nextPracticeIndex(lines, 3, -1), 0);
  assert.equal(nextPracticeIndex(lines, 3, 1), -1);
  assert.equal(nextPracticeIndex(lines, -1, 1), 0);
});

test('the session keeps the newest score of each line', () => {
  let session = addToSession(null, 'c1', 0.5);
  session = addToSession(session, 'c2', 1);
  session = addToSession(session, 'c1', 0.8);
  assert.equal(session.lines, 2);
  assert.equal(Math.round(session.average * 100), 90);
});
