import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { readWords, seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';

/*
 * Sentence practice with the learner's saved sentences. The translations are put in the page's cache
 * first, so the test never calls Google Translate.
 */
const WORDS = [
  { key: 'high leverage', word: 'high leverage', type: 'collocation', meaning: 'hiệu quả cao', status: 'learning', due: '2000-01-01', interval: 3, ease: 2.5, row: 2, examples: 1, examplesText: ['Ads are one of the most high leverage things that you can do to get initial traction.'], sources: ['https://www.youtube.com/watch?v=abcdefghijk&t=30s'] },
  { key: 'give up', word: 'give up', type: 'phrasal verb', meaning: 'từ bỏ', status: '', due: '', row: 3, examples: 1, examplesText: ['She finally gave up smoking last year.'], sources: ['https://example.com/story'] },
  { key: 'traction', word: 'traction', type: 'noun', meaning: 'sức hút', status: 'learning', due: '2099-01-01', interval: 30, ease: 2.5, row: 4, examples: 1, examplesText: ['We finally got traction with our first customers last spring.'], sources: [] },
  { key: 'context', word: 'context', type: 'noun', meaning: 'ngữ cảnh', status: 'known', row: 5, examples: 1, examplesText: ['Known words like context are never practised here.'], sources: [] },
];
const TRANSLATIONS = {
  'Ads are one of the most high leverage things that you can do to get initial traction.': 'Quảng cáo là một trong những cách hiệu quả cao nhất để tạo sức hút ban đầu.',
  'She finally gave up smoking last year.': 'Cuối cùng cô ấy đã từ bỏ thuốc lá vào năm ngoái.',
  'We finally got traction with our first customers last spring.': 'Cuối cùng chúng tôi đã có sức hút với những khách hàng đầu tiên vào mùa xuân năm ngoái.',
};

describe('Sentence practice', { skip: skipReason }, () => {
  let session;
  let popup;
  let page;

  const text = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const visible = (selector) => `!document.querySelector(${JSON.stringify(selector)}).closest('[hidden]')`;

  before(async () => {
    session = await startBrowser();
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup, WORDS);
    await setSettings(popup, { meaningLang: 'vi' });
    await popup.eval(`(async () => {
      const { hash } = await import('/src/shared/sentence-practice.js');
      const vi = Object.fromEntries(Object.entries(${JSON.stringify(TRANSLATIONS)}).map(([en, vi]) => [String(hash(en)), vi]));
      await chrome.storage.local.set({ sentenceTranslations: { vi } });
      return true;
    })()`);
    page = await session.page('src/sentences/sentences.html');
  });
  after(async () => {
    await session?.close();
  });

  test('the first sentence asks for a translation into Vietnamese, with the saved words marked', async () => {
    await page.waitFor(visible('#card'));
    assert.equal(await text('#progress'), 'Sentence 1 of 2', 'traction is in the first sentence, so it has none of its own, and known words are left out');
    assert.equal(await text('#card-kind'), 'English to Vietnamese');
    assert.equal(await text('#sentence'), WORDS[0].examplesText[0]);
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('#sentence mark')].map((m) => m.textContent + (m.classList.contains('other') ? ' (other)' : ''))`), ['high leverage', 'traction (other)']);
    assert.equal(await page.eval(`document.activeElement.id`), 'answer');

    await page.eval(`document.querySelector('#hint').click(), true`);
    assert.match(await text('#hint-text'), /high leverage: hiệu quả cao\s*traction: sức hút/);
  });

  test('a translation is compared with a machine translation and the saved meanings', async () => {
    await page.eval(`document.querySelector('#answer').focus(), true`);
    await page.call('Input.insertText', { text: 'Quảng cáo là cách hiệu quả cao để có sức hút ban đầu' });
    await page.key('Enter');
    await page.waitFor(visible('#feedback'));
    assert.match(await text('#word-check'), /your translation uses your meaning of "high leverage"/);
    assert.equal(await text('#model'), TRANSLATIONS[WORDS[0].examplesText[0]]);
    assert.match(await text('#meanings'), /high leverage.*hiệu quả cao \(you used it\).*traction.*sức hút \(you used it\)/s);
    assert.equal(await page.eval(`document.querySelector('#source').href`), WORDS[0].sources[0]);
    assert.equal(await page.eval(`document.activeElement.dataset.rating`), 'right', 'Got it is ready to press');
    await page.key('3', { text: '3' });
  });

  test('the next sentence is in Vietnamese and asks for English with the saved word', async () => {
    await page.waitFor(`document.querySelector('#progress').textContent === 'Sentence 2 of 2'`);
    assert.equal(await text('#card-kind'), 'Vietnamese to English');
    assert.equal(await text('#sentence'), TRANSLATIONS['She finally gave up smoking last year.']);
    assert.match(await text('#use-words'), /^Usegive upphrasal verb$/);

    await page.eval(`document.querySelector('#hint').click(), true`);
    assert.equal(await text('#hint-text'), 'S _ _   f _ _ _ _ _ _   g _ _ _   u _   s _ _ _ _ _ _   l _ _ _   y _ _ _ .');

    await page.eval(`document.querySelector('#answer').focus(), true`);
    await page.call('Input.insertText', { text: 'She gave up cigarettes last year' });
    await page.key('Enter');
    await page.waitFor(visible('#feedback'));
    assert.match(await text('#word-check'), /you used "give up"\. 71% of your sentence matches the original/);
    assert.deepEqual(
      await page.eval(`[...document.querySelectorAll('#model .cw')].map((w) => w.textContent + ':' + w.className.replace('cw ', ''))`),
      ['She:right', 'finally:missed', 'gave:right key', 'up:right key', 'smoking:wrong', 'last:right', 'year.:right']
    );
    assert.equal(await page.eval(`document.activeElement.dataset.rating`), 'partly');
    await page.key('2', { text: '2' });
  });

  test('the round ends with a summary, and the review schedule is not touched', async () => {
    await page.waitFor(visible('#notice'));
    assert.equal(await text('#notice-title'), 'Well done, that is the end of this round');
    assert.match(await text('#notice-text'), /1got it1partly0missed/);
    assert.match(await text('#notice-text'), /You worked with 3 saved words in 2 sentences\./);
    assert.match(await text('#notice-text'), /give up: từ bỏpartly/);

    const stored = await page.eval(`chrome.storage.local.get(['sentencePractice', 'outbox'])`);
    stored.vocab = await readWords(page);
    assert.equal(stored.sentencePractice.stats['give up'].lastRating, 'partly');
    assert.equal(stored.sentencePractice.stats['high leverage'].lastRating, 'right');
    assert.deepEqual(stored.vocab.entries.map((e) => [e.key, e.status, e.due]), WORDS.map((e) => [e.key, e.status, e.due]));
    assert.ok(!stored.outbox?.length, 'nothing is sent to the sheet');
    const { reviewLog } = await page.eval(`chrome.storage.local.get('reviewLog')`);
    assert.equal(reviewLog.practised, 2, 'each sentence counts for the streak and the daily goal');
    assert.equal(reviewLog.reviewed, 0, 'and not as a review');
  });

  test('one way only, and a new round with the words practised today', async () => {
    await page.eval(`(() => { const s = document.querySelector('#direction'); s.value = 'to-english'; s.dispatchEvent(new Event('change')); return true; })()`);
    await page.waitFor(visible('#card'));
    assert.equal(await text('#card-kind'), 'Vietnamese to English');
    await page.eval(`document.querySelector('#give-up').click(), true`);
    await page.waitFor(visible('#feedback'));
    assert.match(await text('#word-check'), /Here is the original sentence/);
    assert.equal(await page.eval(`document.activeElement.dataset.rating`), 'missed');
    assert.equal(await page.eval(`chrome.storage.local.get('sentencePractice').then((s) => s.sentencePractice.direction)`), 'to-english');
  });

  test('without a language, the page asks for one first', async () => {
    await setSettings(popup, { meaningLang: 'en' });
    await page.reload();
    await page.waitFor(visible('#notice'));
    assert.equal(await text('#notice-title'), 'Which language do you speak?');
    await page.eval(`(() => { document.querySelector('.lang-pick select').value = 'vi'; [...document.querySelectorAll('#notice-actions button')][0].click(); return true; })()`);
    await page.waitFor(visible('#card'));
    assert.equal(await popup.eval(`chrome.storage.sync.get('settings').then((s) => s.settings.meaningLang)`), 'vi');
  });

  test('the popup and the review page lead here', async () => {
    assert.equal(await popup.eval(`!!document.querySelector('#open-sentences')`), true);
    const review = await session.page('src/review/review.html');
    try {
      await review.waitFor(`document.readyState === 'complete'`);
      assert.equal(await review.eval(`document.querySelector('a[href="../sentences/sentences.html"]').textContent`), 'Sentence practice');
    } finally {
      await review.close();
    }
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
