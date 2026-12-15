import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, RICH_BOOK, makeZip, page } from './epub-fixture.mjs';
import { ZipError, readZip } from '../src/shared/zip.js';
import { EpubError, chapterOf, decodeEntities, pageText, parseContainer, parseContents, openEpub, parseOpf, partOfOldChapter, resolvePath } from '../src/shared/epub.js';
import { safeSelector, safeValue } from '../src/book/book-style.js';

const NCX = '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><docTitle><text>Book</text></docTitle><navMap><navPoint id="a" playOrder="1"><navLabel><text>One</text></navLabel><content src="text/ch%201.xhtml"/></navPoint><navPoint id="b"><navLabel>\n<text>Two &amp; more</text>\n</navLabel>\n<content src="text/ch2.xhtml#top"/><navPoint id="c"><navLabel><text>Inside two</text></navLabel><content src="text/ch2.xhtml#list"/></navPoint></navPoint></navMap></ncx>';

test('a ZIP archive is listed and its files are unpacked, stored or deflated', async () => {
  const zip = await readZip(makeZip({ 'a.txt': 'hello hello hello hello', 'dir/b.txt': 'stored as it is', 'ü.txt': 'ünïcödé' }, { store: ['dir/b.txt'] }));
  assert.deepEqual(zip.names, ['a.txt', 'dir/b.txt', 'ü.txt']);
  assert.equal(await zip.text('a.txt'), 'hello hello hello hello');
  assert.equal(await zip.text('dir/b.txt'), 'stored as it is');
  assert.equal(await zip.text('ü.txt'), 'ünïcödé');
  assert.equal(zip.has('missing'), false);
  assert.equal(zip.size('a.txt'), 23);
  const blob = await readZip(new Blob([makeZip({ 'a.txt': 'from a file' })]));
  assert.equal(await blob.text('a.txt'), 'from a file', 'a file is read in the same way, a piece at a time');
  await assert.rejects(zip.bytes('missing'), ZipError);
  await assert.rejects(readZip(new TextEncoder().encode('%PDF-1.7 not a zip at all, just some bytes').buffer), /not a ZIP archive/);
  await assert.rejects(readZip(new ArrayBuffer(4)), ZipError);
});

