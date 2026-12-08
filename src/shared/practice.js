/*
 * Review cards that ask the learner to produce the word, not only recognise it.
 *
 *   meaning  the classic flashcard: see the word, remember its meaning
 *   spell    see the meaning, type the word
 *   gap      see one of the learner's own example sentences with the word left out, type it
 *   listen   hear the word, type it
 *   hear     hear one of the learner's own example sentences, see it with the word left out, type the word
 *
 * New words are always shown as a classic flashcard first, because the learner has to see a word
 * before they can be asked to produce it. Pure functions only, so they run on the review page and
 * in Node tests.
 */
import './common.js';
import { buildVocabIndex, findKnownTerms } from './text-tools.js';
import { editDistance } from './speaking.js';
import { isNew } from './srs.js';

const { normalizeTerm } = globalThis.LV;

export const CARD_KINDS = Object.freeze(['meaning', 'spell', 'gap', 'listen', 'hear']);

/** The kinds that show an example with the word left out. */
export const usesGap = (kind) => kind === 'gap' || kind === 'hear';

/** The rating each result suggests. The learner still chooses, this one just gets the focus. */
export const SUGGESTED_RATING = Object.freeze({ right: 'good', form: 'hard', close: 'hard', wrong: 'again', skipped: 'again' });

/** Where the saved word sits in a piece of text, in any of its forms, or null. */
function findWord(text, entry) {
  const { phraseIndex } = buildVocabIndex([{ key: entry.key, type: entry.type }]);
  return findKnownTerms(String(text || ''), phraseIndex);
}

/** The example split around the word: { before, answer, after }, or null when the word is not in it. */
export function findGap(text, entry) {
  const match = findWord(text, entry)[0];
  if (!match) return null;
  return { before: text.slice(0, match.start), answer: text.slice(match.start, match.end), after: text.slice(match.end) };
}

/**
 * An example that contains the word, split around it, or null. The newest one comes first, and
 * `turn` moves on to the older ones, so a word with several examples does not always show the same sentence.
 */
export function gapExample(entry, turn = 0) {
  const gaps = (entry?.examplesText || []).slice().reverse().map((text) => findGap(text, entry)).filter(Boolean);
  return gaps.length ? gaps[Math.abs(Math.trunc(turn) || 0) % gaps.length] : null;
}

/** Which example a gap card shows this time: it changes with the review date and with each time the word is shown. */
export function gapTurn(entry, seed = 0) {
  return hash(`${entry?.key}|${entry?.due || ''}|gap`) + seed;
}

/** The meaning with the word itself hidden, so the question does not give the answer away. */
export function maskWord(text, entry) {
  const value = String(text || '');
  let out = '';
  let last = 0;
  for (const match of findWord(value, entry)) {
    out += `${value.slice(last, match.start)}___`;
    last = match.end;
  }
  return out + value.slice(last);
}

/** The kinds of card a word can have, given what was saved with it. */
export function availableKinds(entry, { canListen = true } = {}) {
  if (!entry || isNew(entry)) return ['meaning'];
  const kinds = ['meaning'];
  if (String(entry.meaning || '').trim()) kinds.push('spell');
  if (gapExample(entry)) kinds.push('gap');
  if (canListen) kinds.push('listen');
  // The word in running speech, which is harder to catch than the word alone.
  if (canListen && gapExample(entry)) kinds.push('hear');
  return kinds;
}

/** A small, stable hash, so the same card looks the same when it is drawn again. */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Picks the kind of card for a word. With mixed off, every card is a classic flashcard. The
 * choice changes with the word's next review date and with `seed` (how many times the word was
 * shown in this session), so a word answered with Again comes back as a different kind of card.
 */
export function pickKind(entry, { mixed = true, canListen = true, seed = 0 } = {}) {
  if (!mixed) return 'meaning';
  const kinds = availableKinds(entry, { canListen });
  return kinds[hash(`${entry.key}|${entry.due || ''}|${seed}`) % kinds.length];
}

const clean = (text) => normalizeTerm(String(text ?? '').normalize('NFKC').replace(/[‘’ʼ`]/g, "'"));

/** How many typing mistakes still count as close: none for short words, more for long ones. */
const allowedSlips = (length) => (length <= 3 ? 0 : length <= 7 ? 1 : 2);

/**
 * Checks a typed answer. `answer` is what the card asks for; `alsoRight` are other spellings that
 * count as right; `otherForms` are forms of the right word that are not what the card asks for
 * (the base word when the sentence has "ran"). Returns 'empty', 'right', 'form', 'close' or 'wrong'.
 */
export function checkAnswer(typed, answer, { alsoRight = [], otherForms = [] } = {}) {
  const got = clean(typed);
  if (!got) return 'empty';
  const goals = [answer, ...alsoRight].map(clean).filter(Boolean);
  if (goals.includes(got)) return 'right';
  if (otherForms.map(clean).includes(got)) return 'form';
  const slips = Math.min(...goals.map((goal) => editDistance(goal, got)));
  return goals.length && slips <= allowedSlips(Math.max(...goals.map((goal) => goal.length))) ? 'close' : 'wrong';
}

/** A hint that shows the first letter and the length of each word: "p _ _ _ _ _ _ _". */
export function letterHint(answer) {
  return String(answer || '')
    .trim()
    .split(/\s+/)
    .map((word) => [...word].map((ch, i) => (i === 0 || !/\p{L}/u.test(ch) ? ch : '_')).join(' '))
    .join('   ');
}
