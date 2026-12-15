import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/*
 * Dictation and shadowing with the subtitle lines. YouTube needs the real site, so this runs on the
 * page shaped like a Udemy lecture, which uses the same practice panel (src/ui/line-practice.js).
 * Its video is a silent clip that can be moved to any moment, as each line is played on its own.
 */
describe('Practising the lines of a video', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;
  let page;

  const inHost = (expression) => `(() => { const root = document.querySelector('lingolens-udemy')?.shadowRoot; return root ? ${expression} : null; })()`;
  const panel = (expression) => inHost(`(() => { const lp = root.querySelector('.lp'); return lp ? ${expression} : null; })()`);
  const video = (expression) => `(() => { const video = document.querySelector('video'); return ${expression}; })()`;

  before(async () => {
    server = await startServer();
    session = await startBrowser({ args: ['--use-fake-device-for-media-stream'] }); // a microphone that beeps
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { udemy: true, levelMarks: '', hideNativeCaptions: false, dualSubtitles: false, meaningLang: 'en' });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.filter((x) => x.id.startsWith('lingolens-udemy')).length === 2)`);
    page = await session.browser.open(`${server.origin}/udemy-practice.html`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('Practise plays the first line on its own, with the subtitles hidden', async () => {
    await page.waitFor(inHost(`root.querySelector('.bar:not(.empty) .line')?.textContent`));
    await page.waitFor(inHost(`[...root.querySelectorAll('.learn-btn')].some((b) => b.textContent === 'Practise' && !b.hidden)`));
    await page.eval(inHost(`[...root.querySelectorAll('.learn-btn')].find((b) => b.textContent === 'Practise').click()`));

    await page.waitFor(panel(`!lp.hidden`));
    assert.equal(await page.eval(panel(`lp.querySelector('.lp-where').textContent`)), 'Line 1 of 4');
    assert.equal(await page.eval(inHost(`root.querySelector('.bar').classList.contains('empty')`)), true, 'the subtitle bar is hidden');
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('[data-purpose="captions-cue-text"]')).visibility`), 'hidden', "Udemy's own subtitles are hidden too");

    // The line plays from its start and the video stops at its end.
    await page.waitFor(video(`video.paused && video.currentTime >= 2.4`), 8000);
    const stoppedAt = await page.eval(video(`video.currentTime`));
    assert.ok(stoppedAt < 2.9, `the video stops at the end of the line (stopped at ${stoppedAt})`);
    assert.equal(await page.eval(inHost(`root.activeElement?.className`)), 'lp-input', 'the answer box has the focus');
  });

  test('a typed answer is checked word by word', async () => {
    await page.call('Input.insertText', { text: 'hello and welcom to course' });
    await page.key('Enter');
    await page.waitFor(panel(`!lp.querySelector('.lp-result').hidden`));
    const words = await page.eval(panel(`[...lp.querySelectorAll('.lp-w')].map((w) => (w.querySelector('ruby')?.firstChild || w).textContent + ':' + w.className.replace('lp-w ', ''))`));
    assert.deepEqual(words, ['Hello:right', 'and:right', 'welcome:close', 'to:right', 'the:missed', 'course.:right']);
    assert.match(await page.eval(panel(`lp.querySelector('.lp-verdict').textContent`)), /^75%4 of 6 words right\. Good try\./);
    assert.match(await page.eval(panel(`lp.querySelector('.lp-foot').textContent`)), /This session: 1 line, 75% on average/);
  });

  test('the panel is dark on a dark computer', async () => {
    const background = panel(`getComputedStyle(lp).backgroundColor`);
    assert.equal(await page.eval(background), 'rgb(255, 255, 255)');
    await page.prefersDark(true);
    await page.waitFor(inHost(`root.querySelector('.wrap').dataset.lvTheme === 'dark'`));
    assert.equal(await page.eval(background), 'rgb(30, 34, 48)');
    assert.equal(await page.eval(panel(`getComputedStyle(lp.querySelector('.lp-input')).color`)), 'rgb(241, 243, 247)');
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/practice-dark.png`);
    await page.prefersDark(false);
    await page.waitFor(inHost(`root.querySelector('.wrap').dataset.lvTheme === 'light'`));
  });

  test('the up arrow plays the line again, and a hint shows the first letters', async () => {
    await page.key('ArrowUp');
    await page.waitFor(video(`!video.paused && video.currentTime < 2`));
    await page.waitFor(video(`video.paused`), 8000);

    await page.eval(panel(`[...lp.querySelectorAll('.lp-link')].find((b) => b.textContent === 'Show a hint').click()`));
    assert.equal(await page.eval(panel(`lp.querySelector('.lp-hint').textContent`)), 'H _ _ _ _   a _ _   w _ _ _ _ _ _   t _   t _ _   c _ _ _ _ _ .');
  });

  test('Enter on a checked answer goes on to the next line, skipping lines with nothing to say', async () => {
    await page.eval(panel(`lp.querySelector('.lp-input').focus()`));
    await page.key('Enter');
    await page.waitFor(panel(`lp.querySelector('.lp-where').textContent === 'Line 3 of 4'`)); // line 2 is only music
    assert.equal(await page.eval(panel(`lp.querySelector('.lp-input').value`)), '', 'the answer box is empty again');
    assert.equal(await page.eval(panel(`lp.querySelector('.lp-result').hidden`)), true);
    await page.waitFor(video(`video.paused && video.currentTime >= 5.9`), 8000);

    await page.call('Input.insertText', { text: 'Today we practise a well known method' });
    await page.key('Enter');
    await page.waitFor(panel(`!lp.querySelector('.lp-result').hidden`));
    assert.match(await page.eval(panel(`lp.querySelector('.lp-verdict').textContent`)), /^100%.*Perfect\./);
    assert.match(await page.eval(panel(`lp.querySelector('.lp-foot').textContent`)), /2 lines, 88% on average/);
  });

  test('Slower plays the line at three quarters of the speed', async () => {
    await page.eval(panel(`[...lp.querySelectorAll('.lp-btn')].find((b) => b.textContent === 'Slower').click()`));
    await page.waitFor(video(`video.playbackRate === 0.75`));
    await page.waitFor(video(`video.paused`), 8000);
  });

  test('shadowing shows the line to say aloud', async () => {
    const hasRecognition = await page.eval(`!!(window.SpeechRecognition || window.webkitSpeechRecognition)`);
    await page.eval(panel(`lp.querySelector('[data-mode="shadowing"]').click()`));
    await page.waitFor(panel(`!lp.querySelector('.lp-line').closest('[hidden]')`));
    assert.equal(await page.eval(panel(`lp.querySelector('.lp-line').textContent`)), 'Today we practise a well-known method.');
    assert.equal(await page.eval(panel(`lp.querySelector('.lp-input').closest('[hidden]') !== null`)), true, 'the answer box is gone');
    await page.eval(panel(`[...lp.querySelectorAll('.lp-link')].find((b) => b.textContent === 'Hide the line').click()`));
    assert.match(await page.eval(panel(`lp.querySelector('.lp-line').textContent`)), /The line is hidden/);
    await page.eval(panel(`[...lp.querySelectorAll('.lp-link')].find((b) => b.textContent === 'Show the line').click()`));

    await session.browser.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'denied', origin: server.origin });
    for (const label of hasRecognition ? ['Say the line', 'Record'] : ['Record']) {
      await page.eval(panel(`[...lp.querySelectorAll('.lp-btn')].find((b) => b.textContent === '${label}').click()`));
      await page.waitFor(panel(`/^The microphone is blocked/.test(lp.querySelector('.lp-problem')?.textContent || '')`));
      await page.eval(panel(`lp.querySelector('[data-mode="dictation"]').click()`));
      await page.eval(panel(`lp.querySelector('[data-mode="shadowing"]').click()`));
      assert.equal(await page.eval(panel(`lp.querySelector('.lp-problem').hidden`)), true);
    }
  });

  test('a recording plays after the line, and is gone on the next line', async () => {
    await session.browser.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'granted', origin: server.origin });
    const note = panel(`lp.querySelector('.lp-links [role="status"]').textContent`);
    const links = panel(`!lp.querySelector('.lp-links [role="status"]').closest('[hidden]')`);
    const press = async (label) => {
      const [x, y] = await page.eval(panel(`(() => { const r = [...lp.querySelectorAll('button')].find((b) => b.textContent.startsWith('${label}') && b.offsetParent).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
      await page.click(x, y);
    };
    await press('Record');
    await page.waitFor(panel(`[...lp.querySelectorAll('.lp-btn')].some((b) => b.textContent === 'Recording, press to stop')`));
    await sleep(1500);
    await press('Recording');
    await page.waitFor(`${note} === 'First the line.'`);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/shadowing-recording.png`);
    assert.equal(await page.eval(video(`video.paused`)), false, 'the line plays first');
    await page.waitFor(`${note} === 'This is you.'`, 8000);
    assert.equal(await page.eval(video(`video.paused`)), true, 'the video stopped before the recording');
    await page.waitFor(`${note} === ''`, 8000);

    await press('Only mine');
    await page.waitFor(`${note} === 'This is you.'`);
    assert.equal(await page.eval(video(`video.paused`)), true);
    await page.waitFor(`${note} === ''`, 8000);
    assert.equal(await page.eval(links), true);
    await page.eval(panel(`lp.querySelector('[aria-label="Previous line"]').click()`));
    await page.waitFor(`!${links}`);
    await page.eval(panel(`lp.querySelector('[data-mode="dictation"]').click()`));
  });

  test('Esc closes the panel, gives the video its speed back and brings the subtitles back', async () => {
    await page.eval(panel(`lp.querySelector('.lp-input').focus()`));
    await page.key('Escape');
    await page.waitFor(panel(`lp.hidden`));
    assert.equal(await page.eval(video(`video.playbackRate`)), 1);
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('[data-purpose="captions-cue-text"]')).visibility`), 'visible');
    await page.eval(video(`(video.currentTime = 4, video.play(), true)`));
    await page.waitFor(inHost(`root.querySelector('.bar:not(.empty) .line')?.textContent`));
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
