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

  /* ---------- word forms ("running" and "ran" are the word "run") ---------- */

  /*
   * Irregular verbs as base:forms. A leading + means the regular -ed form is used as well
   * ("learned" and "learnt"). Verbs with no forms keep the base form in the past ("cut").
   * The -s and -ing forms of every verb follow the regular rules.
   */
  const IRREGULAR_VERBS =
    'arise:arose,arisen|awake:awoke,awoken|be:am,is,are,was,were,been|bear:bore,borne,born|beat:beaten|become:became|' +
    'begin:began,begun|bend:bent|bet|bid|bind:bound|bite:bit,bitten|bleed:bled|blow:blew,blown|break:broke,broken|breed:bred|' +
    'bring:brought|broadcast|build:built|+burn:burnt|burst|buy:bought|cast|catch:caught|choose:chose,chosen|cling:clung|' +
    'come:came|cost|creep:crept|cut|deal:dealt|dig:dug|do:did,done|draw:drew,drawn|+dream:dreamt|drink:drank,drunk|' +
    'drive:drove,driven|eat:ate,eaten|fall:fell,fallen|feed:fed|feel:felt|fight:fought|find:found|flee:fled|fly:flew,flown|' +
    'forbid:forbade,forbidden|forecast|foresee:foresaw,foreseen|forget:forgot,forgotten|forgive:forgave,forgiven|' +
    'freeze:froze,frozen|get:got,gotten|give:gave,given|go:went,gone|grind:ground|grow:grew,grown|+hang:hung|have:had|' +
    'hear:heard|hide:hid,hidden|hit|hold:held|hurt|keep:kept|kneel:knelt|know:knew,known|lay:laid|lead:led|+lean:leant|' +
    '+leap:leapt|+learn:learnt|leave:left|lend:lent|let|+lie:lay,lain|+light:lit|lose:lost|make:made|mean:meant|meet:met|' +
    'mislead:misled|mistake:mistook,mistaken|misunderstand:misunderstood|overcome:overcame|oversee:oversaw,overseen|' +
    'overtake:overtook,overtaken|pay:paid|+prove:proven|put|quit|read|rebuild:rebuilt|rethink:rethought|ride:rode,ridden|' +
    'ring:rang,rung|rise:rose,risen|run:ran|say:said|see:saw,seen|seek:sought|sell:sold|send:sent|set|+sew:sewn|' +
    'shake:shook,shaken|shine:shone|shoot:shot|+show:shown|shrink:shrank,shrunk|shut|sing:sang,sung|sink:sank,sunk|sit:sat|' +
    'sleep:slept|slide:slid|+sow:sown|speak:spoke,spoken|+speed:sped|spend:spent|spin:spun|spit:spat|split|spread|' +
    'spring:sprang,sprung|stand:stood|steal:stole,stolen|stick:stuck|sting:stung|stink:stank,stunk|strike:struck|' +
    'strive:strove,striven|swear:swore,sworn|sweep:swept|+swell:swollen|swim:swam,swum|swing:swung|take:took,taken|' +
    'teach:taught|tear:tore,torn|tell:told|think:thought|throw:threw,thrown|tread:trod,trodden|undergo:underwent,undergone|' +
    'understand:understood|undertake:undertook,undertaken|uphold:upheld|upset|wake:woke,woken|wear:wore,worn|' +
    'weave:wove,woven|weep:wept|win:won|wind:wound|withdraw:withdrew,withdrawn|withstand:withstood|write:wrote,written';
  const IRREGULAR_NOUNS =
    'man:men|woman:women|child:children|person:people|foot:feet|tooth:teeth|goose:geese|mouse:mice|ox:oxen|life:lives|' +
    'wife:wives|knife:knives|leaf:leaves|half:halves|wolf:wolves|shelf:shelves|thief:thieves|loaf:loaves|self:selves|' +
    'calf:calves|criterion:criteria|phenomenon:phenomena|analysis:analyses|crisis:crises|thesis:theses|' +
    'hypothesis:hypotheses|diagnosis:diagnoses|basis:bases|medium:media|datum:data|cactus:cacti|fungus:fungi|' +
    'nucleus:nuclei|stimulus:stimuli|index:indices|appendix:appendices';
  const IRREGULAR_ADJECTIVES = 'good:better,best|bad:worse,worst|far:farther,farthest,further,furthest|little:less,least';

  function parseForms(list) {
    const map = new Map();
    for (const item of list.split('|')) {
      const [head, forms = ''] = item.split(':');
      const regular = head.startsWith('+');
      map.set(head.replace('+', ''), { forms: forms.split(',').filter(Boolean), regular });
    }
    return map;
  }
  let irregular = null;
  const irregulars = () =>
    (irregular ||= { verbs: parseForms(IRREGULAR_VERBS), nouns: parseForms(IRREGULAR_NOUNS), adjectives: parseForms(IRREGULAR_ADJECTIVES) });

  const syllables = (word) => (word.replace(/qu/g, 'qw').match(/[aeiouy]+/g) || []).length;

  /** Words like "run", "stop" and "begin" double the last letter ("running"). Short ones always do, longer ones may. */
  function doubling(word) {
    if (!/[^aeiou][aeiou][bcdfghjklmnpqrstvz]$/.test(word.replace(/qu/g, 'qw'))) return 'no';
    return syllables(word) === 1 ? 'always' : 'maybe';
  }

  function endingS(word) {
    if (/(s|x|z|ch|sh)$/.test(word)) return [`${word}es`];
    if (/[^aeiou]y$/.test(word)) return [`${word.slice(0, -1)}ies`];
    if (/[^aeiou]o$/.test(word)) return [`${word}es`, `${word}s`];
    return [`${word}s`];
  }

  /** Adds an ending, doubling the last letter when English spelling does ("stop" and "ed" make "stopped"). */
  function withEnding(word, ending) {
    const double = doubling(word);
    const doubled = `${word}${word.slice(-1)}${ending}`;
    if (double === 'always') return [doubled];
    if (double === 'maybe') return [`${word}${ending}`, doubled];
    return [`${word}${ending}`];
  }

  function verbForms(word) {
    const known = irregulars().verbs.get(word);
    const out = [...endingS(word), ...(known?.forms || [])];
    if (word.endsWith('ie')) out.push(`${word.slice(0, -2)}ying`);
    else if (word.endsWith('e') && !/(ee|ye|oe)$/.test(word) && word.length > 2) out.push(`${word.slice(0, -1)}ing`);
    else out.push(...withEnding(word, 'ing'));
    if (!known || known.regular) {
      if (word.endsWith('e')) out.push(`${word}d`);
      else if (/[^aeiou]y$/.test(word)) out.push(`${word.slice(0, -1)}ied`);
      else out.push(...withEnding(word, 'ed'));
    }
    return out;
  }

  function nounForms(word) {
    const out = [...endingS(word), ...(irregulars().nouns.get(word)?.forms || [])];
    if (/(?:[^f]f|fe)$/.test(word)) out.push(word.replace(/fe?$/, 'ves'));
    return out;
  }

  function adjectiveForms(word) {
    const known = irregulars().adjectives.get(word);
    if (known) return known.forms;
    if (syllables(word) > 2) return [];
    if (word.endsWith('e')) return [`${word}r`, `${word}st`];
    if (/[^aeiou]y$/.test(word)) return [`${word.slice(0, -1)}ier`, `${word.slice(0, -1)}iest`];
    const one = syllables(word) === 1 && doubling(word) === 'always';
    return one ? [`${word}${word.slice(-1)}er`, `${word}${word.slice(-1)}est`] : [`${word}er`, `${word}est`];
  }

  /* Which forms a saved type allows. Words with no type may be a noun or a verb. */
  const SINGLE_RULES = {
    verb: [verbForms],
    'phrasal verb': [verbForms],
    noun: [nounForms],
    adjective: [adjectiveForms],
    adverb: [],
    preposition: [],
    conjunction: [],
    pronoun: [],
    interjection: [],
  };

  /**
   * Other forms of a saved word or phrase, as normalised text: "run" gives "runs", "running" and
   * "ran", "give up" gives "gave up" and "giving up", "heavy rain" gives "heavy rains".
   * Forms that are not real words ("runned") can appear. They are harmless because they are only
   * compared with words that occur in a text. The key itself is not included.
   */
  function termForms(key, type = '') {
    const words = normalizeTerm(key).split(' ').filter(Boolean);
    if (!words.length) return [];
    const kind = String(type || '').toLowerCase();
    const ok = (word) => /^\p{L}{2,}$/u.test(word); // words with digits or apostrophes keep their form
    const out = new Set();
    if (words.length === 1) {
      if (!ok(words[0])) return [];
      for (const rule of SINGLE_RULES[kind] || [verbForms, nounForms]) for (const form of rule(words[0])) out.add(form);
    } else {
      const last = words.length - 1;
      if (!['noun', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun', 'interjection'].includes(kind) && ok(words[0])) {
        for (const form of verbForms(words[0])) out.add([form, ...words.slice(1)].join(' '));
      }
      if (!['verb', 'phrasal verb', 'adverb', 'preposition', 'conjunction', 'pronoun', 'interjection'].includes(kind) && ok(words[last])) {
        for (const form of nounForms(words[last])) out.add([...words.slice(0, last), form].join(' '));
      }
    }
    out.delete(words.join(' '));
    return [...out];
  }

  /* Lists this long keep their forms for the next call. Short lists (one word on a review card) are quick to build. */
  const REUSE_FORMS_FROM = 200;
  let lastForms = null; // { signature, forms, phraseIndex }

  /**
   * Index of saved words and every form of them, for finding them in text. A saved word always
   * wins over a form of another word ("saw" saved as a noun stays "saw", not a form of "see").
   *   byKey:       key -> entry
   *   forms:       normalised text -> { words, key }
   *   phraseIndex: first word -> [{ words, key }], longest first
   * The forms and phraseIndex of a long list may be shared with the previous call, so callers
   * must not change them.
   */
  function buildTermIndex(entries) {
    const byKey = new Map();
    for (const entry of entries || []) {
      if (entry?.key && !byKey.has(entry.key)) byKey.set(entry.key, entry);
    }
    // The forms depend only on the saved words and their types, in order. A review answer or a new
    // meaning changes neither, so the forms of a long list are reused instead of built again.
    let signature = '';
    if (byKey.size >= REUSE_FORMS_FROM) {
      const parts = [];
      for (const entry of byKey.values()) parts.push(`${entry.key}\u0001${entry.type || ''}`);
      signature = parts.join('\u0002');
      if (lastForms?.signature === signature) return { byKey, forms: lastForms.forms, phraseIndex: lastForms.phraseIndex };
    }
    const forms = new Map();
    for (const key of byKey.keys()) forms.set(key, { words: key.split(' '), key });
    for (const entry of byKey.values()) {
      for (const form of termForms(entry.key, entry.type)) if (!forms.has(form)) forms.set(form, { words: form.split(' '), key: entry.key });
    }
    const phraseIndex = new Map();
    for (const item of forms.values()) {
      const list = phraseIndex.get(item.words[0]) || [];
      list.push(item);
      phraseIndex.set(item.words[0], list);
    }
    for (const list of phraseIndex.values()) list.sort((a, b) => b.words.length - a.words.length);
    if (signature) lastForms = { signature, forms, phraseIndex };
    return { byKey, forms, phraseIndex };
  }

  /* "the company's plan" still finds "company". */
  const withoutPossessive = (word) => (word.endsWith("'s") && word.length > 3 ? word.slice(0, -2) : '');
  const sameWord = (text, saved) => text === saved || withoutPossessive(text) === saved;

  /** The saved word or phrase that starts at norms[i] (lowercase words of a text), or null. */
  function matchTermAt(norms, i, phraseIndex) {
    const candidates = phraseIndex.get(norms[i]) || phraseIndex.get(withoutPossessive(norms[i]));
    if (!candidates) return null;
    for (const item of candidates) {
      if (i + item.words.length > norms.length) continue;
      let ok = sameWord(norms[i], item.words[0]);
      for (let k = 1; k < item.words.length && ok; k++) ok = sameWord(norms[i + k], item.words[k]);
      if (ok) return { key: item.key, length: item.words.length };
    }
    return null;
  }

  /* A word: letters and digits, with inner apostrophes or hyphens ("don't", "well-known"). */
  const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

  /** Finds saved words and phrases inside a piece of text. Returns [{ start, end, key }] as character offsets. */
  function findKnownTerms(text, phraseIndex) {
    if (!phraseIndex || phraseIndex.size === 0) return [];
    const words = [];
    for (const match of String(text ?? '').matchAll(WORD_RE)) {
      words.push({ norm: match[0].toLowerCase().replace(/’/g, "'"), start: match.index, end: match.index + match[0].length });
    }
    const norms = words.map((w) => w.norm);
    const found = [];
    for (let i = 0; i < words.length; i++) {
      const match = matchTermAt(norms, i, phraseIndex);
      if (!match) continue;
      found.push({ start: words[i].start, end: words[i + match.length - 1].end, key: match.key });
      i += match.length - 1;
    }
    return found;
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
    // Translate every long selection again with AI, to fit its context (needs the learner's own key).
    aiTranslate: false,
    dualSubtitles: true,
    transcriptPanel: true,
    autoPause: false,
    blurSubtitles: false,
    subtitleSize: 100,
    subtitleLift: 0,
    subtitleShift: 0,
    webButton: false,
    // Highlight saved words (and harder words, with levelMarks) on every website.
    webHighlight: false,
    // Open links to PDFs in the LingoLens Reader instead of Chrome's own viewer.
    openPdfInReader: false,
    // The subtitle bar on Udemy lectures (needs access to udemy.com, asked for in the popup).
    udemy: false,
    // The same bar on Coursera lectures (needs access to coursera.org, asked for in the popup).
    coursera: false,
    // The same bar on Netflix (needs access to netflix.com, asked for in the popup).
    netflix: false,
    // The LingoLens keys (A, S, D, Q, H, P, + and -) on Udemy, Coursera and Netflix. Off at first,
    // so the keys of those players stay as they are until the learner chooses otherwise.
    lectureKeys: false,
    disabledSites: [],
    newPerDay: 15,
    // The most due words to review in one day, the longest overdue first. 0 means no limit.
    reviewsPerDay: 0,
    // Review cards: 'mixed' also asks for the word itself (type it, fill a gap, type what you hear), 'flashcards' only shows the word.
    reviewCards: 'mixed',
    reviewBadge: true,
    // Answers to give each day (review cards, sentences, lines and stories), shown with the streak. 0 switches the goal off.
    dailyGoal: 20,
    // A few words marked as known come back each day for a quick check, so a word marked by mistake is not lost.
    checkKnown: true,
    // Now and then, a quick question on a review card about the grammar of its example. It never changes the review.
    grammarQuestions: true,
    // The streak, the daily goal and the review history are shared between computers through a tab of the sheet.
    syncProgress: true,
    // The library, the settings, the stories and the practice are shared between computers through the learner's Google Drive.
    syncAccount: true,
    // Files of books kept on this computer: 'all', or '3' or '1' for those read last.
    // The files of books and PDFs go to Drive by themselves. Off at first: the learner chooses it for each one.
    sendFiles: false,
    keepFiles: 'all',
    // A copy of each EPUB book is kept in LingoLens. Without one, its file is chosen again each time.
    keepBooks: true,
    // A reminder at this time of day ('HH:MM') when words are waiting, or '' for no reminder.
    reviewReminder: '',
    // Harder words the learner has not saved get a coloured underline: '' (off), or 'B1', 'B2', 'C1', 'C2' and harder.
    levelMarks: '',
    // The accent for reading aloud and for checking your pronunciation: 'en-US', 'en-GB' or 'en-AU'.
    voice: 'en-US',
    // Colours of every LingoLens page and panel: 'auto' (as the computer, or as YouTube on YouTube), 'light' or 'dark'.
    theme: 'auto',
  };

  /* The save button shown next to selected text: a bookmark with a plus sign, drawn as one stroked path on a 24 by 24 grid. */
  const SAVE_ICON = 'M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.5L12 16.5l-6.5 4V5A1.5 1.5 0 0 1 7 3.5zM12 7v5.5M9.25 9.75h5.5';
  const SAVE_BUTTON_SIZE = 36;

  /**
   * Where the round save button goes, as the left and top of its box. It sits just under the
   * selected line and a little to the right of where the mouse was released, so the hand moves a
   * short way down to reach it and the selected words stay readable. A selection made without the
   * mouse uses the end of its last line. Near the bottom of the screen the button goes above the
   * line instead, and it always stays inside the screen (below minTop, for pages with a toolbar).
   *   lines: the selection's line boxes. point: { x, y } of the mouse, when there is one.
   */
  function placeSaveButton({ lines, point = null, width, height, size = SAVE_BUTTON_SIZE, minTop = 8, gap = 6 }) {
    const boxes = (lines || []).filter((r) => r && r.width > 0.5 && r.height > 0.5);
    if (!boxes.length) return { left: Math.max(8, (width - size) / 2), top: Math.max(minTop, 80) };
    const distance = (r) => (point.y < r.top ? r.top - point.y : point.y > r.bottom ? point.y - r.bottom : 0);
    const line = point ? boxes.reduce((best, r) => (distance(r) < distance(best) ? r : best), boxes[0]) : boxes[boxes.length - 1];
    const anchor = point ? Math.min(Math.max(point.x, line.left), line.right) : line.right;
    let top = line.bottom + gap;
    if (top + size > height - 8) top = line.top - size - gap;
    return {
      left: Math.max(8, Math.min(anchor + 8, width - size - 8)),
      top: Math.max(minTop, Math.min(top, height - size - 8)),
    };
  }

  /**
   * Where a card that belongs to some text goes (the save form, or a small pop up), as its left
   * and top. It sits under the text, centred on it. When there is no room below it goes above,
   * and it always stays inside the screen (below minTop, for pages with a toolbar).
   *   anchor: the box of the text. card: { width, height } of the card as it is now.
   */
  function placeCard({ anchor, card, width, height, minTop = 12, gap = 12 }) {
    const tall = Math.min(card.height, height - minTop - 12);
    let top = anchor.bottom + gap;
    if (top + tall > height - 12) top = anchor.top - tall - gap;
    return {
      left: Math.max(12, Math.min(anchor.left + anchor.width / 2 - card.width / 2, width - card.width - 12)),
      top: Math.max(minTop, Math.min(top, height - tall - 12)),
    };
  }

  root.LV = Object.freeze({
    cleanToken,
    normalizeTerm,
    normalizeSentence,
    formatIpa,
    termForms,
    buildTermIndex,
    matchTermAt,
    findKnownTerms,
    placeSaveButton,
    placeCard,
    SAVE_ICON,
    SAVE_BUTTON_SIZE,
    WORD_TYPES: Object.freeze(WORD_TYPES),
    DEFAULT_SETTINGS: Object.freeze(DEFAULT_SETTINGS),
  });
})(globalThis);
