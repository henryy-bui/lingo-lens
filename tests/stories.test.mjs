import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

/* A small stand in for the chrome API, for the background part (ai-story.js). */
const local = {};
let granted = true;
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
  permissions: { contains: async () => granted, remove: async () => true },
};
const requests = [];
let reply;
globalThis.fetch = async (url, init) => {
  requests.push({ url, init, body: JSON.parse(init.body) });
  const { status, body } = reply();
  return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) };
};

const {
  addStory,
  englishText,
  makeStory,
  markRead,
  newWordIndex,
  normalizeStory,
  pickStoryWords,
  recentWords,
  removeStory,
  sentenceParts,
  wordCount,
  wordsInStory,
} = await import('../src/shared/stories.js');
const { STORY_SCHEMA, savePastedStory, storyPrompt, storyRequest, storySystemPrompt, storyUserPrompt, writeStory } = await import('../src/lib/ai-story.js');
const { buildTermIndex } = globalThis.LV;

const KEY = `sk-ant-api03-${'k'.repeat(40)}abcd`;
const ENTRIES = [
  { key: 'give up', word: 'give up', type: 'phrasal verb', meaning: 'từ bỏ', status: 'learning', due: '2026-12-03', examplesText: [] },
  { key: 'high leverage', word: 'high leverage', type: 'collocation', meaning: 'hiệu quả cao', status: '', due: '', examplesText: [] },
  { key: 'traction', word: 'traction', type: 'noun', meaning: 'sức hút', status: 'learning', due: '2099-01-01', examplesText: [] },
  { key: 'context', word: 'context', type: 'noun', meaning: 'ngữ cảnh', status: 'known', examplesText: [] },
];
const RAW = {
  title_en: '  The Last Cigarette ',
  title_translation: 'Điếu thuốc cuối cùng',
  paragraphs: [
    { speaker: '', sentences: [{ en: 'Minh finally gave up smoking.', translation: 'Cuối cùng Minh đã bỏ thuốc.' }, { en: '  ', translation: 'x' }] },
    { speaker: 'Lan', sentences: [{ en: 'That was a high leverage choice for his health.', translation: 'Đó là một lựa chọn rất hiệu quả cho sức khỏe của anh.' }] },
    { speaker: '', sentences: [] },
  ],
  new_words: [
    { word: 'cravings', type: 'noun', meaning: 'cơn thèm' },
    { word: 'Cravings', type: 'noun', meaning: 'trùng' },
    { word: 'relapse', type: 'strange', meaning: 'tái nghiện' },
  ],
};

beforeEach(() => {
  for (const key of Object.keys(local)) delete local[key];
  requests.length = 0;
  granted = true;
  reply = () => ({ status: 200, body: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(RAW) }] } });
});

describe('choosing words', () => {
  test('words that need practice come first, known words never, and recent story words wait', () => {
    const picks = pickStoryWords(ENTRIES, { today: '2026-12-03', count: 3 });
    assert.ok(!picks.includes('context'));
    assert.equal(picks.length, 3);
    assert.equal(picks[0], 'give up', 'a learning word due today comes first');
    const later = pickStoryWords(ENTRIES, { today: '2026-12-03', count: 1, recent: new Set(['give up']) });
    assert.notEqual(later[0], 'give up');
  });

  test('other words can be asked for, and the last stories\' words are known', () => {
    const picks = pickStoryWords(ENTRIES, { today: '2026-12-03', exclude: new Set(['give up', 'traction']) });
    assert.deepEqual(picks, ['high leverage']);
    assert.deepEqual([...recentWords([{ words: ['a', 'b'] }, { words: ['c'] }], 1)], ['a', 'b']);
  });
});

