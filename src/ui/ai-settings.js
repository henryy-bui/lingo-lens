/*
 * The AI settings window, shared by Sentence practice and Bilingual stories: the learner's own
 * Anthropic API key and the model. The key goes straight to the background worker (claude.js) and
 * never comes back to the page, which only sees its last four characters.
 */
import { h, send } from './dom.js';

const ORIGIN = 'https://api.anthropic.com/*';

/**
 * title, intro: what the AI does on this page. toggle: a label for an on and off switch (the AI check
 * has one; stories have none, they are written only when asked for). costKey: which cost to show
 * next to each model. savedText(status): the line shown after saving. onChange(status): after any change.
 * Returns { el, open(), load(), status }.
 */
export function createAiSettings({ title, intro, toggle = '', costKey = 'cost', savedText = () => 'Saved.', onChange = () => {} }) {
  let status = { saved: false, ready: false, canUse: false, models: [] };

  const key = h('input', { id: 'ai-key', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-...' });
  const model = h('select', { id: 'ai-model' });
  const enabled = h('input', { id: 'ai-enabled', type: 'checkbox', checked: true });
  const formStatus = h('p', { id: 'ai-form-status', class: 'ai-form-status', role: 'status' });
  const saveButton = h('button', { id: 'ai-save', class: 'btn primary', type: 'submit' }, 'Save');
  const removeButton = h('button', { id: 'ai-remove', class: 'link', type: 'button' }, 'Remove my key');
  const closeButton = h('button', { id: 'ai-close', class: 'btn', type: 'button' }, 'Close');
  const form = h(
    'form',
    { id: 'ai-form', class: 'ai-form' },
    h('h2', { id: 'ai-dialog-title' }, title),
    h('p', null, intro),
    h('p', { class: 'muted small' }, 'It uses your own Anthropic API key, the same one for every AI feature in LingoLens. What you ask Claude to read or write is sent to Anthropic, and Anthropic charges your account a small amount for each request. Your key stays on this computer and is sent only to Anthropic.'),
    h('label', { class: 'ai-field' }, h('span', null, 'Anthropic API key'), key),
    h('p', { class: 'muted small' }, 'You can create a key in the ', h('a', { href: 'https://console.anthropic.com/settings/keys', target: '_blank', rel: 'noopener' }, 'Claude Console'), '.'),
    h('label', { class: 'ai-field' }, h('span', null, 'Model'), model),
    toggle ? h('label', { class: 'ai-check-line' }, enabled, ` ${toggle}`) : null,
    formStatus,
    h('div', { class: 'ai-actions' }, removeButton, h('span', { class: 'spacer' }), closeButton, saveButton)
  );
  const el = h('dialog', { id: 'ai-dialog', class: 'ai-dialog', 'aria-labelledby': 'ai-dialog-title' }, form);

  function say(text, kind = '') {
    formStatus.textContent = text;
    formStatus.className = `ai-form-status${kind ? ` ${kind}` : ''}`;
  }

  function changed(next) {
    status = next;
    onChange(status);
  }

  async function load() {
    try {
      changed(await send('AI_CHECK_STATUS'));
    } catch {
      changed({ saved: false, ready: false, canUse: false, models: [] });
    }
    return status;
  }

  function open() {
    model.replaceChildren(...(status.models || []).map((m) => h('option', { value: m.id }, `${m.label}, ${m[costKey] || m.cost}`)));
    model.value = status.model || model.options[0]?.value || '';
    key.value = '';
    key.placeholder = status.saved ? `Your saved key, ending in ${status.keyEnd}` : 'sk-ant-...';
    enabled.checked = status.saved ? !!status.enabled : true;
    removeButton.hidden = !status.saved;
    if (!status.saved) say('');
    else if (status.needsPermission) say('Chrome does not allow LingoLens to reach Anthropic yet. Please choose Save, then Allow.', 'problem');
    else if (toggle) say(status.enabled ? 'The AI check is on.' : 'The AI check is off. Your key is kept for later.');
    else say(`Your key is saved. ${savedText(status)}`);
    el.showModal();
    (status.saved ? model : key).focus();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const apiKey = key.value;
    const on = toggle ? enabled.checked : undefined;
    if (!apiKey.trim() && !status.saved) {
      say('Please paste your Anthropic API key first.', 'problem');
      key.focus();
      return;
    }
    // Chrome asks the learner for this permission only here, right after they chose Save.
    const access = !toggle || on || !!apiKey.trim();
    if (access && !(await chrome.permissions.request({ origins: [ORIGIN] }).catch(() => false))) {
      say('LingoLens needs your permission to reach Anthropic. Please choose Save again, then Allow.', 'problem');
      return;
    }
    saveButton.disabled = true;
    say(apiKey.trim() ? 'Checking your key with Anthropic' : 'Saving');
    try {
      changed(await send('AI_CHECK_SAVE', { apiKey, model: model.value, enabled: on, access }));
      key.value = '';
      key.placeholder = `Your saved key, ending in ${status.keyEnd}`;
      removeButton.hidden = false;
      say(savedText(status), 'done');
    } catch (err) {
      say(err.message, 'problem');
    } finally {
      saveButton.disabled = false;
    }
  });

  removeButton.addEventListener('click', async () => {
    try {
      changed(await send('AI_CHECK_REMOVE'));
      key.placeholder = 'sk-ant-...';
      removeButton.hidden = true;
      enabled.checked = true;
      say('Your key was removed from this computer. The AI features are off.', 'done');
    } catch (err) {
      say(err.message, 'problem');
    }
  });
  closeButton.addEventListener('click', () => el.close());

  document.body.append(el);
  return {
    el,
    open,
    load,
    get status() {
      return status;
    },
  };
}
