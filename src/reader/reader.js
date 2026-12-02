/*
 * LingoLens Reader: a PDF.js based reader where any word can be saved to the vocabulary sheet.
 *
 * Double-click a word to open the save form straight away, or select a phrase and press the
 * "Save to LingoLens" bubble. The example is the full sentence around the selection, taken
 * from the page's text layer. Words already in the sheet are highlighted on the page.
 */
import '../shared/common.js';
import * as pdfjsLib from '../../vendor/pdfjs/build/pdf.min.mjs';
import { h, icon, ICONS, send } from '../ui/dom.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { createSaveForm } from '../ui/save-form.js';
import { textWithOffsets } from '../ui/dom-text.js';
import { cleanPdfText, extractSentence, findKnownTerms, tidyTerm } from '../shared/text-tools.js';

// pdf_viewer.mjs reads globalThis.pdfjsLib when it loads, so it must be imported afterwards.
globalThis.pdfjsLib = pdfjsLib;
const { EventBus, PDFLinkService, PDFViewer, LinkTarget } = await import('../../vendor/pdfjs/web/pdf_viewer.mjs');

const assetUrl = (path) => chrome.runtime.getURL(`vendor/pdfjs/${path}`);
pdfjsLib.GlobalWorkerOptions.workerSrc = assetUrl('build/pdf.worker.min.mjs');

const $ = (id) => document.getElementById(id);
const els = {
  container: $('viewerContainer'),
  viewer: $('viewer'),
  screen: $('screen'),
  title: $('doc-title'),
  pageControls: $('page-controls'),
  zoomControls: $('zoom-controls'),
  pageInput: $('page-input'),
  pageCount: $('page-count'),
  prev: $('prev-page'),
  next: $('next-page'),
  zoomIn: $('zoom-in'),
  zoomOut: $('zoom-out'),
  zoomSelect: $('zoom-select'),
  openOriginal: $('open-original'),
  fileInput: $('file-input'),
  progress: $('progress'),
  bubble: $('bubble'),
  tip: $('tip'),
  formLayer: $('form-layer'),
  toast: $('toast'),
};

els.prev.append(icon(ICONS.prev));
els.next.append(icon(ICONS.next));
els.zoomIn.append(icon(ICONS.plus));
els.zoomOut.append(icon(ICONS.minus));

const MAX_TERM_WORDS = 8;
const doc = { url: null, name: '', key: '', pdf: null, task: null };
const knownRanges = new Map(); // pageNumber -> [{ range, key }]
let pending = null;
let toastTimer = null;

/* ---------- vocabulary and save form ---------- */

const store = createVocabStore();
send('REFRESH_VOCAB', { maxAgeMs: 5 * 60 * 1000 }).catch(() => {});

const form = createSaveForm({
  store,
  onClose: () => window.getSelection()?.removeAllRanges(),
  onSaved: (_result, message, kind) => toast(message, kind),
});
els.formLayer.append(form.el);

/* ---------- PDF.js viewer ---------- */

const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
const viewer = new PDFViewer({ container: els.container, viewer: els.viewer, eventBus, linkService, textLayerMode: 1 });
linkService.setViewer(viewer);

eventBus.on('pagesinit', () => {
  viewer.currentScaleValue = 'auto';
  const saved = readSavedPage();
  if (saved > 1 && saved <= viewer.pagesCount) viewer.currentPageNumber = saved;
  updatePageUi();
});
eventBus.on('pagechanging', ({ pageNumber }) => {
  updatePageUi();
  savePage(pageNumber);
});
eventBus.on('scalechanging', ({ scale, presetValue }) => syncZoomSelect(scale, presetValue));
eventBus.on('textlayerrendered', ({ pageNumber }) => highlightPage(pageNumber));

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
  const match = (presetValue && options.find((o) => o.value === presetValue)) || options.find((o) => Math.abs(Number(o.value) - scale) < 0.001);
  if (match) {
    els.zoomSelect.value = match.value;
  } else {
    custom.textContent = `${Math.round(scale * 100)}%`;
    els.zoomSelect.value = 'custom';
  }
}

