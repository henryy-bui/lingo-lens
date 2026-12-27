/*
 * Vocabulary database on top of a Google Sheet.
 *
 * One row per word or phrase. When a word that already exists is saved again, the new
 * example is appended to the Example cell of that same row (one example per line)
 * instead of creating a second row.
 */
import '../shared/common.js';
import '../shared/vocab-cache.js';
import { ApiError, AuthError, getAccount } from './auth.js';
import * as api from './sheets.js';
import { STATUS_LABELS, normalizeDate, normalizeEase, normalizeLapses, normalizeInterval, normalizeStatus } from '../shared/srs.js';
import { PROGRESS_TAB } from '../shared/progress-merge.js';
import { addToOutbox, overlayOutbox, readOutbox, removeFromOutbox, setOutboxError, withStorageLock } from './outbox.js';

const { normalizeTerm, normalizeSentence, formatIpa } = globalThis.LV;
const cache = globalThis.LVVocab; // the cached words, in buckets (src/shared/vocab-cache.js)

/* Columns every vocabulary sheet gets. */
export const FIELDS = ['word', 'meaning', 'type', 'example', 'source', 'added'];
/* The pronunciation in the International Phonetic Alphabet. A sheet made before it existed gets the
 * column the first time a word is saved with its IPA, so sheets are not changed for nothing. */
export const IPA_FIELD = 'ipa';
/* Review columns. They are only added to the sheet the first time a word is reviewed or marked as known. */
export const REVIEW_FIELDS = ['status', 'due', 'interval', 'ease'];
/* How many times a learned word was forgotten. The column is only added with the first lapse. */
export const LAPSES_FIELD = 'lapses';
const ALL_FIELDS = [...FIELDS, IPA_FIELD, ...REVIEW_FIELDS, LAPSES_FIELD];
/* The columns of a new sheet, with the IPA next to the word. */
const NEW_SHEET_FIELDS = ['word', IPA_FIELD, 'meaning', 'type', 'example', 'source', 'added'];

export const DEFAULT_HEADERS = {
  word: 'Word',
  ipa: 'IPA',
  meaning: 'Meaning',
  type: 'Type',
  example: 'Example',
  source: 'Source',
  added: 'Date Added',
  status: 'Status',
  due: 'Next Review',
  interval: 'Interval (days)',
  ease: 'Ease',
  lapses: 'Lapses',
};

/* How many examples and sources the local cache keeps per word, for review cards. */
const CACHED_EXAMPLES = 3;
const CACHED_EXAMPLE_LENGTH = 300;

const COLUMN_WIDTHS = [170, 140, 240, 120, 420, 300, 110];

/* Header names we recognise, in English, Vietnamese, Japanese and Korean. */
const ALIASES = {
  word: ['word', 'words', 'vocabulary', 'vocab', 'term', 'english', 'phrase', 'collocation', 'expression', 'từ', 'từ vựng', 'từ mới', '単語', '語彙', '단어', '어휘'],
  ipa: ['ipa', 'phonetic', 'phonetics', 'pronunciation', 'transcription', 'phiên âm', 'cách phát âm', 'phát âm', '発音', '発音記号', '발음', '발음 기호', '발음기호'],
  meaning: ['meaning', 'meanings', 'definition', 'definitions', 'translation', 'vietnamese', 'nghĩa', 'ý nghĩa', 'định nghĩa', '意味', '뜻', '의미'],
  type: ['type', 'word type', 'part of speech', 'pos', 'word class', 'class', 'loại', 'loại từ', 'từ loại', '品詞', '품사'],
  example: ['example', 'examples', 'example sentence', 'example sentences', 'sentence', 'sentences', 'context', 'ví dụ', 'câu ví dụ', '例文', '예문'],
  source: ['source', 'sources', 'link', 'links', 'video', 'url', 'nguồn', '出典', '출처'],
  added: ['date added', 'added', 'added on', 'date', 'created', 'created at', 'ngày', 'ngày thêm', '追加日', '추가일'],
  status: ['status', 'state', 'progress', 'trạng thái', '状態', '상태'],
  due: ['next review', 'next review date', 'review date', 'due', 'due date', 'ôn tập', 'ngày ôn', '次の復習', '복습일'],
  interval: ['interval', 'interval days', 'interval (days)', 'khoảng cách', '間隔', '간격'],
  ease: ['ease', 'ease factor', 'độ dễ', '易しさ', '난이도'],
  lapses: ['lapses', 'lapse', 'times forgotten', 'forgotten', 'số lần quên', '忘れた回数', '잊은 횟수'],
};

export class VocabError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'VocabError';
    this.code = code;
    Object.assign(this, details);
  }
}

/**
 * LingoLens only reaches the sheets it created and the ones the learner chose in Google's file
 * picker (the drive.file scope). Google answers 404, or 403, for any other sheet, so reading one
 * of those means the learner has to choose the sheet in the picker first.
 */
function isAccessError(err) {
  if (!(err instanceof ApiError) || (err.status !== 403 && err.status !== 404)) return false;
  const text = `${err.reason} ${err.message}`.toLowerCase();
  return !(text.includes('service_disabled') || text.includes('has not been used') || text.includes('is disabled'));
}

