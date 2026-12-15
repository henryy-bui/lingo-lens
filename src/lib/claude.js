/*
 * Claude or one of Amazon's models, with the learner's own key: the settings and the request shared by the AI
 * features (the AI check in Sentence practice, src/lib/ai-check.js, Bilingual stories,
 * src/lib/ai-story.js, and grammar, src/lib/ai-grammar.js). Every AI feature is off until the learner
 * saves a key.
 *
 * The key comes from one of two services (src/shared/ai-providers.js): Anthropic, or Amazon Bedrock,
 * which bills an AWS account. Claude takes the same Messages API request in both. Amazon's
 * models, in Bedrock only, take a Converse request (converseRequest), and their answer is put into the shape of a
 * Messages API answer (fromConverse), so the features read every model in the same way.
 *
 * The key stays in chrome.storage.local on this computer. Only this background worker reads it, and
 * it is sent only to the chosen service. The pages get a status without the key (see getAiStatus).
 *
 * Plain fetch() is used on purpose: the extension has no build step, so it cannot bundle the
 * @anthropic-ai/sdk or @anthropic-ai/bedrock-sdk packages, and each feature makes a single request.
 * API reference: https://platform.claude.com/docs/en/api/messages
 * Converse: https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html
 */
import {
  ANTHROPIC_MODELS,
  DEFAULT_PROVIDER,
  DEFAULT_REGION,
  apiUrl,
  cleanKey,
  isRegion,
  looksLikeKey,
  modelOf,
  modelsFor,
  originFor,
  otherBedrockModels,
  providerOf,
  regionProblem,
  usesConverse,
} from '../shared/ai-providers.js';
import { readPasted } from '../shared/claude-paste.js';

export { cleanKey, looksLikeKey, modelOf };

// { provider, apiKey, model, region (Bedrock only), enabled }; enabled is for the AI check only.
export const STORAGE_KEY = 'aiCheck';
export const API_ORIGIN = 'https://api.anthropic.com/*';
const API_VERSION = '2026-10-21';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const TIMEOUT_MS = 45_000;
// Ergo thinks first, and Bedrock may need up to 90 seconds to prepare a JSON Schema it has not seen.
const REASONING_TIMEOUT_MS = 120_000;

export const AI_MODELS = ANTHROPIC_MODELS;
export const DEFAULT_MODEL = AI_MODELS[0].id;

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

const serviceName = (config) => providerOf(config?.provider).name;

/* ---------- settings ---------- */

/** The saved settings, tidied, or null without a key. Settings from before Bedrock count as Anthropic. */
export async function readConfig() {
  const { [STORAGE_KEY]: config } = await chrome.storage.local.get(STORAGE_KEY);
  if (!config?.apiKey) return null;
  const provider = providerOf(config.provider).id;
  const tidy = { enabled: true, ...config, provider, model: modelOf(config.model, provider).id };
  if (provider === 'bedrock') tidy.region = isRegion(config.region) ? config.region : DEFAULT_REGION;
  else delete tidy.region;
  return tidy;
}

export const hasPermission = (config) => chrome.permissions.contains({ origins: [originFor(config || {})] }).catch(() => false);

/**
 * The settings a feature needs before it sends anything: a key, and Chrome's permission to reach the
 * service. off: the message when no key is saved (or, with needEnabled, when the AI check is off).
 */
export async function requireConfig({ off, needEnabled = false }) {
  const config = await readConfig();
  if (!config || (needEnabled && !config.enabled)) throw new AiError('AI_OFF', off);
  if (!(await hasPermission(config))) throw new AiError('AI_PERMISSION', `Please open the AI settings and save again, so Chrome lets LingoLens reach ${serviceName(config)}.`);
  return config;
}

/**
 * What the pages may know. The key itself never leaves this worker, only its last four characters.
 * ready: the AI check runs. canUse: a key is saved and Chrome lets LingoLens reach the service, which
 * is all that Bilingual stories need.
 */
