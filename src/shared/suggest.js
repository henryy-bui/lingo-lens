/*
 * "Words worth learning": the harder words in a video or a PDF that the learner has not saved yet.
 *
 * Words are found with the CEFR word list (levels.js) and grouped by the word they are a form of,
 * so "decisions" and "decided" count as one word. The words used most often come first, then the
 * harder ones. Each word keeps the first sentence it appears in, which becomes its example when it
 * is saved. Pure functions only, so the reader, the YouTube and Udemy panels and Node tests share them.
 */
import './common.js';
import './cefr-data.js';
import './levels.js';

const { LEVELS, baseWord, levelMarks } = globalThis.LVLevels;

/** The level from which words are suggested: the level marks setting when it is on, or else B2. */
export function suggestFrom(levelMarksSetting) {
  return LEVELS.includes(levelMarksSetting) && levelMarksSetting >= 'B1' ? levelMarksSetting : 'B2';
}

/**
 * lines: [{ text, at }], where `at` is a time in seconds or a page number.
 * isSaved(word): true when the word, or the word it is a form of, is already saved.
 * exampleOf(text, start, end): the sentence to keep for the word; the whole line by default.
 * Returns [{ word, form, level, count, example, at, places }], where places are all its uses: [{ at, start, end }].
 */
export function wordsToLearn(lines, { from = 'B2', isSaved = () => false, exampleOf = (text) => text, limit = 60 } = {}) {
  const groups = new Map();
  let order = 0;
  for (const line of lines || []) {
    const text = String(line?.text || '');
    if (!text) continue;
    for (const mark of levelMarks(text, from)) {
      const form = text.slice(mark.start, mark.end);
      const word = baseWord(form);
      if (!word || word.length < 3) continue;
      let group = groups.get(word);
      if (group === undefined) {
        group = isSaved(word) || isSaved(form) ? null : { word, form, level: mark.level, count: 0, example: '', at: line.at, order: order++, text, start: mark.start, end: mark.end, places: [] };
        groups.set(word, group);
      }
      if (!group) continue;
      group.count += 1;
      group.places.push({ at: line.at, start: mark.start, end: mark.end });
    }
  }
  return [...groups.values()]
    .filter(Boolean)
    .sort((a, b) => b.count - a.count || LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level) || a.order - b.order)
    .slice(0, limit)
    .map(({ word, form, level, count, at, text, start, end, places }) => ({ word, form, level, count, at, places, example: String(exampleOf(text, start, end) || text).replace(/\s+/g, ' ').trim() }));
}

const SIMPLE_POS = new Set(['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection']);

/**
 * The entry to save for a suggested word, from a LOOKUP result (lookupInContext): the meaning the
 * save form would have chosen first (in the learner's language when one is set), and its type.
 */
export function entryFromLookup({ word, example = '', source = '' }, data) {
  const best = data?.definitions?.[0];
  // The guess from the sentence wins, unless the dictionary has no sense of that kind for the word.
  const known = data?.partsOfSpeech || [];
  const pos = data?.pos && (!known.length || known.includes(data.pos)) ? data.pos : best?.pos || '';
  return {
    word,
    meaning: data?.senseTranslation || data?.translation || best?.text || '',
    type: !word.includes(' ') && SIMPLE_POS.has(pos) ? pos : '',
    example,
    source,
    ipa: '',
  };
}
