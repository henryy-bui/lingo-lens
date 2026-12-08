/*
 * The text reader page.
 *
 *   Library  paste a new text, and open the texts read before, which are kept on this computer
 *   Reader   one text as clean paragraphs. Saved words are marked, harder words are underlined when
 *            level marks are on, and any word or short phrase can be saved with its sentence as
 *            the example. "Words to learn" lists the harder words that are not saved yet.
 *
 * The page address says what is shown: #read=<text id> for a text, nothing for the library.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import '../shared/cefr-data.js';
import '../shared/levels.js';
import { h, icon } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { createSaveForm } from '../ui/save-form.js';
import { LEARN_CSS, createLearnList } from '../ui/learn-list.js';
import { suggestFrom, wordsToLearn } from '../shared/suggest.js';
import { buildVocabIndex, extractSentence, findKnownTerms, textFragmentUrl, tidyTerm } from '../shared/text-tools.js';
import { MAX_TEXT_CHARS, addText, cleanText, makeText, markParts, paragraphsOf, removeText, sourceOf } from '../shared/pasted-text.js';

const $ = (id) => document.getElementById(id);
const { normalizeTerm, matchTermAt } = globalThis.LV;
const Levels = globalThis.LVLevels;
const STORE_KEY = 'pastedTexts';

const store = createVocabStore();
let texts = []; // the texts kept on this computer, the newest first
let reading = null; // the text on screen: { item, paragraphs }
let phraseIndex = new Map();
let toastTimer = 0;

function toast(message, kind = '') {
  const el = $('toast');
  el.textContent = message;
  el.className = `toast${kind === 'error' || kind === 'problem' ? ' problem' : ''}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 5000);
}

const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const wordsText = (n) => `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`;
const saveTexts = () => chrome.storage.local.set({ [STORE_KEY]: texts });

/* ---------- the library ---------- */

function renderLibrary() {
  $('recent').hidden = texts.length === 0;
  $('recent-list').replaceChildren(
    ...texts.map((item) =>
      h(
        'li',
        { class: 'recent-item' },
        h('button', { class: 'recent-open', type: 'button', onclick: () => (location.hash = `read=${item.id}`) }, h('strong', null, item.title), h('span', null, `${wordsText(item.words)}, added on ${shortDate(item.at)}`)),
        h('button', { class: 'btn small danger', type: 'button', 'aria-label': `Remove ${item.title}`, onclick: () => removeItem(item) }, 'Remove')
      )
    )
  );
}

async function removeItem(item) {
  texts = removeText(texts, item.id);
  await saveTexts();
  renderLibrary();
  toast(`Removed "${item.title}" from this computer. The words you saved from it stay in your sheet.`);
}

$('paste-text').addEventListener('input', () => {
  const length = cleanText($('paste-text').value).length;
  $('paste-note').textContent = $('paste-text').value.trim().length > MAX_TEXT_CHARS ? `This text is long. The first ${MAX_TEXT_CHARS.toLocaleString()} characters are kept.` : length ? `${wordsText(makeText({ text: $('paste-text').value }).words)}` : '';
});

$('paste-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const item = makeText({ text: $('paste-text').value, title: $('paste-title-input').value, link: $('paste-link').value });
  if (!item) {
    $('paste-note').textContent = 'Please paste some text first.';
    $('paste-text').focus();
    return;
  }
  texts = addText(texts, item);
  await saveTexts();
  $('paste-form').reset();
  $('paste-note').textContent = '';
  location.hash = `read=${item.id}`;
});

/* ---------- the reader ---------- */

const isSaved = (word) => {
  const norm = normalizeTerm(word);
  return !!norm && (store.byKey.has(norm) || !!matchTermAt(norm.split(' '), 0, phraseIndex));
};

