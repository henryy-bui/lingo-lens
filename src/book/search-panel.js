/*
 * Searching in a book: a box for the words and the list of places, under the chapter and the section
 * they stand in. The pages are read one after another, and the places appear while that goes on.
 *
 *   el: where the panel goes. parts(): how many parts the book has.
 *   linesOf(part): the text of a part, as [{ text, at: { part, block }, section }].
 *   chapterName(part): the chapter of a part. onGo(place): goes to { at, start, end }.
 *   onChange(): the words to find have changed, so that the page can mark them.
 */
import { around, findAll, findPattern, MIN_QUERY } from '../shared/find-text.js';
import { h } from '../ui/dom.js';
import { withoutNoteBrackets } from './chapter.js';

const MOST_SHOWN = 300; // places in the list. All of them are counted
const PAUSE_MS = 200; // after the last key
const STEP_MS = 12;

export function createSearch({ el, parts, linesOf, chapterName, onGo, onChange }) {
  const box = h('input', { class: 'find-box', type: 'search', placeholder: 'Find in this book', 'aria-label': 'Find in this book', autocomplete: 'off', spellcheck: 'false' });
  const status = h('p', { class: 'find-status', role: 'status' }, 'Type a word or a phrase. Enter goes to the next place, and Shift with Enter to the one before.');
  const list = h('ol', { class: 'find-list' });
  el.append(h('div', { class: 'find-top' }, box, status), list);

  let run = 0;
  let timer = 0;
  let asked = '';
  let pattern = null;
  let places = []; // the places in the list: { at, start, end, button }
  let current = -1;

  const isEmpty = () => box.value.trim().length < MIN_QUERY;

  /** Adds the places of one line to the list, with a new heading when the chapter or the section changes. */
  function add(line, found, last) {
    const chapter = chapterName(line.at.part);
    const section = line.section || chapter;
    if (chapter !== last.chapter) list.append(h('li', { class: 'find-chapter' }, chapter || 'Before the first chapter'));
    if (section !== chapter && (section !== last.section || chapter !== last.chapter)) list.append(h('li', { class: 'find-section' }, section));
    Object.assign(last, { chapter, section });
    for (const { start, end } of found) {
      if (places.length >= MOST_SHOWN) return;
      const index = places.length;
      const { before, found: words, after } = around(line.text, start, end);
      const button = h('button', { class: 'find-go', type: 'button', onclick: () => show(index) }, withoutNoteBrackets(before), h('mark', null, words), withoutNoteBrackets(after));
      places.push({ at: line.at, start, end, button });
      list.append(h('li', null, button));
    }
  }

  async function search(anywhere = false) {
    const mine = ++run;
    pattern = findPattern(box.value, { anywhere });
    places = [];
    current = -1;
    list.replaceChildren();
    onChange();
    if (!pattern) {
      status.textContent = box.value.trim() ? `Type at least ${MIN_QUERY} letters.` : 'Type a word or a phrase to find it.';
      return;
    }
    let total = 0;
    let started = performance.now();
    const last = {};
    for (let part = 0; part < parts(); part++) {
      if (performance.now() - started > STEP_MS) {
        status.textContent = `Searching, ${Math.round((part / parts()) * 100)}% of the book`;
        await new Promise((resolve) => setTimeout(resolve)); // the page stays quick
        started = performance.now();
      }
      const lines = await linesOf(part).catch(() => []);
      if (mine !== run) return;
      for (const line of lines) {
        const found = findAll(line.text, pattern);
        if (found.length && places.length < MOST_SHOWN) add(line, found, last);
        total += found.length;
      }
    }
    if (!total && !anywhere) return search(true);
    const shown = total > places.length ? `, and the first ${places.length} are listed` : '';
    if (!total) status.textContent = `\u201c${box.value.trim()}\u201d is not in this book.`;
    else status.textContent = `Found ${total === 1 ? 'in 1 place' : `in ${total.toLocaleString('en')} places`}${anywhere ? ' inside other words' : ''}${shown}.`;
  }

  function show(index) {
    places[current]?.button.removeAttribute('aria-current');
    current = index;
    const place = places[current];
    place.button.setAttribute('aria-current', 'true');
    place.button.scrollIntoView({ block: 'nearest' });
    onGo(place);
  }

  box.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      asked = box.value.trim();
      search();
    }, PAUSE_MS);
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && box.value) {
      event.preventDefault(); // the first Escape clears the box
      clearTimeout(timer);
      box.value = asked = '';
      search();
    }
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (box.value.trim() !== asked) {
      clearTimeout(timer);
      asked = box.value.trim();
      search();
    } else if (places.length) show((current + (event.shiftKey ? -1 : 1) + places.length) % places.length);
  });

  return {
    focus() {
      box.focus();
      box.select();
    },
    /** What to mark in the text, or null. */
    pattern: () => (isEmpty() ? null : pattern),
  };
}
