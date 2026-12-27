/*
 * Messages about the Google account, the connected sheet and sending changes to it.
 */
import { getAccount, pickSpreadsheet, signIn, signOut } from '../../lib/auth.js';
import {
  claimDataFor,
  connectSheet,
  connectSpreadsheetId,
  createVocabularySheet,
  disconnectSheet,
  getConfig,
  readAllEntries,
  refreshVocabulary,
  rememberDataOwner,
  syncOutbox,
} from '../../lib/vocabulary.js';
import { discardOutbox } from '../../lib/outbox.js';
import { syncProgress } from '../../lib/progress-sync.js';
import { fetchLibraryFile, STATUS_KEY } from '../../lib/account-sync.js';
import { runAccountSync, syncAccountSoon, syncProgressSoon, updateSyncAlarm } from '../sync.js';

export const accountHandlers = {
  async GET_STATE() {
    const profile = await getAccount();
    if (profile?.email) await rememberDataOwner(profile.email);
    return { signedIn: !!profile, profile, config: await getConfig() };
  },

  async SIGN_IN() {
    const profile = await signIn();
    // Another account's sheet link, words and waiting changes are removed before anything syncs.
    const reset = await claimDataFor(profile.email);
    if (await getConfig()) {
      // Send changes made while signed out first, then reload the sheet.
      syncOutbox()
        .then(() => refreshVocabulary())
        .catch(() => {});
      syncProgressSoon();
    }
    // The library, the settings and the sheet this account uses on its other computers.
    syncAccountSoon(0, { force: true });
    return { profile, reset };
  },

  async SIGN_OUT() {
    await signOut();
    return {};
  },

  /* A pasted link works when LingoLens already has access. Otherwise the learner confirms it in Google's file picker. */
  async CONNECT_SHEET({ url }) {
    try {
      return await connectSheet(url);
    } catch (err) {
      if (err?.code !== 'NEED_ACCESS') throw err;
      return connectSpreadsheetId(await pickSpreadsheet({ fileId: err.spreadsheetId }));
    }
  },
  /* Google's file picker, to choose an existing sheet. With fileId it shows only that sheet, to give access again. */
  async PICK_SHEET({ fileId }) {
    return connectSpreadsheetId(await pickSpreadsheet({ fileId: fileId || '' }));
  },
  CREATE_SHEET: () => createVocabularySheet(),
  DISCONNECT_SHEET: () => disconnectSheet(),
  REFRESH_VOCAB({ maxAgeMs }) {
    const age = { maxAgeMs: Number(maxAgeMs) || 0 };
    syncProgressSoon(0, age);
    return refreshVocabulary(age);
  },
  /* The progress page asks for the answers given on other computers. */
  SYNC_PROGRESS: ({ maxAgeMs }) => syncProgress({ maxAgeMs: Number(maxAgeMs) || 0 }),

  /* A page asks for what the other computers changed. Answers with { syncedAt, error }, also when Google could not be reached. */
  async SYNC_ACCOUNT({ force }) {
    await runAccountSync({ force: !!force }).catch(() => {});
    return (await chrome.storage.local.get(STATUS_KEY))[STATUS_KEY] || { syncedAt: 0, error: null };
  },
  /* The file of a book or PDF that another computer added. Answers true once it is kept on this computer. */
  FETCH_LIBRARY_FILE: ({ id }) => fetchLibraryFile(String(id || '')).catch(() => false),

  async SYNC_NOW() {
    const result = await syncOutbox();
    await updateSyncAlarm();
    if (result.failed) throw result.failed;
    return { sent: result.sent };
  },

  async DISCARD_OTHER_SHEETS() {
    const config = await getConfig();
    await discardOutbox({ keepSheetKey: config ? `${config.spreadsheetId}:${config.sheetId}` : null });
    return {};
  },

  EXPORT_ENTRIES: () => readAllEntries(),
};
