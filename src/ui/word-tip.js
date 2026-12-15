/*
 * The small box that explains a marked word when the mouse is on it: the meaning of a saved word, or
 * the level of a harder one. Shared by the PDF reader and the book reader, which draw their marks with
 * the CSS Custom Highlight API, so there is no element under the mouse to ask.
 *
 *   tip: the element of the box. area: where the text is. store: the vocabulary store.
 *   savedAt(node, offset), levelAt(node, offset): the mark at a place in the text, as { range, key } or
 *   { range, level }, or null. isFormOpen: true while the save form is open, when no box is shown.
 */
import { h } from './dom.js';

export function createWordTip({ tip, area, store, savedAt, levelAt, isFormOpen }) {
  let frame = 0;
  let lastMouse = null;

  function hide() {
    tip.hidden = true;
  }

  function metaOf(entry) {
    const parts = [];
    if (entry.examples) parts.push(`${entry.examples} example${entry.examples === 1 ? '' : 's'} saved`);
    if (entry.status === 'known') parts.push('marked as known');
    return parts.join(', ');
  }

  /** What find says about the text under the mouse, and the line box the mouse is on: { hit, rect }, or null. */
  function under(event, find) {
    const caret = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = caret?.startContainer;
    const hit = node?.nodeType === Node.TEXT_NODE ? find(node, caret.startOffset) : null;
    if (!hit) return null;
    const rect = [...hit.range.getClientRects()].find((r) => event.clientX >= r.left - 2 && event.clientX <= r.right + 2 && event.clientY >= r.top - 2 && event.clientY <= r.bottom + 2);
    return rect ? { hit, rect } : null;
  }

  /**
   * Puts the box above the word, centred on it. Near the top of the window there is no room
   * above, so it goes below the word, and near a side it moves in to stay on screen.
   */
  function place(rect) {
    tip.style.left = '0px'; // measured at its natural width, before the edge of the window squeezes it
    tip.hidden = false;
    const { offsetWidth: width, offsetHeight: height } = tip;
    const middle = rect.left + rect.width / 2;
    const half = width / 2 + 6;
    tip.style.left = `${Math.max(half, Math.min(middle, document.documentElement.clientWidth - half))}px`;
    // The box is drawn upwards from "top" (translate -100%).
    tip.style.top = `${rect.top - 8 - height >= 4 ? rect.top - 8 : rect.bottom + 8 + height}px`;
  }

  function show(rect, ...children) {
    tip.replaceChildren(...children);
    place(rect);
  }

  function update(event) {
    if (event.buttons || isFormOpen()) return hide();
    const saved = under(event, savedAt);
    const entry = saved && store.byKey.get(saved.hit.key);
    if (entry) {
      return show(
        saved.rect,
        h('div', { class: 'tip-head' },
          h('strong', null, entry.word),
          entry.ipa ? h('span', { class: 'tip-ipa' }, entry.ipa) : null,
          entry.type ? h('span', { class: 'tip-type' }, entry.type) : null
        ),
        h('div', null, entry.meaning || 'No meaning saved yet'),
        metaOf(entry) ? h('div', { class: 'tip-meta' }, metaOf(entry)) : null
      );
    }
    const level = under(event, levelAt);
    if (level) {
      return show(
        level.rect,
        h('div', { class: 'tip-head' }, h('strong', null, level.hit.range.toString()), h('span', { class: 'tip-type' }, globalThis.LVLevels.describeLevel(level.hit.level))),
        h('div', { class: 'tip-meta' }, 'Double-click to save it')
      );
    }
    hide();
  }

  area.addEventListener('mousemove', (event) => {
    lastMouse = event;
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        update(lastMouse);
      });
    }
  });
  area.addEventListener('mouseleave', hide);

  return { hide, savedUnder: (event) => under(event, savedAt)?.hit || null };
}
