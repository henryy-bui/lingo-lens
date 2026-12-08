import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/* Dark colours for the LingoLens pages and the save form, and the Appearance setting. */
describe('Light and dark colours', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;

  const background = (selector) => `getComputedStyle(document.querySelector('${selector}')).backgroundColor`;
  const LIGHT = 'rgb(255, 255, 255)';
  const DARK = 'rgb(30, 34, 48)';
  const shots = process.env.LINGOLENS_SHOTS;

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { reviewCards: 'flashcards', webButton: true });
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('the popup follows the computer, and Appearance can fix it to light or dark', async () => {
    assert.equal(await popup.eval(background('.top')), LIGHT);
    await popup.prefersDark(true);
    assert.equal(await popup.eval(background('.top')), DARK);
    if (shots) await popup.screenshot(`${shots}/popup-dark.png`);

    await popup.eval(`(() => { const s = document.querySelector('[data-setting="theme"]'); s.value = 'light'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await popup.waitFor(`document.documentElement.dataset.lvTheme === 'light'`);
    assert.equal(await popup.eval(background('.top')), LIGHT, 'Light wins over a dark computer');

    await popup.prefersDark(false);
    await setSettings(popup, { theme: 'dark' });
    await popup.waitFor(`document.documentElement.dataset.lvTheme === 'dark'`);
    assert.equal(await popup.eval(background('.top')), DARK, 'Dark wins over a light computer');
    assert.equal(await popup.eval(`localStorage.getItem('lingolens-theme')`), 'dark', 'kept for the next time the page opens');
    await setSettings(popup, { theme: 'auto' });
    await popup.waitFor(`!document.documentElement.dataset.lvTheme`);
  });

  test('the review page is dark on a dark computer', async () => {
    const page = await session.page('src/review/review.html');
    await page.waitFor(`!document.querySelector('#card').hidden`);
    assert.equal(await page.eval(background('#card')), LIGHT);
    await page.prefersDark(true);
    assert.equal(await page.eval(background('#card')), DARK);
    assert.equal(await page.eval(`getComputedStyle(document.body).color`), 'rgb(241, 243, 247)');
    if (shots) await page.screenshot(`${shots}/review-dark.png`);
    await page.close();
  });

  test('the other pages are dark on a dark computer, and follow Appearance', async () => {
    const body = `getComputedStyle(document.body).backgroundColor`;
    for (const name of ['sidepanel', 'help', 'welcome', 'progress', 'sentences', 'stories']) {
      const page = await session.page(`src/${name}/${name}.html`);
      await page.waitFor(`document.readyState === 'complete'`);
      assert.equal(await page.eval(body), 'rgb(246, 247, 251)', `${name} is light on a light computer`);
      await page.prefersDark(true);
      assert.equal(await page.eval(body), 'rgb(18, 20, 28)', `${name} is dark on a dark computer`);
      if (shots) await page.screenshot(`${shots}/${name}-dark.png`);
      await setSettings(popup, { theme: 'light' });
      await page.waitFor(`document.documentElement.dataset.lvTheme === 'light'`);
      assert.equal(await page.eval(body), 'rgb(246, 247, 251)', `${name}: Light wins over a dark computer`);
      await setSettings(popup, { theme: 'auto' });
      await page.waitFor(`!document.documentElement.dataset.lvTheme`);
      await page.close();
    }
  });

  test('the save form on a website is dark on a dark computer, and follows Appearance', async () => {
    const page = await session.browser.open(`${server.origin}/article.html`);
    const root = `document.querySelector('lingolens-root').shadowRoot`;
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.length > 0)`);
    await page.reload();
    const point = await page.eval(`(() => {
      const p = document.createElement('p');
      p.textContent = 'where the evaluator decides whether further searches are warranted.';
      p.style.cssText = 'position: fixed; left: 40px; top: 80px; margin: 0;';
      document.body.append(p);
      const r = document.createRange();
      const i = p.textContent.indexOf('further');
      r.setStart(p.firstChild, i);
      r.setEnd(p.firstChild, i + 7);
      const b = r.getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    })()`);
    await page.click(point[0], point[1], 2);
    const bubble = await page.waitFor(`(() => { const b = document.querySelector('lingolens-root')?.shadowRoot?.querySelector('.bubble'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await page.click(bubble[0], bubble[1]);
    const card = `${root}.querySelector('.sf-card')`;
    await page.waitFor(`(() => { const c = document.querySelector('lingolens-root')?.shadowRoot?.querySelector('.sf-card'); return !!c && !c.hidden; })()`);
    assert.equal(await page.eval(`getComputedStyle(${card}).backgroundColor`), LIGHT);
    await page.prefersDark(true);
    assert.equal(await page.eval(`getComputedStyle(${card}).backgroundColor`), DARK);
    if (shots) await page.screenshot(`${shots}/form-dark.png`);

    await setSettings(popup, { theme: 'light' });
    await page.waitFor(`${card}.dataset.lvTheme === 'light'`);
    assert.equal(await page.eval(`getComputedStyle(${card}).backgroundColor`), LIGHT);
    await setSettings(popup, { theme: 'auto' });
    await page.close();
  });
});
