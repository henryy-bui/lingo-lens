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

  test('near the top of the window the meaning is shown below the word, not cut off above it', async () => {
    const tipBox = `(() => {
      const t = document.querySelector('lingolens-root')?.shadowRoot?.querySelector('.tip');
      if (!t || t.hidden) return null;
      const b = t.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
    })()`;
    // Scroll until the word is on the first line of the window.
    const word = await page.eval(`(() => {
      document.body.style.paddingBottom = '2000px';
      const range = () => [...CSS.highlights.get('lingolens-learning')].find((x) => x.toString() === 'remember').getBoundingClientRect();
      scrollBy(0, range().top - 4);
      const b = range();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, top: b.top, bottom: b.bottom };
    })()`);
    assert.ok(word.top < 20, 'the word is at the top of the window');
    await page.waitFor(`${tipBox} === null`); // scrolling hides the tooltip
    await page.hover(word.x + 1, word.y);
    const box = await page.waitFor(tipBox);
    assert.ok(box.top >= word.bottom, `the tooltip starts below the word: ${JSON.stringify({ box, word })}`);
    assert.ok(box.left >= 0 && box.right <= (await page.eval(`document.documentElement.clientWidth`)), 'and stays between the sides');
    await page.eval(`(() => { document.body.style.paddingBottom = ''; scrollTo(0, 0); return true; })()`);
  });

  test('words added later by the page are highlighted too', async () => {
    await page.eval(`document.querySelector('#later').textContent = 'I will always remember this.', true`);
    await page.waitFor(`(CSS.highlights.get('lingolens-learning')?.size || 0) === 5`);
  });

  test('a very long page is marked to the end, even while the page keeps changing, and tidied when text leaves', async () => {
    // A clock that changes ten times a second must not keep putting the scan off.
    await page.eval(`(() => {
      const clock = document.createElement('p');
      clock.id = 'clock';
      document.body.append(clock);
      window.__tick = setInterval(() => (clock.textContent = 'It is ' + Date.now()), 100);
      const box = document.createElement('div');
      box.id = 'long';
      box.innerHTML = '<p>Learners who remember new words meet them again and again.</p>'.repeat(8000);
      document.body.append(box);
      return true;
    })()`);
    await page.waitFor(`(CSS.highlights.get('lingolens-learning')?.size || 0) === 8005`, 20000);
    await page.eval(`clearInterval(window.__tick), document.querySelector('#clock').remove(), document.querySelector('#long').remove(), true`);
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

  test('the save form stays on screen when it grows next to a word at the bottom', async () => {
    await setSettings(popup, { webButton: true });
    await sleep(300);
    const point = await page.eval(`(() => {
      const p = document.createElement('p');
      p.textContent = 'where the evaluator decides whether further searches are warranted.';
      p.style.cssText = 'position: fixed; left: 40px; bottom: 30px; margin: 0;';
      document.body.append(p);
      const r = document.createRange();
      const i = p.textContent.indexOf('further');
      r.setStart(p.firstChild, i);
      r.setEnd(p.firstChild, i + 7);
      const b = r.getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    })()`);
    await page.click(point[0], point[1], 2);
    const root = `document.querySelector('lingolens-root').shadowRoot`;
    const bubble = await page.waitFor(`(() => { const b = ${root}.querySelector('.bubble'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await page.click(bubble[0], bubble[1]);
    await page.waitFor(`(() => { const c = ${root}.querySelector('.sf-card'); return !!c && !c.hidden && c.offsetHeight > 0; })()`);
    // Dictionary results make the form taller after it opens; a taller form must move up, not off the screen.
    await page.eval(`${root}.querySelector('.sf-card').style.paddingBottom = '220px', true`);
    await page.waitFor(`(() => { const r = ${root}.querySelector('.sf-card').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`, 3000);
    // Pressing inside the form keeps it open, and pressing anywhere else on the page closes it.
    const inside = await page.eval(`(() => { const r = ${root}.querySelector('.sf-status').getBoundingClientRect(); return [r.left + 5, r.top + 5]; })()`);
    await page.click(inside[0], inside[1]);
    await sleep(150);
    assert.equal(await page.eval(`${root}.querySelector('.sf-card').hidden`), false);
    await page.click(900, 20);
    await page.waitFor(`${root}.querySelector('.sf-card').hidden`, 3000);
    await setSettings(popup, { webButton: false });
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
