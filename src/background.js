/*
 * Service worker: owns Google sign in and every Google Sheets call.
 * The popup, the PDF reader, the side panel and the content scripts talk to it through chrome.runtime messages.
 */
import './shared/common.js';
import './shared/vocab-cache.js';
import { ApiError, AuthError, getAccount, pickSpreadsheet, signIn, signOut } from './lib/auth.js';
import {
  REVIEW_FIELDS,
  VocabError,
  claimDataFor,
  connectSheet,
  connectSpreadsheetId,
  createVocabularySheet,
  disconnectSheet,
  getConfig,
  importEntries,
  queueIpaUpdate,
  queueIpaUpdates,
  queueReviewUpdate,
  readAllEntries,
  refreshVocabulary,
  rememberDataOwner,
  saveEntry,
  syncOutbox,
} from './lib/vocabulary.js';
import { discardOutbox, readOutbox, withStorageLock } from './lib/outbox.js';
import { ipaRepairs, looksBritish, lookupIpa, repairIpa, translateTexts } from './lib/dictionary.js';
import { lookupInContext } from './lib/context-meaning.js';
import { relatedWords } from './lib/thesaurus.js';
import { clearLookupCaches } from './lib/lookup-cache.js';
import { speechUrls } from './lib/speech.js';
import { looksLikePdfUrl } from './shared/text-tools.js';
import { countToday, isNew, schedule, todayStr } from './shared/srs.js';
import { addToHistory, pruneHistory } from './shared/progress.js';
import { buildBackup, mergeHistory, parseBackup, restorableSettings } from './shared/backup.js';
import { addToErrorLog, errorEntry } from './shared/diagnostics.js';
import { CLIP_RULE_ID, clipRefererRule } from './shared/clip.js';
import { entryFromLookup } from './shared/suggest.js';
import { AiError, checkPrompt, checkTranslation, getAiStatus, readPastedCheck, removeAiConfig, saveAiConfig } from './lib/ai-check.js';
import { savePastedStory, storyPrompt, writeStory } from './lib/ai-story.js';

const { DEFAULT_SETTINGS } = globalThis.LV;

/* ---------- error log, for the diagnostics on the Help page ---------- */

let errorLogWrite = Promise.resolve();

/** Keeps a short note of a problem (without personal details) and writes it to the console as before. */
function logError(where, err) {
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

self.addEventListener('error', (event) => logError('background', event.error || event.message));
self.addEventListener('unhandledrejection', (event) => logError('background', event.reason));

const READER_PAGE = 'src/reader/reader.html';
const PDF_URL_PATTERNS = ['*://*/*.pdf', '*://*/*.pdf?*', '*://*/*.PDF', '*://*/*.PDF?*', 'file:///*.pdf', 'file:///*.PDF'];

const readerUrl = (file) => chrome.runtime.getURL(READER_PAGE) + (file ? `?file=${encodeURIComponent(file)}` : '');

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    const ignoreErrors = () => void chrome.runtime.lastError;
    chrome.contextMenus.create({ id: 'lv-save-selection', title: 'Save "%s" to LingoLens', contexts: ['selection'] }, ignoreErrors);
    chrome.contextMenus.create(
      { id: 'lv-open-pdf-link', title: 'Open PDF in LingoLens Reader', contexts: ['link'], targetUrlPatterns: PDF_URL_PATTERNS },
      ignoreErrors
    );
    chrome.contextMenus.create(
      { id: 'lv-open-pdf-page', title: 'Open this PDF in LingoLens Reader', contexts: ['page', 'frame'], documentUrlPatterns: PDF_URL_PATTERNS },
      ignoreErrors
    );
  });
}

/* ---------- saving from any website ---------- */