export async function getAiStatus() {
  const config = await readConfig();
  const provider = providerOf(config?.provider || DEFAULT_PROVIDER);
  const info = { provider: provider.id, service: provider.name, billedTo: provider.billedTo, models: modelsFor(provider.id).map((m) => ({ ...m })) };
  if (!config) return { saved: false, ready: false, canUse: false, model: modelsFor(provider.id)[0].id, region: DEFAULT_REGION, ...info };
  const granted = await hasPermission(config);
  return {
    saved: true,
    enabled: !!config.enabled,
    ready: !!config.enabled && granted,
    canUse: granted,
    needsPermission: !granted,
    model: config.model,
    region: config.region || DEFAULT_REGION,
    keyEnd: config.apiKey.slice(-4),
    ...info,
  };
}

/**
 * Saves the settings. A new key (or, for Bedrock, a new region or model) is tried first, so a mistake
 * is caught here and not on the learner's first request. access: the page asked Chrome for the
 * permission to reach the service, which must then be there. A key is kept only for its own service.
 */
export async function saveAiConfig({ provider, apiKey, model, region, enabled, access = false } = {}) {
  const current = (await readConfig()) || {};
  const service = providerOf(provider || current.provider).id;
  const same = service === (current.provider || service);
  const typed = cleanKey(apiKey);
  const next = {
    provider: service,
    apiKey: typed || (same ? current.apiKey : '') || '',
    model: modelOf(model || (same ? current.model : ''), service).id,
    enabled: enabled ?? current.enabled ?? true,
  };
  if (service === 'bedrock') next.region = region || (same ? current.region : '') || DEFAULT_REGION;
  const name = providerOf(service).name;

  if (!next.apiKey) throw new AiError('NO_KEY', `Please paste your ${providerOf(service).keyLabel}.`);
  if (service === 'bedrock' && !isRegion(next.region)) throw new AiError('BAD_REGION', 'Please choose the AWS region for Amazon Bedrock.');
  if (regionProblem(next)) throw new AiError('BAD_REGION', regionProblem(next));
  if (typed && !looksLikeKey(typed, service)) {
    throw new AiError(
      'BAD_KEY',
      service === 'bedrock'
        ? typed.startsWith('sk-ant-')
          ? 'This is an Anthropic API key. Choose Anthropic as the service, or paste an Amazon Bedrock API key.'
          : 'This does not look like an Amazon Bedrock API key. Please copy the whole key from the Amazon Bedrock console.'
        : 'This does not look like an Anthropic API key. Keys start with sk-ant- and are about a hundred characters long.'
    );
  }

  const keyChanged = !!typed && typed !== current.apiKey;
  // Another service, another region, or a change between Claude and an Amazon model in Bedrock.
  const moved = !same || originFor(next) !== originFor(current);
  if ((next.enabled || keyChanged || moved || access) && !(await hasPermission(next))) throw new AiError('AI_PERMISSION', `Chrome did not allow LingoLens to reach ${name}. Please save again and choose Allow.`);
  // Amazon Bedrock opens each model to an account separately, so a new model is tried there too.
  if (keyChanged || moved || (service === 'bedrock' && next.model !== current.model)) await tryKey(next);

  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  settingsChanged();
  // The permission for the service that is no longer used is given back.
  if (current.apiKey && originFor(current) !== originFor(next)) await chrome.permissions.remove({ origins: [originFor(current)] }).catch(() => {});
  return getAiStatus();
}

export async function removeAiConfig() {
  const current = await readConfig();
  await chrome.storage.local.remove(STORAGE_KEY);
  settingsChanged();
  // The permission was asked for only for the AI features, so it is given back too.
  await chrome.permissions.remove({ origins: [originFor(current || {})] }).catch(() => {});
  return getAiStatus();
}

/* ---------- the request ---------- */

/**
 * The request for the chosen model: { url, init }. With schema, the model answers in JSON of that
 * shape. effort (Claude): low for short, well defined tasks, which keeps them quick and cheap.
 * creative (Amazon Nova): allow some variety, so asking again gives another text. model: another
 * model of the same service (the Bedrock fallback), instead of the saved one.
 */
