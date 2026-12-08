import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lapsesText, PAGE_SIZE, dueText, listWords, matchesQuery, matchesStatus, pageButtons, pageOf, pageWith, statusOf } from '../src/shared/words-list.js';

const TODAY = '2026-12-08';
const word = (key, extra = {}) => ({ key, word: key, meaning: '', type: '', examplesText: [], status: '', due: '', row: 2, added: '2026-11-01', ...extra });
const WORDS = [
  word('run', { meaning: 'to move fast', type: 'verb', row: 2, added: '2026-11-01', status: 'learning', due: '2026-12-01' }),
  word('give up', { meaning: 'từ bỏ', type: 'phrasal verb', row: 3, added: '2026-11-20', examplesText: ['Never give up on your dreams.'] }),
  word('Profound', { key: 'profound', meaning: 'very deep', row: 4, added: '2026-11-20', status: 'known', due: '2027-03-01' }),
  word('context', { meaning: 'the words around a word', row: 5, added: '2026-12-02', status: 'learning', due: '2026-12-20' }),
];
const levelOf = (w) => ({ run: 'A1', profound: 'C1', context: 'B1' })[w] || '';
const keys = (filters) => listWords(WORDS, filters, { levelOf, today: TODAY }).map((e) => e.key);

test('a word is new, learning or known, and due when its review date has come', () => {
  assert.deepEqual(WORDS.map(statusOf), ['learning', 'new', 'known', 'learning']);
  assert.ok(matchesStatus(WORDS[0], 'due', TODAY));
  assert.ok(!matchesStatus(WORDS[3], 'due', TODAY));
  assert.ok(!matchesStatus(WORDS[2], 'due', TODAY), 'a known word is not in the daily reviews');
  assert.ok(matchesStatus(WORDS[1], 'all', TODAY));
});

test('the search looks in the word, the meaning, the type and the examples, without accents or capitals', () => {
  assert.ok(matchesQuery(WORDS[1], 'tu bo'));
  assert.ok(matchesQuery(WORDS[1], 'DREAMS never'), 'every word typed must be found, in any order');
  assert.ok(matchesQuery(WORDS[1], 'phrasal'));
  assert.ok(!matchesQuery(WORDS[1], 'give down'));
  assert.ok(matchesQuery(WORDS[2], 'PROF'));
  assert.ok(matchesQuery(WORDS[0], '   '), 'an empty search matches everything');
});

test('the list is filtered by status and level, and sorted', () => {
  assert.deepEqual(keys({}), ['context', 'profound', 'give up', 'run'], 'newest first, and the later row first on the same day');
  assert.deepEqual(keys({ sort: 'oldest' }), ['run', 'give up', 'profound', 'context']);
  assert.deepEqual(keys({ sort: 'az' }), ['context', 'give up', 'profound', 'run']);
  assert.deepEqual(keys({ sort: 'due' }), ['run', 'context', 'give up', 'profound'], 'words in the reviews first, then new words, then known words');
  assert.deepEqual(keys({ status: 'learning' }), ['context', 'run']);
  assert.deepEqual(keys({ status: 'due' }), ['run']);
  assert.deepEqual(keys({ status: 'new' }), ['give up']);
  assert.deepEqual(keys({ status: 'known' }), ['profound']);
  assert.deepEqual(keys({ level: 'C1' }), ['profound']);
  assert.deepEqual(keys({ level: 'other' }), ['give up'], 'phrases have no level');
  assert.deepEqual(keys({ query: 'word', status: 'learning' }), ['context']);
  assert.deepEqual(listWords(null, {}), []);
});

test('the next review is described in plain words', () => {
  assert.equal(dueText(WORDS[0], TODAY), 'Due today');
  assert.equal(dueText(WORDS[3], TODAY), 'Due in 12 days');
  assert.equal(dueText(word('x', { status: 'learning', due: '2026-12-09' }), TODAY), 'Due tomorrow');
  assert.equal(dueText(WORDS[1], TODAY), '', 'a new word has no review date');
  assert.equal(dueText(WORDS[2], TODAY), 'Next check on 2027-03-01');
  assert.equal(dueText(word('y', { status: 'known' }), TODAY), '');
});

test('the list is shown one page at a time, and a page that is gone becomes the last one', () => {
  const many = Array.from({ length: 120 }, (_, i) => word(`w${i}`));
  assert.equal(PAGE_SIZE, 50);
  assert.deepEqual({ ...pageOf(many, 1), items: pageOf(many, 1).items.length }, { items: 50, page: 1, pages: 3, from: 1, to: 50 });
  assert.deepEqual({ ...pageOf(many, 3), items: pageOf(many, 3).items.map((e) => e.key).slice(0, 2) }, { items: ['w100', 'w101'], page: 3, pages: 3, from: 101, to: 120 });
  assert.equal(pageOf(many, 9).page, 3);
  assert.equal(pageOf(many, 0).page, 1);
  assert.equal(pageOf(many, 'x').page, 1);
  assert.deepEqual(pageOf([], 2), { items: [], page: 1, pages: 1, from: 0, to: 0 });
  assert.equal(pageWith(many, 'w0'), 1);
  assert.equal(pageWith(many, 'w50'), 2);
  assert.equal(pageWith(many, 'w119'), 3);
  assert.equal(pageWith(many, 'gone'), 0);
});

test('the page buttons keep the first, the last and the pages around the current one', () => {
  assert.deepEqual(pageButtons(1, 1), [1]);
  assert.deepEqual(pageButtons(2, 3), [1, 2, 3]);
  assert.deepEqual(pageButtons(1, 20), [1, 2, null, 20]);
  assert.deepEqual(pageButtons(6, 20), [1, null, 5, 6, 7, null, 20]);
  assert.deepEqual(pageButtons(4, 20), [1, 2, 3, 4, 5, null, 20], 'one missing page is shown instead of dots');
  assert.deepEqual(pageButtons(17, 20), [1, null, 16, 17, 18, 19, 20]);
  assert.deepEqual(pageButtons(20, 20), [1, null, 19, 20]);
});

test('words that keep being forgotten can be listed and sorted', () => {
  const words = [
    { key: 'a', word: 'a', status: 'learning', due: '2026-12-20', interval: 3, lapses: 4, row: 2 },
    { key: 'b', word: 'b', status: 'learning', due: '2026-12-20', interval: 3, lapses: 1, row: 3 },
    { key: 'c', word: 'c', status: 'learning', due: '2026-12-20', interval: 3, lapses: 7, row: 4 },
    { key: 'd', word: 'd', status: 'known', due: '2027-01-01', lapses: 6, row: 5 },
    { key: 'e', word: 'e', status: '', due: '', row: 6 },
  ];
  assert.deepEqual(listWords(words, { status: 'hard', sort: 'az' }).map((w) => w.key), ['a', 'c']);
  assert.deepEqual(listWords(words, { sort: 'lapses' }).map((w) => w.key), ['c', 'd', 'a', 'b', 'e']);
  assert.deepEqual([words[4], words[1], words[2]].map(lapsesText), ['', 'Forgotten once', 'Forgotten 7 times']);
});
