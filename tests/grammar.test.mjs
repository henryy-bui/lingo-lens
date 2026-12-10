import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRAMMAR_IDS, GRAMMAR_POINTS, LEVELS, explanationOf, findGrammar, groupByPoint, isRightOrder, markedGrammar, orderExercise, pointOf, spanOf } from '../src/shared/grammar.js';

const found = (sentence) => Object.fromEntries(findGrammar(sentence).map((m) => [m.id, m.text]));

test('every grammar point is complete, and its own example shows it', () => {
  assert.equal(new Set(GRAMMAR_IDS).size, GRAMMAR_POINTS.length, 'ids are unique');
  for (const p of GRAMMAR_POINTS) {
    assert.ok(p.name && p.form && p.en && p.vi && p.example, p.id);
    assert.ok(LEVELS.includes(p.level), `${p.id} has a level`);
    assert.ok(!/[–—]/.test(p.en + p.vi + p.form + p.example), `${p.id} uses no long dashes`);
    assert.ok(p.id in found(p.example), `${p.id} is found in "${p.example}"`);
  }
  assert.equal(pointOf('passive').name, 'Passive voice');
  assert.equal(pointOf('nothing'), null);
});

test('the explanation is in Vietnamese for Vietnamese, and in English for every other language', () => {
  const p = pointOf('present_perfect');
  assert.equal(explanationOf(p, 'vi'), p.vi);
  assert.equal(explanationOf(p, 'ja'), p.en);
  assert.equal(explanationOf(p, 'en'), p.en);
});

test('tenses are found with short forms, adverbs and questions', () => {
  assert.deepEqual(found("I've been working on this project since March."), { present_perfect_continuous: "I've been working" });
  assert.deepEqual(found('He has just finished his homework.'), { present_perfect: 'has just finished' });
  assert.deepEqual(found('Have you ever seen a whale?'), { present_perfect: 'Have you ever seen' });
  assert.deepEqual(found('I had been waiting for an hour.'), { past_perfect: 'had been waiting' });
  assert.equal(found('Prices have risen sharply.').present_perfect, 'have risen');
  assert.equal(found('It’s going to rain.').going_to, 'It’s going to rain', 'a curly apostrophe works too');
  assert.equal(found("We'll see.").future_will, "We'll see");
});

test('look alikes are not taken for grammar points', () => {
  for (const sentence of ['This is a really interesting video.', 'She was tired after the long trip.', 'He is interested in history.', 'I need a red pen.', 'I have a car.', "I don't know who he is.", 'The meeting is in May this year.']) {
    assert.deepEqual(found(sentence), {}, sentence);
  }
  assert.equal(found('Free will is a hard topic.').future_will, undefined);
  assert.deepEqual(found("I'm going to the shop."), { present_continuous: "I'm going" }, 'going to a place is not the future');
  assert.equal(found('You should have told me.').present_perfect, undefined, 'the modal form is not the present perfect');
  assert.equal(found("I'd come with you.").past_perfect, undefined, "'d before a base verb is would");
  assert.equal(found('She is used to working late.').passive, undefined);
  assert.equal(found('She is used to working late.').used_to, undefined);
});

test('the three conditionals are told apart', () => {
  assert.equal(found('If it rains tomorrow, we will stay at home.').conditional_first, 'If it rains tomorrow');
  assert.equal(found("We'll go to the beach if it stops raining.").conditional_first, 'if it stops raining');
  assert.equal(found('If I were you, I\'d apologise.').conditional_second, 'If I were you');
  assert.equal(found("I'd go if I had the money.").conditional_second, 'if I had the money');
  assert.equal(found('If we had left earlier, we would have caught the train.').conditional_third, 'If we had left earlier');
  const wonder = found('I wonder if it will rain.');
  assert.ok(!Object.keys(wonder).some((id) => id.startsWith('conditional')), 'if after wonder asks a question');
});

