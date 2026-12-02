import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/shared/captions.js';

const C = globalThis.LVCaptions;

const json3 = JSON.stringify({
  events: [
    { tStartMs: 0, dDurationMs: 5000, id: 1, wpWinPosId: 1 }, // window definition, no text
    { tStartMs: 1000, dDurationMs: 2500, segs: [{ utf8: 'Hello and ' }, { utf8: 'welcome.' }] },
    { tStartMs: 3000, dDurationMs: 3000, segs: [{ utf8: 'Today we\n' }, { utf8: 'learn English.' }] },
    { tStartMs: 6000, dDurationMs: 10, aAppend: 1, segs: [{ utf8: '\n' }] }, // auto caption line break
    { tStartMs: 7000, dDurationMs: 2000, segs: [{ utf8: '[Music]' }] },
  ],
});

test('parseCaptions reads json3, skips empty events and trims overlaps', () => {
  const cues = C.parseCaptions(json3);
  assert.deepEqual(
    cues.map((c) => [c.start, c.end, c.text]),
    [
      [1, 3, 'Hello and welcome.'],
      [3, 6, 'Today we learn English.'],
      [7, 9, '[Music]'],
    ]
  );
});

test('parseCaptions reads both XML formats and decodes entities', () => {
  const classic = '<transcript><text start="1.5" dur="2">It&#39;s &amp; done</text><text start="4" dur="1">Next &lt;b&gt;</text></transcript>';
  assert.deepEqual(C.parseCaptions(classic).map((c) => [c.start, c.end, c.text]), [[1.5, 3.5, "It's & done"], [4, 5, 'Next <b>']]);
  const srv3 = '<timedtext><body><p t="1000" d="1500"><s>Good</s><s> morning</s></p></body></timedtext>';
  assert.deepEqual(C.parseCaptions(srv3).map((c) => [c.start, c.end, c.text]), [[1, 2.5, 'Good morning']]);
  assert.deepEqual(C.parseCaptions('not captions'), []);
});

test('findCueIndex returns the line playing at a moment', () => {
  const cues = C.parseCaptions(json3);
  assert.equal(C.findCueIndex(cues, 0.5), -1);
  assert.equal(C.findCueIndex(cues, 1), 0);
  assert.equal(C.findCueIndex(cues, 2.9), 0);
  assert.equal(C.findCueIndex(cues, 3), 1);
  assert.equal(C.findCueIndex(cues, 6.5), 1); // in the gap, the last line stays current
  assert.equal(C.findCueIndex(cues, 100), 2);
});

test('alignTranslations matches lines by start time', () => {
  const cues = [{ start: 1 }, { start: 3 }, { start: 7 }];
  assert.deepEqual(C.alignTranslations(cues, [{ start: 1, text: 'a' }, { start: 3, text: 'b' }, { start: 7, text: 'c' }]), ['a', 'b', 'c']);
  assert.deepEqual(C.alignTranslations(cues, [{ start: 1.02, text: 'a' }, { start: 7, text: 'c' }]), ['a', '', 'c']);
});

test('hasPunctuation tells human subtitles from auto generated ones', () => {
  assert.equal(C.hasPunctuation(C.parseCaptions(json3)), true);
  assert.equal(C.hasPunctuation([{ text: 'so today we are going' }, { text: 'to talk about' }, { text: 'something new' }]), false);
});

/* An auto generated track: short events, one timed segment per word, sentences cross events. */
function asrTrack(lines) {
  const events = [];
  let t = 0;
  for (const line of lines) {
    const words = line.split(' ');
    events.push({ tStartMs: t, dDurationMs: words.length * 300, segs: words.map((w, i) => ({ utf8: (i ? ' ' : '') + w, tOffsetMs: i * 300 })) });
    events.push({ tStartMs: t + words.length * 300, dDurationMs: 10, aAppend: 1, segs: [{ utf8: '\n' }] });
    t += words.length * 300;
  }
  return JSON.stringify({ events });
}

test('auto generated fragments are joined into full sentences', () => {
  const body = asrTrack(['And like did a', 'little investigation before we', 'actually had people go and work', 'on it. So then we started', 'the project.']);
  const sentences = C.buildSentences(C.parseChunks(body));
  assert.deepEqual(sentences.map((s) => s.text), [
    'And like did a little investigation before we actually had people go and work on it.',
    'So then we started the project.',
  ]);
  // The second sentence starts at the word "So", the third word of the fourth event.
  assert.equal(+sentences[1].start.toFixed(3), (4 + 4 + 6 + 2) * 0.3);
  assert.ok(sentences[0].end <= sentences[1].start);
});

