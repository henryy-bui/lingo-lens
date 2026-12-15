/*
 * The AI settings window, shared by Sentence practice and Bilingual stories: the service that runs
 * the AI (Anthropic, or Amazon Bedrock on the learner's AWS account), the learner's own key for it, the
 * model and, for Bedrock, the AWS region. The key goes straight to the background worker (claude.js)
 * and never comes back to the page, which only sees its last four characters.
 */
import { h, send } from './dom.js';
import { BEDROCK_REGIONS, DEFAULT_REGION, PROVIDERS, modelsFor, originFor, providerOf, regionProblem } from '../shared/ai-providers.js';

/**
 * title, intro: what the AI does on this page. toggle: a label for an on and off switch (the AI check
 * has one; stories have none, they are written only when asked for). costKey: which cost to show
 * next to each model. savedText(status): the line shown after saving. onChange(status): after any change.
 * Returns { el, open(), load(), status }.
 */
export function createAiSettings({ title, intro, toggle = '', costKey = 'cost', savedText = () => 'Saved.', onChange = () => {} }) {
  let status = { saved: false, ready: false, canUse: false, models: [] };

  const provider = h('select', { id: 'ai-provider' }, ...PROVIDERS.map((p) => h('option', { value: p.id }, p.label)));
  const key = h('input', { id: 'ai-key', type: 'password', autocomplete: 'off', spellcheck: 'false' });
  const keyLabel = h('span');
  const keyHelp = h('p', { id: 'ai-key-help', class: 'muted small' });
  const region = h('select', { id: 'ai-region' }, ...BEDROCK_REGIONS.map((r) => h('option', { value: r.id }, `${r.label}, ${r.id}`)));
  const regionField = h('label', { class: 'ai-field' }, h('span', null, 'AWS region'), region);
  const model = h('select', { id: 'ai-model' });
  const billing = h('p', { id: 'ai-billing', class: 'muted small' });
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
    billing,
    h('label', { class: 'ai-field' }, h('span', null, 'Service'), provider),
    h('label', { class: 'ai-field' }, keyLabel, key),
    keyHelp,
    regionField,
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

  /* A saved key belongs to the service it came from, so it is offered only while that service is chosen. */
  const savedHere = () => status.saved && provider.value === status.provider;

  /** Shows the fields of the chosen service. keepModel: keep the model that is chosen now. */
  function showService(keepModel = '') {
    const service = providerOf(provider.value);
    const [before, linkText, after] = service.keyHelp;
    keyLabel.textContent = service.keyLabel;
    keyHelp.replaceChildren(before, h('a', { href: service.keyLink, target: '_blank', rel: 'noopener' }, linkText), after);
    billing.textContent = `It uses your own ${service.keyLabel}, the same one for every AI feature in LingoLens. What you ask the AI to read or write is sent to ${service.name}, and ${service.billedTo} is charged a small amount for each request. Your key stays on this computer and is sent only to ${service.name}.`;
    regionField.hidden = service.id !== 'bedrock';
    const models = modelsFor(service.id);
    model.replaceChildren(...models.map((m) => h('option', { value: m.id }, [m.label, m[costKey] || m.cost || m.note].filter(Boolean).join(', '))));
    model.value = models.some((m) => m.id === keepModel) ? keepModel : models[0].id;
    key.placeholder = savedHere() ? `Your saved key, ending in ${status.keyEnd}` : service.keyPlaceholder;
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
    provider.value = providerOf(status.provider).id;
    region.value = status.region || DEFAULT_REGION;
    key.value = '';
    showService(status.model);
    enabled.checked = status.saved ? !!status.enabled : true;
    removeButton.hidden = !status.saved;
    const service = providerOf(status.provider).name;
    if (!status.saved) say('');
    else if (status.needsPermission) say(`Chrome does not allow LingoLens to reach ${service} yet. Please choose Save, then Allow.`, 'problem');
    else if (toggle) say(status.enabled ? 'The AI check is on.' : 'The AI check is off. Your key is kept for later.');
    else say(`Your key is saved. ${savedText(status)}`);
    el.showModal();
    (status.saved ? model : key).focus();
  }

  provider.addEventListener('change', () => {
    showService();
    if (status.saved && !savedHere()) say(`Please paste your ${providerOf(provider.value).keyLabel}. Your ${providerOf(status.provider).name} key is kept until you save.`);
    else say('');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const service = providerOf(provider.value);
    const apiKey = key.value;
    const on = toggle ? enabled.checked : undefined;
    if (!apiKey.trim() && !savedHere()) {
      say(`Please paste your ${service.keyLabel} first.`, 'problem');
      key.focus();
      return;
    }
    const settings = { provider: service.id, region: service.id === 'bedrock' ? region.value : undefined, model: model.value };
    if (regionProblem(settings)) {
      say(regionProblem(settings), 'problem');
      return;
    }
    // In Bedrock, Claude and Amazon's models have their own addresses, so changing between them asks again.
    const moved = !savedHere() || originFor(settings) !== originFor(status);
    // Chrome asks the learner for this permission only here, right after they chose Save.
    const access = !toggle || on || !!apiKey.trim() || moved;
    if (access && !(await chrome.permissions.request({ origins: [originFor(settings)] }).catch(() => false))) {
      say(`LingoLens needs your permission to reach ${service.name}. Please choose Save again, then Allow.`, 'problem');
      return;
    }
    saveButton.disabled = true;
    say(apiKey.trim() || moved || (service.id === 'bedrock' && model.value !== status.model) ? `Checking your key with ${service.name}` : 'Saving');
    try {
      changed(await send('AI_CHECK_SAVE', { ...settings, apiKey, enabled: on, access }));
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
      key.placeholder = providerOf(provider.value).keyPlaceholder;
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
