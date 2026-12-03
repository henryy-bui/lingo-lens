import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

/* A small stand in for the parts of the chrome API the AI check uses. */
const local = {};
let granted = true;
const removedOrigins = [];
globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        return key in local ? { [key]: structuredClone(local[key]) } : {};
      },
      async set(values) {
        Object.assign(local, structuredClone(values));
      },
      async remove(key) {
        delete local[key];
      },
    },
  },
  permissions: {
    contains: async () => granted,
    remove: async ({ origins }) => {
      removedOrigins.push(...origins);
      return true;
    },
  },
};

const requests = [];
let reply = () => ({ status: 200, body: {} });
globalThis.fetch = async (url, init) => {
  requests.push({ url, init, body: JSON.parse(init.body) });
  const { status, body } = reply(url, init);
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) };
};

const {
  AI_MODELS,
  DEFAULT_MODEL,
  SCHEMA,
  buildRequest,
  checkTranslation,
  cleanKey,
  describeHttpError,
  getAiStatus,
  looksLikeKey,
  readVerdict,
  removeAiConfig,
  saveAiConfig,
  systemPrompt,
  userPrompt,
} = await import('../src/lib/ai-check.js');

const KEY = `sk-ant-api03-${'a'.repeat(40)}wxyz`;
const claudeSays = (answer, extra = {}) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }], ...extra });
const GOOD = { verdict: 'partly', word_use: 'used', feedback: 'Gần đúng rồi.', mistakes: [{ wrong: 'cigarettes', fix: 'smoking', why: 'Tự nhiên hơn.' }], better: 'She gave up smoking last year.' };
const TO_ENGLISH = {
  direction: 'to-english',
  lang: 'vi',
  text: 'She finally gave up smoking last year.',
  translation: 'Cuối cùng cô ấy đã từ bỏ thuốc lá vào năm ngoái.',
  answer: 'She gave up cigarettes last year',
  word: { word: 'give up', type: 'phrasal verb', meaning: 'từ bỏ' },
};

beforeEach(() => {
  for (const key of Object.keys(local)) delete local[key];
  requests.length = 0;
  removedOrigins.length = 0;
  granted = true;
  reply = () => ({ status: 200, body: claudeSays(GOOD) });
});

describe('keys', () => {
  test('a pasted key loses quotes, the variable name, a Bearer prefix and line breaks', () => {
    assert.equal(cleanKey(`  export ANTHROPIC_API_KEY="${KEY}"\n`), KEY);
    assert.equal(cleanKey(`Bearer ${KEY.slice(0, 20)}\n${KEY.slice(20)}`), KEY);
    assert.ok(looksLikeKey(KEY));
    assert.ok(!looksLikeKey('sk-proj-abc'));
    assert.ok(!looksLikeKey(''));
  });
});

