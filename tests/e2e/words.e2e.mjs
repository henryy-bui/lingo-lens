import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readWords, seedWords, skipReason, startBrowser } from './setup.mjs';

/*
 * The My words page. Google Sheets cannot be reached in a browser test, so a new meaning waits on
 * this computer and a word cannot be deleted. Both wait for the silent sign in to give up first. Deleting a row is covered by tests/vocabulary.test.mjs.
 */
describe('My words page', { skip: skipReason }, () => {
  let session;
  let page;

  const words = () => page.eval(`[...document.querySelectorAll('.row-word')].map((el) => el.firstChild.textContent)`);
  const choose = (id, value) => page.eval(`(() => { const s = document.querySelector('#${id}'); s.value = '${value}'; s.dispatchEvent(new Event('change')); return true; })()`);
  const search = (text) => page.eval(`(() => { const q = document.querySelector('#query'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input')); return true; })()`);
  const open = (word) => page.eval(`[...document.querySelectorAll('.word-row')].find((row) => row.querySelector('.row-word').firstChild.textContent === '${word}').click(), true`);
  const press = (label) => page.eval(`[...document.querySelectorAll('.details button')].find((b) => b.textContent === '${label}').click(), true`);

  before(async () => {
    session = await startBrowser();
    page = await session.page('src/words/words.html');
    await page.waitFor(`document.readyState === 'complete'`);
    await seedWords(page);
    await page.reload();
    await page.waitFor(`document.querySelectorAll('.word-row').length === 4`);
  });
  after(() => session?.close());

  test('lists every saved word, the newest first, with its status', async () => {
    assert.deepEqual(await words(), ['take into account', 'remember', 'vocabulary', 'context']);
    assert.match(await page.eval(`document.querySelector('#count').textContent`), /^4 words\. Open your Google Sheet$/);
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('.word-item')].map((li) => li.querySelector('.tag').textContent)`), ['Not started', 'Not started', 'Learning', 'Known']);
    assert.equal(await page.eval(`document.querySelectorAll('.word-item')[2].querySelector('.tag.due').textContent`), 'Due today');
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/words.png`);
  });

  test('the search box and the filters narrow the list', async () => {
    await search('mind');
    await page.waitFor(`document.querySelectorAll('.word-row').length === 1`);
    assert.deepEqual(await words(), ['remember'], 'found by its meaning');
    assert.match(await page.eval(`document.querySelector('#count').textContent`), /^1 of 4 words/);
    await search('zzz');
    await page.waitFor(`!document.querySelector('#empty').hidden`);
    await search('');
    await choose('status', 'known');
    assert.deepEqual(await words(), ['context']);
    await choose('status', 'due');
    assert.deepEqual(await words(), ['vocabulary']);
    await choose('status', 'all');
    await choose('sort', 'az');
    assert.deepEqual(await words(), ['context', 'remember', 'take into account', 'vocabulary']);
    await choose('sort', 'newest');
  });

  test('a word opens to show its details, and can be marked as known and brought back', async () => {
    await open('vocabulary');
    await page.waitFor(`!!document.querySelector('.details')`);
    assert.match(await page.eval(`document.querySelector('.details').innerText`), /\/vəˈkæbjələri\/[\s\S]*the words a person knows[\s\S]*youtube\.com\/watch[\s\S]*Saved on 2026-11-20\. Due today\./);
    assert.equal(await page.eval(`document.querySelector('.details .listen').getAttribute('aria-label')`), 'Listen to vocabulary', 'a speaker button reads the word aloud');
    assert.ok(await page.eval(`!!document.querySelector('.details .listen svg') && document.querySelector('.details .listen').textContent === ''`));
    await press('Mark as known');
    await page.waitFor(`document.querySelector('.word-item.open .tag')?.textContent === 'Known'`);
    const known = (await readWords(page)).entries.find((entry) => entry.key === 'vocabulary');
    assert.equal(known.status, 'known');
    assert.ok(known.due > '2026-12-08', 'with a date for its next check');
    await page.waitFor(`[...document.querySelectorAll('.details button')].some((b) => b.textContent === 'Review again' && !b.disabled)`);
    await press('Review again');
    await page.waitFor(`document.querySelector('.word-item.open .tag')?.textContent === 'Learning'`);
    assert.equal(await page.eval(`document.querySelector('.word-item.open .tag.due')?.textContent`), 'Due today', 'a word brought back is due today, not on the day of its check');
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/words-open.png`);
  });

  test('a new meaning is shown at once, and an empty one is refused', async () => {
    await page.waitFor(`[...document.querySelectorAll('.details button')].some((b) => b.textContent === 'Edit meaning' && !b.disabled)`);
    await press('Edit meaning');
    await page.waitFor(`!!document.querySelector('.edit-form textarea')`);
    assert.equal(await page.eval(`document.querySelector('.edit-form textarea').value`), 'the words a person knows');
    await page.eval(`(() => { document.querySelector('.edit-form textarea').value = '  '; document.querySelector('.edit-form').requestSubmit(); return true; })()`);
    await page.waitFor(`/Please write a meaning/.test(document.querySelector('.details .problem')?.textContent || '')`);
    await page.eval(`(() => { document.querySelector('.edit-form textarea').value = 'all the words someone knows'; document.querySelector('.edit-form input').value = 'noun'; document.querySelector('.edit-form').requestSubmit(); return true; })()`);
    await page.waitFor(`document.querySelector('.word-item.open .row-meaning')?.textContent === 'all the words someone knows'`, 60000);
    assert.equal((await readWords(page)).entries.find((entry) => entry.key === 'vocabulary').meaning, 'all the words someone knows');
  });

  test('the examples of a word can be changed, removed and added to', async () => {
    await page.waitFor(`[...document.querySelectorAll('.details button')].some((b) => b.textContent === 'Edit examples' && !b.disabled)`, 60000);
    await press('Edit examples');
    await page.waitFor(`/Google Sheet, which could not be reached/.test(document.querySelector('.details .problem')?.textContent || '')`, 60000);
    assert.ok(await page.eval(`!document.querySelector('.examples-form')`), 'without the sheet there is nothing to edit');

    // Google Sheets cannot be reached here, so the worker's two answers are played by the page.
    await page.eval(`(() => {
      const real = chrome.runtime.sendMessage.bind(chrome.runtime);
      window.sentExamples = null;
      chrome.runtime.sendMessage = (message) => {
        if (message.type === 'READ_EXAMPLES') return Promise.resolve({ ok: true, data: { word: 'vocabulary', examples: ['First one.', 'Second one.', 'Third one.', 'Fourth one.'] } });
        if (message.type === 'SET_EXAMPLES') { window.sentExamples = message; return Promise.resolve({ ok: true, data: { status: 'examples', word: 'vocabulary', examples: message.examples.filter((text) => text.trim()) } }); }
        return real(message);
      };
      return true;
    })()`);
    await press('Edit examples');
    await page.waitFor(`document.querySelectorAll('.examples-form textarea').length === 4`);
    assert.equal(await page.eval(`document.querySelector('.examples-form .detail-label').textContent`), 'Examples (4)', 'every example, not only the newest three');
    const type = (index, text) => page.eval(`(() => { const box = document.querySelectorAll('.examples-form textarea')[${index}]; box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input')); return true; })()`);
    await type(0, 'First one, corrected.');
    await page.eval(`document.querySelector('[aria-label="Remove example 2"]').click(), true`);
    await page.waitFor(`document.querySelectorAll('.examples-form textarea').length === 3`);
    await press('Add an example');
    await page.waitFor(`document.querySelectorAll('.examples-form textarea').length === 4 && document.activeElement === document.querySelectorAll('.examples-form textarea')[3]`);
    assert.equal(await page.eval(`document.querySelector('.examples-form textarea').value`), 'First one, corrected.', 'what was typed is kept when the list is drawn again');
    await type(3, 'One of my own.');
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/words-examples.png`);
    await page.eval(`document.querySelector('.examples-form').requestSubmit(), true`);
    await page.waitFor(`!document.querySelector('.examples-form') && /Saved 4 examples/.test(document.querySelector('#toast').textContent)`);
    const sent = await page.eval(`window.sentExamples`);
    assert.deepEqual(sent.examples, ['First one, corrected.', 'Third one.', 'Fourth one.', 'One of my own.']);
    assert.deepEqual(sent.expected, ['First one.', 'Second one.', 'Third one.', 'Fourth one.'], 'with the list as it was read, to notice a change in the sheet');
    assert.equal(sent.key, 'vocabulary');
    await page.reload();
    await page.waitFor(`document.querySelectorAll('.word-row').length === 4`);
    await open('vocabulary');
  });

  test('deleting asks first, and keeps the word when Google Sheets cannot be reached', async () => {
    await page.waitFor(`[...document.querySelectorAll('.details button')].some((b) => b.textContent === 'Delete' && !b.disabled)`, 60000);
    await press('Delete');
    await page.waitFor(`!!document.querySelector('.confirm')`);
    assert.match(await page.eval(`document.querySelector('.confirm p').textContent`), /^Delete "vocabulary"\? Its row leaves your Google Sheet/);
    await press('Keep it');
    await page.waitFor(`!document.querySelector('.confirm')`);
    await press('Delete');
    await page.waitFor(`!!document.querySelector('.confirm')`);
    await press('Delete this word');
    await page.waitFor(`/could not be deleted/.test(document.querySelector('.details .problem')?.textContent || '')`, 60000);
    assert.equal((await words()).length, 4, 'the word is still listed');
  });

  test('a long list is shown fifty words to a page, with page buttons', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ key: `word${i}`, word: `word${i}`, meaning: `meaning ${i}`, type: 'noun', status: '', row: i + 2, added: '2026-11-01', sources: [], examples: 0 }));
    await seedWords(page, many);
    await page.reload();
    await page.waitFor(`document.querySelectorAll('.word-row').length === 50`);
    const pager = () => page.eval(`[...document.querySelector('#pager').children].map((el) => el.textContent + (el.getAttribute('aria-current') ? '*' : '') + (el.disabled ? '-' : ''))`);
    const go = (label) => page.eval(`[...document.querySelectorAll('#pager button')].find((b) => b.textContent === '${label}').click(), true`);
    assert.deepEqual(await pager(), ['Previous-', '1*', '2', '3', 'Next']);
    assert.match(await page.eval(`document.querySelector('#count').textContent`), /^120 words, showing 1 to 50/);
    assert.equal((await words())[0], 'word119', 'the newest first');

    await go('Next');
    assert.deepEqual(await pager(), ['Previous', '1', '2*', '3', 'Next']);
    assert.match(await page.eval(`document.querySelector('#count').textContent`), /showing 51 to 100/);
    assert.equal((await words())[0], 'word69');
    await go('3');
    assert.equal((await words()).length, 20);
    assert.deepEqual(await pager(), ['Previous', '1', '2', '3*', 'Next-']);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/words-pages.png`);

    await search('word11');
    await page.waitFor(`document.querySelectorAll('.word-row').length === 11`);
    assert.equal(await page.eval(`document.querySelector('#pager').hidden`), true, 'a search starts at the first page, and one page needs no buttons');
    await search('');
    await page.waitFor(`document.querySelectorAll('.word-row').length === 50`);
    assert.equal((await pager())[1], '1*');
  });

  test('no errors were logged', () => {
    assert.deepEqual(page.errors(), []);
  });
});
