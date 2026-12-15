/*
 * Review page: flashcards for the words in the learner's sheet, scheduled with spaced repetition.
 * With mixed cards on, words the learner has seen before also come as cards that ask for the word
 * itself: type it from its meaning, fill the gap in a saved example, or type what you hear.
 *
 * The page reads the cached vocabulary (kept up to date by the background worker), shows today's
 * due words and a few new ones, and sends each answer to the background worker. Answers are saved
 * on this device at once and reach the Google Sheet a few seconds later, even after being offline.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import { activeDays, goalLine, goalStatus, streaks } from '../shared/progress.js';
import { h, send } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { explainSpeechError, speak, speechLang } from '../ui/speak.js';
import { buildVocabIndex, findKnownTerms } from '../shared/text-tools.js';
import { KNOWN_CHECKS_PER_DAY, buildQueue, queueOptions, describeInterval, isKnown, isLeech, isNew, knownChecks, previewIntervals, todayStr } from '../shared/srs.js';
import { judgeAttempt, speechProblem } from '../shared/speaking.js';
import { canRecord, createVoiceRecorder } from '../ui/voice-recorder.js';
import { latestClip } from '../shared/clip.js';
import { createClipPlayer } from '../ui/clip-player.js';
import { createGrammarPanel } from '../ui/grammar-panel.js';
import { sentenceFromExample } from '../shared/sentence-practice.js';
import { PRACTICE_KEY, asksGrammarQuestion, explanationOf, grammarQuestion, pointOf, recordGrammar } from '../shared/grammar.js';
import { SUGGESTED_RATING, checkAnswer, gapExample, gapTurn, letterHint, maskWord, pickKind, usesGap } from '../shared/practice.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

const $ = (id) => document.getElementById(id);
const store = createVocabStore();

/* How far back in the queue a card goes after "Again", so it comes back a little later. */
const AGAIN_GAP = 3;
/* How many extra new words "Learn more" adds after the daily limit is reached. */
const EXTRA_NEW = 10;
const EXTRA_DUE = 20; // reviews beyond the daily limit, each time the learner asks for more
/* Words saved before LingoLens kept the IPA, whose IPA was already looked up in this session. */
const ipaTried = new Set();

/*
 * Opened from the PDF reader with ?w=key&w=key&from=Title: review only those words. Words that are
 * due and new words are shown, with no daily limit for new words, since the learner asked for them.
 */
const focus = (() => {
  const params = new URLSearchParams(location.search);
  const keys = params.getAll('w').filter(Boolean);
  return keys.length ? { keys: new Set(keys), from: params.get('from') || 'your PDF' } : null;
})();
if (focus) {
  const label = $('focus-from');
  label.textContent = `Words from ${focus.from}`;
  label.title = label.textContent;
  label.hidden = false;
  document.title = `Review words from ${focus.from} | LingoLens`;
}

const session = {
  queue: [], // keys still to show
  current: null, // key on screen
  revealed: false,
  busy: false,
  clip: null, // the YouTube moment of the card on screen, see latestClip
  kind: null, // the kind of card on screen: 'meaning', 'spell', 'gap', 'listen' or 'hear', see practice.js
  kindKey: null, // the word the kind was picked for
  gap: null, // for a gap card: { before, answer, after }
  hinted: false, // the learner asked for a hint on this card
  shown: new Map(), // how many times each word was drawn in this session
  history: [], // for undo: { key, previous, wasNew, counted, requeued }
  done: 0,
  fresh: 0,
  extraNew: 0,
  extraDue: 0, // reviews beyond the daily limit the learner asked for
  held: 0, // due words left for another day by the daily limit
  started: false,
};

/* ---------- small helpers ---------- */

function showError(message) {
  $('error').textContent = message || '';
  $('error').hidden = !message;
}

const say = (text) => speak(text).catch((err) => showError(err.message));

function showOnly(id) {
  for (const section of ['loading', 'notice', 'card']) $(section).hidden = section !== id;
}

function notice(title, text, actions = []) {
  $('notice-title').textContent = title;
  $('notice-text').textContent = text;
  $('notice-actions').replaceChildren(...actions);
  $('progress').hidden = true;
  showOnly('notice');
}

const button = (label, onclick, primary = false) => h('button', { class: `btn${primary ? ' primary' : ''}`, type: 'button', onclick }, label);