// Named before the extension became LingoLens. Chrome keeps this registration, so a new id would add the script twice.
const WEB_SCRIPT_ID = 'vocabtube-web';
const WEB_SCRIPT_FILES = ['src/shared/common.js', 'src/shared/vocab-cache.js', 'src/shared/cefr-data.js', 'src/shared/levels.js', 'src/content/web.js'];
const ALL_SITES = ['<all_urls>'];
const RESTRICTED_HOSTS = new Set(['chromewebstore.google.com', 'chrome.google.com']);

/** Registers the website script when the Save button or highlighting is on and access was granted. */
async function syncWebScript() {
  try {
    const { settings } = await chrome.storage.sync.get('settings');
    const wanted = !!(settings?.webButton || settings?.webHighlight) && (await chrome.permissions.contains({ origins: ALL_SITES }));
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [WEB_SCRIPT_ID] });
    if (wanted && registered.length === 0) {
      await chrome.scripting.registerContentScripts([
        { id: WEB_SCRIPT_ID, matches: ['http://*/*', 'https://*/*', 'file:///*'], js: WEB_SCRIPT_FILES, runAt: 'document_idle', persistAcrossSessions: true },
      ]);
    } else if (!wanted && registered.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [WEB_SCRIPT_ID] });
    }
  } catch (err) {
    logError('website script', err);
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

/* ---------- Udemy ---------- */

// Udemy for Business uses company.udemy.com, so every subdomain is included.
const UDEMY_MATCHES = ['https://*.udemy.com/*'];
const UDEMY_SCRIPTS = [
  { id: 'lingolens-udemy-hook', matches: UDEMY_MATCHES, js: ['src/content/udemy-hook.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: true },
  {
    id: 'lingolens-udemy',
    matches: UDEMY_MATCHES,
    js: ['src/shared/common.js', 'src/shared/vocab-cache.js', 'src/shared/cefr-data.js', 'src/shared/levels.js', 'src/shared/captions.js', 'src/content/video-shared.js', 'src/content/udemy.js'],
    runAt: 'document_idle',
    persistAcrossSessions: true,
  },
];

/** Registers the Udemy scripts while the setting is on and access to udemy.com was granted. */
async function syncUdemyScripts() {
  try {
    const { settings } = await chrome.storage.sync.get('settings');
    const wanted = !!settings?.udemy && (await chrome.permissions.contains({ origins: UDEMY_MATCHES }));
    const ids = UDEMY_SCRIPTS.map((script) => script.id);
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids });
    if (wanted && registered.length !== ids.length) {
      if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: registered.map((script) => script.id) });
      await chrome.scripting.registerContentScripts(UDEMY_SCRIPTS);
    } else if (!wanted && registered.length) {
      await chrome.scripting.unregisterContentScripts({ ids: registered.map((script) => script.id) });
    }
  } catch (err) {
    logError('Udemy scripts', err);
  }
}

/* ---------- opening PDF links in the reader ---------- */

const PDF_RULE_ID = 1;
// Links that end in .pdf, with or without a query. The reader reads the whole link after ?file=.
const PDF_LINK_REGEX = '^https?://[^?#]*\\.[pP][dD][fF](\\?[^#]*)?$';

/** Adds or removes the rule that sends PDF links to the reader, to match the setting. */
async function syncPdfRule() {
  try {
    const { settings } = await chrome.storage.sync.get('settings');
    const wanted = !!settings?.openPdfInReader && (await chrome.permissions.contains({ origins: ALL_SITES }));
    const addRules = wanted
      ? [
          {
            id: PDF_RULE_ID,
            priority: 1,
            action: { type: 'redirect', redirect: { regexSubstitution: `${chrome.runtime.getURL(READER_PAGE)}?file=\\0` } },
            condition: { regexFilter: PDF_LINK_REGEX, resourceTypes: ['main_frame'] },
          },
        ]
      : [];
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [PDF_RULE_ID], addRules });
  } catch (err) {
    logError('PDF link rule', err);
  }
}

