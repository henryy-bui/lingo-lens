import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import '../../src/shared/common.js';
import '../../src/shared/cefr-data.js';
import { SAMPLE_WORDS, seedWords, setSettings, skipReason, startBrowser, startServer } from './setup.mjs';

/*
 * A learner with 5,000 saved words. Highlighting a long page must stay quick, and a review answer
 * (which only changes a word's colour) must not make every open page work through all the words
 * again. The budgets are generous, so a slow computer does not fail them, but a return to slow
 * code would.
 */
const WORDS = 5000;
const PAGE_BUDGET_MS = 6000;
const ANSWER_BUDGET_MS = 3000;

function largeList() {
  const sample = new Set(SAMPLE_WORDS.map((w) => w.key));
  const seen = new Set(sample);
  const entries = SAMPLE_WORDS.map((w) => ({ ...w }));
  const types = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb' };
  for (const item of String(globalThis.LV_CEFR_LIST).split('|')) {
    if (entries.length >= WORDS) break;
    const [word, pos] = item.split(':');
    if (!word || seen.has(word)) continue;
    seen.add(word);
    const n = entries.length;
    entries.push({
      key: word,
      word,
      type: types[pos] || '',
      meaning: `the meaning of ${word}`,
      ipa: '',
      status: ['', 'learning', 'known'][n % 3],
      due: n % 3 === 1 ? '2026-12-01' : '',
      interval: n % 3 === 1 ? 3 : null,
      ease: n % 3 === 1 ? 2.5 : null,
      row: n + 2,
      added: '2026-11-20',
      examples: 2,
      examplesText: [`An example sentence that uses ${word} in context.`, `Another example with ${word} in it.`],
      sources: [`https://www.youtube.com/watch?v=video${n}&t=30s`],
    });
  }
  return entries;
}

/** What the page should show, counted in Node with the same matcher the website script uses. */
function expectedMarks(entries, texts) {
  const { phraseIndex, byKey } = globalThis.LV.buildTermIndex(entries);
  const keys = texts.flatMap((text) => globalThis.LV.findKnownTerms(text, phraseIndex).map((m) => m.key));
  const known = keys.filter((key) => byKey.get(key).status === 'known').length;
  return { total: keys.length, known, keys };
}

describe('A long word list', { skip: skipReason }, () => {
  let session;
  let server;
  let popup;
  let page;
  const entries = largeList();

  before(async () => {
    server = await startServer();
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup, entries);
    await setSettings(popup, { webHighlight: true, levelMarks: '' });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.length > 0)`);
  });
  after(async () => {
    await session?.close();
    await server?.close();
  });

  const counts = `(() => ({ learning: CSS.highlights.get('lingolens-learning')?.size || 0, known: CSS.highlights.get('lingolens-known')?.size || 0 }))()`;
  let expected;

  test(`highlights a long page with ${WORDS} saved words within the budget`, async (t) => {
    assert.equal(entries.length, WORDS);
    const started = Date.now();
    page = await session.browser.open(`${server.origin}/long-article.html`);
    const texts = await page.waitFor(`document.readyState === 'complete' && [...document.querySelectorAll('h1, p')].map((p) => p.textContent)`);
    expected = expectedMarks(entries, texts);
    assert.ok(expected.total > 2000, `the page has many saved words (${expected.total})`);
    const shown = await page.waitFor(`(() => { const c = ${counts}; return c.learning + c.known === ${expected.total} && c; })()`, PAGE_BUDGET_MS + 4000);
    const ms = Date.now() - started;
    t.diagnostic(`${expected.total} words highlighted in ${ms} ms`);
    assert.equal(shown.known, expected.known);
    assert.ok(ms < PAGE_BUDGET_MS, `took ${ms} ms`);
  });

  test('a review answer recolours the words quickly', async (t) => {
    const key = 'remember';
    const times = expected.keys.filter((k) => k === key).length;
    assert.ok(times > 10);
    const target = entries.find((e) => e.key === key);
    assert.notEqual(target.status, 'known');
    const before = await page.eval(counts);
    const started = Date.now();
    // The background stores the whole list again after every answer, with one word changed.
    await popup.eval(`(async () => {
      const { vocab } = await chrome.storage.local.get('vocab');
      vocab.entries.find((e) => e.key === ${JSON.stringify(key)}).status = 'known';
      await chrome.storage.local.set({ vocab });
      return true;
    })()`);
    await page.waitFor(`${counts}.known === ${before.known + times}`, ANSWER_BUDGET_MS + 4000);
    const ms = Date.now() - started;
    t.diagnostic(`recoloured ${times} words in ${ms} ms`);
    assert.ok(ms < ANSWER_BUDGET_MS, `took ${ms} ms`);
    assert.equal((await page.eval(counts)).learning, before.learning - times);
  });

  test('no errors were logged', () => {
    assert.deepEqual(page.errors(), []);
  });
});
