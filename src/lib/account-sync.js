/*
 * Keeps everything the same on all the computers where the learner signs in with the same Google
 * account: the library (books, PDFs and texts with the place in each, the bookmarks and the files
 * themselves), the settings, the connected sheet, the stories, the grammar notes, the practice, the
 * look of the readers and the translations of the sentence practice.
 *
 * It is all kept in a folder called "LingoLens" in the learner's own Google Drive: one small file
 * with the records of the account (see src/shared/account-merge.js for how computers are joined)
 * and one file for each book or PDF. Nothing goes anywhere else.
 *
 * The pages keep writing to chrome.storage and IndexedDB as before. This file compares what is stored
 * with what it saw last, so nothing else needs to know about syncing. It works the same way when
 * syncing is off or there is no connection: the changes are sent the next time.
 *
 * Not synced: the key of the AI service, which stays on the computer it was typed on, and what can be
 * made again at no cost (the cached words and covers). A setting that needs a permission of Chrome is
 * synced as a wish: it starts to work on a computer once the learner allows it in the popup there.
 * The words are in the sheet, and the streak and the review history in its progress tab.
 *
 * The learner decides for each book and PDF whether its file goes to Drive (the choice on the shelf, and the
 * sendFiles setting for those without a choice). The place, the bookmarks and the cover are shared either way.
 *
 * A learner who is short of space chooses to keep only the files of the books read last on a computer
 * (the keepFiles setting). The others stay on the shelf and in Drive, and are fetched again when opened.
 */
import '../shared/common.js';
import { ApiError, AuthError, getAccount } from './auth.js';
import * as drive from './drive.js';
import { libraryFiles } from './library-files.js';
import { withStorageLock } from './outbox.js';
import { disconnectSheet, isTemporaryFailure } from './vocabulary.js';
import { restorableSettings } from '../shared/backup.js';
import { joinRecords, makeState, noteChanges, readState, stableString, STATE_VERSION } from '../shared/account-merge.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

export const SYNC_KEY = 'accountSync'; // { seen, ready, unsent, stateId, folderId, sum }, see syncRecords
export const STATUS_KEY = 'accountSyncStatus'; // { syncedAt, error, fileError }, each error { code, message } or null, for the pages
export const FILES_KEY = 'syncFiles'; // { [id of a book or PDF]: { drive, size, name, type, kind, cover } }: its file in Drive, and its cover { drive, size } once one was made
export const COVERS_KEY = 'coversAt'; // when a cover last came from Drive, so an open library shows it
export const SEND_KEY = 'fileSync'; // { [id of a book or PDF]: 'on' or 'off' }: what the learner chose for its file. Without a choice the sendFiles setting decides
const UPLOADS_KEY = 'syncUploads'; // { [id]: address }: uploads that were started, to go on with them

const FOLDER_NAME = 'LingoLens';
const STATE_NAME = 'LingoLens sync data.json';
const SMALL_FILE_BYTES = 30 * 1024 * 1024; // smaller files are fetched at once, larger ones when the learner opens them
const OPENING_MS = 10 * 60_000; // a file fetched this short ago is being opened, and stays whatever the learner chose to keep
const UNDO_MS = 60_000; // a removed book stays in Drive this long, as the library offers to bring it back
const QUIET_MS = 30_000;
const FRESH_MS = 4000; // a page that asks for news this soon after the last answer gets that answer, as when a book is opened from the library

/* ---------- what is synced, and where each record is stored on this computer ---------- */

const time = (iso) => Date.parse(iso) || 0;

