import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accentVoice, pickVoice, speechLang } from '../src/ui/speak.js';

const voice = (name, lang) => ({ name, lang });

test('the voice has the accent chosen in the popup when the browser has one', () => {
  const voices = [voice('Deutsch', 'de-DE'), voice('US English', 'en-US'), voice('UK English+Anna', 'en-GB'), voice('UK English', 'en_GB'), voice('Australian', 'en-AU')];
  assert.equal(pickVoice(voices, 'en-US').name, 'US English');
  assert.equal(pickVoice(voices, 'en-GB').name, 'UK English', 'a plain voice comes before a variant');
  assert.equal(pickVoice(voices, 'en-AU').name, 'Australian');
});

test('another English voice is used when the accent is missing, and American English is the default', () => {
  assert.equal(pickVoice([voice('Deutsch', 'de-DE'), voice('US English', 'en-US')], 'en-AU').name, 'US English');
  assert.equal(pickVoice([voice('Deutsch', 'de-DE')], 'en-GB'), undefined);
  assert.equal(speechLang(), 'en-US');
});

test('a missing accent is reported, so online audio in that accent can be used instead', () => {
  const voices = [voice('US English', 'en-US'), voice('UK English+Anna', 'en-GB'), voice('UK English', 'en_GB')];
  assert.equal(accentVoice(voices, 'en-GB').name, 'UK English');
  assert.equal(accentVoice(voices, 'en-AU'), undefined);
  assert.equal(accentVoice([], 'en-US'), undefined);
});
