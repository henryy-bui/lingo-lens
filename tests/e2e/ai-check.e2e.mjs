import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { sleep } from './chrome.mjs';
import { seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';

/*
 * The optional AI check in Sentence practice. The extension copy talks to a local stand in for the
 * Anthropic API, which records each request and answers like Claude would, so no test calls the real API.
 */
const GOOD_KEY = `sk-ant-api03-${'g'.repeat(40)}good`;
const BAD_KEY = `sk-ant-api03-${'b'.repeat(40)}bad1`;
const BEDROCK_KEY = `ABSK${'R'.repeat(60)}aws1`;

const WORDS = [
  { key: 'high leverage', word: 'high leverage', type: 'collocation', meaning: 'hiệu quả cao', status: 'learning', due: '2000-01-01', interval: 3, ease: 2.5, row: 2, examples: 1, examplesText: ['Ads are one of the most high leverage things that you can do to get initial traction.'], sources: [] },
  { key: 'give up', word: 'give up', type: 'phrasal verb', meaning: 'từ bỏ', status: '', due: '', row: 3, examples: 1, examplesText: ['She finally gave up smoking last year.'], sources: [] },
];
const TRANSLATIONS = {
  'Ads are one of the most high leverage things that you can do to get initial traction.': 'Quảng cáo là một trong những cách hiệu quả cao nhất để tạo sức hút ban đầu.',
  'She finally gave up smoking last year.': 'Cuối cùng cô ấy đã từ bỏ thuốc lá vào năm ngoái.',
};

/* What the stand in answers, by the learner's answer. */
const ANSWERS = {
  'She gave up cigarettes last year': {
    verdict: 'right',
    word_use: 'used',
    feedback: 'Câu của bạn có cùng nghĩa với câu gốc.',
    mistakes: [{ wrong: 'cigarettes', fix: 'smoking', why: '"give up smoking" tự nhiên hơn.' }],
    better: 'She gave up smoking last year.',
  },
  'She quit smoking last year': { verdict: 'partly', word_use: 'missing', feedback: 'Nghĩa đúng, nhưng bạn chưa dùng từ đã lưu.', mistakes: [], better: 'She gave up smoking last year.' },
};

function startFakeAnthropic() {
  const requests = [];
  const state = { busyOnce: false };
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      requests.push({ path: req.url, headers: req.headers, body });
      const send = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
      const authorized = req.url.startsWith('/bedrock') ? req.headers.authorization === `Bearer ${BEDROCK_KEY}` : req.headers['x-api-key'] === GOOD_KEY;
      if (!authorized) return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
      if (req.url === '/v1/messages/count_tokens') return send(200, { input_tokens: 420 });
      if (state.busyOnce) {
        state.busyOnce = false;
        return send(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } });
      }
      const nova = req.url.startsWith('/bedrock-runtime/');
      const asked = nova ? body.messages[0].content[0].text : body.messages?.[0]?.content || '';
      const answer = asked.match(/<answer>(.*)<\/answer>/)?.[1] || '';
      const reply = ANSWERS[answer] || { verdict: 'missed', word_use: 'missing', feedback: 'Thử lại nhé.', mistakes: [], better: '' };
      if (nova) return send(200, { output: { message: { role: 'assistant', content: body.toolConfig ? [{ toolUse: { toolUseId: 't1', name: 'give_answer', input: reply } }] : [{ text: 'OK' }] } }, stopReason: body.toolConfig ? 'tool_use' : 'end_turn' });
      send(200, { id: 'msg_test', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] });
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, requests, state, close: () => new Promise((done) => server.close(done)) }))
  );
}

