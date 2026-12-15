/*
 * Sentence practice page: translation exercises with the sentences the learner saved.
 *
 *   English to my language  an English sentence with a saved word marked; the learner translates it
 *                           and compares it with a machine translation and their saved meanings
 *   My language to English  the machine translation of the sentence, with the saved word to use; the
 *                           learner writes it in English and sees it next to the original
 *
 * A round has about ten sentences, picked by sentence-practice.js for the words that need practice
 * most. The learner says how each went (Missed it, Partly, Got it). That is kept on this computer to
 * choose the next rounds and never changes the review schedule in the sheet.
 *
 * The sentences are translated by the background worker (Google Translate), once per sentence and
 * language, and kept in a small cache so a sentence is not sent twice.
 *
 * The AI check is optional and off until the learner saves their own key (from Anthropic or Amazon
 * Bedrock). When it is on, Claude also reviews each answer (src/lib/ai-check.js): any good wording
 * counts, real mistakes are pointed out and a more natural version is suggested. The free checks always run first, so the
 * learner sees them at once and keeps them when the AI check is off or cannot answer.
 *
 * After checking, "Grammar in this sentence" opens the Grammar panel (src/ui/grammar-panel.js) for
 * the English sentence: the points found for free, and an explanation by AI on request.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import { h, send } from '../ui/dom.js';
import { createAiSettings } from '../ui/ai-settings.js';
import { createPastePanel } from '../ui/claude-paste.js';
import { createGrammarPanel, forgetAiStatus } from '../ui/grammar-panel.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { speak } from '../ui/speak.js';
import { todayStr } from '../shared/srs.js';
import { firstLetters } from '../shared/line-practice.js';
import {
  DIRECTIONS,
  ROUND_SIZE,
  buildRound,
  checkEnglish,
  hash,
  languageName,
  markedParts,
  recordResult,
  splitMeanings,
  suggestForTranslation,
  usesMeaning,
} from '../shared/sentence-practice.js';

const $ = (id) => document.getElementById(id);
const store = createVocabStore();

const STORE_KEY = 'sentencePractice'; // { stats, direction }
const CACHE_KEY = 'sentenceTranslations'; // { [lang]: { [hash]: translation } }
const CACHE_LIMIT = 600;
const TRANSLATE_CHUNK = 8; // the translator answers lists this short line by line, even when it merges lines
const LANGUAGE_CHOICES = ['vi', 'ja', 'ko', 'zh-CN', 'th', 'id', 'es', 'fr', 'de', 'pt'];

const round = {
  items: [],
  index: 0,
  checked: null, // { suggested } once the answer on screen was checked
  hint: false,
  results: [], // { item, rating }
  count: 0, // rounds started on this page, so "10 more" brings other sentences
};
let saved = { stats: {}, direction: 'both' };
let ai = { saved: false, ready: false, models: [] }; // AI status from the background worker, never the key
let aiRun = 0; // the AI check on screen, so a late answer for an earlier sentence is ignored
let pasteFor = null; // { item, answer, target } of the answer on screen, for "Ask your own AI chat"

/* ---------- small helpers ---------- */

const lang = () => store.settings.meaningLang || 'en';
const entryOf = (key) => store.byKey.get(key) || null;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const button = (label, onclick, primary = false) => h('button', { class: `btn${primary ? ' primary' : ''}`, type: 'button', onclick }, label);

function showError(message) {
  $('error').textContent = message || '';
  $('error').hidden = !message;
}

function showOnly(id) {
  for (const section of ['loading', 'notice', 'card']) $(section).hidden = section !== id;
}

function notice(title, body, actions = []) {
  $('notice-title').textContent = title;
  $('notice-text').replaceChildren(...[].concat(body).map((part) => (typeof part === 'string' ? h('p', null, part) : part)));
  $('notice-actions').replaceChildren(...actions);
  $('progress').hidden = true;
  showOnly('notice');
}

