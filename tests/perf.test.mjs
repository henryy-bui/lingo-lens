import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installChromeMock, createFakeSheets } from './fake-google.mjs';
import '../src/shared/common.js';
import '../src/shared/cefr-data.js';
import '../src/shared/levels.js';
import { buildQueue, countToday } from '../src/shared/srs.js';
import { activeDays, forecast, streaks, topSources, wordsByLevel, wordsPerWeek } from '../src/shared/progress.js';

/*
 * LingoLens with 10,000 saved words. The budgets are several times what a normal computer needs,
 * so these tests do not fail on a slow machine, but they do catch code that has become slow
 * (for example a scan of every word inside a loop over every word).
 */
installChromeMock();
const { buildEntries, resolveColumns, connectSheet, syncOutbox, saveEntry } = await import('../src/lib/vocabulary.js');
const { buildTermIndex, findKnownTerms } = globalThis.LV;
const { levelMarks, levelOf } = globalThis.LVLevels;

const WORDS = 10000;
const TODAY = '2026-12-02';
const pad = (n) => String(n).padStart(2, '0');

/** A sheet like a keen learner's: words and phrases, several examples and sources, review progress. */
function bigSheet() {
  const listed = String(globalThis.LV_CEFR_LIST).split('|').map((item) => item.split(':')).filter(([word]) => word);
  const types = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb' };
  const rows = [['Word', 'IPA', 'Meaning', 'Type', 'Example', 'Source', 'Date Added', 'Status', 'Due', 'Interval', 'Ease']];
  const seen = new Set();
  for (let i = 0; rows.length <= WORDS; i++) {
    const [first, pos] = listed[i % listed.length];
    const word = i < listed.length ? first : `${first} ${listed[(i * 7) % listed.length][0]}`;
    if (seen.has(word)) continue;
    seen.add(word);
    const examples = Array.from({ length: 1 + (i % 4) }, (_, k) => `Example ${k} uses the word ${word} in a sentence with a few more words around it.`);
    const sources = Array.from({ length: 1 + (i % 3) }, (_, k) => `https://www.youtube.com/watch?v=video${i}x${k}&t=${k * 30}s`);
    const reviewed = i % 3 !== 0;
    rows.push([
      word,
      '/ˈwɜːd/',
      `the meaning of ${word}`,
      types[pos] || '',
      examples.join('\n'),
      sources.join('\n'),
      `2026-${pad(1 + (i % 11))}-${pad(1 + (i % 27))}`,
      reviewed ? (i % 10 === 0 ? 'Known' : 'Learning') : '',
      reviewed ? `2026-12-${pad(1 + (i % 28))}` : '',
      reviewed ? String(i % 30) : '',
      reviewed ? '2.5' : '',
    ]);
  }
  return rows;
}

const rows = bigSheet();
const entries = buildEntries(rows.slice(1), resolveColumns(rows[0]));

