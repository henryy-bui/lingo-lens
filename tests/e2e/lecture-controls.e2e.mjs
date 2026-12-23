import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/*
 * What the lecture subtitle bar (Udemy, Coursera) shares with the YouTube bar: text size, place,
 * blur, pausing after each line, stepping through the lines and a transcript. Runs on the local
 * page whose video can be moved to any moment.
 */
describe('Lecture subtitle bar controls', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;
  let page;

  const inBar = (expression) => `(() => { const root = document.querySelector('lingolens-udemy')?.shadowRoot; return root ? ${expression} : null; })()`;
  const setting = async (key) => (await popup.eval(`chrome.storage.sync.get('settings')`)).settings[key];
  const time = () => page.eval(`document.querySelector('video').currentTime`);
  const line = () => page.eval(inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent || ''`));

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { udemy: true, levelMarks: '', hideNativeCaptions: true, dualSubtitles: false, meaningLang: 'en', pauseOnHover: false });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.filter((x) => x.id.startsWith('lingolens-udemy')).length === 2)`);
    page = await session.browser.open(`${server.origin}/udemy-practice.html`);
    await page.waitFor(inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent`));
    await page.eval(`document.querySelector('video').pause(), true`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('A+ and A- change the text size, which is kept in the settings', async () => {
    const size = inBar(`parseFloat(getComputedStyle(root.querySelector('.bar')).fontSize)`);
    assert.equal(await page.eval(size), 22);
    await page.eval(inBar(`root.querySelector('[aria-label="Bigger subtitle text"]').click()`));
    await page.waitFor(`${size} > 25`);
    assert.equal(await setting('subtitleSize'), 115);
    await page.eval(inBar(`root.querySelector('[aria-label="Smaller subtitle text"]').click()`));
    await page.waitFor(`${size} === 22`);
    assert.equal(await setting('subtitleSize'), 100);
  });

  test('the bar follows its saved place, and a double click on the grip puts it back', async () => {
    const bottom = inBar(`Math.round(root.querySelector('.box').getBoundingClientRect().bottom)`);
    const usual = await page.eval(bottom);
    await setSettings(popup, { subtitleLift: 0.2 });
    await page.waitFor(`${bottom} < ${usual - 60}`);
    await page.eval(inBar(`root.querySelector('.grip').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`));
    await page.waitFor(`${bottom} === ${usual}`);
    assert.equal(await setting('subtitleLift'), 0);
  });

  const rect = (selector) => page.eval(inBar(`(() => { const r = root.querySelector('${selector}').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; })()`));
  const videoRect = () => page.eval(`(() => { const r = document.querySelector('video').parentElement.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
  const isInside = (inner, outer) => inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;

  test('the save form fits on the video wherever the bar is, and the bar stays in its place', async () => {
    const usual = await rect('.box');
    const video = await videoRect();
    for (const [lift, shift, side] of [[0, 0, 'above'], [0.4, 0, 'below'], [0.9, 0, 'below'], [0.9, 0.9, 'below'], [0.9, -0.9, 'below']]) {
      const at = `lift ${lift}, shift ${shift}`;
      await setSettings(popup, { subtitleLift: lift, subtitleShift: shift });
      await page.waitFor(inBar(`(() => { const style = root.querySelector('.wrap').style; const number = (name) => parseFloat(style.getPropertyValue(name)) || 0; return Math.sign(number('--lv-lift')) === ${Math.sign(lift)} && Math.sign(number('--lv-shift')) === ${Math.sign(shift)}; })()`));
      await sleep(100);
      const placed = await rect('.box');
      if (lift) assert.ok(placed.top < usual.top - 60, `the bar was moved (${at})`);
      const word = await rect('.line .w');
      await page.click((word.left + word.right) / 2, (word.top + word.bottom) / 2);
      await page.waitFor(inBar(`!!root.querySelector('.sf-card') && !root.querySelector('.sf-card').hidden`));
      const card = await rect('.sf-card');
      assert.deepEqual(await rect('.box'), placed, `the bar stays where it is (${at})`);
      assert.ok(isInside(card, video), `the form is on the video (${at}): ${JSON.stringify(card)}`);
      assert.ok(card.bottom - card.top > 150, `the form has room (${at}): ${JSON.stringify(card)}`);
      if (side === 'above') assert.ok(card.bottom <= placed.top, `the form is above the bar (${at})`);
      else assert.ok(card.top >= placed.bottom, `the form is below the bar (${at})`);
      await page.key('Escape');
      await page.waitFor(inBar(`root.querySelector('.sf-card').hidden`));
    }
  });

  test('the practice panel fits on the video when the bar was moved to the top', async () => {
    await setSettings(popup, { subtitleLift: 0.9, subtitleShift: 0 });
    await page.eval(inBar(`[...root.querySelectorAll('.learn-btn')].find((b) => b.textContent === 'Practise').click()`));
    await page.waitFor(inBar(`!!root.querySelector('.lp') && !root.querySelector('.lp').hidden`));
    const panel = await rect('.lp');
    assert.ok(isInside(panel, await videoRect()), JSON.stringify(panel));
    await page.eval(inBar(`[...root.querySelectorAll('.learn-btn')].find((b) => b.textContent === 'Practise').click()`));
    await page.waitFor(inBar(`root.querySelector('.lp').hidden && !!root.querySelector('.bar:not(.empty) .line')`));
    await setSettings(popup, { subtitleLift: 0 });
    await page.waitFor(inBar(`root.querySelector('.wrap').style.getPropertyValue('--lv-lift') === '0px'`));
  });

  test('blurred subtitles are for listening first', async () => {
    assert.equal(await page.eval(inBar(`root.querySelector('.bar').classList.contains('blurred')`)), false);
    await setSettings(popup, { blurSubtitles: true });
    await page.waitFor(inBar(`root.querySelector('.bar').classList.contains('blurred')`));
    assert.match(await page.eval(inBar(`getComputedStyle(root.querySelector('.line')).filter`)), /blur/);
    await setSettings(popup, { blurSubtitles: false });
    await page.waitFor(inBar(`!root.querySelector('.bar').classList.contains('blurred')`));
  });

  test('the transcript lists every line, marks the one playing and jumps to a clicked line', async () => {
    await page.eval(inBar(`root.querySelector('.script-btn').click()`));
    await page.waitFor(inBar(`root.querySelectorAll('.script button').length > 2`));
    const lines = await page.eval(inBar(`[...root.querySelectorAll('.script button .words')].map((s) => s.textContent)`));
    assert.deepEqual(lines.slice(0, 3), ['Hello and welcome to the course.', '[Music]', 'Today we practise a well-known method.']);
    assert.equal(await page.eval(inBar(`root.querySelector('.script time').textContent`)), '0:00');
    await page.eval(inBar(`root.querySelectorAll('.script button')[2].click()`));
    await page.waitFor(inBar(`root.querySelector('.script button.now .words')?.textContent === 'Today we practise a well-known method.'`));
    assert.ok((await time()) >= 3.5);
    assert.equal(await line(), 'Today we practise a well-known method.');
    if (process.env.LINGOLENS_SHOTS) {
      const spot = await page.eval(inBar(`(() => { const r = root.querySelector('.bar').getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; })()`));
      await page.hover(spot[0], spot[1]);
      await sleep(300);
      await page.screenshot(`${process.env.LINGOLENS_SHOTS}/lecture-controls.png`);
    }
    await page.eval(`document.querySelector('video').pause(), true`);
    // A word of the transcript opens the save form with its line, without jumping to it.
    const before = await time();
    const word = await page.eval(inBar(`(() => { const w = [...root.querySelectorAll('.script button')][0].querySelectorAll('.w')[3]; const r = w.getBoundingClientRect(); return [w.textContent, r.left + r.width / 2, r.top + r.height / 2]; })()`));
    assert.equal(word[0], 'to');
    const phraseEnd = await page.eval(inBar(`(() => { const w = [...root.querySelectorAll('.script button')][0].querySelectorAll('.w')[5]; const r = w.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    await page.drag([word[1], word[2]], phraseEnd, 3);
    await page.waitFor(inBar(`!!root.querySelector('.sf-card') && !root.querySelector('.sf-card').hidden`));
    assert.equal(await page.eval(inBar(`root.querySelector('.sf-word').value`)), 'to the course');
    assert.match(await page.eval(inBar(`root.querySelector('.sf-card').innerText`)), /Hello and welcome to the course/);
    assert.ok(Math.abs((await time()) - before) < 0.5, 'picking words does not jump in the video');
    await page.key('Escape');
    await page.waitFor(inBar(`root.querySelector('.sf-card').hidden`));
    await page.eval(inBar(`root.querySelector('.learn-btn').click()`));
    assert.equal(await page.eval(inBar(`[...root.querySelectorAll('.learn-panel')].filter((p) => !p.hidden).length`)), 1, 'one panel at a time');
    await page.eval(inBar(`root.querySelector('.learn-close').click()`));
  });

  test('the arrows play the line before and the next line', async () => {
    await page.eval(inBar(`root.querySelector('[aria-label="Play the line before"]').click()`));
    await page.waitFor(inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent === '[Music]'`));
    await page.eval(`document.querySelector('video').pause(), true`);
    await page.eval(inBar(`root.querySelector('[aria-label="Play the next line"]').click()`));
    await page.waitFor(inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent === 'Today we practise a well-known method.'`));
    await page.eval(`document.querySelector('video').pause(), true`);
  });

  test('with auto pause on, the video stops at the end of each line and goes on when played again', async () => {
    await setSettings(popup, { autoPause: true });
    await sleep(300);
    await page.eval(`(() => { const v = document.querySelector('video'); v.currentTime = 0.6; v.play(); return true; })()`);
    await page.waitFor(`document.querySelector('video').paused && document.querySelector('video').currentTime > 2`);
    const stopped = await time();
    assert.ok(stopped > 2.2 && stopped < 2.9, `stopped at ${stopped}, the first line ends at 2.5`);
    await page.eval(`document.querySelector('video').play(), true`);
    await page.waitFor(`document.querySelector('video').paused && document.querySelector('video').currentTime > 3`);
    const next = await time();
    assert.ok(next > 3.2 && next < 3.9, `stopped at ${next}, the second line ends at 3.5`);
    await setSettings(popup, { autoPause: false });
  });

  test('the LingoLens keys work only once they are turned on, as on YouTube', async () => {
    const press = (key) => page.key(key, { code: `Key${key.toUpperCase()}`, text: key });
    await page.eval(`(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 0.6; return true; })()`);
    await sleep(600);
    const first = await line();
    assert.ok(first, 'a line is shown');
    await press('d');
    await sleep(500);
    assert.equal(await line(), first, 'off at first, so the player keeps its own keys');

    await setSettings(popup, { lectureKeys: true });
    await sleep(300);
    await press('d');
    await page.waitFor(`(${inBar(`root.querySelector('.bar:not(.empty) .line')?.textContent`)} || ${JSON.stringify(first)}) !== ${JSON.stringify(first)}`);
    await page.eval(`document.querySelector('video').pause(), true`);
    await press('q');
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.autoPause === true)`);
    await press('q');
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.autoPause === false)`);
    await page.key('+', { code: 'Equal', text: '+' });
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.subtitleSize === 115)`);
    await page.key('-', { code: 'Minus', text: '-' });
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.subtitleSize === 100)`);
    await setSettings(popup, { lectureKeys: false });
  });

  test('the transcript stays open when the next lecture starts', async () => {
    await page.eval(inBar(`root.querySelector('.script-btn').click()`));
    await page.waitFor(inBar(`!root.querySelector('.script').closest('.learn-panel').hidden && root.querySelectorAll('.script button').length > 2`));
    // Udemy opens the next lecture without a page reload: the address changes first, and the
    // lecture's subtitle file arrives a moment later.
    await page.eval(`history.pushState({}, '', '/course/lecture/2'), true`);
    await sleep(600);
    await page.eval(`(() => { const xhr = new XMLHttpRequest(); xhr.open('GET', '/practice-en.vtt?lecture=2'); xhr.send(); return true; })()`);
    await page.waitFor(inBar(`!root.querySelector('.script-btn').hidden`));
    await sleep(300);
    assert.equal(await page.eval(inBar(`root.querySelector('.script-btn').getAttribute('aria-pressed')`)), 'true', 'the panel is still open');
    assert.ok(await page.eval(inBar(`root.querySelectorAll('.script button').length > 2`)), 'and it lists the lines of the new lecture');

    // Closed by the learner, it stays closed in the lecture after.
    await page.eval(inBar(`root.querySelector('.script-btn').click()`));
    await page.eval(`history.pushState({}, '', '/course/lecture/3'), true`);
    await sleep(600);
    await page.eval(`(() => { const xhr = new XMLHttpRequest(); xhr.open('GET', '/practice-en.vtt?lecture=3'); xhr.send(); return true; })()`);
    await page.waitFor(inBar(`!root.querySelector('.script-btn').hidden`));
    await sleep(300);
    assert.equal(await page.eval(inBar(`root.querySelector('.script-btn').getAttribute('aria-pressed')`)), 'false');
    assert.ok(await page.eval(inBar(`root.querySelector('.script').closest('.learn-panel').hidden`)));
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
