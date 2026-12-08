/*
 * LingoLens Reader: a PDF.js based reader where any word can be saved to the vocabulary sheet.
 *
 * Double-click a word to open the save form straight away, or select a phrase and press the
 * "Save to LingoLens" bubble. The example is the full sentence around the selection, taken
 * from the page's text layer. Words already in the sheet are highlighted on the page.
 *
 * The sidebar shows page thumbnails, the PDF's contents and the learner's saved words found in
 * the PDF. Ctrl+F searches the whole PDF. Pages can be shown light, sepia or dark, and focus mode
 * hides everything but the page.
 */
if (window.top !== window) throw new Error('LingoLens Reader does not run inside a frame.');

import '../ui/report-errors.js';
import '../shared/common.js';
import '../shared/cefr-data.js';
import '../shared/levels.js';
import * as pdfjsLib from '../../vendor/pdfjs/build/pdf.min.mjs';
import { h, icon, ICONS, send } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { createSaveForm } from '../ui/save-form.js';
import { textWithOffsets } from '../ui/dom-text.js';
import { cleanPdfText, extractSentence, tidyTerm } from '../shared/text-tools.js';
import { marksInRuns } from '../shared/pdf-text.js';
import { addRecent, listRecent, loadLocalFile, removeRecent, updateRecentPage } from './recent.js';
import { createThumbnails } from './thumbnails.js';
import { renderOutline } from './outline.js';
import { createDocWords } from './doc-words.js';

// pdf_viewer.mjs reads globalThis.pdfjsLib when it loads, so it must be imported afterwards.
globalThis.pdfjsLib = pdfjsLib;
const { EventBus, FindState, PDFFindController, PDFLinkService, PDFViewer, LinkTarget } = await import('../../vendor/pdfjs/web/pdf_viewer.mjs');

const assetUrl = (path) => chrome.runtime.getURL(`vendor/pdfjs/${path}`);
pdfjsLib.GlobalWorkerOptions.workerSrc = assetUrl('build/pdf.worker.min.mjs');

const $ = (id) => document.getElementById(id);
const els = {
  root: document.documentElement,
  toolbar: $('toolbar'),
  container: $('viewerContainer'),
  viewer: $('viewer'),
  screen: $('screen'),
  title: $('doc-title'),
  pageControls: $('page-controls'),
  zoomControls: $('zoom-controls'),
  centerDivider: $('center-divider'),
  pageInput: $('page-input'),
  pageCount: $('page-count'),
  prev: $('prev-page'),
  next: $('next-page'),
  zoomIn: $('zoom-in'),
  zoomOut: $('zoom-out'),
  zoomSelect: $('zoom-select'),
  sidebarToggle: $('sidebar-toggle'),
  sidebar: $('sidebar'),
  findToggle: $('find-toggle'),
  findbar: $('findbar'),
  findInput: $('find-input'),
  findCount: $('find-count'),
  findPrev: $('find-prev'),
  findNext: $('find-next'),
  findCase: $('find-case'),
  findWhole: $('find-whole'),
  findClose: $('find-close'),
  wordsToggle: $('words-toggle'),
  wordsBadge: $('words-badge'),
  displayToggle: $('display-toggle'),
  displayMenu: $('display-menu'),
  focusToggle: $('focus-toggle'),
  openOriginal: $('open-original'),
  fileInput: $('file-input'),
  progress: $('progress'),
  bubble: $('bubble'),
  tip: $('tip'),
  formLayer: $('form-layer'),
  toast: $('toast'),
};

const READER_ICONS = {
  sidebar: 'M4 5h16v14H4zM9.5 5v14',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M20 20l-4.8-4.8',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  words: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11',
  display: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 3v18M12 8h6M12 12h8M12 16h6',
};

els.prev.append(icon(ICONS.prev));
els.next.append(icon(ICONS.next));
els.zoomIn.append(icon(ICONS.plus));
els.zoomOut.append(icon(ICONS.minus));
els.sidebarToggle.append(icon(READER_ICONS.sidebar));
els.findToggle.append(icon(READER_ICONS.search));
els.findPrev.append(icon(READER_ICONS.up));
els.findNext.append(icon(READER_ICONS.down));
els.findClose.append(icon(ICONS.close));
els.wordsToggle.prepend(icon(READER_ICONS.words));
els.displayToggle.append(icon(READER_ICONS.display));

const MAX_TERM_WORDS = 8;
const doc = { url: null, name: '', key: '', kind: 'url', pdf: null, task: null };
const knownRanges = new Map(); // pageNumber -> [{ range, key }]
const levelRanges = new Map(); // pageNumber -> [{ range, level }], harder words not saved yet
const LEVEL_HIGHLIGHTS = ['B1', 'B2', 'C1', 'C2'];
let pending = null;
let toastTimer = null;

/* ---------- small helpers ---------- */

function readPref(name, fallback = '') {
  try {
    return localStorage.getItem(`lingolens-reader-${name}`) ?? fallback;
  } catch {
    return fallback;
  }
}

function writePref(name, value) {
  try {
    localStorage.setItem(`lingolens-reader-${name}`, value);
  } catch {
    /* storage not available */
  }
}

function isTyping(target) {
  return !!target?.closest?.('input, textarea, select, [contenteditable="true"], .sf-card');
}

/* ---------- vocabulary and save form ---------- */

const store = createVocabStore();
send('REFRESH_VOCAB', { maxAgeMs: 5 * 60 * 1000 }).catch(() => {});

const form = createSaveForm({
  store,
  dismissOutside: true,
  onClose: () => window.getSelection()?.removeAllRanges(),
  onSaved: (_result, message, kind) => toast(message, kind),
});
els.formLayer.append(form.el);

