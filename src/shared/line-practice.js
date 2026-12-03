/*
 * Dictation and shadowing with subtitle lines (pure functions, no browser APIs).
 *
 * The learner types what they hear (dictation), or says the line aloud and the browser's speech
 * recognition writes down what it heard (shadowing). Either way the attempt is lined up with the
 * subtitle word by word, so each word of the line comes back as right, close (a small slip),
 * wrong (another word in its place) or missed. Case and punctuation never count.
 *
 * Shared by the practice panel on YouTube and Udemy, and by Node tests.
 */
import './common.js';
import { editDistance } from './speaking.js';

const { cleanToken } = globalThis.LV;

/* Number words and the digits speech recognition often writes instead, so "ten" and "10" match. */
const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
];
const TENS = { thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90', hundred: '100' };
const SAME_WORD = new Map([
  ...NUMBER_WORDS.map((word, n) => [word, String(n)]),
  ...Object.entries(TENS),
  ['okay', 'ok'],
]);

/** The form two words are compared in: lower case, plain apostrophes, number words as digits. */
export function compareForm(word) {
  const norm = cleanToken(String(word ?? '').normalize('NFKC')).toLowerCase();
  return SAME_WORD.get(norm) || norm;
}

/* Sound notes and speaker marks in subtitles: [Music], (laughs), ♪, >> and a leading "- ". */
const NOT_SPOKEN = /\[[^\]]*\]|\([^)]*\)|[♪♫]+|>>+/g;

/**
 * The words of a line to practise. Each unit is { text, sep, key }: text is what is shown, sep is
 * what joins it to the next unit (a space, or a hyphen inside "well-known", which is checked as
 * two words because speech recognition writes "well known"), and key is the compared form.
 */
export function practiceUnits(line) {
  const units = [];
  const tokens = String(line ?? '').replace(NOT_SPOKEN, ' ').replace(/^\s*-\s+/, '').split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    const parts = token.split(/(?<=\p{L})-(?=\p{L})/u);
    parts.forEach((part, i) => {
      const key = compareForm(part);
      if (key) units.push({ text: part, sep: i < parts.length - 1 ? '-' : ' ', key });
      else if (units.length && i === parts.length - 1) units[units.length - 1].text += part; // a lone mark such as "!"
    });
  }
  if (units.length) units[units.length - 1].sep = '';
  return units;
}

/** True when a line has at least one word to practise ("[Music]" has none). */
export const hasWords = (line) => practiceUnits(line).length > 0;

/** How many typing mistakes still count as close: none for short words, more for long ones. */
const allowedSlips = (length) => (length <= 3 ? 0 : length <= 7 ? 1 : 2);

function isClose(a, b) {
  if (!/\p{L}/u.test(a) || !/\p{L}/u.test(b)) return false;
  return editDistance(a, b) <= allowedSlips(Math.max(a.length, b.length));
}

const COST = { right: 0, close: 0.4, wrong: 1, gap: 1 };

/**
 * Lines up an attempt with the line, word by word.
 * Returns {
 *   words:   [{ text, sep, status: 'right' | 'close' | 'wrong' | 'missed', got }]  one per word of the line
 *   extra:   words in the attempt that are not in the line
 *   right, close, wrong, missed, total   counts
 *   score:   0 to 1, where a close word counts half and an extra word costs half a word
 * }
 */
