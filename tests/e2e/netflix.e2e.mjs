import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/*
 * Netflix needs a paid account, so this runs against a local page shaped like Netflix's player: a
 * video, Netflix's own subtitle text, the player API and a manifest that lists TTML subtitle files.
 */
describe('Netflix subtitle bar', { skip: skipReason }, () => {
  let session;
  let server;
  let page;

  const inBar = (expression) => `(() => { const root = document.querySelector('lingolens-netflix')?.shadowRoot; return root ? ${expression} : null; })()`;

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    const popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { netflix: true, levelMarks: '', hideNativeCaptions: true, dualSubtitles: false, meaningLang: 'en' });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.filter((x) => x.id.startsWith('lingolens-netflix')).length === 2)`);
    page = await session.browser.open(`${server.origin}/netflix-watch.html`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('reads the English subtitle file listed in the manifest, without the descriptions of sounds', async () => {
    const text = await page.waitFor(inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent === 'We have to remember where we came from.' && root.querySelector('.bar .line').textContent`));
    assert.equal(text, 'We have to remember where we came from.', 'the whole line from the file, not the part on the video');
    assert.deepEqual(await page.eval(inBar(`[...root.querySelectorAll('.w.known')].map((w) => w.textContent)`)), ['remember']);
    assert.ok(server.requests.includes('/netflix-en.ttml'), 'the English subtitles were read');
    assert.ok(!server.requests.includes('/netflix-cc.ttml') && !server.requests.includes('/images.zip'), 'not the [CC] file or the image subtitles');
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('.player-timedtext')).visibility`), 'hidden', "Netflix's own subtitles are hidden");
  });

  test("the next line arrow moves the video with Netflix's player, not by setting currentTime", async () => {
    await page.eval(inBar(`root.querySelector('[aria-label="Play the next line"]').click()`));
    assert.deepEqual(await page.waitFor(`window.seeks.length && window.seeks`), [60001]);
    assert.ok((await page.eval(`document.querySelector('video').currentTime`)) < 60, 'the page script never set the time itself');
  });
});
