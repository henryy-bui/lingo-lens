/*
 * Service worker: owns Google sign in and every Google Sheets call.
 * The popup, the PDF reader, the side panel and the content scripts talk to it through chrome.runtime messages.
 *
 * This file wires the worker together: what runs when Chrome starts it, the events it listens to
 * and the answer to each message. The work itself is in src/background/, one file per feature, and
 * the message handlers are in src/background/handlers/. Every listener is added here, at the top
 * level, because Chrome only wakes the worker for listeners added in its first turn.
 */
import './shared/common.js';
import './shared/vocab-cache.js';
import { ApiError, AuthError } from './lib/auth.js';
import { VocabError, syncOutbox } from './lib/vocabulary.js';
import { withStorageLock } from './lib/outbox.js';
import { AiError } from './lib/ai-check.js';
import { touchesAccount } from './lib/account-sync.js';
import { looksLikePdfUrl } from './shared/text-tools.js';
import { logError } from './background/log.js';
import { canRunOn, openFormInPage, openSidePanel, readerUrl, setupContextMenus, syncClipRule, syncPdfRule, syncLectureScripts, syncWebScript } from './background/pages.js';
import { DAILY_ALARM, REMINDER_ALARM, REMINDER_NOTE, SYNC_ALARM, remindToReview, repairSavedIpaSoon, syncAccountSoon, syncProgressSoon, syncSoon, updateBadge, updateBadgeSoon, updateReminderAlarm, updateSyncAlarm } from './background/sync.js';
import { accountHandlers } from './background/handlers/account.js';
import { wordHandlers } from './background/handlers/words.js';
import { reviewHandlers } from './background/handlers/review.js';
import { dataHandlers } from './background/handlers/data.js';
import { aiHandlers } from './background/handlers/ai.js';
import { pageHandlers } from './background/handlers/pages.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

self.addEventListener('error', (event) => logError('background', event.error || event.message));
self.addEventListener('unhandledrejection', (event) => logError('background', event.reason));

async function startup() {
  repairSavedIpaSoon();
  await syncWebScript();
  await syncPdfRule();
  await syncClipRule();
  await syncLectureScripts();
  chrome.alarms.create(DAILY_ALARM, { periodInMinutes: 60 });
  await updateReminderAlarm();
  await updateSyncAlarm();
  await updateBadge();
  syncSoon(1000);
  syncProgressSoon(2000);
  syncAccountSoon(3000, { force: true });
}

chrome.runtime.onInstalled.addListener(async (details) => {
  setupContextMenus();
  // The welcome page opens once, on a new install, not after updates.
  if (details?.reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('src/welcome/welcome.html') }).catch(() => {});
  const { settings } = await chrome.storage.sync.get('settings');
  await chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}) } });
  // Meanings from Claude in Amazon Bedrock were removed. Delete any API key an earlier version stored.
  await chrome.storage.local.remove('aiConfig');
  await startup();
});
chrome.runtime.onStartup.addListener(startup);
// Words an earlier version cached under one key are moved into buckets, once, when the worker next wakes.
withStorageLock(() => globalThis.LVVocab.migrate()).catch((err) => logError('migrate words', err));
chrome.permissions.onAdded.addListener(syncWebScript);
chrome.permissions.onRemoved.addListener(syncWebScript);
chrome.permissions.onAdded.addListener(syncPdfRule);
chrome.permissions.onRemoved.addListener(syncPdfRule);
chrome.permissions.onAdded.addListener(syncLectureScripts);
chrome.permissions.onRemoved.addListener(syncLectureScripts);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.settings) {
    syncWebScript();
    syncPdfRule();
    syncLectureScripts();
    updateBadgeSoon();
    updateReminderAlarm();
    if (changes.settings.newValue?.syncProgress && changes.settings.oldValue?.syncProgress === false) syncProgressSoon();
  }
  if (area === 'sync' && changes.sheetConfig) {
    updateSyncAlarm();
    if (changes.sheetConfig.newValue) syncProgressSoon();
  }
  if (globalThis.LVVocab.touches(changes, area) || (area === 'local' && changes.reviewLog)) updateBadgeSoon();
  // The words were loaded from the sheet again: correct any old pronunciation in them.
  if (globalThis.LVVocab.reloaded(changes, area)) repairSavedIpaSoon();
  if (area === 'local' && changes.outbox) updateSyncAlarm();
  // A book was opened, a page was turned, a setting was changed: the other computers hear of it.
  if (touchesAccount(changes, area)) syncAccountSoon();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) syncOutbox().catch(() => {});
  if (alarm.name === DAILY_ALARM) {
    updateBadge();
    syncProgressSoon(0);
    syncAccountSoon(0, { force: true }); // what the other computers changed in the last hour
  }
  if (alarm.name === REMINDER_ALARM) remindToReview();
});
// A click on the daily reminder opens the review page.
chrome.notifications.onClicked.addListener((id) => {
  if (id !== REMINDER_NOTE) return;
  chrome.notifications.clear(id);
  chrome.tabs.create({ url: chrome.runtime.getURL('src/review/review.html') }).catch((err) => logError('reminder', err));
});
// Try again as soon as the connection comes back.
self.addEventListener('online', () => {
  syncSoon(500);
  syncProgressSoon(1500);
  syncAccountSoon(2500, { force: true });
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'save-selection' || tab?.id == null) return;
  if (tab.url && (looksLikePdfUrl(tab.url) || !canRunOn(tab.url))) {
    openSidePanel(tab, '', tab.url);
    return;
  }
  openFormInPage(tab.id).catch((err) => logError('shortcut', err));
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  // In Chrome's PDF viewer the frame URL belongs to the viewer itself, so prefer the page URL there.
  const inPdfViewer = (info.frameUrl || '').startsWith('chrome-extension://');
  const pageUrl = info.frameUrl && !inPdfViewer ? info.frameUrl : info.pageUrl;

  if (info.menuItemId === 'lv-save-selection') {
    if (inPdfViewer || looksLikePdfUrl(pageUrl) || !canRunOn(pageUrl) || tab?.id == null || tab.id < 0) {
      openSidePanel(tab, info.selectionText, pageUrl);
    } else {
      openFormInPage(tab.id, info.frameId ?? 0, info.selectionText).catch(() => openSidePanel(tab, info.selectionText, pageUrl));
    }
  } else if (info.menuItemId === 'lv-open-pdf-link' && info.linkUrl) {
    chrome.tabs.create({ url: readerUrl(info.linkUrl), index: tab ? tab.index + 1 : undefined });
  } else if (info.menuItemId === 'lv-open-pdf-page' && tab?.id != null && pageUrl) {
    chrome.tabs.update(tab.id, { url: readerUrl(pageUrl) });
  }
});

