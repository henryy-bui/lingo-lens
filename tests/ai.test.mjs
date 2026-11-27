import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installChromeMock } from './fake-google.mjs';

installChromeMock();
const ai = await import('../src/lib/ai.js');

let storage;
let calls;
let granted;

beforeEach(() => {
  storage = installChromeMock();
  granted = true;
  chrome.permissions = { contains: async () => granted };
  calls = [];
});

/** A stand-in for the Bedrock Messages endpoint. reply(body) returns { status, json }. */
function fakeBedrock(reply) {
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, headers: options.headers, body });
    const { status = 200, json, headers = {} } = reply(body);
    return {
      ok: status < 400,
      status,
      statusText: '',
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      json: async () => json,
      text: async () => JSON.stringify(json),
    };
  };
}

const answer = (data, extra = {}) => ({
  json: { type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(data) }], ...extra },
});

test('settings need a key and a real region, and keep the key when only the switch changes', async () => {
  await assert.rejects(ai.saveAiConfig({ token: '', region: 'us-east-1' }), (err) => err.code === 'NO_KEY');
  await assert.rejects(ai.saveAiConfig({ token: 'abc', region: 'mars' }), (err) => err.code === 'BAD_REGION');

  const status = await ai.saveAiConfig({ token: 'bedrock-key-1234', region: 'eu-central-1' });
  assert.deepEqual(status, { ready: true, needsPermission: false, region: 'eu-central-1', model: 'anthropic.claude-opus-5-5', auto: true, keyEnd: '1234' });

  await ai.saveAiConfig({ auto: false });
  assert.equal(storage.local.aiConfig.token, 'bedrock-key-1234');
  assert.equal(storage.local.aiConfig.auto, false);
  assert.equal(storage.local.aiConfig.region, 'eu-central-1');
});

test('the request goes to the Bedrock Messages endpoint with a bearer token and a JSON schema', async () => {
  await ai.saveAiConfig({ token: 'secret-token', region: 'us-west-2', model: 'anthropic.claude-haiku-5-5' });
  fakeBedrock(() => answer({ meaning: 'từ bỏ', type: 'phrasal verb', base_form: 'give up' }));

  const result = await ai.explainInContext({ term: 'gave up', example: 'She gave up smoking last year.', lang: 'vi' });
  assert.deepEqual(result, { meaning: 'từ bỏ', type: 'phrasal verb', baseForm: 'give up', model: 'Claude Haiku 5.5' });

  const [call] = calls;
  assert.equal(call.url, 'https://bedrock-mantle.us-west-2.api.aws/anthropic/v1/messages');
  assert.equal(call.headers.authorization, 'Bearer secret-token');
  assert.equal(call.headers['anthropic-version'], '2026-10-21');
  assert.equal(call.body.model, 'anthropic.claude-haiku-5-5');
  assert.equal(call.body.output_config.format.type, 'json_schema');
  assert.deepEqual(call.body.output_config.format.schema.required, ['meaning', 'type', 'base_form']);
  assert.equal(call.body.thinking, undefined, 'thinking is left to the model default');
  assert.match(call.body.system, /Vietnamese/);
  assert.match(call.body.messages[0].content, /<sentence>She gave up smoking last year\.<\/sentence>/);
  assert.match(call.body.messages[0].content, /<term>gave up<\/term>/);

  // The same question is answered from memory.
  await ai.explainInContext({ term: 'gave up', example: 'She gave up smoking last year.', lang: 'vi' });
  assert.equal(calls.length, 1);
});

test('an unknown word type from the model is dropped, not saved', async () => {
  await ai.saveAiConfig({ token: 't', region: 'us-east-1' });
  fakeBedrock(() => answer({ meaning: 'a meaning', type: 'gerund', base_form: 'run' }));
  const result = await ai.explainInContext({ term: 'running', example: 'Running is fun.' });
  assert.equal(result.type, '');
});

