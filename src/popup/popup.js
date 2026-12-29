import '../ui/report-errors.js';
import '../shared/common.js';
import '../shared/vocab-cache.js';
import { looksLikePdfUrl } from '../shared/text-tools.js';
import { countToday, queueOptions, todayStr } from '../shared/srs.js';
import { activeDays, goalLine, goalStatus, streaks } from '../shared/progress.js';
import { exportFileName, selectForExport, toAnki, toCsv } from '../shared/export.js';

const { DEFAULT_SETTINGS } = globalThis.LV;
const $ = (id) => document.getElementById(id);

let state = { signedIn: false, profile: null, config: null };

async function send(type, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type, ...payload });
  if (!res?.ok) throw Object.assign(new Error(res?.error || 'Something went wrong.'), { code: res?.code, spreadsheetId: res?.spreadsheetId });
  return res.data;
}

/** Opens Google's file picker (narrowed to one sheet when fileId is given) and connects the chosen sheet. */
function pickSheet(button, fileId = '') {
  return busy(button, 'Opening Google', async () => {
    try {
      const result = await send('PICK_SHEET', { fileId });
      showConnected(result);
      await renderAll();
    } catch (err) {
      handleError(err);
    }
  });
}

function showConnected(result) {
  let text = `Connected to "${result.config.spreadsheetTitle}". Found ${result.count} ${result.count === 1 ? 'entry' : 'entries'}.`;
  if (result.addedColumns?.length) text += ` Added these columns: ${result.addedColumns.join(', ')}.`;
  showMessage(text, 'success');
}

/**
 * When Google needs the learner to sign in again, show the sign in card instead of a dead end.
 * When LingoLens may not open the sheet, offer Google's file picker to give it access.
 */
function handleError(err) {
  showMessage(err.message, 'error');
  if (err.code === 'NEED_ACCESS') {
    const fileId = err.spreadsheetId || state.config?.spreadsheetId || '';
    const button = Object.assign(document.createElement('button'), { className: 'btn primary small', type: 'button', textContent: 'Choose the sheet' });
    button.addEventListener('click', () => pickSheet(button, fileId));
    $('message').append(document.createElement('br'), button);
  }
  if (err.code === 'AUTH' && state.signedIn) {
    $('signed-in').hidden = true;
    $('signed-out').hidden = false;
  }
}

function showMessage(text, kind = 'info') {
  const el = $('message');
  el.textContent = text;
  el.className = `message ${kind}`;
  el.hidden = !text;
}

