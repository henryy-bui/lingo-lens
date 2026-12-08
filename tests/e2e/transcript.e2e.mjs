import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, skipReason, startBrowser } from './setup.mjs';

/*
 * The transcript panel next to a YouTube video, built here on a page of the extension with the
 * same script, since the browser tests do not open YouTube.
 */
describe('Transcript panel', { skip: skipReason }, () => {
  let session;
  let page;

  before(async () => {
    session = await startBrowser();
    page = await session.page('src/help/help.html');
    await page.waitFor(`document.readyState === 'complete'`);
    await page.eval(`${readFileSync(join(ROOT, 'src', 'content', 'yt-transcript.js'), 'utf8')}; true`);
    await page.eval(`(() => {
      const h = (tag, attrs, ...children) => {
        const el = document.createElement(tag);
        for (const [key, value] of Object.entries(attrs || {})) {
          if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
          else if (value === true) el.setAttribute(key, '');
          else if (value !== false && value != null) el.setAttribute(key, value);
        }
        el.append(...children.filter((child) => child != null));
        return el;
      };
      const noop = () => {};
      const panel = LVTranscript.create({ h, renderTokens: (text) => [text], formatTime: String, onSeek: noop, onPick: noop, onExport: noop, onToggle: noop });
      panel.mount(document.body);
      panel.setHeight(500); // youtube.js gives the panel the height of the player on every update
      window.__panel = panel.host.shadowRoot.querySelector('.panel');
      return true;
    })()`);
  });
  after(() => session?.close());

  const height = () => page.eval(`Math.round(window.__panel.getBoundingClientRect().height)`);
  const press = () => page.eval(`window.__panel.querySelector('.icon-btn').click(), true`);

  test('it collapses to its header and expands again, at the height of the player', async () => {
    assert.equal(await height(), 500);
    await press();
    assert.ok((await height()) < 80, 'only the header is left');
    assert.equal(await page.eval(`window.__panel.querySelector('.icon-btn').getAttribute('aria-expanded')`), 'false');
    await press();
    assert.equal(await height(), 500);
  });

  test('it has dark colours when youtube.js asks for them', async () => {
    const background = `getComputedStyle(window.__panel).backgroundColor`;
    assert.equal(await page.eval(background), 'rgb(255, 255, 255)');
    await page.eval(`window.__panel.dataset.lvTheme = 'dark', true`);
    assert.equal(await page.eval(background), 'rgb(30, 34, 48)');
    assert.equal(await page.eval(`getComputedStyle(window.__panel).color`), 'rgb(241, 243, 247)');
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/transcript-dark.png`);
  });
});
