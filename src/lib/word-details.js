/*
 * Dictionary senses and how well each one fits a sentence, for the meaning suggestions in the save
 * form (src/lib/context-meaning.js) and the synonyms shown with them (src/lib/thesaurus.js).
 *
 * No AI is involved. The best sense is the one whose words best match the sentence where the
 * learner met the word, with small hints from the part of speech. It is a good guess, not a
 * certainty, so the form always lets the learner choose another sense or type their own meaning.
 */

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
