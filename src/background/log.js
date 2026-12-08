/*
 * The error log of the background worker, for the diagnostics on the Help page.
 */
import { addToErrorLog, errorEntry } from '../shared/diagnostics.js';

let errorLogWrite = Promise.resolve();

/** Keeps a short note of a problem (without personal details) and writes it to the console as before. */
export function logError(where, err) {
  console.warn(`[LingoLens] ${where}:`, err);
  const entry = errorEntry({ where, code: err?.code || (err?.status ? `HTTP ${err.status}` : ''), message: err?.message || String(err) });
  errorLogWrite = errorLogWrite
    .then(async () => {
      const { errorLog } = await chrome.storage.local.get('errorLog');
      await chrome.storage.local.set({ errorLog: addToErrorLog(errorLog, entry) });
    })
    .catch(() => {});
  return errorLogWrite;
}
