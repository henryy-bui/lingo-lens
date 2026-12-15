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

  test('the cards are shown in one step once everything is ready', async () => {
    await page.waitFor(`!document.body.classList.contains('starting')`);
    assert.notEqual(await page.eval(`getComputedStyle(document.querySelector('#signed-out')).display`), 'none');
    assert.equal(await page.eval(`document.querySelector('#open-reader').offsetHeight > 0`), true);
  });

  test('Home opens first, and the Settings tab shows the settings', async () => {
    const shown = (id) => page.eval(`document.querySelector('#${id}').offsetHeight > 0`);
    assert.equal(await page.eval(`document.querySelector('#tab-home').getAttribute('aria-selected')`), 'true');
    assert.equal(await shown('web-button'), false, 'the settings wait in their own tab');
    await page.eval(`document.querySelector('#tab-settings').click(), true`);
    assert.equal(await shown('web-button'), true);
    assert.equal(await shown('open-reader'), false);
    assert.equal(await page.eval(`document.querySelector('#tab-settings').getAttribute('aria-selected')`), 'true');
    await page.eval(`document.querySelector('#tab-settings').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })), true`);
    assert.equal(await shown('open-reader'), true, 'the arrow keys move between the tabs');
    assert.equal(await page.eval(`document.activeElement.id`), 'tab-home');
  });

  test('settings are saved when changed', async () => {
    await page.eval(`(() => { const box = document.querySelector('[data-setting="autoPause"]'); box.checked = true; box.dispatchEvent(new Event('change')); return true; })()`);
    await page.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings?.autoPause === true)`);
  });

  test('the daily reminder is set for the chosen time and removed when switched off', async () => {
    const choose = (value) => page.eval(`(() => { const s = document.querySelector('[data-setting="reviewReminder"]'); s.value = '${value}'; s.dispatchEvent(new Event('change')); return true; })()`);
    assert.equal(await page.eval(`chrome.alarms.get('lingolens-reminder').then((a) => !!a)`), false, 'off until the learner asks for it');
    await choose('20:00');
    const when = await page.waitFor(`chrome.alarms.get('lingolens-reminder').then((a) => a?.scheduledTime)`);
    const at = new Date(when);
    assert.deepEqual([at.getHours(), at.getMinutes()], [20, 0]);
    assert.ok(when > Date.now() && when - Date.now() <= 24 * 3600 * 1000 + 1000, 'the next time it is 20:00');
    await choose('');
    await page.waitFor(`chrome.alarms.get('lingolens-reminder').then((a) => !a)`);
  });

  test('the line about the streak and the daily goal counts review answers and practice', async () => {
    const today = await page.eval(`(() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })()`);
    await page.eval(`chrome.storage.local.set({ reviewLog: { date: '${today}', fresh: 1, reviewed: 4, practised: 2 }, reviewHistory: { '${today}': { reviewed: 4, fresh: 1, practised: 2 } } }).then(() => true)`);
    const shown = await page.eval(`(async () => {
      const { activeDays, goalLine, goalStatus, streaks } = await import('../shared/progress.js');
      const { reviewLog, reviewHistory } = await chrome.storage.local.get(['reviewLog', 'reviewHistory']);
      return goalLine(streaks(activeDays([], reviewHistory)), goalStatus(reviewLog, 20));
    })()`);
    assert.equal(shown, 'Day streak: 1 day. Today: 6 of 20 answers.');
  });

  test('no errors were logged', () => {
    assert.deepEqual(page.errors(), []);
  });
});
