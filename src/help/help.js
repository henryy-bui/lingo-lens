/*
 * The Help page: back up and restore, common questions and, for problem reports, diagnostics.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import '../shared/vocab-cache.js';
import { send } from '../ui/dom.js';
import { backupFileName, describeBackup, parseBackup } from '../shared/backup.js';
import { formatDiagnostics } from '../shared/diagnostics.js';

const { normalizeTerm } = globalThis.LV;
const $ = (id) => document.getElementById(id);
const plural = (n, word, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`;

function showMessage(text, kind = 'info') {
  const el = $('message');
  el.textContent = text;
  el.className = `message ${kind}`;
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest' });
}

async function busy(button, label, task) {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    return await task();
  } finally {
    button.disabled = false;
    button.textContent = before;
  }
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/* ---------- backup ---------- */

$('make-backup').addEventListener('click', (event) =>
  busy(event.currentTarget, 'Preparing the backup', async () => {
    try {
      const { backup, fromCache } = await send('MAKE_BACKUP');
      download(backupFileName(backup.createdAt), JSON.stringify(backup, null, 2));
      $('backup-note').hidden = !fromCache;
      $('backup-note').textContent = 'LingoLens could not read your sheet just now, so this backup was made from the copy on this computer, which keeps the last three examples of each word. For a complete backup, sign in from the popup and try again while you are online.';
      showMessage(`Your backup with ${plural(backup.words.length, 'word')} was downloaded. Keep the file somewhere safe, such as your Google Drive.`, 'success');
    } catch (err) {
      showMessage(err.message, 'error');
    }
  })
);

/* ---------- restore ---------- */

let pending = null; // { text, summary }

$('choose-backup').addEventListener('click', () => $('backup-file').click());
$('backup-file').addEventListener('change', async () => {
  const file = $('backup-file').files?.[0];
  $('backup-file').value = '';
  if (!file) return;
  const text = await file.text();
  const { backup, error } = parseBackup(text);
  if (error) {
    pending = null;
    $('restore-preview').hidden = true;
    showMessage(error, 'error');
    return;
  }
  const vocab = await globalThis.LVVocab.read();
  const summary = describeBackup(backup, (vocab?.entries || []).map((e) => e.key), normalizeTerm);
  pending = { text, summary };
  renderPreview(summary, !!vocab);
});

