/*
 * Bilingual stories page.
 *
 *   Library  write a new story with some saved words (Claude, with the learner's own API key, or in
 *            the learner's own AI chat by copy and paste), and open the stories written
 *            before, which are kept on this computer
 *   Reader   one story, each English sentence with its translation: side by side, or one language
 *            first with the other a click away. Saved words are marked, new words can be saved,
 *            and any words can be selected and saved with their sentence as the example.
 *
 * The page address says what is shown: #read=<story id> for a story, nothing for the library.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import { h, icon, send } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { createSaveForm } from '../ui/save-form.js';
import { speak } from '../ui/speak.js';
import { createPastePanel } from '../ui/claude-paste.js';
import { createAiSettings } from '../ui/ai-settings.js';
import { todayStr } from '../shared/srs.js';
import { hash, languageName } from '../shared/sentence-practice.js';
import {
  MAX_WORDS_PER_STORY,
  STORY_KINDS,
  STORY_LENGTHS,
  STORY_LEVELS,
  kindLabel,
  markRead,
  newWordIndex,
  pickStoryWords,
  recentWords,
  removeStory,
  sentenceParts,
  wordCount,
  wordsInStory,
} from '../shared/stories.js';

const $ = (id) => document.getElementById(id);
const store = createVocabStore();
const { normalizeTerm } = globalThis.LV;

const LIBRARY_KEY = 'stories';
const PREFS_KEY = 'storyPrefs'; // { kind, level, length, lang, mode }
const LANGUAGE_CHOICES = ['vi', 'ja', 'ko', 'zh-CN', 'th', 'id', 'es', 'fr', 'de', 'pt'];
const FIXABLE = new Set(['AI_OFF', 'AI_AUTH', 'AI_FORBIDDEN', 'AI_MODEL', 'AI_MODEL_ACCESS', 'AI_PERMISSION', 'AI_BILLING']);

let stories = [];
let prefs = { kind: 'story', level: 'B1', length: 'medium', lang: '', mode: 'both' };
let picked = []; // saved word keys for the next story
let seed = 0;
let writing = false;
let reading = null; // the story on screen
let ai = { saved: false, canUse: false, models: [] };

const entryOf = (key) => store.byKey.get(key) || null;
const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function toast(message, kind = '') {
  const el = $('toast');
  el.textContent = message;
  el.className = `toast${kind ? ` ${kind}` : ''}`;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 3500);
}

async function savePrefs() {
  await chrome.storage.local.set({ [PREFS_KEY]: prefs });
}

/* ---------- AI settings ---------- */

const aiSettings = createAiSettings({
  title: 'Write stories with AI',
  intro: 'Claude writes each story around your saved words and translates it sentence by sentence. A story is written only when you ask for one.',
  costKey: 'storyCost',
  savedText: () => 'Saved. You can ask Claude for a story now.',
  onChange: (status) => {
    ai = status;
    showWriteNote();
  },
});
$('ai-settings').addEventListener('click', () => aiSettings.open());

function showWriteNote() {
  const note = $('write-note');
  const model = (ai.models || []).find((m) => m.id === ai.model);
  if (!ai.saved || !ai.canUse) {
    $('write').textContent = 'Set up AI to write stories';
    note.textContent = 'Stories are written by Claude with your own API key, from Anthropic or Amazon Bedrock. Nothing is sent until you add a key and ask for a story. Without a key, you can ask your own AI chat, such as Claude, ChatGPT or Gemini, below.';
  } else {
    $('write').textContent = 'Write my story';
    const cost = model?.storyCost ? `, ${model.storyCost},` : ` in ${ai.service},`;
    note.textContent = model ? `Written by ${model.label}${cost} charged to ${ai.billedTo}.` : '';
  }
}

/* ---------- the library ---------- */

