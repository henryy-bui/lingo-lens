/*
 * Popular synonyms and antonyms for the save form.
 *
 * They are read from the word's page on Thesaurus.com, which groups them by sense and orders
 * them from the strongest match to the weakest. The site has no public API, so its page is read
 * as it is, and its layout may change. When the page cannot be read, Datamuse (datamuse.com)
 * answers instead. Only the word is sent, never the sentence it came from.
 */
import { contentWords } from './word-details.js';
import { baseForms } from './context-meaning.js';
import { fetchDatamuse, until } from './dictionary.js';
import { sessionCache } from './lookup-cache.js';

const THESAURUS_URL = 'https://www.thesaurus.com/browse/';
const TIMEOUT_MS = 6000;
const MAX_WORDS = 5;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text) =>
  String(text ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole);
const tidy = (text) => decode(String(text ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const POS_NAMES = { noun: 'noun', verb: 'verb', adjective: 'adjective', adverb: 'adverb', 'phrasal verb': 'verb' };

/**
 * The senses on a Thesaurus.com page: [{ pos, gloss, synonyms, antonyms }], each list ordered from
 * the strongest match to the weakest. The page marks every word with a similarity from 100 to 10,
 * negative for antonyms. Returns [] when the page has no such section.
 */
export function parseThesaurus(html) {
  const text = String(html ?? '');
  const start = text.indexOf('synonym-antonym-section');
  if (start < 0) return [];
  const blocks = [];
  for (const part of text.slice(start).split(/class="definition-block"/).slice(1)) {
    const pos = tidy(part.match(/class="part-of-speech-label"[^>]*>([\s\S]*?)<\/div>/)?.[1]).toLowerCase();
    const gloss = tidy(part.match(/class="definition"[^>]*>([\s\S]*?)<\/div>/)?.[1]);
    const words = [];
    for (const m of part.matchAll(/class="[^"]*\bsimilarity-(-?\d+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const word = tidy(m[2]);
      if (word) words.push({ word, level: Number(m[1]) });
    }
    const pick = (keep) =>
      words
        .filter((w) => keep(w.level))
        .sort((a, b) => Math.abs(b.level) - Math.abs(a.level))
        .map((w) => w.word);
    const block = { pos, gloss, synonyms: pick((level) => level > 0), antonyms: pick((level) => level < 0) };
    if (block.synonyms.length || block.antonyms.length) blocks.push(block);
  }
  return blocks;
}

const unique = (words, term) => {
  const seen = new Set([term.toLowerCase()]);
  return words.filter((word) => {
    const key = word.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * The most popular synonyms and antonyms for the way the word is used. Senses of the wanted part
 * of speech come first, and among them the one whose short gloss shares the most words with the
 * chosen dictionary definition (the site lists its most common sense first, which wins a tie).
 * Antonyms come from the same sense, or from the next sense of that part of speech that has any.
 */
export function pickRelated(blocks, { term = '', pos = '', definition = '', max = MAX_WORDS } = {}) {
  const wanted = POS_NAMES[String(pos).toLowerCase()] || '';
  const samePos = blocks.filter((b) => wanted && b.pos === wanted);
  const pool = samePos.length ? samePos : blocks;
  if (!pool.length) return { synonyms: [], antonyms: [] };
  const hint = contentWords(definition);
  const score = (block) => [...contentWords(block.gloss)].filter((w) => hint.has(w)).length;
  const best = pool.reduce((top, block) => (score(block) > score(top) ? block : top), pool[0]);
  const withAntonyms = best.antonyms.length ? best : pool.find((b) => b.antonyms.length);
  return {
    synonyms: unique(best.synonyms, term).slice(0, max),
    antonyms: unique(withAntonyms?.antonyms || [], term).slice(0, max),
  };
}

/** The senses on the word's Thesaurus.com page, or [] when the site has no page for it. */
export async function fetchThesaurus(term, { signal } = {}) {
  const slug = encodeURIComponent(term.trim().toLowerCase().replace(/\s+/g, '-'));
  const res = await fetch(THESAURUS_URL + slug, { signal: until(TIMEOUT_MS, signal), credentials: 'omit' });
  if (!res.ok) return [];
  return parseThesaurus(await res.text());
}

async function fromDatamuse(term, signal) {
  const words = (list) => list.map((item) => item.word).filter(Boolean);
  const [synonyms, antonyms] = await Promise.all([
    fetchDatamuse({ rel_syn: term, max: String(MAX_WORDS) }, { signal }).catch(() => []),
    fetchDatamuse({ rel_ant: term, max: String(MAX_WORDS) }, { signal }).catch(() => []),
  ]);
  return { synonyms: unique(words(synonyms), term), antonyms: unique(words(antonyms), term) };
}

const cache = sessionCache('related', 200);

/**
 * Popular synonyms and antonyms of a word or phrase: { term, synonyms, antonyms, source }.
 * pos and definition are the part of speech and the dictionary definition chosen for the
 * learner's sentence, when known. An inflected word with no page of its own ("furthered")
 * uses the page of its base form. Both lists are empty when no source knows the word.
 * Answers are kept for the browser session. signal stops a lookup nobody waits for any more.
 */
export async function relatedWords({ term, pos = '', definition = '', signal }) {
  const clean = String(term ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!clean) return { term: clean, synonyms: [], antonyms: [], source: '' };
  const key = JSON.stringify([clean, pos, definition]);
  const kept = await cache.get(key);
  if (kept) return kept;

  let failed = false;
  const read = (word) =>
    fetchThesaurus(word, { signal }).catch(() => {
      failed = true;
      return [];
    });
  let blocks = await read(clean);
  if (!blocks.length && !failed && !clean.includes(' ')) {
    // The likely base forms are asked for together, and the best guess that has a page wins.
    const pages = await Promise.all(baseForms(clean).slice(0, 2).map(read));
    blocks = pages.find((page) => page.length) || [];
  }

  let result = { term: clean, ...pickRelated(blocks, { term: clean, pos, definition }), source: 'thesaurus' };
  if (!result.synonyms.length && !result.antonyms.length) {
    result = { term: clean, ...(await fromDatamuse(clean, signal)), source: 'datamuse' };
    if (!result.synonyms.length && !result.antonyms.length) result.source = '';
  }
  signal?.throwIfAborted();
  // A failed request is not kept, so the word is tried again once the connection is back.
  if (!failed || result.source) await cache.set(key, result);
  return result;
}
