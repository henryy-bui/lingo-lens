import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { seedWords, skipReason, startBrowser } from './setup.mjs';

/*
 * The browser tests are not signed in to Google, so the backup falls back to the copy of the words
 * on this computer, and a restore adds settings and review history. Adding words to a sheet is
 * covered by the unit tests with a fake Google Sheets API.
 */
describe('Help page: backup, restore and diagnostics', { skip: skipReason }, () => {
  let session;
  let page;

  before(async () => {
    session = await startBrowser();
    page = await session.page('src/help/help.html');
    await page.waitFor(`document.readyState === 'complete'`);
    await seedWords(page);
    await page.eval(`chrome.storage.local.set({ reviewHistory: { '2026-11-30': { reviewed: 4, fresh: 1 } } }).then(() => true)`);
    // Keep the downloaded file in the page instead of saving it.
    await page.eval(`(() => { HTMLAnchorElement.prototype.click = function () { if (this.download) fetch(this.href).then((r) => r.text()).then((t) => { window.__download = { name: this.download, text: t }; }); }; return true; })()`);
  });
  after(() => session?.close());

  test('downloads a backup with the words, settings and history', async () => {
    await page.eval(`document.querySelector('#make-backup').click(), true`);
    const file = await page.waitFor(`window.__download`);
    assert.match(file.name, /^lingolens-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const backup = JSON.parse(file.text);
    assert.equal(backup.format, 'lingolens-backup');
    assert.deepEqual(backup.words.map((w) => w.word), ['vocabulary', 'remember', 'take into account', 'context']);
    assert.deepEqual(backup.reviewHistory, { '2026-11-30': { reviewed: 4, fresh: 1 } });
    assert.match(await page.eval(`document.querySelector('#message').textContent`), /backup with 4 words was downloaded/);
    assert.equal(await page.eval(`document.querySelector('#backup-note').hidden`), false, 'it says the backup came from this computer');
  });

  test('a backup file shows a preview, then restores the settings and history', async () => {
    const backup = {
      format: 'lingolens-backup', version: 1, createdAt: '2026-11-15T09:00:00.000Z', sheetTitle: 'Old words',
      words: [{ word: 'vocabulary' }, { word: 'resilient', meaning: 'able to recover' }],
      settings: { newPerDay: '30', levelMarks: 'B2', udemy: true },
      reviewHistory: { '2026-11-01': { reviewed: 12, fresh: 3 }, '2026-11-30': { reviewed: 2, fresh: 0 } },
    };
    await page.eval(`(() => {
      const input = document.querySelector('#backup-file');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(JSON.stringify(backup))}], 'backup.json', { type: 'application/json' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change'));
      return true;
    })()`);
    await page.waitFor(`!document.querySelector('#restore-preview').hidden`);
    assert.match(await page.eval(`document.querySelector('#preview-title').textContent`), /^This backup from .*2026 of "Old words" has 2 words\.$/);
    assert.equal(await page.eval(`document.querySelector('#part-words-text').textContent`), 'Words: add 1 word that is not in your sheet yet. 1 word already saved stays as it is.');
    assert.match(await page.eval(`document.querySelector('#part-history-text').textContent`), /2 days of reviews/);

    await page.eval(`document.querySelector('#part-words').click(), document.querySelector('#restore-now').click(), true`);
    await page.waitFor(`!document.querySelector('#message').hidden && document.querySelector('#message').textContent.startsWith('Done')`);
    assert.equal(await page.eval(`document.querySelector('#message').textContent`), 'Done. LingoLens restored your settings and restored 2 days of review history.');
    const { settings, history } = await page.eval(`Promise.all([chrome.storage.sync.get('settings'), chrome.storage.local.get('reviewHistory')]).then(([s, h]) => ({ settings: s.settings, history: h.reviewHistory }))`);
    assert.equal(settings.newPerDay, '30');
    assert.equal(settings.levelMarks, 'B2');
    assert.notEqual(settings.udemy, true, 'Udemy needs its permission, so it is not restored');
    assert.deepEqual(history, { '2026-11-01': { reviewed: 12, fresh: 3 }, '2026-11-30': { reviewed: 4, fresh: 1 } });
  });

  test('a file that is not a backup is refused', async () => {
    await page.eval(`(() => {
      const input = document.querySelector('#backup-file');
      const dt = new DataTransfer();
      dt.items.add(new File(['hello'], 'notes.json'));
      input.files = dt.files;
      input.dispatchEvent(new Event('change'));
      return true;
    })()`);
    await page.waitFor(`document.querySelector('#message').classList.contains('error')`);
    assert.match(await page.eval(`document.querySelector('#message').textContent`), /could not be read/);
  });

  test('diagnostics list recent problems without personal details, and can be copied', async () => {
    await page.eval(`chrome.runtime.sendMessage({ type: 'OPEN_PAGE', page: 'nowhere' }).then(() => true)`);
    await page.eval(`chrome.runtime.sendMessage({ type: 'LOG_ERROR', where: 'reader.html', message: 'Could not open https://example.com/a.pdf?token=1 for anna@example.com' }).then(() => true)`);
    await page.eval(`document.querySelector('#show-diagnostics').click(), true`);
    const text = await page.waitFor(`!document.querySelector('#diagnostics-text').hidden && document.querySelector('#diagnostics-text').textContent`);
    assert.match(text, /^LingoLens diagnostics\nVersion: \d+\.\d+\.\d+\nBrowser: /);
    assert.match(text, /Sheet connected: yes\nWords on this computer: 4/);
    assert.match(text, /OPEN_PAGE: This page does not exist\./);
    assert.match(text, /reader\.html: Could not open https:\/\/example\.com\/a\.pdf\?\[…\] for \[email\]/);
    assert.doesNotMatch(text, /anna@|token=1|test-sheet/);

    const origin = `chrome-extension://${session.browser.extId}`;
    await session.browser.send('Browser.grantPermissions', { origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    await page.eval(`document.querySelector('#copy-diagnostics').click(), true`);
    await page.waitFor(`document.querySelector('#message').textContent.startsWith('The diagnostics were copied')`);
    assert.equal(await page.eval(`navigator.clipboard.readText()`), text);

    await page.eval(`document.querySelector('#clear-errors').click(), true`);
    await page.waitFor(`document.querySelector('#diagnostics-text').textContent.includes('Recent problems: none')`);
  });

  test('clearing the data on this computer asks first, then empties chrome.storage.local and keeps the settings', async () => {
    await page.eval(`chrome.storage.local.set({ outbox: { items: [{ id: 'a', at: 1, kind: 'save' }] }, authAccount: { email: 'learner@example.com' } }).then(() => true)`);
    await page.eval(`document.querySelector('#clear-local').click(), true`);
    await page.waitFor(`!document.querySelector('#clear-confirm').hidden && document.querySelectorAll('#clear-warnings li').length > 0`);
    const warnings = await page.eval(`[...document.querySelectorAll('#clear-warnings li')].map((li) => li.textContent)`);
    assert.match(warnings[0], /^1 change not yet sent to your sheet will be lost/);
    assert.ok(warnings.some((w) => /days? of review history/.test(w)));
    assert.ok(warnings.includes('You will be signed out of LingoLens.'));

    await page.eval(`document.querySelector('#clear-cancel').click(), true`);
    assert.equal(await page.eval(`document.querySelector('#clear-confirm').hidden`), true);
    assert.ok(await page.eval(`chrome.storage.local.get('outbox').then((r) => !!r.outbox)`), 'cancel changes nothing');

    await page.eval(`document.querySelector('#clear-local').click(), true`);
    await page.waitFor(`!document.querySelector('#clear-confirm').hidden`);
    await page.eval(`document.querySelector('#clear-now').click(), true`);
    await page.waitFor(`document.querySelector('#message').textContent.startsWith('The data on this computer was cleared')`);
    assert.deepEqual(await page.eval(`chrome.storage.local.get(null)`), {});
    assert.equal(await page.eval(`chrome.storage.sync.get('settings').then((r) => r.settings.newPerDay)`), '30', 'settings are kept');
    assert.equal(await page.eval(`document.querySelector('#clear-confirm').hidden`), true);
  });

  test('no errors were logged', () => {
    assert.deepEqual(page.errors(), []);
  });
});
