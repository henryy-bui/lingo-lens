/*
 * One page of a book as clean elements for the reader: headings, pictures, tables, lists, program
 * code, quotes and links, as the book has them.
 *
 * A book is a file from anywhere, so its markup is never put on the page as it is. It is parsed in
 * a document of its own, where no script runs and nothing loads, and then built again from the elements
 * and attributes named below. Everything else is left out, or replaced by its text.
 */
import { decodeEntities, resolvePath } from '../shared/epub.js';
import { h } from '../ui/dom.js';
import { PREFIX } from './book-style.js';

const XHTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';
const MATHML = 'http://www.w3.org/1998/Math/MathML';
const XLINK = 'http://www.w3.org/1999/xlink';
const EPUB = 'http://www.idpf.org/2007/ops';

const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'caption', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'li', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul']);
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'del', 'dfn', 'em', 'hr', 'i', 'ins', 'kbd', 'mark', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr']);
/* Elements that are shown as another one. */
const AS = { acronym: 'abbr', big: 'span', center: 'div', details: 'div', dir: 'ul', font: 'span', main: 'div', nav: 'div', strike: 's', tt: 'code' };
/* Left out with everything in them. The text of any other unknown element stays. */
const DROP = new Set(['audio', 'base', 'button', 'canvas', 'dialog', 'embed', 'form', 'frame', 'frameset', 'head', 'iframe', 'input', 'link', 'map', 'meta', 'noscript', 'object', 'option', 'param', 'script', 'select', 'source', 'style', 'template', 'textarea', 'title', 'track', 'video']);
const MATH = new Set(['math', 'maction', 'menclose', 'merror', 'mfrac', 'mi', 'mmultiscripts', 'mn', 'mo', 'mover', 'mpadded', 'mphantom', 'mprescripts', 'mroot', 'mrow', 'ms', 'mspace', 'msqrt', 'mstyle', 'msub', 'msubsup', 'msup', 'mtable', 'mtd', 'mtext', 'mtr', 'munder', 'munderover', 'none', 'semantics']);
const MATH_ATTRIBUTES = ['display', 'mathvariant', 'stretchy', 'fence', 'separator', 'accent', 'accentunder', 'linethickness', 'columnalign', 'rowspan', 'columnspan', 'width', 'lspace', 'rspace'];
const NUMBERS = { td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], ol: ['start'], li: ['value'] };
const VOID = 'area|br|col|hr|img|input|link|meta|source|wbr';

/** The markup of a page as a document. Pages that are not correct XHTML, which are common, are read as HTML. */
export function parsePage(markup) {
  // XML knows only five names of characters, and books use many more.
  const text = String(markup ?? '').replace(/&(?!(?:amp|lt|gt|quot|apos);)[a-z][a-z0-9]*;/gi, (name) => decodeEntities(name));
  const strict = new DOMParser().parseFromString(text, 'application/xhtml+xml');
  if (!strict.querySelector('parsererror') && strict.documentElement.namespaceURI === XHTML) return strict;
  // HTML does not know <a id="x"/> and would put the rest of the page inside it.
  return new DOMParser().parseFromString(text.replace(/^\s*<\?xml[^>]*>/, '').replace(new RegExp(`<(?!(?:${VOID})\\b)([a-z][\\w:-]*)((?:\\s[^<>]*?)?)\\/>`, 'gi'), '<$1$2></$1>'), 'text/html');
}

/** The style sheets a page asks for: { paths, texts } for files in the book and styles in the page itself. */
export function stylesOf(page, path) {
  const links = [...page.querySelectorAll('link[rel~="stylesheet"][href]')].map((link) => resolvePath(path, link.getAttribute('href')));
  return { paths: links, texts: [...page.querySelectorAll('style')].map((style) => style.textContent) };
}

/* A small raised number or sign that leads to a note, such as 1, [7] or *. */
const NOTE_MARK = /^\s*[[(]?\s*(?:\d{1,4}|[ivx]{1,5}|[a-z]|[*†‡§]{1,3})\s*[\])]?\s*$/i;