test('clauses, comparisons and verb patterns are found', () => {
  assert.equal(found('The book, which was written in 1920, is still popular.').relative_clause, 'which was written in');
  assert.equal(found('That is the most useful tip.').superlative, 'the most useful');
  assert.equal(found('She runs faster than me.').comparative, 'faster than');
  assert.equal(found('She finally gave up smoking.').verb_ing, 'gave up smoking');
  assert.equal(found("I'd like to order a coffee.").verb_to, "I'd like to order");
  assert.equal(found('They got used to the noise.').be_used_to, 'got used to the noise');
  assert.equal(found('He told me that he was leaving.').reported_speech, 'told me that');
  assert.equal(found('She asked if I wanted tea.').reported_speech, 'asked if');
  assert.equal(found('Despite the rain, the match went on.').contrast, 'Despite the rain');
  assert.equal(found('It was such a good movie that we watched it twice.').so_such_that, 'such a good movie that');
});

test('the points come in the order of the sentence, with the text of the sentence', () => {
  const sentence = 'If I had more time, I would learn to play the piano.';
  const matches = findGrammar(sentence);
  assert.deepEqual(matches.map((m) => m.id), ['conditional_second', 'modal_verbs', 'verb_to']);
  for (const m of matches) assert.equal(sentence.slice(m.start, m.end), m.text);
  assert.deepEqual(findGrammar(''), []);
  assert.deepEqual(findGrammar(null), []);
});

test('the sentence is cut into plain and marked parts, each overlap shown once', () => {
  const sentence = 'Although it was late, we kept working.';
  const parts = markedGrammar(sentence, findGrammar(sentence));
  assert.equal(parts.map((p) => p.text).join(''), sentence);
  assert.deepEqual(parts.filter((p) => p.id).map((p) => p.id), ['contrast', 'verb_ing']);
  const overlap = markedGrammar('abc def', [{ id: 'a', start: 0, end: 5 }, { id: 'b', start: 4, end: 7 }]);
  assert.deepEqual(overlap, [{ text: 'abc d', id: 'a' }, { text: 'ef' }]);
});

test('a quote from the AI is found in the sentence in any case', () => {
  assert.deepEqual(spanOf('She HAS gone home.', 'has gone'), { start: 4, end: 12, text: 'HAS gone' });
  assert.equal(spanOf('She has gone home.', 'went'), null);
  assert.equal(spanOf('She has gone home.', ''), null);
});

test('an order exercise mixes the marked words, and is checked without case or punctuation', () => {
  const sentence = "I've been working on this project since March.";
  const [match] = findGrammar(sentence);
  const exercise = orderExercise(sentence, match, 3);
  assert.equal(exercise.before, '');
  assert.equal(exercise.after, ' on this project since March.');
  assert.equal(exercise.answer, "I've been working");
  assert.deepEqual([...exercise.words].sort(), ["I've", 'been', 'working'].sort());
  assert.notEqual(exercise.words.join(' '), exercise.answer, 'the words are mixed');
  assert.deepEqual(orderExercise(sentence, match, 3), exercise, 'the same seed mixes the same way');
  assert.ok(isRightOrder("i’ve been working", exercise.answer));
  assert.ok(!isRightOrder("been I've working", exercise.answer));
  assert.equal(orderExercise('Go now.', { start: 0, end: 2 }), null, 'one word is too short');
  assert.equal(orderExercise('so so', { start: 0, end: 5 }), null, 'the same word twice cannot be mixed');
});

test('sentences are grouped by point, with points the AI found added', () => {
  const sentences = [
    { text: 'This bridge was built in 1890.', key: 'bridge' },
    { text: "He's gone home.", key: 'home' },
  ];
  const notes = { "He's gone home.": [{ topic: 'present_perfect', quote: "he's gone" }, { topic: 'other', quote: 'home' }, { topic: 'passive', quote: 'missing words' }] };
  const groups = groupByPoint(sentences, notes);
  assert.deepEqual(Object.keys(groups).sort(), ['passive', 'present_perfect']);
  assert.equal(groups.passive[0].key, 'bridge');
  assert.equal(groups.passive[0].byAi, false);
  assert.equal(groups.present_perfect[0].byAi, true);
  assert.equal(groups.present_perfect[0].match.text, "He's gone");
});