/* ---------- PDF.js viewer ---------- */

const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
const findController = new PDFFindController({ eventBus, linkService });
const viewer = new PDFViewer({
  container: els.container,
  viewer: els.viewer,
  eventBus,
  linkService,
  findController,
  textLayerMode: 1,
  // Draws only the visible part of a page in full detail when zoomed in far, which keeps memory low.
  enableDetailCanvas: true,
});
linkService.setViewer(viewer);

eventBus.on('pagesinit', () => {
  viewer.currentScaleValue = readPref('zoom', 'auto');
  const saved = readSavedPage();
  if (saved > 1 && saved <= viewer.pagesCount) viewer.currentPageNumber = saved;
  updatePageUi();
});
eventBus.on('pagechanging', ({ pageNumber }) => {
  updatePageUi();
  savePage(pageNumber);
  thumbnails.setCurrent(pageNumber, { reveal: activeTab === 'pages' && sidebarOpen() });
});
eventBus.on('scalechanging', ({ scale, presetValue }) => {
  syncZoomSelect(scale, presetValue);
  hideBubble();
  hideTip();
});
eventBus.on('textlayerrendered', ({ pageNumber }) => highlightPage(pageNumber));
// Search results are drawn by splitting the text layer's spans, which ends the ranges of saved
// words on that page. Find the words again once PDF.js has finished.
eventBus.on('updatetextlayermatches', ({ pageIndex }) => {
  setTimeout(() => {
    if (pageIndex >= 0) highlightPage(pageIndex + 1);
    else for (const page of renderedPages()) highlightPage(page);
  }, 0);
});

/* ---------- toolbar ---------- */

function updatePageUi() {
  const page = viewer.currentPageNumber;
  els.pageInput.value = String(page);
  els.prev.disabled = page <= 1;
  els.next.disabled = page >= viewer.pagesCount;
}

function syncZoomSelect(scale, presetValue) {
  const custom = els.zoomSelect.querySelector('option[value="custom"]');
  const options = [...els.zoomSelect.options];
  const match = (presetValue && options.find((o) => o.value === presetValue)) || options.find((o) => o.value !== 'custom' && Math.abs(Number(o.value) - scale) < 0.001);
  if (match) {
    els.zoomSelect.value = match.value;
  } else {
    custom.textContent = `${Math.round(scale * 100)}%`;
    els.zoomSelect.value = 'custom';
  }
}

/** Remembers the zoom ("Page width", or a size such as 125%) for the next PDF. */
function rememberZoom() {
  const value = viewer.currentScaleValue;
  if (['auto', 'page-fit', 'page-width'].includes(value) || !Number.isNaN(Number(value))) writePref('zoom', String(value));
}

function zoomBy(steps) {
  viewer.updateScale({ steps, drawingDelay: 200 });
  rememberZoom();
}

els.prev.addEventListener('click', () => viewer.previousPage());
els.next.addEventListener('click', () => viewer.nextPage());
els.zoomIn.addEventListener('click', () => zoomBy(1));
els.zoomOut.addEventListener('click', () => zoomBy(-1));
els.zoomSelect.addEventListener('change', () => {
  if (els.zoomSelect.value === 'custom') return;
  viewer.currentScaleValue = els.zoomSelect.value;
  rememberZoom();
});
els.pageInput.addEventListener('change', () => {
  const page = Math.min(Math.max(1, Number.parseInt(els.pageInput.value, 10) || 1), viewer.pagesCount || 1);
  viewer.currentPageNumber = page;
  updatePageUi();
  els.container.focus({ preventScroll: true });
});
els.pageInput.addEventListener('focus', () => els.pageInput.select());

/** A preset zoom ("Automatic", "Page width") is worked out again when the space for the pages changes. */
function refit() {
  if (!doc.pdf) return;
  const value = viewer.currentScaleValue;
  if (['auto', 'page-fit', 'page-width'].includes(value)) viewer.currentScaleValue = value;
}
let refitTimer = 0;
new ResizeObserver(() => {
  clearTimeout(refitTimer);
  refitTimer = setTimeout(refit, 120);
}).observe(els.container);

/* ---------- sidebar: pages, contents and words ---------- */

let activeTab = readPref('tab', 'pages');

const thumbnails = createThumbnails($('panel-pages'), {
  onSelect: (pageNumber) => {
    viewer.currentPageNumber = pageNumber;
    closeSidebarOnNarrowScreens();
  },
});

const docWords = createDocWords($('panel-words'), {
  store,
  onJump: (key, pageNumber) => {
    closeSidebarOnNarrowScreens();
    showWordOnPage(key, pageNumber);
  },
  onReview: openReview,
  onShowPage: (pageNumber) => {
    closeSidebarOnNarrowScreens();
    viewer.scrollPageIntoView({ pageNumber });
  },
  sourceFor: (pageNumber) => sourceFor(pageNumber),
  onCount: (count) => {
    els.wordsBadge.hidden = !count;
    els.wordsBadge.textContent = count > 99 ? '99+' : String(count);
    els.wordsToggle.title = count ? `Your words in this PDF (${count} still learning)` : 'Your words in this PDF';
  },
});

function sidebarOpen() {
  return !els.sidebar.hidden;
}

function setSidebar(open, tab = activeTab) {
  els.sidebar.hidden = !open;
  els.root.classList.toggle('sidebar-open', open);
  els.sidebarToggle.setAttribute('aria-expanded', String(open));
  els.wordsToggle.classList.toggle('active', open && tab === 'words');
  if (open) selectTab(tab);
  writePref('sidebar', open ? '1' : '');
}

