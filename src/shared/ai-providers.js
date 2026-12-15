/*
 * The two services that can run LingoLens's AI features, each with the learner's own key:
 *   anthropic  the Claude API (api.anthropic.com), billed to an Anthropic account
 *   bedrock    Amazon Bedrock, billed to an AWS account, so AWS credit pays for it. One Bedrock key
 *              runs two families of models, which Bedrock serves at different addresses:
 *                Claude       bedrock-mantle.{region}.api.aws, with the same Messages API request
 *                Amazon       bedrock-runtime.{region}.amazonaws.com, with a Converse API request
 *                             (Nova and Ergo)
 * Pure data and helpers, shared by the background worker (src/lib/claude.js) and the AI settings
 * window (src/ui/ai-settings.js).
 *
 * Claude in Bedrock: https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock
 * Endpoints: https://docs.aws.amazon.com/bedrock/latest/userguide/endpoints.html
 */

export const PROVIDERS = Object.freeze([
  {
    id: 'anthropic',
    label: 'Anthropic (Claude Console)',
    name: 'Anthropic',
    billedTo: 'your Anthropic account',
    keyLabel: 'Anthropic API key',
    keyPlaceholder: 'sk-ant-...',
    keyHelp: ['You can create a key in the ', 'Claude Console', '.'],
    keyLink: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'bedrock',
    label: 'Amazon Bedrock (your AWS account)',
    name: 'Amazon Bedrock',
    billedTo: 'your AWS account',
    keyLabel: 'Amazon Bedrock API key',
    keyPlaceholder: 'ABSK...',
    keyHelp: [
      'Create an API key in the Amazon Bedrock console (see ',
      'how to create one',
      '). A long term key keeps working until the date you choose. A short term key lasts at most 12 hours and works only in the region where you made it.',
    ],
    keyLink: 'https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html',
  },
]);
export const DEFAULT_PROVIDER = 'anthropic';
export const providerOf = (id) => PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];

/*
 * Claude Opus 5.5 is the default because judging and writing in two languages needs good judgement.
 * The learner can pick a cheaper model. The Anthropic costs are rough: a short sentence, and a medium
 * story. Amazon Bedrock has its own prices, so no cost is shown for it.
 * fallback: the Claude API asks another model in the same request if this one declines (server side).
 * fallbackModel: Amazon Bedrock has no server side fallback, so LingoLens asks this model itself.
 */
export const ANTHROPIC_MODELS = Object.freeze([
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', cost: 'about 1 US cent per answer', storyCost: 'about 5 US cents per story', fallback: true },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', cost: 'about half a US cent per answer', storyCost: 'about 3 US cents per story', fallback: true },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', cost: 'well under a tenth of a US cent per answer', storyCost: 'well under 1 US cent per story', fallback: false },
]);

/*
 * Where Amazon's own models can be called from, and how. Most regions reach them through an inference
 * profile, whose name is put before the model ID (us.amazon.nova-pro-v1:0). An empty name means the
 * model ID is used as it is. Regions that are not listed do not offer the model. From the model cards:
 * https://docs.aws.amazon.com/bedrock/latest/userguide/model-cards.html
 */
const US = ['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2'];
const EU = ['eu-west-1', 'eu-west-3', 'eu-central-1', 'eu-north-1', 'eu-south-1', 'eu-south-2', 'il-central-1'];
const APAC = ['ap-southeast-1', 'ap-southeast-2', 'ap-southeast-4', 'ap-northeast-1', 'ap-northeast-2', 'ap-south-1'];
const ERGO = { global: [...US, 'ca-central-1', 'ca-west-1', 'sa-east-1', ...EU, 'eu-west-2', 'eu-central-2', ...APAC, 'ap-southeast-3', 'ap-northeast-3', 'ap-south-2', 'af-south-1'] };
const NOVA_2_LITE = { global: [...US, 'ca-central-1', 'ca-west-1', ...EU, 'eu-west-2', ...APAC, 'ap-southeast-3', 'me-central-1'] };
const NOVA_PRO = { us: US, eu: EU, apac: [...APAC, 'ap-southeast-3', 'me-central-1'], '': ['eu-west-2'] };
const NOVA_LITE = { us: US, ca: ['ca-central-1', 'ca-west-1'], eu: EU, apac: APAC, '': ['eu-west-2', 'ap-southeast-3', 'me-central-1'] };
const NOVA_MICRO = { us: ['us-east-1', 'us-east-2', 'us-west-2'], eu: EU, '': ['eu-west-2', 'ap-southeast-2'] };

