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

const { PASSAGE_SCHEMA, TRANSLATION_SCHEMA, readPhrases, translateInContext, translationRequest } = await import('../src/lib/ai-translate.js');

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

test('a passage also brings phrases worth learning, and a single example does not', async (t) => {
  local.aiCheck = { provider: 'anthropic', apiKey: KEY };
  const good = answer;
  t.after(() => (answer = good));
  answer = { ...good, phrases: [{ quote: 'the whole house', phrase: 'the whole house', type: 'phrase', meaning: 'cả khán phòng' }] };
  const result = await translateInContext({ ...INPUT, phrases: true });
  assert.deepEqual(result.phrases, [{ word: 'the whole house', type: 'phrase', meaning: 'cả khán phòng', quote: 'the whole house' }]);
  assert.deepEqual(requests[0].body.output_config.format.schema, PASSAGE_SCHEMA);
  assert.match(requests[0].body.system, /"meaning", say in Vietnamese/);

  // An answer without usable phrases is still a translation.
  answer = { ...good, phrases: null };
  assert.deepEqual((await translateInContext({ ...INPUT, text: 'It was a terrible play.', phrases: true })).phrases, []);
  await translateInContext({ ...INPUT, text: 'The house was silent.' });
  assert.deepEqual(requests[2].body.output_config.format.schema, TRANSLATION_SCHEMA);
  assert.doesNotMatch(requests[2].body.system, /phrases in <passage>/);
});

test('phrases are kept only when they stand in the passage, in a form LingoLens can find again', () => {
  const passage = 'She had made up her mind. They kept putting it off, and NASA took everyone by surprise.';
  const phrase = (quote, base, more) => ({ quote, phrase: base, type: 'phrasal verb', meaning: 'nghĩa', ...more });
  const words = (...list) => readPhrases(list, passage).map((p) => p.word);
  assert.deepEqual(words(phrase('made up her mind.', 'make up her mind')), ['make up her mind'], 'the base form is found by its forms');
  assert.deepEqual(words(phrase('putting it off', 'put off')), ['putting it off'], 'the base form cannot be found in the sentence');
  assert.deepEqual(words(phrase('ran out of time', 'run out of time')), [], 'it is not in the passage');
  assert.deepEqual(words(phrase('mind', 'mind'), phrase('made up her mind', 'make up her mind', { meaning: ' ' })), [], 'a single word, and no meaning');
  assert.deepEqual(words(phrase('made up', 'make up'), phrase('Made up', 'make up')), ['make up'], 'no phrase comes twice');
  assert.deepEqual(readPhrases([phrase('made up', 'make up', { type: 'verb' })], passage)[0].type, 'phrase');
  assert.equal(readPhrases(['She had', 'had made', 'made up', 'up her', 'her mind'].map((q) => phrase(q, q)), passage).length, 4);
  assert.deepEqual(readPhrases('none', passage), []);
});
