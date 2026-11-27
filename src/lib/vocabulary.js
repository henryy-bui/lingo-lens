/*
 * Vocabulary database on top of a Google Sheet.
 *
 * One row per word or phrase. When a word that already exists is saved again, the new
 * example is appended to the Example cell of that same row (one example per line)
 * instead of creating a second row.
 */
import '../shared/common.js';
import { ApiError } from './auth.js';
import * as api from './sheets.js';

const { normalizeTerm, normalizeSentence } = globalThis.LV;

export const FIELDS = ['word', 'meaning', 'type', 'example', 'source', 'added'];

export const DEFAULT_HEADERS = {
  word: 'Word',
  meaning: 'Meaning',
  type: 'Type',
  example: 'Example',
  source: 'Source',
  added: 'Date Added',
};

const COLUMN_WIDTHS = [170, 240, 120, 420, 300, 110];

/* Header names we recognise, in English, Vietnamese, Japanese and Korean. */
const ALIASES = {
  word: ['word', 'words', 'vocabulary', 'vocab', 'term', 'english', 'phrase', 'collocation', 'expression', 'từ', 'từ vựng', 'từ mới', '単語', '語彙', '단어', '어휘'],
  meaning: ['meaning', 'meanings', 'definition', 'definitions', 'translation', 'vietnamese', 'nghĩa', 'ý nghĩa', 'định nghĩa', '意味', '뜻', '의미'],
  type: ['type', 'word type', 'part of speech', 'pos', 'word class', 'class', 'loại', 'loại từ', 'từ loại', '品詞', '품사'],
  example: ['example', 'examples', 'example sentence', 'example sentences', 'sentence', 'sentences', 'context', 'ví dụ', 'câu ví dụ', '例文', '예문'],
  source: ['source', 'sources', 'link', 'links', 'video', 'url', 'nguồn', '出典', '출처'],
  added: ['date added', 'added', 'added on', 'date', 'created', 'created at', 'ngày', 'ngày thêm', '追加日', '추가일'],
};

export class VocabError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'VocabError';
    this.code = code;
  }
}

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
  for (const field of FIELDS) {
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
  await chrome.storage.local.remove('vocab');
}

export function buildEntries(rows, columns) {
  const entries = [];
  rows.forEach((row, i) => {
    const word = cell(row, columns.word);
    const key = normalizeTerm(word);
    if (!key) return;
    entries.push({
      key,
      word,
      meaning: cell(row, columns.meaning),
      type: cell(row, columns.type),
      examples: splitLines(cell(row, columns.example)).length,
      row: i + 2,
    });
  });
  return entries;
}

async function cacheVocabulary(config, rows, columns) {
  const entries = buildEntries(rows, columns);
  await chrome.storage.local.set({ vocab: { sheetKey: sheetKey(config), loadedAt: Date.now(), entries } });
  return entries;
}

/* ---------- reading the sheet ---------- */