/**
 * Lets the review card play the YouTube clip. Without a Referer, YouTube shows "Error 153", and
 * Chrome sends none from an extension page, so this rule adds one (see clip.js).
 */
async function syncClipRule() {
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [CLIP_RULE_ID], addRules: [clipRefererRule(chrome.runtime.id)] });
  } catch (err) {
    logError('Clip rule', err);
  }
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Opens a PDF in Chrome's own viewer. When PDF links open in the reader, a rule for this session
 * lets this one link through, so the learner's choice is kept until Chrome restarts.
 */
async function openInChromeViewer(url, openerTabId) {
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const regexFilter = `^${escapeRegex(url.split('#')[0])}$`;
  if (!rules.some((rule) => rule.condition.regexFilter === regexFilter)) {
    const oldest = rules.length >= 50 ? [rules[0].id] : [];
    const id = Math.max(1, ...rules.map((rule) => rule.id)) + 1;
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: oldest,
      addRules: [{ id, priority: 2, action: { type: 'allow' }, condition: { regexFilter, resourceTypes: ['main_frame'] } }],
    });
  }
  let index;
  if (openerTabId != null) index = (await chrome.tabs.get(openerTabId).catch(() => null))?.index;
  await chrome.tabs.create({ url, index: index != null ? index + 1 : undefined, openerTabId: openerTabId ?? undefined });
}

function openSidePanel(tab, selectionText, pageUrl) {
  // sidePanel.open must run straight away, while Chrome still treats this as a user action.
  if (tab?.id != null && tab.id >= 0) chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  else if (tab?.windowId != null) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  chrome.storage.session.set({ pendingSelection: { text: selectionText || '', pageUrl: pageUrl || '', at: Date.now() } });
}

/* ---------- review: daily log, toolbar badge and background sync ---------- */

// Named before the extension became LingoLens. Chrome keeps alarms, so new names would leave the old ones running.
const SYNC_ALARM = 'vocabtube-sync';
const DAILY_ALARM = 'vocabtube-daily';

/** How many new words were started today, so the daily limit for new words holds across sessions. */
async function getReviewLog() {
  const { reviewLog } = await chrome.storage.local.get('reviewLog');
  const today = todayStr();
  return reviewLog?.date === today ? reviewLog : { date: today, fresh: 0, reviewed: 0 };
}

async function bumpReviewLog({ fresh = 0, reviewed = 0 }) {
  const log = await getReviewLog();
  log.fresh = Math.max(0, log.fresh + fresh);
  log.reviewed = Math.max(0, log.reviewed + reviewed);
  // The progress page shows reviews per day and the streak from this history.
  const { reviewHistory } = await chrome.storage.local.get('reviewHistory');
  const history = pruneHistory(addToHistory(reviewHistory, log.date, { fresh, reviewed }), log.date);
  await chrome.storage.local.set({ reviewLog: log, reviewHistory: history });
}

async function updateBadge() {
  try {
    const [vocab, { settings }, log, config] = await Promise.all([
      globalThis.LVVocab.read(),
      chrome.storage.sync.get('settings'),
      getReviewLog(),
      getConfig(),
    ]);
    const current = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    let text = '';
    if (current.reviewBadge && config && vocab?.entries?.length) {
      const { total } = countToday(vocab.entries, { newLimit: Number(current.newPerDay) || 0, newSeenToday: log.fresh });
      if (total > 0) text = total > 99 ? '99+' : String(total);
    }
    await chrome.action.setBadgeBackgroundColor({ color: '#4f46e5' });
    await chrome.action.setBadgeText({ text });
    await chrome.action.setTitle({ title: text ? `LingoLens: ${text} words to review today` : 'LingoLens' });
  } catch (err) {
    logError('badge', err);
  }
}

/*
 * A review answer changes the words and the review count one after the other. The badge is counted
 * once for both, because each count reads every saved word.
 */
let badgeTimer = 0;
function updateBadgeSoon(delayMs = 150) {
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(updateBadge, delayMs);
}

