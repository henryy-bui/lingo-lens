/*
 * LingoLens on any website.
 *
 * This script is injected in two ways:
 *  1. On demand, when the learner uses the right click menu or the keyboard shortcut. Chrome's
 *     activeTab permission covers this, so no extra permission is needed.
 *  2. On every page, when the learner turns on "Show a Save button" or "Highlight my saved words"
 *     in the popup and grants access to all websites. Then a small button appears whenever a few
 *     words are selected, and saved words (and harder words, when level marks are on) are
 *     highlighted with the CSS Custom Highlight API, which never changes the page's own HTML.
 *
 * The save form and helpers are shared with the PDF reader and loaded as ES modules on first use.
 */
(() => {
  'use strict';

  if (globalThis.__vocabTubeWeb) return;
  globalThis.__vocabTubeWeb = true;

  const { DEFAULT_SETTINGS, SAVE_ICON, SAVE_BUTTON_SIZE, placeSaveButton, placeCard } = globalThis.LV;
  const MAX_TERM_WORDS = 8;
  const MAX_EXAMPLE_CHARS = 600;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const FONT = 'Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const asset = (path) => chrome.runtime.getURL(path);

  // The CEFR word list (138 KB) is loaded only when "Mark harder words" is on, so most pages never load it.
  let levelsLoading = null;
  function loadLevels() {
    levelsLoading ||= Promise.all([import(asset('src/shared/cefr-data.js')), import(asset('src/shared/levels.js'))]).catch((err) => {
      levelsLoading = null;
      throw err;
    });
    return levelsLoading;
  }

  const BASE_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.bubble {
  position: fixed;
  display: grid;
  place-items: center;
  width: ${SAVE_BUTTON_SIZE}px;
  height: ${SAVE_BUTTON_SIZE}px;
  padding: 0;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: #4f46e5;
  color: #ffffff;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.3);
  cursor: pointer;
  transition: transform 0.12s ease, background-color 0.12s ease;
}
.bubble:hover, .bubble:focus-visible { background: #4338ca; transform: scale(1.1); }
.bubble:active { transform: scale(0.96); }
@media (prefers-reduced-motion: reduce) { .bubble { transition: none; } }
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
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14), 0 8px 24px rgba(0, 0, 0, 0.25);
  transform: translateX(-50%);
}
.toast.info { background: #1f2937; }
.toast.error { background: #991b1b; }
.tip {
  position: fixed;
  max-width: 320px;
  padding: 8px 12px;
  border-radius: 10px;
  background: #111827;
  color: #ffffff;
  font: 13px/1.4 ${FONT};
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14);
  pointer-events: none;
  transform: translate(-50%, -100%);
}
.tip-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.tip-head strong { font-weight: 700; }
.tip-sub { color: #c7d2fe; font-size: 12px; }
.tip-meta { margin-top: 3px; color: #d1d5db; font-size: 12px; }
`;

  /* Styles for the highlights. They live in the page, because ::highlight() applies to the page's text. */
  const HIGHLIGHT_CSS = `
::highlight(lingolens-learning) { background-color: rgba(250, 204, 21, 0.42); }
::highlight(lingolens-known) { text-decoration: underline dotted rgba(202, 138, 4, 0.9); }
::highlight(lingolens-b1) { text-decoration: underline 2px #16a34a; }
::highlight(lingolens-b2) { text-decoration: underline 2px #2563eb; }
::highlight(lingolens-c1) { text-decoration: underline 2px #ea580c; }
::highlight(lingolens-c2) { text-decoration: underline 2px #dc2626; }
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
    updateHighlighting();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (!isAlive()) return;
    if (area !== 'sync' || !changes.settings) return;
    const before = settings;
    settings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
    if (!buttonAllowed()) hideBubble();
    if (before.levelMarks !== settings.levelMarks && highlighter.on) rescanSoon();
    updateHighlighting();
  });

  const siteAllowed = () => !(settings.disabledSites || []).includes(location.hostname);
  const buttonAllowed = () => !!settings.webButton && siteAllowed();

  /* ---------- UI shell (shadow DOM keeps the page's CSS out) ---------- */

  /** The save icon: a bookmark with a plus sign. */
  function saveIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    const attrs = { viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, String(v));
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', SAVE_ICON);
    svg.append(path);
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
    bubble.title = 'Save to LingoLens';
    bubble.setAttribute('aria-label', 'Save to LingoLens');
    bubble.append(saveIcon());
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
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;

    root.append(style, bubble, formLayer, toastEl, tip);
    document.documentElement.append(host);
    ui = { host, root, bubble, formLayer, toast: toastEl, tip, form: null };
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

  function showBubble(range, point) {
    const { bubble } = ensureUi();
    const { left, top } = placeSaveButton({ lines: [...range.getClientRects()], point, width: innerWidth, height: innerHeight });
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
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
      shell.form = m.createSaveForm({ store, dismissOutside: true, onSaved: (_result, message, kind) => toast(message, kind) });
      shell.formLayer.append(shell.form.el);
      // The form grows after it opens (dictionary results), so place it again to keep it on screen.
      const replace = () => shell.form.isOpen() && formAnchor && placeForm(formAnchor);
      new ResizeObserver(replace).observe(shell.form.el);
      window.addEventListener('resize', replace);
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

  let formAnchor = null;

  function placeForm(rect) {
    const card = ui.form.el;
    const { left, top } = placeCard({ anchor: rect, card: { width: card.offsetWidth, height: card.offsetHeight }, width: innerWidth, height: innerHeight });
    card.style.top = `${top}px`;
    card.style.left = `${left}px`;
  }

  async function openForm(info) {
    const m = await ensureForm();
    const { term, example } = describe(info, m);
    const liveRange = info.range?.startContainer.isConnected ? info.range : null;
    const rect = liveRange?.getBoundingClientRect() || { left: innerWidth / 2, width: 0, top: 80, bottom: 80 };
    formAnchor = { left: rect.left, width: rect.width, top: rect.top, bottom: rect.bottom };
    ui.form.open({ term, example, source: m.textFragmentUrl(location.href, example || term) });
    placeForm(formAnchor);
  }

  function onMouseUp(event) {
    if (!isAlive()) return retire(buttonAllowed() && !!currentSelection());
    if (event.button !== 0 || (ui && event.composedPath().includes(ui.host)) || !buttonAllowed()) return;
    const point = { x: event.clientX, y: event.clientY };
    setTimeout(() => {
      const info = currentSelection();
      if (!info || info.text.length > 80 || info.text.split(' ').length > MAX_TERM_WORDS) return hideBubble();
      pending = info;
      showBubble(info.range, point);
    }, 10);
  }

  function onSelectionChange() {
    if (ui && !ui.bubble.hidden && document.getSelection()?.isCollapsed) hideBubble();
  }

  document.addEventListener('mouseup', onMouseUp, true);
  document.addEventListener('selectionchange', onSelectionChange);
  window.addEventListener('scroll', hideBubble, { capture: true, passive: true });
  window.addEventListener('scroll', () => hideTip(), { capture: true, passive: true });

  /* ---------- highlighting saved words (and harder words) on the page ---------- */

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'SVG', 'CANVAS', 'IFRAME', 'TEMPLATE', 'LINGOLENS-ROOT', 'VOCABTUBE-ROOT']);
  /* The page is scanned in short slices between the browser's other work, so a long page never makes it wait. */
  const SLICE_MS = 8;
  const MAX_MARKS = 60_000; // far more than any page a person reads, and a limit on the memory one tab can use
  const LEVEL_NAMES = ['B1', 'B2', 'C1', 'C2'];
  const highlighter = {
    on: false,
    vocab: null,
    words: null, // resolves once the saved words are loaded
    index: null, // { byKey, phraseIndex }
    marks: new Map(), // Text node -> [{ range, group, key } or { range, group, level }]
    markCount: 0,
    groups: new Map(), // 'learning', 'known', 'b1' ... -> the Highlight that draws its ranges
    pending: new Set(), // nodes that changed and wait to be scanned
    walker: null, // the text of the node being scanned now, when a slice ended in the middle of it
    removals: false, // nodes left the page since the marks were last tidied
    observer: null,
    scanTimer: 0,
    idle: 0,
    waitingToShow: false,
    drawFrame: 0,
    tipFrame: 0,
    lastMouse: null,
    style: null,
  };
  const highlightsSupported = () => !!globalThis.CSS?.highlights && typeof globalThis.Highlight === 'function';

  function updateHighlighting() {
    const wanted = !!settings.webHighlight && siteAllowed() && highlightsSupported() && isAlive();
    if (wanted && !highlighter.on) startHighlighting();
    else if (!wanted && highlighter.on) stopHighlighting();
  }

  /**
   * Loads the saved words the first time highlighting is turned on, and keeps them up to date
   * after that (only the words that changed are read again). Resolves once the words are there.
   */
  function watchWords() {
    highlighter.words ??= new Promise((resolve) => {
      globalThis.LVVocab.watch((vocab) => {
        if (!isAlive()) return resolve();
        const before = highlighter.index?.phraseIndex;
        highlighter.vocab = vocab;
        highlighter.index = null;
        if (highlighter.on && highlighter.observer) {
          // A review answer changes no word, only its colour (learning or known), so the marks found
          // on the page stay right and are only drawn again. New or removed words need a new scan.
          if (before && currentIndex().phraseIndex === before) drawSoon();
          else rescanSoon();
        }
        resolve();
      });
    });
    return highlighter.words;
  }

  async function startHighlighting() {
    highlighter.on = true;
    await watchWords();
    if (!highlighter.on) return;
    highlighter.style ??= Object.assign(document.createElement('style'), { textContent: HIGHLIGHT_CSS });
    (document.head || document.documentElement).append(highlighter.style);
    highlighter.observer = new MutationObserver(onMutations);
    highlighter.observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    document.addEventListener('mousemove', onHighlightMouseMove, { passive: true });
    rescanSoon(0);
  }

  function stopHighlighting() {
    highlighter.on = false;
    highlighter.observer?.disconnect();
    highlighter.observer = null;
    highlighter.pending.clear();
    highlighter.walker = null;
    clearMarks();
    highlighter.groups.clear(); // the highlights are taken off the page below, so new ones are made next time
    clearTimeout(highlighter.scanTimer);
    highlighter.scanTimer = 0;
    if (highlighter.idle) cancelIdle(highlighter.idle);
    highlighter.idle = 0;
    document.removeEventListener('mousemove', onHighlightMouseMove);
    highlighter.style?.remove();
    if (highlightsSupported()) {
      for (const name of ['learning', 'known', ...LEVEL_NAMES.map((l) => l.toLowerCase())]) CSS.highlights.delete(`lingolens-${name}`);
    }
    hideTip();
  }

  function currentIndex() {
    if (!highlighter.index) {
      const { byKey, phraseIndex } = globalThis.LV.buildTermIndex(highlighter.vocab?.entries || []);
      highlighter.index = { byKey, phraseIndex };
    }
    return highlighter.index;
  }

  /* ---------- marks: which words are highlighted, and in which colour ---------- */

  /** The Highlight that draws one colour. Ranges added to it or taken from it show at once. */
  function groupOf(name) {
    let group = highlighter.groups.get(name);
    if (!group) {
      group = new Highlight();
      highlighter.groups.set(name, group);
      CSS.highlights.set(`lingolens-${name}`, group);
    }
    return group;
  }

  const groupName = (mark, byKey) => (mark.level ? mark.level.toLowerCase() : byKey.get(mark.key)?.status === 'known' ? 'known' : 'learning');

  /** Replaces the marks of one text node, changing only that node's ranges in the highlights. */
  function setMarks(node, found) {
    const old = highlighter.marks.get(node);
    if (old) {
      for (const mark of old) highlighter.groups.get(mark.group)?.delete(mark.range);
      highlighter.markCount -= old.length;
      highlighter.marks.delete(node);
    }
    if (!found.length) return;
    const { byKey } = currentIndex();
    for (const mark of found) {
      mark.group = groupName(mark, byKey);
      groupOf(mark.group).add(mark.range);
    }
    highlighter.marks.set(node, found);
    highlighter.markCount += found.length;
  }

  function clearMarks() {
    for (const group of highlighter.groups.values()) group.clear();
    highlighter.marks.clear();
    highlighter.markCount = 0;
  }

  /** Drops the marks of text that has left the page. */
  function tidyMarks() {
    highlighter.removals = false;
    for (const node of highlighter.marks.keys()) if (!node.isConnected) setMarks(node, []);
  }

  /* ---------- scanning, a slice at a time ---------- */

  const whenIdle = (run) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(run, { timeout: 600 }) : setTimeout(run, 16));
  const cancelIdle = (id) => (typeof cancelIdleCallback === 'function' ? cancelIdleCallback(id) : clearTimeout(id));

  /** Scans the whole page again soon (after the words or the level setting changed). */
  function rescanSoon(delay = 300) {
    clearMarks();
    highlighter.pending.clear();
    highlighter.walker = null;
    if (document.body) highlighter.pending.add(document.body);
    clearTimeout(highlighter.scanTimer);
    highlighter.scanTimer = 0;
    scheduleScan(delay);
  }

  /**
   * Starts scanning after a short wait, so a burst of changes is scanned once. A wait that has
   * started is not put off by later changes: on a page that never stops changing (a clock, a live
   * chat) the scan would otherwise never run.
   */
  function scheduleScan(delay = 400) {
    if (highlighter.scanTimer || highlighter.idle) return;
    highlighter.scanTimer = setTimeout(() => {
      highlighter.scanTimer = 0;
      nextSlice();
    }, delay);
  }

  function nextSlice() {
    if (highlighter.idle || !highlighter.on) return;
    // Nobody reads a tab in the background. It is scanned when the learner comes back to it.
    if (document.hidden) {
      if (!highlighter.waitingToShow) {
        highlighter.waitingToShow = true;
        document.addEventListener('visibilitychange', () => { highlighter.waitingToShow = false; nextSlice(); }, { once: true });
      }
      return;
    }
    highlighter.idle = whenIdle((deadline) => {
      highlighter.idle = 0;
      scanSlice(deadline);
    });
  }

  function onMutations(records) {
    if (!isAlive()) return retire();
    for (const record of records) {
      if (record.type === 'characterData') highlighter.pending.add(record.target);
      if (record.removedNodes.length) highlighter.removals = true;
      for (const node of record.addedNodes) {
        if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.ELEMENT_NODE) highlighter.pending.add(node);
      }
    }
    if (highlighter.pending.size || highlighter.removals) scheduleScan();
  }

  /** False for text the learner does not read as prose: scripts, form fields, text they are editing. */
  function acceptElement(el, known) {
    if (!el) return false;
    const cached = known.get(el);
    if (cached !== undefined) return cached;
    const ok = !SKIP_TAGS.has(el.nodeName.toUpperCase()) && !el.isContentEditable && (!el.parentElement || acceptElement(el.parentElement, known));
    known.set(el, ok);
    return ok;
  }

  /** The next text node to scan: the rest of the node being walked, then the next node that changed. */
  function nextText() {
    for (;;) {
      if (highlighter.walker) {
        const node = highlighter.walker.nextNode();
        if (node) return node;
        highlighter.walker = null;
      }
      const { value: root, done } = highlighter.pending.values().next();
      if (done) return null;
      highlighter.pending.delete(root);
      if (!root.isConnected) continue;
      if (root.nodeType === Node.TEXT_NODE) return root;
      highlighter.walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    }
  }

  function scanText(node, phraseIndex, levels, from) {
    const found = [];
    const saved = globalThis.LV.findKnownTerms(node.data, phraseIndex);
    for (const match of saved) found.push({ range: rangeIn(node, match.start, match.end), key: match.key });
    if (levels) {
      for (const mark of levels.levelMarks(node.data, from)) {
        if (saved.some((m) => mark.start < m.end && m.start < mark.end)) continue;
        found.push({ range: rangeIn(node, mark.start, mark.end), level: mark.level });
      }
    }
    return found;
  }

  /** Scans text for a few milliseconds, then lets the page go on and continues in the next idle moment. */
  function scanSlice(deadline) {
    if (!highlighter.on) return;
    const budget = deadline?.timeRemaining ? Math.max(4, Math.min(SLICE_MS, deadline.timeRemaining())) : SLICE_MS;
    const end = performance.now() + budget;
    const { phraseIndex } = currentIndex();
    const from = settings.levelMarks;
    const levels = from ? globalThis.LVLevels : null;
    // The page is marked without levels for now, and again with them once the word list is there.
    if (from && !levels && !levelsLoading) loadLevels().then(() => isAlive() && highlighter.on && rescanSoon(0), () => {});
    const known = new Map(); // element -> whether its text is read, for this slice only
    let more = true;
    do {
      const node = nextText();
      if (!node) {
        more = false;
        break;
      }
      const wanted = /\p{L}{2}/u.test(node.data) && acceptElement(node.parentElement, known) && highlighter.markCount < MAX_MARKS;
      const found = wanted ? scanText(node, phraseIndex, levels, from) : [];
      if (found.length || highlighter.marks.has(node)) setMarks(node, found);
    } while (performance.now() < end);
    if (more) return nextSlice();
    if (highlighter.removals) tidyMarks();
  }

  function rangeIn(node, start, end) {
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    return range;
  }

  /** After a review answer: the same words are marked, but some change colour (learning or known). */
  function drawSoon() {
    if (!highlighter.drawFrame) highlighter.drawFrame = requestAnimationFrame(recolour);
  }

  function recolour() {
    highlighter.drawFrame = 0;
    if (!highlighter.on) return;
    const { byKey } = currentIndex();
    for (const list of highlighter.marks.values()) {
      for (const mark of list) {
        const group = groupName(mark, byKey);
        if (group === mark.group) continue;
        highlighter.groups.get(mark.group)?.delete(mark.range);
        groupOf(group).add(mark.range);
        mark.group = group;
      }
    }
  }

  /* Hovering a highlighted word shows its saved meaning, or its level. */
  function onHighlightMouseMove(event) {
    highlighter.lastMouse = event;
    if (!highlighter.tipFrame) {
      highlighter.tipFrame = requestAnimationFrame(() => {
        highlighter.tipFrame = 0;
        updateTip(highlighter.lastMouse);
      });
    }
  }

  function hideTip() {
    if (ui?.tip) ui.tip.hidden = true;
  }

  /**
   * Puts the tooltip above the word, centred on it. Near the top of the window there is no room
   * above, so it goes below the word, and near a side it moves in to stay on screen.
   */
  function placeTip(tip, rect) {
    tip.style.left = '0px'; // measured at its natural width, before the edge of the window squeezes it
    tip.hidden = false;
    const { offsetWidth: width, offsetHeight: height } = tip;
    const middle = rect.left + rect.width / 2;
    const half = width / 2 + 6;
    tip.style.left = `${Math.max(half, Math.min(middle, document.documentElement.clientWidth - half))}px`;
    // The tooltip is drawn upwards from "top" (translate -100%).
    tip.style.top = `${rect.top - 8 - height >= 4 ? rect.top - 8 : rect.bottom + 8 + height}px`;
  }

  function updateTip(event) {
    if (!highlighter.on || event.buttons || (ui?.form && ui.form.isOpen?.())) return hideTip();
    const caret = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = caret?.startContainer;
    const list = node && highlighter.marks.get(node);
    if (!list) return hideTip();
    let hit = null;
    let rect = null;
    for (const mark of list) {
      if (caret.startOffset < mark.range.startOffset || caret.startOffset > mark.range.endOffset) continue;
      rect = [...mark.range.getClientRects()].find((r) => event.clientX >= r.left - 2 && event.clientX <= r.right + 2 && event.clientY >= r.top - 2 && event.clientY <= r.bottom + 2);
      if (rect) {
        hit = mark;
        break;
      }
    }
    if (!hit) return hideTip();
    const { tip } = ensureUi();
    const text = (tag, className, value) => Object.assign(document.createElement(tag), { className, textContent: value });
    const head = text('div', 'tip-head', '');
    if (hit.key) {
      const entry = currentIndex().byKey.get(hit.key);
      if (!entry) return hideTip();
      head.append(text('strong', '', entry.word));
      if (entry.ipa) head.append(text('span', 'tip-sub', entry.ipa));
      if (entry.type) head.append(text('span', 'tip-sub', entry.type));
      tip.replaceChildren(head, text('div', '', entry.meaning || 'No meaning saved yet'));
      if (entry.status === 'known') tip.append(text('div', 'tip-meta', 'Marked as known'));
    } else {
      head.append(text('strong', '', hit.range.toString()), text('span', 'tip-sub', globalThis.LVLevels.describeLevel(hit.level)));
      tip.replaceChildren(head, text('div', 'tip-meta', 'Select it and press the Save button or the shortcut to save it'));
    }
    placeTip(tip, rect);
  }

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
    if (highlighter.on) stopHighlighting();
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
