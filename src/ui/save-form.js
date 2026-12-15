/*
 * Reusable "Save to vocabulary" form for extension pages (PDF reader and side panel).
 *
 * The example sentence is shown as clickable words: click a word, drag across several
 * words, or Shift+click to change what is saved. "Edit" switches the example to a text box.
 *
 * A form opened without a word holds a longer passage to read: the passage and its translation come
 * first, and the boxes for a word appear once the learner picks one. The word is then saved with its
 * own sentence, not with the whole passage. Google translates each sentence by itself, so "Translate
 * with AI" offers a translation that fits the text around the passage, with the learner's own key.
 * Only LingoLens's own pages may use that key, so on a website the passage moves to the side panel.
 * That answer also brings a few phrases worth learning, each with a Save button of its own.
 */
import '../shared/common.js';
import { h, icon, ICONS, send } from './dom.js';
import { findTerm, isPassage, sentenceWith, tidyTerm, tokenizeSentence } from '../shared/text-tools.js';
import { speak } from './speak.js';

const { normalizeTerm, formatIpa, DEFAULT_SETTINGS, WORD_TYPES } = globalThis.LV;
const OWN_PAGE = location.protocol === 'chrome-extension:';
const SIMPLE_POS = new Set(['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection']);

export function resultMessage(result, fallbackWord) {
  const word = result?.word || fallbackWord;
  switch (result?.status) {
    case 'created':
      return [`Saved "${word}" to your sheet.`, 'ok'];
    case 'updated':
      return [
        `Added a new example to "${word}"${result.meaningChanged ? ' and updated its meaning' : ''}. It now has ${result.exampleCount} example${result.exampleCount === 1 ? '' : 's'}.`,
        'ok',
      ];
    case 'edited':
      return [`Updated the meaning of "${word}" in your sheet.`, 'ok'];
    case 'duplicate':
      return [`"${word}" already has this example, so nothing changed.`, 'info'];
    case 'queued':
      return result.reason === 'auth'
        ? [`"${word}" is saved on this computer. Please sign in again from the LingoLens popup, and it will be added to your sheet.`, 'info']
        : [`You seem to be offline, so "${word}" is saved on this computer. It will be added to your sheet automatically.`, 'info'];
    default:
      return [`"${word}" is already in your sheet.`, 'info'];
  }
}

function guessType(pos, term) {
  if (!pos) return '';
  if (term.includes(' ')) return pos === 'verb' ? 'phrasal verb' : '';
  return SIMPLE_POS.has(pos) ? pos : '';
}

const SPEAKER_ICON = 'M11 5 6 9H3v6h3l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13';
const SUGGESTIONS_SHOWN = 3; // the rest wait behind a "more" chip, to keep the form small

/* Meanings typed into a form that was closed without saving (a click outside it, or Esc), by word, so reopening the word brings them back. */
const drafts = new Map();
const MAX_DRAFTS = 30;