/** Keeps a one minute retry alarm while changes are waiting. Waits for sign in when that is the problem. */
async function updateSyncAlarm() {
  const { items, error } = await readOutbox();
  const config = await getConfig();
  const key = config && `${config.spreadsheetId}:${config.sheetId}`;
  const waiting = items.some((item) => item.sheetKey === key) && error?.code !== 'AUTH';
  const existing = await chrome.alarms.get(SYNC_ALARM);
  if (waiting && !existing) chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 1 });
  else if (!waiting && existing) chrome.alarms.clear(SYNC_ALARM);
}

/* Review answers are sent a few seconds later, so one request carries several answers. */
let syncTimer = 0;
function syncSoon(delayMs = 4000) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncOutbox().catch(() => {}), delayMs);
}

/*
 * Earlier versions saved some pronunciations with the stress mark in the wrong place ("rɪtˈrivəl")
 * or in Wiktionary's notation. They are corrected in the cache and the sheet when LingoLens starts
 * and each time the words are loaded from the sheet. Correct pronunciations are left alone.
 */
let repairTimer = 0;
function repairSavedIpaSoon(delay = 2000) {
  clearTimeout(repairTimer);
  repairTimer = setTimeout(async () => {
    try {
      const vocab = await globalThis.LVVocab.read();
      const fixes = ipaRepairs(vocab?.entries);
      if (fixes.length && (await queueIpaUpdates(fixes))) syncSoon();
    } catch (err) {
      logError('IPA repair', err);
    }
  }, delay);
}

async function startup() {
  repairSavedIpaSoon();
  await syncWebScript();
  await syncPdfRule();
  await syncClipRule();
  await syncUdemyScripts();
  chrome.alarms.create(DAILY_ALARM, { periodInMinutes: 60 });
  await updateSyncAlarm();
  await updateBadge();
  syncSoon(1000);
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
chrome.permissions.onAdded.addListener(syncUdemyScripts);
chrome.permissions.onRemoved.addListener(syncUdemyScripts);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.settings) {
    syncWebScript();
    syncPdfRule();
    syncUdemyScripts();
    updateBadgeSoon();
  }
  if (area === 'sync' && changes.sheetConfig) updateSyncAlarm();
  if (globalThis.LVVocab.touches(changes, area) || (area === 'local' && changes.reviewLog)) updateBadgeSoon();
  // The words were loaded from the sheet again: correct any old pronunciation in them.
  if (globalThis.LVVocab.reloaded(changes, area)) repairSavedIpaSoon();
  if (area === 'local' && changes.outbox) updateSyncAlarm();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) syncOutbox().catch(() => {});
  if (alarm.name === DAILY_ALARM) updateBadge();
});
// Try again as soon as the connection comes back.
self.addEventListener('online', () => syncSoon(500));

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

const EXTENSION_PAGES = { review: 'src/review/review.html', sentences: 'src/sentences/sentences.html', stories: 'src/stories/stories.html', progress: 'src/progress/progress.html', help: 'src/help/help.html', welcome: 'src/welcome/welcome.html' };

async function openExtensionPage(page) {
  const path = EXTENSION_PAGES[page];
  if (!path) throw new Error('This page does not exist.');
  const url = chrome.runtime.getURL(path);
  // getContexts finds our own pages without the "tabs" permission.
  const [existing] = (await chrome.runtime.getContexts?.({ contextTypes: ['TAB'], documentUrls: [url] }).catch(() => [])) || [];
  if (existing?.tabId >= 0) {
    await chrome.tabs.update(existing.tabId, { active: true });
    if (existing.windowId >= 0) await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
  } else {
    await chrome.tabs.create({ url });
  }
  return {};
}

/** Runs task only for a message from one of LingoLens's own pages (not a content script in a website). */
function ownPage(sender, task) {
  if (!String(sender?.url || '').startsWith(chrome.runtime.getURL(''))) throw new AiError('AI_PAGE', 'The AI check works only in LingoLens Sentence practice.');
  return task();
}

