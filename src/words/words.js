/*
 * The My words page: every saved word in one list, with a search box and filters. A word opens to
 * show its examples and sources, and can be given a new meaning or other examples, marked as known
 * or brought back into the reviews, or deleted from the sheet. Each example has a Grammar button
 * that explains the grammar it uses (src/ui/grammar-panel.js).
 *
 * The list reads the cached words (vocab-store.js) and follows them live. Changes go through the
 * background worker, like every other change to the sheet.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import '../shared/cefr-data.js';
import '../shared/levels.js';
import { h, icon, send } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { speak } from '../ui/speak.js';
import { resultMessage } from '../ui/save-form.js';
import { createGrammarPanel } from '../ui/grammar-panel.js';
import { sentenceFromExample } from '../shared/sentence-practice.js';
import { isLeech, todayStr } from '../shared/srs.js';
import { dueText, lapsesText, listWords, pageButtons, pageOf, pageWith, statusOf } from '../shared/words-list.js';

const $ = (id) => document.getElementById(id);
const SPEAKER_ICON = 'M11 5 6 9H3v6h3l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13'; // the same speaker as on the save form
const CLOSE_ICON = 'M6 6l12 12M18 6 6 18';
const MAX_EXAMPLES = 50; // as in lib/vocabulary.js
const STATUS_TEXT = { new: 'Not started', learning: 'Learning', known: 'Known' };
const levelOf = (word) => globalThis.LVLevels.levelOf(word);

const store = createVocabStore();
const view = {
  page: 1, // the page of the list on screen, from 1
  open: '', // the key of the word whose details are shown
  mode: 'view', // 'view', 'edit', 'examples' or 'delete', for the open word
  examples: null, // while the examples are edited: { loaded, draft }, the list as read from the sheet and as typed
  busy: false,
  problem: '', // shown in the open word when a change failed
  grammar: null, // the Grammar panel that is open: { key, text, panel }, kept while the list is drawn again
};
let sheetUrl = '';
let toastTimer = 0;

function toast(message, kind = 'ok') {
  const el = $('toast');
  el.textContent = message;
  el.className = `toast${kind === 'problem' ? ' problem' : ''}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 5000);
}

const filters = () => ({ query: $('query').value, status: $('status').value, level: $('level').value, sort: $('sort').value });
const isWebLink = (url) => /^https?:\/\//i.test(url || '');

/* ---------- one word ---------- */

function tags(entry, today) {
  const status = statusOf(entry);
  const out = [h('span', { class: `tag ${status}` }, STATUS_TEXT[status])];
  const due = status === 'learning' ? dueText(entry, today) : '';
  if (due) out.push(h('span', { class: `tag${due === 'Due today' ? ' due' : ''}` }, due));
  if (isLeech(entry)) out.push(h('span', { class: 'tag hard', title: `${lapsesText(entry)}. Sentence practice or a clearer meaning may help.` }, 'Hard for me'));
  const level = entry.key.includes(' ') ? '' : levelOf(entry.key);
  if (level) out.push(h('span', { class: 'tag' }, level));
  return out;
}

function sourceItem(source) {
  return h('li', null, isWebLink(source) ? h('a', { href: source, target: '_blank', rel: 'noopener' }, source) : source);
}

function editForm(entry) {
  const meaning = h('textarea', { name: 'meaning', maxlength: '600' });
  meaning.value = entry.meaning || '';
  const type = h('input', { name: 'type', type: 'text', maxlength: '40', value: entry.type || '', placeholder: 'noun, verb, phrase' });
  const form = h(
    'form',
    { class: 'edit-form' },
    h('label', null, 'Meaning', meaning),
    h('label', null, 'Type', type),
    h('div', { class: 'detail-actions' }, h('button', { class: 'btn primary small', type: 'submit', disabled: view.busy }, 'Save'), h('button', { class: 'btn small', type: 'button', onclick: () => setMode('view') }, 'Cancel'))
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveEdit(entry, meaning.value, type.value);
  });
  return form;
}

