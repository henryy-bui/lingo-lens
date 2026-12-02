/*
 * The "Contents" panel of the reader: the PDF's own table of contents (its outline), when it has one.
 */
import { h } from '../ui/dom.js';

/** Fills root with the outline. Returns false when the PDF has no outline. */
export async function renderOutline(root, pdf, { onDestination, onLink }) {
  root.replaceChildren();
  const outline = await pdf.getOutline().catch(() => null);
  if (!outline?.length) return false;

  const list = (items, depth) =>
    h(
      'ul',
      { class: 'outline-list' },
      items.map((item) => {
        const style = [item.bold ? 'font-weight: 600' : '', item.italic ? 'font-style: italic' : ''].filter(Boolean).join('; ');
        const link = h(
          'button',
          {
            class: 'outline-link',
            type: 'button',
            style: style || null,
            title: item.title,
            onclick: () => (item.dest ? onDestination(item.dest) : item.url ? onLink(item.url) : null),
          },
          item.title || 'Untitled'
        );
        if (!item.items?.length) return h('li', null, link);
        // Top level sections start open, deeper ones closed, as in most PDF readers.
        return h('li', null, h('details', { open: depth === 0 && items.length < 20 }, h('summary', null, link), list(item.items, depth + 1)));
      })
    );

  root.append(list(outline, 0));
  return true;
}
