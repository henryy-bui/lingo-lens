/*
 * The library, and the reader of pasted texts.
 *
 *   Library  open an EPUB book or a PDF or paste a new text, and open the ones read before, which are
 *            kept on this computer and, for a learner who is signed in, on their other computers too
 *            (src/lib/account-sync.js). A book opens in the book reader (src/book/), a PDF in the PDF
 *            reader (src/reader/)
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
import { libraryFiles } from '../lib/library-files.js';
import { markOpened, OPENED_KEY, OPENED_READY_KEY, readOpened } from '../ui/opened-here.js';
import { handOver, listRecent, pageToOpen, pdfCover, removeRecent } from '../reader/recent.js';
import { keepPref, pullPrefs } from '../ui/view-prefs.js';
import { arrangeShelf, linkIn, nextToRead, pdfStatus } from '../shared/shelf.js';
import { syncAccountNow, syncLine } from '../ui/account-sync.js';
import { MAX_TEXT_CHARS, addText, cleanText, makeText, markParts, paragraphsOf, removeText, sourceOf } from '../shared/pasted-text.js';

const $ = (id) => document.getElementById(id);
const { normalizeTerm, matchTermAt } = globalThis.LV;
const Levels = globalThis.LVLevels;
const STORE_KEY = 'pastedTexts';

const store = createVocabStore();
let texts = []; // the texts kept on this computer, the newest first
let books = []; // the EPUB books kept on this computer, the one read last first
let pdfs = []; // the PDFs opened last, see src/reader/recent.js
let reading = null; // the text on screen: { item, paragraphs }
let phraseIndex = new Map();
let toastTimer = 0;

function toast(message, kind = '', undo = null) {
  const el = $('toast');
  el.replaceChildren(message, ...(undo ? [h('button', { id: 'toast-undo', type: 'button', onclick: undo }, 'Undo')] : []));
  el.className = `toast${kind === 'error' || kind === 'problem' ? ' problem' : ''}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
    el.replaceChildren(); // Undo held the file of the removed book: letting go of it lets Chrome free the space on the disk
  }, undo ? 10000 : 5000);
}

/** Says what was removed and offers to bring it back. restore puts it back where it is kept. */
function removed(title, restore) {
  renderLibrary();
  toast(`Removed "${title}". Its saved words stay in your sheet.`, '', async () => {
    try {
      await restore();
      [books, pdfs] = [await listBooks(), await listRecent()];
      renderLibrary();
      toast(`"${title}" is back in your library.`);
    } catch {
      toast(`"${title}" could not be brought back. Please open it again.`, 'error');
    }
  });
}

const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const wordsText = (n) => `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`;
const bookPage = (id) => `../book/book.html?id=${encodeURIComponent(id)}`;
const pdfPage = (query) => `../reader/reader.html?${query}`;
const saveTexts = () => chrome.storage.local.set({ [STORE_KEY]: texts });

/* ---------- the library ---------- */

const covers = new Map(); // id of a book or PDF -> promise of the address of its cover, or of '' without one

function coverBox({ id, title, cover, excerpt }) {
  if (excerpt) return h('span', { class: 'cover' }, h('span', { class: 'text-cover', 'aria-hidden': 'true' }, excerpt));
  const box = h('span', { class: 'cover' }, h('span', { class: 'no-cover', 'aria-hidden': 'true' }, title));
  if (!covers.has(id)) covers.set(id, Promise.all(covers.values()).then(() => cover(id)).then((blob) => (blob ? URL.createObjectURL(blob) : ''), () => '')); // one after another
  covers.get(id).then((src) => src && box.replaceChildren(h('img', { src, alt: '' })));
  return box;
}

function dropCover(id) {
  covers.get(id)?.then((src) => src && URL.revokeObjectURL(src));
  covers.delete(id);
}