async function busy(button, label, task) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    return await task();
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function timeAgo(ms) {
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

/* ---------- rendering ---------- */

function renderProfile(profile) {
  $('profile-name').textContent = profile?.name || 'Signed in';
  $('profile-email').textContent = profile?.email || '';
  const avatar = $('avatar');
  avatar.hidden = !profile?.picture;
  if (profile?.picture) avatar.src = profile.picture;
}

function showSheetForm(show) {
  $('sheet-form').hidden = !show;
  $('sheet-connected').hidden = show || !state.config;
  $('cancel-change').hidden = !state.config;
  if (show) $('pick-sheet').focus();
}

async function renderVocab() {
  const vocab = await globalThis.LVVocab.read();
  const config = state.config;
  const entries = vocab?.entries || [];

  if (config) {
    const link = $('sheet-link');
    link.textContent = config.spreadsheetTitle;
    link.href = config.url;
    const parts = [`Tab "${config.sheetTitle}"`, `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`];
    if (vocab?.loadedAt) parts.push(`synced ${timeAgo(vocab.loadedAt)}`);
    $('sheet-meta').textContent = parts.join('  |  ');
  }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function renderReview() {
  const card = $('review-card');
  if (!state.signedIn || !state.config) {
    card.hidden = true;
    $('export-card').hidden = true;
    return;
  }
  const [vocab, { reviewLog, reviewHistory }, { settings }] = await Promise.all([
    globalThis.LVVocab.read(),
    chrome.storage.local.get(['reviewLog', 'reviewHistory']),
    chrome.storage.sync.get('settings'),
  ]);
  const entries = vocab?.entries || [];
  card.hidden = entries.length === 0;
  $('export-card').hidden = entries.length === 0;
  if (!entries.length) return;

  const current = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const counts = countToday(entries, queueOptions(current, reviewLog?.date === todayStr() ? reviewLog : null));
  // Reviews beyond the daily limit wait for another day.
  const held = counts.held ? ` ${plural(counts.held, 'more review')} ${counts.held === 1 ? 'waits' : 'wait'} for another day.` : '';

  if (counts.total === 0) {
    $('review-summary').textContent = `You are all caught up for today.${held}`;
  } else {
    const parts = [];
    if (counts.due) parts.push(`${counts.due} to review`);
    if (counts.fresh) parts.push(`${counts.fresh} new`);
    $('review-summary').textContent = `${plural(counts.total, 'word')} for today: ${parts.join(' and ')}.${held}`;
  }
  $('start-review').textContent = counts.total ? 'Start review' : 'Open review';
  const notStarted = entries.length - counts.learning - counts.known;
  $('review-progress').textContent = `Learning ${counts.learning}, known ${counts.known}, not started ${notStarted}`;
  const line = goalLine(streaks(activeDays(entries, reviewHistory)), goalStatus(reviewLog?.date === todayStr() ? reviewLog : null, current.dailyGoal));
  $('review-goal').textContent = line;
  $('review-goal').hidden = !line;
}

async function renderSync() {
  const card = $('sync-card');
  const { outbox } = await chrome.storage.local.get('outbox');
  const items = outbox?.items || [];
  const key = state.config ? `${state.config.spreadsheetId}:${state.config.sheetId}` : null;
  const mine = items.filter((item) => item.sheetKey === key).length;
  const other = items.length - mine;
  card.hidden = !state.signedIn || items.length === 0;
  if (card.hidden) return;

  $('sync-text').textContent = mine
    ? `${plural(mine, 'change')} saved on this computer ${mine === 1 ? 'is' : 'are'} waiting to be added to your sheet. LingoLens keeps trying in the background.`
    : '';
  $('sync-text').hidden = !mine;
  $('sync-now').parentElement.hidden = !mine;
  const error = mine && outbox.error ? outbox.error.message : '';
  $('sync-error').textContent = error ? `Last attempt: ${error}` : '';
  $('sync-error').hidden = !error;
  $('sync-access').hidden = !(mine && outbox.error?.code === 'NEED_ACCESS');

  $('other-sheet').hidden = !other;
  $('other-text').textContent = `${plural(other, 'change')} ${other === 1 ? 'belongs' : 'belong'} to a sheet you are no longer connected to.`;
}

/* ---------- export ---------- */

const EXPORT_HINTS = {
  anki: 'In Anki, choose File, then Import, and pick the downloaded file. The cards go into a deck called LingoLens. Importing a newer export later updates the same cards instead of adding copies.',
  csv: 'Each word is one row. Examples and sources are kept on separate lines inside their cells.',
};

function renderExportHint() {
  $('export-hint').textContent = EXPORT_HINTS[$('export-format').value];
}

function download(text, fileName, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function exportWords(button) {
  await busy(button, 'Preparing', async () => {
    try {
      const format = $('export-format').value;
      const { entries, fromCache } = await send('EXPORT_ENTRIES');
      const chosen = selectForExport(entries, { skipKnown: $('export-skip-known').checked });
      if (!chosen.length) {
        showMessage('There are no words to export yet.', 'info');
        return;
      }
      const text = format === 'anki' ? toAnki(chosen) : toCsv(chosen);
      download(text, exportFileName(format), format === 'anki' ? 'text/plain;charset=utf-8' : 'text/csv;charset=utf-8');
      let message = `Exported ${plural(chosen.length, 'word')}.`;
      if (fromCache) message += ' Google could not be reached, so each word includes only its last few examples.';
      showMessage(message, fromCache ? 'info' : 'success');
    } catch (err) {
      handleError(err);
    }
  });
}

async function renderSettings() {
  const { settings } = await chrome.storage.sync.get('settings');
  const current = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  for (const input of document.querySelectorAll('[data-setting]')) {
    const value = current[input.dataset.setting];
    if (input.type === 'checkbox') input.checked = !!value;
    else input.value = value;
  }
}

async function renderAll() {
  try {
    state = await send('GET_STATE');
  } catch (err) {
    showMessage(err.message, 'error');
    return;
  }
  $('loading').hidden = true;
  $('signed-out').hidden = state.signedIn;
  $('signed-in').hidden = !state.signedIn;
  if (state.signedIn) {
    renderProfile(state.profile);
    showSheetForm(!state.config);
  }
  await Promise.all([state.signedIn ? renderVocab() : null, renderReview(), renderSync()]);
}

/* ---------- Home and Settings ---------- */

const TABS = ['home', 'settings'];

/** Shows one view of the popup: Home (review, the sheet and the pages) or Settings. */
function showView(name, { focus = false } = {}) {
  for (const view of TABS) {
    const tab = $(`tab-${view}`);
    const selected = view === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(`view-${view}`).hidden = !selected;
    if (selected && focus) tab.focus();
  }
  window.scrollTo(0, 0);
}

function bindTabs() {
  for (const view of TABS) $(`tab-${view}`).addEventListener('click', () => showView(view));
  // The arrow keys move between the tabs, as in any list of tabs.
  $('tab-home').parentElement.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const now = TABS.findIndex((view) => $(`tab-${view}`).getAttribute('aria-selected') === 'true');
    const next = (now + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    showView(TABS[next], { focus: true });
    event.preventDefault();
  });
}

/* ---------- actions ---------- */

function bindEvents() {
  bindTabs();
  $('sign-in').addEventListener('click', (event) =>
    busy(event.currentTarget, 'Opening Google sign in', async () => {
      try {
        const { profile, reset } = await send('SIGN_IN');
        showMessage(
          reset
            ? `Signed in as ${profile.email}. The sheet and words from the previous account were cleared from LingoLens. They are still in that account's Google Sheet.`
            : ''
        );
        await renderAll();
      } catch (err) {
        showMessage(err.message, 'error');
      }
    })
  );

  $('sign-out').addEventListener('click', async () => {
    try {
      await send('SIGN_OUT');
      showMessage('You are signed out.');
      await renderAll();
    } catch (err) {
      showMessage(err.message, 'error');
    }
  });

  $('sheet-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const button = event.submitter || event.currentTarget.querySelector('[type=submit]');
    busy(button, 'Connecting', async () => {
      try {
        const result = await send('CONNECT_SHEET', { url: $('sheet-url').value });
        $('sheet-url').value = '';
        showConnected(result);
        await renderAll();
      } catch (err) {
        handleError(err);
      }
    });
  });

  $('create-sheet').addEventListener('click', (event) =>
    busy(event.currentTarget, 'Creating', async () => {
      try {
        const result = await send('CREATE_SHEET');
        showMessage(`Created "${result.config.spreadsheetTitle}" in your Google Drive and connected it.`, 'success');
        await renderAll();
      } catch (err) {
        handleError(err);
      }
    })
  );

  $('pick-sheet').addEventListener('click', (event) => pickSheet(event.currentTarget));
  $('sync-access').addEventListener('click', (event) => pickSheet(event.currentTarget, state.config?.spreadsheetId || ''));
  $('change-sheet').addEventListener('click', () => showSheetForm(true));
  $('cancel-change').addEventListener('click', () => showSheetForm(false));

  $('refresh').addEventListener('click', (event) =>
    busy(event.currentTarget, 'Refreshing', async () => {
      try {
        const result = await send('REFRESH_VOCAB', { maxAgeMs: 0 });
        showMessage(`Synced ${result.count} ${result.count === 1 ? 'entry' : 'entries'} from your sheet.`, 'success');
        await renderVocab();
      } catch (err) {
        handleError(err);
      }
    })
  );

  for (const input of document.querySelectorAll('[data-setting]')) {
    input.addEventListener('change', async () => {
      const { settings } = await chrome.storage.sync.get('settings');
      const next = { ...DEFAULT_SETTINGS, ...(settings || {}) };
      next[input.dataset.setting] = input.type === 'checkbox' ? input.checked : input.value;
      await chrome.storage.sync.set({ settings: next });
    });
  }

  $('export-format').addEventListener('change', renderExportHint);
  $('export').addEventListener('click', (event) => exportWords(event.currentTarget));
  renderExportHint();

  for (const button of document.querySelectorAll('[data-page]')) {
    button.addEventListener('click', async () => {
      try {
        await send('OPEN_PAGE', { page: button.dataset.page });
        window.close();
      } catch (err) {
        handleError(err);
      }
    });
  }

  $('start-review').addEventListener('click', async () => {
    try {
      await send('OPEN_REVIEW');
      window.close();
    } catch (err) {
      handleError(err);
    }
  });

  $('open-sentences').addEventListener('click', async () => {
    try {
      await send('OPEN_SENTENCES');
      window.close();
    } catch (err) {
      handleError(err);
    }
  });

  $('open-stories').addEventListener('click', async () => {
    try {
      await send('OPEN_STORIES');
      window.close();
    } catch (err) {
      handleError(err);
    }
  });

  $('sync-now').addEventListener('click', (event) =>
    busy(event.currentTarget, 'Syncing', async () => {
      try {
        const result = await send('SYNC_NOW');
        showMessage(result.sent ? `Added ${plural(result.sent, 'change')} to your sheet.` : 'Everything is already in your sheet.', 'success');
      } catch (err) {
        handleError(err);
      }
      await renderSync();
    })
  );

  $('discard-other').addEventListener('click', async () => {
    if (!confirm('Discard the changes that belong to your previous sheet? They have not been saved anywhere else.')) return;
    await send('DISCARD_OTHER_SHEETS').catch((err) => handleError(err));
    await renderSync();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    const words = globalThis.LVVocab.touches(changes, area);
    if (words && state.signedIn) renderVocab();
    if (words || (area === 'local' && changes.reviewLog)) renderReview();
    if (area === 'sync' && changes.settings) renderReview();
    if (area === 'local' && changes.outbox) renderSync();
  });
}

async function getSettings() {
  const { settings } = await chrome.storage.sync.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function updateSettings(patch) {
  await chrome.storage.sync.set({ settings: { ...(await getSettings()), ...patch } });
}

async function setupWebControls(tab) {
  // Each needs access to websites, which Chrome asks for the first time one is turned on.
  const toggles = { webButton: $('web-button'), webHighlight: $('web-highlight'), openPdfInReader: $('pdf-auto'), udemy: $('udemy-bar'), coursera: $('coursera-bar'), netflix: $('netflix-bar') };
  const ALL = ['<all_urls>'];
  const UDEMY = ['https://*.udemy.com/*'];
  const COURSERA = ['https://*.coursera.org/*'];
  const NETFLIX = ['https://www.netflix.com/*'];
  const originsFor = (key) => (key === 'udemy' ? UDEMY : key === 'coursera' ? COURSERA : key === 'netflix' ? NETFLIX : ALL);
  const [all, udemy, coursera, netflix] = await Promise.all([ALL, UDEMY, COURSERA, NETFLIX].map((origins) => chrome.permissions.contains({ origins })));
  const access = { [ALL[0]]: all, [UDEMY[0]]: udemy, [COURSERA[0]]: coursera, [NETFLIX[0]]: netflix };
  let host = null;
  try {
    const url = new URL(tab?.url || '');
    if (url.protocol === 'http:' || url.protocol === 'https:') host = url.hostname;
  } catch {
    host = null;
  }

  async function render() {
    const settings = await getSettings();
    for (const [key, toggle] of Object.entries(toggles)) {
      const allowed = access[originsFor(key)[0]];
      toggle.checked = !!settings[key] && allowed;
      // Turned on on another computer of the account: Chrome has to allow it on each computer.
      const label = toggle.closest('label');
      const note = label.nextElementSibling?.classList.contains('wish') ? label.nextElementSibling : null;
      if (settings[key] && !allowed && !note) label.after(Object.assign(document.createElement('p'), { className: 'hint wish', textContent: 'This is turned on for your account. Tick it to allow it on this computer too.' }));
      else if (!(settings[key] && !allowed) && note) note.remove();
    }
    const disabled = (settings.disabledSites || []).includes(host);
    $('site-row').hidden = !(toggles.webButton.checked || toggles.webHighlight.checked) || !host;
    $('site-text').textContent = disabled ? `Turned off on ${host}` : `Working on ${host}`;
    $('site-toggle').textContent = disabled ? 'Turn on here' : 'Turn off here';
  }

  const messages = {
    webButton: ['LingoLens needs access to websites to show the Save button. You can still use the shortcut or the right click menu without it.', 'Done. Reload any open tabs to see the Save button there.'],
    webHighlight: ['LingoLens needs access to websites to highlight your words there.', 'Done. Reload any open tabs to see your words highlighted there.'],
    openPdfInReader: ['LingoLens needs access to websites to open their PDFs in the reader.', 'Done. PDF links now open in the LingoLens Reader. The reader menu can still open a PDF in the Chrome viewer.'],
    udemy: ['LingoLens needs access to udemy.com to show subtitles there.', 'Done. Reload any open Udemy lectures to see the LingoLens subtitles. Turn on subtitles in the Udemy player so LingoLens can read them.'],
    coursera: ['LingoLens needs access to coursera.org to show subtitles there.', 'Done. Reload any open Coursera lectures to see the LingoLens subtitles.'],
    netflix: ['LingoLens needs access to netflix.com to show subtitles there.', 'Done. Reload any open Netflix tabs to see the LingoLens subtitles, on titles that have English subtitles.'],
  };
  for (const [key, toggle] of Object.entries(toggles)) {
    toggle.addEventListener('change', async () => {
      if (toggle.checked) {
        // permissions.request must be the first await so Chrome still sees the click.
        const origins = originsFor(key);
        access[origins[0]] = await chrome.permissions.request({ origins }).catch(() => false);
        if (!access[origins[0]]) {
          toggle.checked = false;
          showMessage(messages[key][0], 'info');
          return;
        }
        showMessage(messages[key][1], 'success');
      }
      await updateSettings({ [key]: toggle.checked });
      await render();
    });
  }

  $('site-toggle').addEventListener('click', async () => {
    const settings = await getSettings();
    const sites = new Set(settings.disabledSites || []);
    if (sites.has(host)) sites.delete(host);
    else sites.add(host);
    await updateSettings({ disabledSites: [...sites] });
    await render();
  });

  const commands = await chrome.commands.getAll().catch(() => []);
  const shortcut = commands.find((c) => c.name === 'save-selection')?.shortcut;
  $('shortcut').textContent = shortcut || 'no shortcut set';

  await render();
}

async function setupPdfButtons(tab) {
  const currentPdf = tab?.url && looksLikePdfUrl(tab.url) ? tab.url : null;
  $('open-current-pdf').hidden = !currentPdf;
  $('open-current-pdf').addEventListener('click', async () => {
    await send('OPEN_READER', { file: currentPdf, tabId: tab.id });
    window.close();
  });
  $('open-reader').addEventListener('click', async () => {
    await send('OPEN_READER', {});
    window.close();
  });
}

async function init() {
  bindEvents();
  // activeTab lets the popup see the current tab's URL after the user clicks the toolbar icon.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  // Every part is gathered at the same time and shown in one step, so the popup does not jump as the parts arrive.
  const parts = [setupPdfButtons(tab), setupWebControls(tab), renderSettings(), renderAll()];
  await Promise.allSettled(parts);
  $('loading').hidden = true;
  document.body.classList.remove('starting');
  if (state.signedIn && state.config) {
    send('REFRESH_VOCAB', { maxAgeMs: 60_000 })
      .then(renderVocab)
      .catch((err) => handleError(err));
  }
  await Promise.all(parts); // a part that failed is still reported
}

init();
