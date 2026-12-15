import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editDistance, judgeAttempt, similarity, speechProblem } from '../src/shared/speaking.js';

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

test('a refused microphone is explained by its real reason', () => {
  // Browsers report "not-allowed" for all of these, even when no microphone is connected.
  const refused = (found) => speechProblem('not-allowed', found);
  assert.match(refused({ permission: 'prompt', microphones: 0 }), /^No microphone was found/);
  assert.match(refused({ permission: 'granted', microphones: 0 }), /^No microphone was found/);
  assert.match(refused({ permission: 'denied', microphones: 1 }), /^The microphone is blocked/);
  assert.match(refused({ permission: 'prompt', microphones: 1 }), /choose Allow/);
  assert.match(refused({ permission: 'granted', microphones: 1 }), /^The browser could not use your microphone/);
  assert.match(refused(), /choose Allow/, 'the browser did not say more');
  assert.equal(speechProblem('service-not-allowed', { microphones: 0 }), refused({ microphones: 0 }));
});

test('Brave has no speech recognition, whatever it reports', () => {
  for (const error of ['not-allowed', 'network', 'audio-capture']) {
    assert.match(speechProblem(error, { brave: true, microphones: 0 }), /not available in Brave/);
  }
  assert.match(speechProblem('network', { microphones: 1 }), /internet connection/);
});

test('other speech problems have a message too', () => {
  assert.match(speechProblem('no-speech', { what: 'line' }), /say the line clearly/);
  assert.match(speechProblem('no-speech'), /say the word clearly/);
  assert.match(speechProblem('something-new'), /stopped unexpectedly/);
});
