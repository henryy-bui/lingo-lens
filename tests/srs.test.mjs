import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spreadDays, addDays as plusDays, queueOptions, countsAsReview, isLapse, isLeech, normalizeLapses, LEECH_LAPSES,
  addDays,
  buildQueue,
  countToday,
  describeInterval,
  isCheckDue,
  isDue,
  isNew,
  knownChecks,
  knownFields,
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
  assert.deepEqual(countToday(entries, { today: TODAY, newLimit: 5, newSeenToday: 1 }), { due: 2, fresh: 3, total: 5, held: 0, known: 1, learning: 3 });
});

test('interval labels', () => {
  assert.equal(describeInterval(0), 'today');
  assert.equal(describeInterval(1), '1 day');
  assert.equal(describeInterval(8), '8 days');
  assert.equal(describeInterval(20), '3 wk');
  assert.equal(describeInterval(90), '3 mo');
});

test('a word marked as known gets a check date, and comes back for a check when that day has come', () => {
  assert.deepEqual(knownFields(TODAY), { status: 'known', due: '2027-02-25' });
  assert.ok(!isCheckDue(fresh({ status: 'known', due: '2027-02-25' }), TODAY));
  assert.ok(isCheckDue(fresh({ status: 'known', due: TODAY }), TODAY));
  assert.ok(isCheckDue(fresh({ status: 'known', due: '' }), TODAY), 'known words from before the checks have no date');
  assert.ok(!isCheckDue(fresh({ status: 'learning', due: TODAY }), TODAY));
  assert.ok(!isDue(fresh({ status: 'known', due: TODAY }), TODAY), 'a check is not an ordinary review, so the badge does not count it');
});

test('only a few known words are checked each day, the longest waiting first', () => {
  const entries = [
    fresh({ key: 'later', row: 2, status: 'known', due: '2027-01-01' }),
    fresh({ key: 'b', row: 3, status: 'known', due: '2026-11-20' }),
    fresh({ key: 'a', row: 4, status: 'known', due: '' }),
    fresh({ key: 'c', row: 5, status: 'known', due: '2026-11-25' }),
    fresh({ key: 'd', row: 6, status: 'known', due: TODAY }),
    fresh({ key: 'learning', row: 7, status: 'learning', due: TODAY }),
  ];
  assert.deepEqual(knownChecks(entries, { today: TODAY }).map((e) => e.key), ['a', 'b', 'c']);
  assert.deepEqual(knownChecks(entries, { today: TODAY, limit: 1 }).map((e) => e.key), ['a']);
  assert.deepEqual(knownChecks(entries, { today: TODAY, limit: 0 }), []);
  assert.deepEqual(knownChecks(entries, { today: TODAY, limit: -2 }), [], 'after more checks than the limit, as when the limit was lowered');
});

test('a check keeps the word known after Good or Easy, and brings it back to the reviews after Again or Hard', () => {
  const known = fresh({ status: 'known', due: TODAY, interval: 30, ease: 2.5 });
  assert.deepEqual(schedule(known, 'good', TODAY), { status: 'known', due: '2027-05-26' });
  assert.deepEqual(schedule(known, 'easy', TODAY), { status: 'known', due: '2027-11-27' });
  assert.deepEqual(schedule(known, 'again', TODAY), { status: 'learning', due: TODAY, interval: 0, ease: 2.3, lapses: 1 }, 'forgetting a known word is a lapse');
  assert.deepEqual(schedule(known, 'hard', TODAY), { status: 'learning', due: '2026-11-28', interval: 1, ease: 2.35 });
  assert.deepEqual(schedule(fresh({ status: 'known' }), 'again', TODAY), { status: 'learning', due: TODAY, interval: 0, ease: 2.3, lapses: 1 }, 'a known word that was never reviewed');
  assert.deepEqual(previewIntervals(known), { again: 0, hard: 1, good: 180, easy: 365 });
  assert.equal(describeInterval(180), '6 mo');
  assert.equal(describeInterval(365), '1 yr');
});

test('a lapse is Again on a word that was learned, and four of them make a word hard', () => {
  const learned = fresh({ status: 'learning', due: TODAY, interval: 6, ease: 2.5 });
  assert.deepEqual(schedule(learned, 'again', TODAY), { status: 'learning', due: TODAY, interval: 0, ease: 2.3, lapses: 1 });
  assert.equal(schedule({ ...learned, lapses: 2 }, 'again', TODAY).lapses, 3);
  for (const rating of ['hard', 'good', 'easy']) assert.ok(!('lapses' in schedule({ ...learned, lapses: 2 }, rating, TODAY)), `${rating} leaves the count alone`);

  assert.equal(isLapse(fresh(), 'again'), false, 'a new word is still being learned');
  assert.equal(isLapse(fresh({ status: 'learning', due: TODAY, interval: 0, ease: 2.3 }), 'again'), false, 'so is a word repeated on the same day');
  assert.ok(!('lapses' in schedule(fresh(), 'again', TODAY)));
  assert.equal(isLapse(fresh({ status: 'learning', due: TODAY, interval: 1 }), 'again'), true);

  assert.equal(LEECH_LAPSES, 4);
  assert.equal(isLeech({ ...learned, lapses: 3 }), false);
  assert.equal(isLeech({ ...learned, lapses: 4 }), true);
  assert.equal(isLeech({ ...learned, status: 'known', lapses: 9 }), false, 'a word marked as known is out of the reviews');
  assert.deepEqual(['', '3', ' 2 ', 'x', '-1', '2.9', 5000].map(normalizeLapses), [0, 3, 2, 0, 0, 2, 999]);
});

