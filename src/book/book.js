/*
 * The book reader: one EPUB book from the learner's own computer, opened from the library
 * (book.html?id=...).
 *
 * A book is shown one part at a time (a part is one page file of the book, mostly a chapter). Only that
 * part is read and built (chapter.js), and the next one is prepared while the learner reads. Saved and
 * harder words are marked without changing the text (marks.js), any word or passage can be saved or
 * translated (word-picker.js), and the place in the book is kept.
 *
 * The learner scrolls or turns pages (flow.js). A place is { part, block, at, gap }: the first paragraph on
 * screen and how far into it the screen begins, so it stays right when the size of the text changes.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import '../shared/cefr-data.js';
import '../shared/levels.js';
import { h, icon, ICONS } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { createSaveForm } from '../ui/save-form.js';
import { createWordPicker } from '../ui/word-picker.js';
import { createWordTip } from '../ui/word-tip.js';
import { LEARN_CSS, createLearnList } from '../ui/learn-list.js';
import { suggestFrom, wordsToLearn } from '../shared/suggest.js';
import { extractSentence } from '../shared/text-tools.js';
import { bookSource } from '../shared/pasted-text.js';
import { chapterOf, parentEntry, partOfOldChapter } from '../shared/epub.js';
import { listBooks, readBook, setBookPlace, takeBook } from './books.js';
import { fetchLibraryFile, syncAccountNow } from '../ui/account-sync.js';
import { keepPref, pullPrefs } from '../ui/view-prefs.js';
import { safeSheet } from './book-style.js';
import { buildChapter, parsePage, rangeIn, stylesOf, withoutNoteBrackets } from './chapter.js';
import { createMarks } from './marks.js';
import { createBookmarks } from './bookmarks.js';
import { createKeys } from './keys.js';
import { createPaging, createScrolling, listenToWheel } from './flow.js';
import { createSearch } from './search-panel.js';
import { markOpened } from '../ui/opened-here.js';

const $ = (id) => document.getElementById(id);
const View = globalThis.LVBookView;
const root = document.documentElement;
const VIEW_KEY = 'lingolens-book-view'; // kept by view.js
const SIDEBAR_KEY = 'lingolens-book-sidebar';
// What the learner chose on another computer is brought in before the book is drawn, and shown at once when it changes later.
await pullPrefs([VIEW_KEY, SIDEBAR_KEY], (key) => key === VIEW_KEY && setView());
View.read();
const text = $('book-text');
const WIDE = 1000; // from this width on, the sidebar stands next to the text (see book.css)
const KEPT_PARTS = 3; // parts kept ready: the one on screen and its neighbours
const LETTERS_PER_MINUTE = 1100; // about 190 words, a careful reader of a second language
const MOST_WORDS = 60; // in the list of words to learn, the ones used most
const LONGEST_NOTE = 1500; // letters. What a link leads to is shown in a small box up to this length
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' };

const bookId = new URLSearchParams(location.search).get('id');
const store = createVocabStore();
let book = null;
let now = null; // the part on screen: what buildChapter returns, with { part, sections }
let chapterNow = null; // the chapter around it, see chapterOf
let sectionNow = null;

function toast(message, kind = '') {
  const el = $('toast');
  el.textContent = message;
  el.className = `toast${kind === 'error' || kind === 'problem' ? ' problem' : ''}`;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 5000);
}

/* ---------- parts of the book ---------- */

const ready = new Map(); // part -> promise of the built part, the last used at the end
const sheets = new Map(); // the style sheets a part uses -> promise of the safe one

function sheetFor({ paths, texts }) {
  const key = JSON.stringify([paths, texts]);
  if (!sheets.has(key)) sheets.set(key, Promise.all(paths.filter(book.has).map((path) => book.bytes(path).then((bytes) => new TextDecoder().decode(bytes), () => ''))).then((files) => safeSheet([...files, ...texts])));
  return sheets.get(key);
}

async function build(part) {
  const { path } = book.parts[part];
  const page = parsePage(await book.markup(part));
  const built = buildChapter(page, path);
  built.letters = 0;
  for (const block of built.blocks) {
    block.before = built.letters; // how much text comes before it
    built.letters += block.text.length;
  }
  built.part = part;
  built.sheet = await sheetFor(stylesOf(page, path));
  built.sections = sectionsOf(built);
  return built;
}