function selectTab(tab) {
  const button = els.sidebar.querySelector(`.tab[data-tab="${tab}"]`);
  if (!button || button.hidden) tab = 'pages';
  activeTab = tab;
  writePref('tab', tab);
  for (const t of els.sidebar.querySelectorAll('.tab')) t.setAttribute('aria-selected', String(t.dataset.tab === tab));
  for (const panel of els.sidebar.querySelectorAll('.panel')) panel.hidden = panel.dataset.panel !== tab;
  els.wordsToggle.classList.toggle('active', sidebarOpen() && tab === 'words');
  if (tab === 'pages') thumbnails.setCurrent(viewer.currentPageNumber || 1, { reveal: true });
}

function closeSidebarOnNarrowScreens() {
  if (innerWidth <= 900) setSidebar(false);
}

els.sidebarToggle.addEventListener('click', () => setSidebar(!sidebarOpen()));
els.wordsToggle.addEventListener('click', () => setSidebar(!(sidebarOpen() && activeTab === 'words'), 'words'));
for (const tab of els.sidebar.querySelectorAll('.tab')) tab.addEventListener('click', () => selectTab(tab.dataset.tab));

/* ---------- find in the PDF ---------- */

function openFind() {
  if (!doc.pdf) return;
  els.findbar.hidden = false;
  els.findToggle.classList.add('active');
  const selected = cleanPdfText(window.getSelection()?.toString() || '');
  if (selected && selected.length < 80) els.findInput.value = selected;
  els.findInput.focus();
  els.findInput.select();
  if (els.findInput.value) dispatchFind('');
}

function closeFind() {
  if (els.findbar.hidden) return;
  els.findbar.hidden = true;
  els.findToggle.classList.remove('active');
  eventBus.dispatch('findbarclose', { source: window });
  els.container.focus({ preventScroll: true });
}

function dispatchFind(type, findPrevious = false) {
  eventBus.dispatch('find', {
    source: window,
    type,
    query: els.findInput.value,
    caseSensitive: els.findCase.checked,
    entireWord: els.findWhole.checked,
    highlightAll: true,
    findPrevious,
    matchDiacritics: false,
  });
}

function showFindCount({ current = 0, total = 0 } = {}, state = null) {
  const query = els.findInput.value.trim();
  els.findCount.classList.toggle('none', !!query && state === FindState.NOT_FOUND);
  if (!query) els.findCount.textContent = '';
  else if (state === FindState.PENDING) els.findCount.textContent = 'Searching';
  else if (state === FindState.NOT_FOUND || !total) els.findCount.textContent = 'No matches';
  else els.findCount.textContent = `${current || 1} of ${total}${total >= 1000 ? '+' : ''}`;
}

eventBus.on('updatefindmatchescount', ({ matchesCount }) => showFindCount(matchesCount));
eventBus.on('updatefindcontrolstate', ({ state, matchesCount }) => showFindCount(matchesCount, state));

els.findToggle.addEventListener('click', () => (els.findbar.hidden ? openFind() : closeFind()));
els.findClose.addEventListener('click', closeFind);
els.findInput.addEventListener('input', () => dispatchFind(''));
els.findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    dispatchFind('again', event.shiftKey);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeFind();
  }
});
els.findPrev.addEventListener('click', () => dispatchFind('again', true));
els.findNext.addEventListener('click', () => dispatchFind('again', false));
els.findCase.addEventListener('change', () => dispatchFind('casesensitivitychange'));
els.findWhole.addEventListener('change', () => dispatchFind('entirewordchange'));

/* ---------- page colours and focus mode ---------- */

function applyTheme(theme) {
  if (theme === 'light') delete els.root.dataset.theme;
  else els.root.dataset.theme = theme;
  for (const swatch of els.displayMenu.querySelectorAll('[data-theme-choice]')) swatch.setAttribute('aria-checked', String(swatch.dataset.themeChoice === theme));
  writePref('theme', theme);
}
applyTheme(els.root.dataset.theme || 'light');

function setDisplayMenu(open) {
  els.displayMenu.hidden = !open;
  els.displayToggle.setAttribute('aria-expanded', String(open));
}

els.displayToggle.addEventListener('click', () => setDisplayMenu(els.displayMenu.hidden));
for (const swatch of els.displayMenu.querySelectorAll('[data-theme-choice]')) swatch.addEventListener('click', () => applyTheme(swatch.dataset.themeChoice));
document.addEventListener('mousedown', (event) => {
  if (!els.displayMenu.hidden && !event.target.closest?.('.menu-wrap')) setDisplayMenu(false);
});

async function toggleFocus() {
  setDisplayMenu(false);
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await els.root.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    // Full screen was refused: still hide the toolbar and sidebar.
    els.root.classList.toggle('focus-mode');
  }
}

document.addEventListener('fullscreenchange', () => {
  els.root.classList.toggle('focus-mode', !!document.fullscreenElement);
  els.root.classList.remove('peek');
  els.focusToggle.firstChild.textContent = document.fullscreenElement ? 'Leave focus mode ' : 'Focus mode ';
});
els.focusToggle.addEventListener('click', toggleFocus);

// In focus mode, the toolbar slides in when the mouse reaches the top of the screen.
document.addEventListener('mousemove', (event) => {
  if (!els.root.classList.contains('focus-mode')) return;
  const peek = event.clientY < 12 || (els.root.classList.contains('peek') && event.target.closest?.('.toolbar, .menu, .findbar'));
  els.root.classList.toggle('peek', !!peek);
});

/* ---------- keyboard and mouse ---------- */

