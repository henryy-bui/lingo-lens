import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/*
 * Udemy needs a paid course and a signed in account, so this runs against a local page shaped
 * like a Udemy lecture: a video, Udemy's subtitle text, lecture data and a WebVTT subtitle file.
 */
describe('Udemy subtitle bar', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;
  let page;

  const inBar = (expression) => `(() => { const root = document.querySelector('lingolens-udemy')?.shadowRoot; return root ? ${expression} : null; })()`;

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { udemy: true, levelMarks: '', hideNativeCaptions: true });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.filter((x) => x.id.startsWith('lingolens-udemy')).length === 2)`);
    page = await session.browser.open(`${server.origin}/udemy-lecture.html`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('shows the current subtitle line from the WebVTT file, with saved words marked', async () => {
    const text = await page.waitFor(inBar(`root.querySelector('.bar:not(.empty)')?.textContent`));
    assert.equal(text, 'In this lecture we will remember the most profound');
    assert.deepEqual(await page.eval(inBar(`[...root.querySelectorAll('.w.known')].map((w) => w.textContent)`)), ['remember']);
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('[data-purpose="captions-cue-text"]')).visibility`), 'hidden', "Udemy's own subtitles are hidden");
  });

  test('clicking a word pauses the video and opens the save form with the whole sentence', async () => {
    assert.equal(await page.eval(`document.querySelector('video').paused`), false);
    const point = await page.eval(inBar(`(() => { const w = [...root.querySelectorAll('.w')].find((x) => x.textContent === 'profound'); const r = w.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    await page.click(point[0], point[1]);
    await page.waitFor(inBar(`!!root.querySelector('.sf-card') && !root.querySelector('.sf-card').hidden`));
    assert.equal(await page.eval(`document.querySelector('video').paused`), true);
    const card = await page.eval(inBar(`root.querySelector('.sf-card').innerText`));
    assert.match(card, /profound/);
    assert.match(card, /In this lecture we will remember the most profound ideas about learning, and take into account your goals\./);

    await page.key('Escape');
    await page.waitFor(inBar(`root.querySelector('.sf-card').hidden`));
    await page.waitFor(`!document.querySelector('video').paused`);
  });

  test('marks harder words when level marks are on', async () => {
    await setSettings(popup, { levelMarks: 'C1' });
    const marked = await page.waitFor(inBar(`(() => { const l = [...root.querySelectorAll('.w.lvl')].map((w) => w.textContent); return l.length && l; })()`));
    assert.deepEqual(marked, ['profound']);
  });

  test('turning Udemy off removes the bar from new pages', async () => {
    await setSettings(popup, { udemy: false });
    await page.waitFor(`!document.querySelector('lingolens-udemy')?.isConnected`);
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => !s.some((x) => x.id.startsWith('lingolens-udemy')))`);
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