function storyItem(story) {
  let armed = false;
  const remove = h('button', { class: 'link danger', type: 'button' }, 'Delete');
  remove.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      remove.textContent = 'Click again to delete';
      setTimeout(() => {
        armed = false;
        remove.textContent = 'Delete';
      }, 3000);
      return;
    }
    await deleteStory(story.id);
  });
  const meta = [kindLabel(story.kind), story.level, `${wordCount(story)} words`, shortDate(story.created)].join(' · ');
  return h(
    'li',
    { class: 'story-item', 'data-id': story.id },
    h(
      'button',
      { class: 'story-open', type: 'button', onclick: () => (location.hash = `read=${story.id}`) },
      h('span', { class: 'story-item-title', lang: 'en' }, story.title.en, story.lastRead ? null : h('span', { class: 'badge' }, 'New')),
      story.title.tr ? h('span', { class: 'story-item-tr', lang: story.lang }, story.title.tr) : null,
      h('span', { class: 'story-item-meta' }, meta)
    ),
    remove
  );
}

function renderLibrary() {
  $('story-list').replaceChildren(...stories.map(storyItem));
  $('library-empty').hidden = stories.length > 0;
}

async function deleteStory(id) {
  stories = removeStory(stories, id);
  await chrome.storage.local.set({ [LIBRARY_KEY]: stories });
  renderLibrary();
  toast('The story was deleted.');
}

/* ---------- writing a new story ---------- */

function fillSelect(select, options, value) {
  select.replaceChildren(...options.map(({ id, label }) => h('option', { value: id }, label)));
  select.value = options.some((o) => o.id === value) ? value : options[0].id;
}

function wordChip(key) {
  const entry = entryOf(key);
  return h(
    'span',
    { class: 'word-chip', title: entry?.meaning || null },
    h('span', null, entry?.word || key),
    h('button', { class: 'chip-x', type: 'button', 'aria-label': `Leave out ${entry?.word || key}`, onclick: () => setPicked(picked.filter((k) => k !== key)) }, '×')
  );
}

function setPicked(keys) {
  picked = [...new Set(keys)].filter((key) => store.byKey.has(key)).slice(0, MAX_WORDS_PER_STORY);
  const chips = $('word-chips');
  chips.replaceChildren(...picked.map(wordChip));
  if (!picked.length) chips.append(h('span', { class: 'muted small' }, 'No words chosen. Choose other words, or add a saved word.'));
  $('write').disabled = writing || !picked.length;
}

async function practiceStats() {
  const { sentencePractice } = await chrome.storage.local.get('sentencePractice');
  return sentencePractice?.stats || {};
}

async function chooseWords({ fresh = false } = {}) {
  const exclude = fresh ? new Set(picked) : new Set();
  const options = { stats: await practiceStats(), today: todayStr(), recent: recentWords(stories), seed: hash(todayStr()) + seed };
  let keys = pickStoryWords([...store.byKey.values()], { ...options, exclude });
  if (keys.length < 3) keys = pickStoryWords([...store.byKey.values()], options); // too few words left to choose others
  setPicked(keys);
}

function showBuilder() {
  const empty = $('builder-empty');
  let message = '';
  if (!store.configured) message = 'Connect your vocabulary sheet first: open the LingoLens popup, sign in with Google and connect your Google Sheet.';
  else if (!store.byKey.size) message = 'Save a few words from YouTube, Udemy, a PDF or any website first. Your stories are built around them.';
  empty.textContent = message;
  empty.hidden = !message;
  $('builder-form').hidden = !!message;
  $('saved-words').replaceChildren(...[...store.byKey.values()].map((e) => h('option', { value: e.word })));
}

/** The story the learner asks for, from the form (see storyRequest in ai-story.js). */
function storyInput() {
  return {
    lang: $('lang').value,
    kind: $('kind').value,
    level: $('level').value,
    length: $('length').value,
    topic: $('topic').value.trim(),
    words: picked.map((key) => {
      const entry = entryOf(key) || { key, word: key };
      return { key, word: entry.word || key, type: entry.type || '', meaning: entry.meaning || '' };
    }),
  };
}

/** A new story is in the library: open it. */
function openNewStory(story) {
  stories = [story, ...stories.filter((s) => s.id !== story.id)];
  $('topic').value = '';
  seed += 1;
  location.hash = `read=${story.id}`;
}