test('sentence endings ignore abbreviations and decimals', () => {
  assert.equal(C.endsSentence('it.'), true);
  assert.equal(C.endsSentence('really?"'), true);
  assert.equal(C.endsSentence('Mr.'), false);
  assert.equal(C.endsSentence('e.g.'), false);
  assert.equal(C.endsSentence('3.5'), false);
  const human = C.parseChunks(JSON.stringify({ events: [
    { tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: 'I met Mr. Smith yesterday.' }] },
    { tStartMs: 2000, dDurationMs: 2000, segs: [{ utf8: 'He works for the' }] },
    { tStartMs: 4000, dDurationMs: 2000, segs: [{ utf8: 'U.S. government. Nice man!' }] },
  ] }));
  assert.deepEqual(C.buildSentences(human).map((s) => s.text), ['I met Mr. Smith yesterday.', 'He works for the U.S. government.', 'Nice man!']);
});

test('tracks without punctuation are cut at pauses and kept short', () => {
  const chunks = [
    { start: 0, end: 0.4, text: 'so' }, { start: 0.4, end: 0.8, text: 'today' }, { start: 0.8, end: 1.2, text: 'we' }, { start: 1.2, end: 1.6, text: 'talk' },
    { start: 3.0, end: 3.4, text: 'about' }, { start: 3.4, end: 3.8, text: 'habits' },
  ];
  assert.deepEqual(C.buildSentences(chunks).map((s) => s.text), ['so today we talk', 'about habits']);
  const long = Array.from({ length: 40 }, (_, i) => ({ start: i * 0.3, end: i * 0.3 + 0.3, text: `w${i}` }));
  assert.ok(C.buildSentences(long).every((s) => s.text.split(' ').length <= 16));
});

test('long punctuated sentences are split into short lines, after a comma when possible', () => {
  const body = asrTrack([
    'When I first moved to the city I did not know anybody at all,',
    'so I spent most of my evenings walking around the old town and',
    'trying every small restaurant I could find near the river before winter came.',
  ]);
  const lines = C.buildSentences(C.parseChunks(body)).map((s) => s.text);
  assert.ok(lines.length >= 2);
  assert.ok(lines.every((text) => text.split(' ').length <= 24));
  assert.ok(lines[0].endsWith('all,'));
  assert.equal(lines.join(' '), 'When I first moved to the city I did not know anybody at all, so I spent most of my evenings walking around the old town and trying every small restaurant I could find near the river before winter came.');
  // A short sentence with a comma stays on one line.
  const short = C.buildSentences(C.parseChunks(asrTrack(['Well, I think so.'])));
  assert.deepEqual(short.map((s) => s.text), ['Well, I think so.']);
});

test('noise markers such as [Music] stay on their own line', () => {
  const chunks = [{ start: 0, end: 2, text: '[Music]' }, { start: 2, end: 3, text: 'Hello there.' }];
  assert.deepEqual(C.buildSentences(chunks).map((s) => s.text), ['[Music]', 'Hello there.']);
});

test('export to srt and text', () => {
  const cues = [
    { start: 1, end: 3.25, text: 'Hello', translation: 'Xin chào' },
    { start: 3661.5, end: 3663, text: 'Bye', translation: '' },
  ];
  assert.equal(C.toSrt(cues, { withTranslation: true }), '1\n00:00:01,000 --> 00:00:03,250\nHello\nXin chào\n\n2\n01:01:01,500 --> 01:01:03,000\nBye\n');
  assert.equal(C.toPlainText(cues), '[0:01] Hello\n[1:01:01] Bye');
  assert.equal(C.formatTime(65), '1:05');
});

test('WebVTT files from Udemy are parsed, with hours, settings, tags and notes', () => {
  const vtt = [
    '﻿WEBVTT',
    'Kind: captions',
    '',
    'NOTE written by a person',
    '',
    '1',
    '00:00:01.000 --> 00:00:04.500 align:start position:10%',
    'Welcome to the <c.yellow>course</c>.',
    '',
    '00:00:04.500 --> 00:00:09.000',
    '<v Anna>In this lecture we &amp; you',
    'build a small app.</v>',
    '',
    '01:02:03.250 --> 01:02:05.000',
    'Thanks for watching!',
  ].join('\r\n');
  const cues = C.parseCaptions(vtt);
  assert.deepEqual(cues, [
    { start: 1, end: 4.5, text: 'Welcome to the course.' },
    { start: 4.5, end: 9, text: 'In this lecture we & you build a small app.' },
    { start: 3723.25, end: 3725, text: 'Thanks for watching!' },
  ]);
  assert.deepEqual(C.parseVtt('WEBVTT\n\n00:05.000 --> 00:07.000\nShort times work too'), [{ start: 5, end: 7, text: 'Short times work too' }]);
});