document.addEventListener('keydown', (event) => {
  const mod = event.ctrlKey || event.metaKey;
  if (mod && !event.altKey && (event.key === 'f' || event.key === 'F') && doc.pdf) {
    event.preventDefault();
    openFind();
    return;
  }
  if (mod && doc.pdf && ['=', '+', '-', '_', '0'].includes(event.key)) {
    // Zoom the pages, not the whole reader, so the text stays sharp and the toolbar stays the same size.
    event.preventDefault();
    if (event.key === '0') {
      viewer.currentScaleValue = 'auto';
      rememberZoom();
    } else zoomBy(event.key === '-' || event.key === '_' ? -1 : 1);
    return;
  }
  if (event.key === 'Escape') {
    if (!els.displayMenu.hidden) return setDisplayMenu(false);
    if (!els.findbar.hidden && !isTyping(event.target)) return closeFind();
    hideBubble();
    return;
  }
  if (isTyping(event.target) || !doc.pdf || mod || event.altKey) return;
  if (event.key === 'ArrowLeft') viewer.previousPage();
  else if (event.key === 'ArrowRight') viewer.nextPage();
  else if (event.key === 'f' || event.key === 'F') toggleFocus();
});

// Ctrl and the mouse wheel (or a pinch on a touchpad) zooms around the mouse pointer.
els.container.addEventListener(
  'wheel',
  (event) => {
    if (!(event.ctrlKey || event.metaKey) || !doc.pdf) return;
    event.preventDefault();
    const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 30 : event.deltaY;
    viewer.updateScale({ scaleFactor: Math.exp(-delta / 250), origin: [event.clientX, event.clientY], drawingDelay: 250 });
    rememberZoom();
  },
  { passive: false }
);

/* ---------- remembering where the learner was ---------- */

/* Named before the extension became LingoLens. Kept, so the reader still opens each PDF at the page left last time. */
function pageStorageKey() {
  return `vocabtube-reader-page:${doc.key}`;
}

function readSavedPage() {
  try {
    return Number(localStorage.getItem(pageStorageKey())) || 0;
  } catch {
    return 0;
  }
}

let recentPageTimer = 0;
function savePage(page) {
  try {
    localStorage.setItem(pageStorageKey(), String(page));
  } catch {
    /* storage not available */
  }
  const id = doc.key;
  clearTimeout(recentPageTimer);
  recentPageTimer = setTimeout(() => updateRecentPage(id, page).catch(() => {}), 1000);
}

/* ---------- screens and messages ---------- */

function showScreen(...children) {
  els.screen.replaceChildren(h('div', { class: 'screen-card' }, ...children));
  els.screen.hidden = false;
  return els.screen.firstChild;
}

function hideScreen() {
  els.screen.hidden = true;
}

function toast(message, kind = 'ok') {
  els.toast.textContent = message;
  els.toast.className = `toast ${kind}`;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (els.toast.hidden = true), 4000);
}

function setProgress(ratio) {
  els.progress.hidden = ratio == null;
  if (ratio != null) els.progress.firstElementChild.style.width = `${Math.round(Math.min(1, ratio) * 100)}%`;
}

function navigateTo(raw) {
  const value = raw.trim();
  if (!value) return;
  const url = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  location.assign(`${location.pathname}?file=${encodeURIComponent(url)}`);
}

function timeAgo(time) {
  const days = Math.floor((Date.now() - time) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(time).toLocaleDateString();
}

function recentMeta(entry) {
  const parts = [];
  if (entry.kind === 'local') parts.push(entry.stored ? 'On this computer' : 'On this computer, choose it again to open');
  else {
    try {
      parts.push(new URL(entry.url).hostname || 'On this computer');
    } catch {
      /* keep the list readable */
    }
  }
  if (entry.page && entry.pages) parts.push(`page ${entry.page} of ${entry.pages}`);
  if (entry.openedAt) parts.push(timeAgo(entry.openedAt));
  return parts.join(', ');
}

async function openRecent(entry) {
  if (entry.kind === 'url') return navigateTo(entry.url);
  const file = entry.stored ? await loadLocalFile(entry.id) : null;
  if (file) return openFile(file, { stored: true });
  toast('LingoLens no longer keeps a copy of this PDF. Please choose it again.', 'info');
  els.fileInput.click();
}

async function recentSection() {
  const list = await listRecent().catch(() => []);
  if (!list.length) return null;
  const section = h('div', { class: 'recent' }, h('h2', null, 'Recently opened'));
  const ul = h('ul', { class: 'recent-list' });
  for (const entry of list) {
    const li = h(
      'li',
      { class: 'recent-item' },
      h('button', { class: 'recent-open', type: 'button', title: entry.url || entry.name, onclick: () => openRecent(entry) },
        h('span', { class: 'recent-title' }, entry.title || entry.name || 'Untitled PDF'),
        h('span', { class: 'recent-meta' }, recentMeta(entry))
      ),
      h('button', {
        class: 'tb-btn recent-remove',
        type: 'button',
        title: 'Remove from this list',
        'aria-label': `Remove ${entry.title || entry.name} from this list`,
        onclick: async () => {
          await removeRecent(entry.id).catch(() => {});
          li.remove();
          if (!ul.children.length) section.remove();
        },
      }, icon(ICONS.close, 16))
    );
    ul.append(li);
  }
  section.append(ul);
  return section;
}

async function showEmpty() {
  const input = h('input', { type: 'text', placeholder: 'Paste a link to a PDF', 'aria-label': 'PDF link', autocomplete: 'off' });
  input.addEventListener('keydown', (event) => event.key === 'Enter' && navigateTo(input.value));
  const card = showScreen(
    h('h1', null, 'Read a PDF with LingoLens'),
    h('p', null, 'Open a PDF, then double-click any word, or select a phrase, to save it together with the sentence it came from.'),
    h('div', { class: 'url-row' }, input, h('button', { class: 'btn primary', type: 'button', onclick: () => navigateTo(input.value) }, 'Open')),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn', type: 'button', onclick: () => els.fileInput.click() }, 'Choose a PDF on this computer')),
    h('p', { class: 'small' }, 'You can also drop a PDF file anywhere on this page.')
  );
  card.addEventListener('dragenter', () => card.classList.add('drag-over'));
  card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
  input.focus();
  const recent = await recentSection();
  if (recent && card.isConnected) card.append(recent);
}

function showPermission(url, origins) {
  const isFile = url.protocol === 'file:';
  const where = isFile ? 'files on this computer' : url.hostname;
  const request = async (wanted) => {
    try {
      if (await chrome.permissions.request({ origins: wanted })) openUrl(url.href);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  showScreen(
    h('h1', null, 'Allow LingoLens to open this PDF'),
    h('p', null, `Chrome needs your permission before LingoLens can read PDFs from ${where}. LingoLens only downloads the PDF you open and never changes the website.`),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => request(origins) }, isFile ? 'Allow local files' : `Allow for ${url.hostname}`),
      isFile ? null : h('button', { class: 'btn', type: 'button', onclick: () => request(['<all_urls>']) }, 'Allow for all websites')
    ),
    h('p', { class: 'small' }, h('a', { href: url.href, target: '_blank', rel: 'noopener', onclick: openInChromeViewer }, 'Open it in the Chrome viewer instead'))
  );
}

