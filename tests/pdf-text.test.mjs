import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildVocabIndex } from '../src/shared/text-tools.js';
import {
  collectDocWords,
  findTermsInRuns,
  forgetRecent,
  joinRuns,
  marksInRuns,
  MAX_PDFS,
  pageTextFromItems,
  rememberRecent,
  runAt,
  setRecentPage,
} from '../src/shared/pdf-text.js';

const index = (entries) => buildVocabIndex(entries).phraseIndex;

test('runs join with a line break for null, and runAt finds the run of any offset', () => {
  const { text, starts } = joinRuns(['He gave', ' ', 'up', null, 'today']);
  assert.equal(text, 'He gave up\ntoday');
  assert.deepEqual(starts, [0, 7, 8, 10, 11]);
  assert.equal(runAt(starts, 0), 0);
  assert.equal(runAt(starts, 6), 0);
  assert.equal(runAt(starts, 7), 1);
  assert.equal(runAt(starts, 9), 2);
  assert.equal(runAt(starts, 11), 4);
  assert.equal(runAt(starts, 15), 4);
});

test('a phrase split over several runs is found, with offsets inside each run', () => {
  const runs = ['She finally gave', ' ', 'up on it.'];
  const [match] = findTermsInRuns(runs, index([{ key: 'give up', type: 'phrasal verb' }]));
  assert.deepEqual(match, { key: 'give up', startRun: 0, startOffset: 12, endRun: 2, endOffset: 2 });
});

test('a phrase that wraps onto the next line is found across the line break', () => {
  const runs = ['and then she gave', null, 'up the plan'];
  const [match] = findTermsInRuns(runs, index([{ key: 'give up', type: 'phrasal verb' }]));
  assert.deepEqual(match, { key: 'give up', startRun: 0, startOffset: 13, endRun: 2, endOffset: 2 });
});

test('words in a single run, and words on both sides of a line break', () => {
  const runs = ['running fast', null, 'and ran'];
  const found = findTermsInRuns(runs, index([{ key: 'run', type: 'verb' }]));
  assert.deepEqual(found.map((m) => [m.startRun, runs[m.startRun].slice(m.startOffset, m.endOffset)]), [
    [0, 'running'],
    [2, 'ran'],
  ]);
});

test('page text from PDF.js items keeps line ends and skips marked content', () => {
  const items = [{ str: 'Hello', hasEOL: false }, { str: ' ', hasEOL: false }, { str: 'world', hasEOL: true }, { type: 'beginMarkedContent' }, { str: 'Next', hasEOL: false }];
  assert.equal(pageTextFromItems(items), 'Hello world\nNext');
});

test('saved words in a document are counted with the pages they appear on', () => {
  const pages = ['I run every day. Running helps.', null, 'Nothing here.', 'He ran and gave up.'];
  const words = collectDocWords(pages, index([{ key: 'run', type: 'verb' }, { key: 'give up', type: 'phrasal verb' }, { key: 'absent' }]));
  assert.deepEqual(words, [
    { key: 'run', count: 3, pages: [1, 4] },
    { key: 'give up', count: 1, pages: [4] },
  ]);
});

test('the recent list puts the latest PDF first and keeps what it knew', () => {
  let list = rememberRecent([], { id: 'a', kind: 'url', name: 'a.pdf' }, 1);
  list = setRecentPage(list, 'a', 12);
  list = rememberRecent(list, { id: 'b', kind: 'url', name: 'b.pdf' }, 2);
  list = rememberRecent(list, { id: 'a', kind: 'url', name: 'a.pdf', pages: 40 }, 3);
  assert.deepEqual(list.map((e) => e.id), ['a', 'b']);
  assert.deepEqual(list[0], { id: 'a', kind: 'url', name: 'a.pdf', page: 12, pages: 40, openedAt: 3 });
  assert.deepEqual(forgetRecent(list, 'a').map((e) => e.id), ['b']);
  // The time of a page tells the computers of one account which page is the newest.
  assert.deepEqual(setRecentPage(list, 'a', 20, 5000)[0], { id: 'a', kind: 'url', name: 'a.pdf', page: 20, pageAt: 5000, pages: 40, openedAt: 3 });
});

test('a full list never drops a PDF by itself: a new one does not fit, a kept one still moves to the top', () => {
  let list = [];
  for (let i = 0; i < MAX_PDFS; i++) list = rememberRecent(list, { id: `pdf${i}`, kind: i % 2 ? 'local' : 'url' }, i);
  assert.equal(list.length, MAX_PDFS);
  assert.equal(rememberRecent(list, { id: 'new', kind: 'url' }, 100), null);
  list = rememberRecent(list, { id: 'pdf0', kind: 'url' }, 101);
  assert.equal(list.length, MAX_PDFS);
  assert.equal(list[0].id, 'pdf0');
});

test('level marks skip saved words and map back to the runs', () => {
  const runs = ['an aberration', null, 'and an anomaly'];
  const fakeLevels = (text) => [...text.matchAll(/aberration|anomaly/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, level: 'C2' }));
  const { saved, levels } = marksInRuns(runs, index([{ key: 'anomaly' }]), fakeLevels);
  assert.deepEqual(saved.map((m) => [m.key, m.startRun, m.startOffset]), [['anomaly', 2, 7]]);
  assert.deepEqual(levels, [{ level: 'C2', startRun: 0, startOffset: 3, endRun: 0, endOffset: 13 }]);
});
