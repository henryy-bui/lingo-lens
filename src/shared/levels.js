/*
 * CEFR levels (A1 to C2) of English words, so LingoLens can mark the harder words a learner meets.
 *
 * Uses the bundled word list (cefr-data.js) and the word forms from common.js, so "running" has the
 * level of "run" and "companies" the level of "company". A plain script that sets globalThis.LVLevels,
 * so content scripts can load it after common.js and cefr-data.js, and modules can import it.
 */
(function (root) {
  'use strict';

  if (root.LVLevels) return;

  const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const TYPES = { n: 'noun', v: 'verb', adj: 'adjective' };
  const WORD_RE = /[\p{L}]+(?:['’\-][\p{L}]+)*/gu;

  let index = null; // word or word form -> rank (0 for A1 ... 5 for C2)
  let bases = null; // word or word form -> the listed word it belongs to ("decisions" -> "decision")

  function build() {
    index = new Map();
    bases = new Map();
    const list = String(root.LV_CEFR_LIST || '');
    const items = list ? list.split('|') : [];
    const lower = (word, rank, base = word) => {
      const old = index.get(word);
      if (old === undefined || rank < old) {
        index.set(word, rank);
        bases.set(word, base);
      }
    };
    const forms = [];
    for (const item of items) {
      const [word, pos, level] = item.split(':');
      const rank = LEVELS.indexOf(level);
      if (rank < 0 || !word || word.includes(' ')) continue;
      lower(word, rank);
      if (TYPES[pos]) forms.push([word, TYPES[pos], rank]);
    }
    // A form takes the easier of its own level and its base word's level. "trying" is listed as a C2
    // adjective (a trying day), but it is nearly always a form of "try" (A1), which learners know.
    const termForms = root.LV?.termForms;
    if (termForms) {
      for (const [word, type, rank] of forms) {
        for (const form of termForms(word, type)) lower(form, rank, word);
      }
    }
  }

  /** The CEFR level of a word or any of its forms, or '' when it is not in the list. */
  function levelOf(word) {
    if (!index) build();
    const key = String(word ?? '').toLowerCase().replace(/’/g, "'");
    let rank = index.get(key);
    if (rank === undefined && key.endsWith("'s")) rank = index.get(key.slice(0, -2));
    return rank === undefined ? '' : LEVELS[rank];
  }

  /** The listed word a word or word form belongs to ("ran" gives "run"), or the word itself in lower case. */
  function baseWord(word) {
    if (!index) build();
    const key = String(word ?? '').toLowerCase().replace(/’/g, "'");
    return bases.get(key) || (key.endsWith("'s") && bases.get(key.slice(0, -2))) || key;
  }

  /** True for a word that starts with a capital letter in the middle of a sentence (a name, most likely). */
  function looksLikeName(text, start, word) {
    if (word[0] === word[0].toLowerCase()) return false;
    const before = text.slice(0, start).trimEnd();
    return before.length > 0 && !/[.!?:"“‘(\[-]$/.test(before);
  }

  /**
   * The words in a text at the level from or harder ("B2" marks B2, C1 and C2 words).
   * Returns [{ start, end, level }]. Names in the middle of a sentence are skipped.
   */
  function levelMarks(text, from) {
    const min = LEVELS.indexOf(from);
    if (min < 0) return [];
    const value = String(text ?? '');
    const out = [];
    for (const match of value.matchAll(WORD_RE)) {
      const word = match[0];
      if (word.length < 3 || looksLikeName(value, match.index, word)) continue;
      const level = levelOf(word);
      if (level && LEVELS.indexOf(level) >= min) out.push({ start: match.index, end: match.index + word.length, level });
    }
    return out;
  }

  /** "C1 word" style label, with a plain description for the tooltip. */
  const LEVEL_NAMES = { A1: 'beginner', A2: 'elementary', B1: 'intermediate', B2: 'upper intermediate', C1: 'advanced', C2: 'proficient' };
  const describeLevel = (level) => (LEVELS.includes(level) ? `${level} word (${LEVEL_NAMES[level]})` : '');

  root.LVLevels = Object.freeze({ LEVELS: Object.freeze(LEVELS.slice()), levelOf, baseWord, levelMarks, describeLevel });
})(globalThis);
