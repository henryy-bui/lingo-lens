import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

/* A small stand in for the parts of the chrome API the translation uses. */
const local = {};
const session = {};
globalThis.chrome = {
  storage: { local: { get: async (key) => (key in local ? { [key]: structuredClone(local[key]) } : {}), set: async (values) => void Object.assign(local, values), remove: async (key) => void delete local[key] }, session: { get: async (key) => (key in session ? { [key]: structuredClone(session[key]) } : {}), set: async (values) => void Object.assign(session, structuredClone(values)) } },
  permissions: { contains: async () => true, remove: async () => true },
};

const requests = [];
let answer = { translation: 'Đó là một vở kịch dở tệ, và cả khán phòng im lặng.' };
globalThis.fetch = async (url, init) => {
  requests.push({ url, body: JSON.parse(init.body) });
  const body = { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] };
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
};

const { TRANSLATION_SCHEMA, translateInContext, translationRequest } = await import('../src/lib/ai-translate.js');

const KEY = `sk-ant-api03-${'a'.repeat(40)}wxyz`;
const INPUT = {
  text: 'It was a terrible play, and the whole house was silent.',
  context: { before: 'The actor forgot his lines on opening night.', after: 'The critics left early.' },
  lang: 'vi',
};

beforeEach(() => {
  for (const key of Object.keys(local)) delete local[key];
  requests.length = 0;
});

test('the passage is sent with the text around it, and the translation comes back', async () => {
  local.aiCheck = { provider: 'anthropic', apiKey: KEY, enabled: false };
  const result = await translateInContext(INPUT);
  assert.equal(result.translation, answer.translation);
  assert.match(result.model, /\w/);
  const { body } = requests[0];
  assert.deepEqual(body.output_config.format.schema, TRANSLATION_SCHEMA);
  assert.equal(body.messages[0].content, `<text_before>${INPUT.context.before}</text_before>\n<passage>${INPUT.text}</passage>\n<text_after>${INPUT.context.after}</text_after>`);
  assert.match(body.system, /into Vietnamese/);

  await translateInContext(INPUT);
  assert.equal(requests.length, 1, 'the same passage is not paid for twice');
  await translateInContext({ ...INPUT, context: { before: 'The family sat down to dinner.' } });
  assert.equal(requests.length, 2, 'another context is another translation');
  assert.doesNotMatch(requests[1].body.messages[0].content, /text_after/);
  await translateInContext({ ...INPUT, context: { title: 'Theatre review', heading: 'Opening night' } });
  assert.match(requests[2].body.messages[0].content, /^<title>Theatre review<\/title>\n<heading>Opening night<\/heading>\n<passage>/);
});

test('a translation outlives the worker, and the text itself is not kept', async () => {
  const kept = JSON.stringify(session);
  assert.match(kept, /khán phòng/);
  assert.doesNotMatch(kept, /terrible play|opening night/);
});

test('nothing is sent without a key, a text or a language', async () => {
  await assert.rejects(translateInContext(INPUT), { code: 'AI_OFF' });
  const long = translationRequest({ ...INPUT, context: { before: `far ${'word '.repeat(300)}near`, after: `near ${'word '.repeat(300)}far` } });
  assert.ok(long.before.endsWith('near') && !long.before.includes('far') && long.after.startsWith('near') && !long.after.includes('far'), 'the text next to the passage is what is kept');
  assert.throws(() => translationRequest({ ...INPUT, text: ' ' }), { code: 'AI_EMPTY' });
  assert.throws(() => translationRequest({ ...INPUT, lang: 'en' }), { code: 'AI_EMPTY' });
  assert.equal(requests.length, 0);
});

test('an empty answer is an error, so the free translation stays', async (t) => {
  local.aiCheck = { provider: 'anthropic', apiKey: KEY };
  const good = answer;
  t.after(() => (answer = good));
  answer = { translation: ' ' };
  await assert.rejects(translateInContext({ ...INPUT, text: 'Another passage.' }), { code: 'AI_FORMAT' });
});
