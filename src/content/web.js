/*
 * LingoLens on any website.
 *
 * This script is injected in two ways:
 *  1. On demand, when the learner uses the right click menu or the keyboard shortcut. Chrome's
 *     activeTab permission covers this, so no extra permission is needed.
 *  2. On every page, when the learner turns on "Show a Save button" in the popup and grants
 *     access to all websites. Then a small button appears whenever a few words are selected.
 *
 * The save form and helpers are shared with the PDF reader and loaded as ES modules on first use.
 */
(() => {
  'use strict';

  if (globalThis.__vocabTubeWeb) return;
  globalThis.__vocabTubeWeb = true;

  const { DEFAULT_SETTINGS } = globalThis.LV;
  const MAX_TERM_WORDS = 8;
  const MAX_EXAMPLE_CHARS = 600;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const FONT = 'Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const asset = (path) => chrome.runtime.getURL(path);

  const BASE_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.bubble {
  position: fixed;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px 6px 8px;
  border: 0;
  border-radius: 999px;
  background: #4f46e5;
  color: #ffffff;
  font: 600 13px/1.2 ${FONT};
  box-shadow: 0 6px 18px rgba(79, 70, 229, 0.35);
  cursor: pointer;
  transform: translateX(-50%);
}
.bubble:hover { background: #4338ca; }
.form-layer .sf-card { position: fixed; max-height: calc(100vh - 24px); overflow: auto; text-align: left; }
.toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  max-width: min(560px, calc(100vw - 32px));
  padding: 10px 16px;
  border-radius: 10px;
  background: #14532d;
  color: #ffffff;
  font: 14px/1.4 ${FONT};
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
  transform: translateX(-50%);
}
.toast.info { background: #1f2937; }
.toast.error { background: #991b1b; }
`;

  let settings = { ...DEFAULT_SETTINGS };
  let ui = null;
  let modules = null;
  let pending = null;
  let toastTimer = null;
  let retired = false;

  /* ---------- settings ---------- */

  chrome.storage.sync.get('settings').then(({ settings: saved }) => {
    settings = { ...DEFAULT_SETTINGS, ...(saved || {}) };
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes.settings) return;
    settings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
    if (!buttonAllowed()) hideBubble();
  });

  const buttonAllowed = () => !!settings.webButton && !(settings.disabledSites || []).includes(location.hostname);

  /* ---------- UI shell (shadow DOM keeps the page's CSS out) ---------- */

  function logoIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('aria-hidden', 'true');
    const shapes = [
      ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 3.5, fill: 'none', stroke: '#ffffff', 'stroke-width': 2 }],
      ['rect', { x: 6.5, y: 12.5, width: 6, height: 2.6, rx: 1.3, fill: '#facc15' }],
      ['rect', { x: 14, y: 12.5, width: 3.5, height: 2.6, rx: 1.3, fill: '#ffffff' }],
    ];
    for (const [tag, attrs] of shapes) {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      svg.append(el);
    }
    return svg;
  }

  function ensureUi() {
    if (ui) {
      if (!ui.host.isConnected) document.documentElement.append(ui.host);
      return ui;
    }
    const host = document.createElement('lingolens-root');
    host.style.cssText =
      'all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important; display: block !important;';
    // Keep clicks inside our UI away from the page's own handlers (menus that close, focus traps).
    for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'pointerdown', 'pointerup', 'touchstart', 'contextmenu']) {
      host.addEventListener(type, (event) => event.stopPropagation());
    }
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = BASE_CSS;

    const bubble = document.createElement('button');
    bubble.type = 'button';
    bubble.className = 'bubble';
    bubble.hidden = true;
    bubble.append(logoIcon(), document.createTextNode('Save to LingoLens'));
    bubble.addEventListener('mousedown', (event) => event.preventDefault());
    bubble.addEventListener('click', () => {
      if (!isAlive()) return retire(true);
      const info = pending;
      hideBubble();
      if (info) openForm(info).catch((err) => toast(err.message, 'error'));
    });

    const formLayer = document.createElement('div');
    formLayer.className = 'form-layer';
    const toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.setAttribute('role', 'status');
    toastEl.hidden = true;

    root.append(style, bubble, formLayer, toastEl);
    document.documentElement.append(host);
    ui = { host, root, bubble, formLayer, toast: toastEl, form: null };
    return ui;
  }

  function toast(message, kind = 'ok') {
    const { toast: el } = ensureUi();
    el.textContent = message;
    el.className = `toast ${kind}`;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 4000);
  }

  function hideBubble() {
    if (ui) ui.bubble.hidden = true;
  }

  function showBubble(rect) {
    const { bubble } = ensureUi();
    bubble.style.left = `${Math.min(Math.max(rect.left + rect.width / 2, 100), innerWidth - 100)}px`;
    bubble.style.top = `${rect.top - 42 < 8 ? rect.bottom + 8 : rect.top - 42}px`;
    bubble.hidden = false;
  }

  /* ---------- keyboard guard ----------
   * While the learner types in our form, the page must not react (for example GitHub's "s"
   * shortcut or Gmail's shortcuts). Keys that reach our UI are handled here and stopped. */

  function guardKeys(event) {
    if (!isAlive()) return retire();
    if (!ui || !event.composedPath().includes(ui.host)) {
      if (event.type === 'keydown' && event.key === 'Escape') hideBubble();
      return;
    }
    event.stopImmediatePropagation();
    if (event.type === 'keydown') ui.form?.handleKey(event);
  }
  for (const type of ['keydown', 'keyup', 'keypress']) window.addEventListener(type, guardKeys, true);

  /* ---------- shared modules, loaded on first use ---------- */

  function loadModules() {
    if (!modules) {
      modules = Promise.all([
        import(asset('src/ui/save-form.js')),
        import(asset('src/ui/vocab-store.js')),
        import(asset('src/ui/dom-text.js')),
        import(asset('src/ui/dom.js')),
        import(asset('src/shared/text-tools.js')),
        fetch(asset('src/ui/save-form.css')).then((res) => res.text()),
      ]).then(([form, store, domText, dom, textTools, css]) => ({ ...form, ...store, ...domText, ...dom, ...textTools, css }));
      modules.catch(() => (modules = null));
    }
    return modules;
  }

  async function ensureForm() {
    const m = await loadModules();
    const shell = ensureUi();
    if (!shell.form) {
      const style = document.createElement('style');
      style.textContent = m.css;
      shell.root.prepend(style);
      const store = m.createVocabStore();
      m.send('REFRESH_VOCAB', { maxAgeMs: 5 * 60 * 1000 }).catch(() => {});
      await store.ready;
      shell.form = m.createSaveForm({ store, onSaved: (_result, message, kind) => toast(message, kind) });
      shell.formLayer.append(shell.form.el);
    }
    return m;
  }

  /* ---------- selection ---------- */

  function isEditable(node) {
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    return !!el && (el.isContentEditable || !!el.closest('input, textarea, select'));
  }

  function currentSelection() {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    if (isEditable(range.commonAncestorContainer)) return null;
    const text = selection.toString().replace(/\s+/g, ' ').trim();
    return text ? { range: range.cloneRange(), text } : null;
  }

  const capExample = (text) => (text.length > MAX_EXAMPLE_CHARS ? text.slice(0, text.lastIndexOf(' ', MAX_EXAMPLE_CHARS)) : text);

  /** Works out the word to save and its example sentence from the selection. */
  function describe(info, m) {
    const selected = m.cleanPdfText(info.text);
    const isShort = selected.split(' ').length <= MAX_TERM_WORDS;
    const range = info.range && info.range.startContainer.isConnected ? info.range : null;

    if (range && isShort) {
      const block = m.blockAround(range);
      const { text, offsetOf } = m.textWithOffsets(block);
      const start = offsetOf(range.startContainer, range.startOffset);
      const end = block.contains(range.endContainer) ? offsetOf(range.endContainer, range.endOffset) : start + info.text.length;
      return { term: m.tidyTerm(selected), example: m.extractSentence(text, start, end) };
    }
    if (isShort && !/[.!?]\s+\S/.test(selected)) return { term: m.tidyTerm(selected), example: '' };
    return { term: '', example: capExample(selected) };
  }

  function placeForm(rect) {
    const card = ui.form.el;
    const width = card.offsetWidth;
    const height = Math.min(card.offsetHeight, innerHeight - 24);
    let top = rect.bottom + 12;
    if (top + height > innerHeight - 12) top = rect.top - height - 12;
    top = Math.max(12, Math.min(top, innerHeight - height - 12));
    const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, innerWidth - width - 12));
    card.style.top = `${top}px`;
    card.style.left = `${left}px`;
  }

  async function openForm(info) {
    const m = await ensureForm();
    const { term, example } = describe(info, m);
    const liveRange = info.range?.startContainer.isConnected ? info.range : null;
    const rect = liveRange?.getBoundingClientRect() || { left: innerWidth / 2, width: 0, top: 80, bottom: 80 };
    ui.form.open({ term, example, source: m.textFragmentUrl(location.href, example || term) });
    placeForm(rect);
  }

  function onMouseUp(event) {
    if (!isAlive()) return retire(buttonAllowed() && !!currentSelection());
    if (event.button !== 0 || (ui && event.composedPath().includes(ui.host)) || !buttonAllowed()) return;
    setTimeout(() => {
      const info = currentSelection();
      if (!info || info.text.length > 80 || info.text.split(' ').length > MAX_TERM_WORDS) return hideBubble();
      pending = info;
      showBubble(info.range.getBoundingClientRect());
    }, 10);
  }

  function onSelectionChange() {
    if (ui && !ui.bubble.hidden && document.getSelection()?.isCollapsed) hideBubble();
  }

  document.addEventListener('mouseup', onMouseUp, true);
  document.addEventListener('selectionchange', onSelectionChange);
  window.addEventListener('scroll', hideBubble, { capture: true, passive: true });

  /* ---------- clean up after an extension reload or update ----------
   * When LingoLens is reloaded, this copy of the script stays in open tabs but loses its
   * connection to the extension (it can no longer load files or save words). It then removes
   * itself, so it never shows a button that cannot work. A fresh copy takes over next time. */

  function isAlive() {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  }

  function retire(explain = false) {
    if (retired) return;
    retired = true;
    for (const type of ['keydown', 'keyup', 'keypress']) window.removeEventListener(type, guardKeys, true);
    document.removeEventListener('mouseup', onMouseUp, true);
    document.removeEventListener('selectionchange', onSelectionChange);
    window.removeEventListener('scroll', hideBubble, { capture: true });
    globalThis.__vocabTubeWeb = false;
    if (explain) ensureUi(); // plain DOM only, no extension files needed
    if (!ui) return;
    if (!explain) {
      ui.host.remove();
      return;
    }
    // Plain text only: the extension's files cannot be loaded any more.
    ui.bubble.hidden = true;
    ui.toast.textContent = 'LingoLens was updated. Please reload this page to keep saving words here.';
    ui.toast.className = 'toast info';
    ui.toast.hidden = false;
    setTimeout(() => ui.host.remove(), 5000);
  }

  /* ---------- requests from the background (right click menu, keyboard shortcut) ---------- */

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'LV_OPEN_SELECTION') return false;
    hideBubble();
    const info = currentSelection() || (message.selectionText ? { range: null, text: message.selectionText } : null);
    if (!info) {
      toast('Please select a word or phrase first, then try again.', 'info');
      sendResponse({ ok: true });
      return false;
    }
    openForm(info).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: err?.message || String(err) })
    );
    return true;
  });
})();