const say = (text) => speak(text).catch((err) => showError(err.message));

async function remember() {
  try {
    await chrome.storage.local.set({ [STORE_KEY]: saved });
  } catch (err) {
    showError(`Your progress could not be kept on this computer: ${err.message}`);
  }
}

/* ---------- translations ---------- */

/** The sentences in the learner's language, from the cache or the translator. Missing ones are ''. */
async function translateAll(texts, target) {
  const { [CACHE_KEY]: cache = {} } = await chrome.storage.local.get(CACHE_KEY);
  const known = { ...(cache[target] || {}) };
  const ids = texts.map((text) => String(hash(text)));
  const missing = [...new Set(texts.filter((text, i) => !known[ids[i]]))];
  for (let i = 0; i < missing.length; i += TRANSLATE_CHUNK) {
    const chunk = missing.slice(i, i + TRANSLATE_CHUNK);
    const out = await send('TRANSLATE', { texts: chunk, lang: target });
    chunk.forEach((text, k) => {
      if (out?.[k]) known[String(hash(text))] = out[k];
    });
  }
  if (missing.length) {
    const keys = Object.keys(known);
    for (const old of keys.slice(0, Math.max(0, keys.length - CACHE_LIMIT))) delete known[old]; // oldest first
    await chrome.storage.local.set({ [CACHE_KEY]: { ...cache, [target]: known } }).catch(() => {});
  }
  return ids.map((id) => known[id] || '');
}

/* ---------- starting a round ---------- */

function askForLanguage() {
  const select = h('select', { 'aria-label': 'Your language' }, ...LANGUAGE_CHOICES.map((code) => h('option', { value: code }, languageName(code))));
  const start = async () => {
    const { settings } = await chrome.storage.sync.get('settings');
    await chrome.storage.sync.set({ settings: { ...(settings || {}), meaningLang: select.value } });
    store.settings = { ...store.settings, meaningLang: select.value };
    startRound();
  };
  notice('Which language do you speak?', ['Sentence practice translates between English and your own language. Choose it here (you can change it later in the LingoLens popup).', h('div', { class: 'lang-pick' }, select)], [button('Start practising', start, true)]);
}

async function startRound() {
  showError('');
  $('progress').hidden = true;
  if (!store.configured) {
    notice('Connect your vocabulary sheet', 'Open the LingoLens popup, sign in with Google and connect your Google Sheet. Your saved words and their sentences will then appear here.');
    return;
  }
  if (store.byKey.size === 0) {
    notice('No words yet', 'Save a few words from YouTube, Udemy, a PDF or any website. The sentence you found each word in is saved with it, and those sentences become your exercises here.');
    return;
  }
  if (lang() === 'en') {
    askForLanguage();
    return;
  }

  showOnly('loading');
  const today = todayStr();
  const items = buildRound([...store.byKey.values()], {
    phraseIndex: store.phraseIndex,
    stats: saved.stats,
    today,
    size: ROUND_SIZE,
    seed: hash(today) + round.count,
    direction: saved.direction,
  });
  round.count += 1;
  if (!items.length) {
    notice('No sentences to practise yet', 'Sentence practice uses the example sentences saved with your words (words you marked as known are left out). Save a few words from a video, a PDF or a website with their sentence, and come back.', [button('Go to review', () => location.assign('../review/review.html'))]);
    return;
  }

  let translations;
  try {
    translations = await translateAll(items.map((item) => item.text), lang());
  } catch (err) {
    notice('Translations are not available right now', ['Sentence practice needs a translation of each sentence, and the translation service could not be reached.', err.message], [button('Try again', startRound, true)]);
    return;
  }
  round.items = items.map((item, i) => ({ ...item, translation: translations[i] })).filter((item) => item.translation);
  if (!round.items.length) {
    notice('Translations are not available right now', 'None of the sentences could be translated. Please try again in a moment.', [button('Try again', startRound, true)]);
    return;
  }
  round.index = 0;
  round.results = [];
  showItem();
}