test('clear messages for a rejected key, a missing model, a refusal and no permission', async () => {
  await ai.saveAiConfig({ token: 't', region: 'us-east-1' });
  const expectCode = async (reply, code, term) => {
    fakeBedrock(reply);
    await assert.rejects(ai.explainInContext({ term, example: 'x' }), (err) => err.code === code);
  };
  await expectCode(() => ({ status: 401, json: { message: 'Invalid bearer token' } }), 'AI_AUTH', 'one');
  await expectCode(() => ({ status: 403, json: { message: 'Forbidden' } }), 'AI_FORBIDDEN', 'one b');
  await expectCode(() => ({ status: 404, json: { error: { message: 'model not found' } } }), 'AI_MODEL', 'two');
  await expectCode(() => ({ status: 429, json: {} }), 'AI_BUSY', 'three');
  await expectCode(() => answer({}, { stop_reason: 'refusal', content: [] }), 'AI_REFUSED', 'four');

  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(ai.explainInContext({ term: 'five', example: 'x' }), (err) => err.code === 'AI_OFFLINE');

  granted = false;
  await assert.rejects(ai.explainInContext({ term: 'six', example: 'x' }), (err) => err.code === 'AI_PERMISSION');
});

test('without a key the learner is told where to add one', async () => {
  await assert.rejects(ai.explainInContext({ term: 'word' }), (err) => err.code === 'AI_OFF');
  assert.deepEqual(await ai.getAiStatus(), { ready: false });
});

test('pasted keys are cleaned up', async () => {
  const { cleanToken } = ai;
  assert.equal(cleanToken('  Bearer ABSKabc123== '), 'ABSKabc123==');
  assert.equal(cleanToken('"ABSKabc\n123"'), 'ABSKabc123');
  assert.equal(cleanToken('export AWS_BEARER_TOKEN_BEDROCK=bedrock-api-key-xyz'), 'bedrock-api-key-xyz');
  await ai.saveAiConfig({ token: 'Bearer my-key', region: 'us-east-1' });
  assert.equal(storage.local.aiConfig.token, 'my-key');
});

test("errors carry Amazon Bedrock's own reason and the region that was used", async () => {
  await ai.saveAiConfig({ token: 't', region: 'ap-southeast-1' });
  fakeBedrock(() => ({
    status: 403,
    json: { message: 'User is not authorized to perform: bedrock-mantle:CreateInference' },
    headers: { 'x-amzn-errortype': 'AccessDeniedException:http://internal.amazon.com/' },
  }));
  await assert.rejects(ai.explainInContext({ term: 'w', example: 'x' }), (err) => {
    assert.equal(err.code, 'AI_FORBIDDEN');
    assert.match(err.message, /AccessDeniedException: User is not authorized to perform: bedrock-mantle:CreateInference/);
    assert.match(err.message, /ap-southeast-1/);
    return true;
  });

  fakeBedrock(() => ({ status: 401, json: {} }));
  await assert.rejects(ai.explainInContext({ term: 'w2', example: 'x' }), (err) => err.code === 'AI_AUTH' && /went to ap-southeast-1/.test(err.message));
});

test('the learner can use any model ID, which is sent to Bedrock as typed', async () => {
  await assert.rejects(ai.saveAiConfig({ token: 't', region: 'us-east-1', model: 'claude sonnet' }), (err) => err.code === 'BAD_MODEL');

  const status = await ai.saveAiConfig({ token: 't', region: 'ap-northeast-1', model: ' anthropic.claude-opus-4-8 ' });
  assert.equal(status.model, 'anthropic.claude-opus-4-8');

  await ai.saveAiConfig({ auto: false });
  assert.equal(storage.local.aiConfig.model, 'anthropic.claude-opus-4-8', 'changing another setting keeps the typed model');

  fakeBedrock(() => answer({ meaning: 'a meaning', type: 'noun', base_form: 'cat' }));
  const result = await ai.explainInContext({ term: 'cats', example: 'Cats sleep a lot.' });
  assert.equal(calls[0].body.model, 'anthropic.claude-opus-4-8');
  assert.equal(result.model, 'anthropic.claude-opus-4-8', 'an unlisted model is shown by its ID');
});

