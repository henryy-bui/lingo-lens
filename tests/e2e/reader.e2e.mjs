import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { dropSamplePdf, seedWords, skipReason, startBrowser } from './setup.mjs';

describe('PDF reader', { skip: skipReason }, () => {
  let session;
  let page;

  before(async () => {
    session = await startBrowser();
    page = await session.page('src/reader/reader.html');
    await page.waitFor(`document.querySelector('#library-view')?.hidden === false`);
    await seedWords(page);
    await page.reload();
    await page.waitFor(`document.querySelector('#library-view')?.hidden === false`);
    await dropSamplePdf(page);
    await sleep(500);
  });
  after(() => session?.close());

  test('opens a PDF from this computer and shows its title and page count', async () => {
    assert.equal(await page.eval(`document.querySelector('#page-count').textContent`), 'of 2');
    assert.match(await page.eval('document.title'), /^Learning Words from Real English \| LingoLens Reader$/);
    assert.match(await page.eval('location.search'), /^\?local=/, 'a reload reopens the stored copy');
  });

  test('highlights saved words, including their forms and phrases', async () => {
    const counts = await page.eval(`[CSS.highlights.get('lv-known')?.size || 0, CSS.highlights.get('lv-mastered')?.size || 0]`);
    assert.ok(counts[0] >= 3, `learning words highlighted: ${counts[0]}`);
    assert.ok(counts[1] >= 1, `known words highlighted: ${counts[1]}`);
  });

  test('marks harder words with their CEFR level when the setting is on', async () => {
    await page.eval(`chrome.storage.sync.get('settings').then(({ settings }) => chrome.storage.sync.set({ settings: { ...settings, levelMarks: 'C1' } })).then(() => true)`);
    const sizes = await page.waitFor(`(() => { const n = ['c1', 'c2'].map((l) => CSS.highlights.get('lv-level-' + l)?.size || 0); return n[0] + n[1] > 0 && n; })()`);
    assert.ok(sizes[0] + sizes[1] > 0, `C1 and C2 marks: ${sizes}`);
    assert.equal(await page.eval(`CSS.highlights.get('lv-level-b1')?.size || 0`), 0, 'B1 words are below the chosen level');
    await page.eval(`chrome.storage.sync.get('settings').then(({ settings }) => chrome.storage.sync.set({ settings: { ...settings, levelMarks: '' } })).then(() => true)`);
    await page.waitFor(`(CSS.highlights.get('lv-level-c1')?.size || 0) === 0`);
  });

  test('Ctrl+F searches the whole PDF', async () => {
    await page.key('f', { code: 'KeyF', modifiers: 2 });
    await page.waitFor(`!document.querySelector('#findbar').hidden`);
    await page.eval(`(() => { const i = document.querySelector('#find-input'); i.value = 'words'; i.dispatchEvent(new Event('input')); return true; })()`);
    const count = await page.waitFor(`/^\\d+ of \\d+/.test(document.querySelector('#find-count').textContent) && document.querySelector('#find-count').textContent`);
    assert.ok(Number(count.split(' of ')[1]) >= 5, count);
    await page.key('Escape');
    await page.waitFor(`document.querySelector('#findbar').hidden`);
  });

  test('the sidebar shows thumbnails, contents and the saved words in the PDF', async () => {
    await page.eval(`document.querySelector('#sidebar-toggle').click(), true`);
    await page.eval(`document.querySelector('.tab[data-tab="pages"]').click(), true`);
    await page.waitFor(`document.querySelectorAll('.thumb img').length === 2`);
    await page.eval(`document.querySelector('.tab[data-tab="outline"]').click(), true`);
    assert.ok((await page.eval(`document.querySelectorAll('.outline-link').length`)) >= 4);

    await page.eval(`document.querySelector('#words-toggle').click(), true`);
    await page.waitFor(`!document.querySelector('#panel-words .scanning') && document.querySelectorAll('.word-item').length >= 3`);
    const words = await page.eval(`[...document.querySelectorAll('.word-item strong')].map((s) => s.textContent)`);
    for (const word of ['vocabulary', 'remember', 'take into account', 'context']) assert.ok(words.includes(word), `${word} in ${words}`);
    assert.match(await page.eval(`document.querySelector('.panel-summary .btn').textContent`), /^Review \d+ words? from this PDF$/);
  });

  test('lists harder words of the PDF that are not saved yet, and saves the ticked ones', async () => {
    await page.waitFor(`document.querySelectorAll('#panel-words .ll-item').length > 3`);
    const first = await page.eval(`(() => { const item = document.querySelector('#panel-words .ll-item'); return [item.querySelector('.ll-word').textContent, item.querySelector('.ll-level').textContent, item.querySelector('.ll-count').textContent, item.querySelector('mark').textContent]; })()`);
    assert.deepEqual(first, ['resilient', 'C1', 'used 2 times', 'resilient'], 'the word used most often comes first');
    const listed = await page.eval(`[...document.querySelectorAll('#panel-words .ll-word')].map((w) => w.textContent)`);
    assert.ok(!listed.includes('vocabulary') && !listed.includes('remember'), 'saved words are not suggested');

    await page.eval(`document.querySelector('#panel-words .ll-item input').click(), true`);
    assert.equal(await page.eval(`document.querySelector('#panel-words .ll-save').textContent`), 'Save 1 word');
    await page.eval(`document.querySelector('#panel-words .ll-save').click(), true`);
    const status = await page.waitFor(`(() => { const s = document.querySelector('#panel-words .ll-status'); return s && /^Saved/.test(s.textContent) && s.textContent; })()`, 30000);
    assert.match(status, /^Saved 1 word/);
    await page.waitFor(`[...document.querySelectorAll('.word-item strong')].some((s) => s.textContent === 'resilient')`, 10000);
    assert.ok(!(await page.eval(`[...document.querySelectorAll('#panel-words .ll-word')].some((w) => w.textContent === 'resilient')`)), 'a saved word leaves the list');
  });

  test('page colours change and are remembered', async () => {
    await page.eval(`document.querySelector('#display-toggle').click(), document.querySelector('[data-theme-choice="dark"]').click(), true`);
    assert.equal(await page.eval('document.documentElement.dataset.theme'), 'dark');
    await page.eval(`document.querySelector('[data-theme-choice="light"]').click(), true`);
    assert.equal(await page.eval('document.documentElement.dataset.theme || "light"'), 'light');
  });

  test('double-clicking a word opens the save form with its sentence', async () => {
    const find = (scroll) => `(() => {
      const walker = document.createTreeWalker(document.querySelector('.page[data-page-number="1"] .textLayer'), NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = n.data.indexOf('powerful');
        if (i < 0) continue;
        ${scroll ? "n.parentElement.scrollIntoView({ block: 'center' });" : ''}
        const r = document.createRange(); r.setStart(n, i + 2); r.setEnd(n, i + 4);
        const b = r.getBoundingClientRect();
        return [b.left + b.width / 2, b.top + b.height / 2];
      }
      return null;
    })()`;
    assert.ok(await page.eval(find(true)), 'found the word on the page');
    await sleep(600);
    const point = await page.eval(find(false));
    await page.click(point[0], point[1], 2);
    await page.waitFor(`document.querySelector('.sf-card') && !document.querySelector('.sf-card').hidden && document.querySelector('.sf-card').offsetHeight > 0`);
    const text = await page.eval(`document.querySelector('.sf-card').innerText`);
    assert.match(text, /powerful/);
    await page.key('Escape');
  });

  test('the save form says when the dictionary cannot be reached, tries again, and keeps a typed meaning', async () => {
    const card = `document.querySelector('.sf-card')`;
    const open = async () => {
      const point = await page.eval(`(() => {
        const walker = document.createTreeWalker(document.querySelector('.page[data-page-number="1"] .textLayer'), NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const i = n.data.indexOf('powerful');
          if (i < 0) continue;
          const r = document.createRange(); r.setStart(n, i + 2); r.setEnd(n, i + 4);
          const b = r.getBoundingClientRect();
          return [b.left + b.width / 2, b.top + b.height / 2];
        }
      })()`);
      await page.click(point[0], point[1], 2);
      await page.waitFor(`!${card}.hidden`);
    };

    // The background answers that no dictionary service was in reach.
    await page.eval(`(() => {
      window.__send = chrome.runtime.sendMessage;
      chrome.runtime.sendMessage = (message) => (message.type === 'LOOKUP' ? Promise.resolve({ ok: true, data: { term: message.term, definitions: [], partsOfSpeech: [], unavailable: true } }) : window.__send.call(chrome.runtime, message));
      return true;
    })()`);
    await open();
    await page.waitFor(`/could not be reached/.test(${card}.querySelector('.sf-suggest').innerText)`);
    assert.equal(await page.eval(`${card}.querySelector('.sf-related').hidden`), true);

    // Back in reach: Try again looks the word up.
    await page.eval(`chrome.runtime.sendMessage = window.__send, true`);
    await page.eval(`${card}.querySelector('.sf-suggest .sf-link').click(), true`);
    await page.waitFor(`!!${card}.querySelector('.sf-chip')`, 15000);

    // A click outside the form closes it without losing a meaning the learner typed.
    await page.eval(`(() => { const m = ${card}.querySelector('textarea'); m.value = 'my own meaning'; m.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await page.click(300, 700);
    await page.waitFor(`${card}.hidden`);
    await open();
    await page.waitFor(`!!${card}.querySelector('.sf-chip')`, 15000);
    assert.equal(await page.eval(`${card}.querySelector('textarea').value`), 'my own meaning', 'a suggestion does not replace what the learner typed');
    await page.key('Escape');
  });

  test('the library shows the PDF with its cover, and opens it again at the page left last time', async () => {
    const pageNumber = `document.querySelector('#page-input').value`;
    await page.eval(`document.querySelector('#next-page').click(), true`);
    await page.waitFor(`${pageNumber} === '2'`);
    await page.eval(`document.querySelector('.library').click(), true`);
    await page.waitFor(`location.pathname.endsWith('/text.html') && !!document.querySelector('#book-list .cover img')`);
    const card = await page.eval(`document.querySelector('#book-list .book').innerText`);
    assert.match(card, /Learning Words from Real English/);
    assert.match(card, /PDF/);
    assert.match(card, /Page 2 of 2/);

    await page.eval(`document.querySelector('.book-open').click(), true`);
    await page.waitFor(`document.querySelector('#screen').hidden && document.querySelectorAll('.page .textLayer span').length > 10`, 20000);
    await page.waitFor(`${pageNumber} === '2'`);
  });

  test('a PDF without a kept copy asks for the file, and a removed one leaves nothing behind', async () => {
    const list = page.eval(`chrome.storage.local.get('readerRecent')`);
    const { id } = (await list).readerRecent[0];
    await page.goto((await page.eval(`location.href.split('?')[0]`)) + '?local=gone');
    await page.waitFor(`/Please choose this PDF again/.test(document.querySelector('.screen-card')?.innerText)`);
    await page.eval(`document.querySelector('.library').click(), true`);
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 1`);
    await page.eval(`document.querySelector('#book-list .danger').click(), true`);
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 0`);
    await page.eval(`document.querySelector('#toast-undo').click(), true`);
    await page.waitFor(`!!document.querySelector('#book-list .cover img')`);
    assert.equal(await page.eval(`import('/src/reader/recent.js').then(async (m) => (await (await m.loadLocalFile(${JSON.stringify(id)})).slice(0, 5).text()))`), '%PDF-', 'Undo brings the copy back');
    await page.eval(`document.querySelector('#book-list .danger').click(), true`);
    await page.waitFor(`document.querySelectorAll('#book-list .book').length === 0`);
    const left = await page.eval(`import('/src/reader/recent.js').then(async (m) => [await m.loadLocalFile(${JSON.stringify(id)}), (await m.pdfCover(${JSON.stringify(id)})) ?? null, (await m.listRecent()).length])`);
    assert.deepEqual(left, [null, null, 0]);
  });

  test('a new PDF opens when the library is full, and is not added in place of another', async () => {
    const full = Array.from({ length: 20 }, (_, i) => ({ id: `https://example.com/${i}.pdf`, kind: 'url', url: `https://example.com/${i}.pdf`, name: `${i}.pdf`, title: `PDF ${i}`, page: 1, pages: 3, openedAt: i }));
    await page.eval(`chrome.storage.local.set({ readerRecent: ${JSON.stringify(full)} })`);
    await dropSamplePdf(page);
    await page.waitFor(`/Your library holds 20 PDFs/.test(document.querySelector('#toast').textContent)`);
    const { readerRecent } = await page.eval(`chrome.storage.local.get('readerRecent')`);
    assert.deepEqual(readerRecent.map((pdf) => pdf.id), full.map((pdf) => pdf.id));
    assert.equal(await page.eval(`import('/src/reader/recent.js').then((m) => m.listRecent().then(() => new Promise((resolve) => { const open = indexedDB.open('lingolens-reader'); open.onsuccess = () => { const all = open.result.transaction('files').objectStore('files').getAllKeys(); all.onsuccess = () => resolve(all.result.length); }; })))`), 0, 'no copy is left behind');
  });

  test('no errors were logged', () => {
    assert.deepEqual(page.errors(), []);
  });
});
