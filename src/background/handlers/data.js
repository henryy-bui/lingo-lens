/*
 * Messages about the data LingoLens keeps: the error log and diagnostics, clearing this computer's
 * copy, and backups.
 */
import '../../shared/common.js';
import '../../shared/vocab-cache.js';
import { getAccount, signOut } from '../../lib/auth.js';
import { VocabError, getConfig, importEntries, readAllEntries } from '../../lib/vocabulary.js';
import { readOutbox, withStorageLock } from '../../lib/outbox.js';
import { clearLookupCaches } from '../../lib/lookup-cache.js';
import { pruneHistory } from '../../shared/progress.js';
import { buildBackup, mergeHistory, parseBackup, restorableSettings } from '../../shared/backup.js';
import { logError } from '../log.js';
import { ALL_SITES, COURSERA_MATCHES, NETFLIX_MATCHES, UDEMY_MATCHES } from '../pages.js';
import { updateBadge } from '../sync.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

export const dataHandlers = {
  /** A problem on one of LingoLens's own pages (reader, review, popup and others). */
  async LOG_ERROR({ where, message }, sender) {
    const page = (sender?.url && sender.url.startsWith(chrome.runtime.getURL(''))) ? new URL(sender.url).pathname.split('/').slice(-1)[0] : 'page';
    await logError(String(where || page).slice(0, 60), { message: String(message || '') });
    return {};
  },

  /** What the Help page needs for "Copy diagnostics". The page removes personal details before showing it. */
  async GET_DIAGNOSTICS() {
    const [{ errorLog }, words, { settings }, account, config, outbox, allSites, udemy, coursera, netflix] = await Promise.all([
      chrome.storage.local.get('errorLog'),
      globalThis.LVVocab.readMeta(),
      chrome.storage.sync.get('settings'),
      getAccount(),
      getConfig(),
      readOutbox(),
      chrome.permissions.contains({ origins: ALL_SITES }),
      chrome.permissions.contains({ origins: UDEMY_MATCHES }),
      chrome.permissions.contains({ origins: COURSERA_MATCHES }),
      chrome.permissions.contains({ origins: NETFLIX_MATCHES }),
    ]);
    return {
      version: chrome.runtime.getManifest().version,
      signedIn: !!account,
      sheetConnected: !!config,
      words: words?.count || 0,
      waiting: outbox.items.length,
      waitingError: outbox.error?.message || (typeof outbox.error === 'string' ? outbox.error : ''),
      settings: { ...DEFAULT_SETTINGS, ...(settings || {}) },
      permissions: { allSites, udemy, coursera, netflix },
      errors: errorLog || [],
    };
  },

  async CLEAR_ERROR_LOG() {
    await chrome.storage.local.remove('errorLog');
    return {};
  },

  /**
   * Removes everything LingoLens keeps in chrome.storage.local on this computer: the cached words,
   * changes still waiting for the sheet, review history, recent PDFs, the AI check key and the
   * account, so it also signs out. Settings and the sheet link live in chrome.storage.sync and stay.
   * Only LingoLens's own pages may ask for this, never a script running on a website.
   */
  async CLEAR_LOCAL_DATA(message, sender) {
    if (!String(sender?.url || '').startsWith(chrome.runtime.getURL(''))) throw new Error('Only LingoLens pages can clear its data.');
    await signOut();
    await withStorageLock(() => chrome.storage.local.clear());
    await clearLookupCaches(); // the words looked up in this browser session
    await updateBadge();
    return {};
  },

  /** Everything needed to rebuild LingoLens elsewhere: every word from the sheet, the settings and the review history. */
  async MAKE_BACKUP() {
    let words;
    try {
      words = await readAllEntries();
    } catch (err) {
      // Signed out or offline: the copy on this computer still makes a useful backup.
      const [vocab, config] = await Promise.all([globalThis.LVVocab.read(), getConfig()]);
      if (!vocab?.entries?.length) throw err;
      words = { entries: vocab.entries, fromCache: true, sheetTitle: config?.spreadsheetTitle || '' };
    }
    const { entries, fromCache, sheetTitle } = words;
    const [{ settings }, { reviewHistory }] = await Promise.all([chrome.storage.sync.get('settings'), chrome.storage.local.get('reviewHistory')]);
    const backup = buildBackup({ entries, settings: settings || {}, reviewHistory: reviewHistory || {}, sheetTitle, appVersion: chrome.runtime.getManifest().version });
    return { backup, fromCache };
  },

  /** Restores the chosen parts of a backup. Words already in the sheet are never changed. */
  async RESTORE_BACKUP({ text, parts = {} }) {
    const { backup, error } = parseBackup(text);
    if (error) throw new VocabError('BAD_BACKUP', error);
    const result = { added: 0, skipped: 0, settings: false, historyDays: 0 };
    if (parts.words && backup.words.length) Object.assign(result, await importEntries(backup.words));
    if (parts.settings) {
      const { settings } = await chrome.storage.sync.get('settings');
      const restored = restorableSettings(backup.settings, DEFAULT_SETTINGS);
      await chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}), ...restored } });
      result.settings = Object.keys(restored).length > 0;
    }
    if (parts.history) {
      const { reviewHistory } = await chrome.storage.local.get('reviewHistory');
      await chrome.storage.local.set({ reviewHistory: pruneHistory(mergeHistory(reviewHistory, backup.reviewHistory)) });
      result.historyDays = Object.keys(backup.reviewHistory).length;
    }
    return result;
  },
};
