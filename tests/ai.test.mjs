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
    const { status = 200, json } = reply(body);
    return { ok: status < 400, status, statusText: '', json: async () => json };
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
  await expectCode(() => ({ status: 403, json: { message: 'Forbidden' } }), 'AI_AUTH', 'one');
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