/** A part of the book, built once and kept for a while. */
function prepare(part) {
  const made = ready.get(part) || build(part);
  ready.delete(part);
  ready.set(part, made);
  made.catch(() => ready.delete(part));
  for (const [old, promise] of ready) {
    if (ready.size <= KEPT_PARTS) break;
    if (old === now?.part) continue;
    ready.delete(old);
    promise.then(letGo, () => {});
  }
  return made;
}

function letGo({ pictures }) {
  for (const { url } of pictures) if (url) URL.revokeObjectURL(url);
}

/** Where each entry of the table of contents starts in a part: [{ entry, block }]. */
function sectionsOf({ part, anchors, blocks }) {
  return book.contents
    .filter((entry) => entry.part === part)
    .map((entry) => {
      const el = entry.id && anchors.get(entry.id);
      const after = (block) => block.el === el || el.contains(block.el) || block.el.contains(el) || !!(el.compareDocumentPosition(block.el) & Node.DOCUMENT_POSITION_FOLLOWING);
      return { entry, block: el ? Math.max(0, blocks.findIndex(after)) : 0 };
    });
}

/* ---------- pictures ---------- */

const watcher = new IntersectionObserver((seen) => seen.forEach(({ target, isIntersecting }) => isIntersecting && loadPicture(target)), { rootMargin: '1800px 0px' });
const waiting = new WeakMap(); // an <img> -> its picture

async function loadPicture(img) {
  watcher.unobserve(img);
  const picture = waiting.get(img);
  if (!picture || picture.started) return;
  picture.started = true;
  try {
    const type = picture.svg ? TYPES.svg : TYPES[picture.path.split('.').pop().toLowerCase()];
    if (!type) throw new Error('not a picture');
    picture.url = URL.createObjectURL(new Blob([picture.svg || (await book.bytes(picture.path))], { type }));
    img.src = picture.url;
    await img.decode();
  } catch {
    img.classList.add('lost');
    if (img.alt) img.after(h('em', null, `[${img.alt}]`));
  }
  img.classList.remove('waiting');
  if (flow === paging && now?.root.contains(img)) settleSoon();
}

let loading = null; // the part whose pictures are being loaded
/** With pages, all pictures of the part are loaded, the nearest first, so that the number of pages is right soon. */
async function loadPictures() {
  const part = now;
  const left = () => part.pictures.filter((picture) => !picture.started);
  left().filter(({ img }) => paging.isNear(img)).forEach(({ img }) => loadPicture(img));
  if (loading === part) return;
  loading = part;
  for (let more = left(); more.length && now === part && flow === paging; more = left()) await Promise.all(more.slice(0, 6).map(({ img }) => loadPicture(img)));
  if (loading === part) loading = null;
}

let settling = 0;
/** Pictures take their place when they are loaded, which can push the text to other pages. */
function settleSoon() {
  settling ||= requestAnimationFrame(() => {
    settling = 0;
    settle();
  });
}

/* ---------- the place in the book ---------- */

const scrolling = createScrolling({ now: () => now });
const paging = createPaging({ now: () => now, main: document.querySelector('.page'), text });
let flow = View.read().flow === 'pages' ? paging : scrolling;

const placeNow = () => ({ part: now.part, ...flow.place() });

/** How much of the part is read, from 0 to 1. */
function readOfPart() {
  if (flow.isAtEnd()) return 1;
  const block = flow.first();
  if (block < 0 || !now.letters) return 0;
  return now.blocks[block].before / now.letters;
}

let saveTimer = 0;
function keepPlace() {
  clearTimeout(saveTimer);
  if (!now) return;
  const place = placeNow();
  history.replaceState({ ...history.state, place }, '');
  setBookPlace(bookId, place, progressNow()).catch(() => {});
}

function progressNow() {
  const total = book.parts.reduce((n, part) => n + part.size, 0) || 1;
  const before = book.parts.slice(0, now.part).reduce((n, part) => n + part.size, 0);
  return (before + book.parts[now.part].size * readOfPart()) / total;
}

/** The minutes left in the chapter, which can go on in the parts after this one. */
function minutesLeft() {
  const perByte = now.letters / (book.parts[now.part].size || 1);
  const later = book.parts.slice(now.part + 1, chapterNow.last + 1).reduce((n, part) => n + part.size, 0);
  return (now.letters * (1 - readOfPart()) + later * Math.min(1, perByte)) / LETTERS_PER_MINUTE;
}