const handlers = {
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
    }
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
  REFRESH_VOCAB: ({ maxAgeMs }) => refreshVocabulary({ maxAgeMs: Number(maxAgeMs) || 0 }),
  async SAVE_ENTRY({ entry }) {
    // The form sends the IPA it showed. When its lookup had not finished, look it up here.
    const ipa = entry?.ipa ? repairIpa(entry.ipa) : await withTimeout(lookupIpa(entry?.word, { pos: entry?.type }), IPA_WAIT_MS, '');
    return saveEntry({ ...entry, ipa });
  },
  /* Suggestions chosen for the sentence the word came from. The sentence is used here only, never sent out. */
  LOOKUP({ term, lang, sentence, formId }) {
    stopLookups(formId); // a new word in the same form: its earlier lookups have no reader any more
    return cancellable(formId, 'meaning', async (signal) => {
      const found = await lookupInContext({ term, lang, sentence, signal });
      // Datamuse knows the American pronunciation of many words the dictionary has none for, or only in British English.
      if ((!found.phonetic || looksBritish(found.phonetic)) && found.term) {
        const phonetic = await lookupIpa(found.term, { pos: found.pos, signal });
        return { ...found, phonetic: phonetic || found.phonetic };
      }
      return found;
    });
  },
  /* Popular synonyms and antonyms of the word, for the sense the lookup chose. Only the word is sent out. */
  RELATED_WORDS: ({ term, pos, definition, formId }) => cancellable(formId, 'related', (signal) => relatedWords({ term, pos, definition, signal })),
  /* The form was closed, or its word box was emptied: nobody waits for its lookups now. */
  CANCEL_LOOKUPS: ({ formId }) => stopLookups(formId),

  /**
   * Saves a word from the "Words worth learning" list with the meaning the save form would have
   * chosen first for its sentence, in the learner's language when one is set.
   */
  async SAVE_SUGGESTED({ word, example, source }) {
    const { settings } = await chrome.storage.sync.get('settings');
    const lang = settings?.meaningLang || 'en';
    const data = await lookupInContext({ term: word, sentence: example, lang }).catch(() => null);
    const entry = entryFromLookup({ word: String(word || ''), example, source }, data);
    const phonetic = data?.phonetic && !looksBritish(data.phonetic) ? data.phonetic : (await withTimeout(lookupIpa(entry.word, { pos: entry.type }), IPA_WAIT_MS, '')) || data?.phonetic;
    entry.ipa = globalThis.LV.formatIpa(phonetic || '');
    return saveEntry(entry);
  },

  /** Looks up and saves the IPA of a word saved without one, so the review card can show it. */
  async FILL_IPA({ key }) {
    const entry = await findCachedEntry(key);
    if (entry.ipa) return { ipa: entry.ipa };
    const ipa = await lookupIpa(entry.word, { pos: entry.type });
    if (!ipa) return { ipa: '' };
    const updated = await queueIpaUpdate(key, ipa);
    syncSoon();
    return { ipa: updated?.ipa || '' };
  },
  SPEAK: ({ text }) => speakOnline(text),

  async REVIEW_ENTRY({ key, rating }) {
    const entry = await findCachedEntry(key);
    const previous = pickReviewFields(entry);
    const wasNew = isNew(entry);
    const fields = schedule(entry, rating, todayStr());
    await queueReviewUpdate(key, fields);
    await bumpReviewLog({ fresh: wasNew ? 1 : 0, reviewed: 1 });
    syncSoon();
    return { fields, previous, wasNew };
  },

  async SET_STATUS({ key, status }) {
    const entry = await findCachedEntry(key);
    const previous = pickReviewFields(entry);
    const fields = status === 'known' ? { status: 'known' } : { status: 'learning', due: entry.due || todayStr(), interval: entry.interval ?? 0 };
    await queueReviewUpdate(key, fields);
    syncSoon(1500);
    return { fields, previous };
  },

  /** Undo: puts back the review fields a word had before the last answer. */
  async RESTORE_REVIEW({ key, previous, wasNew, counted = true }) {
    await findCachedEntry(key);
    await queueReviewUpdate(key, previous || {});
    if (counted) await bumpReviewLog({ fresh: wasNew ? -1 : 0, reviewed: -1 });
    syncSoon();
    return {};
  },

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

  async GET_REVIEW_LOG() {
    return getReviewLog();
  },

  OPEN_REVIEW: () => openExtensionPage('review'),
  OPEN_SENTENCES: () => openExtensionPage('sentences'),
  OPEN_STORIES: () => openExtensionPage('stories'),

  /** A problem on one of LingoLens's own pages (reader, review, popup and others). */
  async LOG_ERROR({ where, message }, sender) {
    const page = (sender?.url && sender.url.startsWith(chrome.runtime.getURL(''))) ? new URL(sender.url).pathname.split('/').slice(-1)[0] : 'page';
    await logError(String(where || page).slice(0, 60), { message: String(message || '') });
    return {};
  },

  /** What the Help page needs for "Copy diagnostics". The page removes personal details before showing it. */
  async GET_DIAGNOSTICS() {
    const [{ errorLog }, words, { settings }, account, config, outbox, allSites, udemy] = await Promise.all([
      chrome.storage.local.get('errorLog'),
      globalThis.LVVocab.readMeta(),
      chrome.storage.sync.get('settings'),
      getAccount(),
      getConfig(),
      readOutbox(),
      chrome.permissions.contains({ origins: ALL_SITES }),
      chrome.permissions.contains({ origins: UDEMY_MATCHES }),
    ]);
    return {
      version: chrome.runtime.getManifest().version,
      signedIn: !!account,
      sheetConnected: !!config,
      words: words?.count || 0,
      waiting: outbox.items.length,
      waitingError: outbox.error?.message || (typeof outbox.error === 'string' ? outbox.error : ''),
      settings: { ...DEFAULT_SETTINGS, ...(settings || {}) },
      permissions: { allSites, udemy },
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

  /** Opens one of LingoLens's own pages, or brings it to the front when it is already open. */
  OPEN_PAGE: ({ page }) => openExtensionPage(page),

  TRANSLATE: ({ texts, lang }) => translateTexts(texts, lang),

  /* The AI features (the AI check in Sentence practice and Bilingual stories). The API key stays in
     this worker, and only LingoLens's own pages may use it, never a script running on a website. */
  AI_CHECK_STATUS: (message, sender) => ownPage(sender, () => getAiStatus()),
  AI_CHECK_SAVE: ({ provider, apiKey, model, region, enabled, access }, sender) => ownPage(sender, () => saveAiConfig({ provider, apiKey, model, region, enabled, access })),
  AI_CHECK_REMOVE: (message, sender) => ownPage(sender, () => removeAiConfig()),
  AI_CHECK: ({ input }, sender) => ownPage(sender, () => checkTranslation(input)),
  AI_STORY: ({ input }, sender) => ownPage(sender, () => writeStory(input)),
  // Without a key: the request to copy into the learner's own AI chat, and the reply pasted back.
  AI_CHECK_PROMPT: ({ input }, sender) => ownPage(sender, () => checkPrompt(input)),
  AI_CHECK_PASTE: ({ input, reply }, sender) => ownPage(sender, () => readPastedCheck(input, reply)),
  AI_STORY_PROMPT: ({ input }, sender) => ownPage(sender, () => storyPrompt(input)),
  AI_STORY_PASTE: ({ input, reply }, sender) => ownPage(sender, () => savePastedStory(input, reply)),

  async OPEN_READER({ file, tabId }) {
    if (tabId != null) await chrome.tabs.update(tabId, { url: readerUrl(file) });
    else await chrome.tabs.create({ url: readerUrl(file) });
    return {};
  },

  async OPEN_IN_CHROME_VIEWER({ url }, sender) {
    if (!/^(https?|file):/i.test(url || '')) throw new Error('This link cannot be opened.');
    await openInChromeViewer(url, sender?.tab?.id);
    return {};
  },
};

const IPA_WAIT_MS = 2500;

/** The promise's value, or the fallback when it fails or takes longer than ms. */
function withTimeout(promise, ms, fallback) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(() => resolve(fallback), ms)));
  return Promise.race([Promise.resolve(promise).catch(() => fallback), late]).finally(() => clearTimeout(timer));
}

