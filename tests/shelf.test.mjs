import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeShelf, linkIn, nextToRead, pdfStatus } from '../src/shared/shelf.js';

const ITEMS = [
  { kind: 'EPUB', title: 'Đắc nhân tâm', by: 'Dale Carnegie', status: 'finished', progress: 1, at: 4 },
  { kind: 'PDF', title: 'Clean Code', by: 'example.com', status: 'new', progress: 0.01, at: 3 },
  { kind: 'EPUB', title: 'The Quiet Garden', by: 'Ada Reader', status: 'reading', progress: 0.2, at: 1 },
  { kind: 'PDF', title: 'Garden Tools', by: '', status: 'reading', progress: 0.7, at: 2 },
];
const titles = (options) => arrangeShelf(ITEMS, options).map((item) => item.title);

test('the shelf shows everything, the one read last first', () => {
  assert.deepEqual(titles(), ['Đắc nhân tâm', 'Clean Code', 'Garden Tools', 'The Quiet Garden']);
  assert.deepEqual(titles({ sort: 'unknown' }), titles());
});

test('the search finds words of the title and the author in any order, without accents or capitals', () => {
  assert.deepEqual(titles({ query: ' garden QUIET ' }), ['The Quiet Garden']);
  assert.deepEqual(titles({ query: 'dac nhan' }), ['Đắc nhân tâm']);
  assert.deepEqual(titles({ query: 'ada' }), ['The Quiet Garden']);
  assert.deepEqual(titles({ query: 'zebra' }), []);
});

test('the type filter works together with the search', () => {
  assert.deepEqual(titles({ kind: 'PDF' }), ['Clean Code', 'Garden Tools']);
  assert.deepEqual(titles({ kind: 'PDF', query: 'garden' }), ['Garden Tools']);
});

test('the shelf is sorted by reading status and by progress, and does not change the list it is given', () => {
  const before = ITEMS.map((item) => item.title);
  assert.deepEqual(titles({ sort: 'status' }), ['Garden Tools', 'The Quiet Garden', 'Clean Code', 'Đắc nhân tâm']);
  assert.deepEqual(titles({ sort: 'most' }), ['Đắc nhân tâm', 'Garden Tools', 'The Quiet Garden', 'Clean Code']);
  assert.deepEqual(titles({ sort: 'least' }), ['Clean Code', 'The Quiet Garden', 'Garden Tools', 'Đắc nhân tâm']);
  assert.deepEqual(ITEMS.map((item) => item.title), before);
});

test('the status of a PDF comes from its page', () => {
  assert.equal(pdfStatus(1, 12), 'new');
  assert.equal(pdfStatus(5, 12), 'reading');
  assert.equal(pdfStatus(12, 12), 'finished');
  assert.equal(pdfStatus(1, 1), 'finished');
  assert.equal(pdfStatus(1, undefined), 'new');
});

test('a link is told from a search', () => {
  assert.equal(linkIn(' https://example.com/a.pdf?x=1 '), 'https://example.com/a.pdf?x=1');
  assert.equal(linkIn('file:///home/me/a.pdf'), 'file:///home/me/a.pdf');
  assert.equal(linkIn('example.com/a.pdf'), 'https://example.com/a.pdf');
  for (const text of ['', 'garden', 'example.com', 'and/or', 'https://', 'Node.js in action', 'javascript:alert(1)']) assert.equal(linkIn(text), '', text);
});

test('a pasted text comes last by status and by progress, either way', () => {
  const items = [{ kind: 'TEXT', title: 'Email', at: 9 }, ...ITEMS];
  for (const sort of ['status', 'most', 'least']) assert.equal(arrangeShelf(items, { sort }).at(-1).title, 'Email', sort);
  assert.equal(arrangeShelf(items)[0].title, 'Email');
});

test('the one to go on with was opened last and is not finished or a text', () => {
  assert.equal(nextToRead([{ kind: 'TEXT', title: 'Email', at: 9 }, ...ITEMS]).title, 'Clean Code');
  assert.equal(nextToRead([ITEMS[2]]), null, 'a single book is already in view');
  assert.equal(nextToRead([ITEMS[0], ITEMS[0]]), null);
});