const needAccess = (spreadsheetId) =>
  new VocabError(
    'NEED_ACCESS',
    'LingoLens needs your permission to open this Google Sheet. Choose it in the Google window that opens from the LingoLens popup, or connect another sheet.',
    { spreadsheetId }
  );

export function normalizeHeader(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const ALIAS_SETS = Object.fromEntries(
  Object.entries(ALIASES).map(([field, names]) => [field, new Set(names.map(normalizeHeader))])
);

/** Maps each field to a column index based on the header row. Unknown fields are left out. */
export function resolveColumns(headerRow) {
  const headers = (headerRow || []).map(normalizeHeader);
  const columns = {};
  const used = new Set();
  for (const field of ALL_FIELDS) {
    const index = headers.findIndex((h, i) => h && !used.has(i) && ALIAS_SETS[field].has(h));
    if (index >= 0) {
      columns[field] = index;
      used.add(index);
    }
  }
  return columns;
}

const cell = (row, index) => (index == null ? '' : String(row?.[index] ?? '').trim());

const splitLines = (value) =>
  String(value ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

const sheetKey = (config) => `${config.spreadsheetId}:${config.sheetId}`;

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* ---------- config and cache ---------- */

export async function getConfig() {
  const { sheetConfig } = await chrome.storage.sync.get('sheetConfig');
  return sheetConfig || null;
}

async function saveConfig(config) {
  await chrome.storage.sync.set({ sheetConfig: config });
}

export async function disconnectSheet() {
  await chrome.storage.sync.remove('sheetConfig');
  await cache.clear();
}

/* ---------- which Google account the stored data belongs to ---------- */

const OWNER_KEY = 'dataOwner'; // chrome.storage.local: email of the account the sheet link and words belong to
const ACCOUNT_DATA = { sync: ['sheetConfig'], local: [...cache.ALL_KEYS, 'outbox'] };

/* The progress of an account that is not signed in now, by email. It comes back when that account signs in again. */
const PARKED_KEY = 'parkedProgress';
const PROGRESS_DATA = ['reviewLog', 'reviewHistory', 'progressSync'];
/* What this computer remembers about syncing with the account's Drive (src/lib/account-sync.js). */
const SYNC_NOTES = ['accountSync', 'accountSyncStatus', 'syncFiles', 'syncUploads'];

const sameEmail = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

/**
 * Called after every sign in. The sheet link, the cached words, changes still waiting to be sent
 * and today's review count belong to one Google account. When a different account signs in they
 * are removed from this browser, so the new account starts fresh and never writes to the previous
 * account's sheet. The words themselves stay safe in that account's Google Sheet. Its streak and review
 * history may not be in a sheet, so they are set aside for when that account signs in again.
 *
 * The owner is recorded in this browser and also inside the sheet link, which Chrome syncs to the
 * learner's other computers. When neither says who the data belongs to (for example it was left by
 * an older version after signing out), it cannot be trusted to be this account's, so it is removed.
 * Settings (language, highlighting and so on) are kept. Returns true when data was removed.
 */
export function claimDataFor(email) {
  const me = String(email || '').toLowerCase();
  return withStorageLock(async () => {
    const [{ [OWNER_KEY]: localOwner }, { sheetConfig }] = await Promise.all([
      chrome.storage.local.get(OWNER_KEY),
      chrome.storage.sync.get('sheetConfig'),
    ]);
    const owner = localOwner || sheetConfig?.owner || '';
    const reset = owner ? !sameEmail(owner, me) : await hasAccountData();
    if (reset) {
      const { [PARKED_KEY]: parked = {}, ...progress } = await chrome.storage.local.get([PARKED_KEY, ...PROGRESS_DATA]);
      await chrome.storage.sync.remove(ACCOUNT_DATA.sync);
      // The library stays on this computer and joins the account that signs in now.
      await chrome.storage.local.remove([...ACCOUNT_DATA.local, ...PROGRESS_DATA, ...SYNC_NOTES]);
      if (Object.keys(progress).length) parked[String(owner).toLowerCase() || 'unknown'] = progress;
      const { [me]: mine, ...rest } = parked;
      if (mine || Object.keys(rest).length) await chrome.storage.local.set({ ...mine, [PARKED_KEY]: rest });
    } else if (sheetConfig && !sheetConfig.owner) {
      await saveConfig({ ...sheetConfig, owner: me });
    }
    await chrome.storage.local.set({ [OWNER_KEY]: me });
    return reset;
  });
}

async function hasAccountData() {
  const [sync, local] = await Promise.all([chrome.storage.sync.get(ACCOUNT_DATA.sync), chrome.storage.local.get(ACCOUNT_DATA.local)]);
  return Object.keys(sync).length > 0 || Object.keys(local).length > 0;
}

/**
 * Versions before 0.6 did not record the owner. While someone is signed in, that account is taken
 * as the owner, and the sheet link is marked with it so other computers know too.
 */
export function rememberDataOwner(email) {
  if (!email) return Promise.resolve();
  const me = String(email).toLowerCase();
  return withStorageLock(async () => {
    const [{ [OWNER_KEY]: owner }, { sheetConfig }] = await Promise.all([
      chrome.storage.local.get(OWNER_KEY),
      chrome.storage.sync.get('sheetConfig'),
    ]);
    if (!owner) await chrome.storage.local.set({ [OWNER_KEY]: me });
    if (sheetConfig && !sheetConfig.owner && sameEmail(owner || me, me)) await saveConfig({ ...sheetConfig, owner: me });
  });
}

const clip = (text) => (text.length > CACHED_EXAMPLE_LENGTH ? `${text.slice(0, CACHED_EXAMPLE_LENGTH - 1)}…` : text);

/** With full: true every example and source is kept as written (for export). The cache keeps the last few. */
export function buildEntries(rows, columns, { full = false } = {}) {
  const entries = [];
  rows.forEach((row, i) => {
    const word = cell(row, columns.word);
    const key = normalizeTerm(word);
    if (!key) return;
    const examples = splitLines(cell(row, columns.example));
    entries.push({
      key,
      word,
      ipa: cell(row, columns.ipa),
      meaning: cell(row, columns.meaning),
      type: cell(row, columns.type),
      examples: examples.length,
      examplesText: full ? examples : examples.slice(-CACHED_EXAMPLES).map(clip),
      sources: full ? splitLines(cell(row, columns.source)) : splitLines(cell(row, columns.source)).slice(-CACHED_EXAMPLES),
      added: normalizeDate(cell(row, columns.added)) || cell(row, columns.added),
      status: normalizeStatus(cell(row, columns.status)),
      due: normalizeDate(cell(row, columns.due)),
      interval: normalizeInterval(cell(row, columns.interval)),
      ease: normalizeEase(cell(row, columns.ease)),
      lapses: normalizeLapses(cell(row, columns.lapses)),
      row: i + 2,
    });
  });
  return entries;
}

/** Stores the words for highlighting and review, with any changes still waiting in the outbox on top. */
function cacheVocabulary(config, rows, columns) {
  return withStorageLock(async () => {
    const key = sheetKey(config);
    const { items } = await readOutbox();
    const entries = overlayOutbox(buildEntries(rows, columns), items, key);
    // A sign in with another account may have removed this sheet while it was being read.
    const current = await getConfig();
    if (!current || sheetKey(current) !== key) return entries;
    await cache.replace({ sheetKey: key, loadedAt: Date.now(), entries });
    return entries;
  });
}

/** Changes one cached word straight away, before the sheet is updated. */
export function patchCachedEntry(key, fields) {
  return withStorageLock(async () => {
    const [entry] = await cache.patch(new Map([[key, fields]]));
    return entry || null;
  });
}

/** Shows a change that is waiting in the outbox in the cache, so the word is highlighted at once. */
function overlayCached(config, items) {
  return withStorageLock(async () => {
    const key = sheetKey(config);
    await cache.update(key, (entries) => overlayOutbox(entries, items, key));
  });
}

/* ---------- reading the sheet ---------- */

async function readValues(config) {
  try {
    return await api.getValues(config.spreadsheetId, api.quoteSheet(config.sheetTitle));
  } catch (err) {
    if (isAccessError(err)) throw needAccess(config.spreadsheetId);
    // A 400 here usually means the tab was renamed. Look it up again by its stable sheetId.
    if (!(err instanceof ApiError) || err.status !== 400) throw err;
    const meta = await api.getSpreadsheet(config.spreadsheetId);
    const tab = (meta.sheets || []).map((s) => s.properties).find((p) => p.sheetId === config.sheetId);
    if (!tab) {
      throw new VocabError('TAB_MISSING', `The tab you connected no longer exists in "${meta.properties?.title || 'your spreadsheet'}". Please connect the sheet again.`);
    }
    if (tab.title === config.sheetTitle) throw err;
    config.sheetTitle = tab.title;
    await saveConfig(config);
    return api.getValues(config.spreadsheetId, api.quoteSheet(config.sheetTitle));
  }
}

/** Makes sure row 1 has the headers we need. Writes default headers into an empty tab. */
async function ensureColumns(config, headerRow, required = FIELDS) {
  const tab = api.quoteSheet(config.sheetTitle);
  const isEmpty = !headerRow.some((h) => String(h ?? '').trim());

  if (isEmpty) {
    const fields = [...NEW_SHEET_FIELDS, ...required.filter((f) => !NEW_SHEET_FIELDS.includes(f))];
    const headers = fields.map((f) => DEFAULT_HEADERS[f]);
    await api.batchUpdateValues(config.spreadsheetId, [
      { range: `${tab}!A1:${api.colLetter(headers.length - 1)}1`, values: [headers] },
    ]);
    return { columns: Object.fromEntries(fields.map((f, i) => [f, i])), added: fields };
  }

  const columns = resolveColumns(headerRow);
  if (columns.word == null) {
    throw new VocabError(
      'NO_WORD_COLUMN',
      `I could not find a "Word" column in row 1 of the "${config.sheetTitle}" tab. Please add a header called Word, or connect an empty tab.`
    );
  }

  const missing = required.filter((f) => columns[f] == null);
  if (missing.length) {
    let next = headerRow.length;
    const updates = missing.map((field) => {
      columns[field] = next;
      const range = `${tab}!${api.colLetter(next)}1`;
      next += 1;
      return { range, values: [[DEFAULT_HEADERS[field]]] };
    });
    await api.batchUpdateValues(config.spreadsheetId, updates);
  }
  return { columns, added: missing };
}

async function readSheet(config, required = FIELDS) {
  const values = await readValues(config);
  const { columns, added } = await ensureColumns(config, values[0] || [], required);
  return { rows: values.slice(1), columns, added };
}

/* ---------- public operations ---------- */

export async function connectSheet(input) {
  const parsed = api.parseSheetUrl(input);
  if (!parsed) {
    throw new VocabError('BAD_URL', 'That does not look like a Google Sheets link. It should look like https://docs.google.com/spreadsheets/d/...');
  }

  let meta;
  try {
    meta = await api.getSpreadsheet(parsed.spreadsheetId);
  } catch (err) {
    throw isAccessError(err) ? needAccess(parsed.spreadsheetId) : err;
  }
  const tabs = (meta.sheets || []).map((s) => s.properties).sort((a, b) => a.index - b.index);
  const tab = (parsed.gid != null && tabs.find((t) => t.sheetId === parsed.gid)) || tabs.find((t) => t.title !== PROGRESS_TAB) || tabs[0];
  if (!tab) throw new VocabError('NO_TAB', 'This spreadsheet has no tabs.');

  const config = {
    spreadsheetId: parsed.spreadsheetId,
    spreadsheetTitle: meta.properties?.title || 'Untitled spreadsheet',
    sheetId: tab.sheetId,
    sheetTitle: tab.title,
    url: `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId}/edit#gid=${tab.sheetId}`,
    owner: String((await getAccount())?.email || '').toLowerCase(),
  };

  const { rows, columns, added } = await readSheet(config);
  await saveConfig(config);
  const entries = await cacheVocabulary(config, rows, columns);
  return { config, count: entries.length, addedColumns: added.map((f) => DEFAULT_HEADERS[f]) };
}

/** Connects a spreadsheet chosen in Google's file picker, by its id. */
export async function connectSpreadsheetId(spreadsheetId) {
  if (!/^[a-zA-Z0-9_-]+$/.test(String(spreadsheetId || ''))) throw new VocabError('BAD_ID', 'Google did not return a sheet. Please try again.');
  return connectSheet(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`);
}

export async function createVocabularySheet() {
  const created = await api.createSpreadsheet({
    title: 'LingoLens Vocabulary',
    tabTitle: 'Vocabulary',
    headers: NEW_SHEET_FIELDS.map((f) => DEFAULT_HEADERS[f]),
    columnWidths: COLUMN_WIDTHS,
  });
  return connectSheet(created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`);
}

export async function refreshVocabulary({ maxAgeMs = 0 } = {}) {
  const config = await getConfig();
  if (!config) return { count: 0, skipped: true };
  if (maxAgeMs > 0) {
    const meta = await cache.readMeta();
    if (meta && meta.sheetKey === sheetKey(config) && Date.now() - meta.loadedAt < maxAgeMs) {
      return { count: meta.count, cached: true };
    }
  }
  const { rows, columns } = await readSheet(config);
  const entries = await cacheVocabulary(config, rows, columns);
  return { count: entries.length };
}

/* Saves and syncs run one at a time so two quick saves of the same new word cannot create two rows. */
let sheetQueue = Promise.resolve();

function inSheetQueue(task) {
  const run = sheetQueue.then(task);
  sheetQueue = run.catch(() => {});
  return run;
}

/**
 * True when a failure is temporary: no internet, Google busy, or the sign in expired.
 * Those changes are kept in the outbox. Other failures (no access, no Word column) are shown to the learner.
 */
export function isTemporaryFailure(err) {
  if (err instanceof AuthError) return true;
  if (err instanceof TypeError) return true; // fetch() rejects with TypeError when there is no connection
  if (err instanceof ApiError) return err.status === 408 || err.status === 429 || err.status >= 500;
  return false;
}

/** A short, friendly reason for the popup, stored with the outbox. */
export function describeFailure(err) {
  if (err instanceof AuthError) return { code: 'AUTH', message: 'Please sign in with Google again from the LingoLens popup.' };
  if (err instanceof TypeError) return { code: 'OFFLINE', message: 'LingoLens could not reach Google. Please check your internet connection.' };
  if (err instanceof ApiError && (err.status === 429 || err.status >= 500 || err.status === 408)) {
    return { code: 'BUSY', message: 'Google Sheets is busy right now. LingoLens will try again shortly.' };
  }
  if (err instanceof ApiError && err.status === 403) {
    return { code: 'FORBIDDEN', message: 'Your Google account does not have edit access to this spreadsheet.' };
  }
  return { code: err?.code || 'ERROR', message: err?.message || String(err) };
}

function cleanInput(input) {
  return {
    word: String(input?.word ?? '').replace(/\s+/g, ' ').trim(),
    ipa: formatIpa(input?.ipa),
    meaning: String(input?.meaning ?? '').trim(),
    type: String(input?.type ?? '').trim(),
    example: String(input?.example ?? '').replace(/\s+/g, ' ').trim(),
    source: String(input?.source ?? '').trim(),
    // Set when the learner unlocked the saved meaning with Edit. Then meaning and type replace the saved ones.
    overwrite: input?.overwrite === true,
  };
}

export function saveEntry(input) {
  return inSheetQueue(async () => {
    const config = await getConfig();
    if (!config) throw new VocabError('NO_SHEET', 'Please connect your Google Sheet in the LingoLens popup first.');
    const entry = cleanInput(input);
    if (!normalizeTerm(entry.word)) throw new VocabError('EMPTY', 'Please enter a word or phrase.');

    try {
      // Older changes go first, so the sheet receives everything in the order it happened.
      const backlog = await flushUnlocked();
      if (backlog.failed) throw backlog.failed;
      return await doSaveEntry(config, entry);
    } catch (err) {
      if (!isTemporaryFailure(err)) throw err;
      const item = await addToOutbox({ sheetKey: sheetKey(config), kind: 'save', entry });
      await setOutboxError(describeFailure(err));
      await overlayCached(config, [item]);
      return { status: 'queued', reason: err instanceof AuthError ? 'auth' : 'offline', word: entry.word, ipa: entry.ipa, meaning: entry.meaning, type: entry.type };
    }
  });
}

/**
 * Writes one word to the sheet. sheet: rows and columns read just before, so several waiting words
 * can share one read. With cache: false the cached words are left for the caller to update.
 */
async function doSaveEntry(config, { word, ipa = '', meaning, type, example, source, overwrite = false }, { sheet = null, cache = true } = {}) {
  const key = normalizeTerm(word);

  // Always read the live sheet so edits made directly in Google Sheets are respected.
  const { rows, columns } = sheet || (await readSheet(config, ipa ? [...FIELDS, IPA_FIELD] : FIELDS));
  const tab = api.quoteSheet(config.sheetTitle);
  const at = (col, rowNumber) => `${tab}!${api.colLetter(col)}${rowNumber}`;
  const index = rows.findIndex((row) => normalizeTerm(cell(row, columns.word)) === key);

  let result;
  if (index >= 0) {
    const rowNumber = index + 2;
    const row = rows[index];
    const examples = splitLines(cell(row, columns.example));
    const target = normalizeSentence(example);
    const alreadySaved = !example || examples.some((line) => normalizeSentence(line) === target);
    const updates = [];

    if (!alreadySaved) {
      examples.push(example);
      row[columns.example] = examples.join('\n');
      updates.push({ range: at(columns.example, rowNumber), values: [[row[columns.example]]] });

      if (source) {
        const sources = splitLines(cell(row, columns.source));
        if (!sources.includes(source)) {
          sources.push(source);
          row[columns.source] = sources.join('\n');
          updates.push({ range: at(columns.source, rowNumber), values: [[row[columns.source]]] });
        }
      }
    }
    // The IPA fills a blank cell only, so a pronunciation the learner wrote in the sheet is kept.
    if (ipa && !cell(row, columns.ipa)) {
      row[columns.ipa] = ipa;
      updates.push({ range: at(columns.ipa, rowNumber), values: [[ipa]] });
    }
    // Meaning and type fill blank cells only, unless the learner chose Edit to replace them on purpose.
    let meaningChanged = false;
    if (meaning && (overwrite ? meaning !== cell(row, columns.meaning) : !cell(row, columns.meaning))) {
      row[columns.meaning] = meaning;
      updates.push({ range: at(columns.meaning, rowNumber), values: [[meaning]] });
      meaningChanged = overwrite;
    }
    if (type && (overwrite ? type !== cell(row, columns.type) : !cell(row, columns.type))) {
      row[columns.type] = type;
      updates.push({ range: at(columns.type, rowNumber), values: [[type]] });
      meaningChanged ||= overwrite;
    }

    if (updates.length) await api.batchUpdateValues(config.spreadsheetId, updates);

    result = {
      status: alreadySaved ? (meaningChanged ? 'edited' : example ? 'duplicate' : 'unchanged') : 'updated',
      meaningChanged,
      row: rowNumber,
      word: cell(row, columns.word),
      ipa: cell(row, columns.ipa),
      meaning: cell(row, columns.meaning),
      type: cell(row, columns.type),
      exampleCount: examples.length,
    };
  } else {
    const width = Math.max(...Object.values(columns)) + 1;
    const newRow = new Array(width).fill('');
    newRow[columns.word] = word;
    if (columns.ipa != null) newRow[columns.ipa] = ipa;
    newRow[columns.meaning] = meaning;
    newRow[columns.type] = type;
    newRow[columns.example] = example;
    newRow[columns.source] = example ? source : '';
    newRow[columns.added] = today();

    const rowNumber = rows.length + 2;
    await api.appendRow(config.spreadsheetId, `${tab}!A${rowNumber}:${api.colLetter(width - 1)}${rowNumber}`, newRow);
    rows.push(newRow);

    result = { status: 'created', row: rowNumber, word, ipa, meaning, type, exampleCount: example ? 1 : 0 };
  }

  if (cache) await cacheVocabulary(config, rows, columns);
  return result;
}

/* ---------- deleting a word ---------- */

/**
 * Deletes a word: its row leaves the sheet and the word leaves the cached words. It needs a
 * connection, because a deleted row cannot wait in the outbox the way a save can: the rows below
 * it move up. Changes that are still waiting go to the sheet first, and any change for this word
 * that could not be sent is dropped with it. Returns { status: 'deleted', word, rows }.
 */
export function deleteEntry(key) {
  return inSheetQueue(async () => {
    const config = await getConfig();
    if (!config) throw new VocabError('NO_SHEET', 'Please connect your Google Sheet in the LingoLens popup first.');
    const wanted = normalizeTerm(key);
    if (!wanted) throw new VocabError('EMPTY', 'Please choose a word to delete.');
    try {
      const backlog = await flushUnlocked();
      if (backlog.failed) throw backlog.failed;
      const { rows, columns } = await readSheet(config);
      const found = [];
      rows.forEach((row, i) => {
        if (normalizeTerm(cell(row, columns.word)) === wanted) found.push(i);
      });
      const word = found.length ? cell(rows[found[0]], columns.word) : wanted;
      // Row 1 holds the headers, so the first word is at index 1 of the tab.
      if (found.length) await api.deleteRows(config.spreadsheetId, config.sheetId, found.map((i) => i + 1));
      const left = rows.filter((_row, i) => !found.includes(i));
      await cacheVocabulary(config, left, columns);
      return { status: 'deleted', word, rows: found.length };
    } catch (err) {
      if (!isTemporaryFailure(err)) throw err;
      const why = err instanceof AuthError ? 'Please sign in again in the LingoLens popup, then try again.' : 'Please check your internet connection and try again.';
      throw new VocabError('DELETE_OFFLINE', `This word could not be deleted, because Google Sheets could not be reached. ${why}`);
    }
  });
}

/* ---------- editing the examples of a word ---------- */

export const MAX_EXAMPLES = 50;
export const MAX_EXAMPLE_LENGTH = 1000;

/** Examples as they are kept in the sheet: one line each, no empty or repeated ones. */
export function cleanExamples(list) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const text = String(item ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_EXAMPLE_LENGTH);
    const same = normalizeSentence(text);
    if (!text || seen.has(same)) continue;
    seen.add(same);
    out.push(text);
  }
  return out.slice(0, MAX_EXAMPLES);
}