async function write() {
  if (writing) return;
  if (!ai.saved || !ai.canUse) {
    aiSettings.open();
    return;
  }
  const input = storyInput();
  writing = true;
  $('write').disabled = true;
  $('writing').hidden = false;
  $('write-error').hidden = true;
  try {
    openNewStory(await send('AI_STORY', { input }));
  } catch (err) {
    const box = $('write-error');
    box.replaceChildren(`${err.message} `, FIXABLE.has(err.code) ? h('button', { class: 'link', type: 'button', onclick: () => aiSettings.open() }, 'Open the AI settings') : null);
    box.hidden = false;
  } finally {
    writing = false;
    $('writing').hidden = true;
    $('write').disabled = !picked.length;
  }
}

/* The story asked for in the learner's own AI chat. The request is kept as it was copied, so
 * the story is listed with the words it was written for, even if the form changed meanwhile. */
let pasteInput = null;
const paste = createPastePanel({
  id: 'paste-story-panel',
  readLabel: 'Add the story',
  getPrompt: async () => {
    const input = storyInput();
    const prompt = await send('AI_STORY_PROMPT', { input });
    pasteInput = input;
    return prompt;
  },
  onReply: async (reply) => {
    if (!pasteInput) throw new Error('Please copy the request first, so LingoLens knows which words the story is for.');
    const story = await send('AI_STORY_PASTE', { input: pasteInput, reply });
    pasteInput = null;
    $('paste-story').open = false;
    paste.reset();
    openNewStory(story);
  },
});
$('paste-story-slot').replaceWith(paste.el);

/* ---------- reading a story ---------- */

const trName = () => languageName(reading?.lang || prefs.lang || 'vi');

function wordMark(part, sentence) {
  if (!part.key) return part.text;
  const mark = h('mark', { class: part.fresh ? 'fresh' : 'saved', tabindex: '0', 'data-key': part.key }, part.text);
  mark.addEventListener('click', (event) => {
    event.stopPropagation();
    showWordPop(mark, part, sentence);
  });
  return mark;
}

function englishLine(sentence, newIndex) {
  return sentenceParts(sentence.en, store.phraseIndex, newIndex).map((part) => wordMark(part, sentence.en));
}