/* One box for each example. What is typed lives in view.examples.draft, so drawing the list again loses nothing. */
function examplesForm(entry) {
  const { draft } = view.examples;
  const boxes = draft.map((text, index) => {
    const box = h('textarea', { rows: '2', maxlength: '1000', 'aria-label': `Example ${index + 1}`, placeholder: 'A sentence with this word' });
    box.value = text;
    box.addEventListener('input', () => (draft[index] = box.value));
    return h(
      'li',
      { class: 'example-row' },
      box,
      h('button', { class: 'icon-btn', type: 'button', title: 'Remove this example', 'aria-label': `Remove example ${index + 1}`, disabled: view.busy, onclick: () => removeExample(index) }, icon(CLOSE_ICON, 16))
    );
  });
  const form = h(
    'form',
    { class: 'edit-form examples-form' },
    h('span', { class: 'detail-label' }, draft.length === 1 ? 'Example' : `Examples (${draft.length})`),
    h('ul', { class: 'example-rows' }, ...boxes),
    h('p', { class: 'detail-note' }, 'One example in each box. Your changes are written to your Google Sheet when you choose Save.'),
    h(
      'div',
      { class: 'detail-actions' },
      h('button', { class: 'btn primary small', type: 'submit', disabled: view.busy }, view.busy ? 'Saving' : 'Save'),
      h('button', { class: 'btn small', type: 'button', disabled: view.busy || draft.length >= MAX_EXAMPLES, onclick: addExample }, 'Add an example'),
      h('button', { class: 'btn small', type: 'button', disabled: view.busy, onclick: () => setMode('view') }, 'Cancel')
    )
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveExamples(entry);
  });
  return form;
}

function deleteConfirm(entry) {
  return h(
    'div',
    { class: 'confirm', role: 'alert' },
    h('p', null, `Delete "${entry.word}"? Its row leaves your Google Sheet, with its examples and its review progress. You can bring it back with the version history of the sheet, but not from LingoLens.`),
    h(
      'div',
      { class: 'detail-actions' },
      h('button', { class: 'btn danger solid small', type: 'button', disabled: view.busy, onclick: () => deleteWord(entry) }, view.busy ? 'Deleting' : 'Delete this word'),
      h('button', { class: 'btn small', type: 'button', disabled: view.busy, onclick: () => setMode('view') }, 'Keep it')
    )
  );
}

/** The sentence of an example to explain: the one with the word, or the start of a long example. */
const grammarSentence = (entry, text) => sentenceFromExample(text, entry) || text.slice(0, 600);

function toggleGrammar(entry, text) {
  const open = view.grammar?.key === entry.key && view.grammar.text === text;
  view.grammar = open ? null : { key: entry.key, text, panel: createGrammarPanel({ sentence: grammarSentence(entry, text), word: { word: entry.word, type: entry.type || '', meaning: entry.meaning || '' }, lang: store.settings.meaningLang || 'en' }) };
  render();
}

/** One example, with its Grammar button and, when it is open, the Grammar panel. */
function exampleItem(entry, text) {
  const open = view.grammar?.key === entry.key && view.grammar.text === text;
  return h(
    'li',
    { class: 'example-item' },
    h(
      'div',
      { class: 'example-line' },
      h('span', null, text),
      h('button', { class: `btn small grammar-toggle${open ? ' on' : ''}`, type: 'button', 'aria-expanded': String(open), title: 'See the grammar this sentence uses', onclick: () => toggleGrammar(entry, text) }, 'Grammar')
    ),
    open ? view.grammar.panel.el : null
  );
}