/** Shows the example with the saved word marked, in any of its forms ("ran" for "run"). */
function markedExample(text, entry) {
  const { phraseIndex } = buildVocabIndex([{ key: entry.key, type: entry.type }]);
  const parts = [];
  let last = 0;
  for (const match of findKnownTerms(text, phraseIndex)) {
    parts.push(text.slice(last, match.start), h('mark', null, text.slice(match.start, match.end)));
    last = match.end;
  }
  parts.push(text.slice(last));
  return parts;
}

function isWebLink(url) {
  return /^https?:\/\//i.test(url || '');
}

/* ---------- building the session ---------- */

async function buildSession({ moreNew = 0, moreDue = 0 } = {}) {
  session.started = true;
  const log = await send('GET_REVIEW_LOG', { latest: true }).catch(() => ({ fresh: 0 }));
  const entries = [...store.byKey.values()].filter((entry) => !focus || focus.keys.has(entry.key));
  session.extraNew += moreNew;
  session.extraDue += moreDue;
  const options = queueOptions(store.settings, log);
  // A review of one PDF's words asks all of them. Otherwise the daily limits hold, plus what the learner asked for on top.
  const { due, fresh, held } = buildQueue(
    entries,
    focus
      ? { today: options.today, newLimit: Infinity, newSeenToday: 0 }
      : { ...options, newLimit: options.newLimit + session.extraNew, reviewLimit: options.reviewLimit ? options.reviewLimit + session.extraDue : 0 }
  );
  session.held = held;
  // A few words marked as known come back each day for a quick check (not in a review of one PDF's words).
  const checks = focus || store.settings.checkKnown === false ? [] : knownChecks(entries, { today: todayStr(), limit: KNOWN_CHECKS_PER_DAY - (log.checked || 0) });
  session.checks = new Set(checks.map((entry) => entry.key));
  session.queue = [...due, ...checks, ...fresh].map((entry) => entry.key);
  next();
}

function remaining() {
  return session.queue.length + (session.current ? 1 : 0);
}

function next() {
  stopSpeaking();
  forgetTake();
  showClip(null);
  session.current = null;
  // Skip words that were deleted from the sheet or marked as known elsewhere during the session.
  while (session.queue.length) {
    const key = session.queue.shift();
    const entry = store.byKey.get(key);
    if (entry && (entry.status !== 'known' || session.checks?.has(key))) {
      session.current = key;
      session.shown.set(key, (session.shown.get(key) || 0) + 1);
      session.kind = null;
      break;
    }
  }
  if (session.current) renderCard();
  else renderFinished();
}

/* ---------- rendering ---------- */

function renderCard() {
  const entry = store.byKey.get(session.current);
  session.revealed = false;
  showError('');

  if (!session.kind || session.kindKey !== entry.key) {
    session.kind = pickKind(entry, { mixed: $('card-style').value !== 'flashcards', seed: session.shown.get(entry.key) || 0 });
    session.kindKey = entry.key;
  }
  const asks = session.kind !== 'meaning';

  const fresh = isNew(entry);
  $('card-kind').textContent = fresh ? 'New word' : isKnown(entry) ? 'Still known?' : 'Review';
  $('card-kind').className = `chip${fresh ? ' new' : ''}`;
  // A word that keeps being forgotten says so, as a nudge to look at it more closely this time.
  $('card-hard').hidden = !isLeech(entry);
  $('card-hard').textContent = isLeech(entry) ? `Forgotten ${entry.lapses} times` : '';
  $('card-hard').title = 'This word keeps slipping away. Read its examples aloud, or use it in Sentence practice.';
  $('card-type').textContent = entry.type || '';
  $('card-word').textContent = entry.word;
  $('card-word').hidden = asks;
  stopSpeaking();
  // The card is also drawn again when its word changes in the sheet. A recording of the same word stays.
  if (takeKey !== entry.key) {
    forgetTake();
    showSpeakResult('', '');
  }
  showIpa(asks ? '' : entry.ipa);
  if (!entry.ipa) fillIpa(entry.key);
  $('card-prompt').textContent = PROMPTS[session.kind];
  $('card-prompt').hidden = false;
  $('listen-word').hidden = asks;
  $('speak-word').hidden = asks || !Recognition;
  $('record-word').hidden = asks || !canRecord();
  renderQuestion(entry);

  const meaning = $('card-meaning');
  meaning.textContent = entry.meaning || 'No meaning saved yet. You can add one in your sheet.';
  meaning.classList.toggle('empty', !entry.meaning);

  const examples = (entry.examplesText || []).slice().reverse();
  $('card-examples').replaceChildren(
    ...examples.map((text) =>
      h('li', null,
        h('span', null, markedExample(text, entry)),
        h('button', { class: 'link', type: 'button', title: 'Read the example aloud', onclick: () => say(text) }, 'Listen'),
        h('button', { class: 'link grammar-link', type: 'button', 'aria-expanded': 'false', title: 'See the grammar this sentence uses', onclick: (event) => toggleGrammar(event.currentTarget, entry, text) }, 'Grammar')
      )
    )
  );
  prepareGrammarQuestion(entry, examples);
  showClip(latestClip(entry.sources, { origin: location.origin }));
  const source = [...(entry.sources || [])].reverse().find(isWebLink);
  $('card-source').hidden = !source;
  if (source) $('card-source').href = source;

  showRatingLabels(entry);
  for (const rate of document.querySelectorAll('.rate')) {
    rate.disabled = false;
    rate.classList.remove('suggested');
  }

  $('answer').hidden = true;
  $('ratings').hidden = true;
  $('show').hidden = asks;
  $('undo').disabled = session.history.length === 0;
  $('known').disabled = false;

  const left = remaining();
  $('progress').textContent = `${left} ${left === 1 ? 'word' : 'words'} left`;
  $('progress').hidden = false;
  showOnly('card');
  if (asks) $('answer-input').focus();
  else $('show').focus();
  if (playsSound(session.kind)) playQuestion({ quiet: true });
}