function renderStory() {
  const story = reading;
  const mode = prefs.mode;
  const newIndex = newWordIndex(story, (word) => !!store.find(word) || !!store.baseOf(word));
  const body = $('story-body');
  body.className = `story-body mode-${mode}`;
  const blocks = story.paragraphs.map((paragraph) => {
    const speaker = paragraph.speaker ? h('div', { class: 'speaker' }, paragraph.speaker) : null;
    if (mode === 'both') {
      return h(
        'div',
        { class: 'para' },
        speaker,
        paragraph.sentences.map((s) =>
          h('div', { class: 'pair' }, h('p', { class: 'en', lang: 'en', 'data-say': s.en, title: 'Click to listen' }, englishLine(s, newIndex)), h('p', { class: 'tr', lang: story.lang }, s.tr))
        )
      );
    }
    // One language first: each sentence opens its translation under it.
    const first = mode === 'en' ? 'en' : 'tr';
    return h(
      'div',
      { class: 'para flow' },
      speaker,
      h(
        'p',
        { class: 'flow-text' },
        paragraph.sentences.map((s) => {
          const shown = first === 'en' ? h('span', { class: 'en', lang: 'en' }, englishLine(s, newIndex)) : h('span', { class: 'tr', lang: story.lang }, s.tr);
          const hidden = first === 'en' ? h('span', { class: 'reveal tr', lang: story.lang }, s.tr) : h('span', { class: 'reveal en', lang: 'en' }, englishLine(s, newIndex));
          return h('span', { class: 'sentence', tabindex: '0', role: 'button', 'aria-expanded': 'false', 'data-say': s.en }, shown, ' ', hidden, ' ');
        })
      )
    );
  });
  body.replaceChildren(...blocks);
  for (const button of document.querySelectorAll('#modes button')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  $('mode-help').textContent =
    mode === 'both'
      ? 'Click an English sentence to hear it. Select any words to save them with their sentence.'
      : mode === 'en'
        ? `Click a sentence to see it in ${trName()}. Select any words to save them.`
        : 'Read it in your language first, then click a sentence to see how it is said in English.';
  renderWordLists();
}

function renderWordLists() {
  const story = reading;
  const { used, missing } = wordsInStory(story, [...store.byKey.values()]);
  const savedRows = [...used, ...missing].map((key) => {
    const entry = entryOf(key);
    return h('li', null, h('strong', { lang: 'en' }, entry?.word || key), entry?.type ? h('span', { class: 'type' }, entry.type) : null, h('span', { lang: story.lang }, entry?.meaning || ''), missing.includes(key) ? h('span', { class: 'tag' }, 'not in the text') : null);
  });
  $('saved-list').replaceChildren(...(savedRows.length ? savedRows : [h('li', { class: 'muted' }, 'This story has none of your saved words.')]));
  const newRows = story.newWords.map((w) => {
    const saved = !!store.find(w.word);
    return h(
      'li',
      null,
      h('strong', { lang: 'en' }, w.word),
      w.type ? h('span', { class: 'type' }, w.type) : null,
      h('span', { lang: story.lang }, w.meaning),
      saved ? h('span', { class: 'tag' }, 'saved') : h('button', { class: 'link', type: 'button', onclick: (event) => openSaveForm(w.word, sentenceWith(w.word), event.currentTarget.getBoundingClientRect()) }, 'Save')
    );
  });
  $('new-list').replaceChildren(...newRows);
  $('new-box').hidden = !newRows.length;
}

/** The first English sentence of the story that has the word in it, as the example to save. */
function sentenceWith(word) {
  const key = normalizeTerm(word);
  const sentences = reading.paragraphs.flatMap((p) => p.sentences);
  return (sentences.find((s) => normalizeTerm(s.en).includes(key)) || sentences[0]).en;
}

const storiesRead = new Set(); // day and story, so one story counts once a day while this page is open

async function openStory(id) {
  const story = stories.find((s) => s.id === id);
  if (!story) {
    location.hash = '';
    toast('This story is no longer in your library.');
    return;
  }
  stopListening();
  reading = story;
  // Reading a story counts once a day for the streak and the daily goal.
  const readKey = `${todayStr()}|${story.id}`;
  if (!storiesRead.has(readKey)) {
    storiesRead.add(readKey);
    send('PRACTICE_DONE').catch(() => {});
  }
  $('story-kind').textContent = kindLabel(story.kind);
  $('story-level').textContent = story.level;
  $('story-title').textContent = story.title.en;
  $('story-title-tr').textContent = story.title.tr;
  $('story-title-tr').lang = story.lang;
  $('story-meta').textContent = [`${wordCount(story)} words`, `English and ${languageName(story.lang)}`, story.topic ? `Topic: ${story.topic}` : '', `written by ${story.model || 'Claude'} on ${shortDate(story.created)}`].filter(Boolean).join(' · ');
  document.querySelector('#modes [data-mode="tr"]').textContent = `${languageName(story.lang)} first`;
  renderStory();
  $('library-view').hidden = true;
  $('reader-view').hidden = false;
  window.scrollTo(0, 0);
  if (!story.lastRead || story.lastRead.slice(0, 10) !== todayStr()) {
    stories = markRead(stories, id);
    reading = stories.find((s) => s.id === id);
    await chrome.storage.local.set({ [LIBRARY_KEY]: stories });
  }
}

function showLibrary() {
  stopListening();
  hidePopups();
  reading = null;
  renderLibrary();
  $('reader-view').hidden = true;
  $('library-view').hidden = false;
}

function route() {
  $('loading').hidden = true;
  const id = location.hash.match(/^#read=([\w-]+)$/)?.[1];
  if (id) openStory(id);
  else showLibrary();
}

/* ---------- listening ---------- */

let listening = false;

function englishVoice() {
  const voices = globalThis.speechSynthesis?.getVoices() || [];
  return voices.find((v) => v.lang === 'en-US') || voices.find((v) => /^en/i.test(v.lang)) || null;
}

function stopListening() {
  if (!listening) return;
  listening = false;
  globalThis.speechSynthesis?.cancel();
  $('listen').textContent = 'Listen';
  document.querySelectorAll('.speaking').forEach((el) => el.classList.remove('speaking'));
}

/** Reads the English sentences one after another, marking the one being read. */
function listen() {
  if (listening) return stopListening();
  const synth = globalThis.speechSynthesis;
  const voice = englishVoice();
  const lines = [...document.querySelectorAll('#story-body [data-say]')];
  if (!synth || !voice) {
    // No English voice in this browser: read the first sentence with the online voice instead.
    speak(lines[0]?.dataset.say || '').catch((err) => toast(err.message, 'problem'));
    return;
  }
  listening = true;
  $('listen').textContent = 'Stop';
  synth.cancel();
  lines.forEach((line, i) => {
    const utterance = new SpeechSynthesisUtterance(line.dataset.say);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.92;
    utterance.addEventListener('start', () => {
      document.querySelectorAll('.speaking').forEach((el) => el.classList.remove('speaking'));
      line.classList.add('speaking');
      line.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    if (i === lines.length - 1) utterance.addEventListener('end', stopListening);
    synth.speak(utterance);
  });
}

/* ---------- words: the meaning pop up, and saving ---------- */

const form = createSaveForm({
  store,
  dismissOutside: true,
  exampleLabel: 'Sentence from the story',
  onSaved: (_result, message, kind) => {
    toast(message, kind);
    if (reading) renderStory();
  },
});
$('form-layer').append(form.el);

function place(el, rect, gap = 10) {
  const { left, top } = globalThis.LV.placeCard({ anchor: rect, card: { width: el.offsetWidth, height: el.offsetHeight }, width: innerWidth, height: innerHeight, minTop: 64, gap });
  el.style.top = `${top}px`;
  el.style.left = `${left}px`;
}

let formAnchor = null;
function openSaveForm(term, example, rect) {
  hidePopups();
  formAnchor = rect;
  form.open({ term, example, source: '' });
  place(form.el, rect);
}
new ResizeObserver(() => form.isOpen() && formAnchor && place(form.el, formAnchor)).observe(form.el);

function hidePopups() {
  $('word-pop').hidden = true;
  $('save-bubble').hidden = true;
}

function showWordPop(mark, part, sentence) {
  const pop = $('word-pop');
  const fresh = part.fresh ? reading.newWords.find((w) => normalizeTerm(w.word) === part.key) : null;
  const entry = fresh ? null : entryOf(part.key);
  const word = fresh?.word || entry?.word || part.text;
  pop.replaceChildren(
    h('div', { class: 'pop-head' }, h('strong', { lang: 'en' }, word), (fresh || entry)?.type ? h('span', { class: 'type' }, (fresh || entry).type) : null),
    h('div', { class: 'pop-meaning', lang: reading.lang }, (fresh || entry)?.meaning || 'No meaning saved yet'),
    h('div', { class: 'pop-actions' },
      h('button', { class: 'link', type: 'button', onclick: () => speak(word).catch((err) => toast(err.message, 'problem')) }, 'Listen'),
      fresh ? h('button', { class: 'btn small primary', type: 'button', onclick: () => openSaveForm(word, sentence, mark.getBoundingClientRect()) }, 'Save to my words') : h('span', { class: 'tag' }, 'one of your saved words')
    )
  );
  pop.hidden = false;
  place(pop, mark.getBoundingClientRect(), 8);
}

/** The words selected inside one English sentence, with that sentence, or null. */
function selectedEnglish() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const text = selection.toString().replace(/\s+/g, ' ').trim();
  const words = text.split(' ').filter(Boolean).length;
  if (!text || words > 6) return null;
  const range = selection.getRangeAt(0);
  const line = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest?.('.en');
  const say = line?.closest('[data-say]')?.dataset.say || line?.dataset.say;
  if (!line || !say) return null;
  return { text: text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''), sentence: say, rect: range.getBoundingClientRect(), lines: range.getClientRects() };
}

$('save-bubble').append(icon(globalThis.LV.SAVE_ICON, 20));

document.addEventListener('mouseup', (event) => {
  if (!reading || event.button !== 0 || event.target.closest('.word-pop, .save-bubble, .sf-card')) return;
  const point = { x: event.clientX, y: event.clientY };
  setTimeout(() => {
    const picked = selectedEnglish();
    const bubble = $('save-bubble');
    if (!picked?.text) {
      bubble.hidden = true;
      return;
    }
    bubble.hidden = false;
    bubble.onclick = () => {
      window.getSelection()?.removeAllRanges();
      openSaveForm(picked.text, picked.sentence, picked.rect);
    };
    // The round save button, just under the selected line and next to where the mouse was released.
    const spot = globalThis.LV.placeSaveButton({ lines: [...(picked.lines || [picked.rect])], point, width: innerWidth, height: innerHeight, minTop: 64 });
    bubble.style.left = `${spot.left}px`;
    bubble.style.top = `${spot.top}px`;
  });
});

$('story-body').addEventListener('click', (event) => {
  if (!window.getSelection()?.isCollapsed) return; // a selection to save, not a click
  $('word-pop').hidden = true;
  if (prefs.mode === 'both') {
    const line = event.target.closest('.en[data-say]');
    if (line) speak(line.dataset.say).catch((err) => toast(err.message, 'problem'));
    return;
  }
  const sentence = event.target.closest('.sentence');
  if (!sentence) return;
  const open = sentence.classList.toggle('open');
  sentence.setAttribute('aria-expanded', String(open));
});
$('story-body').addEventListener('keydown', (event) => {
  const sentence = event.target.closest?.('.sentence');
  if (sentence && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    sentence.click();
  }
});

document.addEventListener('mousedown', (event) => {
  if (!event.target.closest('.word-pop, mark, .save-bubble')) $('word-pop').hidden = true;
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (form.isOpen()) form.handleKey?.(event);
  hidePopups();
});
window.addEventListener('scroll', hidePopups, { passive: true });

/* ---------- events ---------- */

for (const button of document.querySelectorAll('#modes button')) {
  button.addEventListener('click', async () => {
    prefs.mode = button.dataset.mode;
    stopListening();
    renderStory();
    await savePrefs();
  });
}
$('listen').addEventListener('click', listen);
$('back').addEventListener('click', () => (location.hash = ''));
$('again').addEventListener('click', () => {
  const story = reading;
  location.hash = '';
  $('kind').value = story.kind;
  setPicked(story.words);
  $('builder').scrollIntoView({ block: 'start' });
});
$('delete-story').addEventListener('click', async () => {
  const id = reading?.id;
  if (!id) return;
  location.hash = '';
  await deleteStory(id);
});
$('shuffle').addEventListener('click', () => {
  seed += 1;
  chooseWords({ fresh: true });
});
$('add-word-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('add-word');
  const entry = store.find(input.value) || store.baseOf(input.value);
  if (!entry) {
    toast('That word is not in your saved words. Save it first, then add it here.', 'problem');
    return;
  }
  if (picked.length >= MAX_WORDS_PER_STORY) {
    toast(`A story can use up to ${MAX_WORDS_PER_STORY} saved words.`, 'problem');
    return;
  }
  setPicked([...picked, entry.key]);
  input.value = '';
});
$('write').addEventListener('click', write);
for (const id of ['kind', 'level', 'length', 'lang']) {
  $(id).addEventListener('change', async () => {
    prefs[id] = $(id).value;
    await savePrefs();
  });
}
window.addEventListener('hashchange', route);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[LIBRARY_KEY]) return;
  stories = changes[LIBRARY_KEY].newValue || [];
  if (!reading) renderLibrary();
});
store.onChange(() => {
  showBuilder();
  if (reading) renderStory();
});

/* ---------- start ---------- */

(async () => {
  const [, , stored] = await Promise.all([store.ready, aiSettings.load(), chrome.storage.local.get([LIBRARY_KEY, PREFS_KEY])]);
  stories = stored[LIBRARY_KEY] || [];
  prefs = { ...prefs, ...(stored[PREFS_KEY] || {}) };
  const mine = store.settings.meaningLang;
  if (!prefs.lang) prefs.lang = mine && mine !== 'en' ? mine : 'vi';
  fillSelect($('kind'), STORY_KINDS, prefs.kind);
  fillSelect($('level'), STORY_LEVELS.map((l) => ({ id: l, label: l })), prefs.level);
  fillSelect($('length'), STORY_LENGTHS.map((l) => ({ id: l.id, label: `${l.label} (${l.about} words)` })), prefs.length);
  fillSelect($('lang'), LANGUAGE_CHOICES.map((code) => ({ id: code, label: languageName(code) })), prefs.lang);
  showBuilder();
  await chooseWords();
  route();
})().catch((err) => {
  $('loading').textContent = `Bilingual stories could not open: ${err.message}`;
});