async function findCachedEntry(key) {
  const entry = await globalThis.LVVocab.find(key);
  if (!entry) throw new VocabError('NOT_IN_SHEET', 'This word is no longer in your sheet. Please refresh your vocabulary in the popup.');
  return entry;
}

const pickReviewFields = (entry) => Object.fromEntries(REVIEW_FIELDS.map((field) => [field, entry[field] ?? (field === 'interval' || field === 'ease' ? null : '')]));

/* ---------- online pronunciation ---------- */

const OFFSCREEN_PAGE = 'src/offscreen/offscreen.html';
let creatingOffscreen = null;

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PAGE)],
  });
  if (contexts.length) return;
  creatingOffscreen ||= chrome.offscreen
    .createDocument({ url: OFFSCREEN_PAGE, reasons: ['AUDIO_PLAYBACK'], justification: 'Reads words aloud when the browser has no voice of its own.' })
    .finally(() => {
      creatingOffscreen = null;
    });
  await creatingOffscreen;
}

/** Plays the text with online audio, for browsers without a voice of their own (see src/lib/speech.js). */
async function speakOnline(text) {
  const urls = speechUrls(text);
  if (!urls.length) return {};
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'OFFSCREEN_PLAY', urls }).catch(() => null);
  if (!res?.ok) throw new Error('LingoLens could not play the pronunciation. Please check your internet connection and try again.');
  return {};
}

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