function showFileAccess() {
  showScreen(
    h('h1', null, 'Turn on access to local files'),
    h('p', null, 'To open PDFs saved on your computer by their file link, please switch on "Allow access to file URLs" on the LingoLens details page, then reload this tab.'),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }) }, 'Open extension settings'),
      h('button', { class: 'btn', type: 'button', onclick: () => els.fileInput.click() }, 'Choose the file instead')
    )
  );
}

function showLoadError(err) {
  const status = err?.status;
  let message = 'The PDF could not be opened.';
  if (err?.missing || status === 404) message = 'The PDF could not be found at this link.';
  else if (err?.name === 'InvalidPDFException') message = 'This file does not look like a valid PDF.';
  else if (err?.name === 'PasswordException') message = 'This PDF needs a password to open.';
  else if (status === 401 || status === 403) message = 'The website did not allow LingoLens to download this PDF. It may require you to sign in. You can open it in the Chrome viewer, download it, and then open the file here.';
  else if (err?.message) message = `The PDF could not be opened. ${err.message}`;

  showScreen(
    h('h1', null, 'Something went wrong'),
    h('p', null, message),
    h('div', { class: 'btn-row' },
      doc.url ? h('button', { class: 'btn primary', type: 'button', onclick: () => openUrl(doc.url) }, 'Try again') : null,
      doc.url ? h('a', { class: 'btn', href: doc.url, target: '_blank', rel: 'noopener', onclick: openInChromeViewer }, 'Open in Chrome viewer') : null,
      h('button', { class: 'btn', type: 'button', onclick: () => els.fileInput.click() }, 'Choose a file')
    )
  );
}

/* ---------- loading documents ---------- */

function fileNameFromUrl(url) {
  const last = url.pathname.split('/').filter(Boolean).pop();
  try {
    return decodeURIComponent(last || url.hostname);
  } catch {
    return last || url.hostname;
  }
}

/**
 * Opens a link in Chrome's own PDF viewer. The background lets this link through, so it is not
 * sent back to the reader when PDF links open here automatically.
 */
function openInChromeViewer(event) {
  const link = event.currentTarget;
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  chrome.runtime.sendMessage({ type: 'OPEN_IN_CHROME_VIEWER', url: link.href }).then((res) => {
    if (!res?.ok) window.open(link.href, '_blank', 'noopener');
  });
}

/**
 * The PDF link in ?file=. Links from LingoLens are encoded. Links that Chrome sends here when PDF
 * links open in the reader are not, so everything after ?file= is the link, including its own query.
 */
function fileParam() {
  const search = location.search;
  if (!search.startsWith('?file=')) return new URLSearchParams(search).get('file');
  const raw = search.slice('?file='.length);
  if (/^(https?|file):\/\//i.test(raw)) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

async function openUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    doc.url = null;
    return showLoadError(new Error('This link is not valid.'));
  }
  if (!['http:', 'https:', 'file:'].includes(url.protocol)) {
    doc.url = null;
    return showLoadError(new Error('LingoLens Reader can open http, https and file links.'));
  }
  doc.url = url.href;
  els.openOriginal.href = url.href;
  els.openOriginal.onclick = openInChromeViewer;
  els.openOriginal.hidden = false;

  const origins = [url.protocol === 'file:' ? 'file:///*' : `${url.origin}/*`];
  if (url.protocol === 'file:' && !(await chrome.extension.isAllowedFileSchemeAccess())) return showFileAccess();
  if (!(await chrome.permissions.contains({ origins }))) return showPermission(url, origins);

  await loadDocument({ url: url.href, withCredentials: true }, { url: url.href, name: fileNameFromUrl(url), key: url.href.split('#')[0], kind: 'url' });
}

/** Opens a PDF from this computer. stored is true when it came from the reader's own copy. */
async function openFile(file, { stored = false } = {}) {
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) {
    toast('Please choose a PDF file.', 'error');
    return;
  }
  els.openOriginal.hidden = true;
  const key = `file:${file.name}:${file.size}`;
  const data = new Uint8Array(await file.arrayBuffer());
  const opened = await loadDocument({ data }, { url: null, name: file.name, key, kind: 'local' }, stored ? null : file);
  // Reloading the tab opens the same PDF again, from the copy LingoLens keeps.
  if (opened) history.replaceState(null, '', stored || opened.stored ? `${location.pathname}?local=${encodeURIComponent(key)}` : location.pathname);
}