/* Books, PDFs and texts are kept in their own ways, and look the same on the shelf. */
function bookItem(book) {
  const progress = book.progress || 0;
  const read = progress >= 0.995 ? 'Finished' : progress >= 0.005 ? `${Math.round(progress * 100)}% read` : book.chapter || book.place?.part > 0 ? 'Started' : 'Not started yet';
  return { id: book.id, kind: 'EPUB', file: true, title: book.title, by: book.author, href: bookPage(book.id), cover: coverOf, progress, read, status: progress >= 0.995 ? 'finished' : read === 'Not started yet' ? 'new' : 'reading', at: Date.parse(book.read || book.at) || 0, remove: () => removeBookItem(book) };
}

function siteOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function pdfItem(pdf) {
  const page = pageToOpen(pdf.id, pdf) || 1;
  const title = pdf.title || pdf.name || 'Untitled PDF';
  const href = pdfPage(pdf.kind === 'url' ? `file=${encodeURIComponent(pdf.url)}` : `local=${encodeURIComponent(pdf.id)}`);
  return { id: pdf.id, kind: 'PDF', file: pdf.kind === 'local', title, by: pdf.kind === 'url' ? siteOf(pdf.url) : '', href, cover: pdfCover, progress: pdf.pages ? Math.min(1, page / pdf.pages) : 0, read: pdf.pages ? `Page ${page} of ${pdf.pages}` : '', status: pdfStatus(page, pdf.pages), at: pdf.openedAt || 0, remove: () => removePdfItem(pdf, title) };
}

function textItem(text) {
  return { id: text.id, kind: 'TEXT', title: text.title, by: siteOf(text.link), href: `#read=${text.id}`, excerpt: text.text.slice(0, 400), read: wordsText(text.words), at: Date.parse(text.read || text.at) || 0, remove: () => removeItem(text) };
}

const progressBar = ({ progress }) => h('div', { class: 'book-progress', 'aria-hidden': 'true' }, h('div', { style: `width: ${Math.round(progress * 100)}%` }));

/* The learner decides for each book and PDF whether its file goes to Google Drive (see src/lib/account-sync.js). */
const SEND_KEY = 'fileSync';
let sendChoices = {};
let inDrive = {}; // the files Drive has, by the id of their book or PDF
let syncing = false; // signed in, with the library kept the same on all computers

function driveChoice(item) {
  if (!item.file || !syncing) return null;
  const on = sendChoices[item.id] ? sendChoices[item.id] === 'on' : !!store.settings?.sendFiles || !!inDrive[item.id]; // as sendChoice of account-sync.js
  const choose = async () => {
    const { [SEND_KEY]: chosen = {} } = await chrome.storage.local.get(SEND_KEY);
    await chrome.storage.local.set({ [SEND_KEY]: { ...chosen, [item.id]: on ? 'off' : 'on' } });
  };
  const title = on
    ? 'The file is kept in your Google Drive, for your other computers. Click to keep it on this computer only.'
    : 'The file stays on this computer. Click to keep it in your Google Drive too, for your other computers.';
  return h('button', { class: 'link book-drive', type: 'button', 'aria-pressed': String(on), 'aria-label': `Keep the file of ${item.title} in Google Drive`, title, onclick: choose }, on ? 'Drive: on' : 'Drive: off');
}

function bookCard(item) {
  return h(
    'li',
    { class: 'book' },
    h(
      'a',
      { class: 'book-open', href: item.href, title: item.title },
      coverBox(item),
      h('span', { class: 'book-name' }, item.title),
      h('span', { class: 'book-author' }, h('span', { class: 'book-kind' }, item.kind === 'TEXT' ? 'Text' : item.kind), item.by ? ` ${item.by}` : null)
    ),
    item.kind === 'TEXT' ? null : progressBar(item),
    h('div', { class: 'book-foot' }, h('span', null, item.read), h('button', { class: 'link danger', type: 'button', 'aria-label': `Remove ${item.title}`, onclick: item.remove }, 'Remove')),
    driveChoice(item)
  );
}

const SORT_KEY = 'lingolens-library-sort';

const KINDS = [['all', 'All'], ['EPUB', 'EPUB'], ['PDF', 'PDF'], ['TEXT', 'Text']];
let shelfKind = 'all';

const everything = () => [...books.map(bookItem), ...pdfs.map(pdfItem), ...texts.map(textItem)];

