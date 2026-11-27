import '../shared/common.js';
import { looksLikePdfUrl } from '../shared/text-tools.js';

const { DEFAULT_SETTINGS } = globalThis.LV;
const $ = (id) => document.getElementById(id);

let state = { signedIn: false, profile: null, config: null };

async function send(type, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type, ...payload });
  if (!res?.ok) throw Object.assign(new Error(res?.error || 'Something went wrong.'), { code: res?.code });
  return res.data;
}

/** When Google needs the learner to sign in again, show the sign in card instead of a dead end. */
function handleError(err) {
  showMessage(err.message, 'error');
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
  if (show) $('sheet-url').focus();
}

async function renderVocab() {
  const { vocab } = await chrome.storage.local.get('vocab');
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

  const recent = [...entries].sort((a, b) => b.row - a.row).slice(0, 6);
  $('recent-card').hidden = !config || recent.length === 0;
  $('recent').replaceChildren(
    ...recent.map((entry) => {
      const li = document.createElement('li');
      const head = document.createElement('div');
      const word = document.createElement('span');
      word.className = 'word';
      word.textContent = entry.word;
      head.append(word);
      if (entry.type) {
        const type = document.createElement('span');
        type.className = 'type';
        type.textContent = entry.type;
        head.append(type);
      }
      const meaning = document.createElement('div');
      meaning.className = 'meaning';
      meaning.textContent = entry.meaning || 'No meaning yet';
      li.append(head, meaning);
      return li;
    })
  );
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
    await renderVocab();
  }
}

/* ---------- actions ---------- */

function bindEvents() {
  $('sign-in').addEventListener('click', (event) =>
    busy(event.currentTarget, 'Opening Google sign in', async () => {
      try {
        await send('SIGN_IN');
        showMessage('');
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
        let text = `Connected to "${result.config.spreadsheetTitle}". Found ${result.count} ${result.count === 1 ? 'entry' : 'entries'}.`;
        if (result.addedColumns?.length) text += ` Added these columns: ${result.addedColumns.join(', ')}.`;
        showMessage(text, 'success');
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

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.vocab && state.signedIn) renderVocab();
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
  const toggle = $('web-button');
  let hasAccessNow = await chrome.permissions.contains({ origins: ['<all_urls>'] });
  let host = null;
  try {
    const url = new URL(tab?.url || '');
    if (url.protocol === 'http:' || url.protocol === 'https:') host = url.hostname;
  } catch {
    host = null;
  }

  async function render() {
    const settings = await getSettings();
    toggle.checked = !!settings.webButton && hasAccessNow;
    const disabled = (settings.disabledSites || []).includes(host);
    $('site-row').hidden = !toggle.checked || !host;
    $('site-text').textContent = disabled ? `Hidden on ${host}` : `Shown on ${host}`;
    $('site-toggle').textContent = disabled ? 'Show here' : 'Hide here';
  }

  toggle.addEventListener('change', async () => {
    if (toggle.checked) {
      // permissions.request must be the first await so Chrome still sees the click.
      hasAccessNow = await chrome.permissions.request({ origins: ['<all_urls>'] }).catch(() => false);
      if (!hasAccessNow) {
        toggle.checked = false;
        showMessage('VocabTube needs access to websites to show the Save button. You can still use the shortcut or the right click menu without it.', 'info');
        return;
      }
      showMessage('Done. Reload any open tabs to see the Save button there.', 'success');
    }
    await updateSettings({ webButton: toggle.checked });
    await render();
  });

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
  setupPdfButtons(tab);
  setupWebControls(tab);
  await renderSettings();
  await renderAll();
  if (state.signedIn && state.config) {
    send('REFRESH_VOCAB', { maxAgeMs: 60_000 })
      .then(renderVocab)
      .catch((err) => handleError(err));
  }
}

init();