describe('Claude\'s answer', () => {
  test('is tidied: empty sentences and paragraphs go, new words are unique with a known type', () => {
    const story = normalizeStory(RAW);
    assert.deepEqual(story.title, { en: 'The Last Cigarette', tr: 'Điếu thuốc cuối cùng' });
    assert.equal(story.paragraphs.length, 2);
    assert.deepEqual(story.paragraphs[0].sentences, [{ en: 'Minh finally gave up smoking.', tr: 'Cuối cùng Minh đã bỏ thuốc.' }]);
    assert.equal(story.paragraphs[1].speaker, 'Lan');
    assert.deepEqual(story.newWords, [
      { word: 'cravings', type: 'noun', meaning: 'cơn thèm' },
      { word: 'relapse', type: '', meaning: 'tái nghiện' },
    ]);
  });

  test('an answer without sentences is refused', () => {
    assert.throws(() => normalizeStory({ paragraphs: [{ sentences: [{ en: '' }] }] }), { code: 'AI_FORMAT' });
  });

  test('becomes a library entry, and the library keeps the newest stories', () => {
    const story = makeStory({ lang: 'vi', kind: 'story', level: 'B1', length: 'short', topic: ' health ', words: [{ key: 'give up' }] }, normalizeStory(RAW), { now: new Date('2026-12-03T08:00:00Z'), model: 'Claude Opus 5.5' });
    assert.equal(story.created, '2026-12-03T08:00:00.000Z');
    assert.deepEqual(story.words, ['give up']);
    assert.equal(story.topic, 'health');
    assert.equal(story.lastRead, null);
    assert.equal(wordCount(story), 14);
    assert.equal(englishText(story), 'Minh finally gave up smoking. That was a high leverage choice for his health.');

    let library = addStory([], story);
    library = addStory(library, { ...story, id: 'other' }, 1);
    assert.deepEqual(library.map((s) => s.id), ['other']);
    library = addStory([story], { ...story, id: 'other' });
    assert.equal(markRead(library, story.id, new Date('2026-12-04T00:00:00Z'))[1].lastRead, '2026-12-04T00:00:00.000Z');
    assert.deepEqual(removeStory(library, 'other').map((s) => s.id), [story.id]);
  });
});

describe('words in the text', () => {
  const story = { ...normalizeStory(RAW), words: ['give up', 'high leverage', 'traction'] };

  test('saved words are found in any form, and the missing ones are listed', () => {
    assert.deepEqual(wordsInStory(story, ENTRIES), { used: ['give up', 'high leverage'], missing: ['traction'] });
  });

  test('a sentence is split into saved words and new words, and saved words win', () => {
    const { phraseIndex } = buildTermIndex(ENTRIES);
    const fresh = newWordIndex({ newWords: [{ word: 'smoking', type: 'noun' }, { word: 'give', type: 'verb' }] });
    assert.deepEqual(sentenceParts('Minh finally gave up smoking.', phraseIndex, fresh), [
      { text: 'Minh finally ' },
      { text: 'gave up', key: 'give up', fresh: false },
      { text: ' ' },
      { text: 'smoking', key: 'smoking', fresh: true },
      { text: '.' },
    ]);
    const none = newWordIndex({ newWords: [{ word: 'smoking' }] }, (word) => word === 'smoking');
    assert.deepEqual(sentenceParts('smoking', null, none), [{ text: 'smoking' }]);
  });
});