/* A list of items with an id, under one key of chrome.storage.local. The newest comes first, as the pages keep it. */
const LISTS = {
  book: { key: 'epubBooks', at: (book) => time(book.read || book.at) },
  pdf: { key: 'readerRecent', at: (pdf) => pdf.openedAt || 0 },
  text: { key: 'pastedTexts', at: (text) => time(text.at) },
  story: { key: 'stories', at: (story) => time(story.created) },
};
/* An object under one key, of which every entry is a record. */
const MAPS = { note: 'grammarNotes', gp: 'grammarPractice', file: FILES_KEY, fs: SEND_KEY, view: 'viewPrefs', tr: 'sentenceTranslations' };
/* Kinds of which a record is a list of answers that cost something to make. Two computers that added to it keep both. */
const JOINED = ['tr'];
/* A key that is one record. */
const WHOLE = ['sentencePractice', 'storyPrefs', 'linePractice'];
const SYNCED_SETTINGS = Object.keys(DEFAULT_SETTINGS).filter((name) => !['syncAccount', 'keepFiles', 'keepBooks'].includes(name)); // each is a choice for one computer
const bookmarksKey = (id) => `bookmarks-${id}`; // as in src/book/books.js

const LOCAL_KEYS = [...Object.values(LISTS).map((list) => list.key), ...Object.values(MAPS), ...WHOLE];
/** True when a change of chrome.storage is one of the things that are synced. */
export function touchesAccount(changes, area) {
  if (area === 'sync') return !!(changes.settings || changes.sheetConfig);
  return area === 'local' && Object.keys(changes).some((key) => LOCAL_KEYS.includes(key) || key.startsWith('bookmarks-'));
}

const split = (name) => {
  const at = name.indexOf(':');
  return at < 0 ? [name, ''] : [name.slice(0, at), name.slice(at + 1)];
};
const itemsOf = (value) => (Array.isArray(value) ? value.filter((item) => item && item.id != null) : []);
const entriesOf = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []);

/** Every record stored on this computer now, as a Map from its name to its value. */
async function readLocal(seen = {}) {
  const [local, { settings, sheetConfig }] = await Promise.all([chrome.storage.local.get(LOCAL_KEYS), chrome.storage.sync.get(['settings', 'sheetConfig'])]);
  const records = new Map();
  for (const [kind, list] of Object.entries(LISTS)) for (const item of itemsOf(local[list.key])) records.set(`${kind}:${item.id}`, item);
  for (const [kind, key] of Object.entries(MAPS)) for (const [id, value] of entriesOf(local[key])) if (value != null) records.set(`${kind}:${id}`, value);
  for (const key of WHOLE) if (local[key] != null) records.set(`one:${key}`, local[key]);

  const current = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  for (const name of SYNCED_SETTINGS) records.set(`set:${name}`, current[name]);
  if (sheetConfig) records.set('sheet', sheetConfig);

  // The bookmarks of each book are under a key of their own.
  const books = new Set(itemsOf(local[LISTS.book.key]).map((book) => String(book.id)));
  for (const name of Object.keys(seen)) if (name.startsWith('marks:')) books.add(split(name)[1]);
  const keys = [...books].map(bookmarksKey);
  const marks = keys.length ? await chrome.storage.local.get(keys) : {};
  for (const id of books) if (Array.isArray(marks[bookmarksKey(id)]) && marks[bookmarksKey(id)].length) records.set(`marks:${id}`, marks[bookmarksKey(id)]);
  return records;
}

