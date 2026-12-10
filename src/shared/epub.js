/*
 * Reads an EPUB book into plain text for the text reader: its title, its author and its chapters,
 * each as a list of paragraphs. An EPUB is a ZIP archive (see zip.js) with a list of chapters
 * (the "spine" of its package file) and one XHTML page for each of them.
 *
 * The pages are read as text with a few careful patterns instead of a full HTML parser, so the
 * same code runs on the page and in Node tests. Pictures, styles and footnote pop ups are left out:
 * the reader shows the words.
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '', hellip: '…', mdash: '\u2014', ndash: '\u2013', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', deg: '°', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', ntilde: 'ñ', middot: '·', bull: '•' };

/** Turns &amp;, &#8217; and &#x2019; into the characters they stand for. Unknown names are kept as they are. */
export function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, name) => {
    if (name[0] !== '#') return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole;
    const code = name[1].toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

const attribute = (tag, name) => {
  const found = String(tag).match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return found ? decodeEntities(found[1] ?? found[2]) : '';
};
const plain = (markup) => decodeEntities(String(markup ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** The path of the package file, from META-INF/container.xml. */
export function parseContainer(xml) {
  const rootfile = String(xml ?? '').match(/<(?:\w+:)?rootfile\b[^>]*>/i);
  return rootfile ? attribute(rootfile[0], 'full-path') : '';
}

/** A link inside the book as a path in the archive: relative to the file it is in, without #part and ../ steps. */
export function resolvePath(base, href) {
  let clean = String(href ?? '').split('#')[0];
  try {
    clean = decodeURIComponent(clean);
  } catch {
    /* keep the path as it is written */
  }
  const parts = clean.startsWith('/') ? [] : String(base ?? '').split('/').slice(0, -1);
  for (const part of clean.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/**
 * The package file: { title, author, chapters, contents }, where chapters are the paths of the pages in
 * reading order and contents are the paths of the book's own tables of contents (EPUB 3 first, then EPUB 2).
 */
export function parseOpf(xml, opfPath = '') {
  const text = String(xml ?? '');
  const field = (name) => plain(text.match(new RegExp(`<dc:${name}\\b[^>]*>([\\s\\S]*?)</dc:${name}>`, 'i'))?.[1] || '');
  const pages = new Map();
  const contents = { nav: '', ncx: '' };
  for (const [tag] of text.matchAll(/<(?:\w+:)?item\b[^>]*>/gi)) {
    const type = attribute(tag, 'media-type').toLowerCase();
    const properties = attribute(tag, 'properties');
    // The contents page of an EPUB 3 book ("nav") repeats the chapter titles and is not for reading.
    const path = resolvePath(opfPath, attribute(tag, 'href'));
    if (/\bnav\b/.test(properties)) contents.nav ||= path;
    else if (type === 'application/x-dtbncx+xml') contents.ncx ||= path;
    else if (type === 'application/xhtml+xml' || type === 'text/html') pages.set(attribute(tag, 'id'), path);
  }
  const chapters = [];
  for (const [tag] of text.matchAll(/<(?:\w+:)?itemref\b[^>]*>/gi)) {
    const path = pages.get(attribute(tag, 'idref'));
    if (path && !chapters.includes(path)) chapters.push(path);
  }
  return { title: field('title'), author: field('creator'), chapters, contents: [contents.nav, contents.ncx].filter(Boolean) };
}

/**
 * The chapter names of a book's table of contents, as a Map from the path of a page to its name.
 * Reads both kinds: the contents page of EPUB 3 (links in a <nav>) and the toc.ncx file of EPUB 2.
 * When several entries lead into one page, the first one names it.
 */
export function parseContents(markup, path = '') {
  const text = String(markup ?? '').replace(/<!--[\s\S]*?-->/g, ' ');
  const names = new Map();
  const add = (href, label) => {
    const page = resolvePath(path, href);
    const name = plain(label);
    if (page && name && !names.has(page)) names.set(page, name);
  };
  if (/<(?:\w+:)?navMap\b/i.test(text)) {
    for (const [, label, content] of text.matchAll(/<(?:\w+:)?navLabel\b[^>]*>([\s\S]*?)<\/(?:\w+:)?navLabel>\s*(<(?:\w+:)?content\b[^>]*>)/gi)) add(attribute(content, 'src'), label);
    return names;
  }
  // A contents page can also hold a list of page numbers and of landmarks. The chapters are in the "toc" list.
  const lists = [...text.matchAll(/<nav\b([^>]*)>([\s\S]*?)<\/nav>/gi)];
  const list = lists.find(([, attributes]) => /\btoc\b/.test(attribute(attributes, 'epub:type') || attribute(attributes, 'role'))) ?? lists[0];
  for (const [, tag, label] of (list?.[2] ?? '').matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/gi)) add(attribute(tag, 'href'), label);
  return names;
}

const BLOCKS = 'p|div|h[1-6]|li|blockquote|tr|section|article|aside|header|footer|pre|figcaption|dt|dd|table|ul|ol|hr|title';
const BREAK = '\u0001';

/** One page of a book as text: { heading, paragraphs }. The heading is its first title, or ''. */
export function pageText(xhtml) {
  let body = String(xhtml ?? '');
  const heading = plain(body.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1] || '');
  body = body.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? body.replace(/<head\b[\s\S]*?<\/head>/i, '');
  body = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|svg|math|nav)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<sup\b[^>]*>\s*<a\b[\s\S]*?<\/a>\s*<\/sup>/gi, '') // the small numbers that lead to footnotes
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(new RegExp(`</?(?:${BLOCKS})\\b[^>]*>`, 'gi'), BREAK)
    .replace(/<[^>]*>/g, '');
  const paragraphs = decodeEntities(body)
    .split(BREAK)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return { heading, paragraphs };
}

export class EpubError extends Error {}

/**
 * Reads a whole book from an opened archive (see readZip): { title, author, chapters }, where each
 * chapter is { title, paragraphs }. Pages without text, such as the cover, are left out. A chapter
 * is named by the book's table of contents, or else by its first heading, or else "Part 3".
 */
export async function readEpub(zip, { fallbackTitle = 'Untitled book' } = {}) {
  if (!zip.has('META-INF/container.xml')) throw new EpubError('This file is not an EPUB book.');
  const opfPath = parseContainer(await zip.text('META-INF/container.xml'));
  if (!opfPath || !zip.has(opfPath)) throw new EpubError('This EPUB book is damaged: its list of chapters is missing.');
  const book = parseOpf(await zip.text(opfPath), opfPath);

  // A book bought with copy protection has its pages encrypted, and only the shop's own app can open it.
  if (zip.has('META-INF/encryption.xml')) {
    const locked = await zip.text('META-INF/encryption.xml');
    if (book.chapters.some((path) => locked.includes(path) || locked.includes(encodeURI(path)))) {
      throw new EpubError('This book is copy protected, so LingoLens cannot read it. Books without protection open here, and you can paste a passage as text instead.');
    }
  }

  const names = new Map();
  for (const path of book.contents) {
    if (names.size || !zip.has(path)) continue;
    for (const [page, name] of parseContents(await zip.text(path).catch(() => ''), path)) names.set(page, name);
  }

  const chapters = [];
  for (const path of book.chapters) {
    if (!zip.has(path)) continue;
    const { heading, paragraphs } = pageText(await zip.text(path));
    const title = (names.get(path) || heading).slice(0, 120);
    // The title is shown above the chapter, so it is not repeated as its first line.
    if (title && paragraphs[0] === title) paragraphs.shift();
    // A page with only its title, or a few words, is a cover or a divider between parts.
    if (paragraphs.join(' ').length < 40) continue;
    chapters.push({ title: title || `Part ${chapters.length + 1}`, paragraphs });
  }
  if (!chapters.length) throw new EpubError('LingoLens found no text in this book. It may consist of pictures only.');
  return { title: book.title.slice(0, 160) || fallbackTitle, author: book.author.slice(0, 120), chapters };
}
