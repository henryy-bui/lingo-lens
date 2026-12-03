import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/shared/common.js';
import {
  buildRound,
  checkEnglish,
  itemsFromExamples,
  languageName,
  markedParts,
  priority,
  recordResult,
  sentenceFromExample,
  splitMeanings,
  splitSentences,
  suggestForTranslation,
  usesMeaning,
} from '../src/shared/sentence-practice.js';

const { buildTermIndex } = globalThis.LV;
const TODAY = '2026-12-03';

const entry = (key, fields = {}) => ({ key, word: key, type: '', meaning: '', status: 'learning', due: '2026-12-04', examplesText: [], sources: [], ...fields });
const sentences = (text) => splitSentences(text).map(({ start, end }) => text.slice(start, end));

test('text is split into sentences, but not after Mr. or e.g.', () => {
  assert.deepEqual(sentences('Hello there. Mr. Smith said no! Was it e.g. this one? "Yes." 3 more.'), ['Hello there.', 'Mr. Smith said no!', 'Was it e.g. this one?', '"Yes."', '3 more.']);
  assert.deepEqual(sentences('no punctuation at all'), ['no punctuation at all']);
  assert.deepEqual(sentences('Version 3.5 is out. Next'), ['Version 3.5 is out.', 'Next']);
});

test('the sentence with the word is taken from the example, in any form of the word', () => {
  const leverage = entry('high leverage', { type: 'collocation' });
  const example = 'Thanks for coming. Ads are one of the most high leverage things that you can do to get initial traction. See you.';
  assert.equal(sentenceFromExample(example, leverage), 'Ads are one of the most high leverage things that you can do to get initial traction.');
  const give = entry('give up', { type: 'phrasal verb' });
  assert.equal(sentenceFromExample('She finally gave up smoking last year. It was hard.', give), 'She finally gave up smoking last year.');
  assert.equal(sentenceFromExample('Nothing to see here at all.', give), null);
});

test('a very short sentence gets its neighbour, so there are two sentences to translate', () => {
  const run = entry('run');
  assert.equal(sentenceFromExample('I run daily. It keeps me healthy and calm. Other things too.', run), 'I run daily. It keeps me healthy and calm.');
  assert.equal(sentenceFromExample('Weather was cold. Run home!', run), 'Weather was cold. Run home!', 'the sentence before is used when there is none after');
  assert.equal(sentenceFromExample('Run!', run), null, 'too short on its own');
});

test('a very long sentence is cut to the part around the word, and a cut off ending is not used', () => {
  const word = entry('resilient');
  const long = `${'We talked about many things, '.repeat(6)}and the team stayed resilient through every change we made, which surprised everyone in the room that day.`;
  const piece = sentenceFromExample(long, word);
  assert.ok(piece.split(' ').length <= 32, piece);
  assert.match(piece, /resilient/);
  assert.equal(sentenceFromExample('A short one. Then the team stayed resilient through the long and…', word), null);
  assert.equal(sentenceFromExample('The team stayed resilient all year. Then they went on and…', word), 'The team stayed resilient all year.');
});

test('the words that need practice most come first', () => {
  const learningDue = entry('a', { due: '2026-12-04' });
  const learningLater = entry('b', { due: '2027-01-30' });
  const fresh = entry('c', { status: '', due: '' });
  assert.ok(priority(learningDue, null, TODAY) > priority(learningLater, null, TODAY));
  assert.ok(priority(learningLater, null, TODAY) > priority(fresh, null, TODAY));
  assert.ok(priority(fresh, { lastRating: 'missed', last: '2026-12-01' }, TODAY) > priority(learningDue, null, TODAY), 'a word missed last time comes back first');
  assert.ok(priority(learningDue, { last: TODAY, lastRating: 'right', right: 1 }, TODAY) < 0, 'a word practised today waits');
});

const vocab = [
  entry('high leverage', { type: 'collocation', meaning: 'hiệu quả cao', examplesText: ['Ads are one of the most high leverage things that you can do to get initial traction.'], sources: ['https://www.youtube.com/watch?v=abc&t=10s'] }),
  entry('traction', { meaning: 'sức hút', examplesText: ['We finally got traction with our first customers last spring.'], due: '2027-02-01' }),
  entry('give up', { type: 'phrasal verb', meaning: 'từ bỏ', examplesText: ['Never give up on your dreams, my friend.', 'She finally gave up smoking last year.'] }),
  entry('known word', { status: 'known', examplesText: ['This known word should never be practised here.'] }),
  entry('no example'),
];
const { phraseIndex } = buildTermIndex(vocab);

