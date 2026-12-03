/*
 * Sentence practice: translation exercises built from the learner's own saved examples
 * (pure functions, no browser APIs).
 *
 *   to-mine     an English sentence with a saved word marked; the learner translates it into
 *               their own language (comprehension)
 *   to-english  the same sentence in the learner's language, with the saved word to use; the
 *               learner writes it in English (production)
 *
 * Each exercise is one sentence, or two when the sentence with the word is very short, taken from
 * an example the learner saved with the word. A sentence that holds other saved words practises
 * them too. The sentence in the learner's language is a machine translation, added by the page.
 *
 * Sources: itemsFromExamples is the only source today. Another source (for example short stories
 * written by an AI model, behind a setting that is off by default) only has to return items of the
 * same shape: { id, text, target: { key, start, end }, others: [{ key, start, end }], source }.
 *
 * Practice results never change the review schedule. They are kept apart (see recordResult) and
 * only decide which words come up in the next rounds.
 */
import './common.js';
import { findKnownTerms, shortenExample } from './text-tools.js';
import { compareLine } from './line-practice.js';
import { addDays, isKnown, isNew } from './srs.js';

const { buildTermIndex } = globalThis.LV;

export const ROUND_SIZE = 10;
export const DIRECTIONS = Object.freeze(['both', 'to-mine', 'to-english']);
export const RATINGS = Object.freeze(['missed', 'partly', 'right']);

const MIN_WORDS = 4;
const SHORT_SENTENCE = 6; // a sentence this short gets its neighbour, so there is enough to translate
const MAX_WORDS = 32;
const MAX_STATS = 3000;

const countWords = (text) => String(text).split(/\s+/).filter(Boolean).length;

/** A small, stable hash, used for ids and to vary the order of a round. */
export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const LANGUAGES = { vi: 'Vietnamese', ja: 'Japanese', ko: 'Korean', 'zh-CN': 'Chinese', th: 'Thai', id: 'Indonesian', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese' };

/** The name of the learner's language, as the popup shows it. */
export function languageName(code) {
  if (LANGUAGES[code]) return LANGUAGES[code];
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code;
  } catch {
    return String(code || '');
  }
}

/* "Mr. Smith", "e.g. this" and "U.S. law" do not end a sentence. */
const ABBREVIATION = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|No|Fig|e\.g|i\.e|U\.S|U\.K|[A-Z])\.$/;

