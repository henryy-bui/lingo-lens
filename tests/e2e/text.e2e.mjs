import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';

/* The text reader: paste a text, read it with the saved words marked, and save new words from it. */
describe('Text reader', { skip: skipReason }, () => {
  let session;
  let page;

  const TEXT = 'Good learners remember new vocabulary by reading a lot.\nThey scrutinize every sentence and take the context into account.\nThis habit is profound, although it looks simple.';
  const fill = (id, value) => page.eval(`(() => { const el = document.querySelector('#${id}'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input')); return true; })()`);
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

  test('an empty text is refused, and a pasted text opens as paragraphs with saved and harder words marked', async () => {
    assert.equal(await page.eval(`document.querySelectorAll('#book-list .book').length`), 0);
    await page.eval(`document.querySelector('#paste-open').click(), true`);
    assert.equal(await page.eval(`document.querySelector('#paste-dialog').open`), true);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/paste.png`);
    await fill('paste-text', '   ');
    await page.eval(`document.querySelector('#paste-form').noValidate = true, document.querySelector('#paste-form').requestSubmit(), true`);
    await page.waitFor(`document.querySelector('#paste-note').textContent === 'Please paste some text first.'`);

    await fill('paste-text', TEXT);
    assert.equal(await page.eval(`document.querySelector('#paste-note').textContent`), '27 words');
    await fill('paste-link', 'https://example.com/learning');
    await page.eval(`document.querySelector('#paste-form').requestSubmit(), true`);
    await page.waitFor(`!document.querySelector('#reader-view').hidden`);
    assert.equal(await page.eval(`document.querySelector('#text-title').textContent`), 'Good learners remember new vocabulary by reading a...');
    assert.equal(await page.eval(`document.querySelectorAll('#text-body p').length`), 3);
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('#text-body mark.known')].map((m) => m.textContent)`), ['remember', 'vocabulary', 'context']);
    assert.equal(await page.eval(`document.querySelector('mark.known[data-key="context"]').classList.contains('mastered')`), true, 'a known word is marked faintly');
    assert.ok((await page.eval(`[...document.querySelectorAll('#text-body .lvl')].map((m) => m.textContent)`)).includes('profound'));
    assert.match(await page.eval(`document.querySelector('#text-meta a').href`), /^https:\/\/example\.com\/learning$/);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/text-reader.png`);
  });

  test('a double click on a word opens the save form with its sentence and the link as the source', async () => {
    const point = await centre(`[...document.querySelectorAll('#text-body .lvl')].find((el) => el.textContent === 'profound')`);
    await page.click(point[0], point[1], 2);
    await page.waitFor(`!!document.querySelector('.sf-card') && !document.querySelector('.sf-card').hidden`);
    const card = await page.eval(`document.querySelector('.sf-card').innerText`);
    assert.match(card, /profound/);
    assert.match(card, /This habit is profound, although it looks simple\./);
    assert.doesNotMatch(card, /scrutinize/, 'only the sentence of the word, not the whole text');
    await page.key('Escape');
    await page.waitFor(`document.querySelector('.sf-card').hidden`);
  });

  test('Words to learn lists the harder words that are not saved, and jumps to their paragraph', async () => {
    await page.eval(`document.querySelector('#learn-toggle').click(), true`);
    await page.waitFor(`document.querySelectorAll('#learn-panel .ll-item').length > 0`);
    const listed = await page.eval(`document.querySelector('#learn-panel').innerText`);
    assert.match(listed, /profound/);
    assert.match(listed, /Paragraph 3/);
    assert.doesNotMatch(listed, /vocabulary/, 'saved words are left out');
  });

  test('the text is kept in the library and can be removed', async () => {
    await page.eval(`document.querySelector('#back').click(), true`);
    await page.waitFor(`!document.querySelector('#library-view').hidden && document.querySelectorAll('#book-list .book').length === 1`);
    assert.match(await page.eval(`document.querySelector('#book-list .book').innerText`), /\nGood learners remember new vocabulary by reading a\.\.\.\nText example\.com\n27 words\nRemove$/);
    await page.reload();
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 1`);
    await page.eval(`document.querySelector('#book-list .danger').click(), true`);
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 0`);
    assert.deepEqual((await page.eval(`chrome.storage.local.get('pastedTexts')`)).pastedTexts, []);
    await page.eval(`document.querySelector('#toast-undo').click(), true`);
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 1`);
    assert.equal((await page.eval(`chrome.storage.local.get('pastedTexts')`)).pastedTexts[0].words, 27, 'Undo brings the text back');
    await page.eval(`document.querySelector('#book-list .danger').click(), true`);
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 0`);
  });

  test('the shelf is searched, filtered by type and sorted by status and progress, and remembers the order', async () => {
    const names = () => page.eval(`[...document.querySelectorAll('#book-list .book-name')].map((el) => el.textContent)`);
    const pick = (id, value) => page.eval(`(() => { const el = document.querySelector('#${id}'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
    assert.equal(await page.eval(`document.querySelector('#shelf-kinds').hidden && document.querySelector('#shelf-sort').hidden`), true, 'an empty shelf has nothing to filter');
    const kind = (name) => page.eval(`document.querySelector('#shelf-kinds [data-kind="${name}"]').click(), true`);
    const epub = (id, title, progress, day) => ({ id, title, author: 'Ada Reader', parts: 3, progress, at: `2026-12-${day}T08:00:00.000Z` });
    const pdf = (id, title, at, pages, day) => ({ id, kind: 'url', url: `https://example.com/${id}.pdf`, title, page: at, pages, openedAt: Date.parse(`2026-12-${day}T08:00:00.000Z`) });
    await page.eval(`chrome.storage.local.set(${JSON.stringify({ epubBooks: [epub('e1', 'Finished Garden', 1, 20), epub('e2', 'Quiet Garden', 0.3, 11)], readerRecent: [pdf('p1', 'New Manual', 1, 50, 19), pdf('p2', 'Garden Manual', 40, 50, 12)] })})`);
    await page.reload();
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 4`);
    assert.deepEqual(await names(), ['Finished Garden', 'New Manual', 'Garden Manual', 'Quiet Garden']);

    assert.match(await page.eval(`document.querySelector('#continue').innerText`), /New Manual/, 'the one read last that is not finished');
    assert.match(await page.eval(`document.querySelector('#continue a').href`), /reader\.html\?file=/);

    await pick('shelf-query', 'garden');
    assert.deepEqual(await names(), ['Finished Garden', 'Garden Manual', 'Quiet Garden']);
    assert.equal(await page.eval(`document.querySelector('#shelf-kinds').innerText.replace(/\\s+/g, '')`), 'All3EPUB2PDF1', 'the types count what matches');
    await kind('PDF');
    assert.deepEqual(await names(), ['Garden Manual']);
    assert.equal(await page.eval(`document.querySelector('#shelf-count').textContent`), 'Showing 1 of 4');
    await pick('shelf-query', 'zebra');
    assert.match(await page.eval(`document.querySelector('#shelf-count').textContent`), /^Nothing in your library matches/);
    await page.eval(`document.querySelector('#shelf-clear').click(), true`);
    assert.equal((await names()).length, 4, 'one click shows everything again');
    assert.equal(await page.eval(`document.querySelector('#shelf-info').hidden`), true);

    await pick('shelf-sort', 'status');
    assert.deepEqual(await names(), ['Garden Manual', 'Quiet Garden', 'New Manual', 'Finished Garden']);
    await pick('shelf-sort', 'most');
    assert.deepEqual(await names(), ['Finished Garden', 'Garden Manual', 'Quiet Garden', 'New Manual']);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/shelf.png`);
    await page.reload();
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 4`);
    assert.deepEqual(await names(), ['Finished Garden', 'Garden Manual', 'Quiet Garden', 'New Manual'], 'the order is remembered');
    assert.equal(await page.eval(`document.querySelector('#shelf-sort').value`), 'most');
  });

  test('the search box opens a link to a PDF, and / leads to it', async () => {
    await page.eval(`document.activeElement.blur(), true`);
    await page.key('/', { text: '/' });
    assert.deepEqual(await page.eval(`[document.activeElement.id, document.activeElement.value]`), ['shelf-query', '']);
    await page.eval(`(() => { const el = document.querySelector('#shelf-query'); el.value = 'example.com/a book.pdf'.replace(' ', '%20'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    assert.equal(await page.eval(`document.querySelectorAll('#book-list .book').length`), 4, 'a link does not empty the shelf');
    const library = await page.eval('location.href');
    await page.eval(`document.querySelector('#shelf-open-link').click(), true`);
    await page.waitFor(`location.pathname.endsWith('/reader.html') && document.readyState === 'complete'`);
    assert.equal(await page.eval(`new URLSearchParams(location.search).get('file')`), 'https://example.com/a%20book.pdf');
    await page.goto(library);
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 4`);
  });

  test('the bar over the shelf stays in view while scrolling, also when a search leaves few books', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, title: `Volume ${i}`, author: '', parts: 3, progress: 0, at: '2026-12-10T08:00:00.000Z' }));
    await page.eval(`chrome.storage.local.set({ epubBooks: ${JSON.stringify(many)} })`);
    await page.reload();
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 22`);
    const gap = () => page.eval(`Math.round(document.querySelector('.shelf-bar').getBoundingClientRect().top - document.querySelector('.top').getBoundingClientRect().bottom) || 0`); // -0 does not come through
    await page.eval(`window.scrollTo(0, 900), true`);
    await page.waitFor(`document.querySelector('.shelf-bar').classList.contains('stuck')`);
    assert.ok(Math.abs(await gap()) <= 1, `right under the top bar: ${await gap()}`);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/shelf-stuck.png`);
    await page.eval(`(() => { const el = document.querySelector('#shelf-query'); el.value = 'volume 19'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    assert.equal(await page.eval(`document.querySelectorAll('#book-list .book').length`), 1);
    assert.ok((await gap()) >= -1, 'the bar is still on screen');
    assert.equal(await page.eval(`(() => { const r = document.querySelector('#book-list .book').getBoundingClientRect(); return r.top >= document.querySelector('.shelf-bar').getBoundingClientRect().bottom - 1 && r.top < innerHeight; })()`), true, 'and so is the book');
  });

  test('no errors were logged', async () => {
    assert.deepEqual(page.errors(), []);
  });
});
