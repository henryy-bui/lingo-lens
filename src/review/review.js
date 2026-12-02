/*
 * Review page: flashcards for the words in the learner's sheet, scheduled with spaced repetition.
 *
 * The page reads the cached vocabulary (kept up to date by the background worker), shows today's
 * due words and a few new ones, and sends each answer to the background worker. Answers are saved
 * on this device at once and reach the Google Sheet a few seconds later, even after being offline.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import { h, send } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { speak } from '../ui/save-form.js';
import { buildVocabIndex, findKnownTerms } from '../shared/text-tools.js';
import { buildQueue, describeInterval, isNew, previewIntervals, todayStr } from '../shared/srs.js';
import { judgeAttempt } from '../shared/speaking.js';
import { latestClip } from '../shared/clip.js';

const $ = (id) => document.getElementById(id);
const store = createVocabStore();

/* How far back in the queue a card goes after "Again", so it comes back a little later. */
const AGAIN_GAP = 3;
/* How many extra new words "Learn more" adds after the daily limit is reached. */
const EXTRA_NEW = 10;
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
  history: [], // for undo: { key, previous, wasNew, counted, requeued }
  done: 0,
  fresh: 0,
  extraNew: 0,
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

async function buildSession({ moreNew = 0 } = {}) {
  session.started = true;
  const log = await send('GET_REVIEW_LOG').catch(() => ({ fresh: 0 }));
  const entries = [...store.byKey.values()].filter((entry) => !focus || focus.keys.has(entry.key));
  const limit = focus ? Infinity : (Number(store.settings.newPerDay) || 0) + session.extraNew + moreNew;
  const { due, fresh } = buildQueue(entries, { today: todayStr(), newLimit: limit, newSeenToday: focus ? 0 : log.fresh });
  session.extraNew += moreNew;
  session.queue = [...due, ...fresh].map((entry) => entry.key);
  next();
}

function remaining() {
  return session.queue.length + (session.current ? 1 : 0);
}

