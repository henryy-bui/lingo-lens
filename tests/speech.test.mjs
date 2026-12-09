import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CHUNK, speechUrls, splitForSpeech } from '../src/lib/speech.js';

test('a word or short phrase is spoken in one piece', () => {
  assert.deepEqual(splitForSpeech('give up'), ['give up']);
  assert.deepEqual(splitForSpeech('  run   into  '), ['run into']);
  assert.deepEqual(splitForSpeech(''), []);
  assert.deepEqual(splitForSpeech(null), []);
});

test('a long example is split at sentence ends, then at commas, and never above the limit', () => {
  const first = 'She never gave up on her dream of becoming a doctor, even when her family could not pay for school and she had to work every night.';
  const second = 'Years later, she opened a small clinic in the village where she grew up.';
  const pieces = splitForSpeech(`${first} ${second}`);
  assert.equal(pieces.length, 2);
  assert.equal(pieces[0], first);
  assert.equal(pieces[1], second);

  const long = Array.from({ length: 12 }, (_, i) => `clause number ${i} goes on for a while`).join(', ') + '.';
  const parts = splitForSpeech(long);
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(part.length <= MAX_CHUNK, `"${part}" is ${part.length} characters`);
  assert.equal(parts.join(' '), long, 'no words are lost or reordered');
});

test('text without any punctuation is split between words', () => {
  const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
  const parts = splitForSpeech(words);
  for (const part of parts) assert.ok(part.length <= MAX_CHUNK);
  assert.equal(parts.join(' '), words);
});

test('each piece becomes an English speech link on the translate host the extension already uses', () => {
  const [url] = speechUrls('give up & go');
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://translate.googleapis.com');
  assert.equal(parsed.pathname, '/translate_tts');
  assert.equal(parsed.searchParams.get('tl'), 'en');
  assert.equal(parsed.searchParams.get('q'), 'give up & go');
  assert.deepEqual(speechUrls('   '), []);
});

test('the speech link asks for the accent chosen in the popup, and plain English for anything else', () => {
  const accentOf = (lang) => new URL(speechUrls('water', lang)[0]).searchParams.get('tl');
  assert.equal(accentOf('en-US'), 'en-US');
  assert.equal(accentOf('en-GB'), 'en-GB');
  assert.equal(accentOf('en-AU'), 'en-AU');
  assert.equal(accentOf('fr-FR'), 'en');
  assert.equal(accentOf(undefined), 'en');
});
