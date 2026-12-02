import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ankiBack, csvCell, exportFileName, selectForExport, stableGuid, toAnki, toCsv } from '../src/shared/export.js';

const giveUp = {
  key: 'give up',
  word: 'give up',
  ipa: '/ɡɪv ʌp/',
  meaning: 'từ bỏ',
  type: 'phrasal verb',
  examplesText: ['Never give up on your dreams.', 'She decided to give up smoking, "finally".'],
  sources: ['https://www.youtube.com/watch?v=abc&t=83s', 'https://example.com/story'],
  added: '2026-11-26',
  status: 'learning',
  due: '2026-11-29',
  row: 3,
};
const known = { key: 'apple', word: 'apple', meaning: 'quả táo', type: 'noun', examplesText: [], sources: [], added: '', status: 'known', due: '', row: 2 };

test('CSV quotes cells with commas, quotes and line breaks, and starts with a byte order mark', () => {
  const csv = toCsv([giveUp]);
  assert.ok(csv.startsWith('﻿Word,IPA,Meaning,Type,Examples,Sources,Date Added,Status,Next Review\r\n'));
  const row = csv.split('\r\n')[1];
  assert.ok(row.startsWith('give up,/ɡɪv ʌp/,từ bỏ,phrasal verb,"Never give up on your dreams.\nShe decided to give up smoking, ""finally""."'));
  assert.ok(row.endsWith(',2026-11-26,Learning,2026-11-29'));
});

test('CSV cells that look like formulas are neutralised', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('plain'), 'plain');
});

test('Anki file has import headers, one line per note and tab free fields', () => {
  const text = toAnki([giveUp, known]);
  const lines = text.trimEnd().split('\n');
  assert.deepEqual(lines.slice(0, 6), ['#separator:tab', '#html:true', '#notetype:Basic', '#deck:LingoLens', '#guid column:1', '#tags column:4']);
  assert.equal(lines.length, 8);
  const fields = lines[6].split('\t');
  assert.equal(fields.length, 4);
  assert.equal(fields[0], stableGuid('give up'));
  assert.equal(fields[1], 'give up<br>/ɡɪv ʌp/<br><small><i>phrasal verb</i></small>');
  assert.equal(fields[3], 'lingolens phrasal_verb');
  assert.equal(lines[7].split('\t')[3], 'lingolens noun known');
});

test('Anki back shows the meaning, bold examples and source links, safely escaped', () => {
  const back = ankiBack({ ...giveUp, meaning: 'stop <trying>' });
  assert.ok(back.startsWith('<b>stop &lt;trying&gt;</b>'));
  assert.ok(back.includes('<li>Never <b>give up</b> on your dreams.</li>'));
  assert.ok(back.includes('smoking, &quot;finally&quot;.'));
  assert.ok(back.includes('<a href="https://www.youtube.com/watch?v=abc&amp;t=83s">Watch on YouTube</a> | <a href="https://example.com/story">example.com</a>'));
  assert.equal(ankiBack({ key: 'x', word: 'x', examplesText: [], sources: ['file:///tmp/a.pdf'] }), '<i>No meaning saved yet</i>');
});

test('GUIDs are stable per word and differ between words', () => {
  assert.equal(stableGuid('give up'), stableGuid('give up'));
  assert.notEqual(stableGuid('give up'), stableGuid('give in'));
  assert.match(stableGuid('từ'), /^vt[0-9a-f]{16}$/);
});

test('known words can be left out, and words keep the sheet order', () => {
  assert.deepEqual(selectForExport([giveUp, known]).map((e) => e.word), ['apple', 'give up']);
  assert.deepEqual(selectForExport([giveUp, known], { skipKnown: true }).map((e) => e.word), ['give up']);
  assert.equal(exportFileName('anki', new Date(2026, 10, 27)), 'lingolens-anki-2026-11-27.txt');
  assert.equal(exportFileName('csv', new Date(2026, 10, 27)), 'lingolens-2026-11-27.csv');
});
