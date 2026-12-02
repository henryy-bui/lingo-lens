import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

const sizes = `(() => Object.fromEntries(['learning', 'known', 'b1', 'b2', 'c1', 'c2'].map((n) => [n, CSS.highlights.get('lingolens-' + n)?.size || 0])))()`;

describe('Highlighting on websites', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;
  let page;

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { webHighlight: true, levelMarks: '' });
    // The background registers the website script once the setting changes.
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.length > 0)`);
    page = await session.browser.open(`${server.origin}/article.html`);
    await page.waitFor(`document.readyState === 'complete'`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('highlights saved words, their forms and phrases, but not text boxes', async () => {
    const counts = await page.waitFor(`(() => { const s = ${sizes}; return s.learning >= 3 && s; })()`);
    // vocabulary (twice), remember, take into account: learning. context: known.
    assert.equal(counts.learning, 4, JSON.stringify(counts));
    assert.equal(counts.known, 1, JSON.stringify(counts));
    const words = await page.eval(`[...CSS.highlights.get('lingolens-learning')].map((r) => r.toString())`);
    assert.deepEqual(words.sort(), ['remember', 'take into account', 'vocabulary', 'vocabulary']);
    assert.equal(await page.eval(`document.querySelector('style') ? [...document.querySelectorAll('style')].some((s) => s.textContent.includes('lingolens-learning')) : false`), true);
  });

  test('pointing at a highlighted word shows its meaning', async () => {
    const point = await page.eval(`(() => {
      const r = [...CSS.highlights.get('lingolens-learning')].find((x) => x.toString() === 'remember');
      const b = r.getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    })()`);
    await page.hover(point[0], point[1]);
    const text = await page.waitFor(`(() => { const t = document.querySelector('lingolens-root')?.shadowRoot?.querySelector('.tip'); return t && !t.hidden && t.textContent; })()`);
    assert.match(text, /remember/);
    assert.match(text, /keep something in your mind/);
  });

  test('words added later by the page are highlighted too', async () => {
    await page.eval(`document.querySelector('#later').textContent = 'I will always remember this.', true`);
    await page.waitFor(`(CSS.highlights.get('lingolens-learning')?.size || 0) === 5`);
  });

  test('level marks colour harder words when that setting is on', async () => {
    await setSettings(popup, { levelMarks: 'C1' });
    const counts = await page.waitFor(`(() => { const s = ${sizes}; return s.c1 + s.c2 > 0 && s; })()`);
    assert.equal(counts.b1, 0);
    const marked = await page.eval(`[...CSS.highlights.get('lingolens-c1'), ...CSS.highlights.get('lingolens-c2')].map((r) => r.toString())`);
    for (const word of ['scrutiny', 'profound', 'meticulous']) assert.ok(marked.includes(word), `${word} in ${marked}`);
    assert.ok(!marked.includes('indispensable'), 'B2 words are below the chosen level');
    await setSettings(popup, { levelMarks: '' });
    await page.waitFor(`(CSS.highlights.get('lingolens-c1')?.size || 0) === 0`);
  });

  test('turning a site off removes the highlights', async () => {
    await setSettings(popup, { disabledSites: ['127.0.0.1'] });
    await page.waitFor(`!CSS.highlights.has('lingolens-learning')`);
    await setSettings(popup, { disabledSites: [] });
    await page.waitFor(`(CSS.highlights.get('lingolens-learning')?.size || 0) === 5`);
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
