import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/shared/srs.js';
import { activeDays, addToHistory, retention, forecast, goalLine, goalStatus, nextReminderAt, reminderMessage, pruneHistory, reviewsPerDay, sourceLabel, statusCounts, streaks, topSources, weekStart, wordsByLevel, wordsPerWeek } from '../src/shared/progress.js';

const TODAY = '2026-12-02'; // a Wednesday

test('the streak counts days in a row up to today, or up to yesterday before practising today', () => {
  const days = new Set(['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01']);
  assert.deepEqual(streaks(days, TODAY), { current: 2, best: 3, practisedToday: false });
  days.add(TODAY);
  assert.deepEqual(streaks(days, TODAY), { current: 3, best: 3, practisedToday: true });
  assert.deepEqual(streaks(new Set(['2026-11-29']), TODAY), { current: 0, best: 1, practisedToday: false });
  assert.deepEqual(streaks(new Set(), TODAY), { current: 0, best: 0, practisedToday: false });
});

test('practice days come from reviews and from saved words', () => {
  const days = activeDays([{ key: 'a', added: '2026/11/30' }, { key: 'b', added: '' }], { '2026-12-01': { reviewed: 4 }, '2026-11-29': { reviewed: 0 } });
  assert.deepEqual([...days].sort(), ['2026-11-30', '2026-12-01']);
});

test('the review history adds counts per day and keeps about 400 days', () => {
  let history = addToHistory({}, TODAY, { reviewed: 1, fresh: 1 });
  history = addToHistory(history, TODAY, { reviewed: 1 });
  history = addToHistory(history, TODAY, { reviewed: -5 });
  assert.deepEqual(history, { [TODAY]: { reviewed: 0, fresh: 1 } });
  const pruned = pruneHistory({ '2025-10-01': { reviewed: 1 }, '2025-11-15': { reviewed: 2 }, [TODAY]: { reviewed: 3 } }, TODAY);
  assert.deepEqual(Object.keys(pruned), ['2025-11-15', TODAY]);
});

test('weeks start on Monday and words are counted per week', () => {
  assert.equal(weekStart(TODAY), '2026-11-30');
  assert.equal(weekStart('2026-11-29'), '2026-11-23'); // Sunday
  const weeks = wordsPerWeek([{ added: '2026-12-01' }, { added: '2026-11-30' }, { added: '2026-11-24' }, { added: '2020-01-01' }, {}], TODAY, 3);
  assert.deepEqual(weeks, [
    { week: '2026-11-16', count: 0 },
    { week: '2026-11-23', count: 1 },
    { week: '2026-11-30', count: 2 },
  ]);
});

test('reviews per day fill the days without reviews with zero', () => {
  const days = reviewsPerDay({ [TODAY]: { reviewed: 5, fresh: 2 }, '2026-11-30': { reviewed: 1 } }, TODAY, 3);
  assert.deepEqual(days, [
    { day: '2026-11-30', reviewed: 1, fresh: 0 },
    { day: '2026-12-01', reviewed: 0, fresh: 0 },
    { day: TODAY, reviewed: 5, fresh: 2 },
  ]);
});

test('the forecast puts overdue words on today and leaves out new and known words', () => {
  const entries = [
    { key: 'a', status: 'learning', due: '2026-11-20' },
    { key: 'b', status: 'learning', due: TODAY },
    { key: 'c', status: 'learning', due: '2026-12-04' },
    { key: 'd', status: 'learning', due: '2026-12-30' },
    { key: 'e', status: '' },
    { key: 'f', status: 'known', due: TODAY },
  ];
  const rows = forecast(entries, TODAY, 3);
  assert.deepEqual(rows, [
    { day: TODAY, count: 2 },
    { day: '2026-12-03', count: 0 },
    { day: '2026-12-04', count: 1 },
  ]);
  assert.deepEqual(statusCounts(entries), { total: 6, fresh: 1, learning: 4, known: 1 });
});

test('words are grouped by CEFR level, with phrases and unlisted words as other', () => {
  const levels = { run: 'A1', abandon: 'B2', scrutiny: 'C1' };
  const counts = wordsByLevel([{ key: 'run' }, { key: 'abandon' }, { key: 'scrutiny' }, { key: 'take into account' }, { key: 'zyzzyva' }], (w) => levels[w] || '');
  assert.deepEqual(counts, { A1: 1, A2: 0, B1: 0, B2: 1, C1: 1, C2: 0, other: 2 });
});

