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
    assert.equal(await page.eval(`document.querySelector('#recent').hidden`), true);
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
    await page.waitFor(`!document.querySelector('#library-view').hidden && document.querySelectorAll('.recent-item').length === 1`);
    assert.match(await page.eval(`document.querySelector('.recent-open').innerText`), /^Good learners remember new vocabulary by reading a\.\.\.\n27 words, added on /);
    await page.reload();
    await page.waitFor(`document.querySelectorAll('.recent-item').length === 1`);
    await page.eval(`document.querySelector('.recent-item .danger').click(), true`);
    await page.waitFor(`document.querySelector('#recent').hidden`);
    assert.deepEqual((await page.eval(`chrome.storage.local.get('pastedTexts')`)).pastedTexts, []);
  });

  test('no errors were logged', async () => {
    assert.deepEqual(page.errors(), []);
  });
});
