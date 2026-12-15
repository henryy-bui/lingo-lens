/*
 * Meaning suggestions for the save form, chosen for the sentence where the learner found the word.
 *
 * No AI is involved, and the sentence never leaves the browser:
 *   1. The part of speech is guessed from the words around the term ("to run", "your address").
 *   2. Every dictionary sense is ranked by that part of speech and by the words it shares with
 *      the sentence (rankSenses in word-details.js), so the best fitting sense comes first.
 *   3. The chosen definition is translated into the learner's language. That is the meaning in
 *      this sentence. A one word translation is added only when Google's dictionary clearly links
 *      it back to the chosen sense (its word lists for some languages carry no such links).
 * Only the term and the chosen dictionary definition are sent out, to the same services as before.
 *
 * A term of more than eight words is a passage, which no dictionary lists: it is only translated, as a whole.
 */
import { contentWords, dictionarySenses, googleSenses, rankSenses } from './word-details.js';
import { fetchDictionaryEntries, fetchGoogleDictionary, pickIpa, translateTexts } from './dictionary.js';
import { fingerprint, sessionCache } from './lookup-cache.js';
import { isPassage } from '../shared/text-tools.js';

const tidy = (text) => String(text ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/* ---------- part of speech from the sentence ---------- */

const DETERMINERS = new Set('a an the my your his her its our their this that these those some any every each no another'.split(' '));
const PREPOSITIONS = new Set('of in on at for with from by about into onto over under through between during without'.split(' '));
const VERB_BEFORE = new Set(
  "to will would can could shall should may might must do does did don't doesn't didn't won't wouldn't can't cannot couldn't shouldn't let's i you we they he she who".split(' ')
);
const ADVERBS = new Set('always never often usually sometimes also just still really already even only rarely'.split(' '));

const sentenceWords = (text) => (tidy(text).toLowerCase().match(/[a-z][a-z'’-]*/g) || []).map((w) => w.replace(/’/g, "'"));

/** Base forms to try for an inflected word: "running" gives run, "queries" gives query. Best guesses first. */
export function baseForms(word) {
  const w = String(word || '').toLowerCase();
  const out = [];
  if (/[a-z]{3,}ing$/.test(w)) {
    const stem = w.slice(0, -3);
    if (/([b-df-hj-np-tv-z])\1$/.test(stem)) out.push(stem.slice(0, -1));
    out.push(`${stem}e`, stem);
  }
  if (/[a-z]{2,}ied$/.test(w)) out.push(`${w.slice(0, -3)}y`);
  if (/[a-z]{2,}ed$/.test(w)) {
    const stem = w.slice(0, -2);
    if (/([b-df-hj-np-tv-z])\1$/.test(stem)) out.push(stem.slice(0, -1));
    out.push(w.slice(0, -1), stem);
  }
  if (/[a-z]{2,}ies$/.test(w)) out.push(`${w.slice(0, -3)}y`);
  if (/[a-z]{2,}[^s]s$/.test(w)) out.push(w.slice(0, -1));
  if (/[a-z]{2,}es$/.test(w)) out.push(w.slice(0, -2));
  return [...new Set(out)].filter((b) => b.length > 1 && b !== w);
}

/** Where the term starts in the sentence words, allowing an inflected first word ("ran into" stays exact). */
function findTerm(words, termWords) {
  const first = termWords[0];
  const firstForms = new Set([first, ...baseForms(first)]);
  for (let i = 0; i + termWords.length <= words.length; i++) {
    const head = words[i] === first || firstForms.has(words[i]) || baseForms(words[i]).includes(first);
    if (head && termWords.slice(1).every((w, k) => words[i + 1 + k] === w)) return i;
  }
  return -1;
}

/**
 * The part of speech the term has in this sentence, from the words just before it:
 * "to run", "I run", "will quickly run" are verbs; "the bank", "your address", "of the main
 * bottleneck" are nouns; a single word ending in -ly is an adverb. Returns '' when unsure.
 */
export function guessPos(term, sentence) {
  const termWords = sentenceWords(term);
  const words = sentenceWords(sentence);
  if (!termWords.length) return '';
  const i = findTerm(words, termWords);
  if (i < 0) return '';
  const word = words[i];
  const prev = words[i - 1] || '';
  const prev2 = words[i - 2] || '';
  if (termWords.length === 1 && word.length > 4 && word.endsWith('ly')) return 'adverb';
  if (VERB_BEFORE.has(prev)) return 'verb';
  if (DETERMINERS.has(prev) || PREPOSITIONS.has(prev) || /'s$/.test(prev)) return 'noun';
  if ((ADVERBS.has(prev) || prev.endsWith('ly')) && VERB_BEFORE.has(prev2)) return 'verb'; // "I always run", "to quickly run"
  if (DETERMINERS.has(prev2) && !/(s|ed)$/.test(word) && termWords.length === 1) return 'noun'; // "the main bottleneck"
  if (/^(am|is|are|was|were|be|been|being)$/.test(prev) && /(ing|ed)$/.test(word)) return 'verb'; // "is running", "was used"
  return '';
}

/* ---------- translation for the chosen sense ---------- */

const overlap = (a, b) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n += 1;
  return n;
};

/**
 * From Google's dictionary translations for this part of speech, the one whose English back
 * translations best match the chosen sense ("quản lý" goes back to manage, run, administer).
 * Returns '' when no translation clearly fits.
 */
export function pickSenseTranslation(term, google, sense, pos) {
  const blocks = Array.isArray(google?.dict) ? google.dict : [];
  const block = blocks.find((b) => b.pos === (pos || sense?.pos)) || (pos || sense?.pos ? null : blocks[0]);
  const entries = (block?.entry || []).slice(0, 10);
  if (!entries.length) return '';
  const skip = contentWords(term);
  const defined = contentWords(sense?.text || '', skip);
  const synonyms = contentWords((sense?.synonyms || []).join(' '), skip);
  let best = null;
  let bestScore = 0;
  entries.forEach((entry, i) => {
    const back = contentWords((entry.reverse_translation || []).join(' '), skip);
    const inDefinition = overlap(back, defined);
    const inSynonyms = overlap(back, synonyms);
    // One shared synonym is too weak ("lên tới" goes back to "lead up to", and "lead" is a synonym of manage).
    if (!inDefinition && inSynonyms < 2) return;
    const score = 2 * inDefinition + inSynonyms - i * 0.01;
    if (score > bestScore) {
      best = entry;
      bestScore = score;
    }
  });
  return tidy(best?.word);
}

/* ---------- putting it together ---------- */

const sources = new Map(); // `${lang}|${term}|${pos}` -> { google, entries, base }

async function loadSources(term, lang, pos, signal) {
  const key = `${lang}|${term}|${pos}`;
  if (sources.has(key)) return sources.get(key);
  const [google, entries] = await Promise.all([
    fetchGoogleDictionary(term, lang, { signal }).catch(() => null),
    fetchDictionaryEntries(term, { signal }).catch(() => null),
  ]);
  let result = { google, entries, base: '' };
  // An inflected word ("running", "queries") may have no entry, or none for its part of speech here.
  const hasPos = (list) => (list || []).some((e) => (e.meanings || []).some((m) => !pos || m.partOfSpeech === pos));
  if (!term.includes(' ') && !hasPos(entries)) {
    // The likely base forms are asked for together, and the best guess that has an entry wins.
    const bases = baseForms(term).slice(0, 3);
    const found = await Promise.all(bases.map((base) => fetchDictionaryEntries(base, { signal }).catch(() => null)));
    const best = found.findIndex(hasPos);
    if (best >= 0) result = { google, entries: [...(entries || []), ...found[best]], base: bases[best] };
  }
  signal?.throwIfAborted(); // a cancelled lookup has gaps, so it is not kept
  // Nothing is kept when no service answered, so trying again (after coming back online) asks them again.
  if (!google && !result.entries) return result;
  if (sources.size > 200) sources.clear();
  sources.set(key, result);
  return result;
}

/**
 * Suggestions for a term as it is used in a sentence: its pronunciation, its parts of speech and
 * its definitions ordered from the best fit to the worst, plus:
 *   pos                 the part of speech in this sentence ('' when unsure)
 *   senseTranslation    the chosen definition in the learner's language: the meaning in this sentence
 *   translation         a one word translation that clearly fits the chosen sense, or ''
 *   plainTranslation    the usual translation of the bare term, whatever the sentence
 *   fromContext         true when a sentence was used to choose
 *   unavailable         true when no dictionary service could be reached (offline, or the services are down)
 * Answers are kept for the browser session. signal stops a lookup nobody waits for any more.
 */
const answers = sessionCache('meaning', 100);

export async function lookupInContext({ term, sentence = '', lang = 'en', signal }) {
  const clean = tidy(term).toLowerCase();
  if (!clean) return { term: clean, phonetic: '', partsOfSpeech: [], definitions: [], translation: '', senseTranslation: '', plainTranslation: '', pos: '', fromContext: false, unavailable: false };
  if (isPassage(clean)) {
    // Its full stops are kept, because the translation depends on them.
    const plainTranslation = await translateTexts([tidy(term)], lang, { signal }).then(([t]) => tidy(t)).catch(() => null);
    signal?.throwIfAborted();
    return { term: clean, phonetic: '', partsOfSpeech: [], definitions: [], translation: '', senseTranslation: '', plainTranslation: plainTranslation || '', pos: '', fromContext: false, unavailable: plainTranslation === null, passage: true };
  }
  const context = tidy(sentence);
  // The sentence is part of the key only as a fingerprint, so it is not stored.
  const key = `${lang}|${clean}|${fingerprint(context)}`;
  const kept = await answers.get(key);
  if (kept) return kept;
  const fromWords = context ? guessPos(clean, context) : '';
  const { google, entries } = await loadSources(clean, lang, fromWords, signal);

  const senses = [...googleSenses(google), ...dictionarySenses(entries)];
  // The words before the term are only a hint: "a powerful way" looks like a noun after "a", but
  // no dictionary lists "powerful" as a noun. A guess that no sense agrees with is dropped.
  const guessed = fromWords && senses.length && !senses.some((s) => s.pos === fromWords) ? '' : fromWords;
  const ranked = rankSenses(senses, { term: clean, context, pos: guessed });
  const chosen = ranked[0] || null;
  const pos = guessed || chosen?.pos || '';

  let translation = '';
  let senseTranslation = '';
  let plainTranslation = '';
  if (lang && lang !== 'en') {
    const notTerm = (t) => (t.toLowerCase() === clean ? '' : t);
    translation = notTerm(pickSenseTranslation(clean, google, chosen, pos));
    plainTranslation = notTerm(tidy(google?.sentences?.find((s) => s.trans)?.trans));
    if (chosen) senseTranslation = await translateTexts([chosen.text], lang, { signal }).then(([t]) => tidy(t)).catch(() => '');
  }
  signal?.throwIfAborted();

  const result = {
    term: clean,
    phonetic: pickIpa(entries, null, { pos }),
    partsOfSpeech: [...new Set(ranked.map((s) => s.pos).filter(Boolean))],
    pos,
    definitions: ranked.slice(0, 5).map((s) => ({ pos: s.pos, text: s.text })),
    translation,
    senseTranslation,
    plainTranslation,
    fromContext: !!context,
    unavailable: !google && !entries,
  };
  // Only a real answer is kept, so a word looked up while offline is tried again later.
  if ((google || entries) && (lang === 'en' || !chosen || senseTranslation)) await answers.set(key, result);
  return result;
}