/** True for a link that leads to a note: named so by the book, raised above the line, or a number in brackets. */
function leadsToNote(source, text) {
  const kind = `${source.getAttributeNS(EPUB, 'type') || source.getAttribute('epub:type') || ''} ${source.getAttribute('role') || ''}`;
  if (/\bnoteref\b|\bdoc-noteref\b|\bbiblioref\b/.test(kind)) return true;
  if (/backlink/.test(kind) || !NOTE_MARK.test(text)) return false;
  if (/^\s*\[/.test(text) || source.closest('sup') || source.querySelector('sup')) return true;
  const before = source.previousSibling?.textContent || '';
  if (/\[\s*$/.test(before)) return true;
  // The later numbers in [4, 5]: only a comma or a dash stands between them and the note before.
  const other = source.previousElementSibling;
  return other?.localName === 'a' && /^[\s,;\u2013-]+$/.test(before) && leadsToNote(other, other.textContent);
}

/** A sentence without the brackets that are left when the numbers of its notes are taken out, as in "a claim [, ]." */
export const withoutNoteBrackets = (text) => text.replace(/\s*\[[\s,;\u2013-]*\]/g, '');

/**
 * Builds a page of a book: { root, anchors, blocks, pictures }.
 *   anchors   a Map from each id in the page to its element, for links and the table of contents
 *   blocks    the pieces of text in reading order, each { el, nodes, starts, text }. They are what places,
 *             marks and lists of words refer to
 *   pictures  [{ img, path, svg }], loaded later by the reader
 * Links inside the book carry data-path and data-id, and lead nowhere by themselves.
 */
export function buildChapter(page, path) {
  const anchors = new Map();
  const pictures = [];
  const root = h('div', { class: 'book-page' });
  const body = page.body || page.querySelector('body') || page.documentElement;

  function picture(source, href, label) {
    if (/^data:image\/(png|jpe?g|gif|webp);/i.test(href)) return h('img', { src: href, alt: label });
    if (!href || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) return null; // only pictures in the book, never from the internet
    const img = h('img', { alt: label, class: 'waiting' });
    const size = (name) => Number.parseInt(source.getAttribute(name), 10);
    // The size the book gives keeps the place of the picture until it is loaded.
    if (size('width') > 0 && size('height') > 0 && !/%/.test(source.getAttribute('width') + source.getAttribute('height'))) {
      img.width = size('width');
      img.height = size('height');
    }
    pictures.push({ img, path: resolvePath(path, href) });
    return img;
  }

  function drawing(source) {
    const label = source.getAttribute('aria-label') || source.querySelector('title')?.textContent || '';
    // A cover is often one picture inside a drawing. As a plain picture it keeps its own shape.
    const inside = source.querySelectorAll('image');
    if (inside.length === 1 && !source.querySelector('path, text, rect, circle, polygon, line')) return picture(inside[0], inside[0].getAttributeNS(XLINK, 'href') || inside[0].getAttribute('xlink:href') || inside[0].getAttribute('href') || '', label);
    // Any other drawing is shown as a picture too, where a browser runs no script and loads nothing.
    const copy = source.cloneNode(true);
    if (!copy.getAttribute('xmlns')) copy.setAttribute('xmlns', SVG);
    const img = h('img', { alt: label, class: 'waiting' });
    pictures.push({ img, svg: new XMLSerializer().serializeToString(copy) });
    return img;
  }

  function attributes(source, el, name) {
    const classes = [...source.classList].map((c) => PREFIX + c);
    if (classes.length) el.className = classes.join(' ');
    const lang = source.getAttribute('lang') || source.getAttribute('xml:lang');
    if (lang) el.lang = lang;
    const dir = source.getAttribute('dir');
    if (dir === 'rtl' || dir === 'ltr') el.dir = dir;
    for (const key of NUMBERS[name] || []) {
      const n = Number.parseInt(source.getAttribute(key), 10);
      if (Number.isFinite(n) && Math.abs(n) < 10_000) el.setAttribute(key, n);
    }
    if (name === 'ol' && /^[1aAiI]$/.test(source.getAttribute('type') || '')) el.setAttribute('type', source.getAttribute('type'));
    if (name === 'ol' && source.hasAttribute('reversed')) el.setAttribute('reversed', '');
    if (name === 'abbr' && source.title) el.title = source.title;
  }

  function link(source) {
    const href = (source.getAttribute('href') || '').trim();
    if (/^https?:\/\//i.test(href)) return h('a', { href, target: '_blank', rel: 'noopener noreferrer', title: href });
    if (!href || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) return h('span');
    let id = href.split('#')[1] || '';
    try {
      id = decodeURIComponent(id);
    } catch {
      /* keep the name as it is written */
    }
    const note = leadsToNote(source, source.textContent);
    return h('a', { href: '#', 'data-path': href.startsWith('#') ? path : resolvePath(path, href), 'data-id': id, 'data-note': note ? 'true' : null });
  }

  function copy(source, parent) {
    for (const node of source.childNodes) {
      if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
        parent.append(document.createTextNode(node.data));
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const name = node.localName.toLowerCase();
      let el = null;
      let target = parent;
      if (node.namespaceURI === MATHML) {
        if (!MATH.has(name)) continue;
        el = document.createElementNS(MATHML, name);
        for (const key of MATH_ATTRIBUTES) if (node.hasAttribute(key)) el.setAttribute(key, node.getAttribute(key));
      } else if (name === 'svg') {
        el = drawing(node);
        if (el) parent.append(el);
        continue;
      } else if (DROP.has(name)) continue;
      else if (name === 'img' || name === 'image') el = picture(node, (node.getAttribute('src') || node.getAttribute('href') || '').trim(), node.getAttribute('alt') || '');
      else if (name === 'a') el = link(node);
      else {
        const shown = AS[name] || name;
        if (BLOCKS.has(shown) || INLINE.has(shown)) el = document.createElement(shown);
      }
      if (el) {
        if (node.namespaceURI !== MATHML) attributes(node, el, name);
        // A wide table scrolls by itself, so the text around it keeps its width.
        parent.append(name === 'table' ? h('div', { class: 'wide' }, el) : el);
        target = el;
      }
      const id = node.id || (name === 'a' && node.getAttribute('name'));
      if (id && !anchors.has(id)) anchors.set(id, el || parent);
      copy(node, target);
    }
  }
  copy(body, root);
  return { root, anchors, pictures, blocks: blocksOf(root) };
}

/** The text of a page in pieces, one for each paragraph, heading, list item or table cell. Numbers of notes are no part of it. */
function blocksOf(root) {
  const blocks = new Map();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => (node.nodeType === Node.ELEMENT_NODE && (node.dataset?.note || node.namespaceURI === MATHML) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let last = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.localName === 'br' && last) last.text += ' ';
      continue;
    }
    let el = node.parentElement;
    while (el !== root && !BLOCKS.has(el.localName)) el = el.parentElement;
    if (!node.data.trim() && !blocks.has(el)) continue;
    if (!blocks.has(el)) blocks.set(el, { el, nodes: [], starts: [], text: '' });
    last = blocks.get(el);
    last.nodes.push(node);
    last.starts.push(last.text.length);
    last.text += node.data;
  }
  return [...blocks.values()];
}

/** A range over the characters `start` to `end` of a block. */
export function rangeIn(block, start, end) {
  const { nodes, starts } = block;
  const at = (offset, before) => {
    let i = 0;
    while (i + 1 < starts.length && (before ? starts[i + 1] < offset : starts[i + 1] <= offset)) i++;
    return [nodes[i], Math.min(offset - starts[i], nodes[i].length)];
  };
  const range = document.createRange();
  range.setStart(...at(start, false));
  range.setEnd(...at(end, true));
  return range;
}
