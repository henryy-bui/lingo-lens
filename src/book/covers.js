/*
 * Small pictures of the covers for the library. A cover is made once, the first time the library shows
 * the book, and kept next to the file of the book (see books.js), so the library never opens the books again.
 */
import { buildChapter, parsePage } from './chapter.js';
import { keepCover, keptCover, openBook } from './books.js';

const WIDTH = 320; // twice the width in the library, for sharp screens
const HEIGHT = 480;

/** The cover of a book as a file: the picture it names, or else the one on a first page that is little more than a picture. */
async function coverFile(book) {
  if (book.cover) return new Blob([await book.bytes(book.cover)], { type: /\.svg$/i.test(book.cover) ? 'image/svg+xml' : '' });
  const { pictures, blocks } = buildChapter(parsePage(await book.markup(0)), book.parts[0].path);
  const [first] = pictures;
  if (!first || blocks.reduce((n, block) => n + block.text.length, 0) > 200) return null;
  if (first.svg) return new Blob([first.svg], { type: 'image/svg+xml' });
  return new Blob([await book.bytes(first.path)], { type: /\.svg$/i.test(first.path) ? 'image/svg+xml' : '' });
}

async function smaller(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, WIDTH / img.naturalWidth, HEIGHT / img.naturalHeight);
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(img.naturalWidth * scale)), Math.max(1, Math.round(img.naturalHeight * scale)));
    const paper = canvas.getContext('2d');
    paper.fillStyle = '#ffffff'; // behind pictures that are partly clear
    paper.fillRect(0, 0, canvas.width, canvas.height);
    paper.imageSmoothingQuality = 'high';
    paper.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The cover of a kept book as a small picture, or null when the book has none. */
export async function coverOf(id) {
  const kept = await keptCover(id);
  if (kept !== undefined) return kept || null;
  const book = await openBook(id).catch(() => null);
  if (!book) return null;
  const cover = await coverFile(book).then((file) => file && smaller(file)).catch(() => null);
  await keepCover(id, cover || '');
  return cover;
}
