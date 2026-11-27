/*
 * Turns part of a web page (or a PDF.js text layer) into plain text with character offsets,
 * so a DOM selection can be mapped to a position in the text and its sentence found.
 */
import { BLOCK_BREAK } from '../shared/text-tools.js';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'SVG', 'CANVAS', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'VOCABTUBE-ROOT']);
const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'CAPTION', 'DD', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE',
  'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION',
  'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
]);
const BLOCK_DISPLAYS = new Set(['block', 'list-item', 'table-cell', 'table', 'flex', 'grid', 'flow-root']);

/**
 * Returns { text, offsetOf } for everything inside root. Line breaks become "\n" and the edges
 * between block elements become a block break, which sentence detection never crosses.
 * Pass { blockBreaks: false } for PDF.js text layers, whose elements are layout only, not paragraphs.
 */
export function textWithOffsets(root, { blockBreaks = true } = {}) {
  const parts = [];
  const starts = new Map();
  let offset = 0;
  const push = (value) => {
    parts.push(value);
    offset += value.length;
  };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) =>
      node.nodeType === Node.ELEMENT_NODE && SKIP_TAGS.has(node.nodeName.toUpperCase()) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      starts.set(node, offset);
      push(node.data);
    } else if (node.nodeName === 'BR') {
      push('\n');
    } else if (blockBreaks && BLOCK_TAGS.has(node.nodeName)) {
      push(BLOCK_BREAK);
    }
  }

  const text = parts.join('');
  const offsetOf = (container, containerOffset) => {
    if (container.nodeType === Node.TEXT_NODE && starts.has(container)) return starts.get(container) + containerOffset;
    const point = document.createRange();
    point.setStart(container, Math.min(containerOffset, container.nodeType === Node.TEXT_NODE ? container.length : container.childNodes.length));
    for (const [node, start] of starts) if (point.comparePoint(node, 0) >= 0) return start;
    return text.length;
  };
  return { text, offsetOf };
}

/** The nearest block element (paragraph, list item, table cell, and so on) that contains the whole range. */
export function blockAround(range) {
  let el = range.commonAncestorContainer;
  if (el.nodeType !== Node.ELEMENT_NODE) el = el.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    if (BLOCK_TAGS.has(el.nodeName) || BLOCK_DISPLAYS.has(getComputedStyle(el).display)) return el;
    el = el.parentElement;
  }
  return document.body || document.documentElement;
}
