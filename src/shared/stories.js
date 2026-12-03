/*
 * Bilingual stories: short reading texts that Claude writes around the learner's saved words, with
 * each English sentence next to its translation (pure functions, no browser APIs).
 *
 * A story is kept on this computer in a small library (chrome.storage.local 'stories'), newest first:
 *   { id, created, lang, kind, level, length, topic, model, lastRead,
 *     title: { en, tr },
 *     paragraphs: [{ speaker, sentences: [{ en, tr }] }],
 *     words: [saved keys asked for], newWords: [{ word, type, meaning }] }
 * tr is the translation into the learner's language (lang), Vietnamese for most learners.
 */
import './common.js';
import { findKnownTerms } from './text-tools.js';
import { hash, priority } from './sentence-practice.js';
import { isKnown } from './srs.js';

const { buildTermIndex, normalizeTerm, WORD_TYPES } = globalThis.LV;

export const STORY_KINDS = Object.freeze([
  { id: 'story', label: 'Short story' },
  { id: 'conversation', label: 'Conversation' },
  { id: 'history', label: 'Story from history' },
]);
export const STORY_LEVELS = Object.freeze(['A2', 'B1', 'B2', 'C1']);
export const STORY_LENGTHS = Object.freeze([
  { id: 'short', label: 'Short', about: 150, words: '120 to 160' },
  { id: 'medium', label: 'Medium', about: 300, words: '250 to 320' },
  { id: 'long', label: 'Long', about: 500, words: '450 to 550' },
]);
export const WORDS_PER_STORY = 8;
export const MAX_WORDS_PER_STORY = 12;
export const LIBRARY_LIMIT = 60;
const RECENT_STORIES = 5;

const clean = (text, limit) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
export const kindLabel = (id) => STORY_KINDS.find((k) => k.id === id)?.label || STORY_KINDS[0].label;
export const lengthOf = (id) => STORY_LENGTHS.find((l) => l.id === id) || STORY_LENGTHS[1];

/** The saved words of the last few stories, which wait so the next stories bring others. */
export function recentWords(stories, count = RECENT_STORIES) {
  return new Set((stories || []).slice(0, count).flatMap((story) => story.words || []));
}

/**
 * The saved words for a new story: words that need practice most (learning, due soon, missed in
 * Sentence practice), not marked as known, and not in the last few stories. seed varies the choice.
 */
export function pickStoryWords(entries, { stats = {}, today, recent = new Set(), count = WORDS_PER_STORY, seed = 0, exclude = new Set() } = {}) {
  return (entries || [])
    .filter((entry) => entry?.key && !isKnown(entry) && !exclude.has(entry.key))
    .map((entry) => ({ key: entry.key, rank: priority(entry, stats[entry.key], today) - (recent.has(entry.key) ? 3 : 0) + (hash(`${entry.key}|${seed}`) % 1000) / 500 }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, count)
    .map((pick) => pick.key);
}

/** Claude's answer, checked and tidied into the parts of a story. Throws when nothing usable is left. */
export function normalizeStory(raw) {
  const paragraphs = (Array.isArray(raw?.paragraphs) ? raw.paragraphs : [])
    .slice(0, 60)
    .map((p) => ({
      speaker: clean(p?.speaker, 40),
      sentences: (Array.isArray(p?.sentences) ? p.sentences : [])
        .slice(0, 40)
        .map((s) => ({ en: clean(s?.en, 600), tr: clean(s?.translation ?? s?.tr, 800) }))
        .filter((s) => s.en),
    }))
    .filter((p) => p.sentences.length);
  if (!paragraphs.length) throw Object.assign(new Error('Claude did not write a story this time. Please try again.'), { code: 'AI_FORMAT' });
  const seen = new Set();
  const newWords = (Array.isArray(raw?.new_words ?? raw?.newWords) ? raw.new_words ?? raw.newWords : [])
    .map((w) => ({ word: clean(w?.word, 60), type: WORD_TYPES.includes(w?.type) ? w.type : '', meaning: clean(w?.meaning, 160) }))
    .filter((w) => {
      const key = normalizeTerm(w.word);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 6);
  const firstLine = paragraphs[0].sentences[0];
  return {
    title: { en: clean(raw?.title_en, 120) || clean(firstLine.en, 60), tr: clean(raw?.title_translation, 160) },
    paragraphs,
    newWords,
  };
}

/** A new story for the library, from the request and Claude's tidied answer. */
export function makeStory(request, written, { now = new Date(), model = '' } = {}) {
  return {
    id: `s${now.getTime().toString(36)}${(hash(written.title.en) % 1296).toString(36)}`,
    created: now.toISOString(),
    lang: request.lang,
    kind: request.kind,
    level: request.level,
    length: request.length,
    topic: clean(request.topic, 160),
    model,
    lastRead: null,
    words: (request.words || []).map((w) => w.key),
    ...written,
  };
}

export const addStory = (stories, story, limit = LIBRARY_LIMIT) => [story, ...(stories || []).filter((s) => s.id !== story.id)].slice(0, limit);
export const removeStory = (stories, id) => (stories || []).filter((s) => s.id !== id);
export const markRead = (stories, id, now = new Date()) => (stories || []).map((s) => (s.id === id ? { ...s, lastRead: now.toISOString() } : s));

export const storySentences = (story) => (story?.paragraphs || []).flatMap((p) => p.sentences);
export const englishText = (story) => storySentences(story).map((s) => s.en).join(' ');
export const wordCount = (story) => englishText(story).split(/\s+/).filter(Boolean).length;

/** Which of the saved words asked for appear in the English text, in any form: { used, missing }. */
export function wordsInStory(story, entries) {
  const wanted = (entries || []).filter((entry) => (story.words || []).includes(entry.key));
  const { phraseIndex } = buildTermIndex(wanted.map(({ key, word, type }) => ({ key, word, type })));
  const found = new Set(findKnownTerms(englishText(story), phraseIndex).map((hit) => hit.key));
  return { used: (story.words || []).filter((key) => found.has(key)), missing: (story.words || []).filter((key) => !found.has(key)) };
}

/**
 * One English sentence split into plain text, saved words (key) and the story's new words (fresh),
 * for showing: [{ text, key?, fresh? }]. savedIndex is the vocabulary store's phraseIndex.
 */
export function sentenceParts(text, savedIndex, newIndex) {
  const saved = savedIndex ? findKnownTerms(text, savedIndex).map((hit) => ({ ...hit, fresh: false })) : [];
  const fresh = newIndex ? findKnownTerms(text, newIndex).map((hit) => ({ ...hit, fresh: true })) : [];
  const hits = [...saved, ...fresh].sort((a, b) => a.start - b.start || Number(a.fresh) - Number(b.fresh));
  const parts = [];
  let at = 0;
  for (const hit of hits) {
    if (hit.start < at) continue; // overlaps a word already marked (saved words win)
    if (hit.start > at) parts.push({ text: text.slice(at, hit.start) });
    parts.push({ text: text.slice(hit.start, hit.end), key: hit.key, fresh: hit.fresh });
    at = hit.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** A word index for the story's new words that are not saved yet. */
export function newWordIndex(story, isSaved = () => false) {
  const words = (story?.newWords || []).filter((w) => !isSaved(w.word)).map((w) => ({ key: normalizeTerm(w.word), word: w.word, type: w.type }));
  return buildTermIndex(words).phraseIndex;
}
