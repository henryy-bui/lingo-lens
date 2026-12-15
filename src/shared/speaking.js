/*
 * Checks a spoken attempt at a word, and explains why one could not be heard (pure functions, no browser APIs).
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

const SPEAK_PROBLEMS = {
  'audio-capture': 'No microphone was found. Please connect one and try again.',
  network: 'Speech recognition is not available right now. It needs an internet connection, and some browsers do not offer it.',
  'language-not-supported': 'Speech recognition for English is not available in this browser.',
};

/**
 * What to tell the learner when speech recognition fails. error is the code the browser gave, and
 * what is "word" or "line". Browsers report "not-allowed" not only when the microphone is blocked, but
 * also when none is connected, so the state of the permission ("granted", "denied" or "prompt") and the
 * number of microphones decide what to say. Either can be left out when the browser does not tell.
 */
export function speechProblem(error, { what = 'word', permission = '', microphones = null, brave = false } = {}) {
  if (error === 'no-speech') return `I did not hear anything. Please try again and say the ${what} clearly.`;
  // Brave has the speech recognition object but no service behind it, so a microphone would not help.
  if (brave) return 'Checking what you say is not available in Brave, because it has no speech recognition. Press Record to compare your voice with the original, or use Chrome or Edge.';
  if (error === 'not-allowed' || error === 'service-not-allowed') {
    if (permission === 'denied') return 'The microphone is blocked. In your browser settings, open Privacy and security, Site settings, Microphone, allow it for this page and try again.';
    if (microphones === 0) return SPEAK_PROBLEMS['audio-capture'];
    if (permission === 'granted') return 'The browser could not use your microphone. Please check in the settings of your computer that the browser may use it, and try again.';
    return 'LingoLens needs your microphone to hear you. Please try again and choose Allow when the browser asks.';
  }
  return SPEAK_PROBLEMS[error] || 'Speech recognition stopped unexpectedly. Please try again.';
}
