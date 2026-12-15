/*
 * Turns part of a web page (or a PDF.js text layer) into plain text with character offsets,
 * so a DOM selection can be mapped to a position in the text and its sentence found.
 */
import { BLOCK_BREAK, CONTEXT_CHARS, contextOf, layoutSeparators } from '../shared/text-tools.js';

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
 * Pass { blockBreaks: false, layout: true } for PDF.js text layers: their elements are layout only,
 * so paragraph edges are worked out from where each line sits on the page instead. skip(element)
 * leaves an element and everything in it out.
 */
export function textWithOffsets(root, { blockBreaks = true, layout = false, skip = null } = {}) {
  const parts = [];
  const starts = new Map();
  let offset = 0;
  const push = (value) => {
    parts.push(value);
    offset += value.length;
  };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) =>
      node.nodeType === Node.ELEMENT_NODE && (SKIP_TAGS.has(node.nodeName.toUpperCase()) || skip?.(node)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const before = layout ? layoutBreaksFor(root) : new Map();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (before.has(node)) push(before.get(node));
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

/** For each text node in a PDF.js text layer, the separator to put before it (see layoutSeparators). */
function layoutBreaksFor(root) {
  const runs = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.data.trim()) continue;
    const box = node.parentElement?.getBoundingClientRect();
    if (!box || box.height <= 0) continue;
    runs.push({ node, text: node.data, left: box.left, top: box.top, right: box.right, bottom: box.bottom });
  }
  const separators = layoutSeparators(runs);
  return new Map(runs.map((run, i) => [run.node, separators[i]]).filter(([, sep]) => sep));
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

/* Parts of a page that say nothing about what the learner reads, such as menus. */
const ASIDE = 'nav, aside, footer, menu, button, form, [role="navigation"], [role="complementary"], [role="banner"], [role="menu"], [aria-hidden="true"]';
const CONTENT = 'article, main, [role="main"], [role="article"]';

/** The heading the selection stands under: the last one before it, outside menus and the like. */
function headingBefore(range) {
  let found = '';
  for (const heading of document.querySelectorAll('h1, h2, h3')) {
    if (range.comparePoint(heading, 0) >= 0) break;
    const aside = heading.closest(ASIDE);
    if (!aside || range.intersectsNode(aside)) found = heading.textContent;
  }
  return found.replace(/\s+/g, ' ').trim();
}

/**
 * What surrounds a selection on a web page: { title, heading, before, after }. Short paragraphs take in
 * their neighbours, up to the article they belong to, and menus are left out.
 */
export function textAround(range) {
  let root = blockAround(range);
  const enough = range.toString().length + CONTEXT_CHARS * 2;
  while (root !== document.body && root.parentElement && !root.matches(CONTENT) && root.textContent.length < enough) root = root.parentElement;
  const { text, offsetOf } = textWithOffsets(root, { skip: (el) => el.matches(ASIDE) && !range.intersectsNode(el) });
  const around = contextOf(text, offsetOf(range.startContainer, range.startOffset), offsetOf(range.endContainer, range.endOffset));
  return { title: document.title, heading: headingBefore(range), ...around };
}