/* The examples need the sheet itself: this computer keeps only the newest few, and shortens long ones. */
async function withSheetRow(key, task) {
  const config = await getConfig();
  if (!config) throw new VocabError('NO_SHEET', 'Please connect your Google Sheet in the LingoLens popup first.');
  const wanted = normalizeTerm(key);
  try {
    const backlog = await flushUnlocked();
    if (backlog.failed) throw backlog.failed;
    const { rows, columns } = await readSheet(config);
    const index = rows.findIndex((row) => normalizeTerm(cell(row, columns.word)) === wanted);
    if (!wanted || index < 0) throw new VocabError('NOT_IN_SHEET', 'This word is no longer in your sheet. Please refresh your vocabulary in the popup.');
    return await task({ config, rows, columns, index });
  } catch (err) {
    if (!isTemporaryFailure(err)) throw err;
    const why = err instanceof AuthError ? 'Please sign in again in the LingoLens popup, then try again.' : 'Please check your internet connection and try again.';
    throw new VocabError('SHEET_OFFLINE', `The examples are kept in your Google Sheet, which could not be reached. ${why}`);
  }
}

/** Every example of a word, read from the sheet: { word, examples }. */
export function readExamples(key) {
  return inSheetQueue(() => withSheetRow(key, ({ rows, columns, index }) => ({ word: cell(rows[index], columns.word), examples: splitLines(cell(rows[index], columns.example)) })));
}