async function readValues(config) {
  try {
    return await api.getValues(config.spreadsheetId, api.quoteSheet(config.sheetTitle));
  } catch (err) {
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
async function ensureColumns(config, headerRow) {
  const tab = api.quoteSheet(config.sheetTitle);
  const isEmpty = !headerRow.some((h) => String(h ?? '').trim());

  if (isEmpty) {
    const headers = FIELDS.map((f) => DEFAULT_HEADERS[f]);
    await api.batchUpdateValues(config.spreadsheetId, [
      { range: `${tab}!A1:${api.colLetter(headers.length - 1)}1`, values: [headers] },
    ]);
    return { columns: Object.fromEntries(FIELDS.map((f, i) => [f, i])), added: FIELDS.slice() };
  }

  const columns = resolveColumns(headerRow);
  if (columns.word == null) {
    throw new VocabError(
      'NO_WORD_COLUMN',
      `I could not find a "Word" column in row 1 of the "${config.sheetTitle}" tab. Please add a header called Word, or connect an empty tab.`
    );
  }

  const missing = FIELDS.filter((f) => columns[f] == null);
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

async function readSheet(config) {
  const values = await readValues(config);
  const { columns, added } = await ensureColumns(config, values[0] || []);
  return { rows: values.slice(1), columns, added };
}

/* ---------- public operations ---------- */

export async function connectSheet(input) {
  const parsed = api.parseSheetUrl(input);
  if (!parsed) {
    throw new VocabError('BAD_URL', 'That does not look like a Google Sheets link. It should look like https://docs.google.com/spreadsheets/d/...');
  }

  const meta = await api.getSpreadsheet(parsed.spreadsheetId);
  const tabs = (meta.sheets || []).map((s) => s.properties).sort((a, b) => a.index - b.index);
  const tab = (parsed.gid != null && tabs.find((t) => t.sheetId === parsed.gid)) || tabs[0];
  if (!tab) throw new VocabError('NO_TAB', 'This spreadsheet has no tabs.');

  const config = {
    spreadsheetId: parsed.spreadsheetId,
    spreadsheetTitle: meta.properties?.title || 'Untitled spreadsheet',
    sheetId: tab.sheetId,
    sheetTitle: tab.title,
    url: `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId}/edit#gid=${tab.sheetId}`,
  };

  const { rows, columns, added } = await readSheet(config);
  await saveConfig(config);
  const entries = await cacheVocabulary(config, rows, columns);
  return { config, count: entries.length, addedColumns: added.map((f) => DEFAULT_HEADERS[f]) };
}

export async function createVocabularySheet() {
  const created = await api.createSpreadsheet({
    title: 'VocabTube Vocabulary',
    tabTitle: 'Vocabulary',
    headers: FIELDS.map((f) => DEFAULT_HEADERS[f]),
    columnWidths: COLUMN_WIDTHS,
  });
  return connectSheet(created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`);
}

export async function refreshVocabulary({ maxAgeMs = 0 } = {}) {
  const config = await getConfig();
  if (!config) return { count: 0, skipped: true };
  if (maxAgeMs > 0) {
    const { vocab } = await chrome.storage.local.get('vocab');
    if (vocab && vocab.sheetKey === sheetKey(config) && Date.now() - vocab.loadedAt < maxAgeMs) {
      return { count: vocab.entries.length, cached: true };
    }
  }
  const { rows, columns } = await readSheet(config);
  const entries = await cacheVocabulary(config, rows, columns);
  return { count: entries.length };
}

/* Saves run one at a time so two quick saves of the same new word cannot create two rows. */
let saveQueue = Promise.resolve();

export function saveEntry(input) {
  const run = saveQueue.then(() => doSaveEntry(input));
  saveQueue = run.catch(() => {});
  return run;
}

async function doSaveEntry(input) {
  const config = await getConfig();
  if (!config) throw new VocabError('NO_SHEET', 'Please connect your Google Sheet in the VocabTube popup first.');

  const word = String(input?.word ?? '').replace(/\s+/g, ' ').trim();
  const key = normalizeTerm(word);
  if (!key) throw new VocabError('EMPTY', 'Please enter a word or phrase.');
  const meaning = String(input?.meaning ?? '').trim();
  const type = String(input?.type ?? '').trim();
  const example = String(input?.example ?? '').replace(/\s+/g, ' ').trim();
  const source = String(input?.source ?? '').trim();

  // Always read the live sheet so edits made directly in Google Sheets are respected.
  const { rows, columns } = await readSheet(config);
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
    // Only fill meaning and type when the existing row left them blank. Never overwrite.
    if (meaning && !cell(row, columns.meaning)) {
      row[columns.meaning] = meaning;
      updates.push({ range: at(columns.meaning, rowNumber), values: [[meaning]] });
    }
    if (type && !cell(row, columns.type)) {
      row[columns.type] = type;
      updates.push({ range: at(columns.type, rowNumber), values: [[type]] });
    }

    if (updates.length) await api.batchUpdateValues(config.spreadsheetId, updates);

    result = {
      status: alreadySaved ? (example ? 'duplicate' : 'unchanged') : 'updated',
      row: rowNumber,
      word: cell(row, columns.word),
      meaning: cell(row, columns.meaning),
      type: cell(row, columns.type),
      exampleCount: examples.length,
    };
  } else {
    const width = Math.max(...Object.values(columns)) + 1;
    const newRow = new Array(width).fill('');
    newRow[columns.word] = word;
    newRow[columns.meaning] = meaning;
    newRow[columns.type] = type;
    newRow[columns.example] = example;
    newRow[columns.source] = example ? source : '';
    newRow[columns.added] = today();

    const rowNumber = rows.length + 2;
    await api.appendRow(config.spreadsheetId, `${tab}!A${rowNumber}:${api.colLetter(width - 1)}${rowNumber}`, newRow);
    rows.push(newRow);

    result = { status: 'created', row: rowNumber, word, meaning, type, exampleCount: example ? 1 : 0 };
  }

  await cacheVocabulary(config, rows, columns);
  return result;
}