/* ---------- one exercise ---------- */

const current = () => round.items[round.index] || null;

function sentenceWithMarks(item) {
  return markedParts(item).map((part) => (part.key ? h('mark', { class: part.target ? null : 'other', title: entryOf(part.key)?.meaning || null }, part.text) : part.text));
}

function useWordChip(key, other = false) {
  const entry = entryOf(key);
  return h('span', { class: `use-word${other ? ' other' : ''}` }, entry?.word || key, entry?.type ? h('small', null, entry.type) : null);
}

function showItem() {
  const item = current();
  if (!item) return finish();
  round.checked = null;
  round.hint = false;
  const mine = languageName(lang());
  const toMine = item.direction === 'to-mine';

  $('progress').textContent = `Sentence ${round.index + 1} of ${round.items.length}`;
  $('progress').hidden = false;
  $('card-kind').textContent = toMine ? `English to ${mine}` : `${mine} to English`;
  $('listen').hidden = !toMine;

  $('sentence').replaceChildren(...(toMine ? sentenceWithMarks(item) : [item.translation]));
  $('sentence').lang = toMine ? 'en' : lang();
  const use = $('use-words');
  use.hidden = toMine;
  if (!toMine) {
    const others = item.others.map((other) => useWordChip(other.key, true));
    use.replaceChildren(h('span', { class: 'muted' }, 'Use'), useWordChip(item.target.key), ...(others.length ? [h('span', { class: 'muted' }, 'and if you like'), ...others] : []));
  }
  $('task').textContent = toMine ? `Translate the sentence into ${mine}.` : 'Write the sentence in English, using the word above.';

  const answer = $('answer');
  answer.value = '';
  answer.disabled = false;
  answer.lang = toMine ? lang() : 'en';
  answer.placeholder = toMine ? `Your translation in ${mine}` : 'Your sentence in English';
  $('check').disabled = false;
  $('give-up').disabled = false;
  $('hint').disabled = false;
  $('hint').textContent = toMine ? 'Show the meanings of the marked words' : 'Show a hint';
  $('hint-text').hidden = true;
  $('answer-form').hidden = false;
  $('feedback').hidden = true;
  $('ai-review').hidden = true;
  closePaste();
  closeGrammar();
  aiRun += 1;
  showOnly('card');
  answer.focus();
}

function toggleHint() {
  const item = current();
  if (!item || round.checked) return;
  round.hint = !round.hint;
  const box = $('hint-text');
  box.hidden = !round.hint;
  if (!round.hint) return;
  if (item.direction === 'to-mine') {
    box.className = 'hint-box';
    box.replaceChildren(
      ...[item.target, ...item.others].map((hit) => {
        const entry = entryOf(hit.key);
        return h('div', null, h('strong', null, entry?.word || hit.key), ': ', entry?.meaning || 'no meaning saved yet');
      })
    );
  } else {
    box.className = 'hint-box letters';
    box.textContent = firstLetters(item.text);
  }
  $('answer').focus();
}

/* ---------- checking ---------- */

function compareWords(item, result) {
  // The original sentence, its words coloured by what the answer has in common with it.
  const keyFrom = item.target.start;
  const keyTo = item.target.end;
  let at = 0;
  const out = [];
  for (const word of result.words) {
    const start = item.text.indexOf(word.text, at);
    const inKey = start >= keyFrom && start < keyTo;
    if (start >= 0) at = start + word.text.length;
    out.push(h('span', { class: `cw ${word.status}${inKey ? ' key' : ''}` }, word.text), word.sep);
  }
  return out;
}

