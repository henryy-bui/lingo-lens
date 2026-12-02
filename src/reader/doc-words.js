/*
 * The "Words" panel of the reader: the learner's saved words that appear in this PDF, and below
 * them the harder words of the PDF that the learner has not saved yet ("Words worth learning").
 *
 * The text of every page is read in the background (a few pages at a time, so the pages on screen
 * still draw quickly) and kept in memory, so the list updates at once when the sheet changes.
 */
import { h } from '../ui/dom.js';
import { pageTextFromItems, tallyDocWords, termsOnPage } from '../shared/pdf-text.js';
import { buildQueue, todayStr } from '../shared/srs.js';
import { extractSentence } from '../shared/text-tools.js';
import { suggestFrom, wordsToLearn } from '../shared/suggest.js';
import { LEARN_CSS, createLearnList } from '../ui/learn-list.js';

const PAGES_AT_ONCE = 4;
const PAGE_CHIPS = 8;
/* While pages are still being read, the list is redrawn at most this often. */
const READING_REDRAW_MS = 500;

export function createDocWords(root, { store, onJump, onReview, onCount, onShowPage, sourceFor }) {
  document.head.append(h('style', null, LEARN_CSS));
  const learnList = createLearnList({
    formatAt: (page) => `Page ${page}`,
    jumpTitle: 'Go to the page where it is used first',
    onJump: (item) => onShowPage(item.at),
    sourceFor: (item) => sourceFor(item.at),
  });
  let pageTexts = [];
  let pageKeys = []; // the saved words found on each page, worked out once per page
  let read = 0;
  let generation = 0;
  let words = [];
  let redrawTimer = 0;
  const cursor = new Map(); // key -> index of the page shown last, so clicking again goes to the next one

  function clear() {
    generation += 1;
    pageTexts = [];
    pageKeys = [];
    read = 0;
    words = [];
    cursor.clear();
    root.replaceChildren();
    onCount?.(0);
  }

  async function setDocument(pdf) {
    clear();
    const mine = generation;
    pageTexts = new Array(pdf.numPages).fill(null);
    pageKeys = new Array(pdf.numPages).fill(null);
    update();
    for (let first = 1; first <= pdf.numPages; first += PAGES_AT_ONCE) {
      const numbers = [];
      for (let n = first; n < first + PAGES_AT_ONCE && n <= pdf.numPages; n++) numbers.push(n);
      const texts = await Promise.all(
        numbers.map((n) =>
          pdf
            .getPage(n)
            .then((page) => page.getTextContent())
            .then((content) => pageTextFromItems(content.items))
            .catch(() => '')
        )
      );
      if (mine !== generation) return;
      numbers.forEach((n, i) => {
        pageTexts[n - 1] = texts[i];
        pageKeys[n - 1] = termsOnPage(texts[i], store.phraseIndex);
      });
      read = numbers.at(-1);
      update();
    }
  }

  /** Redraws the list soon. While pages are still being read, at most twice a second. */
  function update() {
    if (redrawTimer) return;
    redrawTimer = setTimeout(() => {
      redrawTimer = 0;
      words = tallyDocWords(pageKeys)
        .map((found) => ({ ...found, entry: store.byKey.get(found.key) }))
        .filter((found) => found.entry);
      onCount?.(words.filter((w) => w.entry.status !== 'known').length);
      render();
    }, read < pageTexts.length ? READING_REDRAW_MS : 0);
  }

  function reviewable() {
    const { due, fresh } = buildQueue(
      words.map((w) => w.entry),
      { today: todayStr(), newLimit: Infinity, newSeenToday: 0 }
    );
    return [...due, ...fresh].map((entry) => entry.key);
  }

  function jump(word, index) {
    const i = index ?? ((cursor.get(word.key) ?? -1) + 1) % word.pages.length;
    cursor.set(word.key, i);
    onJump(word.key, word.pages[i]);
  }

  function row(word) {
    const { entry } = word;
    const pages = word.pages.slice(0, PAGE_CHIPS).map((page, i) =>
      h('button', { class: 'page-chip', type: 'button', title: `Go to page ${page}`, onclick: (event) => (event.stopPropagation(), jump(word, i)) }, page)
    );
    if (word.pages.length > PAGE_CHIPS) pages.push(h('span', { class: 'more-pages' }, `and ${word.pages.length - PAGE_CHIPS} more`));
    return h(
      'li',
      { class: `word-item${entry.status === 'known' ? ' known' : ''}` },
      h(
        'button',
        { class: 'word-main', type: 'button', title: 'Show where it is used', onclick: () => jump(word) },
        h('span', { class: 'word-head' }, h('strong', null, entry.word), entry.ipa ? h('span', { class: 'word-ipa' }, entry.ipa) : null, entry.type ? h('span', { class: 'word-type' }, entry.type) : null),
        h('span', { class: 'word-meaning' }, entry.meaning || 'No meaning saved yet'),
        h('span', { class: 'word-count' }, word.count === 1 ? 'Used once' : `Used ${word.count} times`)
      ),
      h('div', { class: 'page-chips', 'aria-label': 'Pages' }, pages)
    );
  }

  function render() {
    const total = pageTexts.length;
    if (!total) return root.replaceChildren();
    if (!store.configured) {
      root.replaceChildren(h('p', { class: 'panel-note' }, 'Connect your vocabulary sheet in the LingoLens popup, and the words you saved will be listed here when they appear in this PDF.'));
      return;
    }

    const learning = words.filter((w) => w.entry.status !== 'known');
    const known = words.filter((w) => w.entry.status === 'known');
    const children = [];
    const reading = read < total;

    if (words.length) {
      const toReview = reviewable();
      children.push(
        h('div', { class: 'panel-summary' },
          h('p', null, `${words.length} of your words ${words.length === 1 ? 'appears' : 'appear'} in this PDF${reading ? ' so far' : ''}.`),
          toReview.length
            ? h('button', { class: 'btn primary small block', type: 'button', onclick: () => onReview(toReview) }, `Review ${toReview.length} ${toReview.length === 1 ? 'word' : 'words'} from this PDF`)
            : h('p', { class: 'panel-note' }, 'None of them is due for review today.')
        )
      );
    } else if (!reading) {
      children.push(h('p', { class: 'panel-note' }, 'None of your saved words appear in this PDF yet. Double-click a word on the page to save it.'));
    }
    if (reading) children.push(h('p', { class: 'panel-note scanning' }, `Looking for your words, page ${read} of ${total}`));

    if (learning.length) {
      children.push(h('h3', { class: 'panel-heading' }, `Learning (${learning.length})`), h('ul', { class: 'word-list' }, learning.map(row)));
    }
    if (known.length) {
      children.push(
        h('details', { class: 'known-group' },
          h('summary', { class: 'panel-heading' }, `Known (${known.length})`),
          h('ul', { class: 'word-list' }, known.map(row))
        )
      );
    }

    const from = suggestFrom(store.settings.levelMarks);
    const lines = pageTexts.map((text, i) => ({ text: text || '', at: i + 1 }));
    learnList.setWords(
      wordsToLearn(lines, { from, isSaved: (word) => !!(store.find(word) || store.baseOf(word)), exampleOf: (text, start, end) => extractSentence(text, start, end) }),
      { from, reading, empty: `There are no words at ${from} or harder in this PDF that you have not saved yet.` }
    );
    children.push(h('h3', { class: 'panel-heading learn-heading' }, 'Words worth learning'), learnList.el);
    // Keep the known group open or closed across updates.
    const wasOpen = root.querySelector('.known-group')?.open;
    root.replaceChildren(...children);
    if (wasOpen) root.querySelector('.known-group').open = true;
  }

  // The saved words changed: find them again in the pages already read.
  store.onChange(() => {
    if (!pageTexts.length) return;
    pageKeys = pageTexts.map((text) => termsOnPage(text, store.phraseIndex));
    update();
  });

  return { setDocument, clear };
}