/*
 * Now and then (about one card in three, the same all day), the answer side of a card asks which
 * grammar point is marked in one of the word's examples. The answer is kept with the other grammar
 * practice for the Grammar page, and never changes the review of the word.
 */
function prepareGrammarQuestion(entry, examples) {
  const box = $('grammar-quiz');
  box.hidden = true;
  if (store.settings.grammarQuestions === false || !asksGrammarQuestion(entry.key, todayStr())) return;
  const seed = (session.shown.get(entry.key) || 0) + 1;
  const sentences = examples.map((text) => sentenceFromExample(text, entry) || text.slice(0, 600));
  const sentence = sentences.find((text) => grammarQuestion(text, seed));
  if (!sentence) return;
  const question = grammarQuestion(sentence, seed);
  const { start, end } = question.match;
  $('grammar-quiz-sentence').replaceChildren(sentence.slice(0, start), h('mark', { class: 'grammar-mark' }, sentence.slice(start, end)), sentence.slice(end));
  $('grammar-quiz-result').hidden = true;
  $('grammar-quiz-options').replaceChildren(
    ...question.options.map((id) => h('button', { class: 'btn small', type: 'button', 'data-point': id, onclick: () => answerGrammarQuestion(question, id) }, pointOf(id).name))
  );
  box.hidden = false;
}

async function answerGrammarQuestion(question, chosen) {
  const right = chosen === question.answer;
  for (const button of $('grammar-quiz-options').querySelectorAll('button')) {
    button.disabled = true;
    if (button.dataset.point === question.answer) button.classList.add('right');
    else if (button.dataset.point === chosen) button.classList.add('wrong');
  }
  const point = pointOf(question.answer);
  const mine = store.settings.meaningLang || 'en';
  $('grammar-quiz-result').replaceChildren(
    right ? 'Right. ' : `It is ${point.name}. `,
    h('span', { lang: mine === 'vi' ? 'vi' : 'en' }, explanationOf(point, mine)),
    ' ',
    h('a', { class: 'link', href: `../grammar/grammar.html?point=${point.id}`, target: '_blank', rel: 'noopener' }, 'More on the Grammar page')
  );
  $('grammar-quiz-result').hidden = false;
  try {
    const { [PRACTICE_KEY]: stats } = await chrome.storage.local.get(PRACTICE_KEY);
    await chrome.storage.local.set({ [PRACTICE_KEY]: recordGrammar(stats, question.answer, right, todayStr()) });
  } catch {
    /* the question still showed its answer */
  }
}

/** Opens or closes the Grammar panel of an example on the card (src/ui/grammar-panel.js). */
function toggleGrammar(button, entry, text) {
  const item = button.closest('li');
  const open = item.querySelector('.grammar-panel');
  button.setAttribute('aria-expanded', String(!open));
  if (open) return open.remove();
  const sentence = sentenceFromExample(text, entry) || text.slice(0, 600);
  item.append(createGrammarPanel({ sentence, word: { word: entry.word, type: entry.type || '', meaning: entry.meaning || '' }, lang: store.settings.meaningLang || 'en' }).el);
}

/** How long until each answer brings the word back, on the rating buttons. */
function showRatingLabels(entry) {
  const preview = previewIntervals(entry);
  for (const rate of document.querySelectorAll('.rate')) rate.querySelector('small').textContent = describeInterval(preview[rate.dataset.rating]);
}