function meaningRows(item, answer) {
  return [item.target, ...item.others].map((hit) => {
    const entry = entryOf(hit.key);
    const used = item.direction === 'to-mine' && entry?.meaning && usesMeaning(answer, entry.meaning);
    return h(
      'div',
      { class: 'meaning-row' },
      h('strong', null, entry?.word || hit.key),
      entry?.type ? h('span', { class: 'type' }, entry.type) : null,
      entry?.meaning || h('span', { class: 'muted' }, 'No meaning saved yet'),
      used ? h('span', { class: 'muted' }, ' (you used it)') : null
    );
  });
}

function check({ gaveUp = false } = {}) {
  const item = current();
  if (!item || round.checked) return;
  const answer = gaveUp ? '' : $('answer').value.trim();
  if (!answer && !gaveUp) {
    showError('Write your answer first, or choose I don\'t know.');
    $('answer').focus();
    return;
  }
  showError('');
  const target = entryOf(item.target.key) || { key: item.target.key, word: item.target.key };
  const mine = languageName(lang());
  const toMine = item.direction === 'to-mine';
  let suggested;
  const wordCheck = $('word-check');

  $('yours').textContent = answer || 'No answer';
  $('yours').classList.toggle('empty', !answer);

  if (toMine) {
    suggested = suggestForTranslation(answer, target.meaning);
    const meanings = splitMeanings(target.meaning);
    if (!answer) {
      wordCheck.className = 'word-check missed';
      wordCheck.textContent = 'Here is one way to say it. Read it, then try the next one.';
    } else if (!meanings.length) {
      wordCheck.className = 'word-check';
      wordCheck.textContent = '';
    } else if (usesMeaning(answer, target.meaning)) {
      wordCheck.className = 'word-check right';
      wordCheck.textContent = `Well done: your translation uses your meaning of "${target.word}".`;
    } else {
      wordCheck.className = 'word-check partly';
      wordCheck.textContent = `Your translation does not use the meaning you saved for "${target.word}". That can still be right: check that it says the same thing.`;
    }
    $('model-label').textContent = `A machine translation in ${mine}`;
    $('model').replaceChildren(item.translation);
    $('model').lang = lang();
    $('model-note').textContent = 'This is one possible translation, made by Google Translate. Yours can use other words and still be right.';
  } else {
    const checked = checkEnglish(answer, item, target);
    const { used, result } = checked;
    suggested = checked.suggested;
    if (!answer) {
      wordCheck.className = 'word-check missed';
      wordCheck.textContent = 'Here is the original sentence. Read it aloud, then try the next one.';
    } else if (used) {
      wordCheck.className = `word-check ${suggested === 'right' ? 'right' : 'partly'}`;
      wordCheck.textContent = `Well done: you used "${target.word}". ${Math.round(result.score * 100)}% of your sentence matches the original, word for word.`;
    } else {
      wordCheck.className = 'word-check missed';
      wordCheck.textContent = `Your sentence does not use "${target.word}" yet. Try to fit it in next time.`;
    }
    $('model-label').textContent = 'The original sentence you saved';
    $('model').replaceChildren(...(answer ? compareWords(item, result) : sentenceWithMarks(item)));
    $('model').lang = 'en';
    $('model-note').textContent = answer ? 'Green words are the same as in your sentence. Your own wording can be right too.' : '';
  }

  $('meanings').replaceChildren(...meaningRows(item, answer));
  const source = $('source');
  source.hidden = !/^https?:/i.test(item.source || '');
  if (!source.hidden) source.href = item.source;

  round.checked = { suggested };
  $('answer').disabled = true;
  $('check').disabled = true;
  $('give-up').disabled = true;
  $('hint').disabled = true;
  $('answer-form').hidden = true; // the answer is shown again in the feedback, next to the model
  $('listen').hidden = false;
  $('feedback').hidden = false;
  suggest(suggested);
  document.querySelector(`.rate[data-rating="${suggested}"]`)?.focus();

  $('ai-review').hidden = true;
  closePaste();
  if (answer && ai.ready) reviewWithAi(item, answer, target);
  else if (answer) {
    // Without the AI check, the learner can still ask their own AI chat.
    pasteFor = { item, answer, target };
    $('ai-paste').hidden = false;
  }
}

