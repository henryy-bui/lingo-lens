/*
 * "Ask your own AI chat": the free way to use the AI features without an API key (pure functions,
 * no browser APIs).
 *
 * LingoLens builds the same instructions it would send to the Claude API, and the learner copies
 * them into a chat they already use (Claude, ChatGPT, Gemini or another one), which their own plan
 * covers. They then paste the reply back, and LingoLens reads the JSON in it with the same checks
 * as an answer from the API. LingoLens sends nothing itself: the learner moves the text both ways.
 *
 * The request has to work in any chat, so it uses nothing a single service offers: it is one
 * message, it shows the reply as a filled template instead of a JSON Schema, and it asks for one
 * code block, which every chat app can copy whole. The reader forgives the small slips chat models
 * make: text around the JSON, curly quotes, trailing commas and line breaks inside a text value.
 */

export const CHAT_APPS = Object.freeze([
  { name: 'Claude', url: 'https://claude.ai/new' },
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/app' },
]);
export const MAX_PASTE = 60_000; // a long story in two languages is well under this
export const OWN_CHAT = 'your own AI chat'; // the name shown for an answer from the learner's chat

const pasteError = (message) => Object.assign(new Error(message), { code: 'AI_PASTE' });

/* ---------- the request ---------- */

/** A filled example of a JSON Schema: "a | b" for a choice, "..." for other text, one item per list. */
export function templateOf(schema = {}) {
  if (schema.type === 'object') return Object.fromEntries(Object.entries(schema.properties || {}).map(([key, value]) => [key, templateOf(value)]));
  if (schema.type === 'array') return [templateOf(schema.items)];
  if (schema.enum) return schema.enum.join(' | ');
  if (schema.type === 'number' || schema.type === 'integer') return 0;
  if (schema.type === 'boolean') return false;
  return '...';
}

/** One line per key of a JSON Schema that has something to say: "- mistakes[].why: A short reason". */
export function keyNotes(schema = {}, path = '') {
  if (schema.type === 'array') return keyNotes(schema.items, `${path}[]`);
  if (schema.type !== 'object') return [];
  return Object.entries(schema.properties || {}).flatMap(([key, value]) => {
    const name = path ? `${path}.${key}` : key;
    const says = [value.enum ? `Exactly one of: ${value.enum.join(', ')}.` : '', value.description || ''].filter(Boolean).join(' ');
    return [...(says ? [`- ${name}: ${says}`] : []), ...keyNotes(value, name)];
  });
}

const REPLY_RULES = [
  'Reply with one JSON object inside a single ```json code block, and write nothing before or after it.',
  'Write it straight in your reply. Do not search the web, and do not create a file, a canvas, an artifact or an image.',
  'Use exactly the keys of the template below, in valid JSON: double quotes around every key and every text value, no line breaks inside a text value, no trailing commas and no comments.',
].join(' ');

/** One message for any AI chat: the instructions, the material, and the shape of the reply last. */
export function pastePrompt({ system, user, schema }) {
  return [system, user, REPLY_RULES, JSON.stringify(templateOf(schema), null, 2), `What each key holds:\n${keyNotes(schema).join('\n')}`].join('\n\n');
}

/** A follow up for the same chat when its reply could not be read: the same answer, in the right form. */
export const FIX_PROMPT =
  'Your last reply could not be read. Please send the same answer again as one JSON object inside a single ```json code block, with nothing before or after it. ' +
  'Use the same keys as before, in valid JSON: double quotes around every key and every text value, no line breaks inside a text value, no trailing commas and no comments.';

/* ---------- the reply ---------- */

/**
 * The JSON objects written in a text, found by matching braces outside text values, so a remark
 * around the object does not matter. Returns { found: [the largest first], open: true when an
 * object starts but never ends, which is how a reply that was cut off looks }.
 */
function objectsIn(text) {
  const found = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"' && depth > 0) inString = true;
    else if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0) found.push(text.slice(start, i + 1));
    }
  }
  return { found: found.sort((a, b) => b.length - a.length), open: depth > 0 };
}

const CURLY = '[“”„‟]';

/** The small slips of a chat model, mended: used only when the text cannot be read as it is. */
function mend(text) {
  const straight = text
    .replace(/[   ]/g, ' ')
    // Curly quotes around keys and values, which some chat apps put in place of straight ones.
    .replace(new RegExp(`([{\\[,:]\\s*)${CURLY}`, 'g'), '$1"')
    .replace(new RegExp(`${CURLY}(\\s*[:,}\\]])`, 'g'), '"$1')
    .replace(/,(\s*[}\]])/g, '$1');
  // A line break inside a text value is not valid JSON.
  let out = '';
  let inString = false;
  for (let i = 0; i < straight.length; i += 1) {
    const ch = straight[i];
    if (inString && ch === '\\') {
      out += ch + (straight[i + 1] ?? '');
      i += 1;
    } else if (inString && (ch === '\n' || ch === '\r' || ch === '\t')) out += ch === '\t' ? '\\t' : ch === '\n' ? '\\n' : '';
    else {
      if (ch === '"') inString = !inString;
      out += ch;
    }
  }
  return out;
}

function parseObject(candidate) {
  try {
    const value = JSON.parse(candidate);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * The JSON object in a reply pasted from an AI chat. The chat may wrap it in a code block, add a
 * line before or after it, or make a small slip in the JSON, so the object is looked for in a few
 * places, first as written and then mended. Throws an error with code AI_PASTE.
 */
export function readPasted(text) {
  const raw = String(text ?? '').trim();
  if (!raw) throw pasteError('Please paste the reply first.');
  if (raw.length > MAX_PASTE) throw pasteError('This is much longer than a reply to the request. Please copy only the reply and paste it again.');
  let cutOff = false;
  for (const version of [raw, mend(raw)]) {
    const fenced = [...version.matchAll(/```[a-z]*\s*([\s\S]*?)```/gi)].map((match) => match[1]);
    const { found, open } = objectsIn(version);
    cutOff = open && !found.length;
    for (const candidate of [version, ...fenced, ...found]) {
      const value = parseObject(candidate);
      if (value) return value;
    }
  }
  if (cutOff) throw pasteError('This reply stops before its end, so the chat may have run out of room. Please ask it to send the whole answer again, or ask for something shorter.');
  throw pasteError('LingoLens could not find the answer in what you pasted. Please copy the whole reply, using the copy button under it, and paste it again.');
}