/** The entry of the contents a block of a part belongs to, or undefined before the first one. */
function sectionAt(block, { part, sections } = now) {
  let section = null;
  for (const one of sections) if (one.block <= block && (!section || one.block >= section.block)) section = one;
  // A part without a place in the contents goes on with the section before it.
  return (section || sections[0])?.entry || book.contents.findLast((entry) => entry.part >= 0 && entry.part < part);
}

/**
 * The headings above a place in the text, from the chapter to the nearest one, for the AI translation. They
 * come from the contents and from the page, as each of them can have a heading that the other leaves out.
 */
function headingOf(range) {
  const node = range.startContainer;
  const block = now.blocks.findLastIndex(({ el }) => el.contains(node) || !!(el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
  const names = [];
  for (let entry = sectionAt(Math.max(0, block)); entry; entry = parentEntry(book.contents, entry)) names.unshift(entry.label);
  const above = now.blocks.slice(0, Math.max(0, block)).findLast(({ el }) => /^h[1-6]$/.test(el.localName));
  const nearest = above?.text.replace(/\s+/g, ' ').trim();
  const letters = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (nearest && !names.some((name) => letters(nearest).includes(letters(name)) || letters(name).includes(letters(nearest)))) names.push(nearest);
  while (names.length > 1 && names.join(' > ').length > 200) names.shift(); // the nearest heading says the most
  return names.join(' > ');
}

let settled = null; // the place after the last scroll, to come back to when the window gets another width
let widthThen = innerWidth;
window.addEventListener('resize', () => {
  if (innerWidth === widthThen && flow === scrolling) return;
  if (innerWidth < WIDE && widthThen >= WIDE) showSidebar(false); // there it would lie over the text
  widthThen = innerWidth;
  settle();
});

/** Shows the same place again after the text got another shape. */
function settle() {
  if (!now || !settled) return;
  flow.show(settled);
  if (flow === paging) moved(false); // no scrolling tells the reader to look again
}

/** Shows the place in the bar and marks the section in the contents. */
function updatePlace() {
  if (!now) return;
  settled = placeNow();
  bookmarks.update();
  const percent = Math.round(progressNow() * 100);
  const minutes = minutesLeft();
  $('progress-bar').style.transform = `scaleX(${percent / 100})`;
  const left = now.letters > 400 ? `, ${minutes < 1 ? 'less than 1 min' : `about ${Math.round(minutes)} min`} left in this chapter` : '';
  $('place').replaceChildren(`${percent}%`, h('span', { class: 'left' }, left));
  $('place').title = $('place').textContent;

  if (flow === paging) {
    const { page, count } = paging.pages();
    $('page-now').textContent = `Page ${page + 1} of ${count}`;
    $('turn-back').disabled = page === 0 && now.part === 0;
    $('turn-on').disabled = page === count - 1 && now.part === book.parts.length - 1;
    loadPictures();
  }

  const section = sectionAt(flow.reading());
  if (section === sectionNow) return;
  sectionNow = section;
  $('section').textContent = section?.label || book.title;
  $('section').title = $('section').textContent;
  markSection();
}

let landed = 0; // where the text stood after the last move
let frame = 0;
/** The text was scrolled or a page was turned. read: by the learner, who reads on from here. */
function moved(read = true) {
  hideNote();
  tip.hide();
  if (read && flow.isFarFrom(landed)) $('go-back').hidden = true;
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    updatePlace();
  });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(keepPlace, 400);
}
window.addEventListener('scroll', () => flow === scrolling && moved(), { passive: true });

/** Turns the page, and goes on in the next or the previous part of the book at the end of this one. */
function turn(by) {
  if (!now) return;
  picker.hide();
  window.getSelection()?.removeAllRanges(); // what was selected is on the page before
  const { page, count } = paging.pages();
  if (paging.turn(Math.max(-page, Math.min(count - 1 - page, by)) || by)) return moved();
  const part = now.part + Math.sign(by);
  if (!Number.isFinite(by) || part < 0 || part >= book.parts.length) return;
  keepPlace();
  $('go-back').hidden = true;
  const place = { block: -1, at: by < 0 ? 1 : 0 };
  history.replaceState({ ...history.state, place: { part, ...place } }, '');
  show(part, place);
}
$('turn-back').append(icon(ICONS.prev, 24));
$('turn-on').append(icon(ICONS.next, 24));
$('turn-back').addEventListener('click', () => turn(-1));
$('turn-on').addEventListener('click', () => turn(1));
listenToWheel(document.querySelector('.page'), (by) => !form.isOpen() && turn(by), () => flow === paging);
text.addEventListener('focusin', ({ target }) => {
  // The Tab key can lead to a link on another page.
  if (flow !== paging || !now || paging.isOnPage(target)) return;
  paging.showElement(target);
  moved();
});
window.addEventListener('pagehide', keepPlace);