function suggest(rating) {
  for (const rate of document.querySelectorAll('.rate')) rate.classList.toggle('suggested', rate.dataset.rating === rating);
}

/* ---------- the optional AI check ---------- */

const AI_VERDICT = { right: 'Means the same', partly: 'Nearly there', missed: 'Different meaning' };

function wordUseNote(direction, wordUse, word) {
  if (wordUse === 'missing') return direction === 'to-mine' ? `The meaning of "${word}" is missing from your translation.` : `"${word}" is missing from your sentence.`;
  if (wordUse === 'used_wrongly') return direction === 'to-mine' ? `"${word}" is translated in a way that does not fit this sentence.` : `"${word}" is not used quite right here.`;
  return '';
}

/** The learner's answer with the parts Claude found wrong underlined. */
function markMistakes(answer, mistakes) {
  const spans = [];
  for (const { wrong, fix } of mistakes) {
    const at = wrong ? answer.indexOf(wrong) : -1;
    if (at >= 0 && !spans.some((s) => at < s.end && at + wrong.length > s.start)) spans.push({ start: at, end: at + wrong.length, fix });
  }
  spans.sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  for (const span of spans) {
    out.push(answer.slice(at, span.start), h('span', { class: 'ai-wrong', title: span.fix ? `Better: ${span.fix}` : null }, answer.slice(span.start, span.end)));
    at = span.end;
  }
  out.push(answer.slice(at));
  return out;
}

/** What the background worker needs to check one answer (see checkTranslation in ai-check.js). */
function aiInput(item, answer, target) {
  return {
    direction: item.direction,
    lang: lang(),
    text: item.text,
    translation: item.translation,
    answer,
    word: { word: target.word || target.key, type: target.type || '', meaning: target.meaning || '' },
  };
}

async function reviewWithAi(item, answer, target) {
  const run = aiRun;
  const box = $('ai-review');
  box.className = 'ai-review';
  box.hidden = false;
  $('ai-verdict').className = 'ai-verdict';
  $('ai-verdict').textContent = '';
  $('ai-status').replaceChildren(h('span', { class: 'clip-spinner', 'aria-hidden': 'true' }), 'The AI is reading your answer');
  $('ai-status').hidden = false;
  for (const id of ['ai-feedback', 'ai-mistakes', 'ai-better-box', 'ai-note']) $(id).hidden = true;

  let result;
  try {
    result = await send('AI_CHECK', { input: aiInput(item, answer, target) });
  } catch (err) {
    if (run !== aiRun) return;
    box.className = 'ai-review problem';
    const fixable = ['AI_AUTH', 'AI_FORBIDDEN', 'AI_MODEL', 'AI_MODEL_ACCESS', 'AI_PERMISSION', 'AI_OFF', 'AI_BILLING'].includes(err.code);
    $('ai-status').replaceChildren(
      `${err.message} `,
      fixable ? h('button', { class: 'link', type: 'button', onclick: openAiSettings }, 'Open AI check settings') : h('button', { class: 'link', type: 'button', onclick: () => reviewWithAi(item, answer, target) }, 'Try again')
    );
    return;
  }
  if (run !== aiRun) return;
  showAiReview(item, answer, target, result);
}

