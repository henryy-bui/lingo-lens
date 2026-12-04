/*
 * The two services that can run Claude for LingoLens's AI features, each with the learner's own key:
 *   anthropic  the Claude API (api.anthropic.com), billed to an Anthropic account
 *   bedrock    Claude in Amazon Bedrock (bedrock-mantle.{region}.api.aws), billed to an AWS account,
 *              so AWS credit pays for it
 * Both take the same Messages API request. Pure data and helpers, shared by the background worker
 * (src/lib/claude.js) and the AI settings window (src/ui/ai-settings.js).
 *
 * Bedrock reference: https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock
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
export const BEDROCK_MODELS = Object.freeze([
  { id: 'anthropic.claude-opus-5-5', label: 'Claude Opus 5.5', fallbackModel: 'anthropic.claude-opus-4-8' },
  { id: 'anthropic.claude-sonnet-5-5', label: 'Claude Sonnet 5.5', fallbackModel: 'anthropic.claude-sonnet-5' },
  { id: 'anthropic.claude-haiku-5-5', label: 'Claude Haiku 5.5' },
  { id: 'anthropic.claude-opus-4-8', label: 'Claude Opus 4.8' },
  { id: 'anthropic.claude-sonnet-5', label: 'Claude Sonnet 5' },
]);
/*
 * AWS decides which Claude models each account may use, and it differs between accounts, so when a
 * model is refused LingoLens suggests others to try, in this order, leaving out the one refused.
 */
const TRY_NEXT = ['anthropic.claude-sonnet-5', 'anthropic.claude-sonnet-5-5', 'anthropic.claude-opus-4-8', 'anthropic.claude-haiku-5-5', 'anthropic.claude-opus-5-5'];
export const otherBedrockModels = (refused, count = 2) => TRY_NEXT.filter((id) => id !== refused).slice(0, count).map((id) => modelOf(id, 'bedrock').label);

export const modelsFor = (provider) => (providerOf(provider).id === 'bedrock' ? BEDROCK_MODELS : ANTHROPIC_MODELS);
/** The model with this ID among the provider's models, or the provider's default (the first). */
export const modelOf = (id, provider = DEFAULT_PROVIDER) => modelsFor(provider).find((m) => m.id === id) || modelsFor(provider)[0];

/* The AWS regions where Claude in Amazon Bedrock takes Messages API requests. */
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

/* Where requests go. Kept in one place so the tests can point both services at a local stand in. */
const ANTHROPIC_API = 'https://api.anthropic.com/v1/';
const bedrockApi = (region) => `https://bedrock-mantle.${region}.api.aws/anthropic/v1/`;

/** The address for a Messages API path such as 'messages' or 'messages/count_tokens'. */
export function apiUrl({ provider, region } = {}, path = 'messages') {
  return providerOf(provider).id === 'bedrock' ? `${bedrockApi(region || DEFAULT_REGION)}${path}` : `${ANTHROPIC_API}${path}`;
}

/** The host permission Chrome must give before LingoLens can reach the service (asked for on Save). */
export function originFor({ provider, region } = {}) {
  return `${new URL(apiUrl({ provider, region })).origin}/*`;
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