/* ---------- cards that ask for the word ---------- */

const PROMPTS = {
  meaning: 'Do you remember what it means? Think of the meaning, then show the answer.',
  spell: 'Which word has this meaning? Type it.',
  gap: 'Which word is missing from your sentence? Type it.',
  listen: 'Listen, then type the word you hear.',
  hear: 'Listen to your sentence, then type the word that is missing.',
};
const playsSound = (kind) => kind === 'listen' || kind === 'hear';

/** The question and the answer box of a card that asks for the word. */
function renderQuestion(entry) {
  const kind = session.kind;
  const asks = kind !== 'meaning';
  session.gap = usesGap(kind) ? gapExample(entry, gapTurn(entry, session.shown.get(entry.key) || 0)) : null;
  session.hinted = false;
  const text = $('question-text');
  text.className = 'question-text';
  if (kind === 'spell') text.textContent = maskWord(entry.meaning, entry);
  else if (usesGap(kind)) {
    text.classList.add('sentence');
    text.replaceChildren(session.gap.before, h('span', { class: 'gap', 'aria-label': 'missing word' }, ''), session.gap.after);
  } else text.replaceChildren();
  $('question').hidden = !asks;
  $('question-play').hidden = !playsSound(kind);

  const input = $('answer-input');
  input.value = '';
  input.disabled = false;
  $('answer-form').hidden = !asks;
  for (const btn of $('answer-form').querySelectorAll('button')) btn.disabled = false;
  $('hint').hidden = false;
  $('hint-text').hidden = true;
  $('check-result').hidden = true;
}

/** What the card asks for: the form in the sentence for a gap card, the saved word otherwise. */
function expectedAnswer(entry) {
  return usesGap(session.kind) && session.gap ? session.gap.answer : entry.word;
}

function playQuestion({ quiet = false } = {}) {
  const entry = session.current && store.byKey.get(session.current);
  if (!entry) return;
  // Chrome may not play sound before the learner has clicked on the page. The button is there then.
  const text = session.kind === 'hear' && session.gap ? `${session.gap.before}${session.gap.answer}${session.gap.after}` : entry.word;
  speak(text).catch((err) => !quiet && showError(err.message));
}

function showHint() {
  const entry = session.current && store.byKey.get(session.current);
  if (!entry || session.revealed) return;
  session.hinted = true;
  $('hint-text').textContent = letterHint(expectedAnswer(entry));
  $('hint-text').hidden = false;
  $('hint').hidden = true;
  $('answer-input').focus();
}

function checkTyped(event) {
  event.preventDefault();
  const entry = session.current && store.byKey.get(session.current);
  if (!entry || session.revealed || session.kind === 'meaning') return;
  const typed = $('answer-input').value;
  const verdict =
    usesGap(session.kind)
      ? checkAnswer(typed, expectedAnswer(entry), { otherForms: [entry.word, entry.key] })
      : checkAnswer(typed, entry.word, { alsoRight: [entry.key] });
  if (verdict === 'empty') {
    $('answer-input').focus();
    return;
  }
  finishTyped(entry, verdict);
}

/** Shows how the typed answer went, then the whole card, with the fitting rating ready to press. */
function finishTyped(entry, verdict) {
  const answer = expectedAnswer(entry);
  const messages = {
    right: session.hinted ? 'Correct, with a hint.' : 'Correct, well done.',
    form: `Right word. This sentence uses "${answer}".`,
    close: `Almost. It is spelled "${answer}".`,
    wrong: `Not quite. The answer is "${answer}".`,
    skipped: `The answer is "${answer}".`,
  };
  const result = $('check-result');
  result.className = `check-result ${verdict}`;
  result.textContent = messages[verdict];
  result.hidden = false;
  $('answer-input').disabled = true;
  for (const btn of $('answer-form').querySelectorAll('button')) btn.disabled = true;
  if (usesGap(session.kind) && session.gap) {
    $('question-text').replaceChildren(session.gap.before, h('mark', null, session.gap.answer), session.gap.after);
  }
  const suggested = verdict === 'right' && session.hinted ? 'hard' : SUGGESTED_RATING[verdict];
  reveal(suggested);
}

/** The pronunciation under the word, so the learner can practise saying it. */
function showIpa(ipa) {
  $('card-ipa').textContent = ipa || '';
  $('card-ipa').hidden = !ipa;
}

/**
 * Words saved before LingoLens kept the IPA have none. It is looked up once and saved to the
 * sheet in the background, then shown if the same card is still on screen.
 */