/** The sample article from the welcome page, opened like a file from this computer. */
async function openSample() {
  const res = await fetch(chrome.runtime.getURL('src/welcome/sample.pdf'));
  const blob = await res.blob();
  await openFile(new File([blob], 'LingoLens sample.pdf', { type: 'application/pdf' }));
}

async function openLocal(id) {
  const file = await loadLocalFile(id);
  if (file) return openFile(file, { stored: true });
  history.replaceState(null, '', location.pathname);
  await showEmpty();
  toast('LingoLens no longer keeps a copy of this PDF. Please choose it again.', 'info');
}

function resetDocumentUi() {
  hideBubble();
  hideTip();
  form.close();
  closeFind();
  findController.setDocument(null);
  thumbnails.clear();
  docWords.clear();
  knownRanges.clear();
  levelRanges.clear();
  scheduleHighlight();
}

/**
 * Loads a PDF into the viewer. Returns the recent list entry when it opened, or null.
 * Pass the File for a PDF from this computer, so LingoLens can keep a copy of it.
 */
async function loadDocument(source, info, file = null) {
  resetDocumentUi();
  if (doc.task) await doc.task.destroy().catch(() => {});
  Object.assign(doc, info, { pdf: null, task: null });

  showScreen(h('div', { class: 'spinner' }), h('p', null, `Opening ${info.name}`));
  els.title.textContent = info.name;

  const task = pdfjsLib.getDocument({
    ...source,
    cMapUrl: assetUrl('cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: assetUrl('standard_fonts/'),
    wasmUrl: assetUrl('wasm/'),
    iccUrl: assetUrl('iccs/'),
  });
  doc.task = task;
  task.onProgress = ({ loaded, total }) => setProgress(total ? loaded / total : null);
  task.onPassword = (updatePassword, reason) => {
    const retry = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
    const password = prompt(retry ? 'That password is not correct. Please try again.' : 'This PDF is protected. Please enter its password.');
    if (password == null) task.destroy();
    else updatePassword(password);
  };

  try {
    const pdf = await task.promise;
    if (doc.task !== task) return null;
    doc.pdf = pdf;
    viewer.setDocument(pdf);
    linkService.setDocument(pdf, null);
    findController.setDocument(pdf);
    hideScreen();
    els.pageControls.hidden = false;
    els.zoomControls.hidden = false;
    els.centerDivider.hidden = false;
    els.findToggle.hidden = false;
    els.wordsToggle.hidden = false;
    els.sidebarToggle.disabled = false;
    els.pageCount.textContent = `of ${pdf.numPages}`;

    const meta = await pdf.getMetadata().catch(() => null);
    const title = String(meta?.info?.Title || '').trim() || info.name;
    els.title.textContent = title;
    els.title.title = title;
    document.title = `${title} | LingoLens Reader`;
    els.container.focus({ preventScroll: true });

    thumbnails.setDocument(pdf);
    docWords.setDocument(pdf);
    const hasOutline = await renderOutline($('panel-outline'), pdf, {
      onDestination: (dest) => {
        linkService.goToDestination(dest);
        closeSidebarOnNarrowScreens();
      },
      onLink: (url) => window.open(url, '_blank', 'noopener'),
    });
    if (doc.task !== task) return null;
    els.sidebar.querySelector('.tab[data-tab="outline"]').hidden = !hasOutline;
    if (readPref('sidebar') && innerWidth > 900) setSidebar(true);
    else if (sidebarOpen()) selectTab(activeTab);

    const entry = { id: info.key, kind: info.kind, url: info.url, name: info.name, title, pages: pdf.numPages, page: readSavedPage() || 1 };
    return await addRecent(entry, file).catch(() => entry);
  } catch (err) {
    if (doc.task === task) showLoadError(err);
    return null;
  } finally {
    setProgress(null);
  }
}

els.fileInput.addEventListener('change', () => {
  const file = els.fileInput.files?.[0];
  if (file) openFile(file);
  els.fileInput.value = '';
});
document.addEventListener('dragover', (event) => {
  if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault();
});
document.addEventListener('drop', (event) => {
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  event.preventDefault();
  openFile(file);
});

/* ---------- picking words from the text layer ---------- */

function handleSelection(openDirectly, point = null) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return hideBubble();
  const range = selection.getRangeAt(0);
  const startEl = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer;
  const layer = startEl?.closest?.('.textLayer');
  if (!layer) return hideBubble();

  const rawText = selection.toString();
  const selected = cleanPdfText(rawText);
  if (!selected) return hideBubble();

  const page = Number(layer.closest('.page')?.dataset.pageNumber) || viewer.currentPageNumber;
  const { text, offsetOf } = textWithOffsets(layer, { blockBreaks: false, layout: true });
  const start = offsetOf(range.startContainer, range.startOffset);
  const end = layer.contains(range.endContainer) ? offsetOf(range.endContainer, range.endOffset) : start + rawText.length;

  let term = '';
  let example;
  if (selected.split(' ').length <= MAX_TERM_WORDS) {
    term = tidyTerm(selected);
    example = extractSentence(text, start, end);
  } else {
    // A long selection is treated as the example. The learner then clicks the word inside the form.
    example = selected.length > 600 ? selected.slice(0, selected.lastIndexOf(' ', 600)) : selected;
  }

  pending = { term, example, page, rect: selectionRect(range), lines: selectionLines(range), point };
  if (openDirectly && term) openForm(pending);
  else showBubble(pending);
}

/**
 * Where the selection is on screen, from its line boxes only. A PDF.js selection can include the
 * text layer's end-of-content helper, which stretches over the whole page, so the plain bounding
 * box would put the bubble and the form far away from the selected words.
 */
const selectionLines = (range) => [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5 && r.height < 160);