/* ---------- messages from the pages and content scripts ---------- */

const handlers = { ...accountHandlers, ...wordHandlers, ...reviewHandlers, ...dataHandlers, ...aiHandlers, ...pageHandlers };

function toResponseError(err) {
  if (err instanceof AuthError) return { code: 'AUTH', error: err.message };
  if (err instanceof AiError) return { code: err.code, error: err.message };
  if (err instanceof VocabError) return { code: err.code, error: err.message, ...(err.spreadsheetId ? { spreadsheetId: err.spreadsheetId } : {}) };
  if (err instanceof ApiError) {
    const text = `${err.reason} ${err.message}`.toLowerCase();
    if (err.status === 403 && (text.includes('service_disabled') || text.includes('has not been used') || text.includes('is disabled'))) {
      return { code: 'API_DISABLED', error: 'The Google Sheets API is not enabled for this extension yet. Please enable it in Google Cloud Console (see README.md).' };
    }
    if (err.status === 403) {
      return { code: 'FORBIDDEN', error: 'Your Google account does not have edit access to this spreadsheet. Please ask the owner to share it with you as an editor.' };
    }
    if (err.status === 404) {
      return { code: 'NOT_FOUND', error: 'This spreadsheet could not be found. Please check the link and try again.' };
    }
    if (err.status === 429) {
      return { code: 'RATE_LIMIT', error: 'Google Sheets is receiving too many requests right now. Please wait a moment and try again.' };
    }
    return { code: 'API', error: err.message };
  }
  return { code: 'UNKNOWN', error: err?.message || String(err) };
}

// Expected AI check answers (a wrong key, no credit, a busy service) are shown to the learner, not logged.
const QUIET_CODES = new Set(['CANCELLED', 'EMPTY', 'DELETE_OFFLINE', 'SHEET_OFFLINE', 'EXAMPLES_CHANGED', 'NOT_IN_SHEET', 'NO_SHEET', 'BAD_BACKUP', 'NO_KEY', 'BAD_KEY', 'BAD_REGION', 'AI_OFF', 'AI_EMPTY', 'AI_PERMISSION', 'AI_AUTH', 'AI_MODEL_ACCESS', 'AI_BILLING', 'AI_BUSY', 'AI_OFFLINE', 'AI_TIMEOUT', 'AI_REFUSED', 'AI_PASTE']);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler) return false;
  // The handler starts at once, not in a later step: Chrome opens the side panel only while it still sees the learner's click.
  new Promise((resolve) => resolve(handler(message, sender)))
    .then(
      (data) => sendResponse({ ok: true, data }),
      (err) => {
        // Expected answers, such as "please sign in" or an empty word, are not problems to report.
        if (!QUIET_CODES.has(err?.code)) logError(message.type, err);
        else console.warn(`[LingoLens] ${message.type} failed:`, err);
        sendResponse({ ok: false, ...toResponseError(err) });
      }
    );
  return true;
});
