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
  checkPrompt,
  checkTranslation,
  cleanKey,
  describeHttpError,
  getAiStatus,
  looksLikeKey,
  readPastedCheck,
  readVerdict,
  removeAiConfig,
  saveAiConfig,
  systemPrompt,
  userPrompt,
} = await import('../src/lib/ai-check.js');
const { FIX_PROMPT, keyNotes, pastePrompt, readPasted, templateOf } = await import('../src/shared/claude-paste.js');
const { converseId } = await import('../src/shared/ai-providers.js');
const { STORY_SCHEMA } = await import('../src/lib/ai-story.js');
const { GRAMMAR_SCHEMA, WRITING_SCHEMA } = await import('../src/lib/ai-grammar.js');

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
    assert.deepEqual(local.aiCheck, { provider: 'anthropic', apiKey: KEY, model: 'claude-sonnet-5-5', enabled: true });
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

describe('Amazon Bedrock', () => {
  const BEDROCK_KEY = `ABSK${'Q'.repeat(60)}k9z=`;
  const bedrock = (extra = {}) => ({ provider: 'bedrock', apiKey: BEDROCK_KEY, model: 'anthropic.claude-opus-5-5', region: 'ap-southeast-1', enabled: true, ...extra });

  test('the request goes to bedrock-mantle in the chosen region, with the key as a bearer token and no server side fallback', () => {
    const { url, init } = buildRequest(bedrock(), TO_ENGLISH);
    const body = JSON.parse(init.body);
    assert.equal(url, 'https://bedrock-mantle.ap-southeast-1.api.aws/anthropic/v1/messages');
    assert.equal(init.headers.authorization, `Bearer ${BEDROCK_KEY}`);
    assert.equal(init.headers['anthropic-version'], '2026-10-21');
    assert.equal(init.headers['x-api-key'], undefined);
    assert.equal(init.headers['anthropic-beta'], undefined);
    assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], undefined);
    assert.equal(body.model, 'anthropic.claude-opus-5-5');
    assert.equal(body.fallbacks, undefined);
    assert.deepEqual(body.output_config, { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } });
    // A model of the other service falls back to the Bedrock default.
    assert.equal(JSON.parse(buildRequest(bedrock({ model: 'claude-sonnet-5-5' }), TO_ENGLISH).init.body).model, 'anthropic.claude-opus-5-5');
  });

  test('a copied Bedrock key is tidied, and an Anthropic key is not taken for one', () => {
    assert.equal(cleanKey(`export AWS_BEARER_TOKEN_BEDROCK="${BEDROCK_KEY}"\n`), BEDROCK_KEY);
    assert.ok(looksLikeKey(BEDROCK_KEY, 'bedrock'));
    assert.ok(looksLikeKey(`bedrock-api-key-${'Yml'.repeat(20)}`, 'bedrock'));
    assert.ok(!looksLikeKey(KEY, 'bedrock'));
    assert.ok(!looksLikeKey('short', 'bedrock'));
    assert.ok(!looksLikeKey(BEDROCK_KEY), 'not an Anthropic key');
  });

  test('a new key is tried with a tiny request in its region, then saved, and the Anthropic permission is given back', async () => {
    await saveAiConfig({ apiKey: KEY });
    requests.length = 0;
    const status = await saveAiConfig({ provider: 'bedrock', apiKey: BEDROCK_KEY, model: 'anthropic.claude-sonnet-5-5', region: 'ap-southeast-1' });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://bedrock-mantle.ap-southeast-1.api.aws/anthropic/v1/messages');
    assert.equal(requests[0].body.max_tokens, 16);
    assert.equal(requests[0].body.output_config.format, undefined);
    assert.deepEqual(local.aiCheck, { provider: 'bedrock', apiKey: BEDROCK_KEY, model: 'anthropic.claude-sonnet-5-5', enabled: true, region: 'ap-southeast-1' });
    assert.deepEqual(removedOrigins, ['https://api.anthropic.com/*']);
    assert.equal(status.provider, 'bedrock');
    assert.equal(status.service, 'Amazon Bedrock');
    assert.equal(status.billedTo, 'your AWS account');
    assert.equal(status.region, 'ap-southeast-1');
    assert.equal(status.models[0].id, 'anthropic.claude-opus-5-5');
    assert.ok(!JSON.stringify(status).includes(BEDROCK_KEY));

    // A new model is tried again, because AWS opens each model to an account separately.
    requests.length = 0;
    await saveAiConfig({ model: 'anthropic.claude-opus-4-8' });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.model, 'anthropic.claude-opus-4-8');
  });

  test('switching service needs a key for it, and wrong keys or regions are caught before anything is sent', async () => {
    await saveAiConfig({ apiKey: KEY });
    requests.length = 0;
    await assert.rejects(saveAiConfig({ provider: 'bedrock', region: 'us-east-1' }), { code: 'NO_KEY', message: /Amazon Bedrock API key/ });
    await assert.rejects(saveAiConfig({ provider: 'bedrock', apiKey: KEY }), { code: 'BAD_KEY', message: /This is an Anthropic API key/ });
    await assert.rejects(saveAiConfig({ provider: 'bedrock', apiKey: BEDROCK_KEY, region: 'mars-north-1' }), { code: 'BAD_REGION' });
    assert.equal(requests.length, 0);
    assert.equal(local.aiCheck.provider, 'anthropic');
  });

  test('when a Bedrock model declines, the same request goes once to the suggested model', async () => {
    local.aiCheck = bedrock();
    reply = (url, init) => ({ status: 200, body: JSON.parse(init.body).model === 'anthropic.claude-opus-5-5' ? { stop_reason: 'refusal', content: [] } : claudeSays(GOOD) });
    const result = await checkTranslation({ ...TO_ENGLISH, answer: 'bedrock fallback answer' });
    assert.equal(result.verdict, 'partly');
    assert.equal(result.model, 'Claude Opus 4.8');
    assert.deepEqual(requests.map((r) => r.body.model), ['anthropic.claude-opus-5-5', 'anthropic.claude-opus-4-8']);
  });

  test('if the suggested model fails too, the refusal is explained; Haiku is not retried', async () => {
    local.aiCheck = bedrock();
    reply = (url, init) => (JSON.parse(init.body).model === 'anthropic.claude-opus-5-5' ? { status: 200, body: { stop_reason: 'refusal', content: [] } } : { status: 403, body: { message: 'no access' } });
    await assert.rejects(checkTranslation({ ...TO_ENGLISH, answer: 'refused twice' }), { code: 'AI_REFUSED' });
    requests.length = 0;
    local.aiCheck = bedrock({ model: 'anthropic.claude-haiku-5-5' });
    reply = () => ({ status: 200, body: { stop_reason: 'refusal', content: [] } });
    await assert.rejects(checkTranslation({ ...TO_ENGLISH, answer: 'haiku refused' }), { code: 'AI_REFUSED' });
    assert.equal(requests.length, 1);
  });

  test('Bedrock errors say what to check in AWS', () => {
    const config = bedrock();
    const auth = describeHttpError(401, 'Invalid API key', config);
    assert.equal(auth.code, 'AI_AUTH');
    assert.match(auth.message, /ap-southeast-1/);
    assert.match(auth.message, /Amazon Bedrock said: "Invalid API key"/);
    const access = describeHttpError(403, "You don't have access to the model with the specified model ID.", config);
    assert.equal(access.code, 'AI_MODEL_ACCESS');
    assert.match(access.message, /such as Claude Sonnet 5 or Claude Sonnet 5\.5/);
    const sonnet = describeHttpError(403, 'anthropic.claude-sonnet-5 is not available for this account.', bedrock({ model: 'anthropic.claude-sonnet-5' }));
    assert.equal(sonnet.code, 'AI_MODEL_ACCESS');
    assert.match(sonnet.message, /cannot use|does not let your AWS account use Claude Sonnet 5\./);
    assert.ok(!/such as Claude Sonnet 5 or/.test(sonnet.message), 'the refused model is not suggested');
    assert.match(describeHttpError(403, 'User is not authorized', config).message, /bedrock-mantle:CreateInference/);
    assert.equal(describeHttpError(404, '', config).code, 'AI_MODEL');
    assert.equal(describeHttpError(429, '', config).code, 'AI_BUSY');
    assert.equal(describeHttpError(503, '', config).code, 'AI_BUSY');
  });

  test('a network problem names Bedrock and the region', async () => {
    local.aiCheck = bedrock();
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    try {
      await assert.rejects(checkTranslation({ ...TO_ENGLISH, answer: 'offline bedrock' }), { code: 'AI_OFFLINE', message: /Amazon Bedrock.*region/ });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('Amazon models in Amazon Bedrock', () => {
  const BEDROCK_KEY = `ABSK${'Q'.repeat(60)}k9z=`;
  const nova = (extra = {}) => ({ provider: 'bedrock', apiKey: BEDROCK_KEY, model: 'amazon.nova-2-lite-v1:0', region: 'ap-southeast-1', enabled: true, ...extra });
  const novaSays = (input, extra = {}) => ({ output: { message: { role: 'assistant', content: [{ toolUse: { toolUseId: 't1', name: 'give_answer', input } }] } }, stopReason: 'tool_use', ...extra });

  test('a Converse request goes to bedrock-runtime, with one tool the model has to use for its JSON', () => {
    const { url, init } = buildRequest(nova(), TO_ENGLISH);
    const body = JSON.parse(init.body);
    assert.equal(url, 'https://bedrock-runtime.ap-southeast-1.amazonaws.com/model/global.amazon.nova-2-lite-v1%3A0/converse');
    assert.deepEqual(init.headers, { 'content-type': 'application/json', authorization: `Bearer ${BEDROCK_KEY}` });
    assert.equal(body.system[0].text, systemPrompt(TO_ENGLISH));
    assert.equal(body.messages[0].content[0].text, userPrompt(TO_ENGLISH));
    assert.deepEqual(body.inferenceConfig, { maxTokens: 16000, temperature: 0 });
    const { name, inputSchema } = body.toolConfig.tools[0].toolSpec;
    assert.deepEqual(body.toolConfig.toolChoice, { tool: { name } });
    assert.deepEqual(Object.keys(inputSchema.json).sort(), ['properties', 'required', 'type'], 'Nova takes only these at the top');
    assert.deepEqual(inputSchema.json.required, SCHEMA.required);
    assert.doesNotMatch(init.body, /additionalProperties/);
    assert.equal(JSON.parse(buildRequest(nova({ model: 'amazon.nova-pro-v1:0' }), TO_ENGLISH).init.body).inferenceConfig.maxTokens, 10000, 'the longest answer of Nova Pro');
  });

  test('each region uses the inference profile AWS offers there', () => {
    const cases = [
      ['amazon.nova-pro-v1:0', 'us-east-1', 'us.amazon.nova-pro-v1:0'],
      ['amazon.nova-pro-v1:0', 'ap-southeast-1', 'apac.amazon.nova-pro-v1:0'],
      ['amazon.nova-pro-v1:0', 'eu-west-2', 'amazon.nova-pro-v1:0'],
      ['amazon.nova-lite-v1:0', 'ca-central-1', 'ca.amazon.nova-lite-v1:0'],
      ['amazon.nova-micro-v1:0', 'eu-central-1', 'eu.amazon.nova-micro-v1:0'],
      ['amazon.nova-micro-v1:0', 'ap-southeast-1', ''],
      ['amazon.nova-2-lite-v1:0', 'sa-east-1', ''],
      ['amazon.ergo-1.0', 'ap-southeast-1', 'global.amazon.ergo-1.0'],
      ['amazon.ergo-1.0', 'me-central-1', ''],
    ];
    for (const [model, region, id] of cases) assert.equal(converseId(model, region), id, `${model} in ${region}`);
  });

  test('the answer is read from the tool, and a blocked or cut off answer is explained', async () => {
    local.aiCheck = nova();
    reply = () => ({ status: 200, body: novaSays(GOOD) });
    const result = await checkTranslation({ ...TO_ENGLISH, answer: 'nova answer' });
    assert.equal(result.verdict, 'partly');
    assert.equal(result.better, GOOD.better);
    assert.equal(result.model, 'Amazon Nova 2 Lite');
    requests.length = 0;
    reply = () => ({ status: 200, body: { output: { message: { content: [] } }, stopReason: 'content_filtered' } });
    await assert.rejects(checkTranslation({ ...TO_ENGLISH, answer: 'nova blocked' }), { code: 'AI_REFUSED' });
    assert.equal(requests.length, 1, 'no other model is asked');
    reply = () => ({ status: 200, body: novaSays({}, { stopReason: 'max_tokens' }) });
    await assert.rejects(checkTranslation({ ...TO_ENGLISH, answer: 'nova cut off' }), { code: 'AI_INCOMPLETE' });
    reply = () => ({ status: 200, body: { output: { message: { content: [] } }, stopReason: 'malformed_tool_use' } });
    await assert.rejects(checkTranslation({ ...TO_ENGLISH, answer: 'nova malformed' }), { code: 'AI_FORMAT' });
  });

  test('Ergo is held to the JSON Schema, gets room to think and no temperature, and its thinking is left out', async () => {
    const { url, init } = buildRequest(nova({ model: 'amazon.ergo-1.0' }), TO_ENGLISH);
    const body = JSON.parse(init.body);
    assert.equal(url, 'https://bedrock-runtime.ap-southeast-1.amazonaws.com/model/global.amazon.ergo-1.0/converse');
    assert.deepEqual(body.inferenceConfig, { maxTokens: 16000 });
    assert.equal(body.toolConfig, undefined);
    assert.equal(body.outputConfig.textFormat.type, 'json_schema');
    assert.deepEqual(JSON.parse(body.outputConfig.textFormat.structure.jsonSchema.schema), SCHEMA);

    local.aiCheck = nova({ model: 'amazon.ergo-1.0' });
    reply = () => ({ status: 200, body: { output: { message: { content: [{ reasoningContent: { reasoningText: { text: 'Let me see.' } } }, { text: JSON.stringify(GOOD) }] } }, stopReason: 'end_turn' } });
    const result = await checkTranslation({ ...TO_ENGLISH, answer: 'ergo answer' });
    assert.equal(result.verdict, 'partly');
    assert.equal(result.model, 'Amazon Ergo 1.0');
    requests.length = 0;
    local.aiCheck = nova();
    await saveAiConfig({ model: 'amazon.ergo-1.0' });
    assert.equal(requests[0].body.inferenceConfig.maxTokens, 8192, 'the key is tried with room to think too');
  });

  test('every schema is one Ergo accepts: each object closed and every key required', () => {
    const closed = (schema, path) => {
      if (schema.type === 'array') closed(schema.items, `${path}[]`);
      if (schema.type !== 'object') return;
      assert.equal(schema.additionalProperties, false, path);
      assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort(), path);
      for (const [key, value] of Object.entries(schema.properties)) closed(value, `${path}.${key}`);
    };
    for (const [name, schema] of Object.entries({ SCHEMA, STORY_SCHEMA, GRAMMAR_SCHEMA, WRITING_SCHEMA })) closed(schema, name);
  });

  test('changing from Claude to Nova keeps the key, tries it at the new address and swaps the permission', async () => {
    local.aiCheck = nova({ model: 'anthropic.claude-opus-5-5' });
    reply = () => ({ status: 200, body: { output: { message: { content: [{ text: 'OK' }] } }, stopReason: 'end_turn' } });
    const status = await saveAiConfig({ model: 'amazon.nova-2-lite-v1:0' });
    assert.equal(status.model, 'amazon.nova-2-lite-v1:0');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.inferenceConfig.maxTokens, 16);
    assert.equal(requests[0].body.toolConfig, undefined);
    assert.deepEqual(removedOrigins, ['https://bedrock-mantle.ap-southeast-1.api.aws/*']);
    granted = false;
    await assert.rejects(saveAiConfig({ model: 'anthropic.claude-opus-5-5', enabled: false }), { code: 'AI_PERMISSION' });
    granted = true;
    await assert.rejects(saveAiConfig({ model: 'amazon.nova-micro-v1:0' }), { code: 'BAD_REGION', message: /does not offer Amazon Nova Micro in Asia Pacific \(Singapore\)/ });
    assert.equal(local.aiCheck.model, 'amazon.nova-2-lite-v1:0');
  });

  test('errors tell a bad key from a missing permission, though both are error 403', () => {
    const said = (status, message) => describeHttpError(status, message, nova());
    assert.equal(said(403, 'Invalid API Key format: Must start with pre-defined prefix').code, 'AI_AUTH');
    assert.equal(said(403, 'Authentication failed: Please make sure your API Key is valid.').code, 'AI_AUTH');
    assert.equal(said(403, 'Bearer Token has expired').code, 'AI_AUTH');
    const denied = said(403, 'User: arn:aws:iam::1:user/a is not authorized to perform: bedrock:CallWithBearerToken');
    assert.equal(denied.code, 'AI_FORBIDDEN');
    assert.match(denied.message, /bedrock:CallWithBearerToken and bedrock:InvokeModel/);
    assert.equal(said(403, "You don't have access to the model with the specified model ID.").code, 'AI_MODEL_ACCESS');
    assert.equal(said(424, 'Model produced invalid sequence as part of ToolUse').code, 'AI_FORMAT');
  });
});

describe('asking your own AI chat, without a key', () => {
  test('the request holds the same instructions, the material and the JSON shape, and sends nothing', () => {
    const prompt = checkPrompt(TO_ENGLISH);
    assert.ok(prompt.startsWith(systemPrompt({ direction: 'to-english', lang: 'vi' })));
    assert.ok(prompt.includes(userPrompt({ ...TO_ENGLISH })));
    assert.match(prompt, /Reply with one JSON object inside a single ```json code block/);
    assert.ok(prompt.indexOf('Reply with one JSON object') > prompt.indexOf('</answer>'), 'the shape of the reply comes last');
    assert.doesNotMatch(prompt, /additionalProperties|"required"/, 'a filled template, not a JSON Schema');
    assert.ok(prompt.includes(JSON.stringify(templateOf(SCHEMA), null, 2)));
    assert.ok(prompt.endsWith(keyNotes(SCHEMA).join('\n')));
    assert.equal(prompt, pastePrompt({ system: systemPrompt(TO_ENGLISH), user: userPrompt(TO_ENGLISH), schema: SCHEMA }));
    assert.equal(requests.length, 0);
    assert.throws(() => checkPrompt({ ...TO_ENGLISH, answer: '  ' }), { code: 'AI_EMPTY' });
  });

  test('a pasted reply is read like an answer from the API, with or without a code block around it', () => {
    const expected = { ...readVerdict(claudeSays(GOOD), TO_ENGLISH.answer), model: 'your own AI chat' };
    assert.deepEqual(readPastedCheck(TO_ENGLISH, JSON.stringify(GOOD, null, 2)), expected);
    assert.deepEqual(readPastedCheck(TO_ENGLISH, `\`\`\`json\n${JSON.stringify(GOOD)}\n\`\`\``), expected);
    assert.deepEqual(readPastedCheck(TO_ENGLISH, `Here is my check:\n\n${JSON.stringify(GOOD)}\n\nGood luck!`), expected);
    assert.equal(requests.length, 0);
  });

  test('an empty paste, text without JSON and JSON of another shape are explained', () => {
    assert.throws(() => readPastedCheck(TO_ENGLISH, ' '), { code: 'AI_PASTE', message: /paste the reply first/ });
    assert.throws(() => readPastedCheck(TO_ENGLISH, 'Sure, your sentence looks great!'), { code: 'AI_PASTE', message: /whole reply/ });
    assert.throws(() => readPastedCheck(TO_ENGLISH, JSON.stringify({ title_en: 'A story' })), { code: 'AI_PASTE', message: /answer to this check/ });
    assert.throws(() => readPasted('x'.repeat(70_000)), { code: 'AI_PASTE', message: /much longer/ });
    assert.throws(() => readPasted('[1, 2]'), { code: 'AI_PASTE' });
  });

  test('the template and the key notes come from the schema, so the two requests stay the same', () => {
    assert.deepEqual(templateOf(SCHEMA), {
      verdict: 'right | partly | missed',
      word_use: 'used | used_wrongly | missing',
      feedback: '...',
      mistakes: [{ wrong: '...', fix: '...', why: '...' }],
      better: '...',
    });
    const notes = keyNotes(SCHEMA);
    assert.ok(notes[0].startsWith('- verdict: Exactly one of: right, partly, missed. right: the answer means the same'));
    assert.ok(notes.includes(`- mistakes[].why: ${SCHEMA.properties.mistakes.items.properties.why.description}`));
    assert.equal(notes.length, 8);
  });

  test('the slips other chat models make are forgiven', () => {
    const expected = { ...readVerdict(claudeSays(GOOD), TO_ENGLISH.answer), model: 'your own AI chat' };
    const json = JSON.stringify(GOOD, null, 2);
    // A remark with braces after the object, and a second smaller object in the remark.
    assert.deepEqual(readPastedCheck(TO_ENGLISH, `Here you go {as asked}:\n${json}\nTell me if {"more": 1} helps :}`), expected);
    // Curly quotes around keys and values, and a trailing comma.
    const curly = json.replace(/"([^"\n]*)"(?=\s*:)/g, '\u201C$1\u201D').replace(/\n}$/, ',\n}');
    assert.notEqual(curly, json);
    assert.deepEqual(readPastedCheck(TO_ENGLISH, curly), expected);
    // A line break inside a text value.
    assert.deepEqual(readPasted('{"feedback": "Well done.\nKeep going."}'), { feedback: 'Well done.\nKeep going.' });
    // The choices in another letter case or with a space.
    assert.deepEqual(readPastedCheck(TO_ENGLISH, JSON.stringify({ ...GOOD, verdict: ` ${GOOD.verdict.toUpperCase()} `, word_use: 'Used' })), expected);
    assert.equal(readPastedCheck(TO_ENGLISH, JSON.stringify({ ...GOOD, word_use: 'used wrongly' })).wordUse, 'used_wrongly');
  });

  test('a reply that was cut off is explained, and a fix request asks for the same answer again', () => {
    assert.throws(() => readPasted('```json\n{"verdict": "right", "feedback": "Well do'), { code: 'AI_PASTE', message: /stops before its end/ });
    assert.match(FIX_PROMPT, /same answer again as one JSON object inside a single ```json code block/);
  });
});