test('the parts of an EPUB are read: entities, paths, the package file and a page', () => {
  assert.equal(decodeEntities('Tom &amp; Ann&#8217;s &#x201C;x&#x201D; &nbsp;&unknown; &lt;b&gt;'), 'Tom & Ann’s “x”  &unknown; <b>');
  assert.equal(parseContainer(BOOK['META-INF/container.xml']), 'OEBPS/content.opf');
  assert.equal(parseContainer('<nothing/>'), '');
  assert.equal(resolvePath('OEBPS/content.opf', 'text/ch%201.xhtml#p3'), 'OEBPS/text/ch 1.xhtml');
  assert.equal(resolvePath('OEBPS/pkg/content.opf', '../text/a.xhtml'), 'OEBPS/text/a.xhtml');
  assert.equal(resolvePath('content.opf', 'a.xhtml'), 'a.xhtml');

  assert.deepEqual(parseOpf(BOOK['OEBPS/content.opf'], 'OEBPS/content.opf'), {
    title: 'The Quiet & Curious Garden',
    author: 'Ada Reader',
    chapters: ['OEBPS/cover.xhtml', 'OEBPS/text/ch 1.xhtml', 'OEBPS/text/ch2.xhtml'],
    contents: ['OEBPS/nav.xhtml'],
    cover: '',
  });
  const cover = (meta, item) => parseOpf(`<package><metadata>${meta}</metadata><manifest><item id="page" href="cover.xhtml" media-type="application/xhtml+xml"/>${item}</manifest></package>`, 'OEBPS/content.opf').cover;
  assert.equal(cover('', '<item id="x" properties="cover-image" href="img/c.png" media-type="image/png"/>'), 'OEBPS/img/c.png', 'as EPUB 3 names it');
  assert.equal(cover('<meta content="pic" name="cover"/>', '<item id="pic" href="c.jpg" media-type="image/jpeg"/>'), 'OEBPS/c.jpg', 'as EPUB 2 names it');
  assert.equal(cover('<meta name="cover" content="page"/>', ''), '', 'a page is not a picture');
  const entry = (label, path, id = '', depth = 0) => ({ label, path, id, depth });
  assert.deepEqual(
    parseContents(BOOK['OEBPS/nav.xhtml'], 'OEBPS/nav.xhtml'),
    [entry('Chapter One: Seeds', 'OEBPS/text/ch 1.xhtml'), entry('Chapter Two: Habits', 'OEBPS/text/ch2.xhtml', 'top'), entry('The list', 'OEBPS/text/ch2.xhtml', 'list', 1)],
    'the whole list of contents with its levels, and not the landmarks'
  );
  assert.deepEqual(parseContents(NCX, 'OEBPS/toc.ncx'), [entry('One', 'OEBPS/text/ch 1.xhtml'), entry('Two & more', 'OEBPS/text/ch2.xhtml', 'top'), entry('Inside two', 'OEBPS/text/ch2.xhtml', 'list', 1)]);
  assert.deepEqual(parseContents('<nav><ol><li><span>Part I</span><ol><li><a href="a.xhtml">A</a></li></ol></li></ol></nav>', 'nav.xhtml'), [entry('Part I', ''), entry('A', 'a.xhtml', '', 1)], 'a heading that leads nowhere is kept');
  assert.deepEqual(parseContents('<html><body><p>No list here</p></body></html>'), []);

  assert.deepEqual(pageText(BOOK['OEBPS/text/ch 1.xhtml']), {
    heading: 'Chapter One: Seeds',
    paragraphs: ['Chapter One: Seeds', 'Good learners remember new vocabulary by reading a lot.', 'They scrutinize every sentence and take the context into account.'],
  });
  assert.deepEqual(pageText(BOOK['OEBPS/text/ch2.xhtml']).paragraphs, ['This habit is profound, although it looks simple. It’s “slow” work…', 'First point of the list here.', 'Second point of the list here.']);
});

const open = async (files) => openEpub(await readZip(makeZip(files)));

test('a book opens with its parts and its contents, and a protected or empty book says why it cannot be', async () => {
  const book = await open(BOOK);
  assert.equal(book.title, 'The Quiet & Curious Garden');
  assert.equal(book.author, 'Ada Reader');
  assert.deepEqual(book.parts.map((part) => [part.path, part.title]), [['OEBPS/cover.xhtml', ''], ['OEBPS/text/ch 1.xhtml', 'Chapter One: Seeds'], ['OEBPS/text/ch2.xhtml', 'Chapter Two: Habits']]);
  assert.deepEqual(book.contents.map((e) => [e.label, e.part, e.depth]), [['Chapter One: Seeds', 1, 0], ['Chapter Two: Habits', 2, 0], ['The list', 2, 1]]);
  assert.match(await book.markup(1), /Good learners remember/);

  // An older book lists its chapters in toc.ncx, and a book without any list falls back on headings and numbers.
  const old = await open({ ...BOOK, 'OEBPS/toc.ncx': NCX, 'OEBPS/content.opf': BOOK['OEBPS/content.opf'].replace(/<item id="nav"[^>]*>/, '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>') });
  assert.deepEqual(old.contents.map((e) => e.label), ['One', 'Two & more', 'Inside two']);
  const bare = await open({ ...BOOK, 'OEBPS/nav.xhtml': page('<nav><ol><li>One</li></ol></nav>') });
  assert.deepEqual(bare.contents.map((e) => [e.label, e.part]), [['Part 1', 0], ['Chapter One: Seeds', 1], ['Part 3', 2]]);

  await assert.rejects(open({ 'a.txt': 'x' }), (err) => err instanceof EpubError && /not an EPUB book/.test(err.message));
  const locked = { ...BOOK, 'META-INF/encryption.xml': '<encryption><EncryptedData><CipherData><CipherReference URI="OEBPS/text/ch2.xhtml"/></CipherData></EncryptedData></encryption>' };
  await assert.rejects(open(locked), /copy protected/);
  const fonts = { ...BOOK, 'META-INF/encryption.xml': '<encryption><CipherReference URI="OEBPS/fonts/a.otf"/></encryption>' };
  assert.equal((await open(fonts)).parts.length, 3, 'a book with only its fonts scrambled still opens');
  const empty = Object.fromEntries(Object.entries(BOOK).filter(([name]) => !/cover|ch/.test(name)));
  await assert.rejects(open(empty), /no pages in this book/);
});