function selectionRect(range) {
  const lines = selectionLines(range);
  if (!lines.length) return range.getBoundingClientRect();
  const left = Math.min(...lines.map((r) => r.left));
  const top = Math.min(...lines.map((r) => r.top));
  const right = Math.max(...lines.map((r) => r.right));
  const bottom = Math.max(...lines.map((r) => r.bottom));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

els.bubble.append(icon(globalThis.LV.SAVE_ICON, 20));

/** The round save button, just under the selected line and next to where the mouse was released. */
function showBubble({ rect, lines, point, term }) {
  const known = term && (store.find(term) || store.baseOf(term));
  const label = !term ? 'Pick a word from this text' : known ? 'Add this example to your sheet' : 'Save to LingoLens';
  els.bubble.title = label;
  els.bubble.setAttribute('aria-label', label);
  const { left, top } = globalThis.LV.placeSaveButton({ lines: lines.length ? lines : [rect], point, width: innerWidth, height: innerHeight, minTop: 60 });
  els.bubble.style.left = `${left}px`;
  els.bubble.style.top = `${top}px`;
  els.bubble.hidden = false;
}

function hideBubble() {
  els.bubble.hidden = true;
}

function sourceFor(page) {
  return doc.url ? `${doc.url.split('#')[0]}#page=${page}` : `${doc.name} (local file), page ${page}`;
}

let formAnchor = null;

function openForm(p) {
  hideBubble();
  hideTip();
  formAnchor = p.rect;
  form.open({ term: p.term, example: p.example, source: sourceFor(p.page) });
  placeForm(p.rect);
}

// The form grows after it opens (dictionary results), so place it again to keep it on screen.
new ResizeObserver(() => form.isOpen() && formAnchor && placeForm(formAnchor)).observe(form.el);
window.addEventListener('resize', () => form.isOpen() && formAnchor && placeForm(formAnchor));

function placeForm(rect) {
  const card = form.el;
  const width = card.offsetWidth;
  const height = Math.min(card.offsetHeight, innerHeight - 76);
  let top = rect.bottom + 12;
  if (top + height > innerHeight - 12) top = rect.top - height - 12;
  top = Math.max(64, Math.min(top, innerHeight - height - 12));
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, innerWidth - width - 12));
  card.style.top = `${top}px`;
  card.style.left = `${left}px`;
}

document.addEventListener('mouseup', (event) => {
  if (event.button !== 0 || event.target.closest?.('.sf-card, .bubble, .toolbar, .screen, .sidebar, .findbar, .menu')) return;
  const openDirectly = event.detail === 2;
  const point = { x: event.clientX, y: event.clientY };
  setTimeout(() => handleSelection(openDirectly, point), 0);
});
document.addEventListener('mousedown', (event) => {
  if (!event.target.closest?.('.bubble')) hideBubble();
});
els.bubble.addEventListener('mousedown', (event) => event.preventDefault());
els.bubble.addEventListener('click', () => pending && openForm(pending));
els.container.addEventListener(
  'scroll',
  () => {
    hideBubble();
    hideTip();
  },
  { passive: true }
);

/* ---------- highlighting saved words ---------- */

function textLayerOf(pageNumber) {
  return els.viewer.querySelector(`.page[data-page-number="${pageNumber}"] .textLayer`);
}

function renderedPages() {
  return [...els.viewer.querySelectorAll('.page')].filter((page) => page.querySelector('.textLayer')).map((page) => Number(page.dataset.pageNumber));
}

/**
 * Finds the saved words in a page's text layer, and the harder words when "Mark harder words" is on.
 * The layer's spans are joined the way PDF.js joins them, so a phrase split over several spans
 * ("gave" and "up") is still found.
 */
function highlightPage(pageNumber) {
  const layer = textLayerOf(pageNumber);
  const found = [];
  const levels = [];
  const from = store.settings.levelMarks;
  if (layer && (store.phraseIndex.size || from)) {
    const nodes = [];
    const runs = [];
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        nodes.push(node);
        runs.push(node.data);
      } else if (node.nodeName === 'BR') {
        nodes.push(null);
        runs.push(null);
      }
    }
    const rangeOf = (match) => {
      const range = document.createRange();
      range.setStart(nodes[match.startRun], match.startOffset);
      range.setEnd(nodes[match.endRun], match.endOffset);
      return range;
    };
    const marks = marksInRuns(runs, store.phraseIndex, from && globalThis.LVLevels ? (text) => globalThis.LVLevels.levelMarks(text, from) : null);
    for (const match of marks.saved) found.push({ range: rangeOf(match), key: match.key });
    for (const match of marks.levels) levels.push({ range: rangeOf(match), level: match.level });
  }
  knownRanges.set(pageNumber, found);
  levelRanges.set(pageNumber, levels);
  scheduleHighlight();
}

let highlightFrame = 0;

/** Rebuilds the highlights once per frame, however many pages finished drawing in it. */
function scheduleHighlight() {
  if (!highlightFrame) highlightFrame = requestAnimationFrame(refreshHighlight);
}

function refreshHighlight() {
  highlightFrame = 0;
  if (!globalThis.CSS?.highlights || typeof Highlight === 'undefined') return;
  const learning = [];
  const known = [];
  const byLevel = Object.fromEntries(LEVEL_HIGHLIGHTS.map((level) => [level, []]));
  // PDF.js removes the text layer of pages far from view. Let go of their ranges too.
  const stale = (list) => list.length && !list[0].range.startContainer.isConnected;
  for (const [page, list] of knownRanges) {
    if (stale(list)) {
      knownRanges.delete(page);
      continue;
    }
    for (const { range, key } of list) (store.byKey.get(key)?.status === 'known' ? known : learning).push(range);
  }
  for (const [page, list] of levelRanges) {
    if (stale(list)) {
      levelRanges.delete(page);
      continue;
    }
    for (const { range, level } of list) byLevel[level]?.push(range);
  }
  CSS.highlights.set('lv-known', new Highlight(...learning));
  CSS.highlights.set('lv-mastered', new Highlight(...known));
  for (const level of LEVEL_HIGHLIGHTS) CSS.highlights.set(`lv-level-${level.toLowerCase()}`, new Highlight(...byLevel[level]));
}