/* ---------- moving through the book ---------- */

let moves = 0;

/** Shows a part of the book. where: a place in it, or { id } for an element. */
async function show(part, where = {}) {
  const mine = ++moves;
  let next;
  try {
    next = await prepare(part);
  } catch {
    next = { part, blocks: [], anchors: new Map(), pictures: [], sections: [], letters: 0, sheet: new CSSStyleSheet(), root: h('p', null, 'This part of the book could not be read. The file may be damaged. You can go on with the next part.') };
  }
  if (mine !== moves) return;
  if (form.isOpen()) form.close();
  picker.hide();
  hideNote();
  $('message').hidden = true;
  if (next !== now) {
    watcher.disconnect();
    now = next;
    chapterNow = chapterOf(book, part);
    document.adoptedStyleSheets = [now.sheet];
    text.replaceChildren(now.root);
    flow.layout();
    for (const picture of now.pictures) {
      waiting.set(picture.img, picture);
      if (!picture.started) watcher.observe(picture.img);
    }
  }
  const target = where.id && now.anchors.get(where.id);
  if (where.word) showWord(where.word);
  else if (target) flow.showElement(target);
  else flow.show(where);
  landed = flow.spot();
  sectionNow = null; // so that the bar is filled again
  showEnds();
  updatePlace();
  if (learnFor !== chapterNow.first) showLearn(); // the list stays as it is inside a chapter, with its focus
  marks.show(now.blocks, flow.first());
  bookmarks.show();
  markFound();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(keepPlace, 400);
  const idle = globalThis.requestIdleCallback || setTimeout;
  if (part + 1 < book.parts.length) idle(() => mine === moves && prepare(part + 1).catch(() => {}));
}

/**
 * Goes to another place, so that the Back button of the browser leads here again. link: the learner followed
 * a link in the text. steps: looking at one place after another, where Back leads to before the first one.
 */
function go(part, where = {}, { link = false, steps = false } = {}) {
  if (!(part >= 0 && part < book.parts.length)) return;
  const again = steps && history.state?.steps;
  if (!again) keepPlace();
  history[again ? 'replaceState' : 'pushState']({ place: { part, ...where, word: undefined }, link, steps }, '');
  $('go-back').hidden = !link;
  return show(part, where);
}
window.addEventListener('popstate', ({ state }) => {
  if (!book || !state?.place) return;
  clearTimeout(saveTimer); // the place on screen must not be kept as the place to go back to
  $('go-back').hidden = !state.link;
  show(state.place.part, state.place);
});
$('go-back').addEventListener('click', () => history.back());

function showEnds() {
  const { part } = now;
  const name = (i) => book.contents.find((entry) => entry.part === i)?.label || (book.parts[i].title ? `${book.parts[i].title}, continued` : `Part ${i + 1}`);
  for (const [id, to] of [['prev', part - 1], ['next', part + 1]]) {
    const exists = to >= 0 && to < book.parts.length;
    $(id).disabled = !exists;
    $(`${id}-end`).hidden = !exists;
    if (exists) $(`${id}-end`).querySelector('span').textContent = name(to);
  }
  $('ends').hidden = false;
}
for (const [id, step] of [['prev', -1], ['next', 1]]) for (const name of [id, `${id}-end`]) $(name).addEventListener('click', () => go(now.part + step));
$('prev').append(icon(ICONS.prev));
$('next').append(icon(ICONS.next));

/* ---------- links and notes ---------- */

const partOf = (path) => book.parts.findIndex((part) => part.path === path);

async function followLink(a) {
  const part = partOf(a.dataset.path);
  const { id } = a.dataset;
  if (part < 0) return toast('This link leads to a page that is not in the book.', 'problem');
  if (a.dataset.note && id && (await showNote(a, part, id))) return;
  go(part, id ? { id } : {}, { link: true });
}

const note = $('note');
function hideNote() {
  note.hidden = true;
}

