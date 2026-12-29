/*
 * The files of the library as the background worker reaches them: the EPUB books (kept by
 * src/book/books.js) and the PDFs from this computer (kept by src/reader/recent.js). Both pages keep
 * each file in IndexedDB under the id of its entry, with its cover under "cover-<id>".
 */
const DATABASES = { book: 'lingolens-books', pdf: 'lingolens-reader' };
const STORE = 'files';
const coverKey = (id) => `cover-${id}`;
const isFileKey = (key) => typeof key === 'string' && !key.startsWith('cover-') && key !== 'handed-over';

const opened = {};
function open(kind) {
  opened[kind] ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASES[kind], 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE); // as the pages make it
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opened[kind];
}

async function withStore(kind, mode, run) {
  const db = await open(kind);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const inBrowser = {
  get: (kind, id) => withStore(kind, 'readonly', (store) => store.get(id)).then((file) => file || null),
  put: (kind, id, file) => withStore(kind, 'readwrite', (store) => store.put(file, id)),
  remove: (kind, id) =>
    withStore(kind, 'readwrite', (store) => {
      store.delete(id);
      store.delete(coverKey(id));
    }),
  drop: (kind, id) => withStore(kind, 'readwrite', (store) => store.delete(id)),
  cover: (kind, id) => withStore(kind, 'readonly', (store) => store.get(coverKey(id))),
  keepCover: (kind, id, cover) => withStore(kind, 'readwrite', (store) => store.put(cover, coverKey(id))),
  ids: (kind) => withStore(kind, 'readonly', (store) => store.getAllKeys()).then((keys) => keys.filter(isFileKey)),
};

let files = inBrowser;

/**
 * The kept files: get(kind, id), put(kind, id, file), remove(kind, id), drop(kind, id) and ids(kind), where kind is
 * 'book' or 'pdf'. remove is for a book that left the library. drop only lets go of the file and keeps the cover.
 * cover(kind, id) is the small picture for the shelf, if one was made, and keepCover(kind, id, picture) stores one.
 */
export const libraryFiles = {
  get: (kind, id) => files.get(kind, id),
  put: (kind, id, file) => files.put(kind, id, file),
  remove: (kind, id) => files.remove(kind, id),
  drop: (kind, id) => files.drop(kind, id),
  cover: (kind, id) => files.cover(kind, id),
  keepCover: (kind, id, cover) => files.keepCover(kind, id, cover),
  ids: (kind) => files.ids(kind),
};

/** For tests, which have no IndexedDB. */
export function useLibraryFiles(other) {
  files = other || inBrowser;
}