function details(entry, today) {
  const status = statusOf(entry);
  const examples = entry.examplesText || [];
  const total = Math.max(entry.examples || 0, examples.length);
  const out = h('div', { class: 'details' });

  out.append(
    h(
      'p',
      { class: 'detail-meaning' },
      entry.ipa ? h('span', { class: 'detail-ipa' }, entry.ipa) : null,
      h('button', { class: 'icon-btn listen', type: 'button', title: 'Listen to the word', 'aria-label': `Listen to ${entry.word}`, onclick: () => speak(entry.word).catch((err) => toast(err.message, 'problem')) }, icon(SPEAKER_ICON, 18))
    )
  );
  if (view.mode === 'edit') out.append(editForm(entry));
  else out.append(h('p', { class: entry.meaning ? '' : 'detail-note' }, entry.meaning || 'No meaning saved yet. Choose Edit to add one.'));

  if (view.mode === 'examples') out.append(examplesForm(entry));
  else if (examples.length) {
    out.append(
      h(
        'div',
        null,
        h('span', { class: 'detail-label' }, total > examples.length ? `The newest ${examples.length} of ${total} examples` : total === 1 ? 'Example' : 'Examples'),
        h('ul', { class: 'detail-list' }, ...examples.map((text) => exampleItem(entry, text)))
      )
    );
  }
  if (entry.sources?.length) {
    out.append(h('div', null, h('span', { class: 'detail-label' }, entry.sources.length === 1 ? 'Source' : 'Sources'), h('ul', { class: 'detail-list' }, ...entry.sources.map(sourceItem))));
  }

  const notes = [];
  if (entry.added) notes.push(`Saved on ${entry.added}`);
  const due = dueText(entry, today);
  if (due) notes.push(status === 'learning' && entry.due > today ? `${due} (${entry.due})` : due);
  if (lapsesText(entry)) notes.push(lapsesText(entry));
  if (entry.pending) notes.push('Waiting to be added to your sheet');
  if (notes.length) out.append(h('p', { class: 'detail-note' }, `${notes.join('. ')}.`));
  if (view.problem) out.append(h('p', { class: 'problem', role: 'alert' }, view.problem));

  if (view.mode === 'delete') out.append(deleteConfirm(entry));
  else if (view.mode === 'view') {
    out.append(
      h(
        'div',
        { class: 'detail-actions' },
        h('button', { class: 'btn small', type: 'button', disabled: view.busy, onclick: () => setMode('edit') }, 'Edit meaning'),
        // The full list of examples is read from the sheet, so a word that is still waiting has none to edit yet.
        h('button', { class: 'btn small', type: 'button', disabled: view.busy || !!entry.pending, title: entry.pending ? 'The examples can be edited once this word has reached your sheet' : '', onclick: () => editExamples(entry) }, view.busy && view.examples ? 'Opening' : 'Edit examples'),
        status === 'known'
          ? h('button', { class: 'btn small', type: 'button', disabled: view.busy, onclick: () => setStatus(entry, 'learning') }, 'Review again')
          : h('button', { class: 'btn small', type: 'button', disabled: view.busy, onclick: () => setStatus(entry, 'known') }, 'Mark as known'),
        // A word that is still waiting has no row in the sheet yet, so there is nothing to delete there.
        h('button', { class: 'btn danger small', type: 'button', disabled: view.busy || !!entry.pending, title: entry.pending ? 'This word can be deleted once it has reached your sheet' : '', onclick: () => setMode('delete') }, 'Delete')
      )
    );
  }
  return out;
}

function wordItem(entry, today) {
  const open = view.open === entry.key;
  const row = h(
    'button',
    { class: 'word-row', type: 'button', 'aria-expanded': String(open), onclick: () => toggle(entry.key) },
    h('span', { class: 'row-word' }, entry.word, entry.type ? h('small', null, entry.type) : null),
    h('span', { class: `row-meaning${entry.meaning ? '' : ' none'}` }, entry.meaning || 'No meaning yet'),
    h('span', { class: 'row-tags' }, ...tags(entry, today))
  );
  return h('li', { class: `word-item${open ? ' open' : ''}`, 'data-key': entry.key }, row, open ? details(entry, today) : null);
}

/* ---------- the list ---------- */