store.onChange(() => {
  knownRanges.clear();
  levelRanges.clear();
  for (const page of renderedPages()) highlightPage(page);
  scheduleHighlight();
});

/** Waits until the saved word has a highlight on the page (its text layer may still be drawing). */
function rangeFor(key, pageNumber, timeout = 3000) {
  const find = () => knownRanges.get(pageNumber)?.find((r) => r.key === key && r.range.startContainer.isConnected)?.range;
  const now = find();
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const controller = new AbortController();
    const done = (value) => {
      controller.abort();
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => done(find() || null), timeout);
    eventBus.on(
      'textlayerrendered',
      (event) => {
        if (event.pageNumber !== pageNumber) return;
        // Our own listener for this event runs first and has just found the words on the page.
        const range = find();
        if (range) done(range);
      },
      { signal: controller.signal }
    );
  });
}

let flashTimer = 0;

/** Scrolls to a saved word on a page and makes it flash, from the Words panel. */
async function showWordOnPage(key, pageNumber) {
  viewer.scrollPageIntoView({ pageNumber });
  const range = await rangeFor(key, pageNumber);
  if (!range) return;
  const rect = range.getBoundingClientRect();
  const box = els.container.getBoundingClientRect();
  els.container.scrollTop += rect.top - box.top - box.height / 3;
  els.container.scrollLeft += Math.max(0, rect.right - box.right + 40);
  if (!globalThis.CSS?.highlights || typeof Highlight === 'undefined') return;
  CSS.highlights.set('lv-flash', new Highlight(range));
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => CSS.highlights.delete('lv-flash'), 1600);
}

/* ---------- tooltip for saved words ---------- */

let tipFrame = 0;
let lastMouse = null;

function hideTip() {
  els.tip.hidden = true;
}

function tipMeta(entry) {
  const parts = [];
  if (entry.examples) parts.push(`${entry.examples} example${entry.examples === 1 ? '' : 's'} saved`);
  if (entry.status === 'known') parts.push('marked as known');
  return parts.join(', ');
}

/** The range under the caret in a page's list, and the line box the mouse is on. */
function hitIn(list, node, offset, event) {
  const hit = list?.find(({ range }) => {
    try {
      return range.isPointInRange(node, offset);
    } catch {
      return false;
    }
  });
  if (!hit) return null;
  const rect = [...hit.range.getClientRects()].find((r) => event.clientX >= r.left - 2 && event.clientX <= r.right + 2 && event.clientY >= r.top - 2 && event.clientY <= r.bottom + 2);
  return rect ? { hit, rect } : null;
}

function showTipAt(rect, ...children) {
  els.tip.replaceChildren(...children);
  els.tip.style.left = `${rect.left + rect.width / 2}px`;
  els.tip.style.top = `${rect.top - 8}px`;
  els.tip.hidden = false;
}

function updateTip(event) {
  if (event.buttons || form.isOpen()) return hideTip();
  const caret = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  const node = caret?.startContainer;
  if (!node || node.nodeType !== Node.TEXT_NODE) return hideTip();
  const pageNumber = Number(node.parentElement?.closest('.page')?.dataset.pageNumber);
  if (!pageNumber) return hideTip();

  const saved = hitIn(knownRanges.get(pageNumber), node, caret.startOffset, event);
  const entry = saved && store.byKey.get(saved.hit.key);
  if (entry) {
    return showTipAt(
      saved.rect,
      h('div', { class: 'tip-head' },
        h('strong', null, entry.word),
        entry.ipa ? h('span', { class: 'tip-ipa' }, entry.ipa) : null,
        entry.type ? h('span', { class: 'tip-type' }, entry.type) : null
      ),
      h('div', null, entry.meaning || 'No meaning saved yet'),
      tipMeta(entry) ? h('div', { class: 'tip-meta' }, tipMeta(entry)) : null
    );
  }
  const level = hitIn(levelRanges.get(pageNumber), node, caret.startOffset, event);
  if (level) {
    return showTipAt(
      level.rect,
      h('div', { class: 'tip-head' }, h('strong', null, level.hit.range.toString()), h('span', { class: 'tip-type' }, globalThis.LVLevels.describeLevel(level.hit.level))),
      h('div', { class: 'tip-meta' }, 'Double-click to save it')
    );
  }
  hideTip();
}

els.container.addEventListener('mousemove', (event) => {
  lastMouse = event;
  if (!tipFrame) {
    tipFrame = requestAnimationFrame(() => {
      tipFrame = 0;
      updateTip(lastMouse);
    });
  }
});
els.container.addEventListener('mouseleave', hideTip);

/* ---------- reviewing the words of this PDF ---------- */

function openReview(keys) {
  const params = new URLSearchParams();
  params.set('from', els.title.textContent || doc.name);
  for (const key of keys) params.append('w', key);
  chrome.tabs.create({ url: `${chrome.runtime.getURL('src/review/review.html')}?${params}` });
}

/* ---------- start ---------- */

await store.ready;
const params = new URLSearchParams(location.search);
if (fileParam()) openUrl(fileParam());
else if (params.get('local')) openLocal(params.get('local'));
else if (params.get('sample')) openSample();
else showEmpty();
