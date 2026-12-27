/*
 * The recently opened PDFs (chrome.storage.local), and copies of the PDFs opened from this computer
 * with small pictures of the first pages (IndexedDB). The library (src/text/) shows them, and the
 * learner opens them again with one click. For a learner who is signed in, the list and the copies are
 * also kept in their own Google Drive for their other computers (src/lib/account-sync.js).
 */
import { forgetRecent, LOCAL_MAX_BYTES, rememberRecent, setRecentPage } from '../shared/pdf-text.js';

const LIST_KEY = 'readerRecent';
const DB_NAME = 'lingolens-reader';
const STORE = 'files';
const HANDED_OVER = 'handed-over';
const coverKey = (id) => `cover-${id}`;

/* Named before the extension became LingoLens. Kept, so the reader still opens each PDF at the page left last time. */
export const pageStorageKey = (id) => `vocabtube-reader-page:${id}`;
const pageTimeKey = (id) => `lingolens-reader-page-at:${id}`;

/** Remembers the page of a PDF in this browser at once. The list follows a moment later (updateRecentPage). */
export function keepPage(id, page) {
  try {
    localStorage.setItem(pageStorageKey(id), String(page));
    localStorage.setItem(pageTimeKey(id), String(Date.now()));
  } catch {
    /* storage not available */
  }
}

/**
 * The page to open a PDF at, or 0: the one this browser remembers, unless the entry of the list has a
 * newer one, which the learner reached on another computer. entry is the PDF in the list, if it is there.
 */
export function pageToOpen(id, entry = null) {
  let page = 0;
  let at = 0;
  try {
    page = Number(localStorage.getItem(pageStorageKey(id))) || 0;
    at = Number(localStorage.getItem(pageTimeKey(id))) || 0;
  } catch {
    /* storage not available */
  }
  return entry?.page > 0 && (!page || (entry.pageAt || 0) > at) ? entry.page : page;
}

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

export async function listRecent() {
  const { [LIST_KEY]: list } = await chrome.storage.local.get(LIST_KEY);
  return Array.isArray(list) ? list : [];
}

async function saveList(list) {
  await chrome.storage.local.set({ [LIST_KEY]: list });
}

async function deleteFiles(ids) {
  if (!ids.length) return;
  await withStore('readwrite', (store) => {
    for (const id of ids) {
      store.delete(id);
      store.delete(coverKey(id));
    }
  }).catch(() => {});
}

/**
 * Adds a PDF to the top of the list. For a local file, pass the File so a copy is kept (unless it
 * is very large). Returns the stored entry, or null when the library is full.
 */
export async function addRecent(item, file = null) {
  if (!rememberRecent(await listRecent(), item)) return null;
  let stored = false;
  if (file && file.size <= LOCAL_MAX_BYTES) {
    stored = await withStore('readwrite', (store) => store.put(file, item.id))
      .then(() => true)
      .catch(() => false);
    navigator.storage?.persist?.().catch(() => {}); // asks Chrome not to clear the PDFs when the disk is nearly full
  }
  const entry = file ? { ...item, stored } : item;
  const list = rememberRecent(await listRecent(), entry);
  if (!list) {
    await deleteFiles([item.id]); // another tab took the last place
    return null;
  }
  await saveList(list);
  return entry;
}

/** Removes a PDF. Returns a function that brings it back with its copy and cover while the page is open. */
export async function removeRecent(id) {
  const before = await listRecent();
  const entry = before.find((item) => item.id === id);
  const [file, cover] = [await loadLocalFile(id), await pdfCover(id)];
  await saveList(forgetRecent(before, id));
  await deleteFiles([id]);
  return async () => {
    if (file) await withStore('readwrite', (store) => store.put(file, id));
    if (cover) await keepPdfCover(id, cover);
    await saveList([entry, ...forgetRecent(await listRecent(), id)]);
  };
}

export async function updateRecentPage(id, page) {
  await saveList(setRecentPage(await listRecent(), id, page, Date.now()));
}

/** The stored copy of a local PDF, or null when it is no longer kept. */
export async function loadLocalFile(id) {
  return (await withStore('readonly', (store) => store.get(id)).catch(() => null)) || null;
}

/** Hands a PDF chosen in the library to the reader, which opens it with ?open=1. */
export const handOver = (file) => withStore('readwrite', (store) => store.put(file, HANDED_OVER));

/** The PDF chosen in the library, once, or null. */
export async function takeHandedOver() {
  const file = await withStore('readonly', (store) => store.get(HANDED_OVER)).catch(() => null);
  if (file) await withStore('readwrite', (store) => store.delete(HANDED_OVER)).catch(() => {});
  return file || null;
}

/** The small picture of the first page, or undefined for a PDF not opened since the library shows them. */
export const pdfCover = (id) => withStore('readonly', (store) => store.get(coverKey(id))).catch(() => undefined);
export const keepPdfCover = (id, cover) => withStore('readwrite', (store) => store.put(cover, coverKey(id))).catch(() => {});
