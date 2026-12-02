import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { seedWords, skipReason, startBrowser } from './setup.mjs';

describe('Review page', { skip: skipReason }, () => {
  let session;

  before(async () => {
    session = await startBrowser();
    const setup = await session.page('src/review/review.html');
    await setup.waitFor('document.readyState === "complete"');
    await seedWords(setup);
    await setup.close();
  });
  after(() => session?.close());

  test('shows due words first, then new words, and moves on after an answer', async () => {
    const page = await session.page('src/review/review.html');
    await page.waitFor(`!document.querySelector('#card').hidden`);
    assert.equal(await page.eval(`document.querySelector('#card-word').textContent`), 'vocabulary');
    assert.equal(await page.eval(`document.querySelector('#card-ipa').textContent.trim()`), '/vəˈkæbjələri/');
    assert.equal(await page.eval(`document.querySelector('#progress').textContent`), '3 words left');

    await page.key(' ', { code: 'Space', text: ' ' });
    await page.waitFor(`!document.querySelector('#answer').hidden`);
    assert.equal(await page.eval(`document.querySelector('#card-meaning').textContent`), 'the words a person knows');
    await page.key('3', { code: 'Digit3', text: '3' });
    await page.waitFor(`document.querySelector('#card-word').textContent === 'remember'`);
    assert.deepEqual(page.errors(), []);
    await page.close();
  });

  test('reviews only the words passed from the PDF reader', async () => {
    const page = await session.page('src/review/review.html?from=Sample&w=take%20into%20account&w=context');
    await page.waitFor(`!document.querySelector('#card').hidden || !document.querySelector('#notice').hidden`);
    assert.equal(await page.eval(`document.querySelector('#focus-from').textContent`), 'Words from Sample');
    assert.equal(await page.eval(`document.querySelector('#card-word').textContent`), 'take into account', 'the known word "context" is left out');
    assert.equal(await page.eval(`document.querySelector('#progress').textContent`), '1 word left');
    await page.close();
  });
});