/**
 * Replaces the examples of a word in the sheet. `expected` is the list the learner started from
 * (see readExamples): when the sheet holds other examples by now, for instance because the word
 * was saved again from a video meanwhile, nothing is written and the learner is asked to look again.
 * Returns { status: 'examples', word, examples }.
 */
export function setExamples(key, examples, expected) {
  return inSheetQueue(() =>
    withSheetRow(key, async ({ config, rows, columns, index }) => {
      const row = rows[index];
      const current = splitLines(cell(row, columns.example));
      if (Array.isArray(expected) && JSON.stringify(current) !== JSON.stringify(expected)) {
        throw new VocabError('EXAMPLES_CHANGED', 'The examples of this word changed in your sheet in the meantime. Please open the examples again and repeat your change.');
      }
      const next = cleanExamples(examples);
      const word = cell(row, columns.word);
      if (JSON.stringify(next) === JSON.stringify(current)) return { status: 'unchanged', word, examples: current };
      const text = next.join('\n');
      await api.batchUpdateValues(config.spreadsheetId, [{ range: `${api.quoteSheet(config.sheetTitle)}!${api.colLetter(columns.example)}${index + 2}`, values: [[text]] }]);
      row[columns.example] = text;
      await cacheVocabulary(config, rows, columns);
      return { status: 'examples', word, examples: next };
    })
  );
}

