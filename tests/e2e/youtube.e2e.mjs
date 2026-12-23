import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sleep } from './chrome.mjs';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/*
 * The real YouTube cannot be used in a test, so this runs the YouTube scripts on a local page
 * shaped like a watch page: a player, a video and the subtitle text YouTube draws on screen.
 * It covers what YouTube shares with Udemy (src/content/video-shared.js): the words of a line,
 * the marks on saved words and the save form.
 */
describe('YouTube subtitle bar', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;
  let page;

  const inBar = (expression) => `(() => { const root = document.querySelector('#lv-host')?.shadowRoot; return root ? ${expression} : null; })()`;
  const manifest = JSON.parse(readFileSync(new URL('../../manifest.json', import.meta.url), 'utf8'));
  const scripts = manifest.content_scripts.find((entry) => entry.js.includes('src/content/youtube.js')).js;

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { enabled: true, levelMarks: '', dualSubtitles: false, meaningLang: 'en' });
    page = await session.browser.open(`${server.origin}/article.html`);
    await page.eval(`(() => {
      history.replaceState(null, '', '/watch?v=abcdefghijk');
      const player = document.createElement('div');
      player.id = 'movie_player';
      player.style.cssText = 'position: fixed; left: 0; top: 0; width: 960px; height: 540px;';
      const video = document.createElement('video');
      video.className = 'html5-main-video';
      const captions = document.createElement('div');
      captions.className = 'ytp-caption-window-container';
      const segment = document.createElement('span');
      segment.className = 'ytp-caption-segment';
      segment.textContent = 'we will remember the most profound ideas';
      captions.append(segment);
      player.append(video, captions);
      document.body.append(player);
    })()`);
    const injected = await popup.eval(`(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((t) => (t.url || '').includes('/watch?v=abcdefghijk'));
      if (!tab) return 'no tab';
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ${JSON.stringify(scripts)} });
      return 'ok';
    })()`);
    assert.equal(injected, 'ok');
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('shows the subtitle line as words, with saved words marked', async () => {
    const words = await page.waitFor(inBar(`(() => { const w = [...root.querySelectorAll('.line .w')].map((x) => x.textContent); return w.length >= 7 && w; })()`));
    assert.deepEqual(words, ['we', 'will', 'remember', 'the', 'most', 'profound', 'ideas']);
    assert.deepEqual(await page.eval(inBar(`[...root.querySelectorAll('.line .w.known')].map((w) => w.textContent)`)), ['remember']);
  });

  test('clicking a word opens the save form with the line as its example', async () => {
    const point = await page.eval(inBar(`(() => { const w = [...root.querySelectorAll('.line .w')].find((x) => x.textContent === 'profound'); const r = w.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    await page.click(point[0], point[1]);
    await page.waitFor(inBar(`!!root.querySelector('.sf-card') && !root.querySelector('.sf-card').hidden`));
    assert.equal(await page.eval(inBar(`root.querySelector('.sf-word').value`)), 'profound');
    assert.match(await page.eval(inBar(`root.querySelector('.sf-card').innerText`)), /we will remember the most profound ideas/);
    await page.key('Escape');
    await page.waitFor(inBar(`root.querySelector('.sf-card').hidden`));
  });

  test('A+ and A- change the text size, and the grip moves the bar and puts it back', async () => {
    const setting = async (key) => (await popup.eval(`chrome.storage.sync.get('settings')`)).settings[key];
    await page.eval(inBar(`root.querySelector('.size-btn.big').click()`));
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.subtitleSize === 115)`);
    await page.eval(inBar(`root.querySelector('.size-btn:not(.big):not(.practise)').click()`));
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.subtitleSize === 100)`);

    // youtube.css (not loaded on this test page) places the bar from these two values on its host.
    const place = `(() => { const style = document.querySelector('#lv-host').style; return [style.getPropertyValue('--lv-lift'), style.getPropertyValue('--lv-shift')].join(' '); })()`;
    const grip = await page.eval(inBar(`(() => { const r = root.querySelector('.grip').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    await page.drag(grip, [grip[0] + 40, grip[1] - 100]);
    assert.equal(await page.eval(place), '100px 40px');
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.subtitleLift > 0)`);
    const lift = await setting('subtitleLift');
    assert.ok(lift > 0.15 && lift < 0.22, `the place is kept as a share of the player (${lift})`);
    assert.ok((await setting('subtitleShift')) > 0.03);

    await page.eval(inBar(`root.querySelector('.grip').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`));
    await page.waitFor(`${place} === '0px 0px'`);
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.subtitleLift === 0)`);
    assert.equal(await setting('subtitleShift'), 0);
  });

  test('the save form opens under a bar that was moved to the top, and the bar stays in its place', async () => {
    const css = readFileSync(new URL('../../src/content/youtube.css', import.meta.url), 'utf8');
    await page.eval(`(() => { const style = document.createElement('style'); style.id = 'test-youtube-css'; style.textContent = ${JSON.stringify(css)}; document.head.append(style); })()`);
    const rect = (selector) => page.eval(inBar(`(() => { const r = root.querySelector('${selector}').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; })()`));
    for (const [lift, side] of [[0, 'above'], [0.9, 'below']]) {
      await setSettings(popup, { subtitleLift: lift });
      await page.waitFor(`(parseFloat(document.querySelector('#lv-host').style.getPropertyValue('--lv-lift')) > 0) === ${lift > 0}`);
      await sleep(400); // the bar glides to its place
      const bar = await rect('.bar');
      const word = await rect('.line .w');
      await page.click((word.left + word.right) / 2, (word.top + word.bottom) / 2);
      await page.waitFor(inBar(`!!root.querySelector('.sf-card') && !root.querySelector('.sf-card').hidden`));
      await sleep(400);
      const card = await rect('.sf-card');
      assert.deepEqual(await rect('.bar'), bar, 'the bar stays where it is');
      assert.ok(card.top >= 0 && card.bottom <= 540 && card.left >= 0 && card.right <= 960, `the form is on the video: ${JSON.stringify(card)}`);
      assert.ok(card.bottom - card.top > 150, `the form has room: ${JSON.stringify(card)}`);
      assert.ok(side === 'above' ? card.bottom <= bar.top : card.top >= bar.bottom, `the form is ${side} the bar: ${JSON.stringify({ card, bar })}`);
      await page.key('Escape');
      await page.waitFor(inBar(`root.querySelector('.sf-card').hidden`));
    }
    await setSettings(popup, { subtitleLift: 0 });
    await page.eval(`document.querySelector('#test-youtube-css').remove()`);
  });

  test('the subtitles of the next video are translated, even when they arrive before its address', async () => {
    await setSettings(popup, { dualSubtitles: true, meaningLang: 'vi' });
    // On YouTube the player can download the subtitles of the next video a moment before the bar sees the new address.
    await page.eval(`(() => {
      fetch('/yt-timedtext.json').then((res) => res.text()).then((body) => {
        window.postMessage({ source: 'lingolens-hook', type: 'timedtext', url: location.origin + '/yt-timedtext.json?v=zyxwvutsrqp&lang=en&fmt=json3', body }, location.origin);
        setTimeout(() => history.replaceState(null, '', '/watch?v=zyxwvutsrqp'), 50);
      });
      return true;
    })()`);
    await page.waitFor(inBar(`root.querySelector('.line')?.textContent === 'Learning a language takes time.'`));
    await page.waitFor(inBar(`root.querySelector('.trans')?.textContent === 'Học một ngôn ngữ cần thời gian.'`), 5000);
    await setSettings(popup, { dualSubtitles: false, meaningLang: 'en' });
  });

  test("the panels follow YouTube's own dark theme, and Appearance wins over it", async () => {
    const theme = inBar(`root.querySelector('.wrap').dataset.lvTheme`);
    const card = inBar(`getComputedStyle(root.querySelector('.sf-card')).backgroundColor`);
    assert.equal(await page.eval(theme), 'light');
    await page.eval(`document.documentElement.setAttribute('dark', ''), true`);
    await page.waitFor(`${theme} === 'dark'`);
    assert.equal(await page.eval(card), 'rgb(30, 34, 48)', 'the save form follows the panel');
    await setSettings(popup, { theme: 'light' });
    await page.waitFor(`${theme} === 'light'`);
    assert.equal(await page.eval(card), 'rgb(255, 255, 255)');
    await setSettings(popup, { theme: 'auto' });
    await page.waitFor(`${theme} === 'dark'`);
    await page.eval(`document.documentElement.removeAttribute('dark'), true`);
    await page.waitFor(`${theme} === 'light'`);
  });
});