/** Stores the records another computer changed. Only those records are touched, so what a page wrote meanwhile stays. */
function applyRecords(apply) {
  const groups = new Map();
  for (const record of apply) {
    const [kind, id] = split(record.name);
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push({ ...record, id });
  }
  return withStorageLock(async () => {
    for (const [kind, records] of groups) {
      if (LISTS[kind]) {
        const { key, at } = LISTS[kind];
        const { [key]: stored } = await chrome.storage.local.get(key);
        const byId = new Map(itemsOf(stored).map((item) => [String(item.id), item]));
        for (const { id, value, gone } of records) gone ? byId.delete(id) : byId.set(id, value);
        await chrome.storage.local.set({ [key]: [...byId.values()].sort((a, b) => at(b) - at(a)) });
      } else if (MAPS[kind]) {
        const key = MAPS[kind];
        const { [key]: stored } = await chrome.storage.local.get(key);
        const next = Object.fromEntries(entriesOf(stored));
        // What only this computer has in a joined record is seen as a change afterwards, and sent to the others.
        const joined = (mine, theirs) => (JOINED.includes(kind) && entriesOf(mine).length && entriesOf(theirs).length ? { ...mine, ...theirs } : theirs);
        for (const { id, value, gone } of records) gone ? delete next[id] : (next[id] = joined(next[id], value));
        await chrome.storage.local.set({ [key]: next });
      } else if (kind === 'one') {
        for (const { id, value, gone } of records) {
          if (!WHOLE.includes(id)) continue; // from a newer LingoLens
          await (gone ? chrome.storage.local.remove(id) : chrome.storage.local.set({ [id]: value }));
        }
      } else if (kind === 'marks') {
        for (const { id, value, gone } of records) await (gone ? chrome.storage.local.remove(bookmarksKey(id)) : chrome.storage.local.set({ [bookmarksKey(id)]: value }));
      } else if (kind === 'set') {
        const wanted = Object.fromEntries(records.filter((record) => !record.gone && SYNCED_SETTINGS.includes(record.id)).map((record) => [record.id, record.value]));
        const { settings } = await chrome.storage.sync.get('settings');
        await chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}), ...restorableSettings(wanted, DEFAULT_SETTINGS, { withPermission: true }) } });
      } else if (kind === 'sheet') {
        const [{ value, gone }] = records;
        if (gone) await disconnectSheet();
        else await chrome.storage.sync.set({ sheetConfig: value });
      }
    }
  });
}

/* ---------- this computer's notes about the sync ---------- */

async function readOwn() {
  const { [SYNC_KEY]: own } = await chrome.storage.local.get(SYNC_KEY);
  return { seen: {}, ready: false, unsent: false, stateId: '', folderId: '', sum: '', ...(own || {}) };
}
const saveOwn = (own) => chrome.storage.local.set({ [SYNC_KEY]: own });

async function setStatus(change) {
  const { [STATUS_KEY]: status } = await chrome.storage.local.get(STATUS_KEY);
  const next = { syncedAt: 0, error: null, fileError: null, ...(status || {}), ...change };
  if (stableString(next) !== stableString(status)) await chrome.storage.local.set({ [STATUS_KEY]: next });
}

/** A short reason for the learner, or null for a failure that passes by itself (no connection, Google busy). */
export function describeSyncFailure(err) {
  if (err instanceof AuthError) return { code: 'AUTH', message: 'Please sign in with Google again from the LingoLens popup, so your library can sync.' };
  if (isTemporaryFailure(err)) return null;
  if (err instanceof ApiError) {
    const text = `${err.reason} ${err.message}`.toLowerCase();
    if (err.status === 403 && /quota|storage/.test(text)) return { code: 'DRIVE_FULL', message: 'Your Google Drive is full, so some of your library could not be saved in it. Your books stay on this computer.' };
    if (err.status === 403 && /disabled|has not been used|accessnotconfigured/.test(text)) {
      return { code: 'API_DISABLED', message: 'The Google Drive API is not enabled for this extension yet. Please enable it in Google Cloud Console (see README.md).' };
    }
  }
  if (err?.code === 'NEWER') return { code: 'NEWER', message: err.message };
  return { code: 'SYNC', message: `Your library could not be synced: ${err?.message || err}` };
}

/* ---------- the folder and the file of records in Drive ---------- */

/** The id of the LingoLens folder, made when there is none. */
async function folderOf(own) {
  if (!own.folderId) own.folderId = (await drive.findMarked('folder'))[0]?.id || (await drive.createFolder(FOLDER_NAME));
  return own.folderId;
}

/** Runs a call that puts a file in the folder. When the learner deleted the folder, a new one is made and the call runs once more. */
async function inFolder(own, run) {
  try {
    return await run(await folderOf(own));
  } catch (err) {
    if (err?.status !== 404) throw err;
    own.folderId = '';
    return run(await folderOf(own));
  }
}

