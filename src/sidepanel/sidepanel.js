/*
 * Side panel opened by the "Save to LingoLens" right click menu.
 * Works on any website and in Chrome's built-in PDF viewer, where the extension cannot add its own UI.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import { h, send } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { createSaveForm } from '../ui/save-form.js';
import { capPassage, cleanPdfText, looksLikePdfUrl, textFragmentUrl, tidyTerm } from '../shared/text-tools.js';

const $ = (id) => document.getElementById(id);
const MAX_TERM_WORDS = 5;

const store = createVocabStore();
send('REFRESH_VOCAB', { maxAgeMs: 5 * 60 * 1000 }).catch(() => {});

const saved = [];

function showMessage(text, kind = 'ok') {
  const el = $('message');
  el.textContent = text;
  el.className = `message ${kind}`;
  el.hidden = !text;
}

function renderRecent() {
  $('recent-card').hidden = saved.length === 0;
  $('recent').replaceChildren(
    ...saved.slice(0, 10).map((item) =>
      h('li', null, h('span', { class: 'word' }, item.word), h('span', { class: 'status' }, item.status === 'created' ? 'new word' : item.status === 'updated' ? 'new example' : item.status === 'queued' ? 'waiting to sync' : 'no change'))
    )
  );
}

const form = createSaveForm({
  store,
  embedded: true,
  onClose: () => ($('empty').hidden = false),
  onSaved: (result, message, kind) => {
    showMessage(message, kind);
    saved.unshift({ word: result.word, status: result.status });
    renderRecent();
  },
});
$('form-host').append(form.el);

/** A short selection is the word itself. A longer one is treated as the example sentence. */
function interpretSelection(text) {
  const clean = cleanPdfText(text, { joinSpacedHyphens: true });
  const words = clean.split(' ').filter(Boolean);
  const looksLikeSentence = words.length > MAX_TERM_WORDS || /[.!?]\s+\S/.test(clean);
  if (!looksLikeSentence) return { term: tidyTerm(clean), example: '' };
  return { term: '', example: capPassage(clean) };
}

async function handlePending(item) {
  if (!item?.text) return;
  await chrome.storage.session.remove('pendingSelection');
  await store.ready;
  showMessage('');
  $('empty').hidden = true;
  $('pdf-hint').hidden = true;
  if (item.fromForm) {
    // From the save form on a website, to translate with AI. The learner starts that here, with a click.
    form.open({ term: item.term, example: item.text, source: item.source, context: item.context, passage: item.passage, translate: true, askFirst: true });
    return;
  }
  const { term, example } = interpretSelection(item.text);
  const pageUrl = item.pageUrl || '';
  const isPdf = looksLikePdfUrl(pageUrl);
  const source = isPdf ? pageUrl : textFragmentUrl(pageUrl, example || term);
  // Chrome passes on the selected text only, so the title is all that is known about what surrounds it.
  form.open({ term, example, source, context: { title: item.title } });
  // In the LingoLens reader the text around the selection is known too.
  $('pdf-hint').hidden = !(isPdf && example);
  $('open-this-pdf').onclick = () => send('OPEN_READER', { file: pageUrl }).catch((err) => showMessage(err.message, 'error'));
}

$('open-reader').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('src/reader/reader.html') }));

chrome.storage.session.get('pendingSelection').then(({ pendingSelection }) => handlePending(pendingSelection));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.pendingSelection?.newValue) handlePending(changes.pendingSelection.newValue);
});
