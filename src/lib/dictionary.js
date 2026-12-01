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