/** Reads the records of the account. Returns the content of the file, or null when the account has none yet. */
async function readRemote(own) {
  for (const known of [true, false]) {
    // Two computers that started at the same moment may each have made a file. Every computer uses the oldest one.
    if (!known || !own.stateId) own.stateId = (await drive.findMarked('state'))[0]?.id || '';
    if (!own.stateId) return null;
    try {
      return (await drive.readJsonFile(own.stateId)) || {};
    } catch (err) {
      if (err?.status !== 404 || !known) throw err;
      own.stateId = ''; // deleted in Drive: look for another one
    }
  }
  return null;
}

async function syncRecords({ force = false } = {}) {
  const own = await readOwn();
  const now = Date.now();
  const local = await readLocal(own.seen);
  // A setting that starts to be synced and was never changed here must not switch it off on the other computers.
  const untouched = (name, value) => name.startsWith('set:') && stableString(value) === stableString(DEFAULT_SETTINGS[split(name)[1]]);
  const noted = noteChanges(own.seen, local, now, { first: !own.ready, untouched });
  own.seen = noted.seen;
  own.unsent ||= noted.changed; // stays until Drive has it, also when this sync fails for lack of a connection
  await saveOwn(own); // kept before anything is sent, so a change keeps its time while there is no connection

  const { [STATUS_KEY]: status } = await chrome.storage.local.get(STATUS_KEY);
  const nothingToSend = own.ready && !own.unsent;
  if (nothingToSend && !status?.error && now - (status?.syncedAt || 0) < (force ? FRESH_MS : QUIET_MS)) return { cached: true, applied: [] };

  // Nothing to send: one small question tells whether another computer wrote since. Mostly none did, and the file is not fetched.
  let sum = '';
  if (nothingToSend && own.stateId) {
    sum = await drive.fileChecksum(own.stateId).catch((err) => {
      if (err?.status === 404) return ''; // deleted in Drive: readRemote looks for another one
      throw err;
    });
    if (sum && sum === own.sum) return { synced: true, applied: [] };
  }

  const file = await readRemote(own);
  if (file?.version > STATE_VERSION) throw Object.assign(new Error('Another computer uses a newer version of LingoLens. Please update LingoLens on this computer to sync again.'), { code: 'NEWER' });
  const joined = joinRecords(own.seen, local, readState(file), now);
  if (joined.apply.length) await applyRecords(joined.apply);
  if (joined.send) {
    if (!own.stateId) own.stateId = await inFolder(own, (folderId) => drive.createJsonFile(STATE_NAME, 'state', folderId));
    sum = await drive.writeJsonFile(own.stateId, makeState(joined.items));
  }
  // The file as this computer knows it. Without a fingerprint the next sync fetches it, which is always right.
  await saveOwn({ ...own, seen: joined.seen, ready: true, unsent: false, sum });
  return { synced: true, applied: joined.apply.map((record) => record.name) };
}

/* ---------- the files of the books and PDFs ---------- */

const FILE_TYPES = { book: 'application/epub+zip', pdf: 'application/pdf' };

/** The books and PDFs of the library whose file LingoLens keeps: [{ kind, id, name, at }], where at is when it was read last. */
async function keptEntries() {
  const { epubBooks, readerRecent } = await chrome.storage.local.get(['epubBooks', 'readerRecent']);
  return [
    ...itemsOf(epubBooks).map((book) => ({ kind: 'book', id: String(book.id), name: `${String(book.title || 'Book').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120) || 'Book'}.epub`, at: LISTS.book.at(book) })),
    ...itemsOf(readerRecent).filter((pdf) => pdf.kind === 'local').map((pdf) => ({ kind: 'pdf', id: String(pdf.id), name: pdf.name || 'Document.pdf', at: LISTS.pdf.at(pdf) })),
  ];
}

