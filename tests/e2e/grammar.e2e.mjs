import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';
import { asksGrammarQuestion } from '../../src/shared/grammar.js';
import { todayStr } from '../../src/shared/srs.js';

/*
 * Grammar from saved examples: the Grammar page, its practice, and the Grammar panel with the AI
 * explanation. The extension copy talks to a local stand in for the Anthropic API, so no test calls
 * the real API.
 */
const KEY = `sk-ant-api03-${'g'.repeat(40)}good`;

const WORDS = [
  { key: 'bridge', word: 'bridge', type: 'noun', meaning: 'cây cầu', status: 'learning', due: '2000-01-01', interval: 3, row: 2, examples: 1, examplesText: ['The old bridge was built after the war had ended.'], sources: [] },
  { key: 'give up', word: 'give up', type: 'phrasal verb', meaning: 'từ bỏ', status: '', row: 3, examples: 1, examplesText: ['She finally gave up smoking last year.'], sources: [] },
];

const EXPLANATION = {
  summary: 'Câu này kể hai việc trong quá khứ theo thứ tự.',
  points: [
    { topic: 'passive', name: 'Passive voice', quote: 'was built', form: 'was / were + past participle', explanation: 'Nhấn mạnh cây cầu, không phải người xây.', examples: ['The house was painted last year.', 'The letters were sent yesterday.'], level: 'B1' },
    { topic: 'past_perfect', name: 'Past perfect', quote: 'had ended', form: 'had + past participle', explanation: 'Chiến tranh kết thúc trước khi cầu được xây.', examples: ['She had left before I came.'], level: 'B1' },
  ],
  word_note: 'bridge là danh từ đếm được.',
};

const WRITING = { verdict: 'partly', feedback: 'Bạn đã dùng câu bị động, nhưng sai dạng động từ.', mistakes: [{ wrong: 'stole', fix: 'stolen', why: 'Sau was cần quá khứ phân từ.' }], better: 'My phone was stolen yesterday.' };

function startFakeAnthropic() {
  const requests = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      requests.push({ path: req.url, body });
      const send = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
      if (req.headers['x-api-key'] !== KEY) return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
      const answer = body.messages?.[0]?.content.includes('<learner_sentence>') ? WRITING : EXPLANATION;
      send(200, { id: 'msg_test', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((done) => server.close(done)) })));
}

