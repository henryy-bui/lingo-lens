/*
 * The EPUB books the learner opened: the list (chrome.storage.local) and a copy of each file
 * (IndexedDB), so a book opens again with one click, at the line the learner was reading.
 * Only the pages that are shown are read from the file. For a learner who is signed in, the list, the
 * bookmarks and the files are also kept in their own Google Drive, so their other computers have the
 * same books (src/lib/account-sync.js reads what is stored here, so nothing in this file sends anything).
 */
import { readZip } from '../shared/zip.js';
import { EpubError, openEpub } from '../shared/epub.js';

const LIST_KEY = 'epubBooks';
const DB_NAME = 'lingolens-books';
const STORE = 'files';
const HANDED_OVER = 'handed-over'; // { id, file }: a book of which no copy is kept, on its way from the library to the reader
export const MAX_BOOKS = 20;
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

const lastRead = (book) => book.read || book.at || '';
/** The kept books, the one read last first. */
export async function listBooks() {
  const { [LIST_KEY]: list } = await chrome.storage.local.get(LIST_KEY);
  return Array.isArray(list) ? list.sort((a, b) => lastRead(b).localeCompare(lastRead(a))) : [];
}
const saveList = (list) => chrome.storage.local.set({ [LIST_KEY]: list });

/* Each book has its bookmarks (see bookmarks.js) under a key of its own, so saving one never meets saving the place. */
export const bookmarksKey = (id) => `bookmarks-${id}`;
export async function listBookmarks(id) {
  const { [bookmarksKey(id)]: list } = await chrome.storage.local.get(bookmarksKey(id));
  return Array.isArray(list) ? list : [];
}
export const saveBookmarks = (id, list) => (list.length ? chrome.storage.local.set({ [bookmarksKey(id)]: list }) : chrome.storage.local.remove(bookmarksKey(id)));

/* The small picture of a cover (see covers.js) is kept next to the file. '' means that the book has none. */
const coverKey = (id) => `cover-${id}`;
export const keptCover = (id) => withStore('readonly', (store) => store.get(coverKey(id))).catch(() => '');
export const keepCover = (id, cover) => withStore('readwrite', (store) => store.put(cover, coverKey(id))).catch(() => {});

const forget = (ids) =>
  withStore('readwrite', (store) => {
    for (const id of ids) {
      store.delete(id);
      store.delete(coverKey(id));
    }
  }).catch(() => {});

const open = async (file, name = '') => openEpub(await readZip(file), { fallbackTitle: name.replace(/\.epub$/i, '') || 'Untitled book' });

/**
 * Adds a book the learner chose. Returns its entry in the list: { id, title, author, parts, place, progress, at, read }.
 * place is where the learner is, as { part, block, at, gap } (see book.js), progress is from 0 to 1, and
 * read is when it was read last. With keep: false no copy of the file is kept: it is only handed to the reader,
 * which takes it at once (takeBook), and the learner chooses the file again the next time.
 */
export async function addBook(file, { keep = true } = {}) {
  if (file.size > MAX_BOOK_BYTES) throw new EpubError('This book is larger than 200 MB, which is more than LingoLens can keep. Books that large are mostly pictures.');
  const book = await open(file, file.name || '');
  const list = await listBooks();
  // The same book opened again takes the place of its older copy, and goes on where the learner was.
  const same = (old) => old.title === book.title && old.author === book.author;
  const older = list.find(same);
  const others = list.filter((old) => !same(old));
  // A book is never removed by itself: its place and its bookmarks would be gone with it.
  if (others.length >= MAX_BOOKS) throw new EpubError(`Your library holds ${MAX_BOOKS} books, which is the most LingoLens keeps. Please remove a book you have finished first.`);

  const id = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await withStore('readwrite', (store) => (keep ? store.put(file, id) : store.put({ id, file }, HANDED_OVER))).catch((err) => {
    throw err?.name === 'QuotaExceededError' ? new EpubError('There is not enough free space on this computer to keep this book. Please remove another book first.') : err;
  });
  if (keep) navigator.storage?.persist?.().catch(() => {}); // asks Chrome not to clear the books when the disk is nearly full
  const now = new Date().toISOString();
  const entry = { id, title: book.title, author: book.author, parts: book.parts.length, place: older?.place || null, progress: older?.progress || 0, at: now, read: now };
  if (older?.chapter && !older.place) entry.chapter = older.chapter;
  if (older) await saveBookmarks(id, await listBookmarks(older.id));
  await saveList([entry, ...others]);
  const gone = list.filter(same).map((old) => old.id);
  if (gone.length) await chrome.storage.local.remove(gone.map(bookmarksKey));
  await forget(gone);
  return entry;
}

/** A kept book (see openEpub), or null when its file is no longer on this computer. */
export async function openBook(id) {
  const file = await withStore('readonly', (store) => store.get(id)).catch(() => null);
  return file ? open(file) : null;
}

/** The book to read: the kept one, or the one the library just handed over. Null when its file is not here. */
export async function takeBook(id) {
  const kept = await openBook(id);
  if (kept) return kept;
  const handed = await withStore('readonly', (store) => store.get(HANDED_OVER)).catch(() => null);
  if (handed) await withStore('readwrite', (store) => store.delete(HANDED_OVER)).catch(() => {});
  return handed?.id === id && handed.file ? open(handed.file, handed.file.name || '') : null;
}

/** Opens the file the learner chose for a book of the list, without keeping it. Null when it is another book. */
export async function readBook(file, entry) {
  const book = await open(file, file.name || '');
  return book.title === entry.title && book.author === entry.author ? book : null;
}

/** Removes a book. Returns a function that brings it back with its file, cover, place and bookmarks while the page is open. */
export async function removeBook(id) {
  const list = await listBooks();
  const entry = list.find((book) => book.id === id);
  const file = await withStore('readonly', (store) => store.get(id)).catch(() => null);
  const [cover, bookmarks] = [await keptCover(id), await listBookmarks(id)];
  await saveList(list.filter((book) => book.id !== id));
  await chrome.storage.local.remove(bookmarksKey(id));
  await forget([id]);
  return async () => {
    if (file) await withStore('readwrite', (store) => store.put(file, id));
    if (cover) await keepCover(id, cover);
    await saveBookmarks(id, bookmarks);
    await saveList([entry, ...(await listBooks()).filter((book) => book.id !== id)]);
  };
}

/** Remembers where the learner is in a book. */
export async function setBookPlace(id, place, progress) {
  const list = await listBooks();
  const book = list.find((item) => item.id === id);
  if (!book) return;
  Object.assign(book, { place, progress, read: new Date().toISOString() });
  delete book.chapter; // how books kept before 2026-12-15 remembered it
  await saveList(list);
}