function paragraphEl(text, index) {
  const from = store.settings?.levelMarks || '';
  const parts = markParts(text, findKnownTerms(text, phraseIndex), from ? Levels.levelMarks(text, from) : []);
  return h(
    'p',
    { 'data-i': index },
    parts.map((part) => {
      if (part.key) {
        const entry = store.byKey.get(part.key);
        return h('mark', { class: `known${entry?.status === 'known' ? ' mastered' : ''}`, 'data-key': part.key, title: entry ? `${entry.word}: ${entry.meaning || 'saved'}` : null }, part.text);
      }
      if (part.level) return h('span', { class: `lvl lvl-${part.level.toLowerCase()}`, title: Levels.describeLevel(part.level) }, part.text);
      return part.text;
    })
  );
}

function renderText() {
  if (!reading) return;
  const { item, paragraphs } = reading;
  phraseIndex = buildVocabIndex([...store.byKey.values()]).phraseIndex;
  $('text-title').textContent = item.title;
  $('text-meta').replaceChildren(`${wordsText(item.words)}, added on ${shortDate(item.at)}`, ...(item.link ? ['. ', h('a', { href: item.link, target: '_blank', rel: 'noopener' }, 'Open where it comes from')] : []));
  $('text-body').replaceChildren(...paragraphs.map(paragraphEl));
  renderLearn();
}

/* ---------- words to learn ---------- */

document.head.append(h('style', null, LEARN_CSS));
const learnList = createLearnList({
  formatAt: (index) => `Paragraph ${index + 1}`,
  jumpTitle: 'Go to the paragraph where it is used first',
  onJump: (word) => showParagraph(word.at),
  sourceFor: (word) => sourceOf(reading?.item, word.example, textFragmentUrl),
});
$('learn-panel').append(learnList.el);

function renderLearn() {
  if (!reading || $('learn-panel').hidden) return;
  const from = suggestFrom(store.settings?.levelMarks);
  const lines = reading.paragraphs.map((text, at) => ({ text, at }));
  learnList.setWords(wordsToLearn(lines, { from, isSaved, exampleOf: (text, start, end) => extractSentence(text, start, end) }), {
    from,
    empty: `There are no words at ${from} or harder in this text that you have not saved yet.`,
  });
}