/** Shows what a link leads to in a small box next to it. False when that is not a short note. */
async function showNote(a, part, id) {
  const rect = a.getBoundingClientRect();
  const target = (await prepare(part).catch(() => null))?.anchors.get(id);
  const el = target?.closest('li, p, dd, aside, td, div:not(.book-page), section');
  const length = el?.textContent.trim().length || 0;
  if (!length || length > LONGEST_NOTE) return false;
  const copy = el.cloneNode(true);
  copy.querySelectorAll('img').forEach((img) => img.remove());
  note.className = 'note book-text';
  note.replaceChildren(h('div', null, [...copy.childNodes]), h('button', { class: 'note-go', type: 'button', onclick: () => go(part, { id }, { link: true }) }, 'Go to this note'));
  note.hidden = false;
  note.scrollTop = 0;
  const { left, top } = globalThis.LV.placeCard({ anchor: rect, card: { width: note.offsetWidth, height: note.offsetHeight }, width: innerWidth, height: innerHeight, minTop: 64, gap: 8 });
  note.style.left = `${left}px`;
  note.style.top = `${top}px`;
  note.focus({ preventScroll: true });
  return true;
}

for (const area of [text, note]) {
  area.addEventListener('click', (event) => {
    const a = event.target.closest('a[data-path]');
    if (!a) return;
    event.preventDefault();
    followLink(a);
  });
}
document.addEventListener('mousedown', (event) => {
  if (!event.target.closest('.note')) hideNote();
  if (!event.target.closest('.menu-wrap')) showMenu(false);
  if (innerWidth < WIDE && !event.target.closest('.sidebar, .bar')) showSidebar(false);
});

/* ---------- saving words ---------- */

const form = createSaveForm({ store, dismissOutside: true, exampleLabel: 'Sentence from the book', onSaved: (_result, message, kind) => toast(message, kind) });
$('form-layer').append(form.el);

const chapterName = () => (now && book.parts[now.part].title) || '';
const picker = createWordPicker({
  root: text,
  bubble: $('save-bubble'),
  form,
  ignore: '.bar, .sidebar, .ends, .go-back, .note, .save-bubble, .sf-card',
  skip: (el) => !!el.dataset?.note,
  tidy: withoutNoteBrackets,
  source: () => bookSource(book.title, chapterName()),
  about: (range) => ({ title: book.title, heading: headingOf(range) }),
});

const marks = createMarks({ store });
const tip = createWordTip({ tip: $('tip'), area: text, store, savedAt: marks.savedAt, levelAt: marks.levelAt, isFormOpen: () => form.isOpen() });
text.addEventListener('mousemove', (event) => text.classList.toggle('on-word', !event.buttons && !!tip.savedUnder(event)), { passive: true });
text.addEventListener('click', (event) => {
  if (event.detail > 1 || event.target.closest('a') || !window.getSelection()?.isCollapsed) return;
  const hit = tip.savedUnder(event);
  if (!hit) return;
  tip.hide();
  picker.openWord(store.byKey.get(hit.key)?.word || hit.range.toString(), hit.range);
});

/* ---------- the sidebar: contents, words to learn, search and bookmarks ---------- */

const rows = new Map(); // an entry of the contents -> { button, fold, list, parent }

function renderContents() {
  const top = h('ol');
  const open = [{ depth: -1, list: top, entry: null }];
  book.contents.forEach((entry, i) => {
    while (open.at(-1).depth >= entry.depth) open.pop();
    const parent = open.at(-1);
    const button = h('button', { class: 'entry-go', type: 'button', disabled: entry.part < 0, onclick: () => goToEntry(entry) }, entry.label);
    const row = { button, parent: parent.entry, fold: null, list: null };
    const line = h('div', { class: 'entry' }, button);
    const item = h('li', null, line);
    if (book.contents[i + 1]?.depth > entry.depth) {
      row.list = h('ol', { hidden: true });
      row.fold = h('button', { class: 'fold', type: 'button', 'aria-expanded': 'false', 'aria-label': `Parts of ${entry.label}`, onclick: () => unfold(row, row.list.hidden) });
      line.prepend(row.fold);
      item.append(row.list);
      open.push({ depth: entry.depth, list: row.list, entry });
    }
    rows.set(entry, row);
    parent.list.append(item);
  });
  $('panel-contents').replaceChildren(top);
}

function unfold(row, on) {
  if (!row?.list) return;
  row.list.hidden = !on;
  row.fold.setAttribute('aria-expanded', String(on));
}

function goToEntry(entry) {
  if (innerWidth < WIDE) showSidebar(false);
  go(entry.part, entry.id ? { id: entry.id } : {});
}

