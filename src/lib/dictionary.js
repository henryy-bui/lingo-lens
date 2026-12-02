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

/**
 * The IPA from Free Dictionary API entries, or from a Datamuse word with md=r when the dictionary
 * has none. Returned without the slashes around it ("həˈləʊ"), or '' when neither source has one.
 */
export function pickIpa(entries, datamuseWord) {
  for (const entry of entries || []) {
    const text = entry.phonetic || entry.phonetics?.find((p) => p.text)?.text;
    if (text) return text.trim().replace(/^[/[]+|[/\]]+$/g, '').trim();
  }
  const pron = (datamuseWord?.tags || []).find((t) => t.startsWith('pron:'));
  return pron ? arpabetToIpa(pron.slice(5)) : '';
}

const ipaCache = new Map();
/* A longer phrase would take too many requests, and is rarely saved as one entry. */
const MAX_PHRASE_WORDS = 8;

const tidyTerm = (term) => String(term ?? '').replace(/[‘’ʼ]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

/** The IPA of one dictionary headword (a word, or a phrase the sources list as a whole). */
async function lookupHeadwordIpa(clean) {
  if (ipaCache.has(clean)) return ipaCache.get(clean);
  const entries = await fetchDictionaryEntries(clean).catch(() => null);
  let ipa = pickIpa(entries);
  if (!ipa) {
    const [word] = await fetchDatamuse({ sp: clean, md: 'r', max: '1' }).catch(() => []);
    ipa = word?.word?.toLowerCase() === clean ? pickIpa(null, word) : '';
  }
  // Only answers are kept, so a word looked up while offline is tried again later.
  if (ipa) {
    if (ipaCache.size > 300) ipaCache.clear();
    ipaCache.set(clean, ipa);
  }
  return ipa;
}

/**
 * The IPA of a word, phrasal verb, collocation or idiom, for saving with it. A phrase the sources
 * know as a whole uses their IPA. Otherwise it is built from the IPA of each word, with a space
 * between words, as learner dictionaries write phrases ("give up" becomes "ɡɪv ʌp"). Returns ''
 * when any word is unknown, because a pronunciation with a gap would be misleading.
 */
export async function lookupIpa(term) {
  const clean = tidyTerm(term);
  if (!clean) return '';
  const whole = await lookupHeadwordIpa(clean);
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