export function messagesRequest(config, { system, user, schema, effort = 'low', maxTokens = 16000, creative = false, model } = {}) {
  if (usesConverse({ ...config, model: model || config.model })) return converseRequest({ ...config, model: model || config.model }, { system, user, schema, maxTokens, creative });
  const provider = providerOf(config.provider).id;
  const info = modelOf(model || config.model, provider);
  const body = {
    model: info.id,
    max_tokens: maxTokens,
    output_config: schema ? { effort, format: { type: 'json_schema', schema } } : { effort },
    system,
    messages: [{ role: 'user', content: user }],
  };
  const headers = { 'content-type': 'application/json', 'anthropic-version': API_VERSION };
  if (provider === 'bedrock') {
    // An Amazon Bedrock API key is a bearer token, so the request needs no AWS signature.
    headers.authorization = `Bearer ${config.apiKey}`;
  } else {
    headers['x-api-key'] = config.apiKey;
    // Needed for requests that come from a browser, which includes an extension's worker.
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    if (info.fallback) {
      // If the model declines, the API asks the model Anthropic recommends instead, in the same request.
      body.fallbacks = 'default';
      headers['anthropic-beta'] = FALLBACK_BETA;
    }
  }
  return { url: apiUrl(config, 'messages'), init: { method: 'POST', headers, body: JSON.stringify(body) } };
}

const ANSWER_TOOL = 'give_answer';

/* Nova reads only type, properties and required at the top of a tool's schema, so the rest is left out. */
function novaSchema(schema) {
  if (schema?.type === 'object') {
    const properties = Object.fromEntries(Object.entries(schema.properties || {}).map(([key, value]) => [key, novaSchema(value)]));
    return { type: 'object', ...(schema.description ? { description: schema.description } : {}), properties, required: schema.required || [] };
  }
  return schema?.type === 'array' ? { ...schema, items: novaSchema(schema.items) } : schema;
}

/**
 * A Converse request for one of Amazon's models. Ergo can be held to a JSON Schema:
 * https://docs.aws.amazon.com/bedrock/latest/userguide/structured-output.html
 * Nova cannot, so AWS advises giving it one tool it has to use, whose input has the shape of the
 * schema, at temperature 0:
 * https://docs.aws.amazon.com/nova/latest/userguide/prompting-structured-output.html
 */