/** Marks the section on screen in the contents, and opens the chapter it belongs to. */
function markSection() {
  $('panel-contents').querySelector('[aria-current]')?.removeAttribute('aria-current');
  const row = rows.get(sectionNow);
  if (!row) return;
  row.button.setAttribute('aria-current', 'true');
  for (let up = row.parent; up; up = rows.get(up).parent) unfold(rows.get(up), true);
  if ($('sidebar').hidden || $('panel-contents').hidden) return;
  const panel = $('panel-contents').getBoundingClientRect();
  const box = row.button.getBoundingClientRect();
  if (box.top < panel.top || box.bottom > panel.bottom) $('panel-contents').scrollTop += box.top - panel.top - panel.height / 3;
}

function showSidebar(open) {
  if ($('sidebar').hidden === !open) return;
  const place = now && innerWidth >= WIDE && placeNow(); // the text gets another width
  $('sidebar').hidden = !open;
  root.classList.toggle('sidebar-open', open);
  $('sidebar-toggle').setAttribute('aria-expanded', String(open));
  if (place) {
    settled = place;
    settle();
  }
  if (open) markSection();
  showLearn();
  markFound();
}
$('sidebar-toggle').append(icon('M4 6h16M4 12h16M4 18h10'));
$('sidebar-toggle').addEventListener('click', () => {
  showSidebar($('sidebar').hidden);
  keepPref(SIDEBAR_KEY, $('sidebar').hidden ? 'closed' : 'open');
});

const tabs = [...document.querySelectorAll('.tab')];
function openTab(name) {
  for (const tab of tabs) {
    tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
    $(`panel-${tab.dataset.tab}`).hidden = tab.dataset.tab !== name;
  }
  markSection();
  showLearn();
  markFound();
}
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    openTab(tab.dataset.tab);
    if (tab.dataset.tab === 'find') search.focus();
  });
}

document.head.append(h('style', null, LEARN_CSS));
const steps = new Map(); // word -> the number of the use shown last, from 1
const learnList = createLearnList({
  formatAt: (_at, word) => stepLabel(word),
  jumpTitle: 'Go to where it is used, and again for the next place',
  onJump: (word) => {
    const step = (steps.get(word.word) || 0) % word.places.length;
    steps.set(word.word, step + 1);
    const { at, start, end } = word.places[step];
    if (innerWidth < WIDE) showSidebar(false);
    go(at.part, { word: { block: at.block, start, end } }, { link: true, steps: true });
    return stepLabel(word);
  },
  sourceFor: (word) => bookSource(book.title, book.parts[word.at.part].title),
});
$('panel-learn').append(h('p', { id: 'learn-chapter', class: 'learn-chapter' }), learnList.el);

function stepLabel({ word, places }) {
  const step = steps.get(word);
  return step && places.length > 1 ? `${step} of ${places.length}` : 'Show';
}

/** Shows a word of the part on screen and makes it stand out. */
function showWord({ block: i, start, end }) {
  const block = now.blocks[i];
  if (!block) return;
  flow.showRange(rangeIn(block, start, end), i);
  marks.flash(block, start, end);
}

/** The text of a part in lines, for the words to learn and the search: [{ text, code, at: { part, block }, section }]. */
const partLines = new Map(); // text is small, so it is kept for the whole visit
async function linesOf(part) {
  if (!partLines.has(part)) {
    const built = part === now.part ? now : { ...buildChapter(parsePage(await book.markup(part)), book.parts[part].path), part };
    built.sections ||= sectionsOf(built);
    partLines.set(part, built.blocks.map((block, i) => ({ text: block.text, code: !!block.el.closest('pre'), at: { part, block: i }, section: sectionAt(i, built)?.label || '' })));
  }
  return partLines.get(part);
}

let learnRun = 0;
let learnFor = -1; // the first part of the chapter in the list
/** Lists the harder words of the whole chapter, also when the book keeps it in several parts. */
async function showLearn() {
  if (!now || $('sidebar').hidden || $('panel-learn').hidden) return;
  const mine = ++learnRun;
  const { first, last, label } = chapterNow;
  if (learnFor !== first) {
    learnFor = first;
    steps.clear();
    $('panel-learn').scrollTop = 0;
  }
  const from = suggestFrom(store.settings.levelMarks);
  const isSaved = (word) => !!(store.find(word) || store.baseOf(word));
  const lines = [];
  $('learn-chapter').textContent = label;
  for (let part = first; part <= last; part++) {
    if (!partLines.has(part) && part > first) await new Promise((resolve) => setTimeout(resolve)); // the page stays quick
    lines.push(...(await linesOf(part).catch(() => [])).filter((line) => !line.code)); // program code is not for learning words
    if (mine !== learnRun) return;
  }
  const words = wordsToLearn(lines, { from, isSaved, exampleOf: (text, start, end) => withoutNoteBrackets(extractSentence(text, start, end)), limit: Infinity });
  learnList.setWords(words.slice(0, MOST_WORDS), { from, total: words.length, empty: `There are no words at ${from} or harder in this chapter that you have not saved yet.` });
}