async function fillIpa(key) {
  if (ipaTried.has(key)) return;
  ipaTried.add(key);
  try {
    const { ipa } = await send('FILL_IPA', { key });
    if (ipa && session.current === key) showIpa(ipa);
  } catch {
    /* No IPA is shown. The card works the same without it. */
  }
}

/* ---------- the video clip ---------- */

const clipPlayer = createClipPlayer({ stage: $('clip-stage'), frame: $('clip-frame') });

/** Shows the button for the card's clip. The player is only loaded when the learner presses it. */
function showClip(clip) {
  session.clip = clip;
  $('clip').hidden = !clip;
  clipPlayer.reset();
  $('clip-label').textContent = clip ? `Watch the clip at ${clip.label}` : 'Watch the clip';
}

/** Plays the few seconds around the word, with subtitles. Pressing again plays it from the start, in the same player. */
function playClip() {
  const clip = session.clip;
  if (!clip || !session.revealed) return;
  clipPlayer.play(clip);
  $('clip-label').textContent = 'Play the clip again';
}

/* ---------- saying the word ---------- */

/*
 * The browser's speech recognition. In Chrome the audio is sent to Google to be turned into text.
 * Some browsers, such as Brave, have the object but no service behind it, which shows as an error.
 */
const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
let recognition = null;

function showSpeakResult(kind, text) {
  const el = $('speak-result');
  el.className = `speak-result ${kind}`;
  el.textContent = text;
  el.hidden = !text;
}

function stopSpeaking() {
  if (!recognition) return;
  const current = recognition;
  recognition = null;
  current.abort();
  $('speak-word').classList.remove('listening');
}

/** Listens once and tells the learner whether the word came through. Pressing again stops listening. */
function practiseSpeaking() {
  const entry = session.current && store.byKey.get(session.current);
  if (!entry || !Recognition) return;
  if (recognition) {
    stopSpeaking();
    showSpeakResult('', '');
    return;
  }
  forgetTake();
  const rec = new Recognition();
  rec.lang = speechLang();
  rec.interimResults = false;
  rec.maxAlternatives = 5;
  recognition = rec;
  const key = entry.key;
  let answered = false;

  rec.onresult = (event) => {
    if (recognition !== rec || session.current !== key) return;
    answered = true;
    const alternatives = [...(event.results[0] || [])].map((alt) => alt.transcript);
    const { verdict, heard } = judgeAttempt(entry.word, alternatives);
    if (verdict === 'right') showSpeakResult('right', `Well said. I heard "${heard}".`);
    else if (verdict === 'close') showSpeakResult('close', `Close. I heard "${heard}". Listen to the word and try once more.`);
    else if (verdict === 'wrong') showSpeakResult('wrong', `I heard "${heard}". Listen to the word and try again.`);
    else showSpeakResult('problem', speechProblem('no-speech'));
  };
  rec.onerror = async (event) => {
    if (recognition !== rec || event.error === 'aborted') return;
    answered = true;
    const text = await explainSpeechError(event.error, 'word');
    // The learner may have moved to another card or pressed the button again in the meantime.
    if (session.current === key && (!recognition || recognition === rec)) showSpeakResult('problem', text);
  };
  rec.onend = () => {
    if (recognition !== rec) return;
    recognition = null;
    $('speak-word').classList.remove('listening');
    if (!answered) showSpeakResult('problem', speechProblem('no-speech'));
  };

  try {
    rec.start();
  } catch {
    recognition = null;
    showSpeakResult('problem', 'Speech recognition could not start. Please try again.');
    return;
  }
  $('speak-word').classList.add('listening');
  showSpeakResult('listening', `Listening. Say "${entry.word}".`);
}

/* ---------- recording the word ---------- */

const RECORD_SECONDS = 10;
let comparison = 0; // a newer comparison, or another card, ends the one that plays
let takeKey = ''; // the word that is being recorded, or was

const recorder = createVoiceRecorder({
  maxSeconds: RECORD_SECONDS,
  onChange() {
    const recording = recorder.state() === 'recording';
    $('record-word').classList.toggle('listening', recording);
    $('record-word').setAttribute('aria-label', recording ? 'Stop recording' : 'Record yourself');
    if (recording) showSpeakResult('listening', `Recording. Say "${store.byKey.get(session.current)?.word}", then press R or the button to stop.`);
  },
  onTake() {
    $('take').hidden = false;
    compareTake();
  },
  onProblem: (text) => showSpeakResult('problem', text),
});

function forgetTake() {
  comparison += 1;
  takeKey = '';
  recorder.clear();
  $('take').hidden = true;
}