describe('Grammar from saved examples', { skip: skipReason }, () => {
  let api;
  let session;
  let page;

  const text = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`);
  const visible = (selector) => `!!document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).closest('[hidden]')`;
  const click = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).click(), true`);
  const clickText = (selector, label) => page.eval(`[...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.trim() === ${JSON.stringify(label)}).click(), true`);

  before(async () => {
    api = await startFakeAnthropic();
    session = await startBrowser({ anthropicOrigin: api.origin });
    page = await session.page('src/grammar/grammar.html');
    await page.waitFor(`document.readyState === 'complete'`);
    await seedWords(page, WORDS);
    await setSettings(page, { meaningLang: 'vi' });
    await page.reload();
    await page.waitFor(visible('#overview'));
  });
  after(async () => {
    await session?.close();
    await api?.close();
  });

  test('the overview counts the points found in the saved sentences', async () => {
    assert.match(await text('#summary'), /^LingoLens found 3 grammar points in 2 of your sentences\./);
    assert.equal(await text('[data-point="passive"] .point-card-count'), 'In 1 of your sentences');
    assert.equal(await text('[data-point="verb_ing"] .point-card-count'), 'In 1 of your sentences');
    assert.equal(await text('[data-point="wish"] .point-card-count'), 'Not in your sentences yet');
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('.level.found .point-card')].map((el) => el.dataset.point)`), ['past_perfect', 'passive', 'verb_ing'], 'the points found come first');
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('[data-suggested]')].map((el) => [el.dataset.suggested, el.querySelector('.point-card-reason').textContent])`), [
      ['passive', 'In 1 of your sentences, not practised yet'],
      ['past_perfect', 'In 1 of your sentences, not practised yet'],
      ['verb_ing', 'In 1 of your sentences, not practised yet'],
    ]);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/grammar.png`);
  });

  test('a point shows its explanation in the learner language and the sentences that use it', async () => {
    await click('[data-point="passive"]');
    await page.waitFor(visible('#point'));
    assert.equal(await text('#point-name'), 'Passive voice');
    assert.match(await text('#point-use'), /Câu bị động/);
    assert.equal(await text('#mine-title'), 'Your sentences (1)');
    assert.equal(await text('#mine .grammar-mark'), 'was built');
    assert.match(await page.eval(`location.search`), /point=passive/);
  });

  test('a practice round asks to put the marked words back in order', async () => {
    await click('#practise');
    await page.waitFor(visible('#practice'));
    assert.equal(await text('#practice-name'), 'Passive voice');
    assert.equal(await text('#practice-count'), '1 of 2', 'one sentence of the learner and the example of the point');
    // Both sentences mark "was built": "The old bridge was built ..." and the example "This bridge was built in 1890."
    for (let round = 0; round < 2; round += 1) {
      for (const word of ['was', 'built']) await clickText('#practice-words .word-tile:not(:disabled)', word);
      await page.waitFor(`!document.querySelector('#practice-check').disabled`);
      await click('#practice-check');
      await page.waitFor(visible('#practice-result'));
      assert.equal(await text('#practice-result'), 'Right, well done.');
      await click('#practice-next');
    }
    await page.waitFor(visible('#point'));
    assert.match(await text('#practise-note'), /^Last round: 2 of 2 right\. Practised 2 times, 2 right/);
    const log = await page.eval(`chrome.storage.local.get('grammarPractice').then((r) => r.grammarPractice.passive)`);
    assert.equal(log.tried, 2);
  });

  test('without a key, a sentence offers the free points and the copy and paste route', async () => {
    await clickText('#mine .grammar-toggle', 'Explain');
    await page.waitFor(visible('#mine .grammar-panel'));
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('#mine .grammar-points .grammar-name')].map((el) => el.textContent)`), ['Passive voice', 'Past perfect']);
    await page.waitFor(visible('#mine .grammar-panel .ai-paste'));
    assert.equal(api.requests.length, 0, 'nothing is sent');
  });

  test('a sentence of your own is checked by the rules at once, and your own AI chat is offered without a key', async () => {
    await page.eval(`(() => { const box = document.querySelector('#write-box'); box.value = 'My phone was stolen yesterday.'; return true; })()`);
    await click('#write-check');
    await page.waitFor(visible('#write-result .write-free'));
    assert.equal(await text('#write-result .write-free'), 'LingoLens found this point in your sentence: "was stolen".');
    await page.waitFor(visible('#write-result .ai-paste'));
    await page.eval(`(() => { const box = document.querySelector('#write-box'); box.value = 'My phone was stole yesterday'; return true; })()`);
    await click('#write-check');
    await page.waitFor(`/did not find this point/.test(document.querySelector('#write-result .write-free')?.textContent || '')`);
    assert.equal(api.requests.length, 0);
  });

  test('with a key, Explain with AI shows the explanation and keeps it', async () => {
    await page.eval(`chrome.storage.local.set({ aiCheck: { provider: 'anthropic', apiKey: ${JSON.stringify(KEY)}, model: 'claude-sonnet-5-5', enabled: false } }).then(() => true)`);
    await page.reload();
    await page.waitFor(visible('#point'));
    await clickText('#mine .grammar-toggle', 'Explain');
    await page.waitFor(`[...document.querySelectorAll('#mine .grammar-panel button')].some((b) => b.textContent === 'Explain with AI')`);
    await clickText('#mine .grammar-panel button', 'Explain with AI');
    await page.waitFor(visible('#mine .grammar-note'));
    assert.match(await text('#mine .grammar-note'), /Câu này kể hai việc[\s\S]*Passive voice[\s\S]*The house was painted last year\.[\s\S]*bridge: bridge là danh từ đếm được\./);
    assert.equal(api.requests.length, 1);
    const sent = api.requests[0].body.messages[0].content;
    assert.match(sent, /<sentence>The old bridge was built after the war had ended\.<\/sentence>/);
    assert.match(sent, /- Passive voice: "was built"/);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/grammar-ai.png`);
  });

  test('a kept explanation is shown again at once, without asking twice', async () => {
    await page.reload();
    await page.waitFor(visible('#point'));
    await clickText('#mine .grammar-toggle', 'Explain');
    await page.waitFor(visible('#mine .grammar-note'));
    assert.equal(api.requests.length, 1);
  });

  test('with a key, Check with AI says how the point is used and suggests a correct version', async () => {
    await page.eval(`(() => { const box = document.querySelector('#write-box'); box.value = 'My phone was stole yesterday'; return true; })()`);
    await click('#write-check');
    await page.waitFor(`[...document.querySelectorAll('#write-result button')].some((b) => b.textContent === 'Check with AI')`);
    await clickText('#write-result button', 'Check with AI');
    await page.waitFor(visible('#write-result .write-ai'));
    assert.equal(await text('#write-result .write-verdict'), 'Nearly there');
    assert.match(await text('#write-result .write-ai'), /stole → stolen[\s\S]*A correct version: My phone was stolen yesterday\./);
    const sent = api.requests.at(-1).body.messages[0].content;
    assert.match(sent, /<grammar_point>Passive voice: be \+ past participle<\/grammar_point>/);
    assert.match(sent, /<learner_sentence>My phone was stole yesterday<\/learner_sentence>/);
    const log = await page.eval(`chrome.storage.local.get('grammarPractice').then((r) => r.grammarPractice.passive)`);
    assert.deepEqual([log.tried, log.right], [3, 2], 'a sentence that is not quite right counts as tried');
    if (process.env.LINGOLENS_SHOTS) {
      await page.eval(`document.querySelector('#write-title').scrollIntoView(), true`);
      await page.screenshot(`${process.env.LINGOLENS_SHOTS}/grammar-writing.png`);
    }
  });

  test('on My words, the Grammar button of an example opens the same panel, and stays open while the list is drawn again', async () => {
    const asked = api.requests.length;
    const words = await session.page('src/words/words.html');
    await words.waitFor(`document.querySelectorAll('.word-row').length === 2`);
    await words.eval(`[...document.querySelectorAll('.word-row')].find((row) => row.querySelector('.row-word').firstChild.textContent === 'bridge').click(), true`);
    await words.waitFor(`!!document.querySelector('.details .grammar-toggle')`);
    await words.eval(`document.querySelector('.details .grammar-toggle').click(), true`);
    await words.waitFor(`!!document.querySelector('.details .grammar-note')`);
    assert.deepEqual(await words.eval(`[...document.querySelectorAll('.details .grammar-points .grammar-name')].map((el) => el.textContent)`), ['Passive voice', 'Past perfect']);
    assert.equal(await words.eval(`document.querySelector('.details .grammar-toggle').getAttribute('aria-expanded')`), 'true');
    // A change to the words draws the list again; the open panel is kept.
    await words.eval(`chrome.storage.local.get(null).then(async (all) => { const name = Object.keys(all).find((k) => k.startsWith('vocabBucket')); all[name][0].meaning = 'cây cầu bắc qua sông'; await chrome.storage.local.set({ [name]: all[name] }); return true; })`);
    await words.waitFor(`/bắc qua sông/.test(document.querySelector('.details').textContent)`);
    assert.ok(await words.eval(`!!document.querySelector('.details .grammar-note')`));
    assert.equal(api.requests.length, asked, 'the kept explanation is used');
    await words.eval(`document.querySelector('.details .grammar-toggle').click(), true`);
    await words.waitFor(`!document.querySelector('.details .grammar-panel')`);
  });

  test('on a review card, Grammar under an example opens the panel once the answer is shown', async () => {
    const review = await session.page('src/review/review.html');
    await review.waitFor(`!document.querySelector('#card').hidden`);
    await review.eval(`(() => { const s = document.querySelector('#card-style'); s.value = 'flashcards'; s.dispatchEvent(new Event('change')); return true; })()`);
    await review.waitFor(`!document.querySelector('#show').hidden`);
    assert.equal(await review.eval(`document.querySelector('#card-word').textContent`), 'bridge');
    await review.eval(`document.querySelector('#show').click(), true`);
    await review.waitFor(`!document.querySelector('#answer').hidden`);
    await review.eval(`document.querySelector('#card-examples .grammar-link').click(), true`);
    await review.waitFor(`!!document.querySelector('#card-examples .grammar-note')`);
    assert.equal(await review.eval(`document.querySelector('#card-examples .grammar-link').getAttribute('aria-expanded')`), 'true');
    assert.equal(await review.eval(`getComputedStyle(document.querySelector('#card-examples .grammar-panel .grammar-name')).flexGrow`), '0', 'the styles of the example line stay out of the panel');
    await review.eval(`document.querySelector('#card-examples .grammar-link').click(), true`);
    await review.waitFor(`!document.querySelector('#card-examples .grammar-panel')`);
  });

  test('a review card sometimes asks which grammar point is marked, and the answer never changes the review', async () => {
    // The question comes on about one card in three, the same all day, so the test reviews a word that asks today.
    const today = todayStr();
    const names = ['bridge', 'tower', 'castle', 'tunnel', 'station', 'harbour', 'temple', 'palace', 'stadium', 'library', 'museum', 'market', 'airport', 'school', 'factory', 'hospital', 'theatre', 'cathedral', 'fortress', 'lighthouse'];
    const name = names.find((key) => asksGrammarQuestion(key, today));
    await seedWords(page, [{ ...WORDS[0], key: name, word: name, examplesText: [`The old ${name} was built after the war had ended.`] }]);
    const review = await session.page('src/review/review.html');
    await review.waitFor(`!document.querySelector('#card').hidden`);
    await review.eval(`(() => { const s = document.querySelector('#card-style'); s.value = 'flashcards'; s.dispatchEvent(new Event('change')); return true; })()`);
    await review.waitFor(`!document.querySelector('#show').hidden`);
    assert.equal(await review.eval(`document.querySelector('#card-word').textContent`), name);
    await review.eval(`document.querySelector('#show').click(), true`);
    await review.waitFor(`!document.querySelector('#answer').hidden`);
    await review.waitFor(`!document.querySelector('#grammar-quiz').hidden`);
    const options = await review.eval(`[...document.querySelectorAll('#grammar-quiz-options button')].map((b) => b.dataset.point)`);
    assert.equal(options.length, 3);
    const marked = await review.eval(`document.querySelector('#grammar-quiz-sentence mark').textContent`);
    const answer = marked === 'was built' ? 'passive' : 'past_perfect';
    const tried = () => review.eval(`chrome.storage.local.get('grammarPractice').then((r) => r.grammarPractice?.[${JSON.stringify(answer)}]?.tried || 0)`);
    const before = await tried();
    await review.eval(`document.querySelector('#grammar-quiz-options [data-point="${answer}"]').click(), true`);
    await review.waitFor(`!document.querySelector('#grammar-quiz-result').hidden`);
    assert.match(await review.eval(`document.querySelector('#grammar-quiz-result').textContent`), /^Right\. /);
    assert.ok(await review.eval(`document.querySelector('#grammar-quiz-options [data-point="${answer}"]').classList.contains('right')`));
    assert.equal(await tried(), before + 1, 'kept with the other grammar practice');
    assert.equal(await review.eval(`document.querySelector('#ratings').hidden`), false, 'the card still waits for its rating');
    if (process.env.LINGOLENS_SHOTS) await review.screenshot(`${process.env.LINGOLENS_SHOTS}/review-grammar-question.png`);

    // Switched off in the popup, no card asks.
    await setSettings(page, { grammarQuestions: false });
    await review.reload();
    await review.waitFor(`!document.querySelector('#show').hidden`);
    await review.eval(`document.querySelector('#show').click(), true`);
    await review.waitFor(`!document.querySelector('#answer').hidden`);
    assert.equal(await review.eval(`document.querySelector('#grammar-quiz').hidden`), true);
    await setSettings(page, { grammarQuestions: true });
    await seedWords(page, WORDS);
  });

  test('in Sentence practice, Grammar in this sentence opens the panel after checking, and closes for the next sentence', async () => {
    const practice = await session.page('src/sentences/sentences.html');
    await practice.waitFor(`!document.querySelector('#card').hidden`);
    assert.ok(await practice.eval(`!!document.querySelector('#grammar-open').closest('[hidden]')`), 'hidden until the answer is checked');
    await practice.eval(`document.querySelector('#give-up').click(), true`);
    await practice.waitFor(`!document.querySelector('#feedback').hidden`);
    await practice.eval(`document.querySelector('#grammar-open').click(), true`);
    await practice.waitFor(`!!document.querySelector('#grammar-box .grammar-panel')`);
    const sentence = await practice.eval(`document.querySelector('#grammar-box .grammar-sentence').textContent`);
    assert.ok(['The old bridge was built after the war had ended.', 'She finally gave up smoking last year.'].includes(sentence), sentence);
    assert.equal(await practice.eval(`document.querySelector('#grammar-open').getAttribute('aria-expanded')`), 'true');
    await practice.eval(`document.querySelector('.rate.good').click(), true`);
    await practice.waitFor(`document.querySelector('#feedback').hidden`);
    assert.equal(await practice.eval(`document.querySelector('#grammar-box').childElementCount`), 0);
    assert.equal(await practice.eval(`document.querySelector('#grammar-open').getAttribute('aria-expanded')`), 'false');
  });
});
