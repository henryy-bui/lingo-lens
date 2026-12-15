/*
 * The EPUB books the learner opened: the list (chrome.storage.local) and a copy of each file
 * (IndexedDB), so a book opens again with one click, at the line the learner was reading.
 * Only the pages that are shown are read from the file. Nothing is uploaded.
 */
import { readZip } from '../shared/zip.js';
import { EpubError, openEpub } from '../shared/epub.js';

const LIST_KEY = 'epubBooks';
const DB_NAME = 'lingolens-books';
const STORE = 'files';
export const MAX_BOOKS = 6;
export const MAX_BOOK_BYTES = 200 * 1024 * 1024;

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

/* Each book has its bookmarks (see bookmarks.js) under a key of its own, so saving one never meets saving the place. */
export const bookmarksKey = (id) => `bookmarks-${id}`;
export async function listBookmarks(id) {
  const { [bookmarksKey(id)]: list } = await chrome.storage.local.get(bookmarksKey(id));
  return Array.isArray(list) ? list : [];
}
export const saveBookmarks = (id, list) => (list.length ? chrome.storage.local.set({ [bookmarksKey(id)]: list }) : chrome.storage.local.remove(bookmarksKey(id)));

const open = async (file, name = '') => openEpub(await readZip(file), { fallbackTitle: name.replace(/\.epub$/i, '') || 'Untitled book' });

/**
 * Adds a book the learner chose. Returns its entry in the list: { id, title, author, parts, place, progress, at }.
 * place is where the learner is, as { part, block, at, gap } (see book.js), and progress is from 0 to 1.
 */
export async function addBook(file) {
  if (file.size > MAX_BOOK_BYTES) throw new EpubError('This book is larger than 200 MB, which is more than LingoLens can keep. Books that large are mostly pictures.');
  const book = await open(file, file.name || '');
  const list = await listBooks();
  const id = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await withStore('readwrite', (store) => store.put(file, id)).catch((err) => {
    throw err?.name === 'QuotaExceededError' ? new EpubError('There is not enough free space on this computer to keep this book. Please remove another book first.') : err;
  });
  // The same book opened again takes the place of its older copy, and goes on where the learner was.
  const same = (old) => old.title === book.title && old.author === book.author;
  const older = list.find(same);
  const entry = { id, title: book.title, author: book.author, parts: book.parts.length, place: older?.place || null, progress: older?.progress || 0, at: new Date().toISOString() };
  if (older?.chapter && !older.place) entry.chapter = older.chapter;
  const all = [entry, ...list.filter((old) => !same(old))];
  if (older) await saveBookmarks(id, await listBookmarks(older.id));
  const kept = all.slice(0, MAX_BOOKS);
  await saveList(kept);
  const gone = list.filter((old) => !kept.some((item) => item.id === old.id));
  if (gone.length) await chrome.storage.local.remove(gone.map((old) => bookmarksKey(old.id)));
  await withStore('readwrite', (store) => {
    for (const old of gone) store.delete(old.id);
  }).catch(() => {});
  return entry;
}

/** A kept book (see openEpub), or null when its file is no longer on this computer. */
export async function openBook(id) {
  const file = await withStore('readonly', (store) => store.get(id)).catch(() => null);
  return file ? open(file) : null;
}

export async function removeBook(id) {
  await saveList((await listBooks()).filter((book) => book.id !== id));
  await chrome.storage.local.remove(bookmarksKey(id));
  await withStore('readwrite', (store) => store.delete(id)).catch(() => {});
}

/** Remembers where the learner is in a book. */
export async function setBookPlace(id, place, progress) {
  const list = await listBooks();
  const book = list.find((item) => item.id === id);
  if (!book) return;
  Object.assign(book, { place, progress });
  delete book.chapter; // how books kept before 2026-12-15 remembered it
  await saveList(list);
}