/** The review of the answer on screen, from the AI check or from the learner's own AI chat. */
function showAiReview(item, answer, target, result) {
  const toMine = item.direction === 'to-mine';
  $('ai-review').className = 'ai-review';
  $('ai-review').hidden = false;
  $('ai-status').hidden = true;
  $('ai-verdict').className = `ai-verdict ${result.verdict}`;
  $('ai-verdict').textContent = AI_VERDICT[result.verdict];
  const note = wordUseNote(item.direction, result.wordUse, target.word || target.key);
  $('ai-feedback').textContent = [result.feedback, note].filter(Boolean).join(' ');
  $('ai-feedback').hidden = !$('ai-feedback').textContent;
  $('ai-feedback').lang = lang();

  const list = $('ai-mistakes');
  list.replaceChildren(
    ...result.mistakes.map((m) =>
      h('li', null, m.wrong ? h('del', null, m.wrong) : null, m.wrong && m.fix ? ' \u2192 ' : null, m.fix ? h('ins', null, m.fix) : null, m.why ? h('span', { class: 'why', lang: lang() }, m.why) : null)
    )
  );
  list.hidden = !result.mistakes.length;
  $('yours').replaceChildren(...markMistakes(answer, result.mistakes));

  $('ai-better').textContent = result.better;
  $('ai-better').lang = toMine ? lang() : 'en';
  $('ai-better-box').hidden = !result.better;
  $('ai-note').textContent = `Checked by ${result.model}. AI can make mistakes too, so trust your own sense as well.`;
  $('ai-note').hidden = false;

  // The AI's judgement replaces the word count as the suggestion, unless the learner already moved on.
  if (round.checked && current() === item) {
    const focused = document.activeElement?.classList?.contains('rate') || document.activeElement === document.body;
    round.checked.suggested = result.verdict;
    suggest(result.verdict);
    if (focused) document.querySelector(`.rate[data-rating="${result.verdict}"]`)?.focus();
  }
}

function showAiSwitch() {
  const button = $('ai-settings');
  button.textContent = `AI check: ${ai.ready ? 'On' : 'Off'}`;
  button.classList.toggle('on', !!ai.ready);
}

const aiSettings = createAiSettings({
  title: 'Check your answers with AI',
  intro: 'A sentence can be translated in many good ways. With the AI check on, the AI reads each answer you check, tells you whether it means the same as the sentence, points out real mistakes and suggests a more natural version. The free checks still run as well.',
  toggle: 'Check my answers with AI',
  savedText: (status) => (status.ready ? 'Saved. The AI will check your next answer.' : 'Saved. The AI check is off, and your key is kept for later.'),
  onChange: (status) => {
    ai = status;
    forgetAiStatus();
    showAiSwitch();
    $('ai-nudge-open').textContent = ai.saved ? 'turn the AI check on' : 'add an API key';
  },
});
const openAiSettings = () => aiSettings.open();

/* ---------- Ask your own AI chat, without the AI check ---------- */

const paste = createPastePanel({
  id: 'ai-paste-panel',
  readLabel: 'Show the review',
  getPrompt: () => {
    if (!pasteFor) throw new Error('Please check an answer first.');
    const { item, answer, target } = pasteFor;
    return send('AI_CHECK_PROMPT', { input: aiInput(item, answer, target) });
  },
  onReply: async (reply) => {
    if (!pasteFor) throw new Error('Please check an answer first.');
    const { item, answer, target } = pasteFor;
    const result = await send('AI_CHECK_PASTE', { input: aiInput(item, answer, target), reply });
    if (current() !== item || !round.checked) return;
    showAiReview(item, answer, target, result);
    $('ai-paste').open = false;
  },
});
$('ai-paste-slot').replaceWith(paste.el);

/* ---------- the grammar of the sentence ---------- */

function closeGrammar() {
  $('grammar-box').replaceChildren();
  $('grammar-open').setAttribute('aria-expanded', 'false');
  $('grammar-open').classList.remove('on');
}

function toggleGrammar() {
  const item = current();
  if (!item || !round.checked) return;
  if ($('grammar-box').firstChild) return closeGrammar();
  const target = entryOf(item.target.key) || { key: item.target.key, word: item.target.key };
  const word = { word: target.word || target.key, type: target.type || '', meaning: target.meaning || '' };
  $('grammar-box').replaceChildren(createGrammarPanel({ sentence: item.text, word, lang: lang(), openSettings: openAiSettings }).el);
  $('grammar-open').setAttribute('aria-expanded', 'true');
  $('grammar-open').classList.add('on');
}