describe('the request', () => {
  test('uses the chosen model, low effort, a JSON schema and the browser access header', () => {
    const { url, init } = buildRequest({ apiKey: KEY, model: 'claude-opus-5-5' }, TO_ENGLISH);
    const body = JSON.parse(init.body);
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(init.headers['x-api-key'], KEY);
    assert.equal(init.headers['anthropic-version'], '2026-10-21');
    assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.equal(body.model, 'claude-opus-5-5');
    assert.deepEqual(body.output_config, { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } });
    assert.equal(body.messages.length, 1);
    assert.ok(!('thinking' in body) && !('temperature' in body));
  });

  test('Opus and Sonnet fall back to the recommended model if they decline; Haiku has no fallback', () => {
    for (const id of ['claude-opus-5-5', 'claude-sonnet-5-5']) {
      const { init } = buildRequest({ apiKey: KEY, model: id }, TO_ENGLISH);
      assert.equal(JSON.parse(init.body).fallbacks, 'default');
      assert.equal(init.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
    }
    const { init } = buildRequest({ apiKey: KEY, model: 'claude-haiku-5-5' }, TO_ENGLISH);
    assert.ok(!('fallbacks' in JSON.parse(init.body)));
    assert.ok(!('anthropic-beta' in init.headers));
  });

  test('an unknown model becomes the default, Claude Opus 5.5', () => {
    assert.equal(DEFAULT_MODEL, 'claude-opus-5-5');
    assert.equal(JSON.parse(buildRequest({ apiKey: KEY, model: 'gpt-x' }, TO_ENGLISH).init.body).model, DEFAULT_MODEL);
    assert.deepEqual(AI_MODELS.map((m) => m.id), ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
  });

  test('the prompt names both languages, accepts any wording and answers in the learner\'s language', () => {
    const toEnglish = systemPrompt({ direction: 'to-english', lang: 'vi' });
    assert.match(toEnglish, /given a sentence in Vietnamese and wrote it in English/);
    assert.match(toEnglish, /Accept any wording/);
    assert.match(toEnglish, /never ask the learner to copy the original English sentence/);
    assert.match(toEnglish, /Write "feedback" and every "why" in Vietnamese/);
    const toMine = systemPrompt({ direction: 'to-mine', lang: 'ja' });
    assert.match(toMine, /given a sentence in English and wrote it in Japanese/);
    assert.match(toMine, /learner's own note of what it means/);
  });

  test('the user message holds the sentence, the saved word, the note and the answer', () => {
    assert.equal(
      userPrompt(TO_ENGLISH),
      [
        '<sentence>Cuối cùng cô ấy đã từ bỏ thuốc lá vào năm ngoái.</sentence>',
        '<original_english>She finally gave up smoking last year.</original_english>',
        '<saved_word>give up (phrasal verb)</saved_word>',
        '<learner_note>từ bỏ</learner_note>',
        '<answer>She gave up cigarettes last year</answer>',
      ].join('\n')
    );
    const toMine = userPrompt({ direction: 'to-mine', text: 'Ads  are\nfun.', translation: 'x', answer: 'Quảng cáo vui.', word: { word: 'ads' } });
    assert.equal(toMine, '<sentence>Ads are fun.</sentence>\n<saved_word>ads</saved_word>\n<answer>Quảng cáo vui.</answer>');
  });
});

describe('reading the answer', () => {
  test('a JSON answer becomes the review shown on the page', () => {
    assert.deepEqual(readVerdict(claudeSays(GOOD), TO_ENGLISH.answer), {
      verdict: 'partly',
      wordUse: 'used',
      feedback: 'Gần đúng rồi.',
      mistakes: [{ wrong: 'cigarettes', fix: 'smoking', why: 'Tự nhiên hơn.' }],
      better: 'She gave up smoking last year.',
    });
  });

  test('a better version equal to the answer is left out, and only four mistakes are kept', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ wrong: `w${i}`, fix: `f${i}`, why: '' }));
    const result = readVerdict(claudeSays({ ...GOOD, better: ' She gave up  cigarettes last year ', mistakes: many, word_use: 'odd' }), 'She gave up cigarettes last year');
    assert.equal(result.better, '');
    assert.equal(result.mistakes.length, 4);
    assert.equal(result.wordUse, 'used');
  });

  test('text before the JSON, such as a fallback block, is skipped', () => {
    const data = { stop_reason: 'end_turn', content: [{ type: 'fallback', from: { model: 'a' }, to: { model: 'b' } }, { type: 'text', text: JSON.stringify(GOOD) }] };
    assert.equal(readVerdict(data).verdict, 'partly');
  });

  test('a refusal, a cut off answer and unreadable text become clear errors', () => {
    assert.throws(() => readVerdict({ stop_reason: 'refusal', content: [] }), { code: 'AI_REFUSED' });
    assert.throws(() => readVerdict({ stop_reason: 'max_tokens', content: [] }), { code: 'AI_INCOMPLETE' });
    assert.throws(() => readVerdict({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] }), { code: 'AI_FORMAT' });
    assert.throws(() => readVerdict(claudeSays({ ...GOOD, verdict: 'maybe' })), { code: 'AI_FORMAT' });
  });

  test('HTTP errors explain what to do', () => {
    assert.equal(describeHttpError(401, 'invalid x-api-key').code, 'AI_AUTH');
    assert.match(describeHttpError(401, 'invalid x-api-key').message, /Anthropic said: "invalid x-api-key"/);
    assert.equal(describeHttpError(400, 'Your credit balance is too low').code, 'AI_BILLING');
    assert.equal(describeHttpError(404, 'model not found').code, 'AI_MODEL');
    assert.equal(describeHttpError(429, '').code, 'AI_BUSY');
    assert.equal(describeHttpError(529, 'Overloaded').code, 'AI_BUSY');
    assert.equal(describeHttpError(400, 'something else').code, 'AI_API');
  });
});

