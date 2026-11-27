import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  buildQueue,
  countToday,
  describeInterval,
  isDue,
  isNew,
  normalizeDate,
  normalizeEase,
  normalizeInterval,
  normalizeStatus,
  previewIntervals,
  schedule,
} from '../src/shared/srs.js';

const TODAY = '2026-11-27';
const fresh = (extra = {}) => ({ key: 'word', status: '', due: '', interval: null, ease: null, row: 2, ...extra });

test('dates move across month and year ends', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('a new word answered Good comes back in two days, Again keeps it for today', () => {
  assert.deepEqual(schedule(fresh(), 'good', TODAY), { status: 'learning', due: '2026-11-29', interval: 2, ease: 2.5 });
  assert.equal(schedule(fresh(), 'hard', TODAY).interval, 1);
  assert.deepEqual(schedule(fresh(), 'again', TODAY), { status: 'learning', due: TODAY, interval: 0, ease: 2.3 });
  assert.equal(schedule(fresh(), 'easy', TODAY).interval, 4);
});

test('intervals grow with Good answers and shrink the ease after Again', () => {
  let entry = fresh();
  const intervals = [];
  for (let i = 0; i < 5; i++) {
    entry = { ...entry, ...schedule(entry, 'good', TODAY) };
    intervals.push(entry.interval);
  }
  assert.deepEqual(intervals, [2, 5, 13, 33, 83]);

  const lapsed = { ...entry, ...schedule(entry, 'again', TODAY) };
  assert.equal(lapsed.interval, 0);
  assert.equal(lapsed.ease, 2.3);
  assert.equal(lapsed.due, TODAY);
});

test('Hard, Good and Easy always give increasing intervals', () => {
  for (const interval of [0, 1, 2, 3, 10, 100]) {
    for (const ease of [1.3, 2.5, 3.5]) {
      const p = previewIntervals(fresh({ status: 'learning', due: TODAY, interval, ease }));
      assert.ok(p.again < p.hard && p.hard < p.good && p.good < p.easy, `interval ${interval}, ease ${ease}: ${JSON.stringify(p)}`);
    }
  }
});

test('intervals and ease stay within their limits', () => {
  const long = schedule(fresh({ status: 'learning', interval: 300, ease: 3.5 }), 'easy', TODAY);
  assert.equal(long.interval, 365);
  assert.equal(long.ease, 3.5);
  const hard = schedule(fresh({ status: 'learning', interval: 5, ease: 1.3 }), 'again', TODAY);
  assert.equal(hard.ease, 1.3);
  assert.throws(() => schedule(fresh(), 'maybe', TODAY));
});

test('values typed into the sheet by hand are understood', () => {
  assert.equal(normalizeStatus('Known'), 'known');
  assert.equal(normalizeStatus(' learning '), 'learning');
  assert.equal(normalizeStatus('đã thuộc'), 'known');
  assert.equal(normalizeStatus('whatever'), '');
  assert.equal(normalizeDate('2026/1/5'), '2026-01-05');
  assert.equal(normalizeDate('tomorrow'), '');
  assert.equal(normalizeEase('2,3'), 2.3);
  assert.equal(normalizeEase('9'), 3.5);
  assert.equal(normalizeEase(''), null);
  assert.equal(normalizeInterval('12'), 12);
  assert.equal(normalizeInterval('-3'), null);
});

test('due, new and known words', () => {
  assert.ok(isNew(fresh()));
  assert.ok(!isDue(fresh(), TODAY), 'new words are not "due", they are offered separately');
  assert.ok(isDue(fresh({ status: 'learning', due: TODAY }), TODAY));
  assert.ok(isDue(fresh({ status: 'learning', due: '2026-11-01' }), TODAY));
  assert.ok(!isDue(fresh({ status: 'learning', due: '2026-11-28' }), TODAY));
  assert.ok(!isDue(fresh({ status: 'known', due: '2026-11-01' }), TODAY));
  assert.ok(isDue(fresh({ status: 'learning', due: '' }), TODAY), 'learning without a date counts as due');
});

test("today's queue puts the oldest due words first and respects the new word limit", () => {
  const entries = [
    fresh({ key: 'n1', row: 2 }),
    fresh({ key: 'late', row: 3, status: 'learning', due: '2026-11-20', interval: 3, ease: 2.5 }),
    fresh({ key: 'n2', row: 4 }),
    fresh({ key: 'known', row: 5, status: 'known' }),
    fresh({ key: 'today', row: 6, status: 'learning', due: TODAY, interval: 1, ease: 2.5 }),
    fresh({ key: 'later', row: 7, status: 'learning', due: '2026-12-10', interval: 9, ease: 2.5 }),
    fresh({ key: 'n3', row: 8 }),
  ];
  const { due, fresh: newWords } = buildQueue(entries, { today: TODAY, newLimit: 2, newSeenToday: 0 });
  assert.deepEqual(due.map((e) => e.key), ['late', 'today']);
  assert.deepEqual(newWords.map((e) => e.key), ['n1', 'n2']);

  assert.equal(buildQueue(entries, { today: TODAY, newLimit: 2, newSeenToday: 2 }).fresh.length, 0);
  assert.deepEqual(countToday(entries, { today: TODAY, newLimit: 5, newSeenToday: 1 }), { due: 2, fresh: 3, total: 5, known: 1, learning: 3 });
});

test('interval labels', () => {
  assert.equal(describeInterval(0), 'today');
  assert.equal(describeInterval(1), '1 day');
  assert.equal(describeInterval(8), '8 days');
  assert.equal(describeInterval(20), '3 wk');
  assert.equal(describeInterval(90), '3 mo');
});