/** Records the learner saying the word. Pressing again stops, and plays the word and then the recording. */
function recordWord() {
  if (!session.current || !canRecord()) return;
  if (['idle', 'playing'].includes(recorder.state())) {
    stopSpeaking();
    globalThis.speechSynthesis?.cancel(); // so that the word being read aloud is not recorded
    forgetTake();
    showSpeakResult('', '');
    takeKey = session.current;
  }
  recorder.toggle();
}

async function compareTake({ both = true } = {}) {
  const entry = session.current && store.byKey.get(session.current);
  if (!entry || !recorder.hasTake()) return;
  const mine = ++comparison;
  recorder.stopPlaying();
  if (both) {
    showSpeakResult('listening', 'First the word.');
    await speak(entry.word, { whole: true }).catch(() => {}); // without a voice, the recording alone still helps
    if (mine !== comparison) return;
  }
  showSpeakResult('listening', 'This is you.');
  await recorder.play();
  if (mine === comparison) showSpeakResult('listening', 'Do they sound the same? Play them again, or press R to record once more.');
}

/** Shows the answer side. `suggested` is the rating a typed answer points to, ready to press. */
function reveal(suggested = null) {
  if (!session.current || session.revealed) return;
  const entry = store.byKey.get(session.current);
  session.revealed = true;
  $('answer').hidden = false;
  $('ratings').hidden = false;
  $('show').hidden = true;
  $('card-prompt').hidden = true;
  if (session.kind !== 'meaning' && entry) {
    $('card-word').hidden = false;
    showIpa(entry.ipa);
    $('listen-word').hidden = false;
    $('speak-word').hidden = !Recognition;
    $('record-word').hidden = !canRecord();
    $('question-play').hidden = true;
  }
  for (const rate of document.querySelectorAll('.rate')) rate.classList.toggle('suggested', rate.dataset.rating === suggested);
  document.querySelector(`.rate.${suggested || 'good'}`).focus();
}

function renderFinished() {
  $('progress').hidden = true;
  if (!store.configured) {
    notice('Connect your vocabulary sheet', 'Open the LingoLens popup, sign in with Google and connect your Google Sheet. Your saved words will then appear here for review.');
    return;
  }
  if (store.byKey.size === 0) {
    notice('No words yet', 'Save a few words from YouTube, Udemy, a PDF or any website, and they will appear here for review.');
    return;
  }

  if (focus) {
    const actions = [button('Review all my words', () => location.assign(location.pathname), true), button('Close', () => window.close())];
    if (session.done === 0) notice(`Nothing to review from ${focus.from}`, 'None of these words is due today, so there is nothing to review right now. They will come back here on the day they are due.', actions);
    else notice(`Well done, you reviewed the words from ${focus.from}`, `You gave ${session.done} ${session.done === 1 ? 'answer' : 'answers'}. Each word now comes back on its own schedule, together with the rest of your words.`, actions);
    return;
  }

  const newLeft = [...store.byKey.values()].filter(isNew).length;
  const actions = [];
  const heldText = session.held ? ` ${session.held === 1 ? '1 more review waits' : `${session.held} more reviews wait`} for another day, because of your daily limit.` : '';
  if (session.held > 0) actions.push(button(`Review ${Math.min(EXTRA_DUE, session.held)} more now`, () => buildSession({ moreDue: EXTRA_DUE }), true));
  if (newLeft > 0) actions.push(button(`Learn ${Math.min(EXTRA_NEW, newLeft)} more new words`, () => buildSession({ moreNew: EXTRA_NEW }), session.held === 0));
  actions.push(button('Practise with sentences', () => location.assign('../sentences/sentences.html'), newLeft === 0 && session.held === 0));
  actions.push(button('Close', () => window.close()));

  if (session.done === 0) {
    notice('Nothing to review right now', (session.held ? 'You have reached your daily limit of reviews.' : newLeft ? 'You have finished today\'s words. You can come back tomorrow, or learn a few more new words now.' : 'You are all caught up. Words come back here on the day they are due.') + heldText, actions);
    return;
  }

  const tomorrow = [...store.byKey.values()].filter((e) => e.status === 'learning' && e.due && e.due <= todayStr(new Date(Date.now() + 86400000))).length;
  notice('Well done, that is all for now', '', actions);
  $('notice-text').replaceChildren(
    h('div', { class: 'stats' },
      h('div', null, h('strong', null, session.done), h('span', null, 'answers')),
      h('div', null, h('strong', null, session.fresh), h('span', null, 'new words')),
      h('div', null, h('strong', null, tomorrow), h('span', null, 'due tomorrow'))
    ),
    ...(heldText ? [h('p', { class: 'held-line' }, heldText.trim())] : [])
  );
  showGoal();
}