/* ---------- review progress and syncing ---------- */

/**
 * Records new review fields for a word. The cache changes at once; the sheet is updated by
 * syncOutbox, which batches many answers into one request.
 */
export async function queueReviewUpdate(key, fields) {
  const config = await getConfig();
  if (!config) throw new VocabError('NO_SHEET', 'Please connect your Google Sheet in the LingoLens popup first.');
  const clean = {};
  for (const field of REVIEW_FIELDS) if (field in fields) clean[field] = fields[field] ?? (field === 'interval' || field === 'ease' ? null : '');
  if (LAPSES_FIELD in fields) clean.lapses = normalizeLapses(fields.lapses);
  await addToOutbox({ sheetKey: sheetKey(config), kind: 'update', key, fields: clean });
  return patchCachedEntry(key, clean);
}

/**
 * Fills in the IPA of a saved word that has none, for words saved before LingoLens kept it.
 * Like review answers, the cache changes at once and the sheet is updated by syncOutbox.
 * Returns the cached entry, or null when there was nothing to fill in.
 */
export async function queueIpaUpdate(key, ipa) {
  const config = await getConfig();
  if (!config) throw new VocabError('NO_SHEET', 'Please connect your Google Sheet in the LingoLens popup first.');
  const clean = formatIpa(ipa);
  if (!clean) return null;
  await addToOutbox({ sheetKey: sheetKey(config), kind: 'update', key, fields: { ipa: clean } });
  return patchCachedEntry(key, { ipa: clean });
}

