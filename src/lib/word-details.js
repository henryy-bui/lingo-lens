/*
 * Details for the vocabulary card (src/ui/word-card.js), built only from free sources:
 *   Google's public translate endpoint: senses with examples and synonyms, and the translation.
 *   The Free Dictionary API (dictionaryapi.dev): more senses, examples, synonyms and IPA.
 *   Datamuse (datamuse.com): collocations, synonyms and a pronunciation when the dictionary has none.
 *   The bundled CEFR word list (src/lib/cefr-data.js).
 *
 * No AI is involved. The contextual meaning is the sense whose words best match the sentences
 * where the learner met the word, with small hints from the saved word type. It is a good guess,
 * not a certainty, so the card always shows the learner's own saved meaning as well.
 */
import { CEFR_LIST } from './cefr-data.js';
import { fetchDatamuse, fetchDictionaryEntries, fetchGoogleDictionary, translateTexts } from './dictionary.js';

const STOP = new Set(
  ('a an the and or but if of to in on at by for with from as is are was were be been being it its this that these those there ' +
    'their they them he she his her we our you your me my not no so than then too very can could will would should may might must ' +
    'do does did done have has had having just also into over under about after before more most some any each other such only own ' +
    'same up down out off again once all both few how what which who whom why where when while because until one ones someone ' +
    'something thing things way often usually etc every always never sometimes today still much many well even really get got ' +
    'make made take went going')
    .split(' ')
);

/* Sense labels that point to the everyday, abstract use learners usually meet, or away from it. */
const FIGURATIVE = /^(by extension|figurative|figuratively|metaphorically|broadly|generally)$/;
const NICHE = /^(archaic|obsolete|dated|rare|historical|slang|vulgar|nautical|music|botany|zoology|heraldry|dialectal)$/;
const MANAGING = /\b(manag\w*|in charge|administer\w*|supervis\w*|oversee\w*)\b/i;
const ABSTRACT = /\b(process|system|activity|situation|method|task|plan|project|organi[sz]ation|business|work|operation|performance|progress|development)\b/i;
const WORK_WORDS = new Set(
  ('team project client customer meeting manager management company business office deadline process system report budget staff ' +
    'colleague employee application data performance production market sales product service software plan schedule task work job ' +
    'career paperwork department contract strategy profit revenue cost quality delivery supplier workflow presentation')
    .split(' ')
    .map(stem)
);

