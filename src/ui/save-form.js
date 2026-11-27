/*
 * Reusable "Save to vocabulary" form for extension pages (PDF reader and side panel).
 *
 * The example sentence is shown as clickable words: click a word, drag across several
 * words, or Shift+click to change what is saved. "Edit" switches the example to a text box.
 */
import '../shared/common.js';
import { h, icon, ICONS, send } from './dom.js';
import { tidyTerm, tokenizeSentence } from '../shared/text-tools.js';

const { normalizeTerm, WORD_TYPES } = globalThis.LV;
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
        ? [`"${word}" is saved on this computer. Please sign in again from the VocabTube popup, and it will be added to your sheet.`, 'info']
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

/** Reads text aloud with the browser's built in English voice (free, works offline on most systems). */
export function speak(text) {
  const synth = globalThis.speechSynthesis;
  const value = String(text ?? '').trim();
  if (!synth || !value) return false;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(value);
  utterance.lang = 'en-US';
  utterance.rate = 0.92;
  const voices = synth.getVoices();
  const voice = voices.find((v) => /^en[-_]US/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang));
  if (voice) utterance.voice = voice;
  synth.speak(utterance);
  return true;
}

const SPEAKER_ICON = 'M11 5 6 9H3v6h3l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13';

export function createSaveForm({ store, embedded = false, exampleLabel = 'Example', onClose, onSaved } = {}) {
  const canSpeak = typeof globalThis.speechSynthesis !== 'undefined';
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
    saving: false,
    pick: null,
    unlocked: false, // the learner chose Edit to change a saved meaning
    lastKey: '',
    meaningSource: '', // '' | 'dictionary' | 'ai'
    aiReady: false,
    aiAuto: false,
    aiAsked: '',
    aiSeq: 0,
  };

  const status = h('div', { class: 'sf-status' });
  const word = h('input', { class: 'sf-input', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Click a word in the example, or type it here' });
  const type = h('select', { class: 'sf-input' }, h('option', { value: '' }, 'Choose a type'), WORD_TYPES.map((t) => h('option', { value: t }, t)));
  const phonetic = h('span', { class: 'sf-phonetic' });
  const meaning = h('textarea', { class: 'sf-input', rows: 2, placeholder: 'What does it mean?' });
  const suggest = h('div', { class: 'sf-suggest' });
  const exampleView = h('div', { class: 'sf-example', title: 'Click or drag across words to change what you save' });
  const exampleEdit = h('textarea', { class: 'sf-input', rows: 3, hidden: true, placeholder: 'Paste or type the sentence where you found this word' });
  const editToggle = h('button', { class: 'sf-link', type: 'button' }, 'Edit');
  const listenExample = h('button', { class: 'sf-link', type: 'button', hidden: !canSpeak, title: 'Read the example aloud' }, 'Listen');
  const translateLink = h('button', { class: 'sf-link', type: 'button', title: 'Translate the example into your language' }, 'Translate');
  const exampleTranslation = h('div', { class: 'sf-translation', hidden: true });
  const speakWord = h('button', { class: 'sf-icon-btn sf-speak', type: 'button', hidden: !canSpeak, title: 'Listen to the word' }, icon(SPEAKER_ICON, 16));
  const editMeaning = h('button', { class: 'sf-link', type: 'button', hidden: true, title: 'Change the meaning and type saved in your sheet' }, 'Edit');
  const askAi = h('button', { class: 'sf-link', type: 'button', hidden: true, title: 'Ask Claude what it means in this sentence' }, 'Explain from context');
  const aiBox = h('div', { class: 'sf-ai', hidden: true, 'aria-live': 'polite' });
  const error = h('div', { class: 'sf-error', role: 'alert', hidden: true });
  const saveButton = h('button', { class: 'sf-btn primary', type: 'button' }, 'Save word');

  const el = h(
    'section',
    { class: `sf-card${embedded ? ' sf-embedded' : ''}`, hidden: true, 'aria-label': 'Save to vocabulary' },
    h('header', { class: 'sf-head' },
      h('span', { class: 'sf-title' }, 'Save to vocabulary'),
      h('button', { class: 'sf-icon-btn', type: 'button', title: 'Close (Esc)', onclick: () => close() }, icon(ICONS.close, 16))
    ),
    status,
    h('div', { class: 'sf-field' },
      h('div', { class: 'sf-label-row' }, h('span', { class: 'sf-label' }, 'Word or phrase'), speakWord),
      word
    ),
    h('div', { class: 'sf-row' }, h('label', { class: 'sf-field sf-grow' }, h('span', { class: 'sf-label' }, 'Type'), type), phonetic),
    h('div', { class: 'sf-field' },
      h('div', { class: 'sf-label-row' }, h('span', { class: 'sf-label' }, 'Meaning'), h('span', { class: 'sf-actions' }, askAi, editMeaning)),
      meaning,
      aiBox
    ),
    suggest,
    h('div', { class: 'sf-field' },
      h('div', { class: 'sf-label-row' }, h('span', { class: 'sf-label' }, exampleLabel), h('span', { class: 'sf-actions' }, listenExample, translateLink, editToggle)),
      exampleView,
      exampleEdit,
      exampleTranslation
    ),
    error,
    h('footer', { class: 'sf-foot' }, h('span', { class: 'sf-hint' }, 'Enter in the word box, or Ctrl+Enter, saves'), saveButton)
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

  /** "Mark as known" stops reviewing a word and softens its highlight. The same button undoes it. */
  function knownToggle(existing) {
    const known = existing.status === 'known';
    const btn = h('button', { class: 'sf-link sf-known', type: 'button', title: known ? 'Bring this word back into your reviews' : 'Stop reviewing this word and soften its highlight' },
      known ? 'Known. Review it again' : 'Mark as known');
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

  const currentExample = () => (s.editing ? exampleEdit.value : s.example).replace(/\s+/g, ' ').trim();

  /* ---------- example as clickable words ---------- */

  function renderExample() {
    exampleView.hidden = s.editing;
    exampleEdit.hidden = !s.editing;
    editToggle.textContent = s.editing ? 'Done' : 'Edit';
    editToggle.hidden = !s.editing && !s.example;
    exampleTranslation.hidden = true;
    refreshExampleTools();
    if (s.editing) return;
    s.tokens = tokenizeSentence(s.example);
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
    const words = normalizeTerm(word.value).split(' ').filter(Boolean);
    let from = -1;
    if (words.length) {
      for (let i = 0; i + words.length <= s.tokens.length && from < 0; i++) {
        if (words.every((w, k) => s.tokens[i + k].norm === w)) from = i;
      }
    }
    for (const span of exampleView.children) {
      const i = Number(span.dataset.i);
      span.classList.toggle('sel', from >= 0 && i >= from && i < from + words.length);
    }
  }

  function applyPick() {
    const { start, end } = s.pick;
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

  editToggle.addEventListener('click', () => {
    if (s.editing) s.example = exampleEdit.value.replace(/\s+/g, ' ').trim();
    else exampleEdit.value = s.example;
    s.editing = !s.editing || !s.example;
    renderExample();
    if (s.editing) exampleEdit.focus();
  });
  exampleEdit.addEventListener('input', () => refreshExampleTools());

  /* ---------- listen and translate ---------- */

  speakWord.addEventListener('click', () => speak(word.value));
  listenExample.addEventListener('click', () => speak(currentExample()));

  function refreshExampleTools() {
    const lang = store.settings.meaningLang || 'en';
    translateLink.hidden = lang === 'en' || !currentExample();
    listenExample.hidden = !canSpeak || !currentExample();
  }

  translateLink.addEventListener('click', async () => {
    const text = currentExample();
    if (!text) return;
    const seq = ++s.lookupSeq;
    exampleTranslation.hidden = false;
    exampleTranslation.textContent = 'Translating';
    try {
      const [translated] = await send('TRANSLATE', { texts: [text], lang: store.settings.meaningLang });
      if (seq === s.lookupSeq) exampleTranslation.textContent = translated || 'No translation was returned.';
    } catch (err) {
      if (seq === s.lookupSeq) exampleTranslation.textContent = err.message;
    }
  });

  /* ---------- existence check, lookups ---------- */

  function updateExistence() {
    if (!s.open) return;
    const key = normalizeTerm(word.value);
    const existing = key ? store.find(key) : null;
    s.existing = existing;
    showError('');

    if (!store.configured) {
      setStatus('warn', 'Open the VocabTube popup to sign in and connect your Google Sheet before saving.');
    } else if (existing && s.unlocked) {
      setStatus('exists', `The meaning and type you enter here will replace the ones saved for "${existing.word}".`);
    } else if (existing) {
      setStatus('exists', `"${existing.word}" is already in your sheet, so this example will be added to the same row.`);
      status.append(' ', knownToggle(existing));
    } else if (key) {
      setStatus('new', 'This is a new entry. A new row will be added to your sheet.');
    } else {
      setStatus('', s.example ? 'Click a word in the example below, or drag across several words, to choose what to save.' : '');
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
      editMeaning.hidden = !(existing.meaning || existing.type);
      editMeaning.textContent = s.unlocked ? 'Cancel edit' : 'Edit';
      saveButton.textContent = s.unlocked ? 'Save changes' : 'Add example';
    } else {
      editMeaning.hidden = true;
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

  function onWordChanged() {
    const key = normalizeTerm(word.value);
    if (key !== s.lastKey) {
      s.lastKey = key;
      s.unlocked = false;
      s.meaningSource = '';
      s.aiSeq += 1; // an answer still on its way is about the previous word
      aiBox.hidden = true;
      askAi.disabled = false;
    }
    updateExistence();
    markTerm();
    scheduleLookup();
  }

  /* ---------- meaning from context (Claude) ---------- */

  async function refreshAiStatus() {
    try {
      const status = await send('AI_STATUS');
      s.aiReady = !!status.ready;
      s.aiAuto = !!status.auto;
    } catch {
      s.aiReady = false;
    }
    askAi.hidden = !s.aiReady;
  }

  /** Asks automatically only when the result would be used: a new word, a blank meaning, or Edit. */
  function maybeAutoAi() {
    if (!s.open || !s.aiReady || !s.aiAuto || !normalizeTerm(word.value) || !currentExample()) return;
    if (s.existing?.meaning && !s.unlocked) return;
    runAi({ auto: true });
  }

  async function runAi({ auto = false } = {}) {
    const term = word.value.trim();
    if (!normalizeTerm(term)) {
      showError('Please choose or type a word or phrase first.');
      return;
    }
    const example = currentExample();
    const lang = store.settings.meaningLang;
    const asked = `${normalizeTerm(term)}|${example}|${lang}`;
    if (auto && asked === s.aiAsked) return;
    s.aiAsked = asked;

    const seq = ++s.aiSeq;
    askAi.disabled = true;
    aiBox.hidden = false;
    aiBox.className = 'sf-ai';
    aiBox.replaceChildren(h('span', { class: 'sf-muted' }, example ? 'Asking Claude what it means in this sentence' : 'Asking Claude what it means'));
    try {
      const result = await send('AI_EXPLAIN', { term, example, lang });
      if (seq === s.aiSeq && s.open) renderAi(result);
    } catch (err) {
      if (seq !== s.aiSeq || !s.open) return;
      aiBox.className = 'sf-ai error';
      aiBox.replaceChildren(err.message);
    } finally {
      if (seq === s.aiSeq) askAi.disabled = false;
    }
  }

  function applyAi(result, chosen) {
    meaning.value = result.meaning;
    s.meaningSource = 'ai';
    if (chosen) s.meaningTouched = true;
    if (result.type && !type.disabled && (chosen || !s.typeTouched)) setType(result.type);
  }

  function renderAi(result) {
    const canUse = !meaning.disabled;
    const head = h('div', { class: 'sf-ai-head' }, h('span', { class: 'sf-ai-label' }, `In this sentence, by ${result.model}`));
    if (canUse) head.append(h('button', { class: 'sf-link', type: 'button', onclick: () => applyAi(result, true) }, 'Use this'));

    const parts = [head, h('div', { class: 'sf-ai-meaning' }, result.meaning, result.type ? h('span', { class: 'sf-ai-type' }, result.type) : null)];
    if (result.baseForm && normalizeTerm(result.baseForm) !== normalizeTerm(word.value)) {
      parts.push(
        h('div', { class: 'sf-ai-base' },
          'Dictionary form: ',
          h('button', { class: 'sf-link', type: 'button', title: 'Save the dictionary form instead', onclick: () => {
            word.value = result.baseForm;
            onWordChanged();
            applyAi(result, false);
          } }, result.baseForm)
        )
      );
    }
    if (!canUse) parts.push(h('div', { class: 'sf-muted' }, 'Choose Edit to replace the saved meaning with this one.'));
    aiBox.className = 'sf-ai';
    aiBox.replaceChildren(...parts);

    // Fill the field by itself only for a new or blank meaning. A saved meaning changes only when the learner picks Use this.
    if (canUse && !s.meaningTouched && !s.existing?.meaning) applyAi(result, false);
  }

  askAi.addEventListener('click', () => runAi());
  editMeaning.addEventListener('click', () => {
    s.unlocked = !s.unlocked;
    updateExistence();
    if (s.unlocked) {
      meaning.focus();
      maybeAutoAi();
    }
  });

  function scheduleLookup(delay = 400) {
    clearTimeout(s.lookupTimer);
    const term = normalizeTerm(word.value);
    if (!term) {
      suggest.replaceChildren();
      phonetic.textContent = '';
      s.lookedUp = null;
      return;
    }
    if (term === s.lookedUp) return;
    s.lookupTimer = setTimeout(async () => {
      s.lookedUp = term;
      maybeAutoAi();
      const seq = ++s.lookupSeq;
      suggest.replaceChildren(h('span', { class: 'sf-muted' }, 'Looking up suggestions'));
      try {
        const data = await send('LOOKUP', { term, lang: store.settings.meaningLang });
        if (seq === s.lookupSeq && s.open) renderSuggestions(data, term);
      } catch {
        if (seq === s.lookupSeq) suggest.replaceChildren();
      }
    }, delay);
  }

  function renderSuggestions(data, term) {
    phonetic.textContent = data.phonetic || '';
    const chips = [];
    if (data.translation) chips.push(h('button', { class: 'sf-chip primary', type: 'button', 'data-value': data.translation, title: data.translation }, data.translation));
    for (const def of data.definitions || []) {
      const label = def.pos ? `${def.pos}: ${def.text}` : def.text;
      chips.push(h('button', { class: 'sf-chip', type: 'button', 'data-value': def.text, 'data-pos': def.pos, title: label }, label));
    }
    suggest.replaceChildren(...(chips.length ? [h('span', { class: 'sf-label sf-inline' }, 'Suggestions'), ...chips] : []));

    if (s.existing && !s.unlocked) return;
    if (!s.meaningTouched && s.meaningSource !== 'ai') {
      const best = data.translation || data.definitions?.[0]?.text || '';
      if (best) {
        meaning.value = best;
        s.meaningSource = 'dictionary';
      }
    }
    if (!s.typeTouched) {
      const guess = guessType(data.partsOfSpeech?.[0], term);
      if (guess) setType(guess);
    }
  }

  suggest.addEventListener('click', (event) => {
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

  store.onChange(() => {
    if (s.open) updateExistence();
  });

  /* ---------- public API ---------- */

  function open({ term = '', example = '', source = '' } = {}) {
    clearTimeout(s.lookupTimer);
    s.lookupSeq += 1;
    Object.assign(s, { open: true, source, example: example.replace(/\s+/g, ' ').trim(), editing: false, meaningTouched: false, typeTouched: false, draft: null, existing: null, lookedUp: null, pick: null, unlocked: false, meaningSource: '', aiAsked: '' });
    s.aiSeq += 1;
    aiBox.hidden = true;
    askAi.disabled = false;
    s.editing = !s.example;
    exampleEdit.value = s.example;

    word.value = tidyTerm(term);
    meaning.value = '';
    meaning.disabled = false;
    type.disabled = false;
    setType(word.value.includes(' ') ? 'collocation' : '');
    suggest.replaceChildren();
    phonetic.textContent = '';
    showError('');
    el.hidden = false;

    s.lastKey = normalizeTerm(word.value);
    renderExample();
    updateExistence();
    scheduleLookup(0);
    refreshAiStatus().then(maybeAutoAi);
    (word.value ? (s.existing ? saveButton : meaning) : word).focus({ preventScroll: true });
  }

  function close() {
    if (!s.open) return;
    clearTimeout(s.lookupTimer);
    s.lookupSeq += 1;
    s.open = false;
    el.hidden = true;
    onClose?.();
  }

  async function save() {
    if (!s.open || s.saving) return;
    const entry = {
      word: word.value.trim(),
      meaning: meaning.value.trim(),
      type: type.value,
      example: currentExample(),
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
