/*
 * Claude, with the learner's own Anthropic API key: the settings and the request shared by the AI
 * features (the AI check in Sentence practice, src/lib/ai-check.js, and Bilingual stories,
 * src/lib/ai-story.js). Every AI feature is off until the learner saves a key.
 *
 * The key stays in chrome.storage.local on this computer. Only this background worker reads it, and
 * it is sent only to api.anthropic.com. The pages get a status without the key (see getAiStatus).
 *
 * Plain fetch() is used on purpose: the extension has no build step, so it cannot bundle the
 * @anthropic-ai/sdk package, and each feature makes a single Messages API request.
 * API reference: https://platform.claude.com/docs/en/api/messages
 */

export const STORAGE_KEY = 'aiCheck'; // { apiKey, model, enabled }; enabled is for the AI check only
export const API_ORIGIN = 'https://api.anthropic.com/*';
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
const COUNT_URL = 'https://api.anthropic.com/v1/messages/count_tokens';
const API_VERSION = '2026-10-21';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const TIMEOUT_MS = 45_000;

/*
 * Claude Opus 5.5 is the default because judging and writing in two languages needs good judgement.
 * The learner can pick a cheaper model. The costs are rough: a short sentence, and a medium story.
 */
export const AI_MODELS = Object.freeze([
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', cost: 'about 1 US cent per answer', storyCost: 'about 5 US cents per story', fallback: true },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', cost: 'about half a US cent per answer', storyCost: 'about 3 US cents per story', fallback: true },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', cost: 'well under a tenth of a US cent per answer', storyCost: 'well under 1 US cent per story', fallback: false },
]);
export const DEFAULT_MODEL = AI_MODELS[0].id;
export const modelOf = (id) => AI_MODELS.find((m) => m.id === id) || AI_MODELS[0];

export class AiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AiError';
    this.code = code;
  }
}

export const clean = (text, limit) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);

/* Features keep answers for the session; they are dropped when the key or the model changes. */
const settingsListeners = new Set();
export const onSettingsChange = (fn) => settingsListeners.add(fn);
const settingsChanged = () => settingsListeners.forEach((fn) => fn());

/* ---------- settings ---------- */

/**
 * Removes what often comes along when a key is copied: quotes, the ANTHROPIC_API_KEY= variable name,
 * a "Bearer " prefix, and spaces or line breaks from wrapped text.
 */
export function cleanKey(value) {
  return String(value ?? '')
    .trim()
    .replace(/^(export\s+)?ANTHROPIC_API_KEY\s*=\s*/i, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^bearer\s+/i, '')
    .replace(/\s+/g, '');
}

export const looksLikeKey = (key) => /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(String(key || ''));

export async function readConfig() {
  const { [STORAGE_KEY]: config } = await chrome.storage.local.get(STORAGE_KEY);
  if (!config?.apiKey) return null;
  return { enabled: true, ...config, model: modelOf(config.model).id };
}

export const hasPermission = () => chrome.permissions.contains({ origins: [API_ORIGIN] }).catch(() => false);

/**
 * What the pages may know. The key itself never leaves this worker, only its last four characters.
 * ready: the AI check runs. canUse: a key is saved and Chrome lets LingoLens reach Anthropic, which is
 * all that Bilingual stories need.
 */
export async function getAiStatus() {
  const config = await readConfig();
  const models = AI_MODELS.map(({ id, label, cost, storyCost }) => ({ id, label, cost, storyCost }));
  if (!config) return { saved: false, ready: false, canUse: false, model: DEFAULT_MODEL, models };
  const granted = await hasPermission();
  return {
    saved: true,
    enabled: !!config.enabled,
    ready: !!config.enabled && granted,
    canUse: granted,
    needsPermission: !granted,
    model: config.model,
    keyEnd: config.apiKey.slice(-4),
    models,
  };
}

/**
 * Saves the settings. A new key is tried first with the free token counting request, so a mistyped
 * key is caught here and not on the learner's first request. access: the page asked Chrome for the
 * permission to reach Anthropic, which must then be there.
 */
export async function saveAiConfig({ apiKey, model, enabled, access = false } = {}) {
  const current = (await readConfig()) || {};
  const typed = cleanKey(apiKey);
  const next = {
    apiKey: typed || current.apiKey || '',
    model: modelOf(model || current.model).id,
    enabled: enabled ?? current.enabled ?? true,
  };
  if (!next.apiKey) throw new AiError('NO_KEY', 'Please paste your Anthropic API key.');
  if (typed && !looksLikeKey(typed)) throw new AiError('BAD_KEY', 'This does not look like an Anthropic API key. Keys start with sk-ant- and are about a hundred characters long.');
  const changed = typed && typed !== current.apiKey;
  if ((next.enabled || changed || access) && !(await hasPermission())) throw new AiError('AI_PERMISSION', 'Chrome did not allow LingoLens to reach Anthropic. Please save again and choose Allow.');
  if (changed) await tryKey(next);
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  settingsChanged();
  return getAiStatus();
}