const chapterNames = new Map(); // part -> the name of its chapter
const search = createSearch({
  el: $('panel-find'),
  parts: () => book.parts.length,
  linesOf,
  chapterName(part) {
    if (!chapterNames.has(part)) chapterNames.set(part, chapterOf(book, part).label);
    return chapterNames.get(part);
  },
  onGo({ at, start, end }) {
    if (innerWidth < WIDE) showSidebar(false);
    go(at.part, { word: { block: at.block, start, end } }, { link: true, steps: true });
  },
  onChange: () => markFound(),
});
/** Marks what is searched for in the text, as long as the search is open. */
function markFound() {
  marks.find($('sidebar').hidden || $('panel-find').hidden ? null : search.pattern());
}
$('find-open').append(icon('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5'));
function openSearch() {
  showSidebar(true);
  openTab('find');
  search.focus();
}
$('find-open').addEventListener('click', openSearch);

const bookmarks = createBookmarks({
  id: bookId,
  button: $('bookmark'),
  el: $('panel-marks'),
  here() {
    let place = placeNow();
    const next = now.blocks[place.block + 1];
    // When only the end of a paragraph is left at the top, the learner means the next one.
    if (place.block >= 0 && place.at > 0.5 && next && flow.sees(place.block + 1)) place = { part: now.part, block: place.block + 1, at: 0, gap: 0 };
    if (place.block < 0 && now.blocks[0] && flow.sees(0)) place = { part: now.part, block: 0, at: 0, gap: 0 };
    const words = withoutNoteBrackets(now.blocks[place.block]?.text || '').replace(/\s+/g, ' ').trim();
    return { ...place, section: sectionAt(place.block)?.label || book.title, text: words.length > 120 ? `${words.slice(0, 120).replace(/\s\S*$/, '')}\u2026` : words, progress: progressNow() };
  },
  onScreen() {
    if (!now) return { part: -1, first: 0, last: 0 };
    const first = flow.first();
    if (first === 0 && !flow.sees(0)) return { part: now.part, first: -1, last: 0 }; // only a picture is on screen
    let last = first;
    while (first >= 0 && last + 1 < now.blocks.length && flow.sees(last + 1)) last++;
    return { part: now.part, first, last };
  },
  blockOf: ({ part, block }) => (part === now?.part ? now.blocks[block]?.el : undefined),
  onGo(one) {
    if (innerWidth < WIDE) showSidebar(false);
    go(one.part, { block: one.block, at: one.at, gap: one.gap || 16 }, { link: true, steps: true });
  },
  onFull: (message) => toast(message, 'problem'),
});

/* ---------- text size and colours ---------- */

function showMenu(open) {
  $('view-menu').hidden = !open;
  $('view-toggle').setAttribute('aria-expanded', String(open));
}
$('view-toggle').addEventListener('click', () => showMenu($('view-menu').hidden));

function showView(view) {
  $('size-now').textContent = `${view.size}`;
  $('smaller').disabled = view.size <= View.SIZES[0];
  $('larger').disabled = view.size >= View.SIZES.at(-1);
  for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-checked', String(view[button.dataset.view] === button.value));
}

/** Changes how the text looks, and stays at the same sentence. Without a name it shows what another computer chose. */
function setView(name, value) {
  const place = now && placeNow();
  const view = name ? View.set(name, value) : View.read();
  if (name) keepPref(VIEW_KEY, localStorage.getItem(VIEW_KEY)); // view.js keeps it in this browser, this is for the other computers
  showView(view);
  const next = view.flow === 'pages' ? paging : scrolling;
  if (next !== flow) flow.leave();
  flow = next;
  if (!place) return;
  settled = place;
  settle();
  updatePlace();
}
for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => setView(button.dataset.view, button.value));
for (const [id, step] of [['smaller', -1], ['larger', 1]]) {
  $(id).addEventListener('click', () => {
    const size = View.SIZES[View.SIZES.indexOf(View.read().size) + step];
    if (size) setView('size', size);
  });
}
showView(View.read());

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  if (!note.hidden) hideNote();
  else if (!$('view-menu').hidden) {
    showMenu(false);
    $('view-toggle').focus();
  }
});