els.prev.addEventListener('click', () => viewer.previousPage());
els.next.addEventListener('click', () => viewer.nextPage());
els.zoomIn.addEventListener('click', () => viewer.increaseScale());
els.zoomOut.addEventListener('click', () => viewer.decreaseScale());
els.zoomSelect.addEventListener('change', () => {
  if (els.zoomSelect.value !== 'custom') viewer.currentScaleValue = els.zoomSelect.value;
});
els.pageInput.addEventListener('change', () => {
  const page = Math.min(Math.max(1, Number(els.pageInput.value) || 1), viewer.pagesCount || 1);
  viewer.currentPageNumber = page;
  updatePageUi();
});

document.addEventListener('keydown', (event) => {
  if (event.target.closest?.('input, textarea, select, .sf-card') || !doc.pdf) return;
  if (event.key === 'Escape') hideBubble();
  if (event.key === 'ArrowLeft' && !event.altKey) viewer.previousPage();
  if (event.key === 'ArrowRight' && !event.altKey) viewer.nextPage();
});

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

function savePage(page) {
  try {
    localStorage.setItem(pageStorageKey(), String(page));
  } catch {
    /* storage not available */
  }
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

function showEmpty() {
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
    h('p', { class: 'small' }, h('a', { href: url.href, target: '_blank', rel: 'noopener' }, 'Open it in the Chrome viewer instead'))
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
  if (err?.name === 'MissingPDFException' || status === 404) message = 'The PDF could not be found at this link.';
  else if (err?.name === 'InvalidPDFException') message = 'This file does not look like a valid PDF.';
  else if (err?.name === 'PasswordException') message = 'This PDF needs a password to open.';
  else if (status === 401 || status === 403) message = 'The website did not allow LingoLens to download this PDF. It may require you to sign in. You can open it in the Chrome viewer, download it, and then open the file here.';
  else if (err?.message) message = `The PDF could not be opened. ${err.message}`;

  showScreen(
    h('h1', null, 'Something went wrong'),
    h('p', null, message),
    h('div', { class: 'btn-row' },
      doc.url ? h('button', { class: 'btn primary', type: 'button', onclick: () => openUrl(doc.url) }, 'Try again') : null,
      doc.url ? h('a', { class: 'btn', href: doc.url, target: '_blank', rel: 'noopener' }, 'Open in Chrome viewer') : null,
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
  els.openOriginal.hidden = false;

  const origins = [url.protocol === 'file:' ? 'file:///*' : `${url.origin}/*`];
  if (url.protocol === 'file:' && !(await chrome.extension.isAllowedFileSchemeAccess())) return showFileAccess();
  if (!(await chrome.permissions.contains({ origins }))) return showPermission(url, origins);

  await loadDocument({ url: url.href, withCredentials: true }, { url: url.href, name: fileNameFromUrl(url), key: url.href.split('#')[0] });
}

async function openFile(file) {
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) {
    toast('Please choose a PDF file.', 'error');
    return;
  }
  history.replaceState(null, '', location.pathname);
  els.openOriginal.hidden = true;
  const data = new Uint8Array(await file.arrayBuffer());
  await loadDocument({ data }, { url: null, name: file.name, key: `file:${file.name}:${file.size}` });
}

async function loadDocument(source, info) {
  hideBubble();
  form.close();
  if (doc.task) await doc.task.destroy().catch(() => {});
  Object.assign(doc, info, { pdf: null, task: null });
  knownRanges.clear();
  refreshHighlight();

  showScreen(h('div', { class: 'spinner' }), h('p', null, `Opening ${info.name}`));
  els.title.textContent = info.name;

  const task = pdfjsLib.getDocument({
    ...source,
    cMapUrl: assetUrl('cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: assetUrl('standard_fonts/'),
    isEvalSupported: false,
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
    if (doc.task !== task) return;
    doc.pdf = pdf;
    viewer.setDocument(pdf);
    linkService.setDocument(pdf, null);
    hideScreen();
    els.pageControls.hidden = false;
    els.zoomControls.hidden = false;
    els.pageCount.textContent = `of ${pdf.numPages}`;
    els.pageInput.max = String(pdf.numPages);

    const meta = await pdf.getMetadata().catch(() => null);
    const title = String(meta?.info?.Title || '').trim() || info.name;
    els.title.textContent = title;
    els.title.title = title;
    document.title = `${title} | LingoLens Reader`;
    els.container.focus({ preventScroll: true });
  } catch (err) {
    if (doc.task === task) showLoadError(err);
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

function handleSelection(openDirectly) {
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

  pending = { term, example, page, rect: selectionRect(range) };
  if (openDirectly && term) openForm(pending);
  else showBubble(pending);
}

/**
 * Where the selection is on screen, from its line boxes only. A PDF.js selection can include the
 * text layer's end-of-content helper, which stretches over the whole page, so the plain bounding
 * box would put the bubble and the form far away from the selected words.
 */
function selectionRect(range) {
  const lines = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5 && r.height < 160);
  if (!lines.length) return range.getBoundingClientRect();
  const left = Math.min(...lines.map((r) => r.left));
  const top = Math.min(...lines.map((r) => r.top));
  const right = Math.max(...lines.map((r) => r.right));
  const bottom = Math.max(...lines.map((r) => r.bottom));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function showBubble({ rect, term }) {
  const known = term && store.find(term);
  els.bubble.textContent = !term ? 'Pick a word from this text' : known ? 'Add this example to your sheet' : 'Save to LingoLens';
  els.bubble.style.left = `${Math.min(Math.max(rect.left + rect.width / 2, 110), innerWidth - 110)}px`;
  els.bubble.style.top = `${rect.top - 44 < 60 ? rect.bottom + 8 : rect.top - 44}px`;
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
  if (event.button !== 0 || event.target.closest?.('.sf-card, .bubble, .toolbar, .screen')) return;
  const openDirectly = event.detail === 2;
  setTimeout(() => handleSelection(openDirectly), 0);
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

function highlightPage(pageNumber) {
  const layer = els.viewer.querySelector(`.page[data-page-number="${pageNumber}"] .textLayer`);
  const found = [];
  if (layer && store.phraseIndex.size) {
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const match of findKnownTerms(node.data, store.phraseIndex)) {
        const range = document.createRange();
        range.setStart(node, match.start);
        range.setEnd(node, match.end);
        found.push({ range, key: match.key });
      }
    }
  }
  knownRanges.set(pageNumber, found);
  refreshHighlight();
}

function refreshHighlight() {
  if (!globalThis.CSS?.highlights || typeof Highlight === 'undefined') return;
  const learning = [];
  const known = [];
  for (const list of knownRanges.values()) {
    for (const { range, key } of list) (store.byKey.get(key)?.status === 'known' ? known : learning).push(range);
  }
  CSS.highlights.set('lv-known', new Highlight(...learning));
  CSS.highlights.set('lv-mastered', new Highlight(...known));
}

store.onChange(() => {
  knownRanges.clear();
  for (const page of els.viewer.querySelectorAll('.page')) {
    if (page.querySelector('.textLayer')) highlightPage(Number(page.dataset.pageNumber));
  }
  refreshHighlight();
});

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

function updateTip(event) {
  if (event.buttons || form.isOpen()) return hideTip();
  const caret = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  const node = caret?.startContainer;
  if (!node || node.nodeType !== Node.TEXT_NODE) return hideTip();
  const page = node.parentElement?.closest('.page');
  const list = page && knownRanges.get(Number(page.dataset.pageNumber));
  const hit = list?.find(({ range }) => range.startContainer === node && caret.startOffset >= range.startOffset && caret.startOffset <= range.endOffset);
  if (!hit) return hideTip();
  const rect = hit.range.getBoundingClientRect();
  const inside = event.clientX >= rect.left - 2 && event.clientX <= rect.right + 2 && event.clientY >= rect.top - 2 && event.clientY <= rect.bottom + 2;
  const entry = store.byKey.get(hit.key);
  if (!inside || !entry) return hideTip();

  els.tip.replaceChildren(
    h('div', { class: 'tip-head' }, h('strong', null, entry.word), entry.type ? h('span', { class: 'tip-type' }, entry.type) : null),
    h('div', null, entry.meaning || 'No meaning saved yet'),
    tipMeta(entry) ? h('div', { class: 'tip-meta' }, tipMeta(entry)) : null
  );
  els.tip.style.left = `${rect.left + rect.width / 2}px`;
  els.tip.style.top = `${rect.top - 8}px`;
  els.tip.hidden = false;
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

/* ---------- start ---------- */

await store.ready;
const fileParam = new URLSearchParams(location.search).get('file');
if (fileParam) openUrl(fileParam);
else showEmpty();