export async function removeAiConfig() {
  await chrome.storage.local.remove(STORAGE_KEY);
  settingsChanged();
  // The permission was asked for only for the AI features, so it is given back too.
  await chrome.permissions.remove({ origins: [API_ORIGIN] }).catch(() => {});
  return getAiStatus();
}

/* ---------- the request ---------- */

/**
 * A Messages API request that asks for JSON in the given schema: { url, init }.
 * effort: low for short, well defined tasks, which keeps them quick and cheap.
 */
export function messagesRequest(config, { system, user, schema, effort = 'low', maxTokens = 16000 }) {
  const model = modelOf(config.model);
  const body = {
    model: model.id,
    max_tokens: maxTokens,
    output_config: { effort, format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }],
  };
  const headers = {
    'content-type': 'application/json',
    'anthropic-version': API_VERSION,
    'x-api-key': config.apiKey,
    // Needed for requests that come from a browser, which includes an extension's worker.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  if (model.fallback) {
    // If the model declines, the API asks the model Anthropic recommends instead, in the same request.
    body.fallbacks = 'default';
    headers['anthropic-beta'] = FALLBACK_BETA;
  }
  return { url: MESSAGES_URL, init: { method: 'POST', headers, body: JSON.stringify(body) } };
}

/** The JSON in Claude's answer. refused: the message to show when Claude declines. */
export function readJson(data, { refused = 'Claude could not do this. Please try again.' } = {}) {
  if (data?.stop_reason === 'refusal') throw new AiError('AI_REFUSED', refused);
  if (data?.stop_reason === 'max_tokens') throw new AiError('AI_INCOMPLETE', 'Claude stopped before finishing. Please try again.');
  const text = (data?.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('');
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError('AI_FORMAT', 'Claude returned an answer LingoLens could not read. Please try again.');
  }
}

export function describeHttpError(status, message) {
  const said = message ? ` Anthropic said: "${message}"` : '';
  if (status === 401) return new AiError('AI_AUTH', `Anthropic did not accept this API key (error 401). Please check the key in the AI settings, or make a new one in the Claude Console.${said}`);
  if (status === 403) return new AiError('AI_FORBIDDEN', `Anthropic accepted the key but refused the request (error 403). The key may not be allowed to use this model.${said}`);
  if (status === 404) return new AiError('AI_MODEL', `This model is not available to your Anthropic account. Please choose another model in the AI settings.${said}`);
  if (status === 400 && /credit balance|billing/i.test(message)) return new AiError('AI_BILLING', 'Your Anthropic account has no credit left. Please add credit in the Claude Console, or turn the AI features off.');
  if (status === 429) return new AiError('AI_BUSY', 'Anthropic is receiving too many requests from this key right now. Please try again in a moment.');
  if (status === 529 || status >= 500) return new AiError('AI_BUSY', 'Anthropic is busy right now. Please try again in a moment.');
  return new AiError('AI_API', `Anthropic returned an error (${status}).${said}`);
}

async function readErrorMessage(res) {
  try {
    const text = await res.text();
    try {
      return clean(JSON.parse(text)?.error?.message, 300);
    } catch {
      return clean(text, 300);
    }
  } catch {
    return '';
  }
}

export async function post(url, init, timeoutMs = TIMEOUT_MS) {
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err?.name === 'TimeoutError') throw new AiError('AI_TIMEOUT', 'Claude took too long to answer. Please try again.');
    throw new AiError('AI_OFFLINE', 'LingoLens could not reach Anthropic. Please check your internet connection.');
  }
  if (!res.ok) throw describeHttpError(res.status, await readErrorMessage(res));
  return res.json();
}

/* Counting tokens is free, so it checks the key and the model without costing the learner anything. */
async function tryKey(config) {
  const { init } = messagesRequest(config, { system: 'Reply with OK.', user: 'Hello.', schema: { type: 'object' } });
  const { model, system, messages } = JSON.parse(init.body);
  const headers = { ...init.headers };
  delete headers['anthropic-beta'];
  await post(COUNT_URL, { ...init, headers, body: JSON.stringify({ model, system, messages }) });
}