function closePaste() {
  pasteFor = null;
  paste.reset();
  $('ai-paste').open = false;
  $('ai-paste').hidden = true;
}

async function rate(rating) {
  const item = current();
  if (!item || !round.checked) return;
  round.results.push({ item, rating });
  saved.stats = recordResult(saved.stats, item.target.key, rating, todayStr());
  await remember();
  send('PRACTICE_DONE').catch(() => {}); // counts for the streak and the daily goal, never for the review schedule
  round.index += 1;
  showItem();
}

/* ---------- end of a round ---------- */

function finish() {
  $('progress').hidden = true;
  const count = (rating) => round.results.filter((r) => r.rating === rating).length;
  const again = round.results.filter((r) => r.rating !== 'right');
  const words = new Set(round.results.flatMap((r) => [r.item.target.key, ...r.item.others.map((o) => o.key)]));
  const body = [
    h('div', { class: 'stats' },
      h('div', null, h('strong', null, count('right')), h('span', null, 'got it')),
      h('div', null, h('strong', null, count('partly')), h('span', null, 'partly')),
      h('div', null, h('strong', null, count('missed')), h('span', null, 'missed'))
    ),
    `You worked with ${plural(words.size, 'saved word')} in ${plural(round.results.length, 'sentence')}.`,
  ];
  if (again.length) {
    body.push(
      'These words come back first next time:',
      h('ul', { class: 'summary-list' }, ...again.map(({ item, rating }) => {
        const entry = entryOf(item.target.key);
        return h('li', null, h('strong', null, entry?.word || item.target.key), entry?.meaning ? `: ${entry.meaning}` : '', h('span', { class: 'tag' }, rating === 'missed' ? 'missed' : 'partly'));
      }))
    );
  }
  notice('Well done, that is the end of this round', body, [button(`Practise ${ROUND_SIZE} more`, startRound, true), button('Go to review', () => location.assign('../review/review.html')), button('Close', () => window.close())]);
}

/* ---------- events ---------- */

$('answer-form').addEventListener('submit', (event) => {
  event.preventDefault();
  check();
});
$('answer').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    check();
  }
});
$('answer').addEventListener('input', () => showError(''));
$('hint').addEventListener('click', toggleHint);
$('give-up').addEventListener('click', () => check({ gaveUp: true }));
$('listen').addEventListener('click', () => current() && say(current().text));
for (const rateButton of document.querySelectorAll('.rate')) rateButton.addEventListener('click', () => rate(rateButton.dataset.rating));

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  const target = event.target;
  if (target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT' || target?.tagName === 'SELECT') return;
  if ($('card').hidden || $('ai-dialog').open) return;
  const key = event.key.toLowerCase();
  if (round.checked && ['1', '2', '3'].includes(key)) {
    event.preventDefault();
    rate(['missed', 'partly', 'right'][Number(key) - 1]);
  } else if (key === 'l' && current() && (round.checked || current().direction === 'to-mine')) {
    event.preventDefault();
    say(current().text);
  }
});

$('ai-settings').addEventListener('click', openAiSettings);
$('grammar-open').addEventListener('click', toggleGrammar);
$('ai-nudge-open').addEventListener('click', openAiSettings);

$('direction').addEventListener('change', async (event) => {
  saved.direction = DIRECTIONS.includes(event.target.value) ? event.target.value : 'both';
  await remember();
  startRound();
});

/* ---------- start ---------- */

(async () => {
  await Promise.all([store.ready, aiSettings.load()]);
  const { [STORE_KEY]: stored } = await chrome.storage.local.get(STORE_KEY);
  saved = { stats: stored?.stats || {}, direction: DIRECTIONS.includes(stored?.direction) ? stored.direction : 'both' };
  $('direction').value = saved.direction;
  startRound();
})().catch((err) => {
  showOnly('notice');
  notice('Sentence practice could not start', err.message);
});