/*
 * routes: the regions of an Amazon model, which also marks it as one that takes Converse requests.
 * maxTokens: the longest answer the model can write, where that is less than LingoLens may ask for.
 * jsonOutput: the model can be held to a JSON Schema. The Nova models cannot, so they get a tool instead.
 * reasons: the model always thinks before it answers, so it needs more room and more time.
 */
export const BEDROCK_MODELS = Object.freeze([
  { id: 'anthropic.claude-opus-5-5', label: 'Claude Opus 5.5', fallbackModel: 'anthropic.claude-opus-4-8' },
  { id: 'anthropic.claude-sonnet-5-5', label: 'Claude Sonnet 5.5', fallbackModel: 'anthropic.claude-sonnet-5' },
  { id: 'anthropic.claude-haiku-5-5', label: 'Claude Haiku 5.5' },
  { id: 'anthropic.claude-opus-4-8', label: 'Claude Opus 4.8' },
  { id: 'anthropic.claude-sonnet-5', label: 'Claude Sonnet 5' },
  { id: 'amazon.ergo-1.0', label: 'Amazon Ergo 1.0', routes: ERGO, jsonOutput: true, reasons: true },
  { id: 'amazon.nova-2-lite-v1:0', label: 'Amazon Nova 2 Lite', routes: NOVA_2_LITE },
  { id: 'amazon.nova-pro-v1:0', label: 'Amazon Nova Pro', routes: NOVA_PRO, maxTokens: 10_000 },
  { id: 'amazon.nova-lite-v1:0', label: 'Amazon Nova Lite', routes: NOVA_LITE, maxTokens: 10_000 },
  { id: 'amazon.nova-micro-v1:0', label: 'Amazon Nova Micro', routes: NOVA_MICRO, maxTokens: 10_000 },
]);
/*
 * AWS decides which models each account may use, and it differs between accounts, so when a
 * model is refused LingoLens suggests others to try, in this order, leaving out the one refused.
 */
const TRY_NEXT = ['anthropic.claude-sonnet-5', 'anthropic.claude-sonnet-5-5', 'anthropic.claude-opus-4-8', 'anthropic.claude-haiku-5-5', 'anthropic.claude-opus-5-5'];
export const otherBedrockModels = (refused, count = 2) => TRY_NEXT.filter((id) => id !== refused).slice(0, count).map((id) => modelOf(id, 'bedrock').label);

export const modelsFor = (provider) => (providerOf(provider).id === 'bedrock' ? BEDROCK_MODELS : ANTHROPIC_MODELS);
/** The model with this ID among the provider's models, or the provider's default (the first). */
export const modelOf = (id, provider = DEFAULT_PROVIDER) => modelsFor(provider).find((m) => m.id === id) || modelsFor(provider)[0];

/* The AWS regions where Claude in Amazon Bedrock takes Messages API requests. Amazon's own models are in most of them. */
export const BEDROCK_REGIONS = Object.freeze([
  ['us-east-1', 'US East (N. Virginia)'],
  ['us-east-2', 'US East (Ohio)'],
  ['us-west-1', 'US West (N. California)'],
  ['us-west-2', 'US West (Oregon)'],
  ['ca-central-1', 'Canada (Central)'],
  ['ca-west-1', 'Canada West (Calgary)'],
  ['sa-east-1', 'South America (São Paulo)'],
  ['eu-west-1', 'Europe (Ireland)'],
  ['eu-west-2', 'Europe (London)'],
  ['eu-west-3', 'Europe (Paris)'],
  ['eu-central-1', 'Europe (Frankfurt)'],
  ['eu-central-2', 'Europe (Zurich)'],
  ['eu-north-1', 'Europe (Stockholm)'],
  ['eu-south-1', 'Europe (Milan)'],
  ['eu-south-2', 'Europe (Spain)'],
  ['ap-southeast-1', 'Asia Pacific (Singapore)'],
  ['ap-southeast-2', 'Asia Pacific (Sydney)'],
  ['ap-southeast-3', 'Asia Pacific (Jakarta)'],
  ['ap-southeast-4', 'Asia Pacific (Melbourne)'],
  ['ap-northeast-1', 'Asia Pacific (Tokyo)'],
  ['ap-northeast-2', 'Asia Pacific (Seoul)'],
  ['ap-northeast-3', 'Asia Pacific (Osaka)'],
  ['ap-south-1', 'Asia Pacific (Mumbai)'],
  ['ap-south-2', 'Asia Pacific (Hyderabad)'],
  ['me-central-1', 'Middle East (UAE)'],
  ['il-central-1', 'Israel (Tel Aviv)'],
  ['af-south-1', 'Africa (Cape Town)'],
].map(([id, label]) => Object.freeze({ id, label })));
export const DEFAULT_REGION = 'us-east-1';
export const isRegion = (region) => BEDROCK_REGIONS.some((r) => r.id === region);

