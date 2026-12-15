/*
 * The bookmarks of one book: the button in the bar, the list in the sidebar and the line next to each
 * paragraph with a bookmark. They are kept on this computer (see books.js).
 *
 * A bookmark is { part, block, at, gap, section, text, progress, made }. The first four are a place as in
 * book.js, section and text say where it is and how the paragraph starts, and made is the date.
 */
import { h, icon, ICONS } from '../ui/dom.js';
import { bookmarksKey, listBookmarks, saveBookmarks } from './books.js';

const MOST_BOOKMARKS = 200;
const RIBBON = 'M7 4h10v16l-5-4-5 4z';

/**
 * here(): the bookmark for the place on screen. onScreen(): the numbers of the first and the last block
 * on screen, with their part. blockOf(bookmark): its element when its part is on screen, or undefined.
 */
export function createBookmarks({ id, button, el, here, onScreen, blockOf, onGo, onFull }) {
  let list = [];
  const ribbon = icon(RIBBON, 19);
  button.append(ribbon);

  const byPlace = (a, b) => a.part - b.part || a.block - b.block || a.at - b.at;
  const isSame = (a, b) => a.part === b.part && a.block === b.block;

  function seen() {
    const { part, first, last } = onScreen();
    return list.filter((one) => one.part === part && one.block >= first && one.block <= last);
  }

  async function change(edit) {
    list = edit(await listBookmarks(id)).sort(byPlace); // another tab can have added one
    render();
    await saveBookmarks(id, list);
  }
  const remove = (gone) => change((all) => all.filter((one) => !gone.some((other) => isSame(one, other))));

  function update() {
    const on = seen().length > 0;
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Remove the bookmark on this page' : 'Bookmark this place';
    button.setAttribute('aria-label', button.title);
  }

  function markBlocks() {
    for (const old of document.querySelectorAll('.book-text .bookmarked')) old.classList.remove('bookmarked');
    for (const one of list) blockOf(one)?.classList.add('bookmarked');
    update();
  }

  function row(one) {
    const date = new Date(one.made);
    const where = [`${Math.round((one.progress || 0) * 100)}%`, Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(', ');
    return h(
      'li',
      { class: 'mark-row' },
      h('button', { class: 'mark-go', type: 'button', onclick: () => onGo(one) }, h('strong', null, one.section), one.text ? h('span', null, one.text) : null, h('small', null, where)),
      h('button', { class: 'mark-remove', type: 'button', title: 'Remove this bookmark', 'aria-label': `Remove the bookmark in ${one.section}`, onclick: () => remove([one]) }, icon(ICONS.close, 15))
    );
  }

  function render() {
    el.replaceChildren(list.length ? h('ol', { class: 'mark-list' }, list.map(row)) : h('p', { class: 'mark-empty' }, 'There are no bookmarks in this book yet. Choose the bookmark button at the top to keep the place you are reading.'));
    markBlocks();
  }

  button.addEventListener('click', () => {
    const old = seen();
    if (old.length) return remove(old.slice(0, 1));
    if (list.length >= MOST_BOOKMARKS) return onFull(`A book can have up to ${MOST_BOOKMARKS} bookmarks. Please remove one first.`);
    const one = { ...here(), made: new Date().toISOString() };
    change((all) => [...all.filter((other) => !isSame(one, other)), one]);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[bookmarksKey(id)]) return;
    list = changes[bookmarksKey(id)].newValue || [];
    render();
  });

  return {
    async load() {
      list = await listBookmarks(id);
      render();
    },
    /** Another part is on screen. */
    show: markBlocks,
    /** The page was scrolled. */
    update,
  };
}
