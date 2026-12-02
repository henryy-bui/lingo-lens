import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { seedWords, skipReason, startBrowser } from './setup.mjs';

describe('Welcome page', { skip: skipReason }, () => {
  let session;
  let page;

  before(async () => {
    session = await startBrowser({ keepWelcome: true });
  });
  after(() => session?.close());

  test('opens by itself after a new install', async () => {
    const started = Date.now();
    const welcome = () => session.browser.targets().then((targets) => targets.some((t) => t.type === 'page' && t.url.endsWith('/src/welcome/welcome.html')));
    while (!(await welcome()) && Date.now() - started < 5000) await sleep(100);
    assert.ok(await welcome());
  });

  test('guides through signing in and choosing a sheet', async () => {
    page = await session.page('src/welcome/welcome.html');
    await page.waitFor(`document.readyState === 'complete' && !document.querySelector('#sign-in').hidden`);
    assert.equal(await page.eval(`document.querySelector('#create-sheet').disabled`), true, 'a sheet needs a sign in first');

    // As if the learner had signed in and created a sheet.
    await page.eval(`chrome.storage.local.set({ authAccount: { email: 'learner@example.com', name: 'Sam' } }).then(() => true)`);
    await seedWords(page);
    await page.waitFor(`document.querySelector('#step-sheet').classList.contains('done')`);
    await page.reload();
    await page.waitFor(`document.querySelector('#step-sign-in').classList.contains('done')`);
    assert.equal(await page.eval(`document.querySelector('#signed-in-as').textContent`), 'Signed in as Sam.');
    assert.equal(await page.eval(`document.querySelector('#sheet-status').textContent`), 'Your words go to Test words.');
  });

  test('saves the language', async () => {
    await page.eval(`(() => { const s = document.querySelector('#language'); s.value = 'ja'; s.dispatchEvent(new Event('change')); return true; })()`);
    await page.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings?.meaningLang === 'ja')`);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/welcome.png`);
  });

  test('opens the sample PDF in the reader', async () => {
    await page.eval(`document.querySelector('#open-sample').click(), true`);
    let reader = null;
    const started = Date.now();
    while (!reader && Date.now() - started < 5000) {
      reader = (await session.browser.targets()).find((t) => t.type === 'page' && t.url.includes('/src/reader/reader.html'));
      if (!reader) await sleep(100);
    }
    assert.ok(reader, 'the reader opened');
    const sample = await session.page(reader.url.replace(/^chrome-extension:\/\/[^/]+\//, ''));
    await sample.waitFor(`document.querySelectorAll('.page .textLayer span').length > 10`, 20000);
    assert.equal(await sample.eval('document.title'), 'Learning Words from Real English | LingoLens Reader');
    assert.deepEqual(sample.errors(), []);
  });

  test('no errors were logged', () => {
    assert.deepEqual(page.errors(), []);
  });
});
