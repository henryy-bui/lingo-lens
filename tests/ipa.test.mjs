import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arpabetToIpa, pickIpa } from '../src/lib/dictionary.js';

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