/** The sentences of a text, as { start, end } spans. */
export function splitSentences(text) {
  const source = String(text ?? '');
  const spans = [];
  let from = 0;
  for (const match of source.matchAll(/[.!?…]+["'”’)\]]*(?=\s+["'“‘(\[]?[\p{Lu}\d])/gu)) {
    const end = match.index + match[0].length;
    if (ABBREVIATION.test(source.slice(Math.max(0, end - 12), end))) continue;
    spans.push({ start: from, end });
    from = end;
  }
  spans.push({ start: from, end: source.length });
  return spans
    .map(({ start, end }) => {
      while (start < end && /\s/.test(source[start])) start++;
      while (end > start && /\s/.test(source[end - 1])) end--;
      return { start, end };
    })
    .filter(({ start, end }) => end > start);
}

/** Where the saved word sits in a text, in any of its forms, or null. */
export function findTarget(text, entry) {
  const { phraseIndex } = buildTermIndex([{ key: entry.key, word: entry.word, type: entry.type }]);
  return findKnownTerms(String(text || ''), phraseIndex)[0] || null;
}

/**
 * The sentence to practise from one saved example: the sentence that holds the word, with its
 * neighbour when it is very short, or the part around the word when it is very long. Null when
 * the example has no usable sentence with the word (too short, or cut off by the sheet cache).
 */
export function sentenceFromExample(example, entry) {
  let text = String(example || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  let spans = splitSentences(text);
  // The cached copy of a long example ends with "…": its last sentence is incomplete.
  if (text.endsWith('…')) {
    spans = spans.slice(0, -1);
    if (!spans.length) return null;
  }
  const hit = findTarget(text, entry);
  if (!hit) return null;
  const at = spans.findIndex((span) => hit.start >= span.start && hit.end <= span.end);
  if (at < 0) return null;

  let first = at;
  let last = at;
  const words = () => countWords(text.slice(spans[first].start, spans[last].end));
  if (words() < SHORT_SENTENCE) {
    if (last + 1 < spans.length && countWords(text.slice(spans[first].start, spans[last + 1].end)) <= MAX_WORDS) last += 1;
    else if (first > 0 && countWords(text.slice(spans[first - 1].start, spans[last].end)) <= MAX_WORDS) first -= 1;
  }
  const from = spans[first].start;
  let piece = text.slice(from, spans[last].end);
  if (countWords(piece) > MAX_WORDS) piece = shortenExample(piece, hit.start - from, hit.end - from, MAX_WORDS - 4);
  piece = piece.trim();
  if (countWords(piece) < MIN_WORDS || !findTarget(piece, entry)) return null;
  return piece;
}

/** How much a word needs practice now. Higher comes first. */
export function priority(entry, stat, today) {
  let p = 0;
  if (stat?.lastRating === 'missed') p += 4;
  else if (stat?.lastRating === 'partly') p += 2;
  if (entry.status === 'learning') {
    p += 2;
    if (entry.due && entry.due <= addDays(today, 2)) p += 1;
  } else if (isNew(entry)) {
    p += 1.5;
  }
  p -= Math.min(3, (stat?.right || 0) * 0.5); // practised well many times already
  if (stat?.last === today) p -= 6; // practised today: others first
  return p;
}

/**
 * Exercises from the learner's saved examples, one per word, for the words that need practice
 * most. A sentence is used once per round, and a word already in an earlier sentence of the round
 * gets no sentence of its own. phraseIndex finds every saved word (from the vocabulary store).
 */
export function itemsFromExamples(entries, { phraseIndex, stats = {}, today, size = ROUND_SIZE, seed = 0 }) {
  const ranked = (entries || [])
    .filter((entry) => entry && !isKnown(entry) && entry.examplesText?.length)
    .map((entry) => ({ entry, rank: priority(entry, stats[entry.key], today) + (hash(`${entry.key}|${seed}`) % 1000) / 1000 }))
    .sort((a, b) => b.rank - a.rank);

  const items = [];
  const usedText = new Set();
  const covered = new Set();
  for (const { entry } of ranked) {
    if (items.length >= size) break;
    if (covered.has(entry.key)) continue;
    // Newest example first, moving on by one each time the word was practised, so rounds vary.
    const examples = entry.examplesText.map((text, i) => ({ text, source: entry.sources?.length === entry.examplesText.length ? entry.sources[i] : '' })).reverse();
    const turn = (stats[entry.key]?.seen || 0) % examples.length;
    for (let k = 0; k < examples.length; k++) {
      const example = examples[(turn + k) % examples.length];
      const text = sentenceFromExample(example.text, entry);
      if (!text || usedText.has(text.toLowerCase())) continue;
      const target = findTarget(text, entry);
      const others = findKnownTerms(text, phraseIndex).filter((hit) => hit.key !== entry.key && !(hit.start < target.end && hit.end > target.start));
      usedText.add(text.toLowerCase());
      covered.add(entry.key);
      for (const other of others) covered.add(other.key);
      items.push({ id: `${entry.key}|${hash(text)}`, text, target: { key: entry.key, start: target.start, end: target.end }, others, source: example.source || '' });
      break;
    }
  }
  return items;
}

/** A round of exercises: the items with the direction of each. 'both' alternates, starting with translating into the learner's language. */
export function buildRound(entries, { direction = 'both', ...options }) {
  return itemsFromExamples(entries, options).map((item, i) => ({ ...item, direction: direction === 'both' ? (i % 2 ? 'to-english' : 'to-mine') : direction }));
}

/** The text split into plain parts and marked saved words, for showing: [{ text, key?, target? }]. */
export function markedParts(item) {
  const hits = [{ ...item.target, target: true }, ...(item.others || [])].sort((a, b) => a.start - b.start);
  const parts = [];
  let at = 0;
  for (const hit of hits) {
    if (hit.start < at) continue;
    if (hit.start > at) parts.push({ text: item.text.slice(at, hit.start) });
    parts.push({ text: item.text.slice(hit.start, hit.end), key: hit.key, target: !!hit.target });
    at = hit.end;
  }
  if (at < item.text.length) parts.push({ text: item.text.slice(at) });
  return parts;
}

const plainWords = (text) =>
  ` ${String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;

/** The meanings saved in the Meaning cell: "từ bỏ; bỏ cuộc (thói quen)" gives "từ bỏ" and "bỏ cuộc". */
export function splitMeanings(meaning) {
  return String(meaning ?? '')
    .split(/[,;/|\n]+/)
    .map((part) => plainWords(part.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')).trim())
    .filter((part) => part.length >= 2);
}

/** True when a translation uses one of the meanings the learner saved for the word. */
export function usesMeaning(answer, meaning) {
  const text = plainWords(answer);
  return splitMeanings(meaning).some((part) => text.includes(` ${part} `));
}

/**
 * Checks an English answer to a to-english exercise. The word must be there in some form, and the
 * sentence is compared word by word with the original, which is one good answer among many.
 * Returns { used, result, suggested }.
 */
export function checkEnglish(answer, item, entry) {
  const text = String(answer ?? '').trim();
  const used = !!text && !!findTarget(text, entry);
  const result = compareLine(item.text, text);
  let suggested = 'missed';
  if (used && result.score >= 0.75) suggested = 'right';
  else if (used || result.score >= 0.6) suggested = 'partly';
  return { used, result, suggested };
}

/** The rating to suggest for a translation into the learner's language, which only the learner can judge. */
export function suggestForTranslation(answer, meaning) {
  if (!String(answer ?? '').trim()) return 'missed';
  return usesMeaning(answer, meaning) ? 'right' : 'partly';
}

/** Notes how a word went. Only the newest few thousand words are kept. */
export function recordResult(stats, key, rating, today) {
  const before = stats?.[key] || {};
  const next = { ...(stats || {}) };
  next[key] = { seen: (before.seen || 0) + 1, right: (before.right || 0) + (rating === 'right' ? 1 : 0), last: today, lastRating: rating };
  const keys = Object.keys(next);
  if (keys.length > MAX_STATS) {
    keys.sort((a, b) => String(next[a].last).localeCompare(String(next[b].last)));
    for (const old of keys.slice(0, keys.length - MAX_STATS)) delete next[old];
  }
  return next;
}