function render() {
  $('loading').hidden = true;
  const all = [...store.byKey.values()];
  if (!store.configured || !all.length) {
    $('browser').hidden = true;
    $('notice').hidden = false;
    $('notice-title').textContent = store.configured ? 'No words yet' : 'Connect your vocabulary sheet';
    $('notice-text').textContent = store.configured
      ? 'Save a few words from YouTube, Udemy, a PDF or any website, and they will be listed here.'
      : 'Open the LingoLens popup, sign in with Google and connect your Google Sheet. Your saved words will then be listed here.';
    return;
  }
  $('notice').hidden = true;
  $('browser').hidden = false;

  const today = todayStr();
  const words = listWords(all, filters(), { levelOf, today });
  // The open word stays in view when a change moves it to another page (a new meaning under "A to Z", for example).
  if (view.open) view.page = pageWith(words, view.open) || view.page;
  const { items: shown, page, pages, from, to } = pageOf(words, view.page);
  view.page = page;

  $('list').replaceChildren(...shown.map((entry) => wordItem(entry, today)));
  const total = all.length.toLocaleString();
  const found = words.length.toLocaleString();
  $('count').replaceChildren(
    words.length === all.length ? `${total} ${all.length === 1 ? 'word' : 'words'}` : `${found} of ${total} words`,
    pages > 1 ? `, showing ${from.toLocaleString()} to ${to.toLocaleString()}` : '',
    sheetUrl ? '. ' : '',
    sheetUrl ? h('a', { class: 'top-link', href: sheetUrl, target: '_blank', rel: 'noopener' }, 'Open your Google Sheet') : null
  );
  $('empty').hidden = words.length > 0;
  $('empty').textContent = 'No words match. Try another search, or choose All words and All levels.';
  renderPager(page, pages);
}

/** Previous, the page numbers and Next under the list. Hidden when everything fits on one page. */
function renderPager(page, pages) {
  const pager = $('pager');
  pager.hidden = pages <= 1;
  if (pages <= 1) return pager.replaceChildren();
  const button = (label, target, { current = false, disabled = false, title = '' } = {}) =>
    h('button', { class: `btn small page-btn${current ? ' current' : ''}`, type: 'button', disabled, title, 'aria-label': title || `Page ${target}`, 'aria-current': current ? 'page' : null, onclick: () => goToPage(target) }, label);
  pager.replaceChildren(
    button('Previous', page - 1, { disabled: page <= 1, title: 'Previous page' }),
    ...pageButtons(page, pages).map((n) => (n == null ? h('span', { class: 'page-gap', 'aria-hidden': 'true' }, '…') : button(n.toLocaleString(), n, { current: n === page }))),
    button('Next', page + 1, { disabled: page >= pages, title: 'Next page' })
  );
}

function goToPage(page) {
  if (view.busy) return;
  view.page = page;
  view.open = '';
  view.mode = 'view';
  view.examples = null;
  view.problem = '';
  render();
  $('filters').scrollIntoView({ block: 'start' });
}

function toggle(key) {
  if (view.busy) return;
  view.open = view.open === key ? '' : key;
  view.mode = 'view';
  view.examples = null;
  view.grammar = null;
  view.problem = '';
  render();
}

function setMode(mode) {
  if (view.busy) return;
  view.mode = mode;
  if (mode !== 'examples') view.examples = null;
  view.problem = '';
  render();
  if (mode === 'edit') document.querySelector('.edit-form textarea')?.focus();
}

/* ---------- changes ---------- */

async function change(task) {
  if (view.busy) return;
  view.busy = true;
  view.problem = '';
  render();
  try {
    await task();
  } catch (err) {
    view.problem = err.message;
  } finally {
    view.busy = false;
    render();
  }
}

