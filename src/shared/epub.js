/*
 * Reads an EPUB book into plain text for the text reader: its title, its author and its chapters,
 * each as a list of paragraphs. An EPUB is a ZIP archive (see zip.js) with a list of chapters
 * (the "spine" of its package file) and one XHTML page for each of them.
 *
 * The pages are read as text with a few careful patterns instead of a full HTML parser, so the
 * same code runs on the page and in Node tests. Pictures, styles and footnote pop ups are left out:
 * the reader shows the words.
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', deg: '°', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', ntilde: 'ñ', middot: '·', bull: '•' };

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

/** The package file: { title, author, chapters }, where chapters are the paths of the pages in reading order. */
export function parseOpf(xml, opfPath = '') {
  const text = String(xml ?? '');
  const field = (name) => plain(text.match(new RegExp(`<dc:${name}\\b[^>]*>([\\s\\S]*?)</dc:${name}>`, 'i'))?.[1] || '');
  const pages = new Map();
  for (const [tag] of text.matchAll(/<(?:\w+:)?item\b[^>]*>/gi)) {
    const type = attribute(tag, 'media-type').toLowerCase();
    const properties = attribute(tag, 'properties');
    // The contents page of an EPUB 3 book ("nav") repeats the chapter titles and is not for reading.
    if ((type === 'application/xhtml+xml' || type === 'text/html') && !/\bnav\b/.test(properties)) pages.set(attribute(tag, 'id'), resolvePath(opfPath, attribute(tag, 'href')));
  }
  const chapters = [];
  for (const [tag] of text.matchAll(/<(?:\w+:)?itemref\b[^>]*>/gi)) {
    const path = pages.get(attribute(tag, 'idref'));
    if (path && !chapters.includes(path)) chapters.push(path);
  }
  return { title: field('title'), author: field('creator'), chapters };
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
 * chapter is { title, paragraphs }. Pages without text, such as the cover, are left out.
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

  const chapters = [];
  for (const path of book.chapters) {
    if (!zip.has(path)) continue;
    const { heading, paragraphs } = pageText(await zip.text(path));
    // The heading is shown as the title of the chapter, so it is not repeated as its first line.
    if (heading && paragraphs[0] === heading) paragraphs.shift();
    // A page with only its title, or a few words, is a cover or a divider between parts.
    if (paragraphs.join(' ').length < 40) continue;
    chapters.push({ title: heading.slice(0, 120) || `Part ${chapters.length + 1}`, paragraphs });
  }
  if (!chapters.length) throw new EpubError('LingoLens found no text in this book. It may consist of pictures only.');
  return { title: book.title.slice(0, 160) || fallbackTitle, author: book.author.slice(0, 120), chapters };
}
