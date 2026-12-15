import { test } from 'node:test';
import assert from 'node:assert/strict';
import { around, findAll, findPattern } from '../src/shared/find-text.js';

const found = (text, query, options) => findAll(text, findPattern(query, options)).map(({ start, end }) => text.slice(start, end));

test('words are found from their start, whatever their case, quotes, dashes and spaces', () => {
  assert.deepEqual(found('Art starts with an artist, not an ART smart.', 'art'), ['Art', 'art', 'ART']);
  assert.deepEqual(found('A start.', 'art'), []);
  assert.deepEqual(found('A start.', 'art', { anywhere: true }), ['art']);
  assert.deepEqual(found('It\u2019s a long\n   walk.', "it's a long walk"), ['It\u2019s a long\n   walk']);
  assert.deepEqual(found('A well\u2011known \u201cfact\u201d.', 'well-known "fact"'), ['well\u2011known \u201cfact\u201d']);
  assert.deepEqual(found('A hy\u00adphen\u00adated word.', 'hyphenated'), ['hy\u00adphen\u00adated']);
  assert.deepEqual(found('\u00c9cole et \u00e9cole.', '\u00e9cole'), ['\u00c9cole', '\u00e9cole']);
});

test('signs are found as they are typed, and one letter is too short', () => {
  assert.deepEqual(found('Is C++ (or C) faster? a.b axb', 'c++ (or'), ['C++ (or']);
  assert.deepEqual(found('a.b axb', 'a.b'), ['a.b']);
  for (const sign of ['\\d', '[a]', '{2}', 'a|b', '^a', 'a/b', '--', '$1']) assert.deepEqual(found(`x ${sign} y`, sign), [sign], sign);
  assert.equal(findPattern('a'), null);
  assert.equal(findPattern('  '), null);
  assert.equal(findPattern(undefined), null);
});

test('a place is shown with whole words around it', () => {
  assert.deepEqual(around('Only a few words.', 7, 10), { before: 'Only a ', found: 'few', after: ' words.' });
  const text = `${'alpha beta '.repeat(20)}target${' gamma delta'.repeat(20)}`;
  const { before, found: words, after } = around(text, text.indexOf('target'), text.indexOf('target') + 6, { before: 20, after: 20 });
  assert.equal(words, 'target');
  assert.match(before, /^\u2026(alpha|beta) .*beta $/);
  assert.match(after, /^ gamma delta( gamma)?\u2026$/);
});