describe('asking Claude for a story', () => {
  test('the request is checked: words, language, kind, level and length', () => {
    assert.throws(() => storyRequest({ words: [], lang: 'vi' }), { code: 'AI_EMPTY' });
    assert.throws(() => storyRequest({ words: [{ key: 'a' }], lang: 'en' }), { code: 'AI_EMPTY' });
    const request = storyRequest({ words: [{ key: 'give up', word: 'give up', type: 'phrasal verb', meaning: 'từ bỏ' }], lang: 'vi', kind: 'poem', level: 'Z9', length: 'huge' });
    assert.deepEqual([request.kind, request.level, request.length], ['story', 'B1', 'medium']);
  });

  test('the prompt names the language, the level, the length and the kind', () => {
    const system = storySystemPrompt({ lang: 'vi', kind: 'history', level: 'B2', length: 'short' });
    assert.match(system, /whose own language is Vietnamese/);
    assert.match(system, /CEFR level B2/);
    assert.match(system, /about 120 to 160 words long/);
    assert.match(system, /true story from history/);
    assert.match(system, /if you are not sure of a date, a number or a name, leave it out/);
    assert.match(storySystemPrompt({ lang: 'vi', kind: 'conversation', level: 'B1', length: 'long' }), /Each paragraph is one turn/);
    assert.equal(
      storyUserPrompt({ words: [{ word: 'give up', type: 'phrasal verb', meaning: 'từ bỏ' }, { word: 'traction' }], topic: '' }),
      '<saved_words>\n<word>give up (phrasal verb): từ bỏ</word>\n<word>traction</word>\n</saved_words>\n<topic>Your choice, something from everyday life that suits these words.</topic>'
    );
  });

  test('writes the story, keeps it in the library and returns it', async () => {
    local.aiCheck = { apiKey: KEY, model: 'claude-sonnet-5-5', enabled: false };
    const story = await writeStory({ lang: 'vi', kind: 'story', level: 'B1', length: 'short', topic: 'health', words: [{ key: 'give up', word: 'give up' }] });
    assert.equal(requests.length, 1);
    const body = requests[0].body;
    assert.equal(body.model, 'claude-sonnet-5-5');
    assert.deepEqual(body.output_config, { effort: 'low', format: { type: 'json_schema', schema: STORY_SCHEMA } });
    assert.equal(body.fallbacks, 'default');
    assert.match(body.messages[0].content, /<topic>health<\/topic>/);
    assert.equal(story.model, 'Claude Sonnet 5.5');
    assert.deepEqual(local.stories.map((s) => s.id), [story.id], 'kept even when the AI check itself is paused');
  });

  test('without a key or permission nothing is sent, and a refusal is explained', async () => {
    const input = { lang: 'vi', words: [{ key: 'give up', word: 'give up' }] };
    await assert.rejects(writeStory(input), { code: 'AI_OFF' });
    local.aiCheck = { apiKey: KEY, model: 'claude-opus-5-5' };
    granted = false;
    await assert.rejects(writeStory(input), { code: 'AI_PERMISSION' });
    assert.equal(requests.length, 0);
    granted = true;
    reply = () => ({ status: 200, body: { stop_reason: 'refusal', content: [] } });
    await assert.rejects(writeStory(input), { code: 'AI_REFUSED', message: /try other words or another topic/ });
    reply = () => ({ status: 200, body: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ paragraphs: [] }) }] } });
    await assert.rejects(writeStory(input), { code: 'AI_FORMAT' });
    assert.equal(local.stories, undefined);
  });
});

describe('a story from the learner\'s own Claude chat, without a key', () => {
  const input = { lang: 'vi', kind: 'story', level: 'B1', length: 'short', topic: 'health', words: [{ key: 'give up', word: 'give up', meaning: 'từ bỏ' }] };

  test('the request holds the same instructions, the words and the JSON shape, and sends nothing', () => {
    const prompt = storyPrompt(input);
    const request = storyRequest(input);
    assert.ok(prompt.startsWith(storySystemPrompt(request)));
    assert.ok(prompt.includes(storyUserPrompt(request)));
    assert.ok(prompt.includes('"paragraphs": [\n    {\n      "speaker": "...",\n      "sentences": [\n        {\n          "en": "...",'), 'a filled template of the story');
    assert.ok(prompt.endsWith(`- new_words[].meaning: ${STORY_SCHEMA.properties.new_words.items.properties.meaning.description}`));
    assert.throws(() => storyPrompt({ ...input, words: [] }), { code: 'AI_EMPTY' });
    assert.equal(requests.length, 0);
  });

  test('the pasted story is kept in the library, and a reply that is not a story is explained', async () => {
    await assert.rejects(savePastedStory(input, JSON.stringify({ verdict: 'right' })), { code: 'AI_PASTE', message: /story for this request/ });
    await assert.rejects(savePastedStory(input, 'I would love to write that story!'), { code: 'AI_PASTE' });
    assert.equal(local.stories, undefined);
    const story = await savePastedStory(input, `\`\`\`json\n${JSON.stringify(RAW)}\n\`\`\``);
    assert.equal(story.model, 'your own AI chat');
    assert.equal(story.title.en, 'The Last Cigarette');
    assert.deepEqual(story.words, ['give up']);
    assert.deepEqual(local.stories.map((s) => s.id), [story.id]);
    assert.equal(requests.length, 0, 'nothing is sent, and no key is needed');
  });
});
