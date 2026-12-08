import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/*
 * Coursera needs an account and an enrolled course, so this runs against a local page shaped like
 * a Coursera lecture: a video.js player whose video has one <track> element for each language.
 */
describe('Coursera subtitle bar', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;
  let page;

  /** The subtitle files asked from the server so far. */
  const subtitleFiles = () => [...new Set(server.requests.filter((path) => path.endsWith('.vtt')))].sort();
  const inBar = (expression) => `(() => { const root = document.querySelector('lingolens-coursera')?.shadowRoot; return root ? ${expression} : null; })()`;

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { coursera: true, levelMarks: '', hideNativeCaptions: true, dualSubtitles: true, meaningLang: 'en' });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.map((x) => x.id).join() === 'lingolens-coursera')`);
    page = await session.browser.open(`${server.origin}/coursera-lecture.html`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('shows the line from the English track, with saved words marked, and hides the player\'s own subtitles', async () => {
    const text = await page.waitFor(inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent`));
    assert.equal(text, 'In this lecture we will remember the most profound');
    assert.deepEqual(await page.eval(inBar(`[...root.querySelectorAll('.w.known')].map((w) => w.textContent)`)), ['remember']);
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('.vjs-text-track-display')).visibility`), 'hidden');
    assert.equal(await page.eval(`document.querySelector('lingolens-coursera').parentElement.className`), 'video-js vjs-fluid', 'the bar sits inside the player');
    assert.equal(await page.eval(`!!document.querySelector('lingolens-udemy')`), false, 'the Udemy bar stays off');
    assert.deepEqual(subtitleFiles(), ['/captions-en.vtt'], 'the other languages are not downloaded');
  });

  test('clicking a word opens the save form with the whole sentence and a link to the moment', async () => {
    const point = await page.eval(inBar(`(() => { const w = [...root.querySelectorAll('.w')].find((x) => x.textContent === 'profound'); const r = w.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    await page.click(point[0], point[1]);
    await page.waitFor(inBar(`!!root.querySelector('.sf-card') && !root.querySelector('.sf-card').hidden`));
    assert.equal(await page.eval(`document.querySelector('video').paused`), true);
    const card = await page.eval(inBar(`root.querySelector('.sf-card').innerText`));
    assert.match(card, /In this lecture we will remember the most profound ideas about learning, and take into account your goals\./);
    await page.key('Escape');
    await page.waitFor(inBar(`root.querySelector('.sf-card').hidden`));
  });

  test("the translation under the line comes from the lecture's own subtitles in the learner's language", async () => {
    await setSettings(popup, { meaningLang: 'vi' });
    const text = await page.waitFor(inBar(`root.querySelector('.trans')?.textContent`));
    assert.equal(text, 'Trong bài giảng này, chúng ta sẽ ghi nhớ những điều sâu sắc nhất');
    assert.deepEqual(subtitleFiles(), ['/captions-en.vtt', '/captions-vi.vtt']);
    await setSettings(popup, { meaningLang: 'en' });
  });

  test('turning Coursera off removes the bar', async () => {
    await setSettings(popup, { coursera: false });
    await page.waitFor(`!document.querySelector('lingolens-coursera')?.isConnected`);
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => !s.some((x) => x.id.startsWith('lingolens-coursera')))`);
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('.vjs-text-track-display')).visibility`), 'visible');
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