test('explanations are kept per sentence and language, the oldest left out beyond the limit', async () => {
  const { addNote, noteKey, pointsBySentence } = await import('../src/shared/grammar.js');
  assert.equal(noteKey('She  has gone.', 'vi'), noteKey('She has gone.', 'vi'), 'spaces do not matter');
  assert.notEqual(noteKey('She has gone.', 'vi'), noteKey('She has gone.', 'en'));
  let notes = {};
  for (let i = 0; i < 4; i += 1) notes = addNote(notes, `k${i}`, { sentence: `s${i}`, at: i, points: [{ topic: 'passive', quote: 'q' }] }, 3);
  assert.deepEqual(Object.keys(notes).sort(), ['k1', 'k2', 'k3']);
  assert.deepEqual(pointsBySentence(notes).s2, [{ topic: 'passive', quote: 'q' }]);
  assert.deepEqual(pointsBySentence(null), {});
});

test('practice results add up per point', async () => {
  const { recordGrammar } = await import('../src/shared/grammar.js');
  let stats = recordGrammar({}, 'passive', true, '2026-12-10');
  stats = recordGrammar(stats, 'passive', false, '2026-12-11');
  assert.deepEqual(stats.passive, { tried: 2, right: 1, last: '2026-12-11' });
});

test('a quick question has the marked point and two points the sentence does not use', async () => {
  const { grammarQuestion, asksGrammarQuestion } = await import('../src/shared/grammar.js');
  const sentence = 'The old bridge was built after the war had ended.';
  for (let seed = 1; seed < 30; seed += 1) {
    const q = grammarQuestion(sentence, seed);
    assert.ok(['passive', 'past_perfect'].includes(q.answer));
    assert.equal(q.match.id, q.answer);
    assert.equal(q.options.length, 3);
    assert.equal(new Set(q.options).size, 3);
    assert.ok(q.options.includes(q.answer));
    assert.ok(!q.options.some((id) => id !== q.answer && ['passive', 'past_perfect'].includes(id)), 'no other point of the sentence is a wrong option');
  }
  assert.equal(grammarQuestion('Hello there.'), null);
  const days = Array.from({ length: 300 }, (_, i) => asksGrammarQuestion('bridge', `day${i}`)).filter(Boolean).length;
  assert.ok(days > 60 && days < 140, `about one card in three asks (${days} of 300)`);
  assert.equal(asksGrammarQuestion('bridge', '2026-12-10'), asksGrammarQuestion('bridge', '2026-12-10'), 'the same all day');
});

test('suggestions come from misses in Sentence practice, weak points, then points not practised yet', async () => {
  const { suggestPoints } = await import('../src/shared/grammar.js');
  const groups = {
    passive: [{ key: 'bridge' }, { key: 'house' }],
    past_perfect: [{ key: 'bridge' }],
    verb_ing: [{ key: 'give up' }, { key: 'enjoy' }, { key: 'mind' }],
    there_is: [{ key: 'point' }],
    nonsense: [{ key: 'x' }],
  };
  const stats = { there_is: { tried: 4, right: 1 }, verb_ing: { tried: 3, right: 3 } };
  const sentenceStats = { bridge: { lastRating: 'missed' }, house: { lastRating: 'partly' }, enjoy: { lastRating: 'right' } };
  assert.deepEqual(suggestPoints(groups, stats, sentenceStats), [
    { id: 'passive', reason: 'In 2 sentences you missed or got partly in Sentence practice' },
    { id: 'there_is', reason: '1 of 4 right so far' },
    { id: 'past_perfect', reason: 'In 1 sentence you missed or got partly in Sentence practice' },
  ]);
  assert.deepEqual(suggestPoints({ verb_ing: [{ key: 'a' }], passive: [{ key: 'b' }, { key: 'c' }] }), [
    { id: 'passive', reason: 'In 2 of your sentences, not practised yet' },
    { id: 'verb_ing', reason: 'In 1 of your sentences, not practised yet' },
  ]);
  assert.deepEqual(suggestPoints({}), []);
});