/* Two lists: what was opened on this computer, and everything of the account. */
const TAB_KEY = 'lingolens-library-tab';
const TABS = [['here', 'Reading', 'What you opened on this computer'], ['all', 'Library', 'Everything in your library, on all your computers']];
let openedHere = {};

/** What was opened here. The first time, that is what this computer holds: the texts, the PDFs from the web and the books and PDFs whose file is here. */
async function loadOpened() {
  const kept = await chrome.storage.local.get([SEND_KEY, 'syncFiles']);
  [sendChoices, inDrive] = [kept[SEND_KEY] || {}, kept.syncFiles || {}];
  openedHere = await readOpened();
  if ((await chrome.storage.local.get(OPENED_READY_KEY))[OPENED_READY_KEY]) return;
  const files = await Promise.all(['book', 'pdf'].map((kind) => libraryFiles.ids(kind).catch(() => [])));
  const here = new Set(files.flat().map(String));
  const linked = new Set(pdfs.filter((pdf) => pdf.kind === 'url').map((pdf) => String(pdf.id)));
  await markOpened(...everything().filter((item) => item.kind === 'TEXT' || here.has(String(item.id)) || linked.has(String(item.id))).map((item) => item.id));
  await chrome.storage.local.set({ [OPENED_READY_KEY]: true });
  openedHere = await readOpened();
}

function renderContinue() {
  const item = nextToRead(everything());
  $('continue').hidden = !item;
  if (!item) return;
  $('continue').replaceChildren(
    coverBox(item),
    h('div', { class: 'continue-about' }, h('h2', null, 'Continue reading'), h('strong', { title: item.title }, item.title), h('span', { class: 'muted small' }, item.read), progressBar(item)),
    h('a', { class: 'btn primary', href: item.href, 'aria-label': `Continue ${item.title}` }, 'Continue')
  );
}

function renderShelf() {
  const whole = everything();
  const mine = whole.filter((item) => openedHere[item.id]);
  const tab = mine.length && localStorage.getItem(TAB_KEY) !== 'all' ? 'here' : 'all'; // with nothing opened here, the library is shown
  const all = tab === 'here' ? mine : whole;
  $('shelf-tabs').hidden = !whole.length;
  for (const button of $('shelf-tabs').children) {
    const here = button.dataset.tab === 'here';
    button.disabled = here && !mine.length;
    button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
    button.lastChild.textContent = (here ? mine : whole).length;
  }
  const link = linkIn($('shelf-query').value);
  const query = link ? '' : $('shelf-query').value.trim();
  const has = (kind) => all.some((item) => item.kind === kind);
  const mixed = KINDS.filter(([kind]) => has(kind)).length > 1; // with one type there is nothing to choose
  if (!mixed || !has(shelfKind)) shelfKind = 'all';
  const sort = localStorage.getItem(SORT_KEY) || 'recent';
  const shown = arrangeShelf(all, { query, kind: shelfKind, sort });
  $('book-list').replaceChildren(...shown.map(bookCard));

  $('book-intro').hidden = whole.length > 0;
  $('shelf-query').placeholder = all.length ? 'Search, or paste a link to a PDF' : 'Paste a link to a PDF';
  $('shelf-sort').hidden = all.length < 2;
  $('shelf-sort').value = sort;
  $('shelf-kinds').hidden = !mixed;
  for (const button of $('shelf-kinds').children) {
    button.hidden = button.dataset.kind !== 'all' && !has(button.dataset.kind);
    button.setAttribute('aria-pressed', String(button.dataset.kind === shelfKind));
    button.lastChild.textContent = arrangeShelf(all, { query, kind: button.dataset.kind }).length;
  }

  const narrowed = !!query || shelfKind !== 'all';
  $('shelf-info').hidden = !link && !narrowed;
  $('shelf-open-link').hidden = !link;
  $('shelf-clear').hidden = !narrowed || !!link;
  $('shelf-count').textContent = link ? 'This is a link. Press Enter to open it.' : !narrowed ? '' : shown.length ? `Showing ${shown.length} of ${all.length}` : all.length ? 'Nothing in your library matches.' : 'Your library is empty.';
}

