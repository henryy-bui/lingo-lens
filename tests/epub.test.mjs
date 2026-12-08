import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, makeZip, page } from './epub-fixture.mjs';
import { ZipError, readZip } from '../src/shared/zip.js';
import { EpubError, decodeEntities, pageText, parseContainer, parseOpf, readEpub, resolvePath } from '../src/shared/epub.js';

test('a ZIP archive is listed and its files are unpacked, stored or deflated', async () => {
  const zip = readZip(makeZip({ 'a.txt': 'hello hello hello hello', 'dir/b.txt': 'stored as it is', 'ü.txt': 'ünïcödé' }, { store: ['dir/b.txt'] }));
  assert.deepEqual(zip.names, ['a.txt', 'dir/b.txt', 'ü.txt']);
  assert.equal(await zip.text('a.txt'), 'hello hello hello hello');
  assert.equal(await zip.text('dir/b.txt'), 'stored as it is');
  assert.equal(await zip.text('ü.txt'), 'ünïcödé');
  assert.equal(zip.has('missing'), false);
  await assert.rejects(zip.bytes('missing'), ZipError);
  assert.throws(() => readZip(new TextEncoder().encode('%PDF-1.7 not a zip at all, just some bytes').buffer), /not a ZIP archive/);
  assert.throws(() => readZip(new ArrayBuffer(4)), ZipError);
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
  });

  assert.deepEqual(pageText(BOOK['OEBPS/text/ch 1.xhtml']), {
    heading: 'Chapter One: Seeds',
    paragraphs: ['Chapter One: Seeds', 'Good learners remember new vocabulary by reading a lot.', 'They scrutinize every sentence and take the context into account.'],
  });
  assert.deepEqual(pageText(BOOK['OEBPS/text/ch2.xhtml']).paragraphs, ['This habit is profound, although it looks simple. It’s “slow” work…', 'First point of the list here.', 'Second point of the list here.']);
});

test('a whole book is read into chapters, and a protected or empty book says why it cannot be', async () => {
  const book = await readEpub(readZip(makeZip(BOOK, { store: ['mimetype'] })));
  assert.equal(book.title, 'The Quiet & Curious Garden');
  assert.equal(book.author, 'Ada Reader');
  assert.deepEqual(book.chapters.map((c) => [c.title, c.paragraphs.length]), [['Chapter One: Seeds', 2], ['Part 2', 3]], 'the cover and the contents page are left out, and a heading is not repeated as a line');

  await assert.rejects(readEpub(readZip(makeZip({ 'a.txt': 'x' }))), (err) => err instanceof EpubError && /not an EPUB book/.test(err.message));
  const locked = { ...BOOK, 'META-INF/encryption.xml': '<encryption><EncryptedData><CipherData><CipherReference URI="OEBPS/text/ch2.xhtml"/></CipherData></EncryptedData></encryption>' };
  await assert.rejects(readEpub(readZip(makeZip(locked))), /copy protected/);
  const fonts = { ...BOOK, 'META-INF/encryption.xml': '<encryption><CipherReference URI="OEBPS/fonts/a.otf"/></encryption>' };
  assert.equal((await readEpub(readZip(makeZip(fonts)))).chapters.length, 2, 'a book with only its fonts scrambled still opens');
  const pictures = { ...BOOK, 'OEBPS/text/ch 1.xhtml': page('<img src="a.jpg"/>'), 'OEBPS/text/ch2.xhtml': page('<img src="b.jpg"/>') };
  await assert.rejects(readEpub(readZip(makeZip(pictures))), /no text in this book/);
});
