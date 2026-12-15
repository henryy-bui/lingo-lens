import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK_BREAK,
  capPassage,
  contextOf,
  findTerm,
  sentenceWith,
  tokenizeSentence,
  isPassage,
  textFragmentUrl,
  buildVocabIndex,
  cleanPdfText,
  extractSentence,
  findKnownTerms,
  layoutSeparators,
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

const words = (text) => text.split(' ').length;

test('long examples keep the clause around the word', () => {
  const text = 'In the last decade, researchers at several universities, who had been working independently on the problem for years, finally discovered that the protein folds in a predictable way when exposed to heat.';
  assert.equal(around(text, 'predictable'), 'finally discovered that the protein folds in a predictable way when exposed to heat.');
  const start = around(text, 'researchers');
  assert.match(start, /^In the last decade, researchers/);
  assert.match(start, /for years$/, 'no dots are added at the cut');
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
  assert.ok(!example.includes('...'));
  assert.equal(words(example), MAX_EXAMPLE_WORDS);
});

test('short sentences and the selected phrase are never cut', () => {
  assert.equal(shortenExample('The model was trained on large datasets.', 14, 21), 'The model was trained on large datasets.');
  const text = 'Although it rained all day, the team, which had trained for months, decided to carry on with the match anyway, and in the end they won it.';
  const start = text.indexOf('carry on');
  assert.ok(shortenExample(text, start, start + 'carry on with'.length, 8).includes('carry on with'));
});

test('a full stop with no space before a capitalised word still ends the sentence', () => {
  const text = 'The results were clear.Further work is needed on the second dataset.';
  assert.equal(around(text, 'second'), 'Further work is needed on the second dataset.');
  assert.equal(around('Prices in the U.S. rose.', 'Prices'), 'Prices in the U.S. rose.');
  assert.equal(around('We tested it, e.g.The demo and more.', 'tested'), 'We tested it, e.g.The demo and more.');
});

/* A PDF page as text runs: [text, left, top, right, bottom]. Body text is 12px high with 4px between lines. */
const run = ([text, left, top, right, bottom]) => ({ text, left, top, right, bottom });

test('layoutSeparators finds headings, paragraphs, columns, list items and table cells in a PDF layer', () => {
  const runs = [
    ['1 Introduction', 50, 40, 200, 58], // heading, larger font
    ['Vocabulary grows through reading and', 50, 70, 400, 82],
    ['listening every day', 50, 86, 220, 98], // the next line of the same paragraph
    ['A new paragraph starts here', 50, 110, 330, 122], // 12px gap instead of 4px
    ['• first point of a list', 50, 126, 300, 138],
    ['Name', 50, 160, 90, 172],
    ['Meaning', 300, 160, 380, 172], // a table cell on the same line, far right
    ['Right column text', 450, 40, 650, 52], // back up the page: a new column
    ['joined', 650, 40, 700, 52], // same line, touching: no space needed
    ['word', 704, 40, 740, 52], // same line with a gap but no space in the text
  ].map(run);
  assert.deepEqual(layoutSeparators(runs), ['', BLOCK_BREAK, '', BLOCK_BREAK, BLOCK_BREAK, BLOCK_BREAK, BLOCK_BREAK, BLOCK_BREAK, '', ' ']);
});

test('layoutSeparators does not split double spaced text at every line', () => {
  const runs = [0, 1, 2, 3].map((i) => run([`line ${i} of the same paragraph`, 50, 40 + i * 24, 400, 52 + i * 24]));
  assert.deepEqual(layoutSeparators(runs), ['', '', '', '']);
});

test('in a PDF, a heading or a paragraph above is not part of the example', () => {
  const runs = [
    ['Methods', 50, 40, 140, 58],
    ['We collected data from schools.', 50, 70, 380, 82],
    ['Students read short stories every', 50, 94, 380, 106],
    ['week with their teachers', 50, 110, 300, 122],
  ].map(run);
  const separators = layoutSeparators(runs);
  const text = runs.map((r, i) => separators[i] + r.text + (i + 1 < runs.length && !separators[i + 1] ? '\n' : '')).join('');
  assert.equal(around(text, 'stories'), 'Students read short stories every week with their teachers');
});

test('a long selection is a passage, cut after a whole word when it is too long', () => {
  assert.equal(isPassage('one two three four five six seven eight'), false);
  assert.equal(isPassage('one two three four five six seven eight nine'), true);
  assert.equal(capPassage('short enough'), 'short enough');
  const cut = capPassage('word '.repeat(400).trim());
  assert.ok(cut.length <= 1000 && cut.endsWith('word …'), cut.slice(-20));
  // The mark of the cut is not on the page, so it is not part of the link to the passage.
  assert.equal(textFragmentUrl('https://example.com/a', 'one two three four five six seven eight nine …'), 'https://example.com/a#:~:text=one%20two%20three%20four,six%20seven%20eight%20nine');
});

test('contextOf gives the text around a passage, without words cut in half', () => {
  const text = 'The actor forgot his lines. The house was silent. The critics left early.';
  const start = text.indexOf('The house');
  const end = start + 'The house was silent.'.length;
  assert.deepEqual(contextOf(text, start, end), { before: 'The actor forgot his lines.', after: 'The critics left early.' });
  assert.deepEqual(contextOf(text, start, end, 14), { before: 'his lines.', after: 'The critics' });
  assert.deepEqual(contextOf(text, 0, text.length), { before: '', after: '' });
});

test('a word picked in a passage is found where it was clicked, and keeps only its sentence', () => {
  const passage = 'The house was old. Nobody spoke in the car. The house, they said, was silent all …';
  const tokens = tokenizeSentence(passage);
  assert.equal(findTerm(tokens, 'house'), 1);
  assert.equal(findTerm(tokens, 'house', 10), 10);
  assert.equal(findTerm(tokens, 'house', 3), 1, 'a place with other words does not count');
  assert.equal(findTerm(tokens, 'boat'), -1);
  assert.equal(findTerm(tokens, ''), -1);
  assert.equal(sentenceWith(passage, 'house'), 'The house was old.');
  assert.equal(sentenceWith(passage, 'the car'), 'Nobody spoke in the car.');
  assert.equal(sentenceWith(passage, 'house', 10), 'The house, they said, was silent all');
  assert.equal(sentenceWith(passage, 'boat'), passage);
});
