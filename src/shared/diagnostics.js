/*
 * Diagnostics for problem reports: a short list of recent errors and a summary of how LingoLens is
 * set up. Before anything is shown or copied, personal details are removed: email addresses, sheet
 * IDs, sign in tokens, the query part of links and local file paths. No words, meanings or
 * examples are ever included.
 *
 * Pure functions only, so the background, the Help page and Node tests share them.
 */
export const ERROR_LOG_LIMIT = 50;
const MAX_MESSAGE = 400;

/** Removes personal details from a piece of text. */
export function redact(value) {
  return (
    String(value ?? '')
      // Sign in tokens and API keys.
      .replace(/\bya29\.[\w-]+/g, '[token]')
      .replace(/\bBearer\s+[\w.~+/-]+=*/gi, 'Bearer [token]')
      .replace(/\bAIza[\w-]{20,}/g, '[key]')
      // Email addresses.
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
      // Google Sheets and Drive file IDs.
      .replace(/(\/spreadsheets\/d\/|\/file\/d\/|[?&]id=)[\w-]{10,}/g, '$1[id]')
      .replace(/\b(spreadsheetId|fileId|sheetId)(["':=\s]+)[\w-]{10,}/gi, '$1$2[id]')
      // Local file paths.
      .replace(/file:\/\/\/[^\s"'<>)]*/gi, 'file:///[file]')
      .replace(/\b[A-Z]:\\[^\s"'<>]*/g, '[file]')
      .replace(/(^|[\s"'(])\/(home|Users|tmp|var|mnt)\/[^\s"'<>)]*/g, '$1[file]')
      // The query and fragment of web links, which can carry search terms or IDs.
      .replace(/(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>)]*/gi, '$1?[…]')
      // Anything else that looks like a long secret.
      .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[id]')
  );
}

/** One entry for the error log, short and without personal details. */
export function errorEntry({ where = '', code = '', message = '', at = Date.now() } = {}) {
  const text = redact(message).replace(/\s+/g, ' ').trim();
  return { at, where: redact(where).slice(0, 80), code: String(code || '').slice(0, 40), message: text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE - 1)}…` : text };
}

/** Adds an entry to the log, newest last. The same error repeated straight away is counted, not repeated. */
export function addToErrorLog(log, entry) {
  const list = Array.isArray(log) ? log.slice() : [];
  const last = list[list.length - 1];
  if (last && last.where === entry.where && last.code === entry.code && last.message === entry.message) {
    list[list.length - 1] = { ...last, at: entry.at, count: (last.count || 1) + 1 };
  } else {
    list.push(entry);
  }
  return list.slice(-ERROR_LOG_LIMIT);
}

const yesNo = (value) => (value ? 'on' : 'off');
const when = (at) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
};

/**
 * The text a learner copies into a problem report. info: { version, browser, platform, language,
 * signedIn, sheetConnected, words, waiting, waitingError, settings, permissions, errors }.
 */
export function formatDiagnostics(info) {
  const s = info.settings || {};
  const lines = [
    'LingoLens diagnostics',
    `Version: ${info.version || 'unknown'}`,
    `Browser: ${info.browser || 'unknown'}`,
    `System: ${info.platform || 'unknown'}, language ${info.language || 'unknown'}`,
    `Signed in: ${info.signedIn ? 'yes' : 'no'}`,
    `Sheet connected: ${info.sheetConnected ? 'yes' : 'no'}`,
    `Words on this computer: ${info.words ?? 0}`,
    `Changes waiting for the sheet: ${info.waiting ?? 0}${info.waitingError ? ` (${redact(info.waitingError)})` : ''}`,
    `Access to all websites: ${info.permissions?.allSites ? 'allowed' : 'not allowed'}`,
    `Access to udemy.com: ${info.permissions?.udemy ? 'allowed' : 'not allowed'}`,
    `Access to coursera.org: ${info.permissions?.coursera ? 'allowed' : 'not allowed'}`,
    `Access to netflix.com: ${info.permissions?.netflix ? 'allowed' : 'not allowed'}`,
    `Settings: YouTube bar ${yesNo(s.enabled)}, translation ${yesNo(s.dualSubtitles)}, Save button on websites ${yesNo(s.webButton)}, highlighting on websites ${yesNo(s.webHighlight)}, PDF links in the reader ${yesNo(s.openPdfInReader)}, Udemy ${yesNo(s.udemy)}, Coursera ${yesNo(s.coursera)}, Netflix ${yesNo(s.netflix)}, LingoLens keys on those sites ${yesNo(s.lectureKeys)}, level marks ${s.levelMarks || 'off'}, language ${s.meaningLang || 'en'}, new words a day ${s.newPerDay ?? ''}, sites turned off ${(s.disabledSites || []).length}, review cards ${s.reviewCards || 'mixed'}`,
    '',
  ];
  const errors = info.errors || [];
  if (!errors.length) lines.push('Recent problems: none');
  else {
    lines.push(`Recent problems (${errors.length}, newest first):`);
    for (const e of errors.slice().reverse()) {
      lines.push(`- ${when(e.at)} ${e.where}${e.code ? ` [${e.code}]` : ''}${e.count > 1 ? ` (${e.count} times)` : ''}: ${redact(e.message)}`);
    }
  }
  return lines.join('\n');
}
