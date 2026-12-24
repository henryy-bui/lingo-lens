/*
 * Where LingoLens runs and what it opens: the right click menu, the scripts registered for websites
 * and the lecture sites (Udemy, Coursera), the rules that send PDF links to the reader, the side panel and LingoLens's own pages.
 */
import { CLIP_RULE_ID, clipRefererRule } from '../shared/clip.js';
import { logError } from './log.js';

const READER_PAGE = 'src/reader/reader.html';
const PDF_URL_PATTERNS = ['*://*/*.pdf', '*://*/*.pdf?*', '*://*/*.PDF', '*://*/*.PDF?*', 'file:///*.pdf', 'file:///*.PDF'];

/** The PDF reader with a PDF, or the library to choose one. */
export const readerUrl = (file) => chrome.runtime.getURL(file ? `${READER_PAGE}?file=${encodeURIComponent(file)}` : 'src/text/text.html');

export function setupContextMenus() {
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
// The CEFR word list is not here: web.js loads it only when "Mark harder words" is on.
const WEB_SCRIPT_FILES = ['src/shared/common.js', 'src/shared/vocab-cache.js', 'src/content/web.js'];
export const ALL_SITES = ['<all_urls>'];
const RESTRICTED_HOSTS = new Set(['chromewebstore.google.com', 'chrome.google.com']);

/** Registers the website script when the Save button or highlighting is on and access was granted. */
export async function syncWebScript() {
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

export function canRunOn(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return ['http:', 'https:', 'file:'].includes(protocol) && !RESTRICTED_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

/** Opens the save form on the page itself. activeTab (granted by the click or shortcut) allows the injection. */
export async function openFormInPage(tabId, frameId = 0, selectionText = '') {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: WEB_SCRIPT_FILES });
  const res = await chrome.tabs.sendMessage(tabId, { type: 'LV_OPEN_SELECTION', selectionText }, { frameId });
  if (!res?.ok) throw new Error(res?.error || 'Could not open the form on this page.');
}

/* ---------- lecture and video sites: Udemy, Coursera and Netflix ---------- */

// Udemy for Business uses company.udemy.com, so every subdomain is included.
export const UDEMY_MATCHES = ['https://*.udemy.com/*'];
export const COURSERA_MATCHES = ['https://*.coursera.org/*'];
export const NETFLIX_MATCHES = ['https://www.netflix.com/*'];
/* The shared subtitle bar (video-bar.js) and what it needs, followed by the script of the site. The CEFR word list is loaded only when needed. */
const barScripts = (site) => ['src/shared/common.js', 'src/shared/vocab-cache.js', 'src/shared/captions.js', 'src/content/video-shared.js', 'src/content/video-bar.js', site];

/* One entry for each lecture site: the setting that turns it on, the pages it runs on and its scripts. */
export const LECTURE_SITES = [
  {
    setting: 'udemy',
    name: 'Udemy',
    matches: UDEMY_MATCHES,
    scripts: [
      { id: 'lingolens-udemy-hook', matches: UDEMY_MATCHES, js: ['src/content/udemy-hook.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: true },
      { id: 'lingolens-udemy', matches: UDEMY_MATCHES, js: barScripts('src/content/udemy.js'), runAt: 'document_idle', persistAcrossSessions: true },
    ],
  },
  {
    setting: 'coursera',
    name: 'Coursera',
    matches: COURSERA_MATCHES,
    scripts: [{ id: 'lingolens-coursera', matches: COURSERA_MATCHES, js: barScripts('src/content/coursera.js'), runAt: 'document_idle', persistAcrossSessions: true }],
  },
  {
    setting: 'netflix',
    name: 'Netflix',
    matches: NETFLIX_MATCHES,
    scripts: [
      { id: 'lingolens-netflix-hook', matches: NETFLIX_MATCHES, js: ['src/content/netflix-hook.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: true },
      { id: 'lingolens-netflix', matches: NETFLIX_MATCHES, js: barScripts('src/content/netflix.js'), runAt: 'document_idle', persistAcrossSessions: true },
    ],
  },
];

/** Registers the scripts of each lecture site while its setting is on and access to the site was granted. */
export async function syncLectureScripts() {
  const { settings } = await chrome.storage.sync.get('settings').catch(() => ({}));
  for (const site of LECTURE_SITES) {
    try {
      const wanted = !!settings?.[site.setting] && (await chrome.permissions.contains({ origins: site.matches }));
      const ids = site.scripts.map((script) => script.id);
      const registered = await chrome.scripting.getRegisteredContentScripts({ ids });
      if (wanted && registered.length !== ids.length) {
        if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: registered.map((script) => script.id) });
        await chrome.scripting.registerContentScripts(site.scripts);
      } else if (!wanted && registered.length) {
        await chrome.scripting.unregisterContentScripts({ ids: registered.map((script) => script.id) });
      }
    } catch (err) {
      logError(`${site.name} scripts`, err);
    }
  }
}

/* ---------- opening PDF links in the reader ---------- */

const PDF_RULE_ID = 1;
// Links that end in .pdf, with or without a query. The reader reads the whole link after ?file=.
const PDF_LINK_REGEX = '^https?://[^?#]*\\.[pP][dD][fF](\\?[^#]*)?$';

/** Adds or removes the rule that sends PDF links to the reader, to match the setting. */
export async function syncPdfRule() {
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
export async function syncClipRule() {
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
export async function openInChromeViewer(url, openerTabId) {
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

export function openSidePanel(tab, selectionText, pageUrl) {
  // sidePanel.open must run straight away, while Chrome still treats this as a user action.
  if (tab?.id != null && tab.id >= 0) chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  else if (tab?.windowId != null) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  chrome.storage.session.set({ pendingSelection: { text: selectionText || '', pageUrl: pageUrl || '', title: tab?.title || '', at: Date.now() } });
}

/**
 * Moves a passage from the save form on a website or a video page to the side panel, where the learner can have it
 * translated with their own AI key. The side panel waits for a click there, so a website can never use the key.
 */
export async function openPassageInPanel(tab, { text, term, passage, source, context }) {
  // As above: the panel opens first, while Chrome still treats this as the learner's click.
  const opened = chrome.sidePanel.open({ tabId: tab.id });
  const short = (value, max) => String(value ?? '').slice(0, max);
  await chrome.storage.session.set({
    pendingSelection: {
      fromForm: true,
      passage: !!passage,
      text: short(text, 2000),
      term: short(term, 1000),
      source: short(source, 4000),
      context: { title: short(context?.title, 300), heading: short(context?.heading, 300), before: String(context?.before ?? '').slice(-2000), after: short(context?.after, 2000) },
      at: Date.now(),
    },
  });
  await opened;
  return {};
}

const EXTENSION_PAGES = { review: 'src/review/review.html', sentences: 'src/sentences/sentences.html', grammar: 'src/grammar/grammar.html', stories: 'src/stories/stories.html', words: 'src/words/words.html', text: 'src/text/text.html', progress: 'src/progress/progress.html', help: 'src/help/help.html', welcome: 'src/welcome/welcome.html' };

export async function openExtensionPage(page) {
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
