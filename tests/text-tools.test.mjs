import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK_BREAK,
  textFragmentUrl,
  buildVocabIndex,
  cleanPdfText,
  extractSentence,
  findKnownTerms,
  MAX_EXAMPLE_WORDS,
  shortenExample,
  looksLikePdfUrl,
  tidyTerm,
} from '../src/shared/text-tools.js';

const around = (text, word) => {
  const start = text.indexOf(word);
  return extractSentence(text, start, start + word.length);
};

test('extractSentence returns the sentence around the selection', () => {
  const text = 'This is the first sentence. The model was trained on large datasets. It worked well.';
  assert.equal(around(text, 'trained'), 'The model was trained on large datasets.');
  assert.equal(around(text, 'first'), 'This is the first sentence.');
  assert.equal(around(text, 'worked'), 'It worked well.');
});

test('extractSentence does not split on abbreviations, decimals or lowercase continuations', () => {
  const text = 'We use common tools, e.g. a tokenizer with 3.5 million entries, to process text. Next one.';
  assert.equal(around(text, 'tokenizer'), 'We use common tools, e.g. a tokenizer with 3.5 million entries, to process text.');
});

test('extractSentence joins hyphenated line breaks and keeps closing quotes', () => {
  const text = 'Intro here. She said the result was re-\nmarkable and "un-\nexpected." Then more.';
  assert.equal(around(text, 'result'), 'She said the result was remarkable and "unexpected."');
});

test('extractSentence trims very long sentences around the selection', () => {
  const long = `${'word '.repeat(200)}target ${'more '.repeat(200)}end.`;
  const sentence = around(long, 'target');
  assert.ok(sentence.includes('target'));
  assert.ok(sentence.length < 700);
});

test('cleanPdfText expands ligatures and removes soft hyphens', () => {
  assert.equal(cleanPdfText('ﬁnd the eﬀect of tech­nology'), 'find the effect of technology');
  assert.equal(cleanPdfText('well- known', { joinSpacedHyphens: true }), 'wellknown');
  assert.equal(cleanPdfText('well- known'), 'well- known');
});

test('tidyTerm lowercases words but keeps acronyms and I', () => {
  assert.equal(tidyTerm('"Machine Learning,"'), 'machine learning');
  assert.equal(tidyTerm('NASA'), 'NASA');
  assert.equal(tidyTerm("I'm"), "I'm");
});

test('findKnownTerms finds saved words and longest phrases first', () => {
  const { phraseIndex } = buildVocabIndex([
    { key: 'give up' },
    { key: 'give' },
    { key: 'state-of-the-art' },
    { key: "don't" },
  ]);
  const text = "Don't give up on state-of-the-art ideas, give them time.";
  const found = findKnownTerms(text, phraseIndex).map((m) => [text.slice(m.start, m.end), m.key]);
  assert.deepEqual(found, [
    ["Don't", "don't"],
    ['give up', 'give up'],
    ['state-of-the-art', 'state-of-the-art'],
    ['give', 'give'],
  ]);
});

test('extractSentence stops at block breaks such as headings', () => {
  const text = `Introduction${BLOCK_BREAK}Vocabulary grows through reading. More text follows.`;
  assert.equal(around(text, 'grows'), 'Vocabulary grows through reading.');
  const heading = `Why context matters${BLOCK_BREAK}Body text.`;
  assert.equal(around(heading, 'context'), 'Why context matters');
});

test('textFragmentUrl links back to the sentence', () => {
  assert.equal(textFragmentUrl('https://example.com/a?x=1#top', 'a well-known idea'), 'https://example.com/a?x=1#:~:text=a%20well%2Dknown%20idea');
  assert.equal(
    textFragmentUrl('https://example.com/a', 'Researchers have long argued that vocabulary is acquired in context.'),
    'https://example.com/a#:~:text=Researchers%20have%20long%20argued,is%20acquired%20in%20context.'
  );
  assert.equal(textFragmentUrl('https://example.com/a', ''), 'https://example.com/a');
  assert.equal(textFragmentUrl('file:///tmp/a.html', 'hello'), 'file:///tmp/a.html');
});

test('looksLikePdfUrl recognises common PDF links', () => {
  assert.ok(looksLikePdfUrl('https://example.com/paper.pdf'));
  assert.ok(looksLikePdfUrl('https://example.com/paper.PDF?download=1'));
  assert.ok(looksLikePdfUrl('https://arxiv.org/pdf/1706.03762'));
  assert.ok(looksLikePdfUrl('file:///home/me/book.pdf'));
  assert.ok(!looksLikePdfUrl('https://example.com/article'));
  assert.ok(!looksLikePdfUrl('chrome://settings'));
});

const words = (text) => text.split(' ').filter((w) => w !== '...').length;

test('long examples keep the clause around the word and mark the cut with three dots', () => {
  const text = 'In the last decade, researchers at several universities, who had been working independently on the problem for years, finally discovered that the protein folds in a predictable way when exposed to heat.';
  assert.equal(around(text, 'predictable'), '... finally discovered that the protein folds in a predictable way when exposed to heat.');
  const start = around(text, 'researchers');
  assert.match(start, /^In the last decade, researchers/);
  assert.match(start, / \.\.\.$/);
  assert.ok(words(start) <= MAX_EXAMPLE_WORDS);
});

test('a long sentence without commas is cut before linking words such as and or because', () => {
  const text = 'So what I want to do today is basically walk you through how we ended up building this whole thing from scratch and why we made the decisions we made along the way because honestly it was a mess.';
  const example = around(text, 'from scratch');
  assert.ok(example.includes('building this whole thing from scratch'));
  assert.ok(words(example) <= MAX_EXAMPLE_WORDS);
  assert.ok(!/\bbecause\b/.test(example));
});

test('with no place to cut, the example keeps a window of words around the selection', () => {
  const text = `${'word '.repeat(60)}target ${'more '.repeat(60)}end`;
  const start = text.indexOf('target');
  const example = shortenExample(text, start, start + 6);
  assert.ok(example.includes('target'));
  assert.ok(example.startsWith('... ') && example.endsWith(' ...'));
  assert.equal(words(example), MAX_EXAMPLE_WORDS);
});

test('short sentences and the selected phrase are never cut', () => {
  assert.equal(shortenExample('The model was trained on large datasets.', 14, 21), 'The model was trained on large datasets.');
  const text = 'Although it rained all day, the team, which had trained for months, decided to carry on with the match anyway, and in the end they won it.';
  const start = text.indexOf('carry on');
  assert.ok(shortenExample(text, start, start + 'carry on with'.length, 8).includes('carry on with'));
});

test('a text fragment link ignores the three dots of a shortened example', () => {
  const url = textFragmentUrl('https://example.com/a', '... the protein folds in a predictable way when exposed to heat.');
  assert.equal(url, 'https://example.com/a#:~:text=the%20protein%20folds%20in,when%20exposed%20to%20heat.');
});