/** The streak and the daily goal under the numbers of a finished review. */
async function showGoal() {
  try {
    const [{ reviewHistory }, { settings }, log] = await Promise.all([chrome.storage.local.get('reviewHistory'), chrome.storage.sync.get('settings'), send('GET_REVIEW_LOG')]);
    const goal = { ...globalThis.LV.DEFAULT_SETTINGS, ...(settings || {}) }.dailyGoal;
    const line = goalLine(streaks(activeDays([...store.byKey.values()], reviewHistory)), goalStatus(log, goal));
    if (line && $('notice-text').querySelector('.stats') && !$('notice-text').querySelector('.goal-line')) $('notice-text').append(h('p', { class: 'goal-line' }, line));
  } catch {
    /* the numbers above are enough without it */
  }
}

/* ---------- answering ---------- */

async function rate(rating) {
  if (!session.current || !session.revealed || session.busy) return;
  const key = session.current;
  session.busy = true;
  for (const btn of document.querySelectorAll('.rate')) btn.disabled = true;
  try {
    const result = await send('REVIEW_ENTRY', { key, rating });
    let requeued = false;
    if (result.fields.interval === 0) {
      session.queue.splice(Math.min(AGAIN_GAP, session.queue.length), 0, key);
      requeued = true;
    }
    session.history.push({ key, previous: result.previous, wasNew: result.wasNew, wasCheck: result.wasCheck, wasDue: result.wasDue, tested: result.tested, lapsed: result.lapsed, counted: true, requeued });
    session.done += 1;
    if (result.wasNew) session.fresh += 1;
    next();
  } catch (err) {
    showError(err.message);
    for (const btn of document.querySelectorAll('.rate')) btn.disabled = false;
  } finally {
    session.busy = false;
  }
}

async function markKnown() {
  if (!session.current || session.busy) return;
  const key = session.current;
  session.busy = true;
  $('known').disabled = true;
  try {
    const result = await send('SET_STATUS', { key, status: 'known' });
    session.history.push({ key, previous: result.previous, wasNew: false, counted: false, requeued: false });
    next();
  } catch (err) {
    showError(err.message);
    $('known').disabled = false;
  } finally {
    session.busy = false;
  }
}

async function undo() {
  const last = session.history[session.history.length - 1];
  if (!last || session.busy) return;
  session.busy = true;
  try {
    await send('RESTORE_REVIEW', { key: last.key, previous: last.previous, wasNew: last.wasNew, wasCheck: last.wasCheck, wasDue: last.wasDue, tested: last.tested, lapsed: last.lapsed, counted: last.counted });
    session.history.pop();
    if (last.requeued) {
      const index = session.queue.indexOf(last.key);
      if (index >= 0) session.queue.splice(index, 1);
    }
    if (last.counted) {
      session.done -= 1;
      if (last.wasNew) session.fresh -= 1;
    }
    if (session.current) session.queue.unshift(session.current);
    session.current = last.key;
    // Wait for the cache to show the restored fields before drawing the card again.
    await waitForEntry(last.key, (entry) => entry.status === (last.previous.status || '') && entry.due === (last.previous.due || ''));
    renderCard();
  } catch (err) {
    showError(err.message);
  } finally {
    session.busy = false;
  }
}

function waitForEntry(key, test, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const check = () => {
      const entry = store.byKey.get(key);
      return !entry || test(entry);
    };
    if (check()) return resolve();
    const stop = store.onChange(() => {
      if (check()) {
        stop();
        clearTimeout(timer);
        resolve();
      }
    });
    const timer = setTimeout(() => {
      stop();
      resolve();
    }, timeoutMs);
  });
}

/* ---------- sync status ---------- */

async function renderSync() {
  const { outbox } = await chrome.storage.local.get('outbox');
  const el = $('sync');
  const count = outbox?.items?.length || 0;
  const banner = $('sync-banner');
  banner.hidden = true;
  el.className = 'sync';
  // One line, cut short with the whole message on hover, so the header never grows and moves the card.
  const show = (text, ...extra) => {
    el.replaceChildren(h('span', { class: 'sync-text' }, text), ...extra.filter(Boolean));
    el.title = text;
  };
  if (!count) {
    show(store.configured ? 'All changes saved to your sheet' : '');
    return;
  }
  const changes = `${count} ${count === 1 ? 'change' : 'changes'}`;
  if (outbox.error && outbox.error.code !== 'BUSY') {
    // The bar says how many changes wait; the reason and what to do get a line of their own below it.
    el.classList.add('problem');
    show(`${changes} waiting`);
    banner.replaceChildren(h('span', {}, `${changes} could not be saved to your sheet yet. ${outbox.error.message}`), outbox.error.code !== 'AUTH' ? h('button', { class: 'btn small', type: 'button', onclick: syncNow }, 'Try again') : '');
    banner.hidden = false;
  } else {
    el.classList.add('waiting');
    show(`Saving ${changes} to your sheet`);
  }
}

