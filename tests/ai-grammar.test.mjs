import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

/* A small stand in for the parts of the chrome API the grammar explanation uses. */
const local = {};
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
  permissions: { contains: async () => true, remove: async () => true },
};

const requests = [];
let reply = () => ({ status: 200, body: {} });
globalThis.fetch = async (url, init) => {
  requests.push({ url, init, body: JSON.parse(init.body) });
  const { status, body } = reply(url, init);
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) };
};

const { GRAMMAR_SCHEMA, explainGrammar, grammarPrompt, grammarRequest, grammarSystemPrompt, grammarUserPrompt, readExplanation, savePastedGrammar } = await import('../src/lib/ai-grammar.js');
const { NOTES_KEY, noteKey } = await import('../src/shared/grammar.js');

const KEY = `sk-ant-api03-${'a'.repeat(40)}wxyz`;
const SENTENCE = 'The bridge was built after the war had ended.';
const INPUT = { sentence: SENTENCE, lang: 'vi', word: { word: 'bridge', type: 'noun', meaning: 'cây cầu' } };
const ANSWER = {
  summary: 'Câu này kể lại hai việc trong quá khứ.',
  points: [
    { topic: 'passive', name: 'Passive voice', quote: 'was built', form: 'was / were + past participle', explanation: 'Nhấn mạnh cây cầu, không phải người xây.', examples: ['The house was painted.', 'The cake was eaten.'], level: 'B1' },
    { topic: 'Past perfect', name: 'Past perfect', quote: 'had ended', form: 'had + past participle', explanation: 'Việc xảy ra trước.', examples: ['She had left.'], level: 'b1' },
    { topic: 'nonsense', name: 'Time clause with after', quote: 'after the war', form: 'after + clause', explanation: 'Nói thứ tự thời gian.', examples: [], level: 'A9' },
  ],
  word_note: 'bridge là danh từ đếm được.',
};
const claudeSays = (answer) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] });

beforeEach(() => {
  for (const key of Object.keys(local)) delete local[key];
  requests.length = 0;
  reply = () => ({ status: 200, body: claudeSays(ANSWER) });
});

test('the request carries the sentence, the saved word and the points the rules found', () => {
  const request = grammarRequest(INPUT);
  assert.deepEqual(request.found.map((m) => m.id), ['passive', 'past_perfect']);
  const user = grammarUserPrompt(request);
  assert.match(user, /<sentence>The bridge was built after the war had ended\.<\/sentence>/);
  assert.match(user, /<saved_word>bridge \(noun\)<\/saved_word>/);
  assert.match(user, /<learner_note>cây cầu<\/learner_note>/);
  assert.match(user, /- Passive voice: "was built"/);
  assert.match(user, /- Past perfect: "had ended"/);
  assert.match(grammarSystemPrompt(request), /in Vietnamese/);
  assert.match(grammarSystemPrompt({ lang: 'en' }), /in simple English/);
  assert.match(grammarUserPrompt(grammarRequest({ sentence: 'Hello there.' })), /<found_by_rules>\nnone\n<\/found_by_rules>/);
  assert.throws(() => grammarRequest({ sentence: '  ' }), { code: 'AI_EMPTY' });
});

test('the answer is tidied: topics and levels are mended, unknown ones dropped', () => {
  const read = readExplanation(ANSWER);
  assert.equal(read.summary, ANSWER.summary);
  assert.equal(read.wordNote, ANSWER.word_note);
  assert.deepEqual(read.points.map((p) => p.topic), ['passive', 'past_perfect', 'other']);
  assert.deepEqual(read.points.map((p) => p.level), ['B1', 'B1', '']);
  assert.throws(() => readExplanation({ summary: '', points: [] }), { code: 'AI_FORMAT' });
});

test('Claude explains the sentence with the learner key, and the note is kept on this computer', async () => {
  local.aiCheck = { provider: 'anthropic', apiKey: KEY, enabled: false };
  const note = await explainGrammar(INPUT);
  assert.equal(requests.length, 1, 'works without the AI check switched on');
  const { body } = requests[0];
  assert.deepEqual(body.output_config.format.schema, GRAMMAR_SCHEMA);
  assert.equal(note.sentence, SENTENCE);
  assert.equal(note.points.length, 3);
  assert.match(note.model, /\w/);
  const kept = local[NOTES_KEY][noteKey(SENTENCE, 'vi')];
  assert.equal(kept.summary, ANSWER.summary);
});