export function createSaveForm({ store, embedded = false, dismissOutside = false, exampleLabel = 'Example', onClose, onSaved } = {}) {
  // Tells the background which lookups belong to this form, so it can stop the stale ones. (crypto.randomUUID is missing on http pages.)
  const formId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const s = {
    open: false,
    source: '',
    example: '',
    tokens: [],
    editing: false,
    meaningTouched: false,
    typeTouched: false,
    draft: null,
    existing: null,
    lookedUp: null,
    lookupTimer: null,
    lookupSeq: 0,
    relatedSeq: 0,
    translateSeq: 0,
    passage: false, // a longer passage to read and translate, laid out for that
    picking: true, // the boxes for a word are shown (in a passage: once a word is picked)
    context: null, // what surrounds the example, for the AI translation
    askFirst: false, // never start the AI translation without a click in this form
    saving: false,
    phraseButtons: [], // the Save buttons of the phrases worth learning: { button, word, state }
    pick: null,
    unlocked: false, // the learner chose Edit to change a saved meaning
    lastKey: '',
    allSuggestions: false,
    suggestionChips: [],
    ipa: { term: '', text: '' }, // the IPA found by the last lookup, and the word it belongs to
  };

  const status = h('div', { class: 'sf-status' });
  const word = h('input', { class: 'sf-input sf-word', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Pick a word in the example', 'aria-label': 'Word or phrase' });
  const type = h('select', { class: 'sf-input sf-type', 'aria-label': 'Type', title: 'The type of this word or phrase' }, h('option', { value: '' }, 'Choose type'), WORD_TYPES.map((t) => h('option', { value: t }, t)));
  const phonetic = h('span', { class: 'sf-phonetic', title: 'Pronunciation in the International Phonetic Alphabet. It is saved with the word.' });
  const meaning = h('textarea', { class: 'sf-input', rows: 2, placeholder: 'Meaning', 'aria-label': 'Meaning' });
  const suggest = h('div', { class: 'sf-suggest' });
  const related = h('div', { class: 'sf-related', hidden: true });
  const exampleView = h('div', { class: 'sf-example', 'aria-label': exampleLabel, title: `${exampleLabel}. Click or drag across words to change what you save.` });
  const exampleEdit = h('textarea', { class: 'sf-input', rows: 3, hidden: true, placeholder: 'Paste or type the sentence where you found this word' });
  const editToggle = h('button', { class: 'sf-link', type: 'button', title: 'Edit the example sentence' }, 'Edit');
  const listenExample = h('button', { class: 'sf-link', type: 'button', title: 'Read the example aloud' }, 'Listen');
  const translateLink = h('button', { class: 'sf-link', type: 'button', title: 'Translate the example into your language' }, 'Translate');
  const translationText = h('div', { class: 'sf-translation-text', role: 'status' });
  const translationNote = h('div', { class: 'sf-muted', role: 'status', hidden: true });
  const aiLink = h('button', { class: 'sf-link sf-ai', type: 'button' }, 'Translate with AI');
  aiLink.title = OWN_PAGE
    ? 'Translate this again to fit the text around it, with your own AI key'
    : 'Open this in the LingoLens side panel, where your own AI key can translate it to fit the text around it';
  const aiAlways = h('input', { type: 'checkbox' });
  const aiAlwaysLabel = h('label', { class: 'sf-always', title: 'In the PDF reader, the text reader and the side panel. Each translation is one request with your own AI key, which your account pays for', hidden: true }, aiAlways, 'Do this for every long selection');
  const phraseList = h('ul', { class: 'sf-phrase-list' });
  const phraseError = h('div', { class: 'sf-error', role: 'alert', hidden: true });
  const phrases = h('div', { class: 'sf-phrases', hidden: true }, h('div', { class: 'sf-phrases-title' }, 'Phrases worth learning'), phraseList, phraseError);
  const exampleTranslation = h('div', { class: 'sf-translation', hidden: true }, translationText, translationNote, h('div', { class: 'sf-translation-tools' }, aiLink, aiAlwaysLabel), phrases);
  const speakWord = h('button', { class: 'sf-icon-btn sf-speak', type: 'button', title: 'Listen to the word' }, icon(SPEAKER_ICON, 16));
  const editMeaning = h('button', { class: 'sf-link', type: 'button', hidden: true, title: 'Change the meaning and type saved in your sheet' }, 'Edit');
  const error = h('div', { class: 'sf-error', role: 'alert', hidden: true });
  const saveButton = h('button', { class: 'sf-btn primary', type: 'button', title: 'Enter in the word box, or Ctrl+Enter, also saves' }, 'Save word');

  const passageTitle = h('span', { class: 'sf-title' }, 'Selected text');
  const head = h('header', { class: 'sf-head' }, passageTitle, h('button', { class: 'sf-icon-btn', type: 'button', title: 'Close (Esc)', onclick: () => close() }, icon(ICONS.close, 16)));
  const reading = h('div', { class: 'sf-reading' }, exampleView, exampleEdit, exampleTranslation, h('div', { class: 'sf-tools' }, listenExample, translateLink, editToggle));
  const typeWord = h('button', { class: 'sf-link', type: 'button' }, 'type it yourself');
  const pickHint = h('div', { class: 'sf-muted sf-hint', hidden: true }, 'To save a word, click it in the text, drag across a phrase, or ', typeWord, '.');
  const savedHint = h('div', { class: 'sf-muted sf-hint', hidden: true }, 'The word is saved with the underlined sentence.');
  const fields = h('div', { class: 'sf-fields' }, h('div', { class: 'sf-pron' }, speakWord, phonetic, type), status, meaning, suggest, related);
  const foot = h('footer', { class: 'sf-foot' }, saveButton);

  // Compact on purpose: it opens on top of the video, so it shows only what is needed to save a word.
  const el = h(
    'section',
    { class: `sf-card${embedded ? ' sf-embedded' : ''}`, hidden: true, tabindex: '-1', 'aria-label': 'Save to vocabulary' },
    head,
    pickHint,
    savedHint,
    fields,
    error,
    foot
  );

  /* ---------- helpers ---------- */

  function setType(value) {
    if (value && ![...type.options].some((o) => o.value === value)) type.append(h('option', { value }, value));
    type.value = value || '';
  }

  function setStatus(kind, text) {
    status.className = `sf-status ${kind}`;
    status.textContent = text;
  }

  /** Short links shown after the status text, such as "Edit" and "Mark as known". */
  function addStatusLinks(...links) {
    for (const link of links.filter((l) => l && !l.hidden)) status.append(h('span', { class: 'sf-dot', 'aria-hidden': 'true' }, '·'), link);
  }

  /** "Mark as known" stops reviewing a word and softens its highlight. The same button undoes it. */
  function knownToggle(existing) {
    const known = existing.status === 'known';
    const btn = h('button', { class: 'sf-link sf-known', type: 'button', title: known ? 'Bring this word back into your reviews' : 'Stop reviewing this word and soften its highlight' },
      known ? 'Review again' : 'Mark as known');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await send('SET_STATUS', { key: existing.key, status: known ? 'learning' : 'known' });
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
      }
    });
    return btn;
  }

  function showError(message) {
    error.textContent = message;
    error.hidden = !message;
  }

  /** A passage is read first, so it comes before the boxes for a word. With a word, its example comes after them. */
  function layOut() {
    el.classList.toggle('sf-passage', s.passage);
    el.setAttribute('aria-label', s.passage ? 'Translation of the selected text' : 'Save to vocabulary');
    passageTitle.hidden = !s.passage;
    if (s.passage) {
      head.after(reading);
      fields.prepend(word);
    } else {
      head.prepend(word);
      fields.after(reading);
    }
    showPicking(!s.passage || !!word.value);
  }

  function showPicking(on) {
    s.picking = on;
    pickHint.hidden = on;
    fields.hidden = !on;
    foot.hidden = !on;
  }

  const currentExample = () => (s.editing ? exampleEdit.value : s.example).replace(/\s+/g, ' ').trim();

  /** The example saved with the word: in a passage, only the sentence that holds it. */
  function savedExample() {
    const text = currentExample();
    return s.passage && word.value.trim() ? sentenceWith(text, word.value, s.pick?.start) : text;
  }

  /* ---------- example as clickable words ---------- */

  function renderExample() {
    exampleView.hidden = s.editing;
    exampleEdit.hidden = !s.editing;
    editToggle.textContent = s.editing ? 'Done' : 'Edit';
    editToggle.hidden = !s.editing && !s.example;
    hideTranslation();
    refreshExampleTools();
    if (s.editing) return;
    s.tokens = tokenizeSentence(s.example);
    s.pick = null;
    const fragment = document.createDocumentFragment();
    s.tokens.forEach((token, i) => {
      if (i) fragment.append(' ');
      fragment.append(h('span', { class: 'sf-tok', 'data-i': i }, token.raw));
    });
    exampleView.replaceChildren(fragment);
    markTerm();
  }

  /** Highlights the current word or phrase inside the example. */
  function markTerm() {
    if (s.editing) return;
    const from = findTerm(s.tokens, word.value, s.pick?.start);
    const count = normalizeTerm(word.value).split(' ').filter(Boolean).length;
    // In a passage, the sentence that will be saved is underlined.
    const saved = s.passage && from >= 0 ? tokenizeSentence(savedExample()).map((t) => t.raw) : [];
    const partial = saved.length > 0 && saved.length < s.tokens.length;
    let first = -1;
    if (partial) for (let i = Math.max(0, from - saved.length + 1); i <= from && first < 0; i++) if (saved.every((raw, k) => s.tokens[i + k]?.raw === raw)) first = i;
    savedHint.hidden = first < 0;
    for (const span of exampleView.children) {
      const i = Number(span.dataset.i);
      span.classList.toggle('sel', from >= 0 && i >= from && i < from + count);
      span.classList.toggle('kept', first >= 0 && i >= first && i < first + saved.length);
    }
  }

  function applyPick() {
    const { start, end } = s.pick;
    if (!s.picking) showPicking(true);
    word.value = tidyTerm(s.tokens.slice(start, end + 1).map((t) => t.raw).join(' '));
    if (!s.typeTouched && !s.existing) setType(word.value.includes(' ') ? 'collocation' : '');
    onWordChanged();
  }

  exampleView.addEventListener('mousedown', (event) => {
    const span = event.target.closest('.sf-tok');
    if (!span || event.button !== 0) return;
    event.preventDefault();
    const i = Number(span.dataset.i);
    if (event.shiftKey && s.pick) s.pick = { anchor: s.pick.anchor, start: Math.min(s.pick.anchor, i), end: Math.max(s.pick.anchor, i), dragging: true };
    else s.pick = { anchor: i, start: i, end: i, dragging: true };
    applyPick();
  });
  exampleView.addEventListener('mouseover', (event) => {
    const span = event.target.closest('.sf-tok');
    if (!span || !s.pick?.dragging) return;
    const i = Number(span.dataset.i);
    s.pick.start = Math.min(s.pick.anchor, i);
    s.pick.end = Math.max(s.pick.anchor, i);
    applyPick();
  });
  window.addEventListener('mouseup', () => {
    if (s.pick) s.pick.dragging = false;
  });

  typeWord.addEventListener('click', () => {
    showPicking(true);
    word.focus();
  });

  editToggle.addEventListener('click', () => {
    if (s.editing) s.example = exampleEdit.value.replace(/\s+/g, ' ').trim();
    else exampleEdit.value = s.example;
    s.editing = !s.editing || !s.example;
    renderExample();
    if (s.editing) exampleEdit.focus();
    else scheduleLookup(0); // the meaning follows the edited sentence
  });
  exampleEdit.addEventListener('input', () => refreshExampleTools());

  /* ---------- listen and translate ---------- */

  const say = (text) => speak(text).catch((err) => showError(err.message));
  speakWord.addEventListener('click', () => say(word.value));
  listenExample.addEventListener('click', () => say(currentExample()));

  function refreshExampleTools() {
    const lang = store.settings.meaningLang || 'en';
    translateLink.hidden = lang === 'en' || !currentExample();
    listenExample.hidden = !currentExample();
  }

  function hideTranslation() {
    s.translateSeq += 1;
    exampleTranslation.hidden = true;
    showPhrases([]);
  }

  function showNote(text) {
    translationNote.textContent = text;
    translationNote.hidden = !text;
  }

  function showAlways() {
    aiAlways.checked = !!store.settings.aiTranslate;
    aiAlwaysLabel.hidden = false;
  }

  /** The free translation of the example. It has its own counter, so it never stops a word lookup. */
  async function translateExample() {
    const text = currentExample();
    if (!text) return;
    const seq = ++s.translateSeq;
    exampleTranslation.hidden = false;
    translationText.textContent = 'Translating';
    showNote('');
    aiLink.hidden = true;
    aiAlwaysLabel.hidden = true;
    showPhrases([]);
    let shown;
    try {
      const [translated] = await send('TRANSLATE', { texts: [text], lang: store.settings.meaningLang });
      shown = translated || 'No translation was returned.';
    } catch (err) {
      shown = err.message;
    }
    if (seq !== s.translateSeq || !s.open) return;
    translationText.textContent = shown;
    aiLink.hidden = false;
    aiLink.disabled = false;
  }

  /** The phrases worth learning that came with an AI translation of text. Each is saved with its own sentence, and the form stays open. */
  function showPhrases(list, text = '') {
    phraseError.hidden = true;
    s.phraseButtons = list.map((phrase) => {
      const example = sentenceWith(text, phrase.quote);
      const item = { word: phrase.word, state: '', button: h('button', { class: 'sf-link', type: 'button', title: `Save with the sentence: ${example}` }) };
      item.button.addEventListener('click', () => savePhrase(item, { word: phrase.word, meaning: phrase.meaning, type: phrase.type, example, source: s.source }));
      return item;
    });
    phraseList.replaceChildren(...list.map((phrase, i) => h('li', null, h('div', null, h('b', null, phrase.word), ' ', h('span', { class: 'sf-muted' }, phrase.type), h('div', null, phrase.meaning)), s.phraseButtons[i].button)));
    phrases.hidden = !list.length;
    showPhraseButtons();
  }

  function showPhraseButtons() {
    for (const { button, word, state } of s.phraseButtons) {
      button.textContent = state || (store.find(word) ? 'Add example' : 'Save');
      button.setAttribute('aria-label', `${button.textContent}: ${word}`);
      button.disabled = !!state;
    }
  }

  async function savePhrase(item, entry) {
    el.focus({ preventScroll: true }); // the button is disabled now, and Esc must still reach the form
    item.state = 'Saving';
    showPhraseButtons();
    phraseError.hidden = true;
    try {
      const result = await send('SAVE_ENTRY', { entry });
      item.state = 'Saved';
      onSaved?.(result, ...resultMessage(result, entry.word));
    } catch (err) {
      item.state = '';
      phraseError.textContent = err.message;
      phraseError.hidden = false;
    }
    showPhraseButtons();
  }

  /** Replaces the free translation with one that fits the context. The free one stays when the AI cannot answer. */
  async function translateWithAi() {
    const text = currentExample();
    if (!text) return;
    const seq = ++s.translateSeq;
    aiLink.disabled = true;
    showNote(OWN_PAGE ? 'Translating with AI' : '');
    try {
      if (!OWN_PAGE) {
        await send('TRANSLATE_IN_PANEL', { text, term: word.value.trim(), passage: s.passage, source: s.source, context: s.context });
        if (seq === s.translateSeq) showNote('This text is now in the LingoLens side panel.');
        return;
      }
      const context = typeof s.context === 'function' ? await s.context() : s.context;
      const answer = await send('AI_TRANSLATE', { input: { text, context, lang: store.settings.meaningLang, phrases: s.passage } });
      if (seq !== s.translateSeq || !s.open) return;
      translationText.textContent = answer.translation;
      showNote(`Translated by ${answer.model} to fit the context.`);
      showPhrases(answer.phrases || [], text);
      aiLink.hidden = true;
      showAlways();
    } catch (err) {
      if (seq !== s.translateSeq) return;
      showNote(err.message);
      // A key that stopped working must not take away the way to switch this off.
      if (OWN_PAGE && store.settings.aiTranslate) showAlways();
    } finally {
      if (seq === s.translateSeq) aiLink.disabled = false;
    }
  }

  /** A passage was selected, not a word: its translation is what the learner wants first. */
  async function translatePassage() {
    if ((store.settings.meaningLang || 'en') === 'en') {
      exampleTranslation.hidden = false;
      translationText.textContent = 'To see a translation here, choose your language in the LingoLens popup.';
      showNote('');
      aiLink.hidden = true;
      aiAlwaysLabel.hidden = true;
      return;
    }
    const translated = translateExample();
    const seq = s.translateSeq;
    await translated;
    if (seq === s.translateSeq && s.open && OWN_PAGE && store.settings.aiTranslate && !s.askFirst) translateWithAi();
  }

  translateLink.addEventListener('click', translateExample);
  aiLink.addEventListener('click', () => {
    // The link is disabled while the AI answers, and would take the focus with it: Esc must still reach the form.
    el.focus({ preventScroll: true });
    translateWithAi();
  });
  aiAlways.addEventListener('change', async () => {
    const { settings } = await chrome.storage.sync.get('settings');
    await chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}), aiTranslate: aiAlways.checked } });
  });

  /* ---------- existence check, lookups ---------- */

  function updateExistence() {
    if (!s.open) return;
    const key = normalizeTerm(word.value);
    const existing = key ? store.find(key) : null;
    s.existing = existing;
    showIpa();
    showError('');

    editMeaning.hidden = !(existing && (existing.meaning || existing.type));
    editMeaning.textContent = s.unlocked ? 'Cancel' : 'Edit';
    if (!store.configured) {
      setStatus('warn', 'Sign in and connect your sheet in the LingoLens popup first.');
    } else if (existing && s.unlocked) {
      setStatus('exists', 'Editing the saved meaning and type');
      addStatusLinks(editMeaning);
    } else if (existing) {
      setStatus('exists', 'Already in your sheet');
      addStatusLinks(editMeaning, knownToggle(existing));
    } else if (key && store.baseOf?.(key)) {
      // "running" when "run" is saved: offer to add the example to "run" instead of a second row.
      const base = store.baseOf(key);
      setStatus('new', `A form of "${base.word}", which is in your sheet`);
      const useBase = h('button', { class: 'sf-link', type: 'button', title: `Add this example to "${base.word}" instead of saving a new word` }, `Save to "${base.word}"`);
      useBase.addEventListener('click', () => {
        word.value = base.word;
        onWordChanged();
        saveButton.focus();
      });
      addStatusLinks(useBase);
    } else if (key) {
      setStatus('new', 'New word');
    } else {
      setStatus('', '');
    }

    if (existing) {
      if (!s.draft) s.draft = { meaning: meaning.value, type: type.value };
      // While the learner is editing, keep what they typed even if the vocabulary refreshes.
      if (!s.unlocked) {
        meaning.value = existing.meaning || s.draft.meaning;
        setType(existing.type || s.draft.type);
      }
      meaning.disabled = !!existing.meaning && !s.unlocked;
      type.disabled = !!existing.type && !s.unlocked;
      saveButton.textContent = s.unlocked ? 'Save changes' : 'Add example';
    } else {
      if (s.draft) {
        meaning.value = s.draft.meaning;
        setType(s.draft.type);
        s.draft = null;
      }
      meaning.disabled = false;
      type.disabled = false;
      saveButton.textContent = 'Save word';
    }
    saveButton.disabled = !key || s.saving;
  }

  /** The IPA the last lookup found, when it belongs to the word now in the box. */
  function lookedUpIpa() {
    return s.ipa.term && s.ipa.term === normalizeTerm(word.value) ? s.ipa.text : '';
  }

  /** Shows the IPA already in the sheet (the learner may have written their own), or the one looked up. */
  function showIpa() {
    phonetic.textContent = s.existing?.ipa || lookedUpIpa();
  }

  function onWordChanged() {
    const key = normalizeTerm(word.value);
    if (key !== s.lastKey) {
      s.lastKey = key;
      s.unlocked = false;
    }
    updateExistence();
    markTerm();
    scheduleLookup();
  }

  editMeaning.addEventListener('click', () => {
    s.unlocked = !s.unlocked;
    updateExistence();
    if (s.unlocked) meaning.focus();
  });

  function scheduleLookup(delay = 400) {
    clearTimeout(s.lookupTimer);
    const term = normalizeTerm(word.value);
    if (!term) {
      s.lookupSeq += 1;
      send('CANCEL_LOOKUPS', { formId }).catch(() => {});
      suggest.replaceChildren();
      clearRelated();
      s.suggestionChips = [];
      phonetic.textContent = '';
      s.lookedUp = null;
      return;
    }
    // The meaning depends on the sentence, so a new example means a new lookup.
    const sentence = savedExample();
    const key = `${term}|${sentence}`;
    if (key === s.lookedUp) return;
    s.lookupTimer = setTimeout(async () => {
      s.lookedUp = key;
      s.allSuggestions = false;
      const seq = ++s.lookupSeq;
      clearRelated();
      suggest.replaceChildren(h('span', { class: 'sf-muted' }, 'Looking up'));
      const passage = isPassage(term);
      if (!passage) showRelatedLoading();
      try {
        // The translation of a passage depends on its full stops, which the plain term has lost.
        const data = await send('LOOKUP', { term: passage ? word.value.trim() : term, lang: store.settings.meaningLang, sentence, formId });
        if (seq !== s.lookupSeq || !s.open) return;
        if (data.unavailable) showLookupProblem('The dictionary could not be reached. Please check your internet connection.');
        else renderSuggestions(data, term);
      } catch (err) {
        if (seq !== s.lookupSeq || !s.open) return;
        // After an update of LingoLens the page must be reloaded, and the message says so.
        showLookupProblem(err.code === 'CONTEXT' ? err.message : 'The suggestions could not be loaded.', err.code !== 'CONTEXT');
      }
    }, delay);
  }

  /** Says why there are no suggestions, with a way to try again. The learner can still type a meaning and save. */
  function showLookupProblem(message, canRetry = true) {
    clearRelated();
    s.suggestionChips = [];
    const retry = h('button', { class: 'sf-link', type: 'button', title: 'Look this word up again' }, 'Try again');
    retry.addEventListener('click', () => {
      s.lookedUp = null;
      scheduleLookup(0);
    });
    suggest.replaceChildren(h('span', { class: 'sf-muted sf-problem', role: 'status' }, message), ...(canRetry ? [retry] : []));
  }

  /**
   * Suggestions come best fit first: the meaning in this sentence (in the learner's language when
   * one is chosen), a one word translation that fits it, then the English senses ranked for the
   * sentence. The usual translation of the bare word, whatever the sentence, comes last.
   */
  function renderSuggestions(data, term) {
    s.ipa = { term, text: formatIpa(data.phonetic) };
    showIpa();
    if (!data.passage) loadRelated(term, data.pos || data.definitions?.[0]?.pos || '', data.definitions?.[0]?.text || '');
    const inSentence = data.fromContext ? 'Meaning in this sentence' : 'Most likely meaning';
    const options = [];
    const add = (value, pos, title, label = value) => {
      if (value && !options.some((o) => o.value.toLowerCase() === value.toLowerCase())) options.push({ value, pos, title, label });
    };
    const [best, ...rest] = data.definitions || [];
    add(data.senseTranslation, data.pos || best?.pos, `${inSentence}: ${data.senseTranslation}`);
    add(data.translation, data.pos || best?.pos, `Translation that fits this sentence: ${data.translation}`);
    if (best) add(best.text, best.pos, `${inSentence}: ${best.text}`, best.pos ? `${best.pos}: ${best.text}` : best.text);
    for (const def of rest) add(def.text, def.pos, `Another sense: ${def.text}`, def.pos ? `${def.pos}: ${def.text}` : def.text);
    add(data.plainTranslation, '', `${data.passage ? 'Translation' : 'Usual translation of the word on its own'}: ${data.plainTranslation}`);

    s.suggestionChips = options.map((o, i) =>
      h('button', { class: `sf-chip${i === 0 ? ' primary' : ''}`, type: 'button', 'data-value': o.value, 'data-pos': o.pos || '', title: o.title }, o.label)
    );
    showSuggestionChips();
    if (!options.length) suggest.replaceChildren(h('span', { class: 'sf-muted', role: 'status' }, 'No suggestions were found for this. You can type your own meaning.'));

    if (s.existing && !s.unlocked) return;
    if (!s.meaningTouched && options[0]) meaning.value = options[0].value;
    if (!s.typeTouched) {
      const guess = guessType(data.pos || data.partsOfSpeech?.[0], term);
      if (guess) setType(guess);
    }
  }

  /* ---------- synonyms and antonyms ---------- */

  function clearRelated() {
    s.relatedSeq += 1;
    related.hidden = true;
    related.replaceChildren();
  }

  const relatedRow = (label, ...content) => h('div', { class: 'sf-related-row' }, h('span', { class: 'sf-related-label' }, label), h('span', { class: 'sf-related-words' }, content));

  /** Holds the place of the synonyms while they are looked up, so the example and the Save button do not jump when they arrive. */
  function showRelatedLoading() {
    related.replaceChildren(relatedRow('Synonyms', h('span', { class: 'sf-muted' }, 'Looking up')), relatedRow('Antonyms', h('span', { class: 'sf-muted' }, 'Looking up')));
    related.hidden = false;
  }

  /** A synonym or antonym. Clicking it reads it aloud. */
  function relatedWord(text) {
    const button = h('button', { class: 'sf-related-word', type: 'button', title: `Listen to "${text}"` }, text);
    button.addEventListener('click', () => say(text));
    return button;
  }

  /** Popular synonyms and antonyms for the chosen sense. They arrive after the meaning and only help the learner: they are not saved. */
  async function loadRelated(term, pos, definition) {
    const seq = ++s.relatedSeq;
    showRelatedLoading();
    const data = await send('RELATED_WORDS', { term, pos, definition, formId }).catch(() => null);
    if (seq !== s.relatedSeq || !s.open) return;
    const row = (label, words) => (words?.length ? relatedRow(label, words.flatMap((word, i) => (i ? [', ', relatedWord(word)] : [relatedWord(word)]))) : null);
    const rows = [row('Synonyms', data?.synonyms), row('Antonyms', data?.antonyms)].filter(Boolean);
    related.replaceChildren(...rows);
    related.hidden = !rows.length;
  }

  /** The best few suggestions, with a chip that reveals the others. */
  function showSuggestionChips() {
    const chips = s.suggestionChips || [];
    const hidden = s.allSuggestions ? 0 : Math.max(0, chips.length - SUGGESTIONS_SHOWN);
    const more = hidden ? h('button', { class: 'sf-chip sf-more', type: 'button', title: 'Show more suggestions' }, `${hidden} more`) : null;
    suggest.replaceChildren(...chips.slice(0, chips.length - hidden), ...(more ? [more] : []));
  }

  suggest.addEventListener('click', (event) => {
    if (event.target.closest('.sf-more')) {
      s.allSuggestions = true;
      showSuggestionChips();
      return;
    }
    const chip = event.target.closest('.sf-chip');
    if (!chip || meaning.disabled) return;
    meaning.value = chip.dataset.value || '';
    s.meaningTouched = true;
    const guess = guessType(chip.dataset.pos, normalizeTerm(word.value));
    if (guess && !type.disabled && !s.typeTouched) setType(guess);
    meaning.focus();
  });

  word.addEventListener('input', onWordChanged);
  meaning.addEventListener('input', () => (s.meaningTouched = true));
  type.addEventListener('change', () => (s.typeTouched = true));
  saveButton.addEventListener('click', save);

  /** Escape closes, Enter in the word box or Ctrl+Enter saves. Exposed for pages that must intercept keys first. */
  function handleKey(event) {
    if (!s.open) return;
    const target = event.composedPath?.()[0] || event.target;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && !event.isComposing) {
      if (target === word || (target?.tagName === 'TEXTAREA' && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        save();
      }
    }
  }
  el.addEventListener('keydown', handleKey);

  // A floating form closes when the learner presses the mouse anywhere outside it, as a menu does.
  if (dismissOutside) {
    window.addEventListener(
      'mousedown',
      (event) => {
        if (s.open && event.button === 0 && !event.composedPath().includes(el)) close();
      },
      true
    );
  }

  /**
   * Light or dark colours, from "Appearance" in the popup. A page with colours of its own (the
   * PDF reader) says which through data-lv-theme on its root element, and the form follows it.
   */
  function applyTheme() {
    const theme = store.settings.theme;
    if ((theme === 'light' || theme === 'dark') && !el.parentElement?.closest('[data-lv-theme]')) el.dataset.lvTheme = theme;
    else delete el.dataset.lvTheme;
  }

  store.onChange(() => {
    applyTheme();
    if (!s.open) return;
    updateExistence();
    showPhraseButtons();
  });

  /* ---------- public API ---------- */

  /**
   * context: { title, heading, before, after } around the example, or a function that finds it when it
   * is needed. passage: the example is a longer passage to read, which is always so without a word.
   * translate: show the translation of the example at once. askFirst: see s.askFirst.
   */
  function open({ term = '', example = '', source = '', context = null, passage = false, translate = false, askFirst = false } = {}) {
    applyTheme();
    clearTimeout(s.lookupTimer);
    s.lookupSeq += 1;
    Object.assign(s, { open: true, source, context, askFirst, example: example.replace(/\s+/g, ' ').trim(), editing: false, meaningTouched: false, typeTouched: false, draft: null, existing: null, lookedUp: null, pick: null, unlocked: false });
    s.editing = !s.example;
    exampleEdit.value = s.example;

    word.value = tidyTerm(term);
    s.passage = !!s.example && (passage || !word.value);
    layOut();
    meaning.value = '';
    meaning.disabled = false;
    type.disabled = false;
    setType(word.value.includes(' ') ? 'collocation' : '');
    suggest.replaceChildren();
    clearRelated();
    s.suggestionChips = [];
    phonetic.textContent = '';
    showError('');
    el.hidden = false;

    s.lastKey = normalizeTerm(word.value);
    renderExample();
    updateExistence();
    restoreDraft();
    scheduleLookup(0);
    if (s.example && (translate || s.passage)) translatePassage();
    // A passage is for reading, so no box takes the focus. The card does, so that Esc closes it.
    (s.passage ? el : word.value ? (s.existing ? saveButton : meaning) : word).focus({ preventScroll: true });
  }

  /** Keeps a meaning the learner typed but did not save, so a click outside the form does not lose it. */
  function keepDraft() {
    const key = normalizeTerm(word.value);
    if (!key || !s.meaningTouched || meaning.disabled || !meaning.value.trim()) return;
    drafts.delete(key);
    drafts.set(key, { meaning: meaning.value, type: s.typeTouched ? type.value : '' });
    if (drafts.size > MAX_DRAFTS) drafts.delete(drafts.keys().next().value);
  }

  function restoreDraft() {
    const draft = drafts.get(s.lastKey);
    if (!draft || meaning.disabled) return;
    meaning.value = draft.meaning;
    s.meaningTouched = true;
    if (draft.type && !type.disabled) {
      setType(draft.type);
      s.typeTouched = true;
    }
  }

  function close() {
    if (!s.open) return;
    keepDraft();
    clearTimeout(s.lookupTimer);
    s.lookupSeq += 1;
    s.relatedSeq += 1;
    s.translateSeq += 1;
    send('CANCEL_LOOKUPS', { formId }).catch(() => {});
    s.open = false;
    el.hidden = true;
    onClose?.();
  }

  async function save() {
    if (!s.open || s.saving) return;
    const entry = {
      word: word.value.trim(),
      ipa: lookedUpIpa(),
      meaning: meaning.value.trim(),
      type: type.value,
      example: savedExample(),
      source: s.source,
      overwrite: !!(s.existing && s.unlocked),
    };
    if (!normalizeTerm(entry.word)) {
      showError('Please choose or type a word or phrase.');
      word.focus();
      return;
    }
    s.saving = true;
    const label = saveButton.textContent;
    saveButton.disabled = true;
    saveButton.textContent = 'Saving';
    try {
      const result = await send('SAVE_ENTRY', { entry });
      s.meaningTouched = false; // saved, so there is nothing left to keep for later
      drafts.delete(normalizeTerm(entry.word));
      close();
      onSaved?.(result, ...resultMessage(result, entry.word));
    } catch (err) {
      showError(err.message);
    } finally {
      s.saving = false;
      saveButton.textContent = label;
      saveButton.disabled = false;
      if (s.open) updateExistence();
    }
  }

  return { el, open, close, handleKey, isOpen: () => s.open };
}