test('a round has one sentence per word, with the other saved words of the sentence marked', () => {
  const items = itemsFromExamples(vocab, { phraseIndex, today: TODAY });
  assert.deepEqual(items.map((item) => item.target.key).sort(), ['give up', 'high leverage']);
  const ads = items.find((item) => item.target.key === 'high leverage');
  assert.equal(ads.source, 'https://www.youtube.com/watch?v=abc&t=10s');
  assert.deepEqual(ads.others.map((o) => o.key), ['traction'], 'traction is practised in this sentence, so it gets none of its own');
  assert.deepEqual(markedParts(ads).filter((p) => p.key).map((p) => [p.text, p.target]), [['high leverage', true], ['traction', false]]);
  assert.equal(markedParts(ads).map((p) => p.text).join(''), ads.text);
});

test('each time a word was practised, the next round uses another of its examples', () => {
  const first = itemsFromExamples(vocab, { phraseIndex, today: TODAY }).find((i) => i.target.key === 'give up');
  assert.equal(first.text, 'She finally gave up smoking last year.', 'the newest example first');
  const next = itemsFromExamples(vocab, { phraseIndex, today: TODAY, stats: { 'give up': { seen: 1, last: '2026-12-01' } } }).find((i) => i.target.key === 'give up');
  assert.equal(next.text, 'Never give up on your dreams, my friend.');
});

test('directions: both ways alternate, or one way for every sentence', () => {
  assert.deepEqual(buildRound(vocab, { phraseIndex, today: TODAY }).map((i) => i.direction), ['to-mine', 'to-english']);
  assert.deepEqual(buildRound(vocab, { phraseIndex, today: TODAY, direction: 'to-english' }).map((i) => i.direction), ['to-english', 'to-english']);
  assert.equal(buildRound(vocab, { phraseIndex, today: TODAY, size: 1 }).length, 1);
});

test('the saved meanings are found in a translation', () => {
  assert.deepEqual(splitMeanings('từ bỏ; bỏ cuộc (thói quen), ngừng'), ['từ bỏ', 'bỏ cuộc', 'ngừng']);
  assert.equal(usesMeaning('Cô ấy cuối cùng đã TỪ BỎ hút thuốc.', 'từ bỏ; bỏ cuộc'), true);
  assert.equal(usesMeaning('Cô ấy đã ngừng hút thuốc.', 'từ bỏ'), false);
  assert.equal(usesMeaning('Họ bỏ cuộc thi', 'bỏ cuộc thi đấu'), false, 'the whole meaning must be there');
  assert.equal(usesMeaning('anything', ''), false);
  assert.equal(suggestForTranslation('', 'từ bỏ'), 'missed');
  assert.equal(suggestForTranslation('Cô ấy từ bỏ', 'từ bỏ'), 'right');
  assert.equal(suggestForTranslation('Cô ấy ngừng', 'từ bỏ'), 'partly');
});

test('an English answer must use the word, and is compared with the original sentence', () => {
  const [item] = itemsFromExamples(vocab, { phraseIndex, today: TODAY, size: 1, direction: 'to-english' }).filter((i) => i.target.key === 'high leverage');
  const leverage = vocab[0];
  const same = checkEnglish('Ads are one of the most high leverage things you can do to get initial traction', item, leverage);
  assert.equal(same.used, true);
  assert.equal(same.suggested, 'right');
  const other = checkEnglish('Advertising is a high leverage way to grow at the start', item, leverage);
  assert.equal(other.used, true);
  assert.equal(other.suggested, 'partly', 'the word is used, in other words than the original');
  const without = checkEnglish('Ads are one of the most effective things to get initial traction', item, leverage);
  assert.equal(without.used, false);
  assert.equal(without.suggested, 'partly');
  assert.equal(checkEnglish('', item, leverage).suggested, 'missed');
  assert.equal(checkEnglish('My cat sleeps', item, leverage).suggested, 'missed');
});

test('results are kept per word, without the review schedule', () => {
  let stats = recordResult({}, 'run', 'right', TODAY);
  stats = recordResult(stats, 'run', 'missed', TODAY);
  assert.deepEqual(stats.run, { seen: 2, right: 1, last: TODAY, lastRating: 'missed' });
});

test('language names', () => {
  assert.equal(languageName('vi'), 'Vietnamese');
  assert.equal(languageName('zh-CN'), 'Chinese');
  assert.equal(languageName('it'), 'Italian');
});