const readFiles = async () => (await chrome.storage.local.get(FILES_KEY))[FILES_KEY] || {};
const changeFiles = (change) =>
  withStorageLock(async () => {
    const next = { ...(await readFiles()) };
    change(next);
    await chrome.storage.local.set({ [FILES_KEY]: next });
  });

async function changeUploads(change) {
  const { [UPLOADS_KEY]: uploads = {} } = await chrome.storage.local.get(UPLOADS_KEY);
  change(uploads);
  await (Object.keys(uploads).length ? chrome.storage.local.set({ [UPLOADS_KEY]: uploads }) : chrome.storage.local.remove(UPLOADS_KEY));
}

async function sendFile(own, { kind, id, name }, file) {
  const { [UPLOADS_KEY]: uploads = {} } = await chrome.storage.local.get(UPLOADS_KEY);
  const send = (folderId, session) =>
    drive.uploadFile(file, {
      name,
      folderId,
      session,
      onSession: (address) => changeUploads((all) => (all[id] = address)),
      onPiece: () => chrome.storage.local.get(UPLOADS_KEY), // any call to Chrome keeps the worker awake during a long upload
    });
  const driveId = await inFolder(own, (folderId) => send(folderId, uploads[id] || ''));
  await changeUploads((all) => delete all[id]);
  // The name and the size are kept as they were on the first computer: the PDF reader knows a PDF by them.
  await changeFiles((all) => (all[id] = { drive: driveId, size: file.size, name: file.name || name, type: file.type || FILE_TYPES[kind], kind }));
}

const fetching = new Map(); // id -> the promise of a file being fetched, so it is never fetched twice at once
const fetchedAt = new Map(); // id -> when its file was fetched, see OPENING_MS

/** Fetches the file of a book or PDF from Drive and keeps it on this computer. Returns false when Drive has none. */
function fetchFile(id) {
  if (!fetching.has(id)) {
    fetching.set(
      id,
      (async () => {
        const about = (await readFiles())[id];
        if (!about?.drive || !FILE_TYPES[about.kind]) return false;
        if (await libraryFiles.get(about.kind, id)) return true;
        let blob;
        try {
          blob = await drive.downloadFile(about.drive, about.size, { type: about.type || FILE_TYPES[about.kind], onPiece: () => chrome.storage.local.get(UPLOADS_KEY) });
        } catch (err) {
          if (err?.status !== 404) throw err;
          // Deleted in Drive. Forgetting it makes a computer that still has the file send it again.
          await changeFiles((all) => delete all[id]);
          return false;
        }
        await libraryFiles.put(about.kind, id, new File([blob], about.name || id, { type: blob.type }));
        fetchedAt.set(id, Date.now());
        return true;
      })().finally(() => fetching.delete(id))
    );
  }
  return fetching.get(id);
}

/** The ids of the books and PDFs whose file stays on this computer, or null when the learner keeps them all. */
let keptAs; // the choice the last round of the files worked with, so a new choice is carried out at once
const keepChoice = async () => String({ ...DEFAULT_SETTINGS, ...((await chrome.storage.sync.get('settings')).settings || {}) }.keepFiles);
async function idsToKeep(entries) {
  keptAs = await keepChoice();
  const count = Number(keptAs);
  if (!(count >= 1)) return null;
  return new Set([...entries].sort((a, b) => b.at - a.at).slice(0, count).map((entry) => entry.id));
}

/**
 * Tells for the id of a book or PDF whether the learner wants its file in Drive. Without a choice the setting
 * decides, and a file that is in Drive already stays there: only the learner's own "off" takes a file out.
 */
async function sendChoice(known) {
  const [{ [SEND_KEY]: chosen = {} }, { settings }] = await Promise.all([chrome.storage.local.get(SEND_KEY), chrome.storage.sync.get('settings')]);
  const byDefault = !!{ ...DEFAULT_SETTINGS, ...(settings || {}) }.sendFiles;
  return (id) => (chosen[id] ? chosen[id] === 'on' : byDefault || !!known[id]);
}