/** Corrects the IPA of several saved words at once: one change each for the sheet, one cache write. */
export async function queueIpaUpdates(updates) {
  const config = await getConfig();
  const list = (updates || []).map((u) => ({ key: u.key, ipa: formatIpa(u.ipa) })).filter((u) => u.key && u.ipa);
  if (!config || !list.length) return 0;
  for (const { key, ipa } of list) await addToOutbox({ sheetKey: sheetKey(config), kind: 'update', key, fields: { ipa } });
  await withStorageLock(() => cache.patch(new Map(list.map((u) => [u.key, { ipa: u.ipa }]))));
  return list.length;
}

const reviewCell = (field, value) => {
  if (value == null || value === '') return '';
  if (field === 'status') return STATUS_LABELS[value] ?? String(value);
  // Written as text so Google Sheets never reformats the date or the decimal for the sheet's locale.
  return String(value);
};

/** Writes pending review fields into the sheet with one read and one write. */
async function writeUpdates(config, items) {
  // Only the columns these changes need are added to the sheet.
  const touched = new Set(items.flatMap((item) => Object.keys(item.fields || {})));
  const required = [...FIELDS];
  if (touched.has(IPA_FIELD)) required.push(IPA_FIELD);
  if (REVIEW_FIELDS.some((f) => touched.has(f))) required.push(...REVIEW_FIELDS);
  if (touched.has(LAPSES_FIELD)) required.push(LAPSES_FIELD);
  const { rows, columns } = await readSheet(config, required);
  const rowByKey = new Map();
  rows.forEach((row, i) => {
    const key = normalizeTerm(cell(row, columns.word));
    if (key && !rowByKey.has(key)) rowByKey.set(key, i);
  });

  const merged = new Map();
  for (const item of items) merged.set(item.key, { ...merged.get(item.key), ...item.fields });

  const tab = api.quoteSheet(config.sheetTitle);
  const data = [];
  for (const [key, fields] of merged) {
    const index = rowByKey.get(key);
    if (index == null) continue; // the word was deleted from the sheet, so there is nothing to update
    for (const [field, value] of Object.entries(fields)) {
      if (columns[field] == null) continue;
      // An IPA is only filled in, never written over one the learner typed in the sheet.
      if (field === IPA_FIELD && cell(rows[index], columns.ipa)) continue;
      const text = reviewCell(field, value);
      rows[index][columns[field]] = text;
      data.push({ range: `${tab}!${api.colLetter(columns[field])}${index + 2}`, values: [[text]] });
    }
  }
  if (data.length) await api.batchUpdateValues(config.spreadsheetId, data);
  return { rows, columns };
}

