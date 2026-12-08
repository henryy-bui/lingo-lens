import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/shared/common.js';
import '../src/content/video-shared.js';

const { nextChunk, translateNearFirst } = globalThis.LVVideo;
const none = (count) => new Array(count).fill(false);

test('the next lines to translate start at the line on show', () => {
  assert.deepEqual(nextChunk(none(100), 30, 40), [30, 70]);
  assert.deepEqual(nextChunk(none(100), 90, 40), [90, 100], 'it stops at the last line');
  assert.deepEqual(nextChunk(none(100), -1, 40), [0, 40], 'before the first line is spoken');
  assert.deepEqual(nextChunk(none(100), 500, 40), [99, 100], 'a line number past the end');
  assert.equal(nextChunk([], 0, 40), null);
});

test('lines already translated are skipped, and the lines before follow when the rest is done', () => {
  const done = none(100);
  for (let i = 30; i < 70; i++) done[i] = true;
  assert.deepEqual(nextChunk(done, 30, 40), [70, 100], 'the next lines after the ones that are done');
  for (let i = 70; i < 100; i++) done[i] = true;
  assert.deepEqual(nextChunk(done, 30, 20), [10, 30], 'then the lines just before, nearest first');
  for (let i = 10; i < 30; i++) done[i] = true;
  assert.deepEqual(nextChunk(done, 30, 20), [0, 10]);
  for (let i = 0; i < 10; i++) done[i] = true;
  assert.equal(nextChunk(done, 30, 20), null, 'nothing is left');
});

test('translating follows the learner through the video and shows each group as it arrives', async () => {
  const done = none(100);
  const asked = [];
  const shown = [];
  let current = 50;
  const finished = await translateNearFirst({
    done,
    current: () => current,
    size: 40,
    firstSize: 10,
    alive: () => true,
    translate: async (from, to) => {
      asked.push([from, to]);
      if (asked.length === 2) current = 5; // the learner jumps back to the start
      return Array.from({ length: to - from }, (_, k) => `t${from + k}`);
    },
    apply: (from, texts) => shown.push([from, texts.length, texts[0]]),
  });
  assert.equal(finished, true);
  assert.deepEqual(asked, [[50, 60], [60, 100], [5, 45], [45, 50], [0, 5]], 'a small first request, then where the learner is');
  assert.deepEqual(shown[0], [50, 10, 't50']);
  assert.ok(done.every(Boolean));
});

test('translating stops when the lines are no longer wanted, and a failed request is passed on', async () => {
  let alive = true;
  const shown = [];
  const stopped = await translateNearFirst({
    done: none(100),
    current: () => 0,
    alive: () => alive,
    translate: async (from, to) => {
      alive = false; // another video was opened while this request was on its way
      return new Array(to - from).fill('x');
    },
    apply: (from) => shown.push(from),
  });
  assert.equal(stopped, false);
  assert.deepEqual(shown, [], 'late translations are not shown');

  const done = none(10);
  await assert.rejects(
    translateNearFirst({ done, current: () => 0, alive: () => true, translate: async () => { throw new Error('offline'); }, apply: () => {} }),
    /offline/
  );
  assert.ok(!done.some(Boolean), 'the lines stay to be translated on the next try');
});