/**
 * Sends the files Drive does not have yet, fetches the small ones this computer does not have, and
 * tidies up after a book was removed. Only the files the learner wants in Drive are sent, and one that is
 * no longer wanted there leaves Drive from a computer that has it. The covers go the same way, all of them. For a learner who keeps only the books read last, no file is
 * fetched before its book is opened, and the files of the other books leave this computer once Drive
 * is seen to hold them. Returns true when the list of files in Drive changed.
 * A file that fails does not stop the others. The first failure is thrown at the end.
 * It runs next to the syncing of the records and never holds it up, as a large book takes minutes.
 */
async function syncFiles() {
  const own = await readOwn();
  const folderBefore = own.folderId;
  const known = await readFiles();
  const before = JSON.stringify(known);
  const entries = await keptEntries();
  const here = {};
  for (const kind of Object.keys(FILE_TYPES)) here[kind] = new Set((await libraryFiles.ids(kind).catch(() => [])).map(String));
  const keep = await idsToKeep(entries);
  const wanted = await sendChoice(known);
  const live = new Set(entries.map((entry) => `${entry.kind}:${entry.id}`));
  const removedLongAgo = (name) => own.seen[name]?.gone && Date.now() - own.seen[name].at > UNDO_MS;
  let failure = null;
  const attempt = async (task) => {
    try {
      await task();
    } catch (err) {
      failure ||= err;
    }
  };

  for (const entry of entries) {
    const about = known[entry.id];
    const kept = here[entry.kind].has(entry.id);
    if (!wanted(entry.id)) {
      // Taken out of Drive by a computer that has the file, so the only copy is never the one that goes.
      if (about && kept) {
        await attempt(async () => {
          await drive.binFile(about.drive);
          if (about.cover?.drive) await drive.binFile(about.cover.drive);
          await changeFiles((all) => delete all[entry.id]);
        });
      }
    } else if (!about && kept) {
      const file = await libraryFiles.get(entry.kind, entry.id).catch(() => null);
      if (file) await attempt(() => sendFile(own, entry, file));
    } else if (about && !kept && !keep && about.size <= SMALL_FILE_BYTES) await attempt(() => fetchFile(entry.id));
  }

  // The covers are small, so every computer has them all, also of a book whose file it does not keep or has not fetched yet.
  let covered = false;
  for (const [entry, about] of entries.map((entry) => [entry, known[entry.id]])) {
    if (!about?.drive || !wanted(entry.id)) continue; // a book that was sent in this round has its cover sent in the next
    await attempt(async () => {
      const mine = await libraryFiles.cover(entry.kind, entry.id);
      const made = mine instanceof Blob && mine.size > 0;
      if (!about.cover && made) {
        const id = await inFolder(own, (folderId) => drive.uploadFile(mine, { name: `${entry.name}.jpg`, mark: 'cover', folderId }));
        await changeFiles((all) => all[entry.id] && (all[entry.id].cover = { drive: id, size: mine.size }));
      } else if (about.cover?.drive && !made) {
        const cover = await drive.downloadFile(about.cover.drive, about.cover.size, { type: 'image/jpeg' }).catch((err) => {
          if (err?.status !== 404) throw err;
          return null; // deleted in Drive: a computer that has the cover sends it again
        });
        if (cover) await libraryFiles.keepCover(entry.kind, entry.id, cover);
        else await changeFiles((all) => all[entry.id] && delete all[entry.id].cover);
        covered ||= !!cover;
      }
    });
  }
  if (covered) await chrome.storage.local.set({ [COVERS_KEY]: Date.now() });

  // Making room: a file that was just sent is among them, so the list of files is read again.
  const sent = keep ? await readFiles() : {};
  for (const entry of keep ? entries : []) {
    const about = sent[entry.id];
    if (keep.has(entry.id) || !about?.drive || !here[entry.kind].has(entry.id)) continue;
    if (fetching.has(entry.id) || Date.now() - (fetchedAt.get(entry.id) || 0) < OPENING_MS) continue;
    await attempt(async () => {
      if (await drive.holdsFile(about.drive, about.size)) return libraryFiles.drop(entry.kind, entry.id);
      // Deleted in Drive: the file stays here. Forgetting the one in Drive makes the next round send it again.
      await changeFiles((all) => delete all[entry.id]);
    });
  }

  // A book that was removed: its file leaves Drive, and this computer when another computer removed it.
  for (const [id, about] of Object.entries(await readFiles())) {
    if (live.has(`${about.kind}:${id}`) || !removedLongAgo(`${about.kind}:${id}`)) continue;
    await attempt(async () => {
      await drive.binFile(about.drive);
      if (about.cover?.drive) await drive.binFile(about.cover.drive);
      await changeFiles((all) => delete all[id]);
    });
  }
  for (const kind of Object.keys(FILE_TYPES)) {
    for (const id of here[kind]) {
      if (!live.has(`${kind}:${id}`) && own.seen[`${kind}:${id}`]?.gone) await libraryFiles.remove(kind, id).catch(() => {});
    }
  }

  // Kept between two syncs of the records, so neither loses what the other noted.
  if (own.folderId !== folderBefore) await inLine(async () => saveOwn({ ...(await readOwn()), folderId: own.folderId }));
  if (failure) throw failure;
  return JSON.stringify(await readFiles()) !== before;
}