describe('settings', () => {
  test('it is off until a key is saved', async () => {
    const status = await getAiStatus();
    assert.equal(status.saved, false);
    assert.equal(status.ready, false);
    assert.equal(status.models.length, 3);
    await assert.rejects(checkTranslation(TO_ENGLISH), { code: 'AI_OFF' });
    assert.equal(requests.length, 0);
  });

  test('a new key is tried with the free token count before it is saved, and the status never holds it', async () => {
    reply = (url) => ({ status: 200, body: url.endsWith('/count_tokens') ? { input_tokens: 300 } : claudeSays(GOOD) });
    const status = await saveAiConfig({ apiKey: ` ${KEY} `, model: 'claude-sonnet-5-5' });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://api.anthropic.com/v1/messages/count_tokens');
    assert.deepEqual(Object.keys(requests[0].body).sort(), ['messages', 'model', 'system']);
    assert.equal(requests[0].body.model, 'claude-sonnet-5-5');
    assert.deepEqual(local.aiCheck, { apiKey: KEY, model: 'claude-sonnet-5-5', enabled: true });
    assert.equal(status.ready, true);
    assert.equal(status.keyEnd, 'wxyz');
    assert.ok(!JSON.stringify(status).includes(KEY));
  });

  test('a key Anthropic refuses is not saved', async () => {
    reply = () => ({ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
    await assert.rejects(saveAiConfig({ apiKey: KEY }), { code: 'AI_AUTH' });
    assert.equal(local.aiCheck, undefined);
  });

  test('wrong looking keys and a missing permission are caught before anything is sent', async () => {
    await assert.rejects(saveAiConfig({ apiKey: '' }), { code: 'NO_KEY' });
    await assert.rejects(saveAiConfig({ apiKey: 'sk-proj-1234' }), { code: 'BAD_KEY' });
    granted = false;
    await assert.rejects(saveAiConfig({ apiKey: KEY }), { code: 'AI_PERMISSION' });
    assert.equal(requests.length, 0);
  });

  test('the check can be paused without losing the key, and removing the key gives the permission back', async () => {
    await saveAiConfig({ apiKey: KEY });
    granted = false; // turning it off needs no permission
    const paused = await saveAiConfig({ enabled: false });
    assert.equal(paused.saved, true);
    assert.equal(paused.ready, false);
    assert.equal(local.aiCheck.apiKey, KEY);
    await assert.rejects(checkTranslation(TO_ENGLISH), { code: 'AI_OFF' });
    const removed = await removeAiConfig();
    assert.equal(removed.saved, false);
    assert.equal(local.aiCheck, undefined);
    assert.deepEqual(removedOrigins, ['https://api.anthropic.com/*']);
  });
});

describe('checking an answer', () => {
  test('sends one request and keeps the answer for the session', async () => {
    local.aiCheck = { apiKey: KEY, model: 'claude-opus-5-5', enabled: true };
    const first = await checkTranslation(TO_ENGLISH);
    assert.equal(first.verdict, 'partly');
    assert.equal(first.model, 'Claude Opus 5.5');
    assert.equal(requests.length, 1);
    assert.match(requests[0].body.messages[0].content, /<answer>She gave up cigarettes last year<\/answer>/);
    await checkTranslation({ ...TO_ENGLISH });
    assert.equal(requests.length, 1, 'the same answer is not sent twice');
    await checkTranslation({ ...TO_ENGLISH, answer: 'She quit smoking last year' });
    assert.equal(requests.length, 2);
  });

  test('an empty answer and a missing permission are not sent', async () => {
    local.aiCheck = { apiKey: KEY, model: 'claude-opus-5-5', enabled: true };
    await assert.rejects(checkTranslation({ ...TO_ENGLISH, answer: '  ' }), { code: 'AI_EMPTY' });
    granted = false;
    await assert.rejects(checkTranslation(TO_ENGLISH), { code: 'AI_PERMISSION' });
    assert.equal(requests.length, 0);
  });

  test('a network problem says so', async () => {
    local.aiCheck = { apiKey: KEY, model: 'claude-haiku-5-5', enabled: true };
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    try {
      await assert.rejects(checkTranslation({ ...TO_ENGLISH, answer: 'offline answer' }), { code: 'AI_OFFLINE' });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
