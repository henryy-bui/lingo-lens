/*
 * The page LingoLens opens once, right after it is installed: sign in, choose a sheet, choose a
 * language, then try it on a PDF, a YouTube video or any website.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import { send } from '../ui/dom.js';

const { DEFAULT_SETTINGS } = globalThis.LV;
const $ = (id) => document.getElementById(id);

function showMessage(text, kind = 'info') {
  $('message').textContent = text;
  $('message').className = `message ${kind}`;
  $('message').hidden = false;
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

function markDone(stepId, done) {
  $(stepId).classList.toggle('done', done);
  $(stepId).querySelector('.done-mark').hidden = !done;
}

async function render() {
  let state = { signedIn: false, profile: null, config: null };
  try {
    state = await send('GET_STATE');
  } catch (err) {
    showMessage(err.message, 'error');
  }
  markDone('step-sign-in', state.signedIn);
  $('sign-in').hidden = state.signedIn;
  $('signed-in-as').hidden = !state.signedIn;
  $('signed-in-as').textContent = state.signedIn ? `Signed in as ${state.profile?.name || state.profile?.email || 'your Google account'}.` : '';

  const connected = !!state.config;
  markDone('step-sheet', connected);
  for (const id of ['create-sheet', 'pick-sheet']) $(id).disabled = !state.signedIn;
  // Once a sheet is connected, the popup is the place to change it.
  $('create-sheet').parentElement.hidden = connected;
  $('sheet-status').hidden = !connected;
  if (connected) {
    const link = Object.assign(document.createElement('a'), { href: state.config.url || `https://docs.google.com/spreadsheets/d/${state.config.spreadsheetId}/edit`, target: '_blank', rel: 'noopener', textContent: state.config.spreadsheetTitle || 'your sheet' });
    $('sheet-status').replaceChildren('Your words go to ', link, '.');
  }

  const { settings } = await chrome.storage.sync.get('settings');
  $('language').value = { ...DEFAULT_SETTINGS, ...(settings || {}) }.meaningLang || 'en';
}

$('sign-in').addEventListener('click', (event) =>
  busy(event.currentTarget, 'Opening Google', async () => {
    try {
      await send('SIGN_IN');
      await render();
    } catch (err) {
      showMessage(err.message, 'error');
    }
  })
);

$('create-sheet').addEventListener('click', (event) =>
  busy(event.currentTarget, 'Creating', async () => {
    try {
      const result = await send('CREATE_SHEET');
      showMessage(`Created "${result.config.spreadsheetTitle}" in your Google Drive. Your words will be saved there.`, 'success');
      await render();
    } catch (err) {
      showMessage(err.message, 'error');
    }
  })
);

$('pick-sheet').addEventListener('click', (event) =>
  busy(event.currentTarget, 'Opening Google', async () => {
    try {
      const result = await send('PICK_SHEET', {});
      showMessage(`Connected to "${result.config.spreadsheetTitle}". Found ${result.count} ${result.count === 1 ? 'word' : 'words'}.`, 'success');
      await render();
    } catch (err) {
      showMessage(err.message, 'error');
    }
  })
);

$('language').addEventListener('change', async () => {
  const { settings } = await chrome.storage.sync.get('settings');
  await chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}), meaningLang: $('language').value } });
  showMessage('Saved. You can change your language at any time in the popup.', 'success');
});

$('open-sample').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('src/reader/reader.html?sample=1') }));

chrome.commands
  .getAll()
  .then((commands) => {
    const shortcut = commands.find((c) => c.name === 'save-selection')?.shortcut;
    if (shortcut) $('shortcut').textContent = shortcut;
  })
  .catch(() => {});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.sheetConfig) render();
});
render();