test('a daily limit of reviews asks the longest overdue words and holds the rest', () => {
  const due = (key, row, day, interval = 3) => fresh({ key, row, status: 'learning', due: day, interval, ease: 2.5 });
  const entries = [due('c', 2, '2026-11-26'), due('a', 3, '2026-11-20'), due('b', 4, '2026-11-25'), due('d', 5, TODAY), fresh({ key: 'n', row: 6 })];

  const open = buildQueue(entries, { today: TODAY, newLimit: 5 });
  assert.deepEqual([open.due.map((e) => e.key), open.held], [['a', 'b', 'c', 'd'], 0], 'no limit by default');
  const capped = buildQueue(entries, { today: TODAY, newLimit: 5, reviewLimit: 3, reviewsDoneToday: 1 });
  assert.deepEqual([capped.due.map((e) => e.key), capped.held, capped.fresh.map((e) => e.key)], [['a', 'b'], 2, ['n']], 'new words keep their own limit');
  assert.equal(buildQueue(entries, { today: TODAY, reviewLimit: 3, reviewsDoneToday: 9 }).due.length, 0);
  assert.deepEqual(countToday(entries, { today: TODAY, newLimit: 5, reviewLimit: 1 }), { due: 1, fresh: 1, total: 2, held: 3, known: 0, learning: 4 });

  assert.deepEqual(queueOptions({ newPerDay: '10', reviewsPerDay: '50' }, { date: TODAY, fresh: 2, due: 7 }, TODAY), { today: TODAY, newLimit: 10, newSeenToday: 2, reviewLimit: 50, reviewsDoneToday: 7 });
  assert.deepEqual(queueOptions({ newPerDay: 15 }, { date: '2026-11-01', fresh: 9, due: 9 }, TODAY), { today: TODAY, newLimit: 15, newSeenToday: 0, reviewLimit: 0, reviewsDoneToday: 0 }, 'the log of another day does not count');
  assert.equal(queueOptions({}, null, TODAY).reviewsDoneToday, 0);

  assert.equal(countsAsReview(due('a', 2, '2026-11-20'), TODAY), true);
  assert.equal(countsAsReview(due('a', 2, '2026-11-26', 0), TODAY), true, 'a word left from yesterday');
  assert.equal(countsAsReview(due('a', 2, TODAY, 0), TODAY), false, 'a word asked again on the same day');
  assert.equal(countsAsReview(fresh(), TODAY), false);
  assert.equal(countsAsReview(fresh({ status: 'known', due: TODAY }), TODAY), false);
});

test('the dates of longer intervals are spread over a few days, the same way every time', () => {
  for (const interval of [0, 1, 2, 4]) for (const key of ['run', 'walk', 'take into account']) assert.equal(spreadDays(interval, key, TODAY), 0, 'short intervals keep their day');
  const limits = [[5, 1], [13, 1], [14, 2], [39, 2], [40, 2], [100, 5], [365, 7]];
  for (const [interval, range] of limits) {
    const shifts = new Set();
    for (let i = 0; i < 300; i++) {
      const shift = spreadDays(interval, `word${i}`, TODAY);
      assert.ok(Math.abs(shift) <= range, `interval ${interval} moved by ${shift}`);
      shifts.add(shift);
    }
    assert.equal(shifts.size, 2 * range + 1, `interval ${interval} uses every day of its range`);
  }
  assert.equal(spreadDays(30, 'run', TODAY), spreadDays(30, 'run', TODAY));

  const entry = fresh({ key: 'spread', status: 'learning', due: TODAY, interval: 12, ease: 2.5 });
  const next = schedule(entry, 'good', TODAY);
  assert.equal(next.interval, 30, 'the interval itself is not changed');
  assert.equal(next.due, plusDays(TODAY, 30 + spreadDays(30, 'spread', TODAY)));
  assert.deepEqual(schedule(entry, 'good', TODAY), next);
  assert.ok(schedule(fresh({ key: 'x', status: 'learning', interval: 300, ease: 3.5 }), 'easy', TODAY).due <= plusDays(TODAY, 365), 'never later than a year');
});
