import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, makeZip } from '../epub-fixture.mjs';
import { seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';

/* EPUB books in the text reader: open a book, read it chapter by chapter, and save a word from it. */
describe('EPUB books in the text reader', { skip: skipReason }, () => {
  let session;
  let page;

  /** Hands a file to the "Open an EPUB book" button, as if the learner had chosen it. */
  const choose = (buffer, name) =>
    page.eval(`(() => {
      const bytes = Uint8Array.from(atob('${Buffer.from(buffer).toString('base64')}'), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], ${JSON.stringify(name)}, { type: 'application/epub+zip' }));
      const input = document.querySelector('#book-input');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  const centre = (expression) => page.eval(`(() => { const r = (${expression}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);

  before(async () => {
    session = await startBrowser();
    page = await session.page('src/text/text.html');
    await page.waitFor(`document.readyState === 'complete'`);
    await seedWords(page);
    await setSettings(page, { levelMarks: 'B2' });
    await page.reload();
    await page.waitFor(`!document.querySelector('#library-view').hidden`);
  });
  after(() => session?.close());

  test('a file that is not a book and a protected book are refused with a clear reason', async () => {
    await choose(new TextEncoder().encode('just some words').buffer, 'notes.epub');
    await page.waitFor(`document.querySelector('#book-note').textContent === 'This file is not an EPUB book, or it is damaged.'`);
    const locked = { ...BOOK, 'META-INF/encryption.xml': '<encryption><EncryptedData><CipherData><CipherReference URI="OEBPS/text/ch%201.xhtml"/></CipherData></EncryptedData></encryption>' };
    await choose(makeZip(locked), 'locked.epub');
    await page.waitFor(`document.querySelector('#book-note').textContent.startsWith('This book is copy protected')`);
    assert.equal(await page.eval(`document.querySelectorAll('#book-list li').length`), 0);
  });

  test('a book opens at its first chapter with saved and harder words marked', async () => {
    await choose(makeZip(BOOK), 'garden.epub');
    await page.waitFor(`!document.querySelector('#reader-view').hidden`);
    assert.equal(await page.eval(`document.querySelector('#text-title').textContent`), 'Chapter One: Seeds');
    assert.equal(await page.eval(`document.querySelector('#text-meta').textContent`), 'The Quiet & Curious Garden by Ada Reader. Chapter 1 of 2, 19 words');
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('#text-body mark.known')].map((m) => m.textContent)`), ['remember', 'vocabulary', 'context']);
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('#chapter-select option')].map((o) => o.textContent)`), ['1. Chapter One: Seeds', '2. Chapter Two: Habits']);
    assert.equal(await page.eval(`document.querySelector('#chapter-prev').disabled`), true);
    assert.equal(await page.eval(`document.querySelector('#chapter-end').hidden`), false);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/text-reader-book.png`);
  });

  test('the next chapter opens, and a double click on a word there opens the save form with its sentence', async () => {
    await page.eval(`document.querySelector('#chapter-next-end').click(), true`);
    await page.waitFor(`document.querySelector('#text-title').textContent === 'Chapter Two: Habits'`);
    assert.equal(await page.eval(`document.querySelector('#chapter-next').disabled`), true);
    assert.equal(await page.eval(`document.querySelector('#chapter-end').hidden`), true);
    assert.equal(await page.eval(`document.querySelector('#chapter-select').value`), '1');
    assert.equal(await page.eval(`document.querySelectorAll('#text-body p').length`), 3);
    assert.equal(await page.eval(`document.title`), 'The Quiet & Curious Garden | LingoLens Text reader');

    const point = await centre(`[...document.querySelectorAll('#text-body .lvl')].find((el) => el.textContent === 'profound')`);
    await page.click(point[0], point[1], 2);
    await page.waitFor(`!!document.querySelector('.sf-card') && !document.querySelector('.sf-card').hidden`);
    const card = await page.eval(`document.querySelector('.sf-card').innerText`);
    assert.match(card, /This habit is profound, although it looks simple\./);
    await page.key('Escape');
    await page.waitFor(`document.querySelector('.sf-card').hidden`);
  });

  test('the book is kept, opens again at the chapter last read, and can be removed', async () => {
    await page.eval(`document.querySelector('#back').click(), true`);
    await page.waitFor(`!document.querySelector('#library-view').hidden && document.querySelectorAll('#book-list li').length === 1`);
    await page.reload();
    await page.waitFor(`document.querySelectorAll('#book-list li').length === 1`);
    assert.equal(await page.eval(`document.querySelector('#book-list .recent-open').innerText`), 'The Quiet & Curious Garden\nAda Reader, 2 chapters, you are in chapter 2');
    await page.eval(`document.querySelector('#book-list .recent-open').click(), true`);
    await page.waitFor(`!document.querySelector('#reader-view').hidden && document.querySelector('#text-title').textContent === 'Chapter Two: Habits'`);

    await page.eval(`document.querySelector('#back').click(), true`);
    await page.waitFor(`!document.querySelector('#library-view').hidden`);
    await page.eval(`document.querySelector('#book-list .danger').click(), true`);
    await page.waitFor(`document.querySelectorAll('#book-list li').length === 0`);
    assert.deepEqual((await page.eval(`chrome.storage.local.get('epubBooks')`)).epubBooks, []);
  });

  test('no errors were logged', async () => {
    assert.deepEqual(page.errors(), []);
  });
});
