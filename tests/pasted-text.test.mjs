import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TEXTS, MAX_TEXT_CHARS, addText, bookSource, cleanLink, cleanText, countWords, makeText, markParts, paragraphsOf, removeText, sourceOf, titleOf } from '../src/shared/pasted-text.js';

test('pasted text is tidied and cut into paragraphs', () => {
  assert.equal(cleanText('  One\r\ntwo \t\n\n\n\nthree four  '), 'One\ntwo\n\nthree four');
  assert.equal(cleanText('x'.repeat(MAX_TEXT_CHARS + 50)).length, MAX_TEXT_CHARS);
  assert.deepEqual(paragraphsOf('A first line\nthat was wrapped.\n\nA second  paragraph.'), ['A first line that was wrapped.', 'A second paragraph.'], 'empty lines separate paragraphs');
  assert.deepEqual(paragraphsOf('Copied from a page.\nEach line is a paragraph.\n'), ['Copied from a page.', 'Each line is a paragraph.']);
  assert.deepEqual(paragraphsOf('  \n '), []);
  assert.equal(countWords("It's a well-known fact: 3 people don't agree."), 8);
});

test('a text gets a title, a link and a place in the list', () => {
  assert.equal(titleOf('Short text.'), 'Short text');
  assert.equal(titleOf('One two three four five six seven eight nine ten.'), 'One two three four five six seven eight...');
  assert.equal(titleOf('Any text', '  My   title '), 'My title');
  assert.equal(titleOf(''), 'Untitled text');
  assert.equal(cleanLink(' https://example.com/a?b=1 '), 'https://example.com/a?b=1');
  assert.equal(cleanLink('javascript:alert(1)'), '');
  assert.equal(cleanLink('example.com'), '');

  assert.equal(makeText({ text: '   ' }), null);
  const first = makeText({ text: 'Hello world.\nSecond line.', link: 'https://example.com', at: '2026-12-08T10:00:00.000Z' });
  assert.deepEqual({ ...first, id: '' }, { id: '', title: 'Hello world', link: 'https://example.com', text: 'Hello world.\nSecond line.', words: 4, at: '2026-12-08T10:00:00.000Z' });
  assert.match(first.id, /^t[a-z0-9]+$/);

  let list = addText([], first);
  const again = makeText({ text: 'Hello world.\nSecond line.', title: 'Renamed', at: '2026-12-08T11:00:00.000Z' });
  list = addText(list, again);
  assert.deepEqual(list.map((t) => t.title), ['Renamed'], 'the same text pasted again replaces its older copy');
  for (let i = 0; i < MAX_TEXTS + 3; i++) list = addText(list, makeText({ text: `Text number ${i}`, at: `2026-12-08T12:${String(i).padStart(2, '0')}:00.000Z` }));
  assert.equal(list.length, MAX_TEXTS);
  assert.equal(list[0].text, `Text number ${MAX_TEXTS + 2}`, 'the newest first');
  assert.equal(removeText(list, list[0].id).length, MAX_TEXTS - 1);

  assert.equal(sourceOf(first, 'Hello world.', (link, example) => `${link}#${example.length}`), 'https://example.com#12');
  assert.equal(sourceOf(again), 'Pasted text: Renamed');
  assert.equal(bookSource(' The  Quiet Garden ', 'Chapter One'), 'The Quiet Garden (EPUB), Chapter One');
  assert.equal(bookSource('', ''), 'Untitled book (EPUB)');
});

test('saved words and harder words are marked in a paragraph, saved words first', () => {
  const text = 'We take into account the profound results.';
  const known = [{ start: 3, end: 20, key: 'take into account' }];
  const levels = [{ start: 8, end: 12, level: 'B2' }, { start: 25, end: 33, level: 'C1' }];
  assert.deepEqual(markParts(text, known, levels), [
    { text: 'We ' },
    { text: 'take into account', key: 'take into account' },
    { text: ' the ' },
    { text: 'profound', level: 'C1' },
    { text: ' results.' },
  ]);
  assert.equal(markParts(text, known, levels).map((part) => part.text).join(''), text, 'nothing is lost or repeated');
  assert.deepEqual(markParts('Plain.'), [{ text: 'Plain.' }]);
  assert.deepEqual(markParts('ab', [{ start: 0, end: 9, key: 'x' }]), [{ text: 'ab' }], 'a mark past the end is ignored');
});
