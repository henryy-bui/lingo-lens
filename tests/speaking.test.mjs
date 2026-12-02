import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editDistance, judgeAttempt, similarity } from '../src/shared/speaking.js';

test('edit distance and similarity', () => {
  assert.equal(editDistance('kitten', 'sitting'), 3);
  assert.equal(similarity('Run!', 'run'), 1);
  assert.equal(similarity('', 'run'), 0);
});

test('any recognised guess that is the word, or holds it, is right', () => {
  assert.deepEqual(judgeAttempt('resilient', ['Resilient.']), { verdict: 'right', heard: 'Resilient.' });
  assert.deepEqual(judgeAttempt('run', ['fun', 'the run']), { verdict: 'right', heard: 'the run' });
  assert.equal(judgeAttempt('give up', ['I give up']).verdict, 'right');
  assert.notEqual(judgeAttempt('run', ['running']).verdict, 'right', 'a longer word is not the word itself');
});

test('a near miss is close, anything else is wrong, and nothing heard is silent', () => {
  assert.deepEqual(judgeAttempt('resilient', ['resilience', 'brilliant']), { verdict: 'close', heard: 'resilience' });
  assert.equal(judgeAttempt('resilient', ['banana']).verdict, 'wrong');
  assert.deepEqual(judgeAttempt('run', []), { verdict: 'silent', heard: '' });
  assert.deepEqual(judgeAttempt('run', ['  ']), { verdict: 'silent', heard: '' });
});