/** Whether the settings use one of Amazon's own models, which take Converse requests. */
export const usesConverse = ({ provider, model } = {}) => providerOf(provider).id === 'bedrock' && !!modelOf(model, 'bedrock').routes;

/** The ID to call an Amazon model by from a region, with its inference profile, or '' if it is not offered there. */
export function converseId(model, region) {
  const info = modelOf(model, 'bedrock');
  const route = Object.entries(info.routes || {}).find(([, regions]) => regions.includes(region));
  if (!route) return '';
  return route[0] ? `${route[0]}.${info.id}` : info.id;
}

/** What to tell the learner when the chosen model is not offered in the chosen region, or ''. */
export function regionProblem({ provider, model, region } = {}) {
  if (!usesConverse({ provider, model }) || converseId(model, region || DEFAULT_REGION)) return '';
  const place = BEDROCK_REGIONS.find((r) => r.id === region)?.label || region;
  return `AWS does not offer ${modelOf(model, 'bedrock').label} in ${place}. Please choose another region or another model.`;
}

/* Where requests go. Kept in one place so the tests can point every service at a local stand in. */
const ANTHROPIC_API = 'https://api.anthropic.com/v1/';
const bedrockApi = (region) => `https://bedrock-mantle.${region}.api.aws/anthropic/v1/`;
const bedrockRuntime = (region) => `https://bedrock-runtime.${region}.amazonaws.com/`;

/**
 * The address for a Messages API path such as 'messages' or 'messages/count_tokens'. An Amazon
 * model has one address, for its Converse requests.
 */
export function apiUrl({ provider, region, model } = {}, path = 'messages') {
  if (usesConverse({ provider, model })) return `${bedrockRuntime(region || DEFAULT_REGION)}model/${encodeURIComponent(converseId(model, region || DEFAULT_REGION))}/converse`;
  return providerOf(provider).id === 'bedrock' ? `${bedrockApi(region || DEFAULT_REGION)}${path}` : `${ANTHROPIC_API}${path}`;
}

/** The host permission Chrome must give before LingoLens can reach the service (asked for on Save). */
export function originFor({ provider, region, model } = {}) {
  return `${new URL(apiUrl({ provider, region, model })).origin}/*`;
}

/**
 * Removes what often comes along when a key is copied: quotes, the environment variable name
 * (ANTHROPIC_API_KEY= or AWS_BEARER_TOKEN_BEDROCK=), a "Bearer " prefix, and spaces or line breaks.
 */
export function cleanKey(value) {
  return String(value ?? '')
    .trim()
    .replace(/^(export\s+)?(ANTHROPIC_API_KEY|AWS_BEARER_TOKEN_BEDROCK)\s*=\s*/i, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^bearer\s+/i, '')
    .replace(/\s+/g, '');
}

/** Anthropic keys start with sk-ant-. Bedrock keys are long base64 text (ABSK... or bedrock-api-key-...). */
export function looksLikeKey(key, provider = DEFAULT_PROVIDER) {
  const text = String(key || '');
  if (providerOf(provider).id === 'bedrock') return !text.startsWith('sk-ant-') && /^[A-Za-z0-9+/=_.:&%-]{40,}$/.test(text);
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(text);
}
