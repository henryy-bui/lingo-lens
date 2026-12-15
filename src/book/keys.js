/*
 * The keyboard shortcuts of the book reader, and the window that lists them. The arrows and Ctrl+F do
 * the same as in the PDF reader, and + and - the same as on YouTube.
 *
 * actions: a function for each name below. busy(): true while the keys belong to something else, such as
 * the save form. A shortcut never works while the learner is typing.
 */
import { h } from '../ui/dom.js';

const KEYS = [
  { keys: ['ArrowRight'], show: ['→'], action: 'next', does: 'Go to the next part of the book' },
  { keys: ['ArrowLeft'], show: ['←'], action: 'previous', does: 'Go to the previous part of the book' },
  { keys: ['s'], show: ['S'], action: 'save', does: 'Save or translate the selected text' },
  { keys: ['b'], show: ['B'], action: 'bookmark', does: 'Bookmark this place, or remove its bookmark' },
  { keys: ['/'], show: ['/', 'Ctrl F'], action: 'find', does: 'Find in this book' },
  { keys: ['c'], show: ['C'], action: 'contents', does: 'Open or close the contents' },
  { keys: ['w'], show: ['W'], action: 'words', does: 'Open or close the words to learn' },
  { keys: ['+', '='], show: ['+'], action: 'larger', does: 'Larger text' },
  { keys: ['-', '_'], show: ['−'], action: 'smaller', does: 'Smaller text' },
  { keys: ['?'], show: ['?'], action: 'help', does: 'Show this list' },
  { keys: [], show: ['Esc'], does: 'Close what is open' },
];

const isTyping = (el) => !!el?.closest?.('input, textarea, select, [contenteditable]');

export function createKeys({ dialog, actions, busy }) {
  const isMac = /mac/i.test(navigator.userAgentData?.platform || navigator.platform);
  const name = (key) => (isMac ? key.replace('Ctrl', '⌘') : key);
  dialog.append(
    h('h2', { id: 'keys-title' }, 'Keyboard shortcuts'),
    h('dl', null, KEYS.map(({ show, does }) => h('div', null, h('dt', null, show.map((key) => h('kbd', null, name(key)))), h('dd', null, does)))),
    h('form', { method: 'dialog' }, h('button', { class: 'keys-close', type: 'submit' }, 'Close'))
  );
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close()); // outside of the window
  const help = () => dialog.showModal();

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || dialog.open || busy()) return;
    const command = event.ctrlKey || event.metaKey;
    if (command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
      if (isTyping(event.target)) return; // pressed again in the box: Chrome's own search
      event.preventDefault();
      return actions.find();
    }
    if (command || event.altKey || isTyping(event.target)) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    // The arrows move the text inside wide tables and program code, and between choices in a menu.
    if (key.startsWith('Arrow') && (event.shiftKey || event.repeat || event.target.closest?.('pre, .wide, [role="radiogroup"], [role="tablist"]'))) return;
    const found = KEYS.find((one) => one.keys.includes(key));
    if (!found || (event.repeat && !['larger', 'smaller'].includes(found.action))) return;
    event.preventDefault();
    if (found.action === 'help') help();
    else actions[found.action]();
  });
  return { help };
}