/** The fastest of a few runs, in milliseconds, so one pause of the computer does not count. */
function fastest(fn, runs = 3) {
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    fn();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

function within(t, label, ms, budget) {
  t.diagnostic(`${label}: ${ms.toFixed(1)} ms (budget ${budget} ms)`);
  assert.ok(ms < budget, `${label} took ${ms.toFixed(1)} ms, more than ${budget} ms`);
}

test(`reading ${WORDS} words from the sheet and building the word index stay quick`, (t) => {
  assert.equal(entries.length, WORDS);
  within(t, 'reading the rows', fastest(() => buildEntries(rows.slice(1), resolveColumns(rows[0]))), 400);
  // Each run gets new types, so every run builds the forms from scratch.
  let round = 0;
  const fresh = (n) => entries.map((entry) => ({ ...entry, type: n % 2 ? entry.type : entry.type || 'noun' }));
  within(t, 'building the index', fastest(() => buildTermIndex(fresh(round++))), 400);
});

test('the word forms are reused while the words stay the same, and built again when they change', () => {
  const first = buildTermIndex(entries);
  // A review answer: the same words, with new review fields.
  const answered = entries.map((entry, i) => (i === 3 ? { ...entry, status: 'known' } : entry));
  const again = buildTermIndex(answered);
  assert.equal(again.phraseIndex, first.phraseIndex, 'the forms are shared');
  assert.equal(again.byKey.get(entries[3].key).status, 'known', 'the words themselves are the new ones');

  const retyped = entries.map((entry, i) => (i === 3 ? { ...entry, type: entry.type === 'noun' ? 'verb' : 'noun' } : entry));
  assert.notEqual(buildTermIndex(retyped).phraseIndex, first.phraseIndex, 'a new type gives new forms');
  const added = [...entries, { key: 'zyzzyva', word: 'zyzzyva', type: 'noun' }];
  const withNew = buildTermIndex(added);
  assert.notEqual(withNew.phraseIndex, first.phraseIndex, 'a new word gives new forms');
  assert.ok(findKnownTerms('Two zyzzyvas.', withNew.phraseIndex).some((m) => m.key === 'zyzzyva'), 'its forms are found');

  // Short lists, such as the one word on a review card, never replace the forms of the long list.
  buildTermIndex([{ key: 'run', type: 'verb' }]);
  assert.equal(buildTermIndex(added).phraseIndex, withNew.phraseIndex);
});

test('finding saved words and harder words in a long page stays quick', (t) => {
  const { phraseIndex } = buildTermIndex(entries);
  const paragraph =
    'In this lecture we will remember the most profound ideas about learning, and take into account your Goals. ' +
    'Scientists still apply some scrutiny to the most Profound claims, but most agree that reading widely is indispensable. ';
  const page = paragraph.repeat(1000); // about 230 KB
  within(t, 'saved words in one long text', fastest(() => findKnownTerms(page, phraseIndex)), 250);
  within(t, 'saved words in 1,000 paragraphs', fastest(() => { for (let i = 0; i < 1000; i++) findKnownTerms(paragraph, phraseIndex); }), 250);
  within(t, 'harder words in one long text', fastest(() => levelMarks(page, 'B2')), 250);
  const titles = 'Profound Scrutiny Abandon Meticulous Indispensable Resilient '.repeat(4000);
  within(t, 'harder words in a long text of capitalised words', fastest(() => levelMarks(titles, 'B1')), 400);
});

test('the review queue and the progress page stay quick', (t) => {
  within(t, 'the review queue', fastest(() => buildQueue(entries, { today: TODAY, newLimit: 15 })), 100);
  within(t, 'the toolbar count', fastest(() => countToday(entries, { today: TODAY, newLimit: 15 })), 100);
  const history = {};
  for (let d = 1; d <= 28; d++) history[`2026-11-${pad(d)}`] = { reviewed: d % 4, fresh: d % 2 };
  within(
    t,
    'the progress page',
    fastest(() => {
      streaks(activeDays(entries, history), TODAY);
      wordsPerWeek(entries, TODAY);
      forecast(entries, TODAY);
      wordsByLevel(entries, levelOf);
      topSources(entries);
    }),
    400
  );
});

test('words saved while offline are sent with one read of a long sheet', async (t) => {
  installChromeMock();
  const fake = createFakeSheets({ tabs: { Vocab: rows.map((row) => row.slice()) } });
  globalThis.fetch = fake.fetch;
  await connectSheet(`https://docs.google.com/spreadsheets/d/${fake.id}/edit`);
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  for (let i = 0; i < 20; i++) await saveEntry({ word: `offline word ${i}`, meaning: 'a test', example: `Saved while offline, number ${i}.`, source: 'https://example.com' });
  globalThis.fetch = fake.fetch;
  fake.calls.length = 0;
  const started = performance.now();
  const result = await syncOutbox();
  const ms = performance.now() - started;
  assert.deepEqual(result, { sent: 20, left: 0, failed: null });
  assert.equal(fake.calls.filter((call) => call.method === 'GET').length, 1);
  within(t, 'sending 20 waiting words', ms, 3000);
});
