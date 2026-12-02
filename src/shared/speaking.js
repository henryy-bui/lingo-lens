/*
 * Checks a spoken attempt at a word (pure functions, no browser APIs).
 *
 * The browser's speech recognition returns a few guesses of what it heard. The attempt counts
 * as right when any guess is the word, or holds it ("the run" for "run"). Otherwise the closest
 * guess decides whether it was close, so the learner knows whether to adjust or start again.
 */
import './common.js';

const { normalizeTerm } = globalThis.LV;

/** Levenshtein distance between two short strings. */
export function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** 1 for the same letters, 0 for nothing in common. Spaces and punctuation are ignored. */
export function similarity(a, b) {
  const x = normalizeTerm(a).replace(/[^\p{L}\p{N}]/gu, '');
  const y = normalizeTerm(b).replace(/[^\p{L}\p{N}]/gu, '');
  if (!x || !y) return 0;
  return 1 - editDistance(x, y) / Math.max(x.length, y.length);
}

const CLOSE_ENOUGH = 0.7;

/**
 * Judges an attempt. alternatives are the recognised texts, best first.
 * Returns { verdict: 'right' | 'close' | 'wrong' | 'silent', heard }.
 */
export function judgeAttempt(target, alternatives) {
  const goal = normalizeTerm(target);
  const heardList = (alternatives || []).map((text) => String(text ?? '').trim()).filter(Boolean);
  if (!goal || !heardList.length) return { verdict: 'silent', heard: '' };

  for (const text of heardList) {
    const words = normalizeTerm(text);
    if (words === goal || ` ${words} `.includes(` ${goal} `)) return { verdict: 'right', heard: text };
  }
  let best = { score: -1, heard: heardList[0] };
  for (const text of heardList) {
    const score = similarity(goal, text);
    if (score > best.score) best = { score, heard: text };
  }
  return { verdict: best.score >= CLOSE_ENOUGH ? 'close' : 'wrong', heard: best.heard };
}
