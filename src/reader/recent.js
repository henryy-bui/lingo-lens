/*
 * The reader's list of recently opened PDFs (chrome.storage.local), and copies of the PDFs opened
 * from this computer (IndexedDB), so the learner can open them again with one click.
 */
import { forgetRecent, LOCAL_MAX_BYTES, rememberRecent, setRecentPage } from '../shared/pdf-text.js';

const LIST_KEY = 'readerRecent';
const DB_NAME = 'lingolens-reader';
const STORE = 'files';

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
    for (const id of ids) store.delete(id);
  }).catch(() => {});
}

/**
 * Adds a PDF to the top of the list. For a local file, pass the File so a copy is kept (unless it
 * is very large). Returns the stored entry.
 */
export async function addRecent(item, file = null) {
  let stored = false;
  if (file && file.size <= LOCAL_MAX_BYTES) {
    stored = await withStore('readwrite', (store) => store.put(file, item.id))
      .then(() => true)
      .catch(() => false);
  }
  const entry = file ? { ...item, stored } : item;
  const { list, dropped } = rememberRecent(await listRecent(), entry);
  await saveList(list);
  await deleteFiles(dropped);
  return entry;
}

export async function removeRecent(id) {
  await saveList(forgetRecent(await listRecent(), id));
  await deleteFiles([id]);
}

export async function updateRecentPage(id, page) {
  await saveList(setRecentPage(await listRecent(), id, page));
}

/** The stored copy of a local PDF, or null when it is no longer kept. */
export async function loadLocalFile(id) {
  return (await withStore('readonly', (store) => store.get(id)).catch(() => null)) || null;
}
