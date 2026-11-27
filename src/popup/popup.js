import '../shared/common.js';
import { looksLikePdfUrl } from '../shared/text-tools.js';
import { countToday, todayStr } from '../shared/srs.js';
import { AI_MODELS, DEFAULT_REGION, isValidModelId, isValidRegion, originFor } from '../lib/ai.js';

const CUSTOM_MODEL = 'custom';
const isListedModel = (id) => AI_MODELS.some((m) => m.id === id);

function showCustomModel() {
  const custom = $('ai-model').value === CUSTOM_MODEL;
  $('ai-model-custom-row').hidden = !custom;
  if (custom) $('ai-model-custom').focus();
}

/** The model ID the learner chose: one from the list, or the one they typed. */
const chosenModel = () => ($('ai-model').value === CUSTOM_MODEL ? $('ai-model-custom').value.trim() : $('ai-model').value);
import { exportFileName, selectForExport, toAnki, toCsv } from '../shared/export.js';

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

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function renderReview() {
  const card = $('review-card');
  if (!state.signedIn || !state.config) {
    card.hidden = true;
    $('export-card').hidden = true;
    return;
  }
  const [{ vocab, reviewLog }, { settings }] = await Promise.all([
    chrome.storage.local.get(['vocab', 'reviewLog']),
    chrome.storage.sync.get('settings'),
  ]);
  const entries = vocab?.entries || [];
  card.hidden = entries.length === 0;
  $('export-card').hidden = entries.length === 0;
  if (!entries.length) return;

  const current = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const newSeenToday = reviewLog?.date === todayStr() ? reviewLog.fresh : 0;
  const counts = countToday(entries, { newLimit: Number(current.newPerDay) || 0, newSeenToday });

  if (counts.total === 0) {
    $('review-summary').textContent = 'You are all caught up for today.';
  } else {
    const parts = [];
    if (counts.due) parts.push(`${counts.due} to review`);
    if (counts.fresh) parts.push(`${counts.fresh} new`);
    $('review-summary').textContent = `${plural(counts.total, 'word')} for today: ${parts.join(' and ')}.`;
  }
  $('start-review').textContent = counts.total ? 'Start review' : 'Open review';
  const notStarted = entries.length - counts.learning - counts.known;
  $('review-progress').textContent = `Learning ${counts.learning}, known ${counts.known}, not started ${notStarted}`;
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
    ? `${plural(mine, 'change')} saved on this computer ${mine === 1 ? 'is' : 'are'} waiting to be added to your sheet. VocabTube keeps trying in the background.`
    : '';
  $('sync-text').hidden = !mine;
  $('sync-now').parentElement.hidden = !mine;
  const error = mine && outbox.error ? outbox.error.message : '';
  $('sync-error').textContent = error ? `Last attempt: ${error}` : '';
  $('sync-error').hidden = !error;

  $('other-sheet').hidden = !other;
  $('other-text').textContent = `${plural(other, 'change')} ${other === 1 ? 'belongs' : 'belong'} to a sheet you are no longer connected to.`;
}

/* ---------- export ---------- */

