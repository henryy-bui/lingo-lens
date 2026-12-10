import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/*
 * The self check of the lecture bar (video-bar.js): when a lecture plays and no subtitle line is ever
 * found, the bar notes what it saw for "Copy diagnostics" on the Help page, so a learner can report
 * a problem on a real Udemy or Coursera course. The wait is made shorter in this copy of the extension.
 */
describe('Lecture bar self check', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;

  const subtitleProblems = () => popup.eval(`chrome.runtime.sendMessage({ type: 'GET_DIAGNOSTICS' }).then((res) => res.data.errors.filter((e) => e.where === 'Coursera subtitles'))`);

  before(async () => {
    server = await startServer();
    session = await startBrowser({ selfCheckSeconds: 2 });
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { coursera: true, meaningLang: 'en' });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.map((x) => x.id).join() === 'lingolens-coursera')`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('a lecture with subtitles notes nothing', async () => {
    const page = await session.browser.open(`${server.origin}/coursera-lecture.html`);
    await page.waitFor(`document.querySelector('video').currentTime > 3`);
    assert.deepEqual(await subtitleProblems(), []);
  });

  test('a lecture whose subtitles cannot be found notes what the bar saw, once, without links or text', async () => {
    const page = await session.browser.open(`${server.origin}/coursera-silent.html`);
    await page.waitFor(`document.querySelector('video').currentTime > 3`);
    await popup.waitFor(`chrome.runtime.sendMessage({ type: 'GET_DIAGNOSTICS' }).then((res) => res.data.errors.some((e) => e.where === 'Coursera subtitles'))`);
    const [problem, ...more] = await subtitleProblems();
    assert.equal(more.length, 0);
    assert.equal(
      problem.message,
      'No subtitle line after 2 seconds of playing (player matched: yes, subtitle files read: 0, subtitle files offered: 0, track elements: 0, text tracks: 0, site subtitles on screen: no, subtitles from the site script: no)'
    );
    await page.waitFor(`document.querySelector('video').currentTime > 5`);
    assert.equal((await subtitleProblems())[0].count || 1, 1, 'noted once per lecture');
  });
});
