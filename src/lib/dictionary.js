/*
 * Meaning suggestions for the save form.
 *
 * English definitions and parts of speech come from the free Dictionary API (dictionaryapi.dev).
 * Optional translations use Google's public translate endpoint, which is unofficial and may change.
 * The vocabulary card also uses Google's dictionary data from that endpoint, and Datamuse.
 * Suggestions are only hints. The user always decides what is saved.
 */

const DICTIONARY_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
const DATAMUSE_URL = 'https://api.datamuse.com/words';
const TIMEOUT_MS = 6000;

const cache = new Map();

/** The Free Dictionary API entries for a word, as the API returns them, or null. */
export async function fetchDictionaryEntries(term) {
  const res = await fetch(DICTIONARY_URL + encodeURIComponent(term), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) return null;
  const data = await res.json();
  return Array.isArray(data) ? data : null;
}

/**
 * Google's dictionary data for an English word: senses with examples and synonyms, the
 * translation, and the main translations per part of speech. Same unofficial endpoint as translations.
 */
export async function fetchGoogleDictionary(term, lang = 'en') {
  const params = new URLSearchParams({ client: 'gtx', sl: 'en', tl: lang || 'en', hl: 'en', dj: '1', q: term });
  for (const part of ['t', 'bd', 'md', 'ss', 'ex']) params.append('dt', part);
  const res = await fetch(`${TRANSLATE_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) return null;
  return res.json();
}

/** A Datamuse word query (https://www.datamuse.com/api/). Free, no key, and open to any origin. */
export async function fetchDatamuse(query) {
  const params = new URLSearchParams(query);
  const res = await fetch(`${DATAMUSE_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/* ---------- pronunciation (IPA) ---------- */

const ARPABET = {
  AA: 'ɑ', AE: 'æ', AH: 'ʌ', AO: 'ɔ', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', ER: 'ɝ', EY: 'eɪ', IH: 'ɪ', IY: 'i', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'u',
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ', P: 'p', R: 'r',
  S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ',
};

/*
 * Consonant groups that can open an English syllable, in ARPAbet ("S T R" in "extreme"). The stress
 * mark goes before the longest such group in front of the stressed vowel: ɪkˈstrim, not ɪkstˈrim.
 */
const ONSETS = new Set([
  'P R', 'P L', 'B R', 'B L', 'T R', 'D R', 'K R', 'K L', 'G R', 'G L', 'F R', 'F L', 'TH R', 'SH R',
  'S P', 'S T', 'S K', 'S M', 'S N', 'S L', 'S W', 'S F', 'K W', 'T W', 'D W', 'G W', 'TH W',
  'P Y', 'B Y', 'F Y', 'M Y', 'K Y', 'V Y', 'HH Y', 'G Y',
  'S P R', 'S P L', 'S T R', 'S K R', 'S K W', 'S K L', 'S P Y', 'S K Y',
]);
const isOnset = (bases) => (bases.length === 1 ? bases[0] !== 'NG' : ONSETS.has(bases.join(' ')));

/**
 * American IPA from Datamuse's ARPAbet ("B AA1 T AH0 L N EH0 K" becomes "ˈbɑtəlnɛk"), or '' if
 * unreadable. Words of one syllable get no stress mark, as in learner dictionaries.
 */
export function arpabetToIpa(pron) {
  const phones = [];
  for (const phone of String(pron || '').trim().split(/\s+/).filter(Boolean)) {
    const m = phone.match(/^([A-Z]+)([012])?$/);
    if (!m || !ARPABET[m[1]]) return '';
    phones.push({ base: m[1], stress: m[2] });
  }
  const vowels = phones.filter((p) => p.stress !== undefined).length;
  const out = [];
  for (const { base, stress } of phones) {
    const sound = stress === '0' && base === 'AH' ? 'ə' : stress === '0' && base === 'ER' ? 'ɚ' : ARPABET[base];
    if ((stress === '1' || stress === '2') && vowels > 1) {
      // The consonants since the last vowel; the longest group that can open a syllable goes after the mark.
      let first = out.length;
      while (first > 0 && !out[first - 1].vowel) first -= 1;
      const atStart = first === 0;
      let take = out.length - first;
      while (take > 0 && !atStart && !isOnset(out.slice(out.length - take).map((p) => p.base))) take -= 1;
      out.splice(out.length - take, 0, { sound: stress === '1' ? 'ˈ' : 'ˌ', vowel: false, base: '' });
    }
    out.push({ sound, vowel: stress !== undefined, base });
  }
  return out.map((p) => p.sound).join('');
}

/* The notation fixes shared by tidyIpa and repairIpa. */
const cleanNotation = (text) =>
  String(text ?? '')
    .trim()
    .replace(/^[/[\s]+|[/\]\s]+$/g, '')
    .replace(/[.\u0361\u035c\u0329\u032f\u0306]/g, '')
    .replace(/[()]/g, '')
    .replace(/ɹ/g, 'r')
    .replace(/ɨ/g, 'ɪ')
    .replace(/ʉ/g, 'u')
    .replace(/ɾ/g, 't')
    .replace(/ɫ/g, 'l')
    .replace(/ʔ/g, 't')
    .trim();

/**
 * Writes a dictionary pronunciation the way learner dictionaries do. The Free Dictionary API takes
 * its IPA from Wiktionary, which adds syllable dots, tie bars and narrow symbols (ɹ, ɨ, ɾ, ɫ). Only
 * the first of several pronunciations is kept, and sounds in brackets are written out.
 */
export function tidyIpa(text) {
  return cleanNotation(String(text ?? '').split(/,|;| ~ /)[0]);
}

/* The same groups as ONSETS, written in IPA, for checking pronunciations that are already saved. */
const IPA_CONSONANT = /^(tʃ|dʒ|[pbtdkɡgfvθðszʃʒhmnŋlrjw])/;
const IPA_ONSETS = new Set([
  'pr', 'pl', 'br', 'bl', 'tr', 'dr', 'kr', 'kl', 'ɡr', 'ɡl', 'gr', 'gl', 'fr', 'fl', 'θr', 'ʃr',
  'sp', 'st', 'sk', 'sm', 'sn', 'sl', 'sw', 'sf', 'kw', 'tw', 'dw', 'ɡw', 'gw', 'θw',
  'pj', 'bj', 'fj', 'mj', 'kj', 'vj', 'hj', 'ɡj', 'gj',
  'spr', 'spl', 'str', 'skr', 'skw', 'skl', 'spj', 'skj',
]);

/** Splits IPA into sounds: consonants (tʃ and dʒ count as one), stress marks, spaces and the rest. */
function ipaSounds(ipa) {
  const out = [];
  let rest = ipa;
  while (rest) {
    const consonant = rest.match(IPA_CONSONANT);
    const sound = consonant ? consonant[1] : rest[0];
    out.push({ sound, consonant: !!consonant });
    rest = rest.slice(sound.length);
  }
  return out;
}

/**
 * Corrects a pronunciation saved by an earlier version of LingoLens: the dictionary notation is
 * tidied, and a stress mark that splits the sounds starting a syllable is moved in front of them
 * ("rɪtˈrivəl" becomes "rɪˈtrivəl"). Correct pronunciations come back unchanged. Keeps the slashes.
 */
export function repairIpa(saved) {
  const text = String(saved ?? '').trim();
  const core = cleanNotation(text);
  if (!core) return text;
  const sounds = ipaSounds(core);
  for (let i = 0; i < sounds.length; i++) {
    if (sounds[i].sound !== 'ˈ' && sounds[i].sound !== 'ˌ') continue;
    let after = '';
    for (let j = i + 1; j < sounds.length && sounds[j].consonant; j++) after += sounds[j].sound;
    let first = i;
    while (first > 0 && sounds[first - 1].consonant) first -= 1;
    const atStart = first === 0 || sounds[first - 1].sound === ' ';
    let move = 0;
    for (let k = i - first; k > 0; k--) {
      // At the start of a word, all the consonants before the first vowel open the syllable.
      const wholeStart = atStart && k === i - first;
      if (wholeStart || IPA_ONSETS.has(sounds.slice(i - k, i).map((x) => x.sound).join('') + after)) {
        move = k;
        break;
      }
    }
    if (move) {
      const [mark] = sounds.splice(i, 1);
      sounds.splice(i - move, 0, mark);
    }
  }
  const fixed = sounds.map((x) => x.sound).join('');
  return fixed === core && core === text.replace(/^\/|\/$/g, '') ? text : `/${fixed}/`;
}

/** True for a pronunciation written in British English: əʊ in "go", ɒ in "hot", long vowels and so on. */
export function looksBritish(ipa) {
  return /əʊ|ɒ|ː|ɪə|eə|ʊə|ɐ|ɘ/.test(String(ipa || ''));
}

const looksAmerican = (ipa) => /oʊ|ɚ|ɝ|[ɑɔɛɪʊ]r|ær/.test(ipa) || !looksBritish(ipa);

/** True when the main stress is on the first syllable ("ˈprɛzənt" but not "prəˈzɛnt"). */
const firstStressed = (ipa) => !/ˈ/.test(ipa) || ipa.startsWith('ˈ');

const POS_OF_TYPE = { 'phrasal verb': 'verb' };

/**
 * The IPA from Free Dictionary API entries, or from a Datamuse word with md=r. Returned without
 * the slashes around it ("həˈloʊ"), or '' when neither source has one.
 *
 * pos is the word type ("noun", "verb", "phrasal verb"...) when it is known. Some words sound
 * different by type: the entries that have the most senses of that type are used ("lead" the verb
 * is /lid/), and when they list the same word with the stress in different places, nouns and
 * adjectives take the one stressed on the first syllable ("a ˈrecord", "to reˈcord").
 * American English is preferred: a pronunciation whose audio is marked -us, then one that is not
 * written in British English, then Datamuse (always American), and British only as a last resort.
 */
export function pickIpa(entries, datamuseWord, { pos = '' } = {}) {
  const type = POS_OF_TYPE[pos] || pos;
  const list = (entries || []).filter((entry) => entry && typeof entry === 'object');
  const senses = (entry) => (entry.meanings || []).filter((m) => m.partOfSpeech === type).reduce((n, m) => n + (m.definitions?.length || 1), 0);
  let chosen = list;
  if (type && list.some((entry) => senses(entry) > 0)) {
    const best = Math.max(...list.map(senses));
    chosen = list.filter((entry) => senses(entry) === best);
  }

  let candidates = [];
  for (const entry of chosen) {
    for (const p of [...(entry.phonetics || []), { text: entry.phonetic }]) {
      const text = tidyIpa(p?.text);
      if (text) candidates.push({ text, us: /-us\.mp3$/i.test(p.audio || ''), other: /-(uk|au|ca|ie|nz)\.mp3$/i.test(p.audio || '') });
    }
  }

  // The same word with the stress in different places: choose by type.
  let byType = false;
  if (['noun', 'adjective', 'verb'].includes(type) && candidates.some((c) => firstStressed(c.text)) && candidates.some((c) => !firstStressed(c.text))) {
    const wantFirst = type !== 'verb';
    candidates = candidates.filter((c) => firstStressed(c.text) === wantFirst);
    byType = true;
  }

  const american = candidates.find((c) => c.us) || candidates.find((c) => !c.other && looksAmerican(c.text));
  if (american) return american.text;
  const pron = (datamuseWord?.tags || []).find((t) => t.startsWith('pron:'));
  const fromDatamuse = pron && !byType ? arpabetToIpa(pron.slice(5)) : '';
  return fromDatamuse || candidates[0]?.text || '';
}

/** The saved words whose pronunciation repairIpa corrects: [{ key, ipa }]. */
export function ipaRepairs(entries) {
  const out = [];
  for (const entry of entries || []) {
    if (!entry?.key || !entry.ipa) continue;
    const ipa = repairIpa(entry.ipa);
    if (ipa !== entry.ipa) out.push({ key: entry.key, ipa });
  }
  return out;
}

const ipaCache = new Map();
/* A longer phrase would take too many requests, and is rarely saved as one entry. */
const MAX_PHRASE_WORDS = 8;

const tidyTerm = (term) => String(term ?? '').replace(/[‘’ʼ]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

/** The IPA of one dictionary headword (a word, or a phrase the sources list as a whole). */
async function lookupHeadwordIpa(clean, pos = '') {
  const key = `${clean}|${pos}`;
  if (ipaCache.has(key)) return ipaCache.get(key);
  const entries = await fetchDictionaryEntries(clean).catch(() => null);
  let ipa = pickIpa(entries, null, { pos });
  // Datamuse is asked when the dictionary has nothing, or only a British pronunciation.
  if (!ipa || looksBritish(ipa)) {
    const [word] = await fetchDatamuse({ sp: clean, md: 'r', max: '1' }).catch(() => []);
    if (word?.word?.toLowerCase() === clean) ipa = pickIpa(entries, word, { pos });
  }
  // Only answers are kept, so a word looked up while offline is tried again later.
  if (ipa) {
    if (ipaCache.size > 300) ipaCache.clear();
    ipaCache.set(key, ipa);
  }
  return ipa;
}

/**
 * The IPA of a word, phrasal verb, collocation or idiom, for saving with it. pos is its type when
 * known, for words that sound different by type (see pickIpa). A phrase the sources
 * know as a whole uses their IPA. Otherwise it is built from the IPA of each word, with a space
 * between words, as learner dictionaries write phrases ("give up" becomes "ɡɪv ʌp"). Returns ''
 * when any word is unknown, because a pronunciation with a gap would be misleading.
 */
export async function lookupIpa(term, { pos = '' } = {}) {
  const clean = tidyTerm(term);
  if (!clean) return '';
  const whole = await lookupHeadwordIpa(clean, pos);
  if (whole || !clean.includes(' ')) return whole;

  const words = clean
    .split(' ')
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
  if (words.length < 2 || words.length > MAX_PHRASE_WORDS) return '';
  const parts = await Promise.all(words.map(lookupHeadwordIpa));
  return parts.every(Boolean) ? parts.join(' ') : '';
}

async function fetchDictionary(term) {
  const data = await fetchDictionaryEntries(term);
  if (!data) return null;

  let phonetic = '';
  const partsOfSpeech = [];
  const definitions = [];
  for (const entry of data) {
    phonetic ||= entry.phonetic || entry.phonetics?.find((p) => p.text)?.text || '';
    for (const meaning of entry.meanings || []) {
      const pos = meaning.partOfSpeech || '';
      if (pos && !partsOfSpeech.includes(pos)) partsOfSpeech.push(pos);
      for (const def of (meaning.definitions || []).slice(0, 2)) {
        if (definitions.length < 5 && def.definition) definitions.push({ pos, text: def.definition });
      }
    }
  }
  return { phonetic, partsOfSpeech, definitions };
}

async function fetchTranslation(term, lang) {
  const params = new URLSearchParams({ client: 'gtx', sl: 'en', tl: lang, dt: 't', q: term });
  const res = await fetch(`${TRANSLATE_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) return '';
  const data = await res.json();
  return Array.isArray(data?.[0]) ? data[0].map((part) => part?.[0] || '').join('').trim() : '';
}

const MAX_LINES = 60;
const MAX_LINE_CHARS = 1000;

/**
 * Translates several lines in one request (one line per array item). Used for sentence
 * translation in the save form and as the fallback for translated subtitles.
 */
export async function translateTexts(texts, lang) {
  const lines = (Array.isArray(texts) ? texts : [texts])
    .slice(0, MAX_LINES)
    .map((t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LINE_CHARS));
  if (!lang || lang === 'en' || !lines.some(Boolean)) return lines.map(() => '');

  const params = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: lang, dt: 't', q: lines.join('\n') });
  const res = await fetch(`${TRANSLATE_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS * 2) });
  if (!res.ok) throw new Error(`Translation is not available right now (${res.status}). Please try again later.`);
  const data = await res.json();
  const joined = Array.isArray(data?.[0]) ? data[0].map((part) => part?.[0] || '').join('') : '';
  const out = joined.split('\n').map((line) => line.trim());
  if (out.length === lines.length) return out;

  // The service sometimes merges lines. Fall back to one request per line for short lists.
  if (lines.length <= 8) return Promise.all(lines.map((line) => (line ? fetchTranslation(line, lang).catch(() => '') : '')));
  return lines.map((_, i) => out[i] || '');
}

export async function lookupTerm(term, lang = 'en') {
  const clean = String(term ?? '').trim().toLowerCase();
  if (!clean) return { term: clean, phonetic: '', partsOfSpeech: [], definitions: [], translation: '' };

  const key = `${lang}|${clean}`;
  if (cache.has(key)) return cache.get(key);

  const [dict, translation] = await Promise.all([
    fetchDictionary(clean).catch(() => null),
    lang && lang !== 'en' ? fetchTranslation(clean, lang).catch(() => '') : Promise.resolve(''),
  ]);

  const result = {
    term: clean,
    phonetic: dict?.phonetic || '',
    partsOfSpeech: dict?.partsOfSpeech || [],
    definitions: dict?.definitions || [],
    translation: translation && translation.toLowerCase() !== clean ? translation : '',
  };
  if (cache.size > 300) cache.clear();
  cache.set(key, result);
  return result;
}