test('sources are named by site, with YouTube, Udemy and PDFs grouped by name', () => {
  assert.equal(sourceLabel('https://www.youtube.com/watch?v=abc&t=30s'), 'YouTube');
  assert.equal(sourceLabel('https://youtu.be/abc'), 'YouTube');
  assert.equal(sourceLabel('https://business.udemy.com/course/x/learn/lecture/1?start=60'), 'Udemy');
  assert.equal(sourceLabel('https://www.coursera.org/learn/learning-how-to-learn/lecture/abc/intro?t=60'), 'Coursera');
  assert.equal(sourceLabel('Pasted text: An email from Anna'), 'Pasted text');
  assert.equal(sourceLabel('The Quiet Garden (EPUB), Chapter One'), 'The Quiet Garden');
  assert.equal(sourceLabel('https://arxiv.org/files/Deep%20Learning.pdf#page=3'), 'Deep Learning.pdf');
  assert.equal(sourceLabel('notes.pdf (local file), page 2'), 'notes.pdf');
  assert.equal(sourceLabel('https://www.bbc.co.uk/news/article#:~:text=word'), 'bbc.co.uk');
  assert.equal(sourceLabel('not a link'), '');

  const top = topSources([
    { sources: ['https://www.youtube.com/watch?v=1', 'https://www.youtube.com/watch?v=2'] },
    { sources: ['https://www.youtube.com/watch?v=3'] },
    { sources: ['https://example.com/a'] },
    { sources: [] },
  ]);
  assert.deepEqual(top, [
    { label: 'YouTube', count: 2 },
    { label: 'example.com', count: 1 },
  ]);
});

test('practice that does not change the schedule counts for the streak and is kept in the history', () => {
  let history = addToHistory({}, TODAY, { practised: 2 });
  assert.deepEqual(history[TODAY], { reviewed: 0, fresh: 0, practised: 2 });
  history = addToHistory(history, TODAY, { reviewed: 1 });
  assert.deepEqual(history[TODAY], { reviewed: 1, fresh: 0, practised: 2 });
  assert.deepEqual(addToHistory({}, TODAY, { reviewed: 1 })[TODAY], { reviewed: 1, fresh: 0 }, 'days without practice keep their old shape');
  assert.ok(activeDays([], { [TODAY]: { reviewed: 0, fresh: 0, practised: 1 } }).has(TODAY));
});

test('the daily goal counts review answers and practice, and can be switched off', () => {
  assert.deepEqual(goalStatus({ reviewed: 12, practised: 3 }, 20), { done: 15, goal: 20, reached: false, left: 5 });
  assert.deepEqual(goalStatus({ reviewed: 20 }, '20'), { done: 20, goal: 20, reached: true, left: 0 });
  assert.deepEqual(goalStatus(null, 20), { done: 0, goal: 20, reached: false, left: 20 });
  assert.equal(goalStatus({ reviewed: 50 }, 0).reached, false, 'no goal is never reached');
  assert.equal(goalLine({ current: 3 }, goalStatus({ reviewed: 5 }, 20)), 'Day streak: 3 days. Today: 5 of 20 answers.');
  assert.equal(goalLine({ current: 1 }, goalStatus({ reviewed: 25 }, 20)), 'Day streak: 1 day. Daily goal reached: 25 of 20 answers.');
  assert.equal(goalLine({ current: 0 }, goalStatus(null, 0)), '', 'nothing to say without a streak and a goal');
});

test('the reminder rings at the chosen time today, or tomorrow when that has passed', () => {
  const morning = new Date(2026, 11, 8, 8, 30);
  assert.equal(nextReminderAt('20:00', morning), new Date(2026, 11, 8, 20, 0).getTime());
  assert.equal(nextReminderAt('07:00', morning), new Date(2026, 11, 9, 7, 0).getTime());
  assert.equal(nextReminderAt('08:30', morning), new Date(2026, 11, 9, 8, 30).getTime(), 'the same minute waits for tomorrow');
  for (const off of ['', null, undefined, 'soon', '25:00', '10:75']) assert.equal(nextReminderAt(off, morning), null);
});

test('the reminder says what is waiting, and says nothing when the learner is caught up', () => {
  assert.equal(reminderMessage({ due: 5, fresh: 3 }, 4), '8 words are waiting for you today: 5 to review and 3 new. Keep your 4 day streak going.');
  assert.equal(reminderMessage({ due: 1, fresh: 0 }, 0), '1 word is waiting for you today: 1 to review.');
  assert.equal(reminderMessage({ due: 0, fresh: 0 }, 9), '');
});

test('the share of learned words that was remembered, over the last 30 days', () => {
  let history = {};
  for (let i = 0; i < 8; i++) history = addToHistory(history, TODAY, { reviewed: 1, tested: 1 });
  history = addToHistory(history, TODAY, { reviewed: 1, tested: 1, forgot: 1 });
  assert.deepEqual(history[TODAY], { reviewed: 9, fresh: 0, tested: 9, forgot: 1 });
  assert.deepEqual(retention(history, TODAY), { tested: 9, forgot: 1, remembered: 8, rate: null }, 'too few answers to say');

  history = addToHistory(history, addDays(TODAY, -29), { reviewed: 11, tested: 11, forgot: 3 });
  history = addToHistory(history, addDays(TODAY, -30), { reviewed: 50, tested: 50, forgot: 50 });
  assert.deepEqual(retention(history, TODAY), { tested: 20, forgot: 4, remembered: 16, rate: 80 }, 'the day 30 days ago is left out');

  history = addToHistory(history, TODAY, { reviewed: -1, tested: -1, forgot: -1 });
  assert.deepEqual(history[TODAY], { reviewed: 8, fresh: 0, tested: 8 }, 'an undo takes the answer back');
  assert.deepEqual(retention({}, TODAY), { tested: 0, forgot: 0, remembered: 0, rate: null });
});
