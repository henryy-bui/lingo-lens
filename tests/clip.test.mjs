import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatClipTime, latestClip, parseYoutubeTime, youtubeClip } from '../src/shared/clip.js';

test('YouTube times in every common form', () => {
  assert.equal(parseYoutubeTime('83'), 83);
  assert.equal(parseYoutubeTime('83s'), 83);
  assert.equal(parseYoutubeTime('1m23s'), 83);
  assert.equal(parseYoutubeTime('1h2m3s'), 3723);
  assert.ok(Number.isNaN(parseYoutubeTime('')));
  assert.ok(Number.isNaN(parseYoutubeTime('soon')));
  assert.equal(formatClipTime(83), '1:23');
  assert.equal(formatClipTime(3723), '1:02:03');
});

test('a saved YouTube link becomes a ten second clip in the privacy enhanced player', () => {
  const clip = youtubeClip('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=83s');
  assert.deepEqual({ ...clip, embedUrl: undefined }, {
    videoId: 'dQw4w9WgXcQ',
    start: 83,
    end: 93,
    label: '1:23',
    embedUrl: undefined,
    watchUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=83s',
  });
  const embed = new URL(clip.embedUrl);
  assert.equal(embed.origin + embed.pathname, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.equal(embed.searchParams.get('start'), '83');
  assert.equal(embed.searchParams.get('end'), '93');
  assert.equal(embed.searchParams.get('cc_load_policy'), '1');
});

test('short links and Shorts work, other links and links without a time do not', () => {
  assert.equal(youtubeClip('https://youtu.be/dQw4w9WgXcQ?t=10').start, 10);
  assert.equal(youtubeClip('https://m.youtube.com/shorts/dQw4w9WgXcQ?t=5').videoId, 'dQw4w9WgXcQ');
  assert.equal(youtubeClip('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(youtubeClip('https://example.com/watch?v=dQw4w9WgXcQ&t=5'), null);
  assert.equal(youtubeClip('https://www.youtube.com/watch?v=bad&t=5'), null);
  assert.equal(youtubeClip('file:///tmp/a.pdf#page=2'), null);
  assert.equal(youtubeClip('not a link'), null);
});

test('the latest YouTube source with a time is used', () => {
  const sources = ['https://www.youtube.com/watch?v=aaaaaaaaaaa&t=5s', 'https://example.com/story', 'https://www.youtube.com/watch?v=bbbbbbbbbbb&t=9s'];
  assert.equal(latestClip(sources).videoId, 'bbbbbbbbbbb');
  assert.equal(latestClip(['https://example.com']), null);
  assert.equal(latestClip(undefined), null);
});