/* ---------- what the background calls ---------- */

async function isOn() {
  const [account, { settings }] = await Promise.all([getAccount(), chrome.storage.sync.get('settings')]);
  return !!account && { ...DEFAULT_SETTINGS, ...(settings || {}) }.syncAccount;
}

async function syncOnce(options) {
  if (!(await isOn())) return { skipped: true, applied: [] };
  try {
    const result = await syncRecords(options);
    if (result.cached) {
      if (options?.files !== false && (await keepChoice()) !== keptAs) syncFilesSoon();
      return result;
    }
    await setStatus({ syncedAt: Date.now(), error: null });
    if (options?.files !== false) syncFilesSoon();
    return result;
  } catch (err) {
    const error = describeSyncFailure(err);
    if (error) await setStatus({ error });
    throw err;
  }
}

/* One sync of the records at a time. */
let running = Promise.resolve();
function inLine(task) {
  const run = running.then(task);
  running = run.catch(() => {});
  return run;
}

/* One round of the files at a time, so this computer never sends the same file twice. A round that was asked for meanwhile follows. */
let filing = null;
let fileAgain = false;
function syncFilesSoon() {
  if (filing) {
    fileAgain = true;
    return;
  }
  filing = (async () => {
    do {
      fileAgain = false;
      try {
        // A file that was sent is a new record, so the records are synced once more to tell the other computers.
        // It starts no round of its own: a file that keeps failing must not keep both going.
        if (await syncFiles()) await syncAccount({ force: true, files: false }).catch(() => {});
        await setStatus({ fileError: null });
      } catch (err) {
        await setStatus({ fileError: describeSyncFailure(err) }).catch(() => {}); // tried again with the next sync
      }
    } while (fileAgain);
  })().finally(() => {
    filing = null;
  });
}

/** Resolves once no file is being sent or fetched. */
export const filesSettled = () => filing || Promise.resolve();

/**
 * Sends what changed on this computer to the learner's Drive and stores what changed on the others.
 * Resolves with { applied }, the names of the records another computer changed, or { skipped } when
 * nobody is signed in or syncing is off. Rejects when Google cannot be reached: the changes then wait.
 * With force: true Drive is asked even when nothing changed here. The files of books and PDFs follow by
 * themselves afterwards (filesSettled).
 */
export function syncAccount(options) {
  return inLine(() => syncOnce(options));
}

/** Fetches a book or PDF another computer added, for the page that wants to open it. Returns false when it cannot be had. */
export async function fetchLibraryFile(id) {
  if (!(await isOn())) return false;
  if (!(await readFiles())[id]) await syncAccount({ force: true }).catch(() => {});
  return fetchFile(String(id));
}
