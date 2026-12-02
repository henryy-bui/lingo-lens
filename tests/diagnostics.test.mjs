import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addToErrorLog, errorEntry, formatDiagnostics, redact, ERROR_LOG_LIMIT } from '../src/shared/diagnostics.js';

test('personal details are removed before anything is shown or copied', () => {
  const cases = [
    ['Signed in as anna.nguyen+test@gmail.com', 'Signed in as [email]'],
    ['Authorization: Bearer ya29.a0AfH6SMBx-very_long', 'Authorization: Bearer [token]'],
    ['token ya29.A0ARrdaM-abc_def', 'token [token]'],
    ['https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp_qrs-TUV/edit#gid=0', 'https://docs.google.com/spreadsheets/d/[id]/edit?[…]'],
    ['{"spreadsheetId":"1AbCdEfGhIjKlMnOpQr"}', '{"spreadsheetId":"[id]"}'],
    ['Could not open https://example.com/report.pdf?user=42&key=abc', 'Could not open https://example.com/report.pdf?[…]'],
    ['Opening file:///home/anna/Documents/private notes.pdf', 'Opening file:///[file] notes.pdf'],
    ['at /home/anna/project/file.js:10', 'at [file]'],
    ['C:\\Users\\Anna\\Desktop\\a.pdf failed', '[file] failed'],
    ['key AIzaSyA1234567890abcdefghijklmnop', 'key [key]'],
  ];
  for (const [input, expected] of cases) assert.equal(redact(input), expected, input);
  assert.equal(redact('The PDF could not be found at this link.'), 'The PDF could not be found at this link.');
});

test('the error log is short, redacted and counts repeats', () => {
  let log = [];
  const entry = (message, at) => errorEntry({ where: 'SAVE_ENTRY', code: 'OFFLINE', message, at });
  log = addToErrorLog(log, entry('Failed for me@example.com', 1));
  log = addToErrorLog(log, entry('Failed for me@example.com', 2));
  assert.deepEqual(log, [{ at: 2, where: 'SAVE_ENTRY', code: 'OFFLINE', message: 'Failed for [email]', count: 2 }]);
  for (let i = 0; i < 80; i++) log = addToErrorLog(log, entry(`Problem ${i}`, i));
  assert.equal(log.length, ERROR_LOG_LIMIT);
  assert.equal(log.at(-1).message, 'Problem 79');
  assert.ok(errorEntry({ message: 'x'.repeat(30) + ' word '.repeat(200) }).message.length <= 400);
});

test('the diagnostics text lists the set up and recent problems without personal details', () => {
  const text = formatDiagnostics({
    version: '0.6.0',
    browser: 'Chrome 158',
    platform: 'Linux',
    language: 'en-GB',
    signedIn: true,
    sheetConnected: true,
    words: 120,
    waiting: 2,
    waitingError: 'Could not reach Google for me@example.com',
    settings: { enabled: true, webHighlight: true, levelMarks: 'C1', meaningLang: 'vi', newPerDay: 15, disabledSites: ['a.com', 'b.com'] },
    permissions: { allSites: true, udemy: false },
    errors: [
      { at: Date.UTC(2026, 11, 1, 8, 0, 0), where: 'SAVE_ENTRY', code: 'OFFLINE', message: 'Network error' },
      { at: Date.UTC(2026, 11, 2, 9, 30, 0), where: 'background', code: '', message: 'Opening https://x.com/a?b=c', count: 3 },
    ],
  });
  assert.match(text, /^LingoLens diagnostics\nVersion: 0\.6\.0\n/);
  assert.match(text, /Changes waiting for the sheet: 2 \(Could not reach Google for \[email\]\)/);
  assert.match(text, /highlighting on websites on, .*level marks C1, language vi, new words a day 15, sites turned off 2/);
  assert.match(text, /Recent problems \(2, newest first\):\n- 2026-12-02 09:30:00 UTC background \(3 times\): Opening https:\/\/x\.com\/a\?\[…\]\n- 2026-12-01 08:00:00 UTC SAVE_ENTRY \[OFFLINE\]: Network error$/);
  assert.doesNotMatch(text, /a\.com|me@example/);
});
