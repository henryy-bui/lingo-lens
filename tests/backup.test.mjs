import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/shared/common.js';
import { backupFileName, buildBackup, describeBackup, mergeHistory, parseBackup, restorableSettings } from '../src/shared/backup.js';

const { normalizeTerm, DEFAULT_SETTINGS } = globalThis.LV;

const ENTRIES = [
  { key: 'run', word: 'run', ipa: '/rʌn/', meaning: 'to move fast', type: 'verb', examplesText: ['I run every day.'], sources: ['https://youtu.be/a'], added: '2026-11-01', status: 'learning', due: '2026-12-03', interval: 3, ease: 2.5, row: 2 },
  { key: 'resilient', word: 'resilient', meaning: '', type: '', examplesText: [], sources: [], added: '2026-11-02', status: '', due: '', interval: null, ease: null, row: 3 },
];

test('a backup keeps every word with its examples, progress, settings and history, and reads back the same', () => {
  const backup = buildBackup({ entries: ENTRIES, settings: { newPerDay: 20 }, reviewHistory: { '2026-12-01': { reviewed: 4, fresh: 1 } }, sheetTitle: 'My words', appVersion: '0.6.0', createdAt: '2026-12-02T10:00:00.000Z' });
  assert.equal(backup.format, 'lingolens-backup');
  assert.deepEqual(backup.words[0], { word: 'run', ipa: '/rʌn/', meaning: 'to move fast', type: 'verb', examples: ['I run every day.'], sources: ['https://youtu.be/a'], added: '2026-11-01', status: 'learning', due: '2026-12-03', interval: 3, ease: 2.5 });
  assert.equal(backupFileName(backup.createdAt), 'lingolens-backup-2026-12-02.json');

  const { backup: read, error } = parseBackup(JSON.stringify(backup));
  assert.equal(error, undefined);
  assert.deepEqual(read.words, backup.words);
  assert.deepEqual(read.reviewHistory, backup.reviewHistory);
});

test('files that are not LingoLens backups are refused with a clear message', () => {
  assert.match(parseBackup('not json').error, /could not be read/);
  assert.match(parseBackup('{"words": []}').error, /not a LingoLens backup/);
  assert.match(parseBackup(JSON.stringify({ format: 'lingolens-backup', version: 9, words: [] })).error, /newer version/);
  assert.match(parseBackup(JSON.stringify({ format: 'lingolens-backup', version: 1, words: 'x' })).error, /damaged/);
  const { backup } = parseBackup(JSON.stringify({ format: 'lingolens-backup', version: 1, words: [{ word: 'ok' }, { word: '' }, null, 'text'], reviewHistory: { bad: { reviewed: 1 }, '2026-12-01': { reviewed: '3', fresh: -2 } } }));
  assert.deepEqual(backup.words.map((w) => w.word), ['ok']);
  assert.deepEqual(backup.reviewHistory, { '2026-12-01': { reviewed: 3, fresh: 0 } });
});

test('the preview counts new words and words already saved', () => {
  const { backup } = parseBackup(JSON.stringify(buildBackup({ entries: [...ENTRIES, { word: 'Run!' }, { word: 'context' }] })));
  const summary = describeBackup(backup, ['run'], normalizeTerm);
  assert.equal(summary.words, 4);
  assert.equal(summary.fresh, 2);
  assert.equal(summary.existing, 2);
});

test('settings that need a permission, unknown settings and wrong types are not restored', () => {
  const saved = { newPerDay: '30', subtitleSize: 'big', levelMarks: 'C1', webButton: true, udemy: true, openPdfInReader: true, somethingElse: 1, autoPause: 'yes', disabledSites: ['a.com'] };
  assert.deepEqual(restorableSettings(saved, DEFAULT_SETTINGS), { newPerDay: '30', levelMarks: 'C1', disabledSites: ['a.com'] });
  // Between the computers of one account they are kept, and each computer asks for the permission.
  assert.deepEqual(restorableSettings(saved, DEFAULT_SETTINGS, { withPermission: true }), { newPerDay: '30', levelMarks: 'C1', webButton: true, udemy: true, openPdfInReader: true, disabledSites: ['a.com'] });
});

test('merging review histories keeps the larger count for a day, so restoring twice changes nothing', () => {
  const merged = mergeHistory({ '2026-12-01': { reviewed: 5, fresh: 1 } }, { '2026-12-01': { reviewed: 3, fresh: 2 }, '2026-11-30': { reviewed: 7, fresh: 0 } });
  assert.deepEqual(merged, { '2026-12-01': { reviewed: 5, fresh: 2 }, '2026-11-30': { reviewed: 7, fresh: 0 } });
  assert.deepEqual(mergeHistory(merged, merged), merged);
  assert.deepEqual(mergeHistory({ '2026-12-01': { reviewed: 1, fresh: 0, practised: 2 } }, { '2026-12-01': { reviewed: 0, fresh: 0, practised: 5 } }), { '2026-12-01': { reviewed: 1, fresh: 0, practised: 5 } }, 'practice is kept too');
});

test('the counts of remembered and forgotten words are kept in a backup', () => {
  const raw = JSON.stringify(buildBackup({ reviewHistory: { '2026-12-01': { reviewed: 5, fresh: 1, tested: 4, forgot: 1, other: 9 } } }));
  assert.deepEqual(parseBackup(raw).backup.reviewHistory, { '2026-12-01': { reviewed: 5, fresh: 1, tested: 4, forgot: 1 } });
  assert.deepEqual(mergeHistory({ '2026-12-01': { reviewed: 5, fresh: 1, tested: 2 } }, { '2026-12-01': { reviewed: 3, fresh: 0, tested: 4, forgot: 1 } }), { '2026-12-01': { reviewed: 5, fresh: 1, tested: 4, forgot: 1 } });
});