test('the chapter of a book kept before 2026-12-15 leads to the same page now', async () => {
  const book = await open(BOOK);
  assert.equal(await partOfOldChapter(book, 0), 1, 'the cover had too little text to count as a chapter');
  assert.equal(await partOfOldChapter(book, 1), 2);
  assert.equal(await partOfOldChapter(book, 9), 0, 'a number that does not exist opens the start');
  assert.equal((await open(RICH_BOOK)).contents.length, 8);
});

test('the parts of a chapter are found, however the book divides them', () => {
  const entry = (label, part, depth = 0) => ({ label, part, depth });
  const book = (contents, count, size = 10_000) => ({ contents, parts: Array.from({ length: count }, () => ({ size })) });
  const span = (b, part) => {
    const { first, last, label } = chapterOf(b, part);
    return [first, last, label];
  };

  const flat = book([entry('One', 1), entry('Two', 4)], 6);
  assert.deepEqual(span(flat, 0), [0, 0, ''], 'the cover belongs to no chapter');
  assert.deepEqual(span(flat, 3), [1, 3, 'One'], 'pages without an entry go on with the chapter before them');
  assert.deepEqual(span(flat, 5), [4, 5, 'Two']);

  const topics = book([entry('1. Ideas', 0), entry('Topic 1', 1, 1), entry('Topic 2', 2, 1), entry('2. Tools', 3), entry('Topic 3', 4, 1)], 5);
  assert.deepEqual(span(topics, 2), [0, 2, '1. Ideas'], 'topics in pages of their own are one chapter');
  assert.deepEqual(span(topics, 4), [3, 4, '2. Tools']);

  const divided = [entry('Part I', -1), entry('Chapter 1', 0, 1), entry('A section', 0, 2), entry('Chapter 2', 1, 1), entry('Catalog', 2), entry('Chapter 3', 3, 1), entry('Chapter 4', 4, 1)];
  assert.deepEqual(span(book(divided, 5), 1), [1, 1, 'Chapter 2'], 'a division of the book is not a chapter');
  assert.deepEqual(span(book(divided, 5, 200_000), 2), [2, 2, 'Catalog'], 'nor is a very long group of pages');
  assert.deepEqual(span(book(divided, 5, 200_000), 4), [4, 4, 'Chapter 4']);
});

test('only harmless styles of a book are kept, with sensible values', () => {
  assert.equal(safeValue('font-weight', 'bold'), 'bold');
  assert.equal(safeValue('font-weight', 'url(x)'), '');
  assert.equal(safeValue('font-size', '24px'), '1.5em');
  assert.equal(safeValue('font-size', '400%'), '2em', 'never larger than twice the text');
  assert.equal(safeValue('font-size', '2px'), '0.75em');
  assert.equal(safeValue('margin-left', '-50px'), '0em', 'text cannot leave the page');
  assert.equal(safeValue('margin-left', 'calc(1px * 9999)'), '');
  assert.equal(safeValue('text-align', 'justify'), '');
  assert.equal(safeValue('font-family', '"UbuntuMono", monospace'), 'var(--book-mono)');
  assert.equal(safeValue('font-family', 'Papyrus'), '', 'the learner chooses the font');
  for (const property of ['color', 'background', 'background-image', 'position', 'content', 'width']) assert.equal(safeValue(property, 'red'), '', property);

  assert.equal(safeSelector('p.first > em, h1#top'), 'p.bk-first > em, h1#bk-top');
  assert.equal(safeSelector('body.calibre p.note'), 'p.bk-note');
  assert.equal(safeSelector('html, body, :root'), '', 'a book cannot style the page around it');
  assert.equal(safeSelector('a[href^="http"]'), '');
  assert.equal(safeSelector('p::before'), '');
});
