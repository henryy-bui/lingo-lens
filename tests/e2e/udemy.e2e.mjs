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
    await setSettings(popup, { udemy: true, levelMarks: '', hideNativeCaptions: true, dualSubtitles: true, meaningLang: 'en' });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.filter((x) => x.id.startsWith('lingolens-udemy')).length === 2)`);
    page = await session.browser.open(`${server.origin}/udemy-lecture.html`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('shows the current subtitle line from the WebVTT file, with saved words marked', async () => {
    const text = await page.waitFor(inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent`));
    assert.equal(text, 'In this lecture we will remember the most profound');
    assert.equal(await page.eval(inBar(`root.querySelector('.bar').textContent`)), text, 'nothing else is in the bar when there is no translation');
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

  test("shows a translation under the line, from Udemy's own subtitles in the learner's language", async () => {
    assert.equal(await page.eval(inBar(`root.querySelector('.trans')`)), null, 'no translation for English');
    await setSettings(popup, { meaningLang: 'vi' });
    const text = await page.waitFor(inBar(`root.querySelector('.trans')?.textContent`));
    assert.equal(text, 'Trong bài giảng này, chúng ta sẽ ghi nhớ những điều sâu sắc nhất');
    assert.equal(await page.eval(inBar(`root.querySelector('.line').textContent`)), 'In this lecture we will remember the most profound', 'the English line stays the one to click');

    await setSettings(popup, { dualSubtitles: false });
    await page.waitFor(inBar(`!root.querySelector('.trans')`));
    await setSettings(popup, { dualSubtitles: true, meaningLang: 'en' });
  });

  test('lists the harder words of the lecture that are not saved yet', async () => {
    await page.waitFor(inBar(`!root.querySelector('.learn-btn').hidden`));
    await page.eval(inBar(`root.querySelector('.learn-btn').click()`));
    const words = await page.waitFor(inBar(`(() => { const w = [...root.querySelectorAll('.ll-word')].map((x) => x.textContent); return w.length && w; })()`));
    assert.deepEqual(words, ['profound'], 'remember and take into account are saved already');
    assert.equal(await page.eval(`document.querySelector('video').paused`), true, 'the video pauses while the list is open');
    assert.equal(await page.eval(inBar(`root.querySelector('.ll-jump').textContent`)), '0:00');
    await page.eval(inBar(`root.querySelector('.learn-close').click()`));
    await page.waitFor(inBar(`root.querySelector('.learn-panel').hidden`));
    await page.eval(`document.querySelector('video').play(), true`);
  });

  test('the panels are dark on a dark computer, and follow Appearance', async () => {
    const shots = process.env.LINGOLENS_SHOTS;
    const panel = inBar(`getComputedStyle(root.querySelector('.learn-panel')).backgroundColor`);
    const item = inBar(`getComputedStyle(root.querySelector('.ll-item')).backgroundColor`);
    await page.eval(inBar(`root.querySelector('.learn-btn').click()`));
    await page.waitFor(inBar(`!!root.querySelector('.ll-item')`));
    assert.equal(await page.eval(panel), 'rgb(255, 255, 255)');
    await page.prefersDark(true);
    await page.waitFor(inBar(`root.querySelector('.wrap').dataset.lvTheme === 'dark'`));
    assert.equal(await page.eval(panel), 'rgb(30, 34, 48)');
    assert.equal(await page.eval(item), 'rgb(30, 34, 48)', 'the Words to learn list follows');
    if (shots) await page.screenshot(`${shots}/udemy-learn-dark.png`);
    await setSettings(popup, { theme: 'light' });
    await page.waitFor(inBar(`root.querySelector('.wrap').dataset.lvTheme === 'light'`));
    assert.equal(await page.eval(panel), 'rgb(255, 255, 255)', 'Light wins over a dark computer');
    await setSettings(popup, { theme: 'auto' });
    await page.prefersDark(false);
    await page.waitFor(inBar(`root.querySelector('.wrap').dataset.lvTheme === 'light'`));
    await page.eval(inBar(`root.querySelector('.learn-close').click()`));
    await page.eval(`document.querySelector('video').play(), true`);
  });

  test('marks harder words when level marks are on', async () => {
    await setSettings(popup, { levelMarks: 'C1' });
    const marked = await page.waitFor(inBar(`(() => { const l = [...root.querySelectorAll('.w.lvl')].map((w) => w.textContent); return l.length && l; })()`));
    assert.deepEqual(marked, ['profound']);
  });

  test('reads the whole subtitle file when the player puts it on the video as a track', async () => {
    const trackPage = await session.browser.open(`${server.origin}/udemy-track.html`);
    try {
      const text = await trackPage.waitFor(inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent`));
      assert.equal(text, 'In this lecture we will remember the most profound');
      const point = await trackPage.eval(inBar(`(() => { const w = [...root.querySelectorAll('.w')].find((x) => x.textContent === 'profound'); const r = w.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
      await trackPage.click(point[0], point[1]);
      await trackPage.waitFor(inBar(`!!root.querySelector('.sf-card') && !root.querySelector('.sf-card').hidden`));
      assert.match(await trackPage.eval(inBar(`root.querySelector('.sf-card').innerText`)), /ideas about learning, and take into account your goals\./, 'the next line is known, so the whole sentence is saved');
      await trackPage.key('Escape');
      assert.deepEqual(trackPage.errors(), []);
    } finally {
      await trackPage.close();
    }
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
