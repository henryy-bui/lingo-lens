/*
 * Messages that open something: LingoLens's own pages, the PDF reader and Chrome's PDF viewer.
 */
import { openExtensionPage, openInChromeViewer, openPassageInPanel, readerUrl } from '../pages.js';

export const pageHandlers = {
  OPEN_REVIEW: () => openExtensionPage('review'),
  OPEN_SENTENCES: () => openExtensionPage('sentences'),
  OPEN_STORIES: () => openExtensionPage('stories'),

  /** Opens one of LingoLens's own pages, or brings it to the front when it is already open. */
  OPEN_PAGE: ({ page }) => openExtensionPage(page),

  /** "Translate with AI" in the save form of a website or a video page. */
  TRANSLATE_IN_PANEL({ text, term, passage, source, context }, sender) {
    if (sender?.tab?.id == null) throw new Error('The side panel cannot be opened from here.');
    return openPassageInPanel(sender.tab, { text, term, passage, source, context });
  },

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