/* ---------- lookups that can be stopped ---------- */

const runningLookups = new Map(); // `${formId}|${kind}` -> AbortController

/** Stops the lookups a save form started and no longer waits for, so they do not use the network to the end. */
function stopLookups(formId) {
  if (!formId) return;
  for (const kind of ['meaning', 'related']) {
    runningLookups.get(`${formId}|${kind}`)?.abort();
    runningLookups.delete(`${formId}|${kind}`);
  }
}

/** Runs one lookup for a form. A newer lookup of the same kind from that form, or stopLookups, ends it early. */
async function cancellable(formId, kind, run) {
  if (!formId) return run(undefined);
  const key = `${formId}|${kind}`;
  runningLookups.get(key)?.abort();
  const controller = new AbortController();
  runningLookups.set(key, controller);
  try {
    return await run(controller.signal);
  } catch (err) {
    if (controller.signal.aborted) throw Object.assign(new Error('This lookup was stopped because it is no longer needed.'), { code: 'CANCELLED' });
    throw err;
  } finally {
    if (runningLookups.get(key) === controller) runningLookups.delete(key);
  }
}

// Expected AI check answers (a wrong key, no credit, a busy service) are shown to the learner, not logged.
const QUIET_CODES = new Set(['CANCELLED', 'EMPTY', 'NO_SHEET', 'BAD_BACKUP', 'NO_KEY', 'BAD_KEY', 'BAD_REGION', 'AI_OFF', 'AI_EMPTY', 'AI_PERMISSION', 'AI_AUTH', 'AI_MODEL_ACCESS', 'AI_BILLING', 'AI_BUSY', 'AI_OFFLINE', 'AI_TIMEOUT', 'AI_REFUSED', 'AI_PASTE']);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(message, sender))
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
