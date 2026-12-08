import test from 'node:test';
import assert from 'node:assert/strict';
import { parseThesaurus, pickRelated, relatedWords } from '../src/lib/thesaurus.js';

const chip = (level, word) => `<a class="word-chip synonym-antonym-word-chip similarity-${level}"\n href="https://www.thesaurus.com/browse/${word.replace(/ /g, '-')}">\n ${word}\n </a>`;
const panel = (label, chips) => `<section class="synonym-antonym-panel"><div class="synonym-antonym-panel-label">${label}</div>${chips.join('')}</section>`;
const block = (pos, gloss, panels) =>
  `<div class="definition-block"><div class="definition-header"><div class="part-of-speech-label">${pos}</div><div class="definition" id="d"><span>${gloss}</span></div></div>${panels.join('')}</div>`;

const PAGE = `<html><body><a class="word-chip similarity-100">not in the section</a>
<section class="synonym-antonym-section" id="synonyms-antonyms">
${block('ADJECTIVE', 'additional', [panel('Synonyms', [chip(10, 'extra'), chip(100, 'farther'), chip(100, 'more'), chip(50, 'added'), chip(10, 'in addition')])])}
${block('VERB', 'advance, lend support', [
  panel('Synonyms', [chip(100, 'encourage'), chip(100, 'promote'), chip(50, 'aid'), chip(10, 'back up'), chip(100, 'further')]),
  panel('Antonyms', [chip(-10, 'cease'), chip(-100, 'block'), chip(-100, 'hinder'), chip(-50, 'discourage')]),
])}
${block('NOUN', 'rock &amp; roll', [panel('Synonyms', [chip(100, 'rock&#x27;n&#x27;roll')])])}
</section></body></html>`;

test('a thesaurus page is read by sense, strongest matches first', () => {
  const blocks = parseThesaurus(PAGE);
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[0], { pos: 'adjective', gloss: 'additional', synonyms: ['farther', 'more', 'added', 'extra', 'in addition'], antonyms: [] });
  assert.deepEqual(blocks[1].antonyms, ['block', 'hinder', 'discourage', 'cease']);
  assert.deepEqual(blocks[2], { pos: 'noun', gloss: 'rock & roll', synonyms: ["rock'n'roll"], antonyms: [] });
  assert.deepEqual(parseThesaurus('<html><body>No results</body></html>'), []);
  assert.deepEqual(parseThesaurus(null), []);
});

test('the sense is chosen by part of speech, then by the chosen definition', () => {
  const blocks = parseThesaurus(PAGE);
  const verb = pickRelated(blocks, { term: 'further', pos: 'verb', max: 3 });
  assert.deepEqual(verb.synonyms, ['encourage', 'promote', 'aid'], 'the word itself is left out');
  assert.deepEqual(verb.antonyms, ['block', 'hinder', 'discourage']);

  // No part of speech: the first sense, with the antonyms of the next sense that has some.
  const plain = pickRelated(blocks, { term: 'further' });
  assert.deepEqual(plain.synonyms, ['farther', 'more', 'added', 'extra', 'in addition']);
  assert.deepEqual(plain.antonyms, ['block', 'hinder', 'discourage', 'cease']);

  // The definition picks between senses when the part of speech is unknown or shared.
  const byDefinition = pickRelated(blocks, { term: 'further', definition: 'Help the progress of something; advance it.' });
  assert.equal(byDefinition.synonyms[0], 'encourage');
  assert.deepEqual(pickRelated([], { term: 'further' }), { synonyms: [], antonyms: [] });
});

test('the base form is tried, and Datamuse answers when the thesaurus cannot', async (t) => {
  const asked = [];
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  globalThis.fetch = async (url) => {
    const { hostname, pathname, searchParams } = new URL(url);
    asked.push(hostname === 'www.thesaurus.com' ? pathname : `${hostname}?${searchParams}`);
    if (hostname === 'www.thesaurus.com') {
      if (pathname === '/browse/further') return new Response(PAGE, { status: 200 });
      if (pathname === '/browse/offline') throw new TypeError('Failed to fetch');
      return new Response('Not found', { status: 404 });
    }
    if (searchParams.get('rel_syn') === 'zzword') return Response.json([{ word: 'alpha' }, { word: 'zzword' }]);
    return Response.json([]);
  };

  const inflected = await relatedWords({ term: ' Furthered ', pos: 'verb' });
  assert.deepEqual(asked, ['/browse/furthered', '/browse/furthere', '/browse/further']);
  assert.equal(inflected.source, 'thesaurus');
  assert.equal(inflected.synonyms[0], 'encourage');
  assert.equal(inflected.antonyms[0], 'block');

  const fallback = await relatedWords({ term: 'zzword' });
  assert.deepEqual(fallback, { term: 'zzword', synonyms: ['alpha'], antonyms: [], source: 'datamuse' });

  const unknown = await relatedWords({ term: 'offline' });
  assert.deepEqual(unknown, { term: 'offline', synonyms: [], antonyms: [], source: '' });
  const before = asked.length;
  await relatedWords({ term: 'offline' });
  assert.ok(asked.length > before, 'a failed lookup is tried again');
  await relatedWords({ term: 'zzword' });
  assert.equal(asked.filter((a) => a === '/browse/zzword').length, 1, 'an answer is kept');
});