test('without a key the explanation asks for one', async () => {
  await assert.rejects(explainGrammar(INPUT), { code: 'AI_OFF' });
  assert.equal(requests.length, 0);
});

test('the request for an own AI chat and its pasted reply give the same note', async () => {
  const prompt = await grammarPrompt(INPUT);
  assert.match(prompt, /```json/);
  assert.match(prompt, /The bridge was built/);
  assert.match(prompt, /"topic": "present_continuous \| there_is/);
  const note = await savePastedGrammar(INPUT, `Here you go:\n\`\`\`json\n${JSON.stringify(ANSWER)}\n\`\`\``);
  assert.equal(note.model, 'your own AI chat');
  assert.ok(local[NOTES_KEY][noteKey(SENTENCE, 'vi')]);
  await assert.rejects(savePastedGrammar(INPUT, '{"verdict": "right"}'), { code: 'AI_PASTE' });
});

const { WRITING_SCHEMA, checkWriting, readPastedWriting, readWriting, writingPrompt, writingRequest, writingSystemPrompt, writingUserPrompt } = await import('../src/lib/ai-grammar.js');
const WRITTEN = { point: 'passive', sentence: 'My phone was stole yesterday', lang: 'vi', word: { word: 'steal' } };
const VERDICT = { verdict: 'partly', feedback: 'Bạn đã dùng câu bị động, nhưng sai dạng động từ.', mistakes: [{ wrong: 'stole', fix: 'stolen', why: 'Sau was cần quá khứ phân từ.' }], better: 'My phone was stolen yesterday.' };

test('a sentence the learner wrote is checked for its grammar point', async () => {
  const request = writingRequest(WRITTEN);
  assert.equal(request.point.id, 'passive');
  assert.equal(request.found, null, 'the rules do not take "was stole" for the passive');
  assert.match(writingSystemPrompt(request), /practise one grammar point: Passive voice \(be \+ past participle\)/);
  assert.match(writingSystemPrompt(request), /in Vietnamese/);
  const user = writingUserPrompt(request);
  assert.match(user, /<learner_sentence>My phone was stole yesterday<\/learner_sentence>/);
  assert.match(user, /<saved_word_to_try>steal<\/saved_word_to_try>/);
  assert.match(user, /<found_by_rules>no<\/found_by_rules>/);
  assert.match(writingUserPrompt(writingRequest({ ...WRITTEN, sentence: 'My phone was stolen.' })), /<found_by_rules>yes: "was stolen"<\/found_by_rules>/);
  assert.throws(() => writingRequest({ ...WRITTEN, point: 'nothing' }), { code: 'AI_EMPTY' });
  assert.throws(() => writingRequest({ ...WRITTEN, sentence: ' ' }), { code: 'AI_EMPTY' });

  assert.deepEqual(readWriting(VERDICT, WRITTEN.sentence), { verdict: 'partly', feedback: VERDICT.feedback, mistakes: VERDICT.mistakes, better: VERDICT.better });
  assert.equal(readWriting({ ...VERDICT, verdict: 'Right', better: 'My phone was stole yesterday' }, WRITTEN.sentence).better, '', 'the same sentence is not suggested again');
  assert.throws(() => readWriting({ verdict: 'great' }), { code: 'AI_FORMAT' });

  local.aiCheck = { provider: 'anthropic', apiKey: KEY, enabled: false };
  reply = () => ({ status: 200, body: claudeSays(VERDICT) });
  const result = await checkWriting(WRITTEN);
  assert.equal(result.verdict, 'partly');
  assert.deepEqual(requests[0].body.output_config.format.schema, WRITING_SCHEMA);
  await checkWriting(WRITTEN);
  assert.equal(requests.length, 1, 'the same sentence is not sent twice in a session');

  assert.match(await writingPrompt(WRITTEN), /```json/);
  const pasted = await readPastedWriting(WRITTEN, '```json\n' + JSON.stringify(VERDICT) + '\n```');
  assert.equal(pasted.model, 'your own AI chat');
  assert.throws(() => readPastedWriting(WRITTEN, '{"summary": "x"}'), { code: 'AI_PASTE' });
});
