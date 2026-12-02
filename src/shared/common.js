/*
 * Shared helpers used by the background worker, the popup and the YouTube content script.
 * This file works both as a classic script (content script) and as an ES module import,
 * so it only attaches a frozen `LV` object to globalThis.
 */
(function (root) {
  'use strict';

  const CURLY_APOSTROPHES = /[‘’ʼ]/g;
  const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

  /** Removes punctuation at both ends of a token but keeps inner marks such as "don't" or "well-known". */
  function cleanToken(token) {
    return String(token ?? '').replace(CURLY_APOSTROPHES, "'").replace(EDGE_PUNCTUATION, '');
  }

  /** Canonical key used to decide whether two words or phrases are the same vocabulary entry. */
  function normalizeTerm(text) {
    return String(text ?? '')
      .toLowerCase()
      .split(/\s+/)
      .map(cleanToken)
      .filter(Boolean)
      .join(' ');
  }

  /** Canonical form of an example sentence, used to avoid saving the same example twice. */
  function normalizeSentence(text) {
    return String(text ?? '')
      .toLowerCase()
      .replace(CURLY_APOSTROPHES, "'")
      .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const MAX_IPA_LENGTH = 120;

  /**
   * The International Phonetic Alphabet as LingoLens saves it: one line between slashes, such as
   * "/həˈləʊ/". Accepts it with or without slashes or brackets. Returns '' for empty input.
   */
  function formatIpa(text) {
    const core = String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[/[\s]+|[/\]\s]+$/g, '')
      .slice(0, MAX_IPA_LENGTH)
      .trim();
    return core ? `/${core}/` : '';
  }

  const WORD_TYPES = [
    'noun',
    'verb',
    'adjective',
    'adverb',
    'phrasal verb',
    'collocation',
    'idiom',
    'phrase',
    'preposition',
    'conjunction',
    'pronoun',
    'interjection',
    'other',
  ];

  const DEFAULT_SETTINGS = {
    enabled: true,
    autoCaptions: true,
    hideNativeCaptions: true,
    pauseOnHover: true,
    meaningLang: 'en',
    dualSubtitles: true,
    transcriptPanel: true,
    autoPause: false,
    blurSubtitles: false,
    subtitleSize: 100,
    subtitleLift: 0,
    subtitleShift: 0,
    webButton: false,
    disabledSites: [],
    newPerDay: 15,
    reviewBadge: true,
  };

  root.LV = Object.freeze({
    cleanToken,
    normalizeTerm,
    normalizeSentence,
    formatIpa,
    WORD_TYPES: Object.freeze(WORD_TYPES),
    DEFAULT_SETTINGS: Object.freeze(DEFAULT_SETTINGS),
  });
})(globalThis);