function next() {
  stopSpeaking();
  showClip(null);
  session.current = null;
  // Skip words that were deleted from the sheet or marked as known elsewhere during the session.
  while (session.queue.length) {
    const key = session.queue.shift();
    const entry = store.byKey.get(key);
    if (entry && entry.status !== 'known') {
      session.current = key;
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

  const fresh = isNew(entry);
  $('card-kind').textContent = fresh ? 'New word' : 'Review';
  $('card-kind').className = `chip${fresh ? ' new' : ''}`;
  $('card-type').textContent = entry.type || '';
  $('card-word').textContent = entry.word;
  stopSpeaking();
  showSpeakResult('', '');
  showIpa(entry.ipa);
  if (!entry.ipa) fillIpa(entry.key);
  $('card-prompt').hidden = false;

  const meaning = $('card-meaning');
  meaning.textContent = entry.meaning || 'No meaning saved yet. You can add one in your sheet.';
  meaning.classList.toggle('empty', !entry.meaning);

  const examples = (entry.examplesText || []).slice().reverse();
  $('card-examples').replaceChildren(
    ...examples.map((text) =>
      h('li', null,
        h('span', null, markedExample(text, entry)),
        h('button', { class: 'link', type: 'button', title: 'Read the example aloud', onclick: () => say(text) }, 'Listen')
      )
    )
  );
  showClip(latestClip(entry.sources));
  const source = [...(entry.sources || [])].reverse().find(isWebLink);
  $('card-source').hidden = !source;
  if (source) $('card-source').href = source;

  const preview = previewIntervals(entry);
  for (const rate of document.querySelectorAll('.rate')) {
    rate.querySelector('small').textContent = describeInterval(preview[rate.dataset.rating]);
    rate.disabled = false;
  }

  $('answer').hidden = true;
  $('ratings').hidden = true;
  $('show').hidden = false;
  $('undo').disabled = session.history.length === 0;
  $('known').disabled = false;

  const left = remaining();
  $('progress').textContent = `${left} ${left === 1 ? 'word' : 'words'} left`;
  $('progress').hidden = false;
  showOnly('card');
  $('show').focus();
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

/** Shows the button for the card's clip. The player is only loaded when the learner presses it. */
function showClip(clip) {
  session.clip = clip;
  $('clip').hidden = !clip;
  $('clip-frame').replaceChildren();
  $('clip-frame').hidden = true;
  $('clip-label').textContent = clip ? `Watch the clip at ${clip.label}` : 'Watch the clip';
}

/** Plays the few seconds around the word, with subtitles. Pressing again plays it from the start. */
function playClip() {
  const clip = session.clip;
  if (!clip || !session.revealed) return;
  const frame = h('iframe', {
    src: clip.embedUrl,
    title: `Video clip at ${clip.label}`,
    allow: 'autoplay; encrypted-media; picture-in-picture',
    referrerpolicy: 'strict-origin-when-cross-origin',
    allowfullscreen: '',
  });
  $('clip-frame').replaceChildren(frame);
  $('clip-frame').hidden = false;
  $('clip-label').textContent = 'Play the clip again';
}

/* ---------- saying the word ---------- */

/*
 * The browser's speech recognition. In Chrome the audio is sent to Google to be turned into text.
 * Some browsers, such as Brave, have the object but no service behind it, which shows as an error.
 */
const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
let recognition = null;

const SPEAK_PROBLEMS = {
  'not-allowed': 'LingoLens needs your microphone to check your pronunciation. Please allow it for this page and try again.',
  'service-not-allowed': 'LingoLens needs your microphone to check your pronunciation. Please allow it for this page and try again.',
  'audio-capture': 'No microphone was found. Please connect one and try again.',
  'no-speech': 'I did not hear anything. Please try again and say the word clearly.',
  network: 'Speech recognition is not available right now. It needs an internet connection, and some browsers such as Brave do not offer it.',
  'language-not-supported': 'Speech recognition for English is not available in this browser.',
};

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
  const rec = new Recognition();
  rec.lang = 'en-US';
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
    else showSpeakResult('problem', SPEAK_PROBLEMS['no-speech']);
  };
  rec.onerror = (event) => {
    if (recognition !== rec || event.error === 'aborted') return;
    answered = true;
    showSpeakResult('problem', SPEAK_PROBLEMS[event.error] || 'Speech recognition stopped unexpectedly. Please try again.');
  };
  rec.onend = () => {
    if (recognition !== rec) return;
    recognition = null;
    $('speak-word').classList.remove('listening');
    if (!answered) showSpeakResult('problem', SPEAK_PROBLEMS['no-speech']);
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

function reveal() {
  if (!session.current || session.revealed) return;
  session.revealed = true;
  $('answer').hidden = false;
  $('ratings').hidden = false;
  $('show').hidden = true;
  $('card-prompt').hidden = true;
  document.querySelector('.rate.good').focus();
}

function renderFinished() {
  $('progress').hidden = true;
  if (!store.configured) {
    notice('Connect your vocabulary sheet', 'Open the LingoLens popup, sign in with Google and connect your Google Sheet. Your saved words will then appear here for review.');
    return;
  }
  if (store.byKey.size === 0) {
    notice('No words yet', 'Save a few words from YouTube, a PDF or any website, and they will appear here for review.');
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
  if (newLeft > 0) actions.push(button(`Learn ${Math.min(EXTRA_NEW, newLeft)} more new words`, () => buildSession({ moreNew: EXTRA_NEW }), true));
  actions.push(button('Close', () => window.close()));

  if (session.done === 0) {
    notice('Nothing to review right now', newLeft ? 'You have finished today\'s words. You can come back tomorrow, or learn a few more new words now.' : 'You are all caught up. Words come back here on the day they are due.', actions);
    return;
  }

  const tomorrow = [...store.byKey.values()].filter((e) => e.status === 'learning' && e.due && e.due <= todayStr(new Date(Date.now() + 86400000))).length;
  notice('Well done, that is all for now', '', actions);
  $('notice-text').replaceChildren(
    h('div', { class: 'stats' },
      h('div', null, h('strong', null, session.done), h('span', null, 'answers')),
      h('div', null, h('strong', null, session.fresh), h('span', null, 'new words')),
      h('div', null, h('strong', null, tomorrow), h('span', null, 'due tomorrow'))
    )
  );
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
    session.history.push({ key, previous: result.previous, wasNew: result.wasNew, counted: true, requeued });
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
    await send('RESTORE_REVIEW', { key: last.key, previous: last.previous, wasNew: last.wasNew, counted: last.counted });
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
  el.className = 'sync';
  if (!count) {
    el.textContent = store.configured ? 'All changes saved to your sheet' : '';
    return;
  }
  const changes = `${count} ${count === 1 ? 'change' : 'changes'}`;
  if (outbox.error && outbox.error.code !== 'BUSY') {
    el.classList.add('problem');
    el.textContent = `${changes} waiting. ${outbox.error.message}`;
    if (outbox.error.code !== 'AUTH') el.append(button('Try again', syncNow));
  } else {
    el.classList.add('waiting');
    el.textContent = `Saving ${changes} to your sheet`;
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

$('show').addEventListener('click', reveal);
$('known').addEventListener('click', markKnown);
$('undo').addEventListener('click', undo);
function listenToWord() {
  const entry = session.current && store.byKey.get(session.current);
  if (entry) say(entry.word);
}
$('listen-word').addEventListener('click', listenToWord);
$('card-ipa').addEventListener('click', listenToWord);
$('speak-word').hidden = !Recognition;
$('speak-word').addEventListener('click', practiseSpeaking);
$('clip-play').addEventListener('click', playClip);
for (const btn of document.querySelectorAll('.rate')) btn.addEventListener('click', () => rate(btn.dataset.rating));

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, textarea, select')) return;
  const key = event.key.toLowerCase();
  if ((key === ' ' || key === 'enter') && session.current && !session.revealed) {
    event.preventDefault();
    reveal();
  } else if (['1', '2', '3', '4'].includes(key) && session.revealed) {
    event.preventDefault();
    rate(['again', 'hard', 'good', 'easy'][Number(key) - 1]);
  } else if (key === 'k' && session.current) {
    markKnown();
  } else if (key === 'z') {
    undo();
  } else if (key === 'l' && session.current) {
    say(store.byKey.get(session.current)?.word);
  } else if (key === 's' && session.current && Recognition) {
    practiseSpeaking();
  } else if (key === 'c' && session.revealed && session.clip) {
    playClip();
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.outbox) renderSync();
});

store.onChange(() => {
  renderSync();
  // The first load, or the sheet was connected while this page was open.
  if (!session.started || (!session.current && session.done === 0)) buildSession();
  // Keep the labels right when a card that was just answered comes straight back.
  else if (session.current && !session.revealed && !session.busy) {
    if (store.byKey.has(session.current)) renderCard();
    else next();
  }
});

store.ready.then(() => {
  renderSync();
  if (!session.started) buildSession();
  // Pick up words saved or edited in the sheet since the cache was last loaded.
  if (store.configured) send('REFRESH_VOCAB', { maxAgeMs: 5 * 60_000 }).catch(() => {});
});
