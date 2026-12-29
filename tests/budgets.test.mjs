import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { lookupTimes, packageSize, pageScriptBytes } from '../scripts/measure.mjs';

/*
 * Budgets for what LingoLens costs its users, a little above the numbers of "npm run measure" on
 * 2026-12-08. A change that goes over one should either be made lighter, or raise the budget
 * here on purpose, with the reason in the commit. Lower a budget after making something smaller.
 */
const KB = 1024;
const MB = 1024 * KB;

test('the package stays within its size budget', (t) => {
  const { total, parts } = packageSize();
  t.diagnostic(`package ${(total / MB).toFixed(2)} MB, src ${(parts.src / KB).toFixed(0)} KB, vendor ${(parts.vendor / KB).toFixed(0)} KB`);
  // Lowered from 6.6 MB on 2026-12-08, after the PDF.js toolbar images the reader never shows were removed.
  // Raised from 6.5 MB on 2026-12-08 for the smarter review (lapses, retention and the daily limit of reviews).
  // And to 6.65 MB on the same day for Coursera, the text reader and the controls of the lecture bar.
  // Raised to 6.75 MB on 2026-12-10 for grammar from saved examples (the rules, the AI explanation and the Grammar page).
  // Raised to 6.8 MB on 2026-12-15 for translating long selections, with and without AI.
  // Raised to 6.85 MB on 2026-12-15 for the book reader, which shows EPUB books as they are instead of as plain text.
  // Raised to 6.88 MB on the same day for the search inside a book and its bookmarks.
  // Raised to 6.9 MB on 2026-12-24 for the search, the type filter and the sorting of the library.
  // And to 6.92 MB on the same day for texts on the shelf, Continue reading and Undo.
  // Raised to 6.96 MB on 2026-12-26 for syncing the library, the settings and the practice between computers through Google Drive.
  assert.ok(total < 6.96 * MB, `the package is ${(total / MB).toFixed(2)} MB`);
  // Raised from 1050 KB on 2026-12-08 for the dark colours of the remaining pages and of the YouTube and Udemy panels,
  // and for the daily goal, the reminder, the checks of known words and the voice choice.
  // Raised again on 2026-12-08 for the My words page.
  // Raised from 1150 KB on 2026-12-08 for Coursera and the text reader.
  // Raised from 1200 KB on 2026-12-10 for grammar from saved examples: 28 grammar points with explanations in English
  // and Vietnamese, the AI explanation, the Grammar panel and the Grammar page.
  // Raised to 1330 KB on 2026-12-10 for Netflix: its two scripts and the TTML subtitle reader.
  // Raised to 1350 KB on 2026-12-15 for sharing progress between computers and for recording your own voice.
  // Raised to 1360 KB on 2026-12-15 for Amazon's own models in Amazon Bedrock: their regions and their own request format.
  // Raised to 1385 KB on 2026-12-15 for translating long selections: the AI translation that fits the context, the text around a selection
  // and the layout of the save form for reading a passage.
  // Raised to 1455 KB on 2026-12-15 for the book reader (src/book/): building and cleaning the pages of a book, its styles,
  // the marks, the contents and the reading settings. None of it is loaded by websites, videos or PDFs.
  // Raised to 1480 KB on 2026-12-15 for the search inside a book and its bookmarks.
  // And to 1495 KB for the library with covers and the keyboard shortcuts of the book reader.
  // And to 1510 KB for turning pages in the book reader.
  // Raised to 1525 KB on 2026-12-24 for the library: PDFs and texts on the shelf, search, sorting, Continue reading and Undo.
  // Raised to 1560 KB on 2026-12-26 for syncing an account between computers: joining the records, the Google Drive calls,
  // sending and fetching the files of books in pieces. Only the background worker loads it.
  // Raised to 1570 KB on 2026-12-28 for syncing the look of the readers, the options that need a permission and the translations.
  // Raised to 1580 KB on 2026-12-29 for keeping only the books read last on a computer and for sharing the covers.
  // Raised to 1590 KB on 2026-12-29 for the two lists of the library and for reading an EPUB book of which no copy is kept.
  assert.ok(parts.src < 1590 * KB, `src is ${(parts.src / KB).toFixed(0)} KB`);
});

test('the scripts each page loads stay within their budgets', (t) => {
  // Raised by 10 KB on 2026-12-08 for src/shared/vocab-cache.js, which every page needs to read the words in buckets.
  // YouTube raised by 6 KB and Udemy by 4 KB on 2026-12-08 for the dark colours of their panels and the code that follows the theme.
  // Udemy raised by 6 KB on 2026-12-08, when its subtitle bar became a shared script that other lecture sites start too.
  // The Udemy budget counts udemy-hook.js too since 2026-12-08 (4 KB more). Coursera needs no script of that kind.
  // Udemy and Coursera raised by 14 KB on 2026-12-08 for the controls they now share with YouTube: text size, place,
  // blur, pausing after each line, stepping through the lines and the transcript.
  // Netflix added on 2026-12-10, with its page hook counted in the same way as Udemy's.
  // All lowered by about 138 KB on 2026-12-15: the CEFR word list is now loaded only when "Mark harder words" is on.
  // Udemy, Coursera and Netflix raised by 5 KB on 2026-12-15 for the LingoLens keys they now share with YouTube and
  // for saving words from the transcript.
  // Coursera raised by 1 KB on 2026-12-26 for the setting that switches syncing between computers on or off.
  // Netflix raised by 1 KB on 2026-12-29 for the setting that keeps only the books read last on a computer.
  const budgets = { website: 66, youtube: 134, udemy: 124, coursera: 119, netflix: 126 }; // KB
  const sizes = pageScriptBytes();
  for (const [page, budget] of Object.entries(budgets)) {
    t.diagnostic(`${page}: ${(sizes[page] / KB).toFixed(0)} KB (budget ${budget} KB)`);
    assert.ok(sizes[page] > 0, `no scripts were found for the ${page} page`);
    assert.ok(sizes[page] < budget * KB, `a ${page} page loads ${(sizes[page] / KB).toFixed(0)} KB of scripts, more than ${budget} KB`);
  }
});

test('a word lookup makes few requests, and none when asked again', async (t) => {
  const { meaning, meaningAgain, related } = await lookupTimes();
  t.diagnostic(`meaning: ${meaning.requests} requests, again: ${meaningAgain.requests}, synonyms: ${related.requests}`);
  assert.ok(meaning.requests <= 5, `the meaning of an inflected word took ${meaning.requests} requests`);
  assert.equal(meaningAgain.requests, 0, 'the same word in the same sentence is answered from the kept answers');
  assert.ok(related.requests <= 3, `the synonyms of an inflected word took ${related.requests} requests`);
});

test('every image the PDF.js styles ask for is still in the package', () => {
  const web = new URL('../vendor/pdfjs/web/', import.meta.url);
  const css = readFileSync(new URL('pdf_viewer.css', web), 'utf8');
  const asked = [...new Set([...css.matchAll(/url\(["']?(images\/[^"')]+)["']?\)/g)].map((m) => m[1]))];
  assert.ok(asked.length > 20, 'the styles refer to images');
  assert.deepEqual(asked.filter((path) => !existsSync(new URL(path, web))), []);
  // Notes and attachments in a PDF get their icon by name at run time (see imageResourcesPath in reader.js).
  for (const name of ['note', 'comment', 'paperclip', 'pushpin']) assert.ok(existsSync(new URL(`images/annotation-${name}.svg`, web)), name);
});
