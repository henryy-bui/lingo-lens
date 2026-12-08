/*
 * Outbox: changes that could not reach Google Sheets yet (offline, signed out, Google busy).
 *
 * Items live in chrome.storage.local, so they survive the service worker stopping and Chrome
 * restarting. Each item belongs to one sheet (sheetKey) and is one of:
 *   { kind: 'save',   entry: { word, ipa, meaning, type, example, source } }
 *   { kind: 'update', key, fields: { status, due, interval, ease } } or { kind: 'update', key, fields: { ipa } }
 *
 * The cached vocabulary shows these pending changes straight away (see overlayOutbox), so
 * highlights, the review queue and the popup stay correct while the changes wait.
 */
import '../shared/common.js';

const { normalizeTerm } = globalThis.LV;

const KEY = 'outbox';

/* Every read-modify-write of the outbox or the vocabulary cache goes through this lock. */
let chain = Promise.resolve();
export function withStorageLock(task) {
  const run = chain.then(task);
  chain = run.catch(() => {});
  return run;
}

export async function readOutbox() {
  const { [KEY]: box } = await chrome.storage.local.get(KEY);
  return { items: box?.items || [], error: box?.error || null };
}

async function writeOutbox(box) {
  if (!box.items.length && !box.error) await chrome.storage.local.remove(KEY);
  else await chrome.storage.local.set({ [KEY]: box });
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function addToOutbox(item) {
  return withStorageLock(async () => {
    const box = await readOutbox();
    const stored = { id: newId(), at: Date.now(), ...item };
    box.items.push(stored);
    await writeOutbox(box);
    return stored;
  });
}

export function removeFromOutbox(ids) {
  const drop = new Set(ids);
  return withStorageLock(async () => {
    const box = await readOutbox();
    box.items = box.items.filter((item) => !drop.has(item.id));
    await writeOutbox(box);
  });
}

/** error: { code, message } from describeFailure, or null when everything was sent. */
export function setOutboxError(error) {
  return withStorageLock(async () => {
    const box = await readOutbox();
    box.error = error ? { message: error.message, code: error.code, at: Date.now() } : null;
    await writeOutbox(box);
  });
}

/** Drops pending changes. With a sheetKey, only the changes that belong to other sheets. */
export function discardOutbox({ keepSheetKey = null } = {}) {
  return withStorageLock(async () => {
    const box = await readOutbox();
    box.items = keepSheetKey ? box.items.filter((item) => item.sheetKey === keepSheetKey) : [];
    box.error = null;
    await writeOutbox(box);
  });
}

/* Cached examples may be shortened with "…", so compare by their start. */
function hasExample(entry, example) {
  return (entry.examplesText || []).some((text) => {
    const start = text.replace(/…$/, '');
    return start && example.startsWith(start);
  });
}

/**
 * Applies pending changes for this sheet on top of entries read from the sheet.
 * New words that are still waiting get a temporary entry with pending: true.
 */
export function overlayOutbox(entries, items, sheetKey, { maxExamples = 3 } = {}) {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  let nextRow = entries.reduce((max, entry) => Math.max(max, entry.row || 0), 1) + 1;

  for (const item of items) {
    if (item.sheetKey !== sheetKey) continue;
    if (item.kind === 'save') {
      const key = normalizeTerm(item.entry?.word);
      if (!key) continue;
      const existing = byKey.get(key);
      const example = item.entry.example || '';
      if (existing) {
        const replace = item.entry.overwrite === true;
        if ((replace || !existing.meaning) && item.entry.meaning) existing.meaning = item.entry.meaning;
        if ((replace || !existing.type) && item.entry.type) existing.type = item.entry.type;
        if (!existing.ipa && item.entry.ipa) existing.ipa = item.entry.ipa;
        if (example && !hasExample(existing, example)) {
          existing.examplesText = [...(existing.examplesText || []), example].slice(-maxExamples);
          existing.examples = (existing.examples || 0) + 1;
        }
      } else {
        const entry = {
          key,
          word: item.entry.word,
          ipa: item.entry.ipa || '',
          meaning: item.entry.meaning || '',
          type: item.entry.type || '',
          examples: example ? 1 : 0,
          examplesText: example ? [example] : [],
          sources: example && item.entry.source ? [item.entry.source] : [],
          status: '',
          due: '',
          interval: null,
          ease: null,
          lapses: 0,
          row: nextRow++,
          pending: true,
        };
        entries.push(entry);
        byKey.set(key, entry);
      }
    } else if (item.kind === 'update') {
      const entry = byKey.get(item.key);
      if (!entry) continue;
      const { ipa, ...fields } = item.fields || {};
      Object.assign(entry, fields);
      // An IPA only fills a blank, as it does in the sheet.
      if (ipa && !entry.ipa) entry.ipa = ipa;
    }
  }
  return entries;
}
