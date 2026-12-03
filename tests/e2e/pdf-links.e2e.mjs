import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

describe('Opening PDF links in the reader', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;

  const readerPrefix = () => `chrome-extension://${session.browser.extId}/src/reader/reader.html`;
  const tabUrls = async () => (await session.browser.targets()).filter((t) => t.type === 'page').map((t) => t.url);

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  test('PDF links open in the Chrome viewer while the setting is off', async () => {
    const page = await session.browser.open(`${server.origin}/sample.pdf`);
    await sleep(1500);
    assert.ok((await tabUrls()).includes(`${server.origin}/sample.pdf`));
    await page.close();
  });

  test('with the setting on, a PDF link opens in the reader with its whole query', async () => {
    await setSettings(popup, { openPdfInReader: true });
    await popup.waitFor(`chrome.declarativeNetRequest.getDynamicRules().then((rules) => rules.some((rule) => rule.id === 1))`);
    const page = await session.browser.open(`${server.origin}/links.html`);
    await page.waitFor(`document.readyState === 'complete'`);
    await page.eval(`document.querySelector('#pdf').click(), true`);
    const expected = `${readerPrefix()}?file=${server.origin}/sample.pdf?edition=2&lang=en`;
    // The tab moves to the extension, so watch its address from the browser rather than from the old page.
    const started = Date.now();
    while (!(await tabUrls()).includes(expected) && Date.now() - started < 10000) await sleep(100);
    assert.ok((await tabUrls()).includes(expected), (await tabUrls()).join('\n'));
    await page.waitFor(`document.querySelectorAll('.page .textLayer span').length > 10`, 20000).catch(async (err) => { throw new Error(err.message + '\n' + await page.eval('location.href + " " + document.body.innerText.slice(0, 300)') + '\n' + page.logs.join('\n')); });
    assert.equal(await page.eval('document.title'), 'Learning Words from Real English | LingoLens Reader');

    // Other pages are not touched.
    await page.goto(`${server.origin}/links.html`);
    await page.eval(`document.querySelector('#page').click(), true`);
    await page.waitFor(`location.pathname === '/article.html'`);
    await page.close();
  });

  test('"Open in the Chrome viewer" opens the original PDF, which is not sent back to the reader', async () => {
    const page = await session.page(`src/reader/reader.html?file=${encodeURIComponent(`${server.origin}/sample.pdf`)}`);
    await page.waitFor(`document.querySelectorAll('.page .textLayer span').length > 10`, 20000);
    await page.eval(`document.querySelector('#open-original').click(), true`);
    await sleep(1500);
    assert.ok((await tabUrls()).includes(`${server.origin}/sample.pdf`), (await tabUrls()).join('\n'));
    assert.deepEqual(page.errors(), []);
    await page.close();
  });

  test('other websites cannot show the reader inside a frame', async () => {
    const page = await session.browser.open(`${server.origin}/links.html`);
    await page.waitFor(`document.readyState === 'complete'`);
    await page.eval(`(() => { const f = document.createElement('iframe'); f.src = ${JSON.stringify(`${readerPrefix()}?file=${server.origin}/sample.pdf`)}; f.style.cssText = 'width:600px;height:400px'; document.body.append(f); return true; })()`);
    await sleep(2500);
    const frame = (await session.browser.targets()).find((t) => t.type === 'iframe' && t.url.startsWith(readerPrefix()));
    assert.ok(frame, 'the frame was created');
    const { send } = session.browser;
    const { sessionId } = await send('Target.attachToTarget', { targetId: frame.targetId, flatten: true });
    const { result } = await send('Runtime.evaluate', { expression: `document.documentElement.hidden && !document.querySelector('.page')`, returnByValue: true }, sessionId);
    assert.equal(result.value, true, 'the reader hid itself and opened nothing');
    await page.close();
  });

  test('turning the setting off removes the rule', async () => {
    await setSettings(popup, { openPdfInReader: false });
    await popup.waitFor(`chrome.declarativeNetRequest.getDynamicRules().then((rules) => !rules.some((rule) => rule.id === 1))`);
  });
});