function converseRequest(config, { system, user, schema, maxTokens, creative }) {
  const info = modelOf(config.model, 'bedrock');
  // Thinking counts towards maxTokens, and AWS advises at least 8192 for a model that always thinks.
  const limit = info.reasons ? Math.max(maxTokens, 8192) : Math.min(maxTokens, info.maxTokens || maxTokens);
  const body = {
    system: [{ text: system }],
    messages: [{ role: 'user', content: [{ text: user }] }],
    inferenceConfig: info.reasons ? { maxTokens: limit } : { maxTokens: limit, temperature: creative ? 0.7 : 0 },
  };
  if (schema && info.jsonOutput) {
    body.outputConfig = { textFormat: { type: 'json_schema', structure: { jsonSchema: { name: ANSWER_TOOL, schema: JSON.stringify(schema) } } } };
  } else if (schema) {
    const { description, ...json } = novaSchema(schema);
    body.toolConfig = {
      tools: [{ toolSpec: { name: ANSWER_TOOL, description: description || 'Gives the complete answer to the learner.', inputSchema: { json } } }],
      toolChoice: { tool: { name: ANSWER_TOOL } },
    };
  }
  return { url: apiUrl(config), init: { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` }, body: JSON.stringify(body) } };
}

const CONVERSE_STOPS = { tool_use: 'end_turn', content_filtered: 'refusal', guardrail_intervened: 'refusal', model_context_window_exceeded: 'max_tokens' };

/** A Converse answer in the shape of a Messages API answer: a tool's input becomes the JSON text. */
function fromConverse(data) {
  const blocks = data?.output?.message?.content || [];
  const answer = blocks.find((block) => block.toolUse)?.toolUse.input;
  const text = answer === undefined ? blocks.map((block) => block.text || '').join('') : JSON.stringify(answer);
  return { stop_reason: CONVERSE_STOPS[data?.stopReason] || data?.stopReason, content: [{ type: 'text', text }] };
}

/**
 * Sends a request built from options (see messagesRequest) and returns the model's answer. Amazon
 * Bedrock has no server side fallback, so when a Bedrock model declines, the same request goes once to
 * the model Anthropic suggests instead (answer.servedBy names it). If that fails too, the first
 * answer stands and readJson explains it.
 */
export async function ask(config, options, timeoutMs = TIMEOUT_MS) {
  const { url, init } = messagesRequest(config, options);
  if (usesConverse(config)) return fromConverse(await post(url, init, modelOf(config.model, 'bedrock').reasons ? Math.max(timeoutMs, REASONING_TIMEOUT_MS) : timeoutMs, config));
  const answer = await post(url, init, timeoutMs, config);
  const fallback = providerOf(config.provider).id === 'bedrock' && answer?.stop_reason === 'refusal' ? modelOf(config.model, 'bedrock').fallbackModel : '';
  if (!fallback) return answer;
  try {
    const retry = messagesRequest(config, { ...options, model: fallback });
    return { ...(await post(retry.url, retry.init, timeoutMs, config)), servedBy: fallback };
  } catch {
    return answer;
  }
}

/** The name of the model that wrote the answer. */
export const answeredBy = (config, answer) => modelOf(answer?.servedBy || config.model, providerOf(config.provider).id).label;

/** The JSON in the model's answer. refused: the message to show when the model declines. */
export function readJson(data, { refused = 'The AI could not do this. Please try again.' } = {}) {
  if (data?.stop_reason === 'refusal') throw new AiError('AI_REFUSED', refused);
  if (data?.stop_reason === 'max_tokens') throw new AiError('AI_INCOMPLETE', 'The AI stopped before finishing. Please try again.');
  const text = (data?.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('');
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError('AI_FORMAT', 'The AI returned an answer LingoLens could not read. Please try again.');
  }
}

/** The JSON in a reply the learner pasted from their own AI chat (see claude-paste.js). */
export function readPastedJson(text) {
  try {
    return readPasted(text);
  } catch (err) {
    throw new AiError('AI_PASTE', err.message);
  }
}

/** A clear message for an error from the service. config: the settings used (Anthropic if left out). */
export function describeHttpError(status, message, config = {}) {
  if (providerOf(config.provider).id === 'bedrock') return describeBedrockError(status, message, config);
  const said = message ? ` Anthropic said: "${message}"` : '';
  if (status === 401) return new AiError('AI_AUTH', `Anthropic did not accept this API key (error 401). Please check the key in the AI settings, or make a new one in the Claude Console.${said}`);
  if (status === 403) return new AiError('AI_FORBIDDEN', `Anthropic accepted the key but refused the request (error 403). The key may not be allowed to use this model.${said}`);
  if (status === 404) return new AiError('AI_MODEL', `This model is not available to your Anthropic account. Please choose another model in the AI settings.${said}`);
  if (status === 400 && /credit balance|billing/i.test(message)) return new AiError('AI_BILLING', 'Your Anthropic account has no credit left. Please add credit in the Claude Console, or turn the AI features off.');
  if (status === 429) return new AiError('AI_BUSY', 'Anthropic is receiving too many requests from this key right now. Please try again in a moment.');
  if (status === 529 || status >= 500) return new AiError('AI_BUSY', 'Anthropic is busy right now. Please try again in a moment.');
  return new AiError('AI_API', `Anthropic returned an error (${status}).${said}`);
}

function describeBedrockError(status, message, config) {
  const said = message ? ` Amazon Bedrock said: "${message}"` : '';
  const region = config.region || DEFAULT_REGION;
  const model = modelOf(config.model, 'bedrock');
  // The address for Amazon's own models answers 403, not 401, when it does not accept the key itself.
  const badKey = status === 403 && /(api key|bearer token|security token).*(invalid|valid|expired|format)|invalid (api key|bearer token)|authentication failed/i.test(message) && !/not authorized to perform/i.test(message);
  if (status === 401 || badKey) {
    return new AiError(
      'AI_AUTH',
      `Amazon Bedrock did not accept this API key (error ${status}). The key may have expired (short term keys last at most 12 hours), or it may be a short term key made in another region: those work only where they were made, and this request went to ${region}.${said}`
    );
  }
  if (status === 403 && /not available for this account|access to (the|this) model|don't have access|do not have access|model access/i.test(message)) {
    return new AiError(
      'AI_MODEL_ACCESS',
      `Your key works, but Amazon Bedrock does not let your AWS account use ${model.label}. AWS decides which models each account may use. Please choose another model in the AI settings, such as ${otherBedrockModels(model.id).join(' or ')}, or see which models your account can use in the Amazon Bedrock console.${said}`
    );
  }
  if (status === 403) {
    const needs = model.routes ? 'bedrock:CallWithBearerToken and bedrock:InvokeModel' : 'bedrock-mantle:CallWithBearerToken and bedrock-mantle:CreateInference';
    return new AiError(
      'AI_FORBIDDEN',
      `Amazon Bedrock accepted the key but refused the request (error 403). Please check that the IAM user behind the key is allowed ${needs}.${said}`
    );
  }
  if (status === 404 || (status === 400 && /model/i.test(message))) {
    return new AiError('AI_MODEL', `${model.label} is not available to your AWS account in ${region}. Please choose another model or region in the AI settings.${said}`);
  }
  if (status === 429) return new AiError('AI_BUSY', 'Amazon Bedrock is receiving too many requests right now. Please try again in a moment.');
  if (status === 408) return new AiError('AI_TIMEOUT', 'The AI took too long to answer. Please try again.');
  if (status === 424) return new AiError('AI_FORMAT', `${model.label} could not finish this answer. Please try again, or choose another model in the AI settings.${said}`);
  if (status >= 500) return new AiError('AI_BUSY', 'Amazon Bedrock is busy right now. Please try again in a moment.');
  return new AiError('AI_API', `Amazon Bedrock returned an error (${status}).${said}`);
}

/** Anthropic and AWS put the reason in different places of an error answer. */
async function readErrorMessage(res) {
  let message = '';
  try {
    const text = await res.text();
    try {
      const data = JSON.parse(text);
      message = data?.error?.message || data?.message || data?.Message || '';
    } catch {
      message = text;
    }
  } catch {
    /* no body */
  }
  message = clean(message, 300);
  const type = clean(res.headers?.get?.('x-amzn-errortype')?.split(':')[0], 80);
  if (type && !message.includes(type)) message = message ? `${type}: ${message}` : type;
  return message;
}

export async function post(url, init, timeoutMs = TIMEOUT_MS, config = {}) {
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err?.name === 'TimeoutError') throw new AiError('AI_TIMEOUT', 'The AI took too long to answer. Please try again.');
    throw new AiError(
      'AI_OFFLINE',
      providerOf(config.provider).id === 'bedrock'
        ? 'LingoLens could not reach Amazon Bedrock. Please check your internet connection and the region in the AI settings.'
        : 'LingoLens could not reach Anthropic. Please check your internet connection.'
    );
  }
  if (!res.ok) throw describeHttpError(res.status, await readErrorMessage(res), config);
  return res.json();
}

/**
 * Checks the key before it is saved. With Anthropic, counting tokens is free and checks the key and
 * the model. With Amazon Bedrock, a tiny request (a few tokens, a tiny fraction of a cent) also shows
 * whether the account may use the model in that region.
 */
async function tryKey(config) {
  if (config.provider === 'bedrock') {
    const { url, init } = messagesRequest(config, { system: 'Reply with OK.', user: 'Hello.', maxTokens: 16 });
    await post(url, init, modelOf(config.model, 'bedrock').reasons ? REASONING_TIMEOUT_MS : TIMEOUT_MS, config);
    return;
  }
  const { init } = messagesRequest(config, { system: 'Reply with OK.', user: 'Hello.' });
  const { model, system, messages } = JSON.parse(init.body);
  const headers = { ...init.headers };
  delete headers['anthropic-beta'];
  await post(apiUrl(config, 'messages/count_tokens'), { ...init, headers, body: JSON.stringify({ model, system, messages }) }, TIMEOUT_MS, config);
}

