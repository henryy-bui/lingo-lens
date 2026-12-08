/*
 * The EPUB books of the text reader: the list (chrome.storage.local) and a copy of each file
 * (IndexedDB), so a book opens again with one click, at the chapter the learner was reading.
 * A book is read from its file each time it is opened. Nothing is uploaded.
 */
import { readZip } from '../shared/zip.js';
import { EpubError, readEpub } from '../shared/epub.js';

const LIST_KEY = 'epubBooks';
const DB_NAME = 'lingolens-books';
const STORE = 'files';
export const MAX_BOOKS = 6;
export const MAX_BOOK_BYTES = 40 * 1024 * 1024;

let dbPromise = null;
function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function withStore(mode, run) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listBooks() {
  const { [LIST_KEY]: list } = await chrome.storage.local.get(LIST_KEY);
  return Array.isArray(list) ? list : [];
}
const saveList = (list) => chrome.storage.local.set({ [LIST_KEY]: list });

const parsed = new Map(); // book id -> the book as read from its file, for as long as the page is open

/** Reads a book from a File or Blob: { title, author, chapters: [{ title, paragraphs }] }. */
async function parse(file, name = '') {
  return readEpub(readZip(await file.arrayBuffer()), { fallbackTitle: name.replace(/\.epub$/i, '') || 'Untitled book' });
}

/** Adds a book the learner chose. Returns its entry in the list: { id, title, author, chapters, chapter, at }. */
export async function addBook(file) {
  if (file.size > MAX_BOOK_BYTES) throw new EpubError('This book is larger than 40 MB, which is more than LingoLens can keep. Books that large are mostly pictures.');
  const book = await parse(file, file.name || '');
  const id = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await withStore('readwrite', (store) => store.put(file, id));
  parsed.set(id, book);
  const entry = { id, title: book.title, author: book.author, chapters: book.chapters.length, chapter: 0, at: new Date().toISOString() };
  // The same book opened again takes the place of its older copy, and the oldest books go.
  const all = [entry, ...(await listBooks()).filter((old) => !(old.title === entry.title && old.author === entry.author))];
  const kept = all.slice(0, MAX_BOOKS);
  await saveList(kept);
  const gone = all.slice(MAX_BOOKS);
  await withStore('readwrite', (store) => {
    for (const old of gone) store.delete(old.id);
  }).catch(() => {});
  return entry;
}

/** The chapters of a kept book, or null when its file is no longer on this computer. */
export async function openBook(id) {
  if (parsed.has(id)) return parsed.get(id);
  const file = await withStore('readonly', (store) => store.get(id)).catch(() => null);
  if (!file) return null;
  const book = await parse(file);
  parsed.set(id, book);
  return book;
}

export async function removeBook(id) {
  parsed.delete(id);
  await saveList((await listBooks()).filter((book) => book.id !== id));
  await withStore('readwrite', (store) => store.delete(id)).catch(() => {});
}

/** Remembers the chapter the learner is reading. */
export async function setBookChapter(id, chapter) {
  const list = await listBooks();
  const book = list.find((item) => item.id === id);
  if (!book || book.chapter === chapter) return;
  book.chapter = chapter;
  await saveList(list);
}