/**
 * Sends everything in the outbox for the connected sheet. Stops at the first failure and keeps
 * the remaining changes. Returns { sent, left, failed }.
 */
async function flushUnlocked() {
  const config = await getConfig();
  const { items } = await readOutbox();
  const key = config && sheetKey(config);
  const mine = config ? items.filter((item) => item.sheetKey === key) : [];
  if (!mine.length) return { sent: 0, left: 0, failed: null };

  let sent = 0;
  // Words saved while offline share one read of the sheet, and the cached words are written once at
  // the end instead of after every word, which matters when the list is long.
  let sheet = null;
  try {
    // New words first, so a word saved and reviewed while offline has a row before its review is written.
    const saves = mine.filter((i) => i.kind === 'save');
    if (saves.length) sheet = await readSheet(config, saves.some((i) => i.entry?.ipa) ? [...FIELDS, IPA_FIELD] : FIELDS);
    for (const item of saves) {
      await doSaveEntry(config, item.entry, { sheet, cache: false });
      await removeFromOutbox([item.id]);
      sent += 1;
    }
    const updates = mine.filter((i) => i.kind === 'update');
    if (updates.length) {
      const { rows, columns } = await writeUpdates(config, updates);
      sheet = null; // read again with the review columns, so these rows are the newest
      await removeFromOutbox(updates.map((i) => i.id));
      sent += updates.length;
      await cacheVocabulary(config, rows, columns);
    } else if (sheet) {
      const { rows, columns } = sheet;
      sheet = null;
      await cacheVocabulary(config, rows, columns);
    }
    await setOutboxError(null);
    return { sent, left: 0, failed: null };
  } catch (err) {
    // Words that reached the sheet before the failure are shown as saved.
    if (sheet && sent) await cacheVocabulary(config, sheet.rows, sheet.columns).catch(() => {});
    await setOutboxError(describeFailure(err));
    return { sent, left: mine.length - sent, failed: err };
  }
}

