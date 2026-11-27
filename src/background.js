/*
 * Service worker: owns Google sign in and every Google Sheets call.
 * The popup, the PDF reader, the side panel and the content scripts talk to it through chrome.runtime messages.
 */
import './shared/common.js';
import { ApiError, AuthError, getAccount, signIn, signOut } from './lib/auth.js';
import {
  VocabError,
  connectSheet,
  createVocabularySheet,
  disconnectSheet,
  getConfig,
  refreshVocabulary,
  saveEntry,
} from './lib/vocabulary.js';
import { lookupTerm, translateTexts } from './lib/dictionary.js';
import { looksLikePdfUrl } from './shared/text-tools.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

const READER_PAGE = 'src/reader/reader.html';
const PDF_URL_PATTERNS = ['*://*/*.pdf', '*://*/*.pdf?*', '*://*/*.PDF', '*://*/*.PDF?*', 'file:///*.pdf', 'file:///*.PDF'];

const readerUrl = (file) => chrome.runtime.getURL(READER_PAGE) + (file ? `?file=${encodeURIComponent(file)}` : '');

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    const ignoreErrors = () => void chrome.runtime.lastError;
    chrome.contextMenus.create({ id: 'lv-save-selection', title: 'Save "%s" to VocabTube', contexts: ['selection'] }, ignoreErrors);
    chrome.contextMenus.create(
      { id: 'lv-open-pdf-link', title: 'Open PDF in VocabTube Reader', contexts: ['link'], targetUrlPatterns: PDF_URL_PATTERNS },
      ignoreErrors
    );
    chrome.contextMenus.create(
      { id: 'lv-open-pdf-page', title: 'Open this PDF in VocabTube Reader', contexts: ['page', 'frame'], documentUrlPatterns: PDF_URL_PATTERNS },
      ignoreErrors
    );
  });
}

/* ---------- saving from any website ---------- */

const WEB_SCRIPT_ID = 'vocabtube-web';
const WEB_SCRIPT_FILES = ['src/shared/common.js', 'src/content/web.js'];
const ALL_SITES = ['<all_urls>'];
const RESTRICTED_HOSTS = new Set(['chromewebstore.google.com', 'chrome.google.com']);

/** Registers the "Save button on every website" script when the setting is on and access was granted. */
async function syncWebScript() {
  try {
    const { settings } = await chrome.storage.sync.get('settings');
    const wanted = !!settings?.webButton && (await chrome.permissions.contains({ origins: ALL_SITES }));
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [WEB_SCRIPT_ID] });
    if (wanted && registered.length === 0) {
      await chrome.scripting.registerContentScripts([
        { id: WEB_SCRIPT_ID, matches: ['http://*/*', 'https://*/*', 'file:///*'], js: WEB_SCRIPT_FILES, runAt: 'document_idle', persistAcrossSessions: true },
      ]);
    } else if (!wanted && registered.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [WEB_SCRIPT_ID] });
    }
  } catch (err) {
    console.warn('[VocabTube] Could not update the website script:', err);
  }
}

function canRunOn(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return ['http:', 'https:', 'file:'].includes(protocol) && !RESTRICTED_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

/** Opens the save form on the page itself. activeTab (granted by the click or shortcut) allows the injection. */
async function openFormInPage(tabId, frameId = 0, selectionText = '') {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: WEB_SCRIPT_FILES });
  const res = await chrome.tabs.sendMessage(tabId, { type: 'LV_OPEN_SELECTION', selectionText }, { frameId });
  if (!res?.ok) throw new Error(res?.error || 'Could not open the form on this page.');
}

function openSidePanel(tab, selectionText, pageUrl) {
  // sidePanel.open must run straight away, while Chrome still treats this as a user action.
  if (tab?.id != null && tab.id >= 0) chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  else if (tab?.windowId != null) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  chrome.storage.session.set({ pendingSelection: { text: selectionText || '', pageUrl: pageUrl || '', at: Date.now() } });
}

chrome.runtime.onInstalled.addListener(async () => {
  setupContextMenus();
  const { settings } = await chrome.storage.sync.get('settings');
  await chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}) } });
  await syncWebScript();
});
chrome.runtime.onStartup.addListener(syncWebScript);
chrome.permissions.onAdded.addListener(syncWebScript);
chrome.permissions.onRemoved.addListener(syncWebScript);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.settings) syncWebScript();
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'save-selection' || tab?.id == null) return;
  if (tab.url && (looksLikePdfUrl(tab.url) || !canRunOn(tab.url))) {
    openSidePanel(tab, '', tab.url);
    return;
  }
  openFormInPage(tab.id).catch((err) => console.warn('[VocabTube] Shortcut could not open the form:', err));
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

const handlers = {
  async GET_STATE() {
    const profile = await getAccount();
    return { signedIn: !!profile, profile, config: await getConfig() };
  },

  async SIGN_IN() {
    const profile = await signIn();
    if (await getConfig()) refreshVocabulary().catch(() => {});
    return { profile };
  },

  async SIGN_OUT() {
    await signOut();
    return {};
  },

  CONNECT_SHEET: ({ url }) => connectSheet(url),
  CREATE_SHEET: () => createVocabularySheet(),
  DISCONNECT_SHEET: () => disconnectSheet(),
  REFRESH_VOCAB: ({ maxAgeMs }) => refreshVocabulary({ maxAgeMs: Number(maxAgeMs) || 0 }),
  SAVE_ENTRY: ({ entry }) => saveEntry(entry),
  LOOKUP: ({ term, lang }) => lookupTerm(term, lang),
  TRANSLATE: ({ texts, lang }) => translateTexts(texts, lang),

  async OPEN_READER({ file, tabId }) {
    if (tabId != null) await chrome.tabs.update(tabId, { url: readerUrl(file) });
    else await chrome.tabs.create({ url: readerUrl(file) });
    return {};
  },
};

function toResponseError(err) {
  if (err instanceof AuthError) return { code: 'AUTH', error: err.message };
  if (err instanceof VocabError) return { code: err.code, error: err.message };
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

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(message))
    .then(
      (data) => sendResponse({ ok: true, data }),
      (err) => {
        console.warn(`[VocabTube] ${message.type} failed:`, err);
        sendResponse({ ok: false, ...toResponseError(err) });
      }
    );
  return true;
});
