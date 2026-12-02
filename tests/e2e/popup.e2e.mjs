import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { skipReason, startBrowser } from './setup.mjs';

describe('Popup', { skip: skipReason }, () => {
  let session;
  let page;

  before(async () => {
    session = await startBrowser({ width: 420, height: 900 });
    page = await session.page('src/popup/popup.html');
    await page.waitFor(`document.querySelector('#loading').hidden`);
  });
  after(() => session?.close());

  test('asks a new learner to sign in', async () => {
    assert.equal(await page.eval(`document.querySelector('#signed-out').hidden`), false);
    assert.equal(await page.eval(`document.querySelector('#signed-in').hidden`), true);
  });

  test('settings are saved when changed', async () => {
    await page.eval(`(() => { const box = document.querySelector('[data-setting="autoPause"]'); box.checked = true; box.dispatchEvent(new Event('change')); return true; })()`);
    await page.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings?.autoPause === true)`);
  });

  test('no errors were logged', () => {
    assert.deepEqual(page.errors(), []);
  });
});