test('inference profile IDs such as global. go to the bedrock-runtime endpoint of the region', async () => {
  assert.equal(ai.endpointFor('ap-southeast-1', 'anthropic.claude-sonnet-5-5'), 'https://bedrock-mantle.ap-southeast-1.api.aws/anthropic/v1/messages');
  assert.equal(ai.endpointFor('ap-southeast-1', 'global.anthropic.claude-sonnet-5-5'), 'https://bedrock-runtime.ap-southeast-1.amazonaws.com/anthropic/v1/messages');
  assert.equal(ai.originFor('ap-southeast-1', 'apac.anthropic.claude-sonnet-5-5'), 'https://bedrock-runtime.ap-southeast-1.amazonaws.com/*');
  assert.equal(ai.originFor('us-east-1', 'anthropic.claude-haiku-5-5'), 'https://bedrock-mantle.us-east-1.api.aws/*');

  await ai.saveAiConfig({ token: 'k', region: 'ap-southeast-1', model: 'global.anthropic.claude-sonnet-5-5' });
  fakeBedrock(() => answer({ meaning: 'chó', type: 'noun', base_form: 'dog' }));
  const result = await ai.explainInContext({ term: 'dogs', example: 'Dogs bark.', lang: 'vi' });
  assert.equal(calls[0].url, 'https://bedrock-runtime.ap-southeast-1.amazonaws.com/anthropic/v1/messages');
  assert.equal(calls[0].body.model, 'global.anthropic.claude-sonnet-5-5');
  assert.equal(calls[0].headers.authorization, 'Bearer k');
  assert.equal(result.model, 'Claude Sonnet 5.5, global routing');

  fakeBedrock(() => ({ status: 403, json: { message: 'not authorized' } }));
  await assert.rejects(ai.explainInContext({ term: 'cats', example: 'x' }), (err) => /bedrock:InvokeModel/.test(err.message));
});

test('a model the AWS account cannot use is reported as model access, not as a key problem', async () => {
  await ai.saveAiConfig({ token: 'k', region: 'ap-southeast-1', model: 'global.anthropic.claude-sonnet-5-5' });
  fakeBedrock(() => ({ status: 403, json: { message: 'anthropic.claude-sonnet-5-5 is not available for this account. You can explore other available models on Amazon Bedrock.' } }));
  await assert.rejects(ai.explainInContext({ term: 'owl', example: 'An owl hooted.' }), (err) => {
    assert.equal(err.code, 'AI_MODEL_ACCESS');
    assert.match(err.message, /global\.anthropic\.claude-sonnet-5\b/);
    assert.doesNotMatch(err.message, /Haiku 4\.5/, 'Haiku 4.5 is not suggested');
    assert.doesNotMatch(err.message, /bedrock:InvokeModel/);
    return true;
  });
});

test('models older than Claude 4.7 get the older API version and no effort setting', async () => {
  for (const id of ['anthropic.claude-haiku-4-5', 'global.anthropic.claude-haiku-4-5-20251001-v1:0', 'us.anthropic.claude-sonnet-4-6', 'anthropic.claude-3-5-sonnet-20241022-v2:0']) {
    assert.equal(ai.isOlderModel(id), true, id);
  }
  for (const id of ['anthropic.claude-opus-4-8', 'anthropic.claude-opus-4-7', 'global.anthropic.claude-sonnet-5', 'anthropic.claude-sonnet-5-5', 'my-custom-profile']) {
    assert.equal(ai.isOlderModel(id), false, id);
  }

  await ai.saveAiConfig({ token: 'k', region: 'us-east-1', model: 'global.anthropic.claude-haiku-4-5-20251001-v1:0' });
  fakeBedrock(() => answer({ meaning: 'con cú', type: 'noun', base_form: 'owl' }));
  await ai.explainInContext({ term: 'owls', example: 'Owls hunt at night.', lang: 'vi' });
  assert.equal(calls[0].headers['anthropic-version'], '2023-06-01');
  assert.equal(calls[0].body.output_config.effort, undefined);
  assert.equal(calls[0].body.output_config.format.type, 'json_schema');

  await ai.saveAiConfig({ model: 'global.anthropic.claude-sonnet-5' });
  fakeBedrock(() => answer({ meaning: 'con cú', type: 'noun', base_form: 'owl' }));
  await ai.explainInContext({ term: 'owl', example: 'An owl hooted.', lang: 'vi' });
  assert.equal(calls.at(-1).headers['anthropic-version'], '2026-10-21');
  assert.equal(calls.at(-1).body.output_config.effort, 'low');
});