export function compareLine(line, attempt) {
  const target = practiceUnits(line);
  const tried = String(attempt ?? '')
    .split(/\s+/)
    .flatMap((token) => token.split(/(?<=\p{L})-(?=\p{L})/u))
    .map((text) => ({ text: cleanToken(text), key: compareForm(text) }))
    .filter((unit) => unit.key);
  const n = target.length;
  const m = tried.length;

  const pair = (i, j) => (target[i].key === tried[j].key ? 'right' : isClose(target[i].key, tried[j].key) ? 'close' : 'wrong');
  // Compound words written apart or together count as right: "seashore" and "sea shore".
  const splitRight = (i, j) => j >= 2 && target[i - 1].key === tried[j - 2].key + tried[j - 1].key;
  const joinedRight = (i, j) => i >= 2 && tried[j - 1].key === target[i - 2].key + target[i - 1].key;
  // cost[i][j]: the cheapest way to line up the first i words of the line with the first j typed words.
  const cost = Array.from({ length: n + 1 }, (_, i) => Float64Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let best = Math.min(cost[i - 1][j - 1] + COST[pair(i - 1, j - 1)], cost[i - 1][j] + COST.gap, cost[i][j - 1] + COST.gap);
      if (splitRight(i, j)) best = Math.min(best, cost[i - 1][j - 2]);
      if (joinedRight(i, j)) best = Math.min(best, cost[i - 2][j - 1]);
      cost[i][j] = best;
    }
  }

  const words = new Array(n);
  const extra = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const kind = pair(i - 1, j - 1);
      if (cost[i][j] === cost[i - 1][j - 1] + COST[kind]) {
        words[i - 1] = { ...target[i - 1], status: kind, got: kind === 'right' ? '' : tried[j - 1].text };
        i -= 1;
        j -= 1;
        continue;
      }
      if (splitRight(i, j) && cost[i][j] === cost[i - 1][j - 2]) {
        words[i - 1] = { ...target[i - 1], status: 'right', got: '' };
        i -= 1;
        j -= 2;
        continue;
      }
      if (joinedRight(i, j) && cost[i][j] === cost[i - 2][j - 1]) {
        words[i - 1] = { ...target[i - 1], status: 'right', got: '' };
        words[i - 2] = { ...target[i - 2], status: 'right', got: '' };
        i -= 2;
        j -= 1;
        continue;
      }
    }
    if (i > 0 && (j === 0 || cost[i][j] === cost[i - 1][j] + COST.gap)) {
      words[i - 1] = { ...target[i - 1], status: 'missed', got: '' };
      i -= 1;
    } else {
      extra.unshift(tried[j - 1].text);
      j -= 1;
    }
  }

  const count = (status) => words.filter((word) => word.status === status).length;
  const result = { words, extra, right: count('right'), close: count('close'), wrong: count('wrong'), missed: count('missed'), total: n };
  result.score = n ? Math.max(0, (result.right + result.close / 2) / (n + extra.length / 2)) : 0;
  return result;
}

/** The verdict shown above the words: 'perfect', 'great', 'good' or 'retry'. */
export function verdictFor(result) {
  if (!result?.total) return 'retry';
  if (result.right === result.total && !result.extra.length) return 'perfect';
  if (result.score >= 0.85) return 'great';
  if (result.score >= 0.6) return 'good';
  return 'retry';
}

export const VERDICT_TEXT = Object.freeze({
  perfect: 'Perfect. You got every word.',
  great: 'Very good. Look at the words in colour, then try the line once more if you like.',
  good: 'Good try. Listen again for the words in red.',
  retry: 'This one is hard. Play it again, or slow it down, and try once more.',
});

/** Of several recognised texts, the one that matches the line best. */
export function bestAttempt(line, alternatives) {
  let best = null;
  for (const text of alternatives || []) {
    const result = compareLine(line, text);
    if (!best || result.score > best.result.score) best = { text: String(text), result };
  }
  return best;
}

/** A hint with the first letter of each word: "T _ _ _ _   i _ ' _   w _ _ _ - k _ _ _ _". */
export function firstLetters(line) {
  return practiceUnits(line)
    .map((unit) => [...unit.text].map((ch, i) => (i === 0 || !/\p{L}/u.test(ch) ? ch : '_')).join(' ') + (unit.sep === '-' ? ' - ' : unit.sep ? '   ' : ''))
    .join('');
}

/** The next line, in direction +1 or -1 from index, that has words to practise, or -1. */
export function nextPracticeIndex(lines, index, direction) {
  for (let i = index + direction; i >= 0 && i < lines.length; i += direction) if (hasWords(lines[i]?.text)) return i;
  return -1;
}

/** The running score of a practice session: lines done and their average score. */
export function addToSession(session, lineKey, score) {
  const scores = new Map(session?.scores || []);
  scores.set(lineKey, score); // a line tried again counts with its newest score
  const values = [...scores.values()];
  return { scores, lines: values.length, average: values.reduce((sum, value) => sum + value, 0) / values.length };
}