async function syncNow(event) {
  const btn = event?.currentTarget;
  if (btn) btn.disabled = true;
  try {
    await send('SYNC_NOW');
  } catch {
    /* renderSync shows the reason */
  }
  renderSync();
}

/* ---------- events ---------- */

$('show').addEventListener('click', () => reveal());
$('answer-form').addEventListener('submit', checkTyped);
$('hint').addEventListener('click', showHint);
$('give-up').addEventListener('click', () => {
  const entry = session.current && store.byKey.get(session.current);
  if (entry && !session.revealed) finishTyped(entry, 'skipped');
});
$('question-play').addEventListener('click', () => {
  playQuestion();
  $('answer-input').focus();
});
$('card-style').addEventListener('change', async () => {
  const reviewCards = $('card-style').value;
  const { settings } = await chrome.storage.sync.get('settings');
  await chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}), reviewCards } });
  // Draw the card on screen again in the chosen style, unless it was already answered.
  if (session.current && !session.revealed) {
    session.kind = null;
    renderCard();
  }
});
$('known').addEventListener('click', markKnown);
$('undo').addEventListener('click', undo);
/** Reading the word aloud would give away the answer of a card that asks for it. */
const answerHidden = () => !session.revealed && session.kind !== 'meaning';

function listenToWord() {
  const entry = session.current && store.byKey.get(session.current);
  if (!entry) return;
  if (answerHidden()) {
    if (playsSound(session.kind)) playQuestion();
    return;
  }
  say(entry.word);
}
$('listen-word').addEventListener('click', listenToWord);
$('card-ipa').addEventListener('click', listenToWord);
$('speak-word').hidden = !Recognition;
$('speak-word').addEventListener('click', practiseSpeaking);
$('record-word').addEventListener('click', recordWord);
$('take-both').addEventListener('click', () => compareTake());
$('take-mine').addEventListener('click', () => compareTake({ both: false }));
$('clip-play').addEventListener('click', playClip);
for (const btn of document.querySelectorAll('.rate')) btn.addEventListener('click', () => rate(btn.dataset.rating));

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, textarea, select')) return;
  const key = event.key.toLowerCase();
  if ((key === ' ' || key === 'enter') && session.current && !session.revealed) {
    event.preventDefault();
    if (session.kind === 'meaning') reveal();
    else $('answer-input').focus();
  } else if (['1', '2', '3', '4'].includes(key) && session.revealed) {
    event.preventDefault();
    rate(['again', 'hard', 'good', 'easy'][Number(key) - 1]);
  } else if (key === 'k' && session.current) {
    markKnown();
  } else if (key === 'z') {
    undo();
  } else if (key === 'l' && session.current) {
    listenToWord();
  } else if (key === 's' && session.current && Recognition && !answerHidden()) {
    practiseSpeaking();
  } else if (key === 'r' && !event.repeat && session.current && !answerHidden()) {
    recordWord();
  } else if (key === 'c' && session.revealed && session.clip) {
    playClip();
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.outbox) renderSync();
});

/** The Cards menu follows the setting. Registered first, so the first card is drawn in that style. */
function showCardStyle() {
  $('card-style').value = store.settings.reviewCards === 'flashcards' ? 'flashcards' : 'mixed';
}
store.onChange(showCardStyle);

store.onChange(() => {
  renderSync();
  // The first load, or the sheet was connected while this page was open.
  if (!session.started || (!session.current && session.done === 0)) buildSession();
  // Keep the labels right when a card that was just answered comes straight back.
  else if (session.current && !session.revealed && !session.busy) {
    const entry = store.byKey.get(session.current);
    if (!entry) next();
    // A card that asks for the word keeps what the learner is typing. Only the labels change.
    else if (session.kind !== 'meaning') showRatingLabels(entry);
    else renderCard();
  }
});


store.ready.then(() => {
  showCardStyle();
  renderSync();
  if (!session.started) buildSession();
  // Pick up words saved or edited in the sheet since the cache was last loaded.
  if (store.configured) send('REFRESH_VOCAB', { maxAgeMs: 5 * 60_000 }).catch(() => {});
});