function showParagraph(index) {
  const el = $('text-body').querySelector(`p[data-i="${index}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('here');
  setTimeout(() => el.classList.remove('here'), 1800);
}

$('learn-toggle').addEventListener('click', () => {
  const open = $('learn-panel').hidden;
  $('learn-panel').hidden = !open;
  $('learn-toggle').setAttribute('aria-pressed', String(open));
  renderLearn();
  if (open) $('learn-panel').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

/* ---------- saving words ---------- */

const form = createSaveForm({
  store,
  dismissOutside: true,
  exampleLabel: 'Sentence from the text',
  onSaved: (_result, message, kind) => toast(message, kind),
});
$('form-layer').append(form.el);

function place(el, rect, gap = 10) {
  const { left, top } = globalThis.LV.placeCard({ anchor: rect, card: { width: el.offsetWidth, height: el.offsetHeight }, width: innerWidth, height: innerHeight, minTop: 64, gap });
  el.style.top = `${top}px`;
  el.style.left = `${left}px`;
}

let formAnchor = null;
function openSaveForm(term, example, rect) {
  $('save-bubble').hidden = true;
  formAnchor = rect;
  form.open({ term, example, source: sourceOf(reading?.item, example, textFragmentUrl) });
  place(form.el, rect);
}
new ResizeObserver(() => form.isOpen() && formAnchor && place(form.el, formAnchor)).observe(form.el);

/** The sentence around the characters `start` to `end` of a paragraph. */
const sentenceAt = (paragraph, start, end) => extractSentence(reading.paragraphs[Number(paragraph.dataset.i)] || paragraph.textContent, start, end) || paragraph.textContent.trim();

/** Where a range sits inside its paragraph, as character offsets. */
function offsetsIn(paragraph, range) {
  const before = document.createRange();
  before.selectNodeContents(paragraph);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  return { start, end: start + range.toString().length };
}

/** The words selected inside one paragraph, with their sentence, or null. */
function selectedWords() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const node = range.commonAncestorContainer;
  const paragraph = (node.nodeType === 1 ? node : node.parentElement)?.closest?.('.text-body p');
  const text = tidyTerm(selection.toString());
  if (!paragraph || !text || text.split(' ').length > 6) return null;
  const { start, end } = offsetsIn(paragraph, range);
  return { text, sentence: sentenceAt(paragraph, start, end), rect: range.getBoundingClientRect(), lines: [...range.getClientRects()] };
}

$('save-bubble').append(icon(globalThis.LV.SAVE_ICON, 20));

document.addEventListener('mouseup', (event) => {
  if (!reading || event.button !== 0 || event.target.closest('.save-bubble, .sf-card')) return;
  const point = { x: event.clientX, y: event.clientY };
  setTimeout(() => {
    const picked = selectedWords();
    const bubble = $('save-bubble');
    if (!picked) {
      bubble.hidden = true;
      return;
    }
    bubble.hidden = false;
    bubble.onclick = () => {
      window.getSelection()?.removeAllRanges();
      openSaveForm(picked.text, picked.sentence, picked.rect);
    };
    // The round save button, just under the selected line and next to where the mouse was released.
    const spot = globalThis.LV.placeSaveButton({ lines: picked.lines.length ? picked.lines : [picked.rect], point, width: innerWidth, height: innerHeight, minTop: 64 });
    bubble.style.left = `${spot.left}px`;
    bubble.style.top = `${spot.top}px`;
  });
});

// A double click selects one word: the form opens straight away, without the round button.
$('text-body').addEventListener('dblclick', () => {
  const picked = selectedWords();
  if (!picked || picked.text.includes(' ')) return;
  window.getSelection()?.removeAllRanges();
  openSaveForm(picked.text, picked.sentence, picked.rect);
});

// A click on a saved word opens it in the form, to see its meaning or mark it as known.
$('text-body').addEventListener('click', (event) => {
  const mark = event.target.closest('mark.known');
  if (!mark || !window.getSelection()?.isCollapsed) return;
  const range = document.createRange();
  range.selectNodeContents(mark);
  const paragraph = mark.closest('p');
  const { start, end } = offsetsIn(paragraph, range);
  openSaveForm(store.byKey.get(mark.dataset.key)?.word || mark.textContent, sentenceAt(paragraph, start, end), mark.getBoundingClientRect());
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (form.isOpen()) form.handleKey?.(event);
  $('save-bubble').hidden = true;
});
window.addEventListener('scroll', () => ($('save-bubble').hidden = true), { passive: true });

/* ---------- which view is shown ---------- */

function route() {
  const id = new URLSearchParams(location.hash.slice(1)).get('read');
  const item = id ? texts.find((text) => text.id === id) : null;
  if (form.isOpen()) form.close();
  $('save-bubble').hidden = true;
  $('loading').hidden = true;
  reading = item ? { item, paragraphs: paragraphsOf(item.text) } : null;
  $('library-view').hidden = !!item;
  $('reader-view').hidden = !item;
  document.title = item ? `${item.title} | LingoLens Text reader` : 'LingoLens Text reader';
  if (item) {
    renderText();
    window.scrollTo(0, 0);
  } else {
    if (id) history.replaceState(null, '', location.pathname);
    renderLibrary();
  }
}

$('back').addEventListener('click', () => (location.hash = ''));
window.addEventListener('hashchange', route);
chrome.storage.onChanged.addListener((changes, area) => {
  // Another tab of the text reader added or removed a text.
  if (area !== 'local' || !changes[STORE_KEY]) return;
  texts = changes[STORE_KEY].newValue || [];
  if (!reading) renderLibrary();
});
store.onChange(() => reading && !form.isOpen() && renderText());

Promise.all([chrome.storage.local.get(STORE_KEY), store.ready]).then(([saved]) => {
  texts = Array.isArray(saved[STORE_KEY]) ? saved[STORE_KEY] : [];
  route();
});