/* The bar over the shelf stays under the top bar while the learner scrolls. */
const topBar = document.querySelector('.top');
const shelfBar = $('shelf-bar');
const topHeight = () => Math.floor(topBar.getBoundingClientRect().height);
const markStuck = () => shelfBar.classList.toggle('stuck', getComputedStyle(shelfBar).position === 'sticky' && $('book-list').getBoundingClientRect().top < shelfBar.getBoundingClientRect().bottom);
new ResizeObserver(() => document.documentElement.style.setProperty('--top-h', `${topHeight()}px`)).observe(topBar);
window.addEventListener('scroll', markStuck, { passive: true });

/** Shows the shelf again from its first row, as a shorter shelf could end above the screen and take the bar with it. */
function refilter() {
  renderShelf();
  const above = $('books').getBoundingClientRect().top - topHeight();
  if (above < 0) window.scrollBy(0, above);
  markStuck();
}

$('shelf-query').addEventListener('input', refilter);
$('shelf-tabs').append(
  ...TABS.map(([tab, label, title]) =>
    h('button', { type: 'button', 'data-tab': tab, title, onclick: () => (localStorage.setItem(TAB_KEY, tab), refilter()) }, label, h('span'))
  )
);
$('shelf-kinds').append(...KINDS.map(([kind, label]) => h('button', { type: 'button', 'data-kind': kind, onclick: () => ((shelfKind = kind), refilter()) }, label, h('span'))));
$('shelf-clear').addEventListener('click', () => {
  $('shelf-query').value = '';
  shelfKind = 'all';
  refilter();
  $('shelf-query').focus();
});
$('shelf-sort').addEventListener('change', () => {
  keepPref(SORT_KEY, $('shelf-sort').value); // the order is remembered, also on the other computers. The search and the type are not
  refilter();
});
function openLink() {
  const link = linkIn($('shelf-query').value);
  if (link) location.href = pdfPage(`file=${encodeURIComponent(link)}`);
}
$('shelf-open-link').addEventListener('click', openLink);
$('shelf-bar').addEventListener('submit', (event) => {
  event.preventDefault();
  openLink();
});
// The same key as in the book reader.
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || reading || $('paste-dialog').open || event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.('input, textarea, select')) return;
  event.preventDefault();
  $('shelf-query').focus();
  $('shelf-query').select();
});

function renderLibrary() {
  renderContinue();
  renderShelf();
}

async function removeItem(item) {
  const at = texts.findIndex((text) => text.id === item.id);
  texts = removeText(texts, item.id);
  await saveTexts();
  removed(item.title, () => {
    texts = removeText(texts, item.id).toSpliced(at, 0, item);
    return saveTexts();
  });
}

async function removeBookItem(book) {
  const marks = (await listBookmarks(book.id)).length;
  if (marks && !confirm(`Remove "${book.title}"? Its ${marks === 1 ? 'bookmark is' : `${marks} bookmarks are`} removed too.`)) return;
  const restore = await removeBook(book.id);
  dropCover(book.id);
  books = await listBooks();
  removed(book.title, restore);
}

async function removePdfItem(pdf, title) {
  const restore = await removeRecent(pdf.id);
  dropCover(pdf.id);
  pdfs = await listRecent();
  removed(title, restore);
}

async function openChosen(file) {
  $('book-note').textContent = `Opening ${file.name}`;
  try {
    if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
      await handOver(file);
      $('book-note').textContent = '';
      location.href = pdfPage('open=1');
      return;
    }
    const entry = await addBook(file, { keep: store.settings?.keepBooks !== false });
    $('book-note').textContent = '';
    location.href = bookPage(entry.id);
  } catch (err) {
    // The reasons a book cannot be read are written for the learner. Anything else is a fault.
    $('book-note').textContent = err instanceof EpubError ? err.message : err instanceof ZipError ? 'This file is not an EPUB book or a PDF, or it is damaged.' : 'This file could not be opened. Please try again.';
  }
}

$('book-input').addEventListener('change', () => {
  const file = $('book-input').files?.[0];
  $('book-input').value = '';
  if (file) openChosen(file);
});