const POS_NAMES = { noun: 'noun', verb: 'verb', adjective: 'adjective', adverb: 'adverb', 'phrasal verb': 'verb' };
const CEFR_POS = { noun: 'n', verb: 'v', adjective: 'adj', adverb: 'adv' };
const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const tidy = (text) => String(text ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const uniqueBy = (items, key) => {
  const seen = new Set();
  return items.filter((item) => {
    const k = key(item);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** A light stemmer, enough to match "queries" with "query" and "processing" with "process". */
function stem(word) {
  if (word.length > 5 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** Stemmed content words. Hyphenated words stay whole, so "high-traffic" does not match "traffic". */
export function contentWords(text, exclude = new Set()) {
  const out = new Set();
  for (const raw of tidy(text).toLowerCase().match(/[a-z][a-z'-]*/g) || []) {
    const word = raw.replace(/'s$/, '').replace(/-+$/, '');
    if (word.length < 3 || STOP.has(word)) continue;
    const stemmed = stem(word);
    if (!exclude.has(stemmed)) out.add(stemmed);
  }
  return out;
}

const overlap = (a, b) => {
  let n = 0;
  for (const word of a) if (b.has(word)) n += 1;
  return n;
};

/** The part of speech a saved word type stands for, or '' for types such as idiom or collocation. */
export const posOf = (type) => POS_NAMES[String(type || '').toLowerCase()] || '';

/* ---------- senses ---------- */

function makeSense({ pos = '', text = '', example = '', synonyms = [], source }) {
  const labels = [];
  let clean = tidy(text);
  for (let m = clean.match(/^\(([^)]*)\)\s*/); m; m = clean.match(/^\(([^)]*)\)\s*/)) {
    labels.push(...m[1].toLowerCase().split(/\s*,\s*/));
    clean = clean.slice(m[0].length);
  }
  if (!clean) return null;
  clean = clean.charAt(0).toUpperCase() + clean.slice(1);
  if (!/[.!?]$/.test(clean)) clean += '.';
  return { pos: String(pos).toLowerCase(), text: clean, labels, example: tidy(example), synonyms: uniqueBy(synonyms.map(tidy), (s) => s.toLowerCase()), source };
}

/** Senses from Google's dictionary data, with each sense's own synonyms. */
export function googleSenses(data) {
  const synonymsById = new Map();
  for (const set of data?.synsets || []) {
    for (const entry of set.entry || []) {
      if (entry.definition_id) synonymsById.set(entry.definition_id, [...(synonymsById.get(entry.definition_id) || []), ...(entry.synonym || [])]);
    }
  }
  const senses = [];
  for (const block of data?.definitions || []) {
    for (const entry of block.entry || []) {
      senses.push(makeSense({ pos: block.pos, text: entry.gloss, example: entry.example, synonyms: synonymsById.get(entry.definition_id) || [], source: 'google' }));
    }
  }
  return senses.filter(Boolean);
}

/** Senses from the Free Dictionary API. */
export function dictionarySenses(entries) {
  const senses = [];
  for (const entry of entries || []) {
    for (const meaning of entry.meanings || []) {
      for (const def of meaning.definitions || []) {
        senses.push(makeSense({ pos: meaning.partOfSpeech, text: def.definition, example: def.example, synonyms: def.synonyms || [], source: 'dictionary' }));
      }
    }
  }
  return senses.filter(Boolean);
}

/** Senses from Datamuse definitions ("n\t(by extension) ..."), used when both dictionaries are silent. */
export function datamuseSenses(word) {
  const names = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb' };
  return (word?.defs || [])
    .map((def) => {
      const [pos, ...rest] = def.split('\t');
      return makeSense({ pos: names[pos] || '', text: rest.join(' '), source: 'datamuse' });
    })
    .filter(Boolean);
}

/** Stemmed content words within `span` words of the term in the text ("run the company" gives company). */
function nearWords(text, term, span = 3) {
  const words = (tidy(text).toLowerCase().match(/[a-z][a-z'-]*/g) || []).map(stem);
  const head = stem(tidy(term).toLowerCase().split(' ')[0] || '');
  const out = new Set();
  words.forEach((word, i) => {
    if (word !== head) return;
    for (const near of words.slice(Math.max(0, i - span), i + span + 1)) if (near !== head && !STOP.has(near)) out.add(near);
  });
  return out;
}

/**
 * Orders senses from the best fit to the worst for the sentences where the learner met the word.
 * Words shared with the sentences count most, then the part of speech (guessed from the sentence,
 * or the saved word type), then small hints: senses marked "by extension" or "figurative" and
 * senses about processes or work are favoured, because a learner rarely saves "bottleneck" while
 * reading about bottles. Each dictionary lists its common senses first, so that order counts a
 * little too, and Google's senses (shorter and more current) come before the Free Dictionary's.
 */
export function rankSenses(senses, { term = '', context = '', type = '', meaning = '', pos = '' } = {}) {
  const termStems = contentWords(term);
  const ctx = contentWords(context, termStems);
  const own = contentWords(meaning, termStems);
  const wanted = pos || posOf(type); // pos: the part of speech guessed from the sentence
  const unique = uniqueBy(senses, (s) => [...contentWords(s.text)].sort().join(' ') || s.text.toLowerCase());
  const near = nearWords(context, term);
  const workContext = overlap(near, WORK_WORDS) > 0;
  const hasGoogle = unique.some((s) => s.source === 'google');
  const seen = new Map(); // senses so far per source, for each sense's place in its own dictionary
  return unique
    .map((sense, index) => {
      const place = seen.get(sense.source) || 0;
      seen.set(sense.source, place + 1);
      const words = contentWords(sense.text, termStems);
      const extra = contentWords(`${sense.example} ${sense.synonyms.join(' ')}`, termStems);
      // The Free Dictionary's long definitions string many words together, so a shared word there means less.
      const weight = hasGoogle && sense.source === 'dictionary' ? 1 : 2;
      // Synonyms and examples share many everyday words, so there only the words right around the term count.
      let score = weight * overlap(ctx, words) + overlap(near, extra) + 2 * overlap(own, words) + overlap(own, extra);
      if (wanted && sense.pos === wanted) score += 1.5;
      else if (wanted && sense.pos) score -= 4; // "your address" is a noun, whatever words the verb sense shares
      if (sense.labels.some((l) => FIGURATIVE.test(l))) score += 0.5;
      if (ABSTRACT.test(sense.text)) score += 0.5;
      if (workContext && MANAGING.test(sense.text)) score += 2; // "run the company", "running the project"
      if (sense.labels.some((l) => NICHE.test(l))) score -= 1;
      score -= sense.source === 'google' || !hasGoogle ? Math.min(1.2, place * 0.12) : 0.5 + Math.min(1, place * 0.04);
      return { sense, score: score - index * 0.001 };
    })
    .sort((a, b) => b.score - a.score)
    .map((r) => r.sense);
}

/* ---------- collocations, synonyms, example ---------- */

const plainWord = (w) => /^[a-z][a-z-]*$/.test(w) && !STOP.has(w);

/**
 * Common word partners from Datamuse: adjectives and nouns before a noun ("major bottleneck",
 * "performance bottleneck"), nouns after an adjective, and words after a verb.
 */
export function pickCollocations(term, pos, { adjectives = [], before = [], after = [], nouns = [] } = {}) {
  const words = (list) => list.map((item) => item.word).filter(plainWord);
  let phrases = [];
  if (pos === 'noun') phrases = [...words(adjectives).slice(0, 3), ...words(before).slice(0, 4)].map((w) => `${w} ${term}`);
  else if (pos === 'adjective') phrases = words(nouns).slice(0, 5).map((w) => `${term} ${w}`);
  else if (pos === 'verb') phrases = words(after).slice(0, 4).map((w) => `${term} ${w}`);
  const termWords = new Set(term.split(' '));
  return uniqueBy(phrases, (p) => p).filter((p) => p.split(' ').some((w) => !termWords.has(w))).slice(0, 5);
}

/** The chosen sense's own synonyms first, then Datamuse synonyms for the same context. */
export function pickSynonyms(term, sense, related = []) {
  const termWords = term.toLowerCase().split(' ');
  const fromDatamuse = related.filter((item) => (item.tags || []).includes('syn')).map((item) => item.word);
  return uniqueBy([...(sense?.synonyms || []), ...fromDatamuse], (s) => s.toLowerCase())
    .filter((s) => !termWords.some((w) => s.toLowerCase().includes(w)))
    .slice(0, 5);
}

/**
 * One example sentence for the best fitting senses, preferring one about work. The label says
 * "Workplace example" only when the sentence really is about work.
 */
export function pickExample(ranked, { term = '', context = [] } = {}) {
  const seen = new Set(context.map((c) => tidy(c).toLowerCase()));
  const termStems = contentWords(term);
  const candidates = ranked
    .slice(0, 3)
    .map((sense, rank) => ({ text: sense.example, rank }))
    .filter((c) => c.text && !seen.has(c.text.toLowerCase()));
  if (!candidates.length) return null;
  const scored = candidates.map((c) => ({ ...c, work: overlap(contentWords(c.text, termStems), WORK_WORDS) }));
  const best = scored.find((c) => c.work > 0 && c.rank === 0) || scored.find((c) => c.rank === 0) || scored.find((c) => c.work > 0) || scored[0];
  const text = best.text.charAt(0).toUpperCase() + best.text.slice(1) + (/[.!?]$/.test(best.text) ? '' : '.');
  return { label: best.work > 0 ? 'Workplace example' : 'Example', text };
}

/** The translation of the word, plus the main dictionary translations for its part of speech. */
export function pickTranslations(term, data, pos) {
  const main = tidy(data?.sentences?.find((s) => s.trans)?.trans);
  const blocks = data?.dict || [];
  const block = blocks.find((b) => b.pos === pos) || blocks[0];
  const terms = (block?.entry || []).slice(0, 2).map((e) => tidy(e.word));
  return uniqueBy([main, ...terms], (t) => t.toLowerCase()).filter((t) => t.toLowerCase() !== term.toLowerCase());
}

/* ---------- CEFR and pronunciation ---------- */

let cefrIndex = null;

/** The CEFR level for the word in this part of speech, or its lowest level, or '' when it is not listed. */
export function cefrLevel(term, pos = '') {
  if (!cefrIndex) {
    cefrIndex = new Map();
    for (const item of CEFR_LIST.split('|')) {
      const [word, code, level] = item.split(':');
      cefrIndex.set(word, { ...cefrIndex.get(word), [code]: level });
    }
  }
  const levels = cefrIndex.get(tidy(term).toLowerCase());
  if (!levels) return '';
  return levels[CEFR_POS[pos]] || Object.values(levels).sort((a, b) => CEFR_ORDER.indexOf(a) - CEFR_ORDER.indexOf(b))[0];
}

const ARPABET = {
  AA: 'ɑ', AE: 'æ', AH: 'ʌ', AO: 'ɔ', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', ER: 'ɝ', EY: 'eɪ', IH: 'ɪ', IY: 'i', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'u',
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ', P: 'p', R: 'r',
  S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ',
};

/** American IPA from Datamuse's ARPAbet ("B AA1 T AH0 L N EH0 K" becomes "ˈbɑtəlnɛk"), or '' if unreadable. */
export function arpabetToIpa(pron) {
  const out = [];
  for (const phone of String(pron || '').trim().split(/\s+/).filter(Boolean)) {
    const m = phone.match(/^([A-Z]+)([012])?$/);
    if (!m || !ARPABET[m[1]]) return '';
    const [, base, stress] = m;
    const sound = stress === '0' && base === 'AH' ? 'ə' : stress === '0' && base === 'ER' ? 'ɚ' : ARPABET[base];
    if (stress === '1' || stress === '2') {
      // The stress mark goes before the consonant that opens this syllable.
      const mark = { sound: stress === '1' ? 'ˈ' : 'ˌ', vowel: false };
      const last = out[out.length - 1];
      if (last && !last.vowel && last.sound !== 'ˈ' && last.sound !== 'ˌ') out.splice(out.length - 1, 0, mark);
      else out.push(mark);
    }
    out.push({ sound, vowel: stress !== undefined });
  }
  return out.map((p) => p.sound).join('');
}

function pickPhonetic(entries, datamuseWord) {
  for (const entry of entries || []) {
    const text = entry.phonetic || entry.phonetics?.find((p) => p.text)?.text;
    if (text) return text.replace(/^[/[]+|[/\]]+$/g, '');
  }
  const pron = (datamuseWord?.tags || []).find((t) => t.startsWith('pron:'));
  return pron ? arpabetToIpa(pron.slice(5)) : '';
}

/* ---------- putting it together ---------- */

const cache = new Map();

/**
 * Everything the vocabulary card shows for a saved word. context is the list of sentences where
 * the learner met it; type and meaning are what they saved. Rejects only when every source failed.
 */
export async function describeTerm({ term, context = [], type = '', lang = 'en', meaning = '' }) {
  const clean = tidy(term).toLowerCase();
  if (!clean) throw new Error('Please choose a word first.');
  const sentences = uniqueBy((Array.isArray(context) ? context : [context]).map(tidy), (s) => s.toLowerCase());
  const key = JSON.stringify([clean, lang, type, meaning, sentences]);
  if (cache.has(key)) return cache.get(key);

  const [google, dictionary, [datamuseWord]] = await Promise.all([
    fetchGoogleDictionary(clean, lang).catch(() => null),
    fetchDictionaryEntries(clean).catch(() => null),
    fetchDatamuse({ sp: clean, md: 'dpr', max: '1' }).catch(() => []),
  ]);
  if (!google && !dictionary && !datamuseWord) throw new Error('VocabTube could not load the details for this word. Please check your internet connection and try again.');

  let senses = [...googleSenses(google), ...dictionarySenses(dictionary)];
  if (!senses.length) senses = datamuseSenses(datamuseWord);
  const contextText = sentences.join(' ');
  const ranked = rankSenses(senses, { term: clean, context: contextText, type, meaning: lang === 'en' ? meaning : '' });
  const chosen = ranked[0] || null;
  const pos = posOf(type) || chosen?.pos || '';
  const topics = [...contentWords(contextText, contentWords(clean))].slice(0, 5).join(',');
  const withTopics = (query) => (topics ? { ...query, topics } : query);

  const [adjectives, before, after, nouns, related, glossTranslation] = await Promise.all([
    pos === 'noun' ? fetchDatamuse(withTopics({ rel_jjb: clean, max: '8' })).catch(() => []) : [],
    pos === 'noun' ? fetchDatamuse({ rel_bgb: clean, max: '20' }).catch(() => []) : [],
    pos === 'verb' ? fetchDatamuse({ rel_bga: clean, max: '20' }).catch(() => []) : [],
    pos === 'adjective' ? fetchDatamuse(withTopics({ rel_jja: clean, max: '8' })).catch(() => []) : [],
    (chosen?.synonyms.length || 0) < 3 ? fetchDatamuse(withTopics({ ml: clean, max: '30' })).catch(() => []) : [],
    chosen && lang !== 'en' ? translateTexts([chosen.text], lang).then(([t]) => t || '').catch(() => '') : '',
  ]);

  const result = {
    term: clean,
    phonetic: pickPhonetic(dictionary, datamuseWord),
    pos,
    cefr: cefrLevel(clean, pos),
    meaning: chosen?.text || '',
    translations: lang === 'en' ? [] : pickTranslations(clean, google, pos),
    meaningTranslation: glossTranslation,
    collocations: pickCollocations(clean, pos, { adjectives, before, after, nouns }),
    synonyms: pickSynonyms(clean, chosen, related),
    example: pickExample(ranked, { term: clean, context: sentences }),
  };
  if (cache.size > 200) cache.clear();
  cache.set(key, result);
  return result;
}