function saveEdit(entry, meaning, type) {
  const next = { meaning: meaning.replace(/\s+/g, ' ').trim(), type: type.replace(/\s+/g, ' ').trim() };
  if (!next.meaning) {
    view.problem = 'Please write a meaning. To remove a word, choose Delete.';
    render();
    document.querySelector('.edit-form textarea')?.focus();
    return;
  }
  return change(async () => {
    const result = await send('EDIT_ENTRY', { key: entry.key, changes: next });
    view.mode = 'view';
    const [message, kind] = resultMessage(result, entry.word);
    toast(result.status === 'unchanged' ? `Nothing changed for "${entry.word}".` : message, kind === 'ok' || kind === 'info' ? 'ok' : 'problem');
  });
}

/* Reads every example from the sheet first: this computer keeps only the newest few of them. */
async function editExamples(entry) {
  view.examples = { loaded: [], draft: [] }; // shows "Opening" on the button meanwhile
  await change(async () => {
    try {
      const { examples } = await send('READ_EXAMPLES', { key: entry.key });
      view.examples = { loaded: examples, draft: examples.length ? [...examples] : [''] };
      view.mode = 'examples';
    } catch (err) {
      view.examples = null;
      throw err;
    }
  });
  focusExample(0);
}

function focusExample(index) {
  const boxes = document.querySelectorAll('.examples-form textarea');
  boxes[Math.min(index, boxes.length - 1)]?.focus();
}

function addExample() {
  const { draft } = view.examples;
  if (draft.length >= MAX_EXAMPLES) return;
  draft.push('');
  render();
  focusExample(draft.length - 1);
}

function removeExample(index) {
  view.examples.draft.splice(index, 1);
  render();
  focusExample(index);
}

function saveExamples(entry) {
  const { loaded, draft } = view.examples;
  return change(async () => {
    const result = await send('SET_EXAMPLES', { key: entry.key, examples: draft, expected: loaded });
    view.mode = 'view';
    view.examples = null;
    const count = result.examples.length;
    toast(result.status === 'unchanged' ? `Nothing changed for "${entry.word}".` : `Saved ${count === 1 ? '1 example' : `${count} examples`} for "${entry.word}".`);
  });
}

function setStatus(entry, status) {
  return change(async () => {
    await send('SET_STATUS', { key: entry.key, status });
    toast(status === 'known' ? `"${entry.word}" is marked as known. It leaves your daily reviews.` : `"${entry.word}" is back in your reviews.`);
  });
}

function deleteWord(entry) {
  return change(async () => {
    await send('DELETE_ENTRY', { key: entry.key });
    view.open = '';
    view.mode = 'view';
    toast(`Deleted "${entry.word}" from your sheet.`);
  });
}

/* ---------- start ---------- */

let searchTimer = 0;
let lastFilters = '';
function filtersChanged() {
  // Typing and deleting the same letter leaves the list as it is, with its page and its open word.
  const now = JSON.stringify(filters());
  if (now === lastFilters) return;
  lastFilters = now;
  view.page = 1;
  view.open = '';
  view.mode = 'view';
  view.examples = null;
  render();
}
$('query').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(filtersChanged, 120);
});
for (const id of ['status', 'level', 'sort']) $(id).addEventListener('change', filtersChanged);
$('filters').addEventListener('submit', (event) => event.preventDefault());
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) {
    event.preventDefault();
    $('query').focus();
  } else if (event.key === 'Escape' && view.mode !== 'view') setMode('view');
});

// A link such as words.html?status=due or ?q=run opens the list already filtered.
const params = new URLSearchParams(location.search);
if (params.get('q')) $('query').value = params.get('q');
for (const id of ['status', 'level', 'sort']) {
  const value = params.get(id);
  if (value && [...$(id).options].some((option) => option.value === value)) $(id).value = value;
}

chrome.storage.sync.get('sheetConfig').then(({ sheetConfig }) => {
  sheetUrl = sheetConfig?.url || '';
  if (!$('browser').hidden) render();
});
store.onChange(() => {
  // While a form is open, a background sync must not wipe what the learner is typing.
  if ((view.mode === 'edit' || view.mode === 'examples') && !view.busy) return;
  render();
});
store.ready.then(() => {
  lastFilters = JSON.stringify(filters());
  render();
});
