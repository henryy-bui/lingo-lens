import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { todayStr, addDays } from '../../src/shared/srs.js';
import { seedWords, skipReason, startBrowser, SAMPLE_WORDS } from './setup.mjs';

describe('Progress page', { skip: skipReason }, () => {
  let session;
  let page;
  const today = todayStr();

  before(async () => {
    session = await startBrowser();
    page = await session.page('src/progress/progress.html');
    await page.waitFor(`document.readyState === 'complete'`);
    const words = SAMPLE_WORDS.map((w, i) => ({ ...w, added: addDays(today, -i * 4) }));
    words.push({ key: 'scrutiny', word: 'scrutiny', type: 'noun', status: 'learning', due: addDays(today, 2), interval: 1, lapses: 5, row: 6, added: addDays(today, -1), sources: ['https://www.youtube.com/watch?v=zzzzzzzzzzz'] });
    await seedWords(page, words);
    const history = { [today]: { reviewed: 6, fresh: 2 }, [addDays(today, -1)]: { reviewed: 4, fresh: 1, tested: 2, forgot: 1 }, [addDays(today, -2)]: { reviewed: 9, fresh: 0, tested: 8, forgot: 1 }, [addDays(today, -10)]: { reviewed: 3, fresh: 0 } };
    await page.eval(`chrome.storage.local.set({ reviewHistory: ${JSON.stringify(history)} }).then(() => true)`);
    await page.waitFor(`document.querySelector('#total').textContent === '5'`);
  });
  after(() => session?.close());

  test('the summary shows the streak, words, reviews and what is due', async () => {
    const tiles = await page.eval(`[...document.querySelectorAll('.tile')].map((t) => t.innerText.replace(/\\n+/g, ' | '))`);
    assert.match(tiles[0], /^Day streak \| 3 days \| Best: 3 days$/);
    assert.match(tiles[1], /^Words saved \| 5 \| 2 learning, 1 known, 2 new$/);
    assert.match(tiles[2], /^Reviews in 7 days \| 19 \| 3 in the 7 days before$/);
    assert.match(tiles[3], /^Due today \| 1 \| Plus 2 new words$/);
    assert.match(tiles[4], /^Words remembered \| 80% \| 8 of 10 reviews in 30 days\. 1 hard word$/);
    assert.match(await page.eval(`document.querySelector('#retention-note a').href`), /words\.html\?status=hard$/);
  });

  test('the charts and their tables show the numbers', async () => {
    assert.equal(await page.eval(`document.querySelectorAll('#chart-weeks .slot').length`), 12);
    assert.equal(await page.eval(`document.querySelectorAll('#chart-reviews .slot').length`), 30);
    assert.equal(await page.eval(`document.querySelectorAll('#chart-forecast .slot').length`), 7);
    const levels = await page.eval(`[...document.querySelectorAll('#chart-levels tbody tr')].map((r) => [...r.cells].map((c) => c.textContent).join(' '))`);
    assert.deepEqual(levels, ['A1 1', 'A2 2', 'B1 0', 'B2 0', 'C1 1', 'C2 0', 'Other 1']);
    const sources = await page.eval(`[...document.querySelectorAll('.hbar-label')].map((l) => l.textContent)`);
    assert.deepEqual(sources, ['YouTube', 'example.com', 'lingolens-sample.pdf']);
  });

  test('pointing at a column shows its value', async () => {
    // Scrolling hides the tooltip, so the chart is brought into view first and the page left to settle.
    await page.eval(`new Promise((done) => { [...document.querySelectorAll('#chart-reviews .slot')].at(-1).scrollIntoView({ block: 'center' }); setTimeout(() => done(true), 300); })`);
    const point = await page.eval(`(() => { const s = [...document.querySelectorAll('#chart-reviews .slot')].at(-1).getBoundingClientRect(); return [s.left + s.width / 2, s.bottom - 5]; })()`);
    await page.hover(point[0], point[1]);
    const tip = await page.waitFor(`!document.querySelector('#tooltip').hidden && document.querySelector('#tooltip').innerText`);
    assert.match(tip, /^6 reviews\n/);
  });

  test('the page says when the answers of other computers were last read', async () => {
    assert.equal(await page.eval(`document.querySelector('#sync-note').textContent`), '', 'nothing before the first sync');
    await page.eval(`chrome.storage.local.set({ progressSync: { computer: 'Linux test', sheet: 'test-sheet', tab: null, own: {}, others: {}, earlier: {}, changedAt: 0, syncedAt: Date.now() } }).then(() => true)`);
    const note = await page.waitFor(`document.querySelector('#sync-note').textContent`);
    assert.match(note, /^They include your other computers, as of .+\.$/);
  });

  test('no errors were logged', async () => {
    if (process.env.LINGOLENS_SHOTS) {
      await page.eval(`window.scrollTo(0, 0), true`);
      await page.screenshot(`${process.env.LINGOLENS_SHOTS}/progress.png`);
    }
    assert.deepEqual(page.errors(), []);
  });
});
