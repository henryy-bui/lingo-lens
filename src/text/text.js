/*
 * The text reader page.
 *
 *   Library  paste a new text or open an EPUB book, and open the texts and books read before,
 *            which are kept on this computer. A book opens in the book reader (src/book/)
 *   Reader   one text as clean paragraphs. Saved words are marked, harder words are underlined when
 *            level marks are on, and any word, phrase or passage can be saved or translated. "Words to
 *            learn" lists the harder words that are not saved yet.
 *
 * The page address says what is shown: #read=<text id> for a text, nothing for the library.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import '../shared/cefr-data.js';
import '../shared/levels.js';
import { h } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { createSaveForm } from '../ui/save-form.js';
import { createWordPicker } from '../ui/word-picker.js';
import { LEARN_CSS, createLearnList } from '../ui/learn-list.js';
import { suggestFrom, wordsToLearn } from '../shared/suggest.js';
import { buildVocabIndex, extractSentence, findKnownTerms, textFragmentUrl } from '../shared/text-tools.js';
import { EpubError } from '../shared/epub.js';
import { ZipError } from '../shared/zip.js';
import { addBook, listBookmarks, listBooks, removeBook } from '../book/books.js';
import { coverOf } from '../book/covers.js';
import { MAX_TEXT_CHARS, addText, cleanText, makeText, markParts, paragraphsOf, removeText, sourceOf } from '../shared/pasted-text.js';

const $ = (id) => document.getElementById(id);
const { normalizeTerm, matchTermAt } = globalThis.LV;
const Levels = globalThis.LVLevels;
const STORE_KEY = 'pastedTexts';

const store = createVocabStore();
let texts = []; // the texts kept on this computer, the newest first
let books = []; // the EPUB books kept on this computer, the one read last first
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
const bookPage = (id) => `../book/book.html?id=${encodeURIComponent(id)}`;
const saveTexts = () => chrome.storage.local.set({ [STORE_KEY]: texts });

/* ---------- the library ---------- */

const covers = new Map(); // book id -> promise of the address of its cover, or of '' without one

function coverBox(book) {
  const box = h('span', { class: 'cover' }, h('span', { class: 'no-cover', 'aria-hidden': 'true' }, book.title));
  if (!covers.has(book.id)) covers.set(book.id, Promise.all(covers.values()).then(() => coverOf(book.id)).then((blob) => (blob ? URL.createObjectURL(blob) : ''), () => '')); // one after another
  covers.get(book.id).then((src) => src && box.replaceChildren(h('img', { src, alt: '' })));
  return box;
}

function bookCard(book) {
  const progress = book.progress || 0;
  const read = progress >= 0.995 ? 'Finished' : progress >= 0.005 ? `${Math.round(progress * 100)}% read` : book.chapter || book.place?.part > 0 ? 'Started' : 'Not started yet';
  return h(
    'li',
    { class: 'book' },
    h(
      'a',
      { class: 'book-open', href: bookPage(book.id), title: book.title },
      coverBox(book),
      h('span', { class: 'book-name' }, book.title),
      book.author ? h('span', { class: 'book-author' }, book.author) : null
    ),
    h('div', { class: 'book-progress', 'aria-hidden': 'true' }, h('div', { style: `width: ${Math.round(progress * 100)}%` })),
    h('div', { class: 'book-foot' }, h('span', null, read), h('button', { class: 'link danger', type: 'button', 'aria-label': `Remove ${book.title}`, onclick: () => removeBookItem(book) }, 'Remove'))
  );
}

function renderLibrary() {
  $('book-list').replaceChildren(...books.map(bookCard));
  $('book-title').textContent = books.length ? 'Your books' : 'Read an EPUB book';
  $('book-intro').hidden = books.length > 0;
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

async function removeBookItem(book) {
  const marks = (await listBookmarks(book.id)).length;
  if (marks && !confirm(`Remove "${book.title}"? Its ${marks === 1 ? 'bookmark is' : `${marks} bookmarks are`} removed too.`)) return;
  await removeBook(book.id);
  covers.get(book.id)?.then((src) => src && URL.revokeObjectURL(src));
  covers.delete(book.id);
  books = await listBooks();
  renderLibrary();
  toast(`Removed "${book.title}" from this computer. The words you saved from it stay in your sheet.`);
}

$('book-input').addEventListener('change', async () => {
  const file = $('book-input').files?.[0];
  $('book-input').value = '';
  if (!file) return;
  $('book-note').textContent = `Opening ${file.name}`;
  try {
    const entry = await addBook(file);
    $('book-note').textContent = '';
    location.href = bookPage(entry.id);
  } catch (err) {
    // The reasons a book cannot be read are written for the learner. Anything else is a fault.
    $('book-note').textContent = err instanceof EpubError ? err.message : err instanceof ZipError ? 'This file is not an EPUB book, or it is damaged.' : 'This book could not be opened. Please try again.';
  }
});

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

/** What is saved with a word as its source: the link or the title of the text. */
const sourceNow = (example) => sourceOf(reading?.item, example, textFragmentUrl);

/* ---------- words to learn ---------- */

document.head.append(h('style', null, LEARN_CSS));
const learnList = createLearnList({
  formatAt: (index) => `Paragraph ${index + 1}`,
  jumpTitle: 'Go to the paragraph where it is used first',
  onJump: (word) => showParagraph(word.at),
  sourceFor: (word) => sourceNow(word.example),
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

const picker = createWordPicker({
  root: $('text-body'),
  bubble: $('save-bubble'),
  form,
  ignore: '.top, .reader-top, .learn, .save-bubble, .sf-card',
  source: sourceNow,
  about: () => ({ title: reading?.item.title }),
});

// A click on a saved word opens it in the form, to see its meaning or mark it as known.
$('text-body').addEventListener('click', (event) => {
  const mark = event.target.closest('mark.known');
  if (!mark || event.detail > 1 || !window.getSelection()?.isCollapsed) return;
  const range = document.createRange();
  range.selectNodeContents(mark);
  picker.openWord(store.byKey.get(mark.dataset.key)?.word || mark.textContent, range);
});

/* ---------- which view is shown ---------- */

function route() {
  const params = new URLSearchParams(location.hash.slice(1));
  // Where a book was before it got a page of its own.
  if (params.get('book')) return location.replace(bookPage(params.get('book')));
  const item = texts.find((text) => text.id === params.get('read')) || null;
  if (form.isOpen()) form.close();
  picker.hide();
  $('loading').hidden = true;
  reading = item && { item, paragraphs: paragraphsOf(item.text) };
  $('library-view').hidden = !!item;
  $('reader-view').hidden = !item;
  document.title = item ? `${item.title} | LingoLens Text reader` : 'LingoLens Text reader';
  if (item) {
    renderText();
    window.scrollTo(0, 0);
  } else {
    if (params.get('read')) history.replaceState(null, '', location.pathname);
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

Promise.all([chrome.storage.local.get(STORE_KEY), listBooks(), store.ready]).then(([saved, kept]) => {
  texts = Array.isArray(saved[STORE_KEY]) ? saved[STORE_KEY] : [];
  books = kept;
  if (books.length) $('library-view').prepend($('books')); // a learner with books comes here to go on reading
  route();
});