describe('AI check in Sentence practice', { skip: skipReason }, () => {
  let api;
  let session;
  let popup;
  let page;

  const text = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const visible = (selector) => `!document.querySelector(${JSON.stringify(selector)}).closest('[hidden]')`;
  const typeInto = async (selector, value) => {
    await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ''; el.focus(); return true; })()`);
    await page.call('Input.insertText', { text: value });
  };
  const answerWith = async (value) => {
    await typeInto('#answer', value);
    await page.key('Enter');
    await page.waitFor(visible('#feedback'));
  };

  before(async () => {
    api = await startFakeAnthropic();
    session = await startBrowser({ anthropicOrigin: api.origin });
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
    await api?.close();
  });

  test('it is off at first: only the free checks run, and your own AI chat is offered', async () => {
    await page.waitFor(visible('#card'));
    assert.equal(await text('#ai-settings'), 'AI check: Off');
    await answerWith('Quảng cáo là cách hiệu quả cao để có sức hút ban đầu');
    assert.equal(await page.eval(visible('#ai-review')), false);
    assert.equal(await page.eval(visible('#ai-paste')), true);
    assert.equal(await page.eval(`document.querySelector('#ai-paste').open`), false, 'folded until the learner asks');
    assert.equal(api.requests.length, 0, 'nothing is sent to Anthropic');
  });

  test('without a key, the learner copies the check into their own AI chat and pastes the reply back', async () => {
    await page.eval(`(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async (text) => { window.copied = text; } });
      document.querySelector('#ai-paste').open = true;
      document.querySelector('#ai-paste-panel-copy').click();
      return true;
    })()`);
    await page.waitFor(visible('#ai-paste-panel-status'));
    assert.match(await text('#ai-paste-panel-status'), /^Copied\./);
    const copied = await page.eval(`window.copied`);
    assert.match(copied, /whose own language is Vietnamese/);
    assert.match(copied, /<answer>Quảng cáo là cách hiệu quả cao để có sức hút ban đầu<\/answer>/);
    assert.match(copied, /Reply with one JSON object inside a single ```json code block/);

    await typeInto('#ai-paste-panel-reply', 'Looks good to me!');
    await page.eval(`document.querySelector('#ai-paste-panel-read').click(), true`);
    await page.waitFor(`document.querySelector('#ai-paste-panel-status').classList.contains('problem')`);
    assert.match(await text('#ai-paste-panel-status'), /copy the whole reply/);

    // A reply in the wrong form can be asked for again in the same chat.
    await page.waitFor(visible('#ai-paste-panel-fix'));
    await page.eval(`document.querySelector('#ai-paste-panel-fix').click(), true`);
    await page.waitFor(`/same chat/.test(document.querySelector('#ai-paste-panel-status').textContent)`);
    assert.match(await page.eval(`window.copied`), /^Your last reply could not be read\./);

    const reply = { verdict: 'right', word_use: 'used', feedback: 'Bản dịch đúng nghĩa.', mistakes: [], better: 'Quảng cáo là một trong những cách hiệu quả cao nhất để tạo sức hút ban đầu.' };
    await typeInto('#ai-paste-panel-reply', '```json\n' + JSON.stringify(reply) + '\n```');
    await page.eval(`document.querySelector('#ai-paste-panel-read').click(), true`);
    await page.waitFor(`document.querySelector('#ai-verdict').textContent !== ''`);
    assert.equal(await text('#ai-verdict'), 'Means the same');
    assert.equal(await text('#ai-feedback'), 'Bản dịch đúng nghĩa.');
    assert.match(await text('#ai-note'), /^Checked by your own AI chat\./);
    assert.equal(await page.eval(`document.querySelector('.rate.suggested').dataset.rating`), 'right');
    assert.equal(await page.eval(`document.querySelector('#ai-paste').open`), false);
    assert.equal(api.requests.length, 0, 'nothing is sent to Anthropic');
  });

  test('a key Anthropic refuses is not saved', async () => {
    await page.eval(`document.querySelector('#ai-nudge-open').click(), true`);
    await page.waitFor(`document.querySelector('#ai-dialog').open`);
    assert.equal(await page.eval(`document.querySelector('#ai-model').value`), 'claude-opus-5-5');
    assert.match(await page.eval(`document.querySelector('#ai-model').selectedOptions[0].textContent`), /^Claude Opus 5\.5, about 1 US cent per answer$/);
    await typeInto('#ai-key', BAD_KEY);
    await page.key('Enter', { text: '\r' });
    await page.waitFor(`document.querySelector('#ai-form-status').classList.contains('problem')`);
    assert.match(await text('#ai-form-status'), /Anthropic did not accept this API key \(error 401\)/);
    assert.equal(await page.eval(`chrome.storage.local.get('aiCheck').then((s) => s.aiCheck ?? null)`), null);
  });

  test('a good key is tried for free, then saved, and the page never gets it back', async () => {
    const before = api.requests.length;
    await typeInto('#ai-key', GOOD_KEY);
    await page.key('Enter', { text: '\r' });
    await page.waitFor(`document.querySelector('#ai-form-status').classList.contains('done')`);
    assert.equal(await text('#ai-form-status'), 'Saved. The AI will check your next answer.');
    assert.equal(await text('#ai-settings'), 'AI check: On');
    const tried = api.requests.slice(before);
    assert.deepEqual(tried.map((r) => r.path), ['/v1/messages/count_tokens']);
    assert.equal(tried[0].headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.equal(tried[0].headers['anthropic-version'], '2026-10-21');
    assert.equal(await page.eval(`document.querySelector('#ai-key').value`), '');
    assert.match(await page.eval(`document.querySelector('#ai-key').placeholder`), /ending in good$/);
    const status = await page.eval(`chrome.runtime.sendMessage({ type: 'AI_CHECK_STATUS' })`);
    assert.ok(!JSON.stringify(status).includes(GOOD_KEY));
    await page.eval(`document.querySelector('#ai-close').click(), true`);
    await page.key('3', { text: '3' });
  });

  test('Claude reviews the answer, accepts other wording and suggests a more natural version', async () => {
    await page.waitFor(`document.querySelector('#progress').textContent === 'Sentence 2 of 2'`);
    const before = api.requests.length;
    await answerWith('She gave up cigarettes last year');
    assert.match(await text('#word-check'), /71% of your sentence matches the original/, 'the free check shows at once');
    await page.waitFor(`document.querySelector('#ai-verdict').textContent !== ''`);
    assert.equal(await text('#ai-verdict'), 'Means the same');
    assert.equal(await text('#ai-feedback'), 'Câu của bạn có cùng nghĩa với câu gốc.');
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('#ai-mistakes li')].map((li) => [li.querySelector('del').textContent, li.querySelector('ins').textContent, li.querySelector('.why').textContent])`), [
      ['cigarettes', 'smoking', '"give up smoking" tự nhiên hơn.'],
    ]);
    assert.equal(await text('#ai-better'), 'She gave up smoking last year.');
    assert.equal(await page.eval(`document.querySelector('#yours .ai-wrong').textContent`), 'cigarettes');
    assert.match(await text('#ai-note'), /^Checked by Claude Opus 5\.5\./);
    assert.equal(await page.eval(`document.activeElement.dataset.rating`), 'right', 'Claude\'s judgement becomes the suggested rating');

    const sent = api.requests.slice(before);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].path, '/v1/messages');
    assert.equal(sent[0].body.model, 'claude-opus-5-5');
    assert.equal(sent[0].body.fallbacks, 'default');
    assert.equal(sent[0].headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
    assert.equal(sent[0].body.output_config.format.type, 'json_schema');
    assert.match(sent[0].body.system, /given a sentence in Vietnamese and wrote it in English/);
    assert.match(sent[0].body.messages[0].content, /<saved_word>give up \(phrasal verb\)<\/saved_word>/);
    await page.key('3', { text: '3' });
    await page.waitFor(visible('#notice'));
  });

  test('when Anthropic is busy the free check stays, and Try again asks once more', async () => {
    await page.eval(`(() => { const s = document.querySelector('#direction'); s.value = 'to-english'; s.dispatchEvent(new Event('change')); return true; })()`);
    await page.waitFor(visible('#card'));
    api.state.busyOnce = true;
    await answerWith('She quit smoking last year');
    await page.waitFor(`document.querySelector('#ai-review').classList.contains('problem')`);
    assert.match(await text('#ai-status'), /Anthropic is busy right now/);
    assert.match(await text('#word-check'), /does not use "high leverage" yet/, 'the new round starts with the word due first');
    await page.eval(`[...document.querySelectorAll('#ai-status button')].find((b) => b.textContent === 'Try again').click(), true`);
    await page.waitFor(`document.querySelector('#ai-verdict').textContent !== ''`);
    assert.equal(await text('#ai-verdict'), 'Nearly there');
    assert.match(await text('#ai-feedback'), /"high leverage" is missing from your sentence\.$/);
  });

  test('it can be paused without losing the key, and the key can be removed', async () => {
    await page.eval(`document.querySelector('#ai-settings').click(), true`);
    await page.waitFor(`document.querySelector('#ai-dialog').open`);
    assert.equal(await text('#ai-form-status'), 'The AI check is on.');
    await page.eval(`document.querySelector('#ai-enabled').click(), true`);
    await page.eval(`document.querySelector('#ai-key').focus(), true`);
    await page.key('Enter', { text: '\r' });
    await page.waitFor(`document.querySelector('#ai-settings').textContent === 'AI check: Off'`);
    assert.equal(await page.eval(`chrome.storage.local.get('aiCheck').then((s) => s.aiCheck.enabled)`), false);

    await page.eval(`document.querySelector('#ai-remove').click(), true`);
    await page.waitFor(`document.querySelector('#ai-form-status').textContent.startsWith('Your key was removed')`);
    assert.equal(await page.eval(`chrome.storage.local.get('aiCheck').then((s) => s.aiCheck ?? null)`), null);
    await page.eval(`document.querySelector('#ai-close').click(), true`);
  });

  test('Amazon Bedrock can run the check instead, with a Bedrock key and an AWS region', async () => {
    await page.eval(`document.querySelector('#ai-settings').click(), true`);
    await page.waitFor(`document.querySelector('#ai-dialog').open`);
    assert.equal(await page.eval(visible('#ai-region')), false, 'no region for Anthropic');
    await page.eval(`(() => { const s = document.querySelector('#ai-provider'); s.value = 'bedrock'; s.dispatchEvent(new Event('change')); return true; })()`);
    assert.equal(await page.eval(visible('#ai-region')), true);
    assert.equal(await page.eval(`document.querySelector('#ai-key').closest('label').querySelector('span').textContent`), 'Amazon Bedrock API key');
    assert.match(await text('#ai-billing'), /your AWS account is charged/);
    assert.deepEqual(await page.eval(`[...document.querySelector('#ai-model').options].map((o) => o.textContent)`), [
      'Claude Opus 5.5',
      'Claude Sonnet 5.5',
      'Claude Haiku 5.5',
      'Claude Opus 4.8',
      'Claude Sonnet 5',
      'Amazon Ergo 1.0',
      'Amazon Nova 2 Lite',
      'Amazon Nova Pro',
      'Amazon Nova Lite',
      'Amazon Nova Micro',
    ]);
    await page.eval(`(() => { const s = document.querySelector('#ai-region'); s.value = 'ap-southeast-1'; return true; })()`);
    const before = api.requests.length;
    await typeInto('#ai-key', BEDROCK_KEY);
    await page.key('Enter', { text: '\r' });
    await page.waitFor(`document.querySelector('#ai-form-status').classList.contains('done')`);
    const tried = api.requests.slice(before);
    assert.deepEqual(tried.map((r) => r.path), ['/bedrock/ap-southeast-1/anthropic/v1/messages']);
    assert.equal(tried[0].headers.authorization, `Bearer ${BEDROCK_KEY}`);
    assert.equal(tried[0].headers['x-api-key'], undefined);
    assert.equal(tried[0].body.max_tokens, 16);
    const saved = await page.eval(`chrome.storage.local.get('aiCheck').then((s) => s.aiCheck)`);
    assert.deepEqual({ ...saved, apiKey: saved.apiKey === BEDROCK_KEY }, { provider: 'bedrock', apiKey: true, model: 'anthropic.claude-opus-5-5', region: 'ap-southeast-1', enabled: true });
    await page.eval(`document.querySelector('#ai-close').click(), true`);

    await page.eval(`(() => { const s = document.querySelector('#direction'); s.value = 'to-mine'; s.dispatchEvent(new Event('change')); return true; })()`);
    await page.waitFor(visible('#card'));
    const sentBefore = api.requests.length;
    await answerWith('Một câu trả lời');
    await page.waitFor(`document.querySelector('#ai-verdict').textContent !== ''`);
    assert.match(await text('#ai-note'), /^Checked by Claude Opus 5\.5\./);
    const sent = api.requests.slice(sentBefore);
    assert.deepEqual(sent.map((r) => r.path), ['/bedrock/ap-southeast-1/anthropic/v1/messages']);
    assert.equal(sent[0].body.model, 'anthropic.claude-opus-5-5');
    assert.equal(sent[0].body.fallbacks, undefined);
    assert.equal(sent[0].body.output_config.format.type, 'json_schema');
  });

  test('Amazon Nova runs the check with the same Bedrock key, and a region without it is explained', async () => {
    const choose = (id, value) => page.eval(`(() => { const s = document.querySelector('${id}'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change')); return true; })()`);
    await page.eval(`document.querySelector('#ai-settings').click(), true`);
    await page.waitFor(`document.querySelector('#ai-dialog').open`);
    await choose('#ai-model', 'amazon.nova-micro-v1:0');
    const before = api.requests.length;
    await page.eval(`document.querySelector('#ai-save').click(), true`);
    await page.waitFor(`document.querySelector('#ai-form-status').classList.contains('problem')`);
    assert.match(await text('#ai-form-status'), /AWS does not offer Amazon Nova Micro in Asia Pacific \(Singapore\)/);
    assert.equal(api.requests.length, before, 'nothing is sent');

    await choose('#ai-model', 'amazon.nova-2-lite-v1:0');
    await page.eval(`document.querySelector('#ai-save').click(), true`);
    await page.waitFor(`document.querySelector('#ai-form-status').classList.contains('done')`);
    const path = '/bedrock-runtime/ap-southeast-1/model/global.amazon.nova-2-lite-v1%3A0/converse';
    assert.deepEqual(api.requests.slice(before).map((r) => r.path), [path]);
    await page.eval(`document.querySelector('#ai-close').click(), true`);

    await choose('#direction', 'to-mine');
    await page.waitFor(visible('#card'));
    const sentBefore = api.requests.length;
    await answerWith('Một câu trả lời khác');
    await page.waitFor(`document.querySelector('#ai-note').textContent.includes('Nova')`);
    assert.match(await text('#ai-note'), /^Checked by Amazon Nova 2 Lite\./);
    const sent = api.requests.slice(sentBefore);
    assert.deepEqual(sent.map((r) => r.path), [path]);
    assert.equal(sent[0].headers.authorization, `Bearer ${BEDROCK_KEY}`);
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