/* ---------- keyboard shortcuts ---------- */

/** Opens a tab of the sidebar, or closes the sidebar when that tab is open already. */
function toggleTab(name) {
  const isOpen = !$('sidebar').hidden && !$(`panel-${name}`).hidden;
  openTab(name);
  showSidebar(!isOpen);
}
/** The same as the arrows in the bar, with a way back for a key that was pressed by accident in the middle of a part. */
const step = (by) => (flow === paging ? turn(by) : go(now.part + by, {}, { link: scrollY > innerHeight / 2 && readOfPart() < 1 }));
const keys = createKeys({
  dialog: $('keys'),
  busy: () => !now || form.isOpen(),
  turnPages(by) {
    if (flow !== paging) return false;
    turn(by);
    return true;
  },
  actions: {
    next: () => step(1),
    previous: () => step(-1),
    save: () => picker.openSelection() || toast('Select a word or some text first, and then press S to save or translate it.'),
    bookmark: () => $('bookmark').click(),
    find: openSearch,
    contents: () => toggleTab('contents'),
    words: () => toggleTab('learn'),
    larger: () => $('larger').click(),
    smaller: () => $('smaller').click(),
  },
});
$('keys-open').addEventListener('click', () => {
  showMenu(false);
  keys.help();
});

/* ---------- start ---------- */

store.onChange(() => {
  if (!now) return;
  marks.refresh();
  showLearn();
});
history.scrollRestoration = 'manual';

/** A book of which LingoLens keeps no copy: the learner chooses its file again, and it is read from there. */
function askForFile(entry) {
  return new Promise((resolve) => {
    const note = h('p', { class: 'small', role: 'status' });
    const choose = async (event) => {
      const [file] = event.target.files || [];
      event.target.value = '';
      if (!file) return;
      const chosen = await readBook(file, entry).catch(() => null);
      if (!chosen) return (note.textContent = `That file is not "${entry.title}". Please choose the file of this book.`);
      $('message').textContent = 'Opening the book';
      resolve(chosen);
    };
    $('message').replaceChildren(
      h('p', null, `The file of "${entry.title}" is not kept in LingoLens. Choose it again to go on where you stopped.`),
      h('label', { class: 'btn primary' }, 'Choose the file', h('input', { type: 'file', accept: '.epub,application/epub+zip', hidden: true, onchange: choose })),
      note,
      h('p', { class: 'small' }, h('a', { href: '../text/text.html' }, 'Back to the library'))
    );
  });
}

async function start() {
  await syncAccountNow(); // the place may have moved on another computer
  const find = async () => (await listBooks()).find((item) => item.id === bookId);
  let entry = await find();
  book = entry && (await takeBook(bookId));
  if (!book) {
    // A book another computer added: its file is in the learner's Google Drive.
    $('message').textContent = 'Getting this book from your Google Drive. A large book can take a minute.';
    if (await fetchLibraryFile(bookId)) entry = await find();
    book = entry && (await takeBook(bookId));
  }
  if (!book && entry) book = await askForFile(entry);
  if (!book) return $('message').replaceChildren('This book is no longer on this computer. Please open its file again in the ', h('a', { href: '../text/text.html' }, 'library'), '.');
  markOpened(bookId); // the library lists it under what is read on this computer
  document.title = `${book.title} | LingoLens`;
  $('book-title').textContent = book.title;
  $('book-title').title = `${book.title}${book.author ? ` by ${book.author}` : ''}`;
  renderContents();
  let wide = innerWidth >= 1200;
  try {
    wide = innerWidth >= WIDE && (localStorage.getItem(SIDEBAR_KEY) || (wide ? 'open' : 'closed')) === 'open';
  } catch {
    /* storage not available */
  }
  showSidebar(wide);
  const place = history.state?.place || entry.place || { part: entry.chapter ? await partOfOldChapter(book, entry.chapter) : 0 };
  const part = Math.min(Math.max(0, place.part || 0), book.parts.length - 1);
  history.replaceState({ ...history.state, place: { ...place, part } }, '');
  $('go-back').hidden = !history.state.link;
  await show(part, place);
  for (const id of ['find-open', 'tab-find', 'bookmark']) $(id).disabled = false;
  await bookmarks.load();
}
start().catch(() => ($('message').textContent = 'This book could not be opened. The file may be damaged.'));