// A book or PDF can be dropped anywhere on the library.
const bringsFile = (event) => !reading && [...(event.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', (event) => {
  if (!bringsFile(event)) return;
  event.preventDefault();
  document.body.classList.add('dropping');
});
document.addEventListener('dragleave', (event) => !event.relatedTarget && document.body.classList.remove('dropping'));
document.addEventListener('drop', (event) => {
  document.body.classList.remove('dropping');
  if (!bringsFile(event)) return;
  event.preventDefault();
  const file = event.dataTransfer.files[0];
  if (file) openChosen(file);
});

$('paste-open').addEventListener('click', () => $('paste-dialog').showModal());
$('paste-cancel').addEventListener('click', () => $('paste-dialog').close()); // what was typed is still there next time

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
  $('paste-dialog').close();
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
  document.title = item ? `${item.title} | LingoLens` : 'LingoLens Library';
  if (item) {
    item.read = new Date().toISOString(); // the shelf puts what was read last first
    markOpened(item.id);
    saveTexts();
    renderText();
    window.scrollTo(0, 0);
  } else {
    if (params.get('read')) history.replaceState(null, '', location.pathname);
    renderLibrary();
  }
}

$('back').addEventListener('click', () => (location.hash = ''));
window.addEventListener('hashchange', route);
/* ---------- the same library on every computer ---------- */

async function renderSync() {
  const { authAccount, accountSyncStatus } = await chrome.storage.local.get(['authAccount', 'accountSyncStatus']);
  const line = syncLine({ signedIn: !!authAccount, on: store.settings?.syncAccount !== false, status: accountSyncStatus });
  $('sync-note').textContent = line;
  $('sync-note').hidden = !line;
  const now = !!authAccount && store.settings?.syncAccount !== false;
  if (now !== syncing) {
    syncing = now;
    if (!reading) renderShelf();
  }
}

let shelfTimer = 0;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.accountSyncStatus || changes.authAccount) renderSync();
  // Another tab of the library added or removed a text, or another computer did.
  if (changes[STORE_KEY]) {
    texts = changes[STORE_KEY].newValue || [];
    if (!reading) renderLibrary();
  }
  if (changes[SEND_KEY] || changes.syncFiles) {
    if (changes[SEND_KEY]) sendChoices = changes[SEND_KEY].newValue || {};
    if (changes.syncFiles) inDrive = changes.syncFiles.newValue || {};
    if (!reading) renderShelf();
  }
  // A book, PDF or text was opened in another tab.
  if (changes[OPENED_KEY]) {
    openedHere = changes[OPENED_KEY].newValue || {};
    if (!reading) renderShelf();
  }
  // The cover of a book another computer added came from Drive: the books shown without one ask again.
  if (changes.coversAt) {
    for (const [id, cover] of [...covers]) cover.then((src) => src || covers.get(id) !== cover || covers.delete(id));
    setTimeout(() => reading || renderLibrary(), 300);
  }
  // A book or PDF another computer added, removed or read on. The lists are read once for several changes.
  if (!changes.epubBooks && !changes.readerRecent) return;
  clearTimeout(shelfTimer);
  shelfTimer = setTimeout(async () => {
    [books, pdfs] = [await listBooks(), await listRecent()];
    if (!reading) renderLibrary();
  }, 300);
});
store.onChange(() => (reading ? !form.isOpen() && renderText() : renderSync().then(renderShelf))); // also a setting changed in the popup

// Back on this tab after a while: what the other computers changed meanwhile is asked for, which costs one small request.
document.addEventListener('visibilitychange', () => document.hidden || syncAccountNow(15000).then(renderSync));
const showOrder = () => reading || renderShelf(); // the order of the shelf chosen on another computer
Promise.all([chrome.storage.local.get(STORE_KEY), listBooks(), listRecent(), store.ready, pullPrefs([SORT_KEY], showOrder)]).then(async ([saved, kept, opened]) => {
  texts = Array.isArray(saved[STORE_KEY]) ? saved[STORE_KEY] : [];
  books = kept;
  pdfs = opened;
  await loadOpened();
  route();
  renderSync();
  syncAccountNow(15000).then(renderSync); // what the other computers changed arrives through chrome.storage
});