const EXPORT_HINTS = {
  anki: 'In Anki, choose File, then Import, and pick the downloaded file. The cards go into a deck called VocabTube. Importing a newer export later updates the same cards instead of adding copies.',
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

/* ---------- meanings from context (Claude in Amazon Bedrock) ---------- */

let aiStatus = { ready: false };

async function renderAi() {
  try {
    aiStatus = await send('AI_STATUS');
  } catch {
    aiStatus = { ready: false };
  }
  const configured = aiStatus.ready || aiStatus.needsPermission;
  $('ai-on').hidden = !configured;
  $('ai-form').hidden = configured;
  $('ai-cancel').hidden = true;
  if (!configured) return;
  const model = AI_MODELS.find((m) => m.id === aiStatus.model)?.label || aiStatus.model;
  $('ai-summary').textContent = `${model} in ${aiStatus.region}, key ending in ${aiStatus.keyEnd}`;
  $('ai-warning').textContent = aiStatus.needsPermission ? 'Chrome has not allowed VocabTube to reach Amazon Bedrock yet. Choose Change, then Save and test.' : '';
  $('ai-warning').hidden = !aiStatus.needsPermission;
  $('ai-auto').checked = !!aiStatus.auto;
}

function showAiForm() {
  $('ai-token').value = '';
  $('ai-token').placeholder = aiStatus.keyEnd ? `Leave empty to keep the key ending in ${aiStatus.keyEnd}` : 'Paste your key';
  $('ai-region').value = aiStatus.region || DEFAULT_REGION;
  const model = aiStatus.model || AI_MODELS[0].id;
  $('ai-model').value = isListedModel(model) ? model : CUSTOM_MODEL;
  $('ai-model-custom').value = isListedModel(model) ? '' : model;
  $('ai-model-custom-row').hidden = isListedModel(model);
  $('ai-on').hidden = true;
  $('ai-form').hidden = false;
  $('ai-cancel').hidden = !aiStatus.keyEnd;
  $('ai-token').focus();
}

async function testAi() {
  const result = await send('AI_TEST');
  showMessage(`Claude is ready. Test: "gave up" in a sentence means "${result.meaning}".`, 'success');
}

function setupAi() {
  $('ai-model').replaceChildren(
    ...AI_MODELS.map((m) => Object.assign(document.createElement('option'), { value: m.id, textContent: m.label })),
    Object.assign(document.createElement('option'), { value: CUSTOM_MODEL, textContent: 'Other model ID' })
  );
  $('ai-model').addEventListener('change', showCustomModel);

  $('ai-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const region = $('ai-region').value.trim().toLowerCase();
    const token = $('ai-token').value.trim();
    if (!isValidRegion(region)) {
      showMessage('Please enter an AWS region such as us-east-1.', 'error');
      return;
    }
    const model = chosenModel();
    if (!isValidModelId(model)) {
      showMessage('Please enter a model ID without spaces, such as anthropic.claude-sonnet-5.', 'error');
      $('ai-model-custom').focus();
      return;
    }
    if (!token && !aiStatus.keyEnd) {
      showMessage('Please paste your Amazon Bedrock API key.', 'error');
      return;
    }
    const button = event.submitter || event.currentTarget.querySelector('[type=submit]');
    // permissions.request must be the first await, while Chrome still treats this as a click.
    const asked = chrome.permissions.request({ origins: [originFor(region, model)] });
    busy(button, 'Testing', async () => {
      const granted = await asked.catch(() => false);
      if (!granted) {
        showMessage('VocabTube needs permission to reach Amazon Bedrock in this region to ask Claude.', 'info');
        return;
      }
      try {
        await send('AI_SAVE', { token, region, model });
        await renderAi();
        await testAi();
      } catch (err) {
        await renderAi();
        showMessage(err.message, 'error');
      }
    });
  });

  $('ai-test').addEventListener('click', (event) =>
    busy(event.currentTarget, 'Testing', async () => {
      try {
        await testAi();
      } catch (err) {
        showMessage(err.message, 'error');
      }
    })
  );
  $('ai-change').addEventListener('click', showAiForm);
  $('ai-cancel').addEventListener('click', renderAi);
  $('ai-auto').addEventListener('change', async () => {
    await send('AI_SAVE', { auto: $('ai-auto').checked }).catch((err) => showMessage(err.message, 'error'));
  });
  $('ai-remove').addEventListener('click', async () => {
    if (!confirm('Remove your Amazon Bedrock API key from VocabTube?')) return;
    await send('AI_REMOVE').catch(() => {});
    if (aiStatus.region) await chrome.permissions.remove({ origins: [originFor(aiStatus.region, aiStatus.model)] }).catch(() => {});
    showMessage('Your API key was removed from this computer.');
    await renderAi();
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
    await renderVocab();
  }
  await Promise.all([renderReview(), renderSync()]);
}

/* ---------- actions ---------- */

function bindEvents() {
  $('sign-in').addEventListener('click', (event) =>
    busy(event.currentTarget, 'Opening Google sign in', async () => {
      try {
        const { profile, reset } = await send('SIGN_IN');
        showMessage(
          reset
            ? `Signed in as ${profile.email}. The sheet and words from the previous account were cleared from VocabTube. They are still in that account's Google Sheet.`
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

  $('export-format').addEventListener('change', renderExportHint);
  $('export').addEventListener('click', (event) => exportWords(event.currentTarget));
  renderExportHint();

  $('start-review').addEventListener('click', async () => {
    try {
      await send('OPEN_REVIEW');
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
    if (area === 'local' && changes.vocab && state.signedIn) renderVocab();
    if (area === 'local' && (changes.vocab || changes.reviewLog)) renderReview();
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
  setupAi();
  renderAi();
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
