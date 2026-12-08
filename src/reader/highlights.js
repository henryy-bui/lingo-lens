/*
 * The marks on the pages of the PDF reader: saved words, and harder words when "Mark harder words"
 * is on, drawn with the CSS Custom Highlight API, and the tooltip that explains a marked word.
 *
 *   viewerEl: the element PDF.js draws the pages in. container: the scrolling element around it.
 *   tip: the tooltip element. store: the vocabulary store. viewer, eventBus: from PDF.js.
 *   isFormOpen: true while the save form is open, when no tooltip is shown.
 */
import { h } from '../ui/dom.js';
import { marksInRuns } from '../shared/pdf-text.js';

const LEVEL_HIGHLIGHTS = ['B1', 'B2', 'C1', 'C2'];

export function createHighlights({ viewerEl, container, tip, store, viewer, eventBus, isFormOpen }) {
  const knownRanges = new Map(); // pageNumber -> [{ range, key }]
  const levelRanges = new Map(); // pageNumber -> [{ range, level }], harder words not saved yet

  function textLayerOf(pageNumber) {
    return viewerEl.querySelector(`.page[data-page-number="${pageNumber}"] .textLayer`);
  }

  function renderedPages() {
    return [...viewerEl.querySelectorAll('.page')].filter((page) => page.querySelector('.textLayer')).map((page) => Number(page.dataset.pageNumber));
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
    const box = container.getBoundingClientRect();
    container.scrollTop += rect.top - box.top - box.height / 3;
    container.scrollLeft += Math.max(0, rect.right - box.right + 40);
    if (!globalThis.CSS?.highlights || typeof Highlight === 'undefined') return;
    CSS.highlights.set('lv-flash', new Highlight(range));
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => CSS.highlights.delete('lv-flash'), 1600);
  }

  /* ---------- tooltip for saved and harder words ---------- */

  let tipFrame = 0;
  let lastMouse = null;

  function hideTip() {
    tip.hidden = true;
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

  /**
   * Puts the tooltip above the word, centred on it. Near the top of the window there is no room
   * above, so it goes below the word, and near a side it moves in to stay on screen.
   */
  function placeTip(rect) {
    tip.style.left = '0px'; // measured at its natural width, before the edge of the window squeezes it
    tip.hidden = false;
    const { offsetWidth: width, offsetHeight: height } = tip;
    const middle = rect.left + rect.width / 2;
    const half = width / 2 + 6;
    tip.style.left = `${Math.max(half, Math.min(middle, document.documentElement.clientWidth - half))}px`;
    // The tooltip is drawn upwards from "top" (translate -100%).
    tip.style.top = `${rect.top - 8 - height >= 4 ? rect.top - 8 : rect.bottom + 8 + height}px`;
  }

  function showTipAt(rect, ...children) {
    tip.replaceChildren(...children);
    placeTip(rect);
  }

  function updateTip(event) {
    if (event.buttons || isFormOpen()) return hideTip();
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

  container.addEventListener('mousemove', (event) => {
    lastMouse = event;
    if (!tipFrame) {
      tipFrame = requestAnimationFrame(() => {
        tipFrame = 0;
        updateTip(lastMouse);
      });
    }
  });
  container.addEventListener('mouseleave', hideTip);

  /** Forgets every mark, when another PDF is opened. */
  function clear() {
    knownRanges.clear();
    levelRanges.clear();
    scheduleHighlight();
  }

  return { highlightPage, renderedPages, showWordOnPage, hideTip, clear };
}
