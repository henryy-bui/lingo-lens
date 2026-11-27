import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK_BREAK,
  textFragmentUrl,
  buildVocabIndex,
  cleanPdfText,
  extractSentence,
  findKnownTerms,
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
