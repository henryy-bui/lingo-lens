/*
 * Reads what an EPUB book is made of: its title and author, its pages in reading order and its table
 * of contents. An EPUB is a ZIP archive (see zip.js) with a list of pages (the "spine" of its package
 * file) and one XHTML file for each of them. The pages themselves are read one at a time, when they
 * are shown (see src/book/chapter.js).
 *
 * The small files that describe a book are read with a few careful patterns instead of a full XML
 * parser, so the same code runs on the page and in Node tests.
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
 * The package file: { title, author, chapters, contents, cover }, where chapters are the paths of the pages in
 * reading order, contents are the paths of the book's own tables of contents (EPUB 3 first, then EPUB 2) and
 * cover is the path of its cover picture, or ''.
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
  // The cover picture is named in the list of files (EPUB 3) or by a note about the book (EPUB 2).
  const named = [...text.matchAll(/<(?:\w+:)?meta\b[^>]*>/gi)].map(([tag]) => tag).find((tag) => attribute(tag, 'name').toLowerCase() === 'cover');
  const files = [...text.matchAll(/<(?:\w+:)?item\b[^>]*>/gi)].map(([tag]) => tag).filter((tag) => /^image\//i.test(attribute(tag, 'media-type')));
  const coverTag = files.find((tag) => /\bcover-image\b/.test(attribute(tag, 'properties'))) || (named && files.find((tag) => attribute(tag, 'id') === attribute(named, 'content')));
  const cover = coverTag ? resolvePath(opfPath, attribute(coverTag, 'href')) : '';
  const chapters = [];
  for (const [tag] of text.matchAll(/<(?:\w+:)?itemref\b[^>]*>/gi)) {
    const path = pages.get(attribute(tag, 'idref'));
    if (path && !chapters.includes(path)) chapters.push(path);
  }
  return { title: field('title'), author: field('creator'), chapters, contents: [contents.nav, contents.ncx].filter(Boolean), cover };
}

/**
 * The table of contents of a book, as a list in reading order: [{ label, path, id, depth }]. path is the
 * page an entry leads to, id the place in that page (or ''), and depth is 0 for a chapter, 1 for a part of
 * it, and so on. Reads both kinds: the contents page of EPUB 3 (links in nested lists) and the toc.ncx
 * file of EPUB 2. An entry that is only a heading for others has no path.
 */
export function parseContents(markup, path = '') {
  const text = String(markup ?? '').replace(/<!--[\s\S]*?-->/g, ' ');
  const entries = [];
  const add = (href, label, depth) => {
    const name = plain(label).slice(0, 200);
    const target = href ? resolvePath(path, href) || path : '';
    let id = href.split('#')[1] || '';
    try {
      id = decodeURIComponent(id);
    } catch {
      /* keep the name as it is written */
    }
    if (name) entries.push({ label: name, path: target, id, depth: Math.max(0, depth) });
  };
  if (/<(?:\w+:)?navMap\b/i.test(text)) {
    let depth = -1;
    let label = '';
    for (const [tag, close, name, inner] of text.slice(text.search(/<(?:\w+:)?navMap\b/i)).matchAll(/<(\/?)(?:\w+:)?(navPoint|navMap|content|navLabel)\b[^>]*>(?:(?<=<(?:\w+:)?navLabel\b[^>]*>)([\s\S]*?)<\/(?:\w+:)?navLabel>)?/gi)) {
      const kind = name.toLowerCase();
      if (kind === 'navmap' && close) break; // a list of page numbers may follow
      if (kind === 'navpoint') depth += close ? -1 : 1;
      else if (kind === 'navlabel') label = inner || '';
      else if (kind === 'content') add(attribute(tag, 'src'), label, depth);
    }
    return entries;
  }
  // A contents page can also hold a list of page numbers and of landmarks. The chapters are in the "toc" list.
  const lists = [...text.matchAll(/<nav\b([^>]*)>([\s\S]*?)<\/nav>/gi)];
  const list = lists.find(([, attributes]) => /\btoc\b/.test(attribute(attributes, 'epub:type') || attribute(attributes, 'role'))) ?? lists[0];
  let depth = -1;
  for (const [tag, close, name, inner] of (list?.[2] ?? '').matchAll(/<(\/?)(ol|ul|a|span)\b[^>]*>(?:(?<=<(?:a|span)\b[^>]*>)([\s\S]*?)<\/\2>)?/gi)) {
    if (/^[ou]l$/i.test(name)) depth += close ? -1 : 1;
    else if (!close) add(/^a$/i.test(name) ? attribute(tag, 'href') : '', inner, depth);
  }
  return entries;
}

