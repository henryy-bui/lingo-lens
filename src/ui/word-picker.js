/*
 * Picking words from a text on a LingoLens page (the Text reader and the book reader): a double click
 * on a word opens the save form, and a selection shows the round save button. A word comes with its
 * sentence. A longer selection, also over several paragraphs, is a passage to translate.
 *
 *   root: the element that holds the text. bubble: the round button. form: the save form (save-form.js).
 *   ignore: a selector for the page's own controls. skip(element): leaves an element out of the text.
 *   tidy(text): a last change to each piece of text that is taken.
 *   source(example): what is saved as the source. about(range): the title and heading for the AI translation.
 */
import { capPassage, cleanPdfText, contextOf, extractSentence, isPassage, tidyTerm, BLOCK_BREAK } from '../shared/text-tools.js';
import { icon } from './dom.js';
import { textWithOffsets } from './dom-text.js';

const MIN_TOP = 64; // below the bar at the top of the page

export function createWordPicker({ root, bubble, form, ignore, skip = null, tidy = (text) => text, source, about }) {
  let anchor = null;
  let picked = null;

  bubble.append(icon(globalThis.LV.SAVE_ICON, 20));
  const hide = () => (bubble.hidden = true);

  /** The word or passage in a range: { term, example, context, rect, lines }, or null. */
  function read(range) {
    if (!root.contains(range.startContainer)) return null;
    const { text, offsetOf } = textWithOffsets(root, { skip });
    let start = offsetOf(range.startContainer, range.startOffset);
    let end = root.contains(range.endContainer) ? offsetOf(range.endContainer, range.endOffset) : text.length;
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    const selected = tidy(cleanPdfText(text.slice(start, end)));
    const term = tidyTerm(selected);
    if (!term) return null;
    const passage = isPassage(selected) || text.slice(start, end).includes(BLOCK_BREAK);
    const { before, after } = contextOf(text, start, end);
    const lines = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    return {
      term: passage ? '' : term,
      example: passage ? capPassage(selected) : tidy(extractSentence(text, start, end)),
      context: { ...about(range), before: tidy(before), after: tidy(after) },
      rect: range.getBoundingClientRect(),
      lines,
    };
  }

  function place() {
    const card = form.el;
    const { left, top } = globalThis.LV.placeCard({ anchor, card: { width: card.offsetWidth, height: card.offsetHeight }, width: innerWidth, height: innerHeight, minTop: MIN_TOP, gap: 10 });
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  function open(item) {
    hide();
    window.getSelection()?.removeAllRanges();
    anchor = item.rect;
    form.open({ term: item.term, example: item.example, context: item.context, source: source(item.example) });
    place();
  }

  /** Opens a saved word where it stands in the text, to see its meaning or mark it as known. */
  function openWord(word, range) {
    const item = read(range);
    if (item) open({ ...item, term: word });
  }

  // The form grows after it opens (dictionary results), so it is placed again to stay on screen.
  new ResizeObserver(() => form.isOpen() && anchor && place()).observe(form.el);
  window.addEventListener('resize', () => form.isOpen() && anchor && place());

  document.addEventListener('mouseup', (event) => {
    if (event.button !== 0 || event.target.closest?.(ignore)) return;
    const point = { x: event.clientX, y: event.clientY };
    const double = event.detail === 2;
    setTimeout(() => {
      const selection = window.getSelection();
      picked = selection && !selection.isCollapsed && selection.rangeCount ? read(selection.getRangeAt(0)) : null;
      if (!picked) return hide();
      if (double && picked.term && !picked.term.includes(' ')) return open(picked);
      const label = picked.term ? 'Save to my words' : 'Translate this text, or pick a word from it';
      bubble.title = label;
      bubble.setAttribute('aria-label', label);
      const spot = globalThis.LV.placeSaveButton({ lines: picked.lines.length ? picked.lines : [picked.rect], point, width: innerWidth, height: innerHeight, minTop: MIN_TOP });
      bubble.style.left = `${spot.left}px`;
      bubble.style.top = `${spot.top}px`;
      bubble.hidden = false;
    });
  });
  bubble.addEventListener('mousedown', (event) => event.preventDefault()); // keeps the selection
  bubble.addEventListener('click', () => picked && open(picked));
  window.addEventListener('scroll', hide, { passive: true });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (form.isOpen() && !event.defaultPrevented) form.handleKey(event);
    hide();
  });

  return {
    openWord,
    hide,
    /** Opens the form for the selected text, as the round button does. False when nothing is selected. */
    openSelection() {
      const selection = window.getSelection();
      const item = selection && !selection.isCollapsed && selection.rangeCount ? read(selection.getRangeAt(0)) : null;
      if (item) open(item);
      return !!item;
    },
  };
}