function renderPreview(summary, connected) {
  const when = summary.createdAt ? new Date(summary.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  $('preview-title').textContent = `This backup${when ? ` from ${when}` : ''}${summary.sheetTitle ? ` of "${summary.sheetTitle}"` : ''} has ${plural(summary.words, 'word')}.`;
  const words = $('part-words');
  words.disabled = !connected || summary.fresh === 0;
  words.checked = !words.disabled;
  $('part-words-text').textContent = !connected
    ? 'Words: please sign in and choose your sheet in the LingoLens popup first.'
    : summary.fresh === 0
      ? `Words: all ${plural(summary.words, 'word')} are already in your sheet, so there is nothing to add.`
      : `Words: add ${plural(summary.fresh, 'word')} that ${summary.fresh === 1 ? 'is' : 'are'} not in your sheet yet.${summary.existing ? ` ${plural(summary.existing, 'word')} already saved ${summary.existing === 1 ? 'stays' : 'stay'} as ${summary.existing === 1 ? 'it is' : 'they are'}.` : ''}`;
  $('part-settings').disabled = !summary.hasSettings;
  $('part-settings').checked = summary.hasSettings;
  $('part-history').disabled = summary.historyDays === 0;
  $('part-history').checked = summary.historyDays > 0;
  $('part-history-text').textContent = summary.historyDays ? `Review history: ${plural(summary.historyDays, 'day')} of reviews, for your streak and the progress page.` : 'Review history: none in this backup.';
  $('restore-preview').hidden = false;
  $('message').hidden = true;
}

$('restore-cancel').addEventListener('click', () => {
  pending = null;
  $('restore-preview').hidden = true;
});

$('restore-now').addEventListener('click', (event) => {
  if (!pending) return;
  const parts = { words: $('part-words').checked, settings: $('part-settings').checked, history: $('part-history').checked };
  if (!parts.words && !parts.settings && !parts.history) return showMessage('Please choose what to restore.', 'info');
  return busy(event.currentTarget, 'Restoring', async () => {
    try {
      const result = await send('RESTORE_BACKUP', { text: pending.text, parts });
      const done = [];
      if (parts.words) done.push(`added ${plural(result.added, 'word')} to your sheet`);
      if (result.settings) done.push('restored your settings');
      if (parts.history) done.push(`restored ${plural(result.historyDays, 'day')} of review history`);
      pending = null;
      $('restore-preview').hidden = true;
      showMessage(done.length ? `Done. LingoLens ${done.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : 'Done. There was nothing new to restore.', 'success');
    } catch (err) {
      showMessage(err.message, 'error');
    }
  });
});

/* ---------- diagnostics ---------- */

async function diagnosticsText() {
  const info = await send('GET_DIAGNOSTICS');
  const brand = navigator.userAgentData?.brands?.find((b) => /Chrome|Edge|Brave|Opera/.test(b.brand));
  const chromeVersion = navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1];
  return formatDiagnostics({
    ...info,
    browser: brand ? `${brand.brand} ${brand.version}` : chromeVersion ? `Chrome ${chromeVersion}` : navigator.userAgent,
    platform: navigator.userAgentData?.platform || navigator.platform,
    language: navigator.language,
  });
}

$('show-diagnostics').addEventListener('click', async () => {
  try {
    $('diagnostics-text').textContent = await diagnosticsText();
    $('diagnostics-text').hidden = false;
  } catch (err) {
    showMessage(err.message, 'error');
  }
});

$('copy-diagnostics').addEventListener('click', async () => {
  try {
    const text = await diagnosticsText();
    $('diagnostics-text').textContent = text;
    $('diagnostics-text').hidden = false;
    await navigator.clipboard.writeText(text);
    showMessage('The diagnostics were copied. Paste them into your message with a few words about what happened.', 'success');
  } catch (err) {
    showMessage(`The diagnostics could not be copied (${err.message}). You can select the text below and copy it instead.`, 'error');
  }
});

$('clear-errors').addEventListener('click', async () => {
  await send('CLEAR_ERROR_LOG');
  if (!$('diagnostics-text').hidden) $('diagnostics-text').textContent = await diagnosticsText();
  showMessage('The problem list was cleared.', 'success');
});

/* ---------- clear the data on this computer ---------- */

/** What would be lost, so the confirmation can say so plainly. */
async function describeLocalData() {
  const [{ outbox, reviewHistory, authAccount }, vocab] = await Promise.all([chrome.storage.local.get(['outbox', 'reviewHistory', 'authAccount']), globalThis.LVVocab.read()]);
  const lines = [];
  const waiting = outbox?.items?.length || 0;
  if (waiting) lines.push(`${plural(waiting, 'change')} not yet sent to your sheet will be lost. Please press Sync now in the popup first if you can.`);
  const days = Object.keys(reviewHistory || {}).length;
  if (days) lines.push(`${plural(days, 'day')} of review history, used for your streak and the progress page, will be removed.`);
  if (vocab?.entries?.length) lines.push(`The copy of your ${plural(vocab.entries.length, 'word')} is removed from this computer. The words stay in your Google Sheet.`);
  if (authAccount) lines.push('You will be signed out of LingoLens.');
  if (!lines.length) lines.push('LingoLens keeps very little on this computer right now.');
  return lines;
}

$('clear-local').addEventListener('click', async () => {
  const list = $('clear-warnings');
  list.replaceChildren(...(await describeLocalData()).map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  $('clear-confirm').hidden = false;
  $('message').hidden = true;
});

$('clear-cancel').addEventListener('click', () => {
  $('clear-confirm').hidden = true;
});

$('clear-now').addEventListener('click', (event) =>
  busy(event.currentTarget, 'Clearing', async () => {
    try {
      await send('CLEAR_LOCAL_DATA');
      pending = null;
      $('restore-preview').hidden = true;
      $('clear-confirm').hidden = true;
      $('diagnostics-text').hidden = true;
      showMessage('The data on this computer was cleared and you were signed out. Your Google Sheet and settings are unchanged. Open the popup to sign in again.', 'success');
    } catch (err) {
      showMessage(err.message, 'error');
    }
  })
);