const BLOCKS = 'p|div|h[1-6]|li|blockquote|tr|section|article|aside|header|footer|pre|figcaption|dt|dd|table|ul|ol|hr|title';
const BREAK = '\u0001';

/** One page of a book as plain text: { heading, paragraphs }. The heading is its first title, or ''. */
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
 * Opens a book from an archive (see readZip) without reading its pages:
 *   { title, author, parts, contents, cover, markup(part), bytes(path), has(path) }
 * parts are the pages in reading order, each { path, title, size }. A part that the table of contents does
 * not name goes on with the chapter before it, so it has the same title. contents is the table of contents
 * as in parseContents, with the number of the part each entry leads to (-1 for a heading without a page).
 */
export async function openEpub(zip, { fallbackTitle = 'Untitled book' } = {}) {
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

  const parts = book.chapters.filter((path) => zip.has(path)).map((path) => ({ path, title: '', size: zip.size(path) }));
  if (!parts.length) throw new EpubError('LingoLens found no pages in this book. The file may be damaged.');
  const numbers = new Map(parts.map((part, i) => [part.path, i]));

  let contents = [];
  for (const path of book.contents) {
    if (contents.length || !zip.has(path)) continue;
    contents = parseContents(await zip.text(path).catch(() => ''), path)
      .map((entry) => ({ ...entry, part: entry.path ? numbers.get(entry.path) ?? -2 : -1 }))
      .filter((entry) => entry.part !== -2); // it leads to a page that is not in the book
    if (!contents.some((entry) => entry.part >= 0)) contents = [];
  }
  if (!contents.length) {
    // Without a table of contents, the first heading of each page names it.
    for (const [part, { path }] of parts.entries()) {
      const { heading, paragraphs } = pageText(await zip.text(path).catch(() => ''));
      if (heading || paragraphs.length) contents.push({ label: (heading || `Part ${contents.length + 1}`).slice(0, 200), path, id: '', depth: 0, part });
    }
  }
  for (const entry of contents) if (entry.part >= 0) parts[entry.part].title ||= entry.label.slice(0, 120);
  for (let i = 1; i < parts.length; i++) parts[i].title ||= parts[i - 1].title;

  return {
    title: book.title.slice(0, 160) || fallbackTitle,
    author: book.author.slice(0, 120),
    parts,
    contents,
    cover: zip.has(book.cover) ? book.cover : '',
    markup: (part) => zip.text(parts[part].path),
    bytes: zip.bytes,
    has: zip.has,
  };
}

const LONGEST_CHAPTER = 300 * 1024; // of markup. A longer group of sections is a division of the book, not a chapter

/** The entry of the contents that `entry` stands under, or null. */
export function parentEntry(contents, entry) {
  return contents.slice(0, contents.indexOf(entry)).findLast((other) => other.depth < entry.depth) || null;
}

/**
 * The chapter a part belongs to: { first, last, label }, with the numbers of its first and last part. Some
 * books keep each section of a chapter in a page of its own, so the sections around a part are taken
 * together as far as their common heading in the contents goes, unless that is a whole division of the book.
 */
export function chapterOf({ parts, contents }, part) {
  const start = Math.max(-1, ...contents.filter((entry) => entry.part <= part).map((entry) => entry.part));
  let entry = contents.find((other) => other.part === start);
  if (start < 0 || !entry) return { first: part, last: part, label: '' };
  const spanOf = ({ label, depth }, first) => ({ first, label, last: Math.min(parts.length, ...contents.filter((other) => other.part > first && other.depth <= depth).map((other) => other.part)) - 1 });
  let chapter = spanOf({ label: entry.label, depth: Infinity }, start); // up to the next page the contents name
  for (; entry; entry = parentEntry(contents, entry)) {
    const wider = spanOf(entry, entry.part < 0 ? chapter.first : entry.part);
    const size = parts.slice(wider.first, wider.last + 1).reduce((n, { size: bytes }) => n + bytes, 0);
    if (size > LONGEST_CHAPTER || wider.first > part || wider.last < part || /^(part|book|volume)\b/i.test(entry.label)) break;
    chapter = wider;
  }
  return chapter;
}

/**
 * The part that was chapter `index` before 2026-12-15, when pages with less than a line of text were left
 * out of a book, so a book kept since then opens at the chapter the learner was reading.
 */
export async function partOfOldChapter(book, index) {
  let seen = -1;
  for (let part = 0; part < book.parts.length; part++) {
    const { heading, paragraphs } = pageText(await book.markup(part).catch(() => ''));
    const named = book.contents.find((entry) => entry.part === part);
    if (paragraphs[0] === ((named && book.parts[part].title) || heading.slice(0, 120))) paragraphs.shift();
    if (paragraphs.join(' ').length >= 40 && ++seen === index) return part;
  }
  return 0;
}