/** Sends waiting changes to the sheet. Safe to call at any time. */
export function syncOutbox() {
  return inSheetQueue(flushUnlocked);
}

/* ---------- restoring a backup ---------- */

const IMPORT_BATCH = 500;

/**
 * Adds the words of a backup that are not in the sheet yet, with their examples, sources and review
 * progress. Words already in the sheet are left exactly as they are, so nothing the learner changed
 * in Google Sheets is overwritten. Returns { added, skipped }.
 */
export function importEntries(input) {
  return inSheetQueue(async () => {
    const config = await getConfig();
    if (!config) throw new VocabError('NO_SHEET', 'Please connect your Google Sheet in the LingoLens popup first.');
    const backlog = await flushUnlocked();
    if (backlog.failed) throw backlog.failed;

    const entries = (input || []).filter((entry) => normalizeTerm(entry?.word));
    const needsReview = entries.some((entry) => entry.status || entry.due);
    const required = [...FIELDS, ...(entries.some((entry) => entry.ipa) ? [IPA_FIELD] : []), ...(needsReview ? REVIEW_FIELDS : []), ...(entries.some((entry) => normalizeLapses(entry.lapses)) ? [LAPSES_FIELD] : [])];
    const { rows, columns } = await readSheet(config, required);
    const seen = new Set(rows.map((row) => normalizeTerm(cell(row, columns.word))).filter(Boolean));

    const width = Math.max(...Object.values(columns)) + 1;
    const fresh = [];
    let skipped = 0;
    for (const entry of entries) {
      const key = normalizeTerm(entry.word);
      if (seen.has(key)) {
        skipped += 1;
        continue;
      }
      seen.add(key);
      const row = new Array(width).fill('');
      const put = (field, value) => {
        if (columns[field] != null) row[columns[field]] = value;
      };
      const lines = (value) => (Array.isArray(value) ? value : String(value ?? '').split('\n')).map((line) => String(line).trim()).filter(Boolean).join('\n');
      put('word', String(entry.word).replace(/\s+/g, ' ').trim());
      put('ipa', formatIpa(entry.ipa));
      put('meaning', String(entry.meaning ?? '').trim());
      put('type', String(entry.type ?? '').trim());
      put('example', lines(entry.examples));
      put('source', lines(entry.sources));
      put('added', normalizeDate(entry.added) || today());
      for (const field of REVIEW_FIELDS) put(field, reviewCell(field, entry[field]));
      put(LAPSES_FIELD, reviewCell(LAPSES_FIELD, normalizeLapses(entry.lapses) || ''));
      fresh.push(row);
    }

    for (let i = 0; i < fresh.length; i += IMPORT_BATCH) {
      const batch = fresh.slice(i, i + IMPORT_BATCH);
      const first = rows.length + 2;
      const tab = api.quoteSheet(config.sheetTitle);
      await api.appendRows(config.spreadsheetId, `${tab}!A${first}:${api.colLetter(width - 1)}${first + batch.length - 1}`, batch);
      rows.push(...batch);
    }
    if (fresh.length) await cacheVocabulary(config, rows, columns);
    return { added: fresh.length, skipped };
  });
}

/* ---------- export ---------- */

/**
 * Every word with all its examples and sources, for exporting to Anki or CSV. Reads the live sheet,
 * with changes still waiting in the outbox on top. When Google cannot be reached, falls back to the
 * cached words, which keep only the last few examples of each word (fromCache: true).
 */
export async function readAllEntries() {
  const config = await getConfig();
  if (!config) throw new VocabError('NO_SHEET', 'Please connect your Google Sheet in the LingoLens popup first.');
  const key = sheetKey(config);
  const { items } = await readOutbox();
  try {
    const { rows, columns } = await readSheet(config);
    const entries = overlayOutbox(buildEntries(rows, columns, { full: true }), items, key, { maxExamples: Infinity });
    return { entries, fromCache: false, sheetTitle: config.spreadsheetTitle };
  } catch (err) {
    if (!isTemporaryFailure(err)) throw err;
    const vocab = await cache.read();
    if (!vocab || vocab.sheetKey !== key) throw err;
    return { entries: vocab.entries, fromCache: true, sheetTitle: config.spreadsheetTitle };
  }
}
